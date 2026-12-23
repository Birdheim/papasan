import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore/lite";
import type { UploadTask } from "firebase/storage";
import { db, loadStorage, proofsOn, type StorageKit } from "../firebase";
import { mediaKind } from "../lib/proof-files";
import { isThumb, thumbOf } from "../lib/thumb";
import { two } from "../lib/tour";
import { NoContactError, type ProofContent, type ProofFile, type Stamp } from "../types";
import { proofContentFrom, proofFrom } from "./parse";
import { forgetRehearsed, rehearse, rehearsedContent, shareRehearsed } from "./rehearsal";
import { REFUSED, ask, codeOf, noContact } from "./server";

/* Beviset: innholdet, filene, levering, endring, deling, sletting og Hermans stempel.
   Filene ligger i Storage, på proof/{måned}/{tilfeldig navn}. Navnet på fila fra telefonen
   brukes aldri: det kan si noe privat. Storage hentes for seg (loadStorage), så denne fila
   kan lastes sammen med resten av siden uten å dra det med seg.
   Herman kan prøve en levering selv. Det han leverer da, er et prøvebevis (trial): det går
   samme vei, men ligger på egne steder, så Papasans måneder aldri blir rørt. Er opplastingen av
   (proofsOn er false), blir prøven på telefonen hans (rehearsal.ts).
   Ingenting her skriver et filnavn, en tekst eller en adresse i konsollen. Bare koder. */

/** Så langt er leveringen kommet, i byte. */
export type DeliveryProgress = { sent: number; total: number };

/** En levering som er i gang. */
export type Delivery = {
  /** Ferdig når alt er lastet opp og beviset er skrevet. Avvises med NoContactError når nettet
      svikter, med DeliveryCancelled når cancel() ble kalt, og med DeliveryRefused når serveren nekter. */
  done: Promise<void>;
  cancel(): void;
};

/** Leveringen ble avbrutt med cancel(). */
export class DeliveryCancelled extends Error {}

/** Serveren tok ikke imot beviset, for eksempel fordi måneden allerede er levert. */
export class DeliveryRefused extends Error {}

/* Hvor et bevis ligger: Papasans eget, og Hermans prøvebevis. folder er mappa i Storage,
   status og contents er samlingene i Firestore. */
const REAL = { folder: "proof", status: "proofs", contents: "proofContents" } as const;
const TRIAL = { folder: "trial", status: "trialProofs", contents: "trialProofContents" } as const;

/** Det som er der fra før, når Papasan endrer et bevis: beviset slik det var, og filene i det han
    beholder. */
export type Before = { content: ProofContent; kept: ProofFile[] };

function placeOf(trial: boolean): typeof REAL | typeof TRIAL {
  return trial ? TRIAL : REAL;
}

/* Grensene reglene setter (firestore.rules). Det som er over, ville blitt nektet uansett,
   så det stoppes her før noe er lastet opp. */
const MOST_FILES = 20;
const LONGEST_TEXT = 2000;

/* Så lenge prøver en opplasting som har stoppet opp, før den gir seg. Nok til å komme
   gjennom et bytte mellom wifi og mobilnett. Storage ville ellers prøvd i ti minutter. */
const STALL_MS = 2 * 60 * 1000;

/* Så lenge kan en fil stå helt stille før leveringen selv gir opp. Storage kan bli hengende
   uten å gi seg: må innloggingen fornyes akkurat mens nettet er borte, sender den ingenting
   mer, feiler aldri og lar seg ikke avbryte. Et halvt minutt mer enn STALL_MS, så Storage
   rekker å gi opp på sin egen måte først når den kan. */
const STILL_MS = STALL_MS + 30 * 1000;

/* Ventetidene før en fil som ikke fantes, prøves slettet på nytt. Blir en opplasting avbrutt
   mens den siste biten er på vei, finnes ikke fila idet vi rydder, men serveren kan gjøre den
   ferdig rett etterpå. Fem sekunder rekker det vanlige. Et halvt minutt til er for en stor
   video som serveren bruker tid på å sette sammen. Etter det er det ikke flere forsøk. */
const TIDY_AGAIN_MS: readonly number[] = [5 * 1000, 30 * 1000];

/* Så lenge etter at det lille bildet ble begynt på, venter en levering på det. Er filene oppe
   og tiden ute, skrives beviset uten bilde. */
const THUMB_WAIT_MS = 4 * 1000;

/** Som ask, men for spørsmål der et nei ikke er et svar vi kan bruke. Da er noe galt i
    oppsettet, og koden skrives. */
async function insist<T>(read: () => Promise<T>): Promise<T> {
  const answer = await ask(read);
  if (answer !== REFUSED) return answer;
  console.error("firestore/permission-denied");
  throw new NoContactError("permission-denied");
}

/** Innholdet i beviset, eller null når vi ikke får lese det (ikke delt, eller finnes ikke).
    Kaster NoContactError når serveren ikke kan nås. trial leser prøvebeviset i stedet. */
export async function loadProofContent(n: number, trial = false): Promise<ProofContent | null> {
  if (trial && !proofsOn) return rehearsedContent(n);
  const answer = await ask(() => getDoc(doc(db, placeOf(trial).contents, two(n))));
  return answer === REFUSED ? null : proofContentFrom(answer.data());
}

/** En adresse bildet eller videoen kan vises fra. Kaster NoContactError når serveren ikke kan nås.
    Adressen virker uten innlogging for den som har den, så den skal bare brukes til å vise
    fila, og aldri lagres eller skrives noe sted. */
export function fileUrl(path: string): Promise<string> {
  /* En prøve som bare ligger på telefonen, har adressen sin alt. */
  if (path.startsWith("blob:")) return Promise.resolve(path);
  return insist(async () => {
    const { sdk, storage } = await loadStorage();
    return sdk.getDownloadURL(sdk.ref(storage, path));
  });
}

/** Sletter filene et forsøk rakk å laste opp. Går det ikke, blir de liggende: ingen andre
    kan lese dem, og de er ikke med i noe bevis. Sier aldri fra. */
function tidy(paths: readonly string[]): void {
  if (paths.length === 0) return;
  loadStorage().then(
    (kit) => {
      for (const path of paths) remove(kit, path, TIDY_AGAIN_MS);
    },
    () => {},
  );
}

/** Sletter én fil. Svarer serveren at den ikke finnes, kan den være på vei, så det prøves
    igjen etter hver av ventetidene. Alle andre feil får være. */
function remove(kit: StorageKit, path: string, waits: readonly number[]): void {
  kit.sdk.deleteObject(kit.sdk.ref(kit.storage, path)).catch((error: unknown) => {
    if (codeOf(error) !== "storage/object-not-found" || waits.length === 0) return;
    setTimeout(() => remove(kit, path, waits.slice(1)), waits[0]);
  });
}

const firstImage = <T extends { type: string }>(files: readonly T[]) => files.find((file) => mediaKind(file.type) === "image");

/** Er det første bildet i beviset det samme som før? Da er det lille bildet også det. */
function sameFront({ content, kept }: Before): boolean {
  const front = firstImage(kept);
  return front != null && front.path === firstImage(content.files)?.path;
}

/** Er beviset på serveren det samme som han begynte å endre? */
function sameContent(now: ProofContent | null, then: ProofContent): boolean {
  const paths = ({ files }: ProofContent) => files.map(({ path }) => path).join();
  return now != null && now.text === then.text && paths(now) === paths(then);
}

/** Laster opp filene og skriver beviset. onProgress kalles underveis.
    Filene lastes opp én om gangen. Til slutt skrives innholdet og selve leveringen i samme
    omgang, så det aldri finnes det ene uten det andre.
    Det lille bildet til plakaten (thumb) lages her, av det første bildet. makeThumb er til
    testene, som ikke har noe lerret å tegne på.
    before er beviset som er der fra før, når han endrer det. Da er files bare de nye filene.
    Beviset skrives om når de er oppe, og filene han tok bort, slettes etter det. Svikter noe,
    står beviset som det var. Det lille bildet er alltid av det første bildet i beviset. Tok han
    bort det, kommer de nye filene først: et bilde som er lastet opp, kan ikke tegnes om her.
    trial leverer et prøvebevis. Alt går likt for seg, bare stedene er andre. */
export function deliver(
  n: number,
  input: { files: File[]; text: string; shared: boolean; before?: Before },
  onProgress: (progress: DeliveryProgress) => void,
  makeThumb: (files: readonly File[]) => Promise<string> = thumbOf,
  trial = false,
): Delivery {
  if (trial && !proofsOn) return rehearse(n, input, onProgress, makeThumb, () => new DeliveryCancelled());
  const month = two(n);
  const place = placeOf(trial);
  const { before } = input;
  const kept = before?.kept ?? [];
  const front = before != null && sameFront(before);
  const total = input.files.reduce((sum, file) => sum + file.size, 0);
  /* Stiene dette forsøket har begynt å laste opp til. */
  const started: string[] = [];
  let uploading: UploadTask | null = null;
  /* Satt når forsøket er stoppet utenfra: DeliveryCancelled etter AVBRYT, NoContactError når
     en fil har stått stille for lenge. Etter det teller ingenting av det opplastingen gjør. */
  let halted: Error | null = null;
  /* Fra beviset er sendt til databasen, kan det ikke kalles tilbake. */
  let writing = false;
  let sent = 0;
  let stillTimer: ReturnType<typeof setTimeout> | undefined;
  /* Siden. Under Node finnes den ikke. */
  const page = typeof document === "undefined" ? null : document;

  /* Avvises idet forsøket stoppes. Hver opplasting kappløper med denne, for en opplasting som
     henger, gir seg ikke selv om den blir bedt om det. */
  let stop!: (why: Error) => void;
  const stopped = new Promise<never>((_, reject) => {
    stop = reject;
  });
  stopped.catch(() => {});

  function halt(why: Error): void {
    halted = why;
    stop(why);
    uploading?.cancel();
  }

  /* Tallet går aldri bakover, selv om Storage teller om igjen etter et brudd. */
  function report(bytes: number): void {
    if (halted) return;
    sent = Math.max(sent, Math.min(bytes, total));
    onProgress({ sent, total });
  }

  /** Stiller klokka som stopper forsøket når fila har stått stille i STILL_MS. */
  function watch(): void {
    clearTimeout(stillTimer);
    stillTimer = setTimeout(() => {
      /* Bak en låst skjerm står opplastingen også stille, og når skjermen åpnes, kan klokka
         rekke å slå før opplastingen har fått røre seg. Den tiden teller ikke: klokka stilles
         på nytt når siden er framme igjen (onVisible). */
      if (page?.visibilityState === "hidden") return;
      halt(new NoContactError("stalled"));
    }, STILL_MS);
  }

  function onVisible(): void {
    if (page?.visibilityState === "visible") watch();
  }

  async function run(): Promise<void> {
    const count = kept.length + input.files.length;
    if (count < 1 || count > MOST_FILES || input.text.length > LONGEST_TEXT) {
      throw new DeliveryRefused();
    }
    report(0);
    const { sdk, storage } = await insist(loadStorage);
    storage.maxUploadRetryTime = STALL_MS;
    if (halted) throw halted;

    /* Det lille bildet lages mens filene lastes opp. Det trengs først når beviset skrives, og
       er som regel ferdig lenge før. Det rører verken framdriften, opplastingen eller
       opprydningen, og kan aldri felle leveringen: alt som går galt, gir et tomt bilde. */
    const picture = new Promise<string>((resolve) =>
      resolve(front ? (before.content.thumb ?? "") : makeThumb(input.files)),
    ).catch(() => "");
    /* Lenger enn til da venter leveringen ikke på bildet. */
    const pictureDue = Date.now() + THUMB_WAIT_MS;

    const files: ProofFile[] = [];
    let uploaded = 0;
    page?.addEventListener("visibilitychange", onVisible);
    try {
      for (const file of input.files) {
        if (halted) throw halted;
        const path = `${place.folder}/${month}/${crypto.randomUUID()}`;
        const base = uploaded;
        started.push(path);
        const task = sdk.uploadBytesResumable(sdk.ref(storage, path), file, { contentType: file.type });
        uploading = task;
        watch();
        const unsubscribe = task.on("state_changed", (snapshot) => {
          /* Storage kan melde fra etter at vi har sluttet å lytte. Det teller ikke. */
          if (uploading !== task) return;
          watch();
          report(base + snapshot.bytesTransferred);
        });
        try {
          await Promise.race([task, stopped]);
        } finally {
          uploading = null;
          unsubscribe();
        }
        uploaded += file.size;
        report(uploaded);
        files.push({ path, type: file.type, size: file.size });
      }
    } finally {
      clearTimeout(stillTimer);
      page?.removeEventListener("visibilitychange", onVisible);
    }
    if (halted) throw halted;

    /* Er bildet ikke ferdig når filene er oppe, ventes det på det her, men ikke lenger enn til
       pictureDue. Tok opplastingen lengre tid enn det, ventes det ikke i det hele tatt: bildet
       er med hvis det er ferdig, hvor lang tid det enn brukte, og ellers ikke. AVBRYT virker
       imens. */
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const gaveUp = new Promise<string>((resolve) => {
      waiting = setTimeout(() => resolve(""), pictureDue - Date.now());
    });
    let made: string;
    try {
      made = await Promise.race([picture, stopped, gaveUp]);
    } finally {
      clearTimeout(waiting);
    }
    if (halted) throw halted;
    /* Noe annet enn et bilde reglene tar imot, skrives aldri: da ville serveren nektet hele
       beviset. */
    const thumb = isThumb(made) ? made : "";

    /* Beviset kan være endret eller tatt bort fra en annen telefon imens. Da kan filene han beholder,
       være slettet, og det nyeste er det som skal stå. */
    if (before) {
      const now = await ask(() => getDoc(doc(db, place.contents, month)));
      if (halted) throw halted;
      if (now === REFUSED || !sameContent(proofContentFrom(now.data()), before.content)) throw new DeliveryRefused();
    }

    writing = true;
    const batch = writeBatch(db);
    const all = front || firstImage(input.files) == null ? [...kept, ...files] : [...files, ...kept];
    batch.set(doc(db, place.contents, month), { text: input.text, files: all, thumb });
    const status = doc(db, place.status, month);
    if (before == null) batch.set(status, { deliveredAt: serverTimestamp(), shared: input.shared });
    else {
      batch.update(status, { shared: input.shared, changedAt: serverTimestamp() });
      /* Det finnes bare stempel på delte bevis. */
      if (!input.shared && !trial) batch.delete(doc(db, "reactions", month));
    }
    if ((await ask(() => batch.commit())) === REFUSED) throw new DeliveryRefused();
    if (before) tidy(before.content.files.map(({ path }) => path).filter((path) => kept.every((file) => file.path !== path)));
  }

  /** Hva som gikk galt, sagt med de tre feilene den som leverer kjenner. */
  function failure(error: unknown): Error {
    if (error instanceof DeliveryCancelled || error instanceof DeliveryRefused) return error;
    if (halted) return halted;
    if (codeOf(error) === "storage/unauthorized") return new DeliveryRefused();
    return noContact(error);
  }

  const done = run().catch((error: unknown) => {
    const why = failure(error);
    /* Svikter nettet mens beviset skrives, vet vi ikke om det kom fram. Da får filene ligge:
       de kan høre til et bevis som finnes. Ellers ryddes de bort. */
    if (!(writing && why instanceof NoContactError)) tidy(started);
    throw why;
  });

  return {
    done,
    cancel() {
      /* Etter at beviset er sendt, er det for sent: da er det levert eller på vei til å bli det.
         Er forsøket alt stoppet, er det ingenting å avbryte. */
      if (halted || writing) return;
      halt(new DeliveryCancelled());
    },
  };
}

/** Gjør et bevis som var «bare jeg» synlig for de andre. Kaster NoContactError når serveren ikke kan nås.
    trial gjelder prøvebeviset. Det merkes som delt på samme måte, men er fortsatt bare Hermans. */
export async function shareProof(n: number, trial = false): Promise<void> {
  if (trial && !proofsOn) return shareRehearsed(n);
  const proof = doc(db, placeOf(trial).status, two(n));
  if ((await ask(() => updateDoc(proof, { shared: true }))) !== REFUSED) return;
  /* Nektet. Er det delt allerede, for eksempel fra en annen telefon, er det som det skal. */
  const now = await insist(() => getDoc(proof));
  if (proofFrom(now.data())?.shared) return;
  console.error("firestore/permission-denied");
  throw new NoContactError("permission-denied");
}

/** Sletter prøvebeviset for måneden: filene, innholdet og selve leveringen, så Herman kan prøve
    på nytt. Er det ikke noe der, er det som det skal. Kaster NoContactError når noe ikke lot seg
    slette. Da er det bare å kalle den igjen.
    Filene går først: innholdet er det eneste stedet stiene deres står. Dokumentene slettes først
    når alle filene er borte, og begge i samme omgang. */
export async function removeTrial(n: number): Promise<void> {
  if (!proofsOn) return forgetRehearsed(n);
  const content = doc(db, TRIAL.contents, two(n));
  const paths = proofContentFrom((await insist(() => getDoc(content))).data())?.files.map(({ path }) => path) ?? [];
  if (paths.length > 0) {
    await insist(async () => {
      const kit = await loadStorage();
      await Promise.all(paths.map((path) => removeStored(kit, path)));
    });
  }
  const batch = writeBatch(db);
  batch.delete(content);
  batch.delete(doc(db, TRIAL.status, two(n)));
  await insist(() => batch.commit());
}

/* Stiene til filene i et bevis som er bedt tatt bort. Blir svaret fra serveren borte, kan beviset være
   slettet likevel, og da står ikke stiene noe annet sted enn her når han prøver igjen. */
const leaving = new Map<string, readonly string[]>();

/** Papasan tar beviset bort: teksten, bildene og Hermans stempel. Måneden er som før han leverte.
    Er det ikke noe der, er det som det skal. Kaster NoContactError når serveren ikke kan nås. Da er
    det bare å kalle den igjen.
    Dokumentene går først, i samme omgang: med dem er beviset borte for alle fire. Så slettes filene.
    trial er prøvebeviset. */
export async function removeProof(n: number, trial = false): Promise<void> {
  if (trial) return removeTrial(n);
  const month = two(n);
  const content = doc(db, REAL.contents, month);
  const found = proofContentFrom((await insist(() => getDoc(content))).data())?.files.map(({ path }) => path) ?? [];
  const paths = [...new Set([...(leaving.get(month) ?? []), ...found])];
  leaving.set(month, paths);
  const batch = writeBatch(db);
  batch.delete(content);
  batch.delete(doc(db, REAL.status, month));
  batch.delete(doc(db, "reactions", month));
  await insist(() => batch.commit());
  leaving.delete(month);
  tidy(paths);
}

/** Sletter én fil, og sier fra når det ikke går. En fil som ikke finnes, er alt slettet. */
async function removeStored(kit: StorageKit, path: string): Promise<void> {
  try {
    await kit.sdk.deleteObject(kit.sdk.ref(kit.storage, path));
  } catch (error) {
    if (codeOf(error) !== "storage/object-not-found") throw error;
  }
}

/** Hermans stempel og kommentar. Erstatter det som sto der. Kaster NoContactError når serveren ikke kan nås. */
export async function stampProof(n: number, input: { stamp: Stamp; comment: string }): Promise<void> {
  const reaction = { stamp: input.stamp, comment: input.comment, stampedAt: serverTimestamp() };
  await insist(() => setDoc(doc(db, "reactions", two(n)), reaction));
}
