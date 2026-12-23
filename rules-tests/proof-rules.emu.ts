import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, type RulesTestEnvironment, type TokenOptions } from "@firebase/rules-unit-testing";
import firebase from "firebase/compat/app";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { THUMB_MAX, THUMB_PATTERN, isThumb } from "../src/lib/thumb";
import { STAMPS } from "../src/types";
import {
  AUDIENCE,
  GUEST_LIST,
  HERMAN,
  HOUR,
  MINSTEMANN,
  MINUTE,
  MOR,
  OTHERS,
  PAPASAN,
  STRANGER,
  THUMB,
  UNKNOWN_ROLE,
  YEAR,
  connect,
  fill,
  fromNow,
  googleToken,
} from "./emulator";

/* Reglene for bevis, prøvd mot Firestore-emulatoren: levering (proofs og proofContents i
   samme omgang), deling, lesing av innholdet og Hermans stempel (reactions).
   Hver test som skal nektes, endrer akkurat én ting fra en test som slipper gjennom. */

type Db = firebase.firestore.Firestore;
type Fields = Record<string, unknown>;

/* Regelfila som tekst, for det som ikke lar seg prøve med forsøk: at lista over stempler ikke
   har fått et ekstra, og at mønsteret for det lille bildet er det samme som siden bruker. */
const RULES = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");

const SERVER = { source: "server" } as const;
const serverTime = () => firebase.firestore.FieldValue.serverTimestamp();

let env: RulesTestEnvironment;

/* Databasen før hver test:
   01 åpnet, ikke levert. Det er måneden Papasan leverer i disse testene.
   02 levert, ikke delt.   03 levert, delt og stemplet.   04 levert og delt, ikke stemplet.
   05 åpner om et år.      06 har ikke noe dokument.
   07 har tekst i opensAt. 08 mangler opensAt.
   09 har innhold, men ikke noe bevis. 10 har et bevis der shared er teksten "true".
   11 har et bevis, men ikke noe innhold.
   Hermans prøvebevis (trialProofs og trialProofContents): 02 er levert og ikke delt, 03 er
   levert og delt, 09 har innhold uten bevis. I 01 er det ikke noe.
   00 er lydprøven: åpnet, ikke levert.
   13, 1, 0 og januar er åpnede måneder med navn som ikke er en måned. */
const FILES = [{ path: "proof/01/a", type: "image/png", size: 1 }];
const CONTENT: Fields = { text: "Tekst", files: FILES, thumb: THUMB };
const opened = (title: string): Fields => ({ title, text: "Tekst", opensAt: fromNow(-HOUR) });

beforeAll(async () => {
  env = await connect();
});

beforeEach(async () => {
  await fill(env, {
    ...GUEST_LIST,
    "months/01": opened("Test januar"),
    "months/02": opened("Test februar"),
    "months/03": opened("Test mars"),
    "months/04": opened("Test april"),
    "months/05": { title: "Test mai", text: "Tekst", opensAt: fromNow(YEAR) },
    "months/07": { title: "Test juli", text: "Tekst", opensAt: "2020-01-01T00:00:00.000Z" },
    "months/08": { title: "Test august", text: "Tekst" },
    "months/09": opened("Test september"),
    "months/10": opened("Test oktober"),
    "months/11": opened("Test november"),
    "months/13": opened("Test"),
    "months/1": opened("Test"),
    "months/00": opened("Test lydprøve"),
    "months/0": opened("Test"),
    "months/januar": opened("Test"),
    "proofs/02": { deliveredAt: fromNow(-MINUTE), shared: false },
    "proofs/03": { deliveredAt: fromNow(-MINUTE), shared: true },
    "proofs/04": { deliveredAt: fromNow(-MINUTE), shared: true },
    "proofs/10": { deliveredAt: fromNow(-MINUTE), shared: "true" },
    "proofs/11": { deliveredAt: fromNow(-MINUTE), shared: false },
    /* Mars er en video, og har ikke noe lite bilde. */
    "proofContents/02": { text: "Tekst februar", files: [{ path: "proof/02/a", type: "image/png", size: 1 }], thumb: THUMB },
    "proofContents/03": { text: "Tekst mars", files: [{ path: "proof/03/a", type: "video/mp4", size: 2 }], thumb: "" },
    "proofContents/04": { text: "Tekst april", files: [{ path: "proof/04/a", type: "image/png", size: 1 }], thumb: THUMB },
    "proofContents/09": { text: "Tekst september", files: [{ path: "proof/09/a", type: "image/png", size: 1 }], thumb: THUMB },
    "proofContents/10": { text: "Tekst oktober", files: [{ path: "proof/10/a", type: "image/png", size: 1 }], thumb: THUMB },
    "reactions/03": { stamp: "godkjent", comment: "Tekst", stampedAt: fromNow(-MINUTE) },
    "trialProofs/02": { deliveredAt: fromNow(-MINUTE), shared: false },
    "trialProofs/03": { deliveredAt: fromNow(-MINUTE), shared: true },
    "trialProofContents/02": { ...CONTENT, text: "Prøve februar" },
    "trialProofContents/03": { ...CONTENT, text: "Prøve mars" },
    "trialProofContents/09": { ...CONTENT, text: "Prøve september" },
  });
});

afterAll(async () => {
  await env.cleanup();
});

/** Databasen slik den ser ut for en som er logget inn med Google og har en bekreftet adresse. */
function google(email: string, overrides: TokenOptions = {}): Db {
  return env.authenticatedContext(`uid-${email.toLowerCase()}`, googleToken(email, overrides)).firestore();
}

function signedOut(): Db {
  return env.unauthenticatedContext().firestore();
}

/** De som aldri skal slippe til: ikke logget inn, ikke på lista, ukjent rolle, ubekreftet
    adresse, og en annen innlogging enn Google. De to siste er Papasan og Herman selv. */
function outsiders(): [string, Db][] {
  return [
    ["ikke logget inn", signedOut()],
    ["fremmed", google(STRANGER)],
    ["ukjent rolle", google(UNKNOWN_ROLE)],
    ["Papasan, ubekreftet adresse", google(PAPASAN, { email_verified: false })],
    ["Papasan, med passord", google(PAPASAN, { firebase: { sign_in_provider: "password" } })],
    ["Herman, ubekreftet adresse", google(HERMAN, { email_verified: false })],
    ["Herman, med passord", google(HERMAN, { firebase: { sign_in_provider: "password" } })],
  ];
}

type Parts = { proof?: Fields | null; content?: Fields | null };

/** Leveringen slik siden gjør den: innholdet og selve leveringen i samme omgang.
    null utelater det ene dokumentet. into er samlingene det leveres til. */
function deliver(
  db: Db,
  month: string,
  parts: Parts = {},
  into: { proofs: string; contents: string } = { proofs: "proofs", contents: "proofContents" },
): Promise<void> {
  const proof = parts.proof === undefined ? { deliveredAt: serverTime(), shared: false } : parts.proof;
  const content = parts.content === undefined ? CONTENT : parts.content;
  const batch = db.batch();
  if (content) batch.set(db.doc(`${into.contents}/${month}`), content);
  if (proof) batch.set(db.doc(`${into.proofs}/${month}`), proof);
  return batch.commit();
}

const NEW_CONTENT: Fields = { text: "Ny tekst", files: [{ path: "proof/02/ny", type: "image/jpeg", size: 5 }], thumb: "" };

type Change = { proof?: Fields | null; content?: Fields; unstamp?: boolean };

/** Endringen slik siden gjør den: innholdet skrives om, og beviset får changedAt i samme omgang.
    unstamp tar stempelet med. */
function change(
  db: Db,
  month: string,
  { proof = { shared: false, changedAt: serverTime() }, content = NEW_CONTENT, unstamp = false }: Change = {},
  into: { proofs: string; contents: string } = { proofs: "proofs", contents: "proofContents" },
): Promise<void> {
  const batch = db.batch();
  batch.set(db.doc(`${into.contents}/${month}`), content);
  if (proof) batch.update(db.doc(`${into.proofs}/${month}`), proof);
  if (unstamp) batch.delete(db.doc(`reactions/${month}`));
  return batch.commit();
}

/** Papasan tar beviset bort, slik siden gjør det: innholdet, beviset og stempelet i samme omgang. */
function remove(db: Db, month: string): Promise<void> {
  const batch = db.batch();
  for (const name of ["proofContents", "proofs", "reactions"]) batch.delete(db.doc(`${name}/${month}`));
  return batch.commit();
}

/** Prøveleveringen, slik siden gjør den for Herman: det samme, til samlingene for seg selv. */
function tryOut(db: Db, month: string, parts: Parts = {}): Promise<void> {
  return deliver(db, month, parts, { proofs: "trialProofs", contents: "trialProofContents" });
}

/** Slettingen av et prøvebevis, slik siden gjør den: begge dokumentene i samme omgang. */
function clearTrial(db: Db, month: string): Promise<void> {
  const batch = db.batch();
  batch.delete(db.doc(`trialProofContents/${month}`));
  batch.delete(db.doc(`trialProofs/${month}`));
  return batch.commit();
}

/** Stempelet slik siden skriver det. */
function stamp(db: Db, month: string, fields: Fields = {}): Promise<void> {
  return db.doc(`reactions/${month}`).set({ stamp: "raatt", comment: "Tekst", stampedAt: serverTime(), ...fields });
}

/** Det som ligger i databasen, lest forbi reglene. */
async function stored(path: string): Promise<Fields | undefined> {
  let fields: Fields | undefined;
  await env.withSecurityRulesDisabled(async (context) => {
    fields = (await context.firestore().doc(path).get()).data();
  });
  return fields;
}

/** Tar bort en levering forbi reglene, så samme måned kan leveres en gang til i samme test. */
async function undo(month: string): Promise<void> {
  await env.withSecurityRulesDisabled(async (context) => {
    await context.firestore().doc(`proofs/${month}`).delete();
    await context.firestore().doc(`proofContents/${month}`).delete();
  });
}

function text(length: number): string {
  return "a".repeat(length);
}

function files(count: number): Fields[] {
  return Array.from({ length: count }, (_, i) => ({ path: `proof/01/${i}`, type: "image/png", size: 1 }));
}

const JPEG_START = "data:image/jpeg;base64,/9j/";

/** Et lite bilde med riktig form, akkurat så mange tegn langt. */
function thumb(length: number): string {
  return JPEG_START + "A".repeat(length - JPEG_START.length);
}

describe("Papasan leverer et bevis", () => {
  it("får levere for en måned som har åpnet, og tidspunktet er serverens", async () => {
    const before = Date.now();
    await assertSucceeds(deliver(google(PAPASAN), "01"));
    const proof = await stored("proofs/01");
    expect(Object.keys(proof!).sort()).toEqual(["deliveredAt", "shared"]);
    expect(proof!.shared).toBe(false);
    const deliveredAt = (proof!.deliveredAt as firebase.firestore.Timestamp).toMillis();
    expect(Math.abs(deliveredAt - before)).toBeLessThan(MINUTE);
    expect(await stored("proofContents/01")).toEqual(CONTENT);
  });

  it("får velge at det er delt med en gang", async () => {
    await assertSucceeds(deliver(google(PAPASAN), "01", { proof: { deliveredAt: serverTime(), shared: true } }));
    expect((await stored("proofs/01"))!.shared).toBe(true);
  });

  it("får levere selv om adressen i tokenen har store bokstaver", async () => {
    await assertSucceeds(deliver(google("Papasan@Example.COM"), "01"));
  });

  it("får levere for lydprøven, og for den første og den siste måneden i året", async () => {
    await env.withSecurityRulesDisabled((context) => context.firestore().doc("months/12").set(opened("Test desember")));
    for (const month of ["00", "01", "12"]) await assertSucceeds(deliver(google(PAPASAN), month));
  });

  it("ingen andre får levere: verken Herman, mor, minstemann eller noen utenfor", async () => {
    for (const email of OTHERS) await assertFails(deliver(google(email), "01"));
    for (const [who, db] of outsiders()) await assertFails(deliver(db, "01")).catch(() => expect.fail(who));
    expect(await stored("proofs/01")).toBeUndefined();
    expect(await stored("proofContents/01")).toBeUndefined();
  });

  it("ingen andre får levere, heller ikke der innholdet ligger fra før og bare rollen står i veien", async () => {
    /* 09 har innhold uten bevis. Da trengs ikke innholdet i samme omgang, og regelen for
       proofs er den eneste som blir spurt. */
    const proof = { deliveredAt: serverTime(), shared: false };
    for (const email of OTHERS) await assertFails(google(email).doc("proofs/09").set(proof));
    for (const [who, db] of outsiders()) await assertFails(db.doc("proofs/09").set(proof)).catch(() => expect.fail(who));
    await assertSucceeds(google(PAPASAN).doc("proofs/09").set(proof));
  });

  it("får ikke levere for en måned som ikke har åpnet", async () => {
    await assertFails(deliver(google(PAPASAN), "05"));
  });

  it("får ikke levere for en måned uten dokument, eller der opensAt mangler eller er tekst", async () => {
    for (const month of ["06", "07", "08"]) await assertFails(deliver(google(PAPASAN), month));
  });

  it("får ikke levere under et navn som ikke er en måned, selv om det finnes en åpnet måned med det navnet", async () => {
    for (const month of ["13", "1", "0", "januar"]) await assertFails(deliver(google(PAPASAN), month));
  });

  it("får ikke levere uten innholdet i samme omgang", async () => {
    await assertFails(deliver(google(PAPASAN), "01", { content: null }));
    await assertFails(google(PAPASAN).doc("proofs/01").set({ deliveredAt: serverTime(), shared: false }));
  });

  it("får ikke levere med et annet tidspunkt enn serverens", async () => {
    for (const deliveredAt of [fromNow(0), fromNow(-HOUR), fromNow(HOUR), "2027-01-20T18:30:00.000Z", null]) {
      await assertFails(deliver(google(PAPASAN), "01", { proof: { deliveredAt, shared: false } }));
    }
  });

  it("får ikke levere uten at shared er sann eller usann", async () => {
    for (const shared of ["true", 1, null, { ja: true }]) {
      await assertFails(deliver(google(PAPASAN), "01", { proof: { deliveredAt: serverTime(), shared } }));
    }
  });

  it("får ikke legge andre felt i proofs, og ikke utelate noen", async () => {
    const db = google(PAPASAN);
    await assertFails(deliver(db, "01", { proof: { deliveredAt: serverTime(), shared: false, text: "Tekst" } }));
    await assertFails(deliver(db, "01", { proof: { deliveredAt: serverTime(), shared: false, files: FILES } }));
    await assertFails(deliver(db, "01", { proof: { deliveredAt: serverTime() } }));
    await assertFails(deliver(db, "01", { proof: { shared: false } }));
  });

  it("får ikke levere to ganger for samme måned", async () => {
    await assertSucceeds(deliver(google(PAPASAN), "01"));
    await assertFails(deliver(google(PAPASAN), "01"));
    await assertFails(deliver(google(PAPASAN), "02"));
    await assertFails(deliver(google(PAPASAN), "03"));
  });

  it("grensen i tid: åpner om ett minutt er nei, åpnet for ett sekund siden er ja", async () => {
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc("months/01").update({ opensAt: fromNow(MINUTE) }),
    );
    await assertFails(deliver(google(PAPASAN), "01"));
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc("months/01").update({ opensAt: fromNow(-1000) }),
    );
    await assertSucceeds(deliver(google(PAPASAN), "01"));
  });

  it("grensen i tid er skarp: en måned som åpner om fem sekunder, kan ikke leveres", async () => {
    /* Ett minutt alene ville ikke oppdaget en regel som slipper ham inn et halvt minutt for tidlig. */
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc("months/01").update({ opensAt: fromNow(5000) }),
    );
    await assertFails(deliver(google(PAPASAN), "01"));
  });

  it("det er ingen frist: en måned som åpnet for over et år siden, kan fortsatt leveres", async () => {
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc("months/01").update({ opensAt: fromNow(-2 * YEAR) }),
    );
    await assertSucceeds(deliver(google(PAPASAN), "01"));
  });
});

describe("Innholdet i beviset når det skrives", () => {
  it("teksten kan være tom, og kan være 2000 tegn", async () => {
    await assertSucceeds(deliver(google(PAPASAN), "01", { content: { ...CONTENT, text: "" } }));
    await undo("01");
    await assertSucceeds(deliver(google(PAPASAN), "01", { content: { ...CONTENT, text: text(2000) } }));
  });

  it("teksten kan ikke være 2001 tegn, og ikke noe annet enn tekst", async () => {
    const db = google(PAPASAN);
    await assertFails(deliver(db, "01", { content: { ...CONTENT, text: text(2001) } }));
    for (const bad of [7, null, ["Tekst"], { a: "Tekst" }]) {
      await assertFails(deliver(db, "01", { content: { ...CONTENT, text: bad } }));
    }
  });

  it("det kan være én fil, og det kan være tjue", async () => {
    await assertSucceeds(deliver(google(PAPASAN), "01", { content: { ...CONTENT, files: files(1) } }));
    await undo("01");
    await assertSucceeds(deliver(google(PAPASAN), "01", { content: { ...CONTENT, files: files(20) } }));
  });

  it("det kan ikke være ingen filer, ikke tjueen, og ikke noe annet enn en liste", async () => {
    const db = google(PAPASAN);
    await assertFails(deliver(db, "01", { content: { ...CONTENT, files: [] } }));
    await assertFails(deliver(db, "01", { content: { ...CONTENT, files: files(21) } }));
    for (const bad of ["proof/01/a", { 0: FILES[0] }, 1, null]) {
      await assertFails(deliver(db, "01", { content: { ...CONTENT, files: bad } }));
    }
  });

  it("får ikke ha andre felt, og ikke mangle noen", async () => {
    const db = google(PAPASAN);
    /* Et fjerde felt, og så hvert av de tre borte, ett om gangen. */
    await assertFails(deliver(db, "01", { content: { text: "Tekst", files: FILES, thumb: THUMB, shared: true } }));
    await assertFails(deliver(db, "01", { content: { text: "Tekst", thumb: THUMB } }));
    await assertFails(deliver(db, "01", { content: { files: FILES, thumb: THUMB } }));
    await assertFails(deliver(db, "01", { content: { text: "Tekst", files: FILES } }));
    for (const extra of ["shared", "thumbs", "url", "deliveredAt"]) {
      await assertFails(deliver(db, "01", { content: { ...CONTENT, [extra]: THUMB } })).catch(() => expect.fail(extra));
    }
    expect(await stored("proofContents/01")).toBeUndefined();
    expect(await stored("proofs/01")).toBeUndefined();
    /* Akkurat de tre går. */
    await assertSucceeds(deliver(db, "01", { content: { text: "Tekst", files: FILES, thumb: THUMB } }));
  });

  it("kan ikke skrives alene, uten leveringen i samme omgang", async () => {
    await assertFails(deliver(google(PAPASAN), "01", { proof: null }));
    await assertFails(google(PAPASAN).doc("proofContents/01").set(CONTENT));
  });

  it("kan ikke skrives etter at måneden er levert, heller ikke når innholdet mangler", async () => {
    /* 11 er levert uten innhold. Da er det for sent å legge det til. */
    await assertFails(google(PAPASAN).doc("proofContents/11").set(CONTENT));
    await assertFails(deliver(google(PAPASAN), "11"));
  });

  it("kan ikke endres eller slettes alene, heller ikke av Papasan", async () => {
    for (const email of [PAPASAN, HERMAN, MOR]) {
      const content = google(email).doc("proofContents/02");
      await assertFails(content.update({ text: "Ny tekst" }));
      await assertFails(content.update({ files: files(2) }));
      await assertFails(content.set(CONTENT));
      await assertFails(content.delete());
    }
    for (const email of [PAPASAN, HERMAN]) {
      const shared = google(email).doc("proofContents/03");
      await assertFails(shared.update({ text: "Ny tekst" }));
      await assertFails(shared.delete());
    }
  });

  it("kan ikke endres eller slettes alene av noen av de fire, verken når det er delt eller ikke", async () => {
    for (const month of ["02", "03"]) {
      for (const email of [PAPASAN, HERMAN, MOR, MINSTEMANN]) {
        const content = google(email).doc(`proofContents/${month}`);
        const who = `${email} ${month}`;
        await assertFails(content.update({ text: "Ny tekst" })).catch(() => expect.fail(who));
        await assertFails(content.update({ files: files(2) })).catch(() => expect.fail(who));
        await assertFails(content.set(CONTENT)).catch(() => expect.fail(who));
        await assertFails(content.delete()).catch(() => expect.fail(who));
      }
    }
    expect(await stored("proofContents/02")).toMatchObject({ text: "Tekst februar" });
    expect(await stored("proofContents/03")).toMatchObject({ text: "Tekst mars" });
  });

  it("kan ikke endres eller slettes av noen utenfor", async () => {
    for (const [who, db] of outsiders()) {
      await assertFails(db.doc("proofContents/03").update({ text: "Ny tekst" })).catch(() => expect.fail(who));
      await assertFails(db.doc("proofContents/03").delete()).catch(() => expect.fail(who));
    }
    expect(await stored("proofContents/03")).toMatchObject({ text: "Tekst mars" });
  });

  it("kan ikke byttes ut i samme omgang som en levering, der innholdet ligger fra før", async () => {
    /* 09 har innhold uten bevis. Leveringen alene går for Papasan, men ikke når innholdet
       endres samtidig: da ville det som blir levert, ikke vært det som lå der. */
    const db = google(PAPASAN);
    await assertFails(deliver(db, "09"));
    const batch = db.batch();
    batch.update(db.doc("proofContents/09"), { text: "Ny tekst" });
    batch.set(db.doc("proofs/09"), { deliveredAt: serverTime(), shared: false });
    await assertFails(batch.commit());
    expect(await stored("proofContents/09")).toMatchObject({ text: "Tekst september" });
    expect(await stored("proofs/09")).toBeUndefined();
  });
});

describe("Det lille bildet i beviset når det skrives", () => {
  /* Alt som ikke skal slippe inn som lite bilde. Havnet noe av dette i databasen, ville det
     blitt satt rett inn i en <img> hos de andre tre. */
  const rest = "A".repeat(100);
  const refused: [string, unknown][] = [
    ["HTML i base64", `data:text/html;base64,${rest}`],
    ["HTML som tekst", "data:text/html,<script>alert(1)</script>"],
    ["SVG i base64", `data:image/svg+xml;base64,${rest}`],
    ["SVG som tekst", 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>'],
    ["PNG", `data:image/png;base64,iVBORw0KGgo${rest}`],
    ["GIF", `data:image/gif;base64,R0lGODlh${rest}`],
    ["WebP", `data:image/webp;base64,UklGR${rest}`],
    ["image/jpg", `data:image/jpg;base64,/9j/${rest}`],
    ["ukjent innhold", `data:application/octet-stream;base64,/9j/${rest}`],
    ["javascript", "javascript:alert(1)"],
    ["javascript med en JPEG-URL bak", `javascript:alert(1)//${JPEG_START}${rest}`],
    ["en https-adresse", "https://example.com/bilde.jpg"],
    ["en adresse uten protokoll", "//example.com/bilde.jpg"],
    ["en blob-adresse", "blob:https://example.com/0a1b2c"],
    ["en sti i Storage", "proof/01/a"],
    ["bare base64", `/9j/${rest}`],
    ["mellomrom foran", ` ${JPEG_START}${rest}`],
    ["mellomrom bak", `${JPEG_START}${rest} `],
    ["linjeskift bak", `${JPEG_START}${rest}\n`],
    ["linjeskift foran", `\n${JPEG_START}${rest}`],
    ["en adresse på neste linje", `${JPEG_START}${rest}\nhttps://example.com/`],
    ["en JPEG-URL på andre linje", `https://example.com/\n${JPEG_START}${rest}`],
    ["et anførselstegn og et attributt", `${JPEG_START}${rest}" onerror="alert(1)`],
    ["noe etter #", `${JPEG_START}${rest}#x`],
    ["mellomrom i base64", `${JPEG_START}AAAA AAAA`],
    ["base64 for adresser", `${JPEG_START}AAAA-AAAA_`],
    ["prosenttegn", `${JPEG_START}AAAA%2F`],
    ["tre likhetstegn", `${JPEG_START}${rest}===`],
    ["likhetstegn midt i", `${JPEG_START}==AAAA`],
    ["ingenting etter begynnelsen", JPEG_START],
    ["bare likhetstegn etter begynnelsen", `${JPEG_START}=`],
    ["store bokstaver", `DATA:IMAGE/JPEG;BASE64,/9j/${rest}`],
    ["et tegnsett", `data:image/jpeg;charset=utf-8;base64,/9j/${rest}`],
    ["ikke base64", `data:image/jpeg,/9j/${rest}`],
    ["begynner ikke som en JPEG-fil", `data:image/jpeg;base64,${rest}`],
    ["en PNG som kaller seg JPEG", `data:image/jpeg;base64,iVBORw0KGgo${rest}`],
    ["bokstaver utenfor ASCII", `${JPEG_START}${rest}æøå`],
    ["30 001 tegn", thumb(30_001)],
    ["100 000 tegn", thumb(100_000)],
    ["et tall", 7],
    ["null", null],
    ["sann", true],
    ["en liste", [THUMB]],
    ["et kart", { url: THUMB }],
    ["et tidspunkt", new Date()],
  ];

  /* Og det som skal slippe inn. */
  const accepted: [string, string][] = [
    ["tomt: beviset har ikke noe bilde", ""],
    ["begynnelsen av en JPEG-fil", THUMB],
    ["uten likhetstegn", `${JPEG_START}${rest}`],
    ["ett likhetstegn", `${JPEG_START}${rest}A=`],
    ["to likhetstegn", `${JPEG_START}${rest}==`],
    ["pluss og skråstrek", `${JPEG_START}+/+/${rest}`],
    ["ett tegn etter begynnelsen", `${JPEG_START}A`],
    ["30 000 tegn", thumb(30_000)],
  ];

  it("tar et bilde som er en data-URL med JPEG i base64, og tar det tomme", async () => {
    for (const [what, value] of accepted) {
      await assertSucceeds(deliver(google(PAPASAN), "01", { content: { ...CONTENT, thumb: value } })).catch(() =>
        expect.fail(what),
      );
      expect((await stored("proofContents/01"))?.thumb, what).toBe(value);
      await undo("01");
    }
  });

  it("nekter alt annet, og da leveres ingenting", async () => {
    const db = google(PAPASAN);
    for (const [what, value] of refused) {
      await assertFails(deliver(db, "01", { content: { ...CONTENT, thumb: value } })).catch(() => expect.fail(what));
    }
    expect(await stored("proofContents/01")).toBeUndefined();
    expect(await stored("proofs/01")).toBeUndefined();
    /* Det var bildet som sto i veien: med et bilde som går, går leveringen. */
    await assertSucceeds(deliver(db, "01"));
  });

  it("gjelder likt for Hermans prøvebevis: de samme bildene går, og de samme nektes", async () => {
    const db = google(HERMAN);
    for (const [what, value] of refused) {
      await assertFails(tryOut(db, "01", { content: { ...CONTENT, thumb: value } })).catch(() => expect.fail(what));
    }
    expect(await stored("trialProofs/01")).toBeUndefined();
    for (const [what, value] of accepted) {
      await assertSucceeds(tryOut(db, "01", { content: { ...CONTENT, thumb: value } })).catch(() => expect.fail(what));
      await assertSucceeds(clearTrial(db, "01"));
    }
  });

  it("må være der: et bevis uten feltet thumb nektes", async () => {
    await assertFails(deliver(google(PAPASAN), "01", { content: { text: "Tekst", files: FILES } }));
    expect(await stored("proofs/01")).toBeUndefined();
  });

  it("grensen er skarp: 30 000 tegn er ja, 30 001 er nei", async () => {
    expect(THUMB_MAX).toBe(30_000);
    await assertFails(deliver(google(PAPASAN), "01", { content: { ...CONTENT, thumb: thumb(THUMB_MAX + 1) } }));
    await assertSucceeds(deliver(google(PAPASAN), "01", { content: { ...CONTENT, thumb: thumb(THUMB_MAX) } }));
    expect((await stored("proofContents/01"))?.thumb).toHaveLength(30_000);
  });

  it("siden og reglene er enige: det siden kaller et lite bilde, tar reglene, og ingenting annet enn det og det tomme", () => {
    /* deliver i src/data/proof.ts skriver bare det isThumb slipper gjennom, og ellers det
       tomme. Var siden strengere enn reglene, gjorde det ingenting. Var den slakkere, ville
       serveren nektet hele beviset. */
    for (const [what, value] of accepted) expect(isThumb(value), what).toBe(value !== "");
    for (const [what, value] of refused) expect(isThumb(value), what).toBe(false);
  });

  it("regelen har akkurat mønsteret og grensen siden har", () => {
    /* Forsøkene over kan ikke finne alt et slakkere mønster ville sluppet gjennom. */
    const pattern = /request\.resource\.data\.thumb\.matches\('([^']*)'\)/.exec(RULES);
    expect(pattern?.[1]).toBe(THUMB_PATTERN);
    const limit = /request\.resource\.data\.thumb\.size\(\) <= (\d+)/.exec(RULES);
    expect(Number(limit?.[1])).toBe(THUMB_MAX);
    expect(RULES).toContain("request.resource.data.thumb is string");
    expect(RULES).toContain("hasExactly(['text', 'files', 'thumb'])");
    /* Feltet nevnes bare i kravene til innholdet: ingen regel for lesing ser på det. */
    const mentions = RULES.split("\n").filter((line) => !line.trim().startsWith("//") && line.includes("thumb"));
    expect(mentions).toHaveLength(5);
  });

  it("ingen andre får levere, heller ikke med et bilde som går", async () => {
    for (const email of [HERMAN, ...AUDIENCE, STRANGER, UNKNOWN_ROLE]) {
      for (const value of ["", THUMB]) {
        await assertFails(deliver(google(email), "01", { content: { ...CONTENT, thumb: value } })).catch(() =>
          expect.fail(email),
        );
      }
    }
    expect(await stored("proofContents/01")).toBeUndefined();
  });

  it("kan ikke legges til, byttes eller tas bort alene etterpå, av noen", async () => {
    for (const month of ["02", "03"]) {
      for (const email of [PAPASAN, HERMAN, MOR, MINSTEMANN]) {
        const content = google(email).doc(`proofContents/${month}`);
        const who = `${email} ${month}`;
        await assertFails(content.update({ thumb: thumb(200) })).catch(() => expect.fail(who));
        await assertFails(content.update({ thumb: "" })).catch(() => expect.fail(who));
        await assertFails(content.update({ thumb: firebase.firestore.FieldValue.delete() })).catch(() => expect.fail(who));
      }
    }
    expect(await stored("proofContents/02")).toMatchObject({ text: "Tekst februar", thumb: THUMB });
    expect(await stored("proofContents/03")).toMatchObject({ text: "Tekst mars", thumb: "" });
  });
});

describe("Hvem som får lese det lille bildet", () => {
  /* Bildet ligger i samme dokument som resten av innholdet, så det følger beviset: den som
     ikke får lese beviset, får heller ikke bildet. */
  it("Papasan får det med sitt eget bevis, delt eller ikke", async () => {
    const unshared = await assertSucceeds(google(PAPASAN).doc("proofContents/02").get(SERVER));
    expect(unshared.data()?.thumb).toBe(THUMB);
    const shared = await assertSucceeds(google(PAPASAN).doc("proofContents/04").get(SERVER));
    expect(shared.data()?.thumb).toBe(THUMB);
  });

  it("Herman, mor og minstemann får det når beviset er delt, og ikke før", async () => {
    for (const email of OTHERS) {
      await assertFails(google(email).doc("proofContents/02").get(SERVER)).catch(() => expect.fail(email));
      const shared = await assertSucceeds(google(email).doc("proofContents/04").get(SERVER));
      expect(shared.data()?.thumb, email).toBe(THUMB);
    }
    await assertSucceeds(google(PAPASAN).doc("proofs/02").update({ shared: true }));
    for (const email of OTHERS) {
      const now = await assertSucceeds(google(email).doc("proofContents/02").get(SERVER));
      expect(now.data()?.thumb, email).toBe(THUMB);
    }
  });

  it("det står ikke i proofs, som alle fire får lese", async () => {
    await assertSucceeds(deliver(google(PAPASAN), "01"));
    for (const email of [PAPASAN, ...OTHERS]) {
      const proof = await assertSucceeds(google(email).doc("proofs/01").get(SERVER));
      expect(Object.keys(proof.data() ?? {}).sort(), email).toEqual(["deliveredAt", "shared"]);
      const all = await assertSucceeds(google(email).collection("proofs").get(SERVER));
      for (const one of all.docs) expect(JSON.stringify(one.data()), email).not.toContain("data:image");
    }
    /* Og Papasan får ikke legge det der. */
    await undo("01");
    const withThumb = { deliveredAt: serverTime(), shared: false, thumb: THUMB };
    await assertFails(deliver(google(PAPASAN), "01", { proof: withThumb }));
  });

  it("ingen utenfor får det, selv når beviset er delt", async () => {
    for (const [who, db] of outsiders()) {
      await assertFails(db.doc("proofContents/04").get(SERVER)).catch(() => expect.fail(who));
    }
  });
});

describe("Papasan deler et bevis som var «bare jeg»", () => {
  it("får dele det, og ingenting annet endres", async () => {
    const before = await stored("proofs/02");
    await assertSucceeds(google(PAPASAN).doc("proofs/02").update({ shared: true }));
    const after = await stored("proofs/02");
    expect(after!.shared).toBe(true);
    expect(after!.deliveredAt).toEqual(before!.deliveredAt);
  });

  it("ingen andre får dele det", async () => {
    for (const email of OTHERS) await assertFails(google(email).doc("proofs/02").update({ shared: true }));
    for (const [who, db] of outsiders()) {
      await assertFails(db.doc("proofs/02").update({ shared: true })).catch(() => expect.fail(who));
    }
    expect((await stored("proofs/02"))!.shared).toBe(false);
  });

  it("får ikke ta delingen tilbake", async () => {
    await assertFails(google(PAPASAN).doc("proofs/03").update({ shared: false }));
    await assertSucceeds(google(PAPASAN).doc("proofs/02").update({ shared: true }));
    await assertFails(google(PAPASAN).doc("proofs/02").update({ shared: false }));
  });

  it("får ikke dele det som allerede er delt, eller skrive noe annet enn sann i shared", async () => {
    const db = google(PAPASAN);
    await assertFails(db.doc("proofs/03").update({ shared: true }));
    await assertFails(db.doc("proofs/02").update({ shared: false }));
    await assertFails(db.doc("proofs/02").update({ shared: "true" }));
    await assertFails(db.doc("proofs/02").update({ shared: 1 }));
    /* I 10 er shared teksten "true". Det er ikke usann, så det kan ikke deles. */
    await assertFails(db.doc("proofs/10").update({ shared: true }));
  });

  it("får ikke endre noe annet samtidig", async () => {
    const proof = google(PAPASAN).doc("proofs/02");
    await assertFails(proof.update({ shared: true, deliveredAt: serverTime() }));
    await assertFails(proof.update({ shared: true, deliveredAt: fromNow(0) }));
    await assertFails(proof.update({ shared: true, text: "Tekst" }));
    await assertFails(proof.update({ shared: true, deliveredAt: firebase.firestore.FieldValue.delete() }));
    await assertFails(proof.set({ shared: true }));
    await assertFails(proof.update({ deliveredAt: serverTime() }));
  });

  it("får ikke dele et bevis som ikke finnes", async () => {
    await assertFails(google(PAPASAN).doc("proofs/01").update({ shared: true }));
    await assertFails(google(PAPASAN).doc("proofs/01").set({ shared: true }, { merge: true }));
  });

  it("ingen får slette et bevis mens innholdet blir liggende", async () => {
    for (const email of [PAPASAN, HERMAN, MOR, MINSTEMANN]) {
      await assertFails(google(email).doc("proofs/02").delete());
      await assertFails(google(email).doc("proofs/03").delete());
    }
  });
});

describe("Papasan endrer et bevis som er levert", () => {
  it("får endre innholdet, og når det ble levert, står fast", async () => {
    const before = await stored("proofs/02");
    const now = Date.now();
    await assertSucceeds(change(google(PAPASAN), "02"));
    const after = await stored("proofs/02");
    expect(Object.keys(after!).sort()).toEqual(["changedAt", "deliveredAt", "shared"]);
    expect(after!.deliveredAt).toEqual(before!.deliveredAt);
    expect(after!.shared).toBe(false);
    expect(Math.abs((after!.changedAt as firebase.firestore.Timestamp).toMillis() - now)).toBeLessThan(MINUTE);
    expect(await stored("proofContents/02")).toEqual(NEW_CONTENT);
  });

  it("får endre det så mange ganger han vil", async () => {
    for (let i = 0; i < 3; i++) await assertSucceeds(change(google(PAPASAN), "02"));
  });

  it("får gjøre det i en måned som er levert for lenge siden, og for lydprøven", async () => {
    await assertSucceeds(deliver(google(PAPASAN), "00"));
    await assertSucceeds(change(google(PAPASAN), "00"));
  });

  it("stempelet står når beviset fortsatt er delt", async () => {
    await assertSucceeds(change(google(PAPASAN), "03", { proof: { shared: true, changedAt: serverTime() } }));
    expect(await stored("reactions/03")).toMatchObject({ stamp: "godkjent" });
  });

  it("får gjøre det til «bare jeg», bare når stempelet går i samme omgang", async () => {
    const mine = { proof: { shared: false, changedAt: serverTime() } };
    await assertFails(change(google(PAPASAN), "03", mine));
    expect(await stored("proofs/03")).toMatchObject({ shared: true });
    await assertSucceeds(change(google(PAPASAN), "03", { ...mine, unstamp: true }));
    expect(await stored("proofs/03")).toMatchObject({ shared: false });
    expect(await stored("reactions/03")).toBeUndefined();
    /* Uten stempel går det også, både når slettingen er med og ikke. */
    await assertSucceeds(change(google(PAPASAN), "04", { ...mine, unstamp: true }));
    await assertSucceeds(change(google(PAPASAN), "04", { proof: { shared: true, changedAt: serverTime() } }));
    await assertSucceeds(change(google(PAPASAN), "04", mine));
  });

  it("det som ble «bare jeg», er stengt for de andre igjen", async () => {
    await assertSucceeds(google(MOR).doc("proofContents/04").get(SERVER));
    await assertSucceeds(change(google(PAPASAN), "04", { proof: { shared: false, changedAt: serverTime() } }));
    for (const email of OTHERS) await assertFails(google(email).doc("proofContents/04").get(SERVER));
    await assertFails(stamp(google(HERMAN), "04"));
  });

  it("får ikke ta med seg stempelet på et bevis som fortsatt er delt", async () => {
    const shared = { proof: { shared: true, changedAt: serverTime() }, unstamp: true };
    await assertFails(change(google(PAPASAN), "03", shared));
    expect(await stored("reactions/03")).toMatchObject({ stamp: "godkjent" });
  });

  it("får ikke flytte dagen det ble levert, eller si noe annet enn serverens tid om endringen", async () => {
    const db = google(PAPASAN);
    for (const proof of [
      { shared: false, changedAt: fromNow(-1000) },
      { shared: false, changedAt: null },
      { shared: false },
      { shared: false, changedAt: serverTime(), deliveredAt: serverTime() },
      { shared: false, changedAt: serverTime(), deliveredAt: fromNow(-HOUR) },
      { shared: false, changedAt: serverTime(), deliveredAt: firebase.firestore.FieldValue.delete() },
      { shared: "false", changedAt: serverTime() },
      { shared: false, changedAt: serverTime(), text: "Tekst" },
    ]) {
      await assertFails(change(db, "02", { proof })).catch(() => expect.fail(Object.keys(proof).join()));
    }
    expect(await stored("proofContents/02")).toMatchObject({ text: "Tekst februar" });
  });

  it("innholdet må være slik det må være når det leveres", async () => {
    const bad: [string, Fields][] = [
      ["ingen filer", { ...NEW_CONTENT, files: [] }],
      ["for mange filer", { ...NEW_CONTENT, files: files(21) }],
      ["for lang tekst", { ...NEW_CONTENT, text: text(2001) }],
      ["et bilde som ikke er et bilde", { ...NEW_CONTENT, thumb: "https://example.com/a.jpg" }],
      ["for stort bilde", { ...NEW_CONTENT, thumb: thumb(THUMB_MAX + 1) }],
      ["et felt for mye", { ...NEW_CONTENT, shared: true }],
      ["et felt for lite", { text: "Tekst", files: FILES }],
    ];
    for (const month of ["02", "03"]) {
      const proof = { shared: month === "03", changedAt: serverTime() };
      for (const [what, content] of bad) {
        await assertFails(change(google(PAPASAN), month, { content, proof })).catch(() => expect.fail(`${what} ${month}`));
      }
      await assertSucceeds(change(google(PAPASAN), month, { proof, content: { ...NEW_CONTENT, files: files(20) } }));
    }
  });

  it("innholdet kan ikke skrives om uten at det står i proofs at det er endret", async () => {
    await assertFails(change(google(PAPASAN), "02", { proof: null }));
    /* Heller ikke rett etter en endring: da er changedAt ikke lenger nå. */
    await assertSucceeds(change(google(PAPASAN), "02"));
    await assertFails(change(google(PAPASAN), "02", { proof: null }));
    await assertFails(google(PAPASAN).doc("proofContents/02").update({ text: "Ny tekst" }));
    /* Eller sammen med en deling: den sier ikke at noe er endret. */
    await assertFails(change(google(PAPASAN), "02", { proof: { shared: true } }));
  });

  it("får ikke endre noe som ikke er levert", async () => {
    await assertFails(change(google(PAPASAN), "01"));
    await assertFails(change(google(PAPASAN), "09"));
    expect(await stored("proofs/01")).toBeUndefined();
  });

  it("en levering nummer to kan ikke gå for å være en endring", async () => {
    await assertFails(deliver(google(PAPASAN), "02", { proof: { deliveredAt: serverTime(), shared: false, changedAt: serverTime() } }));
    await assertFails(deliver(google(PAPASAN), "01", { proof: { deliveredAt: serverTime(), shared: false, changedAt: serverTime() } }));
  });

  it("ingen andre får endre det", async () => {
    const others: [string, Db][] = [...OTHERS.map((email): [string, Db] => [email, google(email)]), ...outsiders()];
    for (const [who, db] of others) {
      for (const month of ["02", "03"]) {
        const proof = { shared: month === "03", changedAt: serverTime() };
        await assertFails(change(db, month, { proof })).catch(() => expect.fail(`${who} ${month}`));
        await assertFails(db.doc(`proofs/${month}`).update({ changedAt: serverTime() })).catch(() => expect.fail(who));
      }
    }
    expect(await stored("proofContents/02")).toMatchObject({ text: "Tekst februar" });
    expect(await stored("proofContents/03")).toMatchObject({ text: "Tekst mars" });
  });
});

describe("Papasan tar et bevis bort", () => {
  it("får ta det bort, delt eller ikke, stemplet eller ikke, og så levere på nytt", async () => {
    const db = google(PAPASAN);
    for (const month of ["02", "03", "04"]) {
      await assertSucceeds(remove(db, month));
      for (const path of ["proofs", "proofContents", "reactions"]) {
        expect(await stored(`${path}/${month}`), `${path}/${month}`).toBeUndefined();
      }
      await assertSucceeds(deliver(db, month));
    }
  });

  it("det går også når det ikke er noe der, så et nytt forsøk går bra", async () => {
    await assertSucceeds(remove(google(PAPASAN), "01"));
    await assertSucceeds(remove(google(PAPASAN), "11"));
  });

  it("alt må gå i samme omgang: ingenting av det blir liggende igjen", async () => {
    const db = google(PAPASAN);
    const paths = { proof: "proofs/03", content: "proofContents/03", stamp: "reactions/03" };
    for (const left of ["proof", "content", "stamp"] as const) {
      const batch = db.batch();
      for (const [what, path] of Object.entries(paths)) if (what !== left) batch.delete(db.doc(path));
      await assertFails(batch.commit()).catch(() => expect.fail(`uten ${left}`));
    }
    for (const path of Object.values(paths)) expect(await stored(path), path).toBeDefined();
  });

  it("måneden selv blir stående, og kan ikke tas bort", async () => {
    await assertSucceeds(remove(google(PAPASAN), "02"));
    expect(await stored("months/02")).toMatchObject({ title: "Test februar" });
    await assertFails(google(PAPASAN).doc("months/02").delete());
  });

  it("ingen andre får ta det bort", async () => {
    const others: [string, Db][] = [...OTHERS.map((email): [string, Db] => [email, google(email)]), ...outsiders()];
    for (const [who, db] of others) {
      for (const month of ["02", "03"]) await assertFails(remove(db, month)).catch(() => expect.fail(`${who} ${month}`));
    }
    expect(await stored("proofs/02")).toBeDefined();
    expect(await stored("reactions/03")).toBeDefined();
  });
});

describe("Hvem som får lese innholdet i et bevis", () => {
  it("Papasan leser sitt eget, delt eller ikke", async () => {
    const db = google(PAPASAN);
    const unshared = await assertSucceeds(db.doc("proofContents/02").get(SERVER));
    expect(unshared.data()).toMatchObject({ text: "Tekst februar" });
    const shared = await assertSucceeds(db.doc("proofContents/03").get(SERVER));
    expect(shared.data()).toMatchObject({ text: "Tekst mars" });
    const none = await assertSucceeds(db.doc("proofContents/01").get(SERVER));
    expect(none.exists).toBe(false);
    await assertSucceeds(db.doc("proofContents/09").get(SERVER));
  });

  it("Herman, mor og minstemann leser det når det er delt", async () => {
    for (const email of OTHERS) {
      const shared = await assertSucceeds(google(email).doc("proofContents/03").get(SERVER));
      expect(shared.data(), email).toMatchObject({ text: "Tekst mars", files: [{ path: "proof/03/a" }] });
    }
  });

  it("Herman, mor og minstemann leser det ikke når det ikke er delt", async () => {
    for (const email of OTHERS) await assertFails(google(email).doc("proofContents/02").get(SERVER));
  });

  it("Herman, mor og minstemann leser det så snart Papasan har delt det", async () => {
    await assertSucceeds(google(PAPASAN).doc("proofs/02").update({ shared: true }));
    for (const email of OTHERS) await assertSucceeds(google(email).doc("proofContents/02").get(SERVER));
  });

  it("de tre får nei når beviset mangler, og når shared ikke er nøyaktig sann", async () => {
    for (const email of OTHERS) {
      const db = google(email);
      /* 01: verken bevis eller innhold. 09: innhold uten bevis. 10: shared er teksten "true". */
      await assertFails(db.doc("proofContents/01").get(SERVER));
      await assertFails(db.doc("proofContents/09").get(SERVER));
      await assertFails(db.doc("proofContents/10").get(SERVER));
    }
  });

  it("ingen utenfor leser det, selv når det er delt", async () => {
    for (const [who, db] of outsiders()) {
      await assertFails(db.doc("proofContents/03").get(SERVER)).catch(() => expect.fail(who));
    }
  });

  it("ingen får lese hele samlingen i ett, heller ikke Papasan", async () => {
    for (const email of [PAPASAN, HERMAN, MOR, MINSTEMANN]) {
      const contents = google(email).collection("proofContents");
      await assertFails(contents.get(SERVER));
      await assertFails(contents.limit(1).get(SERVER));
      await assertFails(contents.where(firebase.firestore.FieldPath.documentId(), "==", "03").get(SERVER));
    }
  });

  it("ingen utenfor får lese hele samlingen i ett", async () => {
    for (const [who, db] of outsiders()) {
      await assertFails(db.collection("proofContents").get(SERVER)).catch(() => expect.fail(who));
      await assertFails(db.collection("proofContents").limit(1).get(SERVER)).catch(() => expect.fail(who));
    }
  });

  it("et stempel åpner ikke innholdet: det gjør bare delingen", async () => {
    /* Et stempel på et bevis som ikke er delt, kan bare være lagt inn forbi reglene. */
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc("reactions/02").set({ stamp: "raatt", comment: "Tekst", stampedAt: fromNow(-MINUTE) }),
    );
    for (const email of OTHERS) await assertFails(google(email).doc("proofContents/02").get(SERVER));
  });
});

describe("Hermans stempel og kommentar", () => {
  it("alle fire får lese dem, ett og ett og alle i ett", async () => {
    for (const email of [PAPASAN, HERMAN, MOR, MINSTEMANN]) {
      const db = google(email);
      const one = await assertSucceeds(db.doc("reactions/03").get(SERVER));
      expect(one.data(), email).toMatchObject({ stamp: "godkjent", comment: "Tekst" });
      const none = await assertSucceeds(db.doc("reactions/04").get(SERVER));
      expect(none.exists).toBe(false);
      const all = await assertSucceeds(db.collection("reactions").get(SERVER));
      expect(all.docs.map((reaction) => reaction.id)).toEqual(["03"]);
    }
  });

  it("ingen utenfor får lese dem", async () => {
    for (const [who, db] of outsiders()) {
      await assertFails(db.doc("reactions/03").get(SERVER)).catch(() => expect.fail(who));
      await assertFails(db.collection("reactions").get(SERVER)).catch(() => expect.fail(who));
    }
  });

  it("Herman får stemple et delt bevis, med hvert av de tre stemplene", async () => {
    for (const mark of ["raatt", "godkjent", "tvilsomt"]) {
      await assertSucceeds(stamp(google(HERMAN), "04", { stamp: mark }));
      expect((await stored("reactions/04"))!.stamp).toBe(mark);
    }
    const written = await stored("reactions/04");
    expect(Object.keys(written!).sort()).toEqual(["comment", "stamp", "stampedAt"]);
    expect(Math.abs((written!.stampedAt as firebase.firestore.Timestamp).toMillis() - Date.now())).toBeLessThan(MINUTE);
  });

  it("Herman får endre stempelet og kommentaren etterpå", async () => {
    const db = google(HERMAN);
    await assertSucceeds(stamp(db, "03", { stamp: "tvilsomt", comment: "Ny tekst" }));
    expect(await stored("reactions/03")).toMatchObject({ stamp: "tvilsomt", comment: "Ny tekst" });
    await assertSucceeds(db.doc("reactions/03").update({ comment: "", stampedAt: serverTime() }));
    expect(await stored("reactions/03")).toMatchObject({ stamp: "tvilsomt", comment: "" });
  });

  it("kommentaren kan være tom, og kan være 1000 tegn", async () => {
    await assertSucceeds(stamp(google(HERMAN), "04", { comment: "" }));
    await assertSucceeds(stamp(google(HERMAN), "04", { comment: text(1000) }));
  });

  it("ingen andre får stemple: verken Papasan, mor, minstemann eller noen utenfor", async () => {
    for (const email of [PAPASAN, ...AUDIENCE]) {
      await assertFails(stamp(google(email), "04"));
      await assertFails(stamp(google(email), "03"));
    }
    for (const [who, db] of outsiders()) await assertFails(stamp(db, "04")).catch(() => expect.fail(who));
    expect(await stored("reactions/04")).toBeUndefined();
  });

  it("Herman får ikke stemple et bevis som ikke er delt, eller en måned uten bevis", async () => {
    const db = google(HERMAN);
    await assertFails(stamp(db, "02"));
    await assertFails(stamp(db, "01"));
    /* I 10 er shared teksten "true". Det er ikke delt. */
    await assertFails(stamp(db, "10"));
  });

  it("Herman får stemple så snart Papasan har delt", async () => {
    await assertFails(stamp(google(HERMAN), "02"));
    await assertSucceeds(google(PAPASAN).doc("proofs/02").update({ shared: true }));
    await assertSucceeds(stamp(google(HERMAN), "02"));
  });

  it("stempelet må være ett av de tre", async () => {
    for (const bad of ["bra", "RAATT", "rått", "", 1, null, ["raatt"]]) {
      await assertFails(stamp(google(HERMAN), "04", { stamp: bad }));
    }
  });

  it("regelen kjenner akkurat de tre stemplene siden kjenner", () => {
    /* Et fjerde stempel i regelen ville ikke forsøkene over oppdaget: de kan ikke gjette navnet. */
    const list = /request\.resource\.data\.stamp in \[([^\]]*)\]/.exec(RULES);
    const inRule = (list?.[1] ?? "").split(",").map((value) => value.trim().replace(/^'|'$/g, ""));
    expect(inRule.sort()).toEqual([...STAMPS].sort());
  });

  it("kommentaren må være tekst på høyst 1000 tegn", async () => {
    for (const bad of [text(1001), 7, null, ["Tekst"]]) {
      await assertFails(stamp(google(HERMAN), "04", { comment: bad }));
    }
  });

  it("tidspunktet må være serverens", async () => {
    for (const bad of [fromNow(0), fromNow(-HOUR), "2027-01-20T18:30:00.000Z", null]) {
      await assertFails(stamp(google(HERMAN), "04", { stampedAt: bad }));
    }
    /* En endring som lar det gamle tidspunktet stå, er også nei. */
    await assertFails(google(HERMAN).doc("reactions/03").update({ comment: "Ny tekst" }));
  });

  it("får ikke ha andre felt, og ikke mangle noen", async () => {
    const reaction = google(HERMAN).doc("reactions/04");
    await assertFails(reaction.set({ stamp: "raatt", comment: "Tekst", stampedAt: serverTime(), shared: true }));
    await assertFails(reaction.set({ stamp: "raatt", stampedAt: serverTime() }));
    await assertFails(reaction.set({ stamp: "raatt", comment: "Tekst" }));
    await assertFails(reaction.set({ comment: "Tekst", stampedAt: serverTime() }));
  });

  it("ingen får slette et stempel på et bevis som fortsatt er delt", async () => {
    for (const email of [PAPASAN, HERMAN, MOR, MINSTEMANN]) {
      await assertFails(google(email).doc("reactions/03").delete());
    }
  });

  it("ingen andre får endre ett og ett felt i et stempel som ligger der", async () => {
    /* Hele stempelet på nytt er prøvd over. Her er det bare kommentaren, bare stempelet eller
       bare tidspunktet som byttes, slik en regel for «svar» eller «rettelse» kunne åpnet for. */
    const others: [string, Db][] = [
      ...[PAPASAN, ...AUDIENCE].map((email): [string, Db] => [email, google(email)]),
      ...outsiders(),
    ];
    for (const [who, db] of others) {
      const reaction = db.doc("reactions/03");
      await assertFails(reaction.update({ comment: "Ny tekst" })).catch(() => expect.fail(who));
      await assertFails(reaction.update({ stamp: "raatt" })).catch(() => expect.fail(who));
      await assertFails(reaction.update({ stampedAt: serverTime() })).catch(() => expect.fail(who));
    }
    expect(await stored("reactions/03")).toMatchObject({ stamp: "godkjent", comment: "Tekst" });
  });

  it("ingen utenfor får slette et stempel", async () => {
    for (const [who, db] of outsiders()) {
      await assertFails(db.doc("reactions/03").delete()).catch(() => expect.fail(who));
    }
    expect(await stored("reactions/03")).toMatchObject({ stamp: "godkjent" });
  });
});

describe("Det reglene for bevis ikke nevner", () => {
  it("ingen får lese eller skrive under et bevis, et innhold eller et stempel", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc("proofContents/03/filer/a").set({ a: 1 });
      await context.firestore().doc("reactions/03/svar/a").set({ a: 1 });
    });
    for (const email of [PAPASAN, HERMAN, MOR, MINSTEMANN]) {
      const db = google(email);
      await assertFails(db.doc("proofContents/03/filer/a").get(SERVER));
      await assertFails(db.collection("proofContents/03/filer").get(SERVER));
      await assertFails(db.doc("proofContents/03/filer/ny").set({ a: 1 }));
      await assertFails(db.doc("reactions/03/svar/a").get(SERVER));
      await assertFails(db.doc("reactions/03/svar/ny").set({ a: 1 }));
    }
  });

  it("ingen får endre, slette eller lese i ett det som ligger under et innhold eller et stempel", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc("proofContents/03/filer/a").set({ a: 1 });
      await context.firestore().doc("reactions/03/svar/a").set({ a: 1 });
    });
    for (const email of [PAPASAN, HERMAN, MOR, MINSTEMANN]) {
      const db = google(email);
      for (const path of ["proofContents/03/filer/a", "reactions/03/svar/a"]) {
        await assertFails(db.doc(path).update({ a: 2 })).catch(() => expect.fail(`${email} ${path}`));
        await assertFails(db.doc(path).delete()).catch(() => expect.fail(`${email} ${path}`));
      }
      await assertFails(db.collection("reactions/03/svar").get(SERVER));
      await assertFails(db.collection("proofContents/03/filer").get(SERVER));
    }
    expect(await stored("proofContents/03/filer/a")).toEqual({ a: 1 });
    expect(await stored("reactions/03/svar/a")).toEqual({ a: 1 });
  });

  it("ingen utenfor får lese eller skrive under et innhold eller et stempel", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc("proofContents/03/filer/a").set({ a: 1 });
      await context.firestore().doc("reactions/03/svar/a").set({ a: 1 });
    });
    for (const [who, db] of outsiders()) {
      for (const path of ["proofContents/03/filer/a", "reactions/03/svar/a"]) {
        await assertFails(db.doc(path).get(SERVER)).catch(() => expect.fail(who));
        await assertFails(db.doc(path).set({ a: 2 })).catch(() => expect.fail(who));
        await assertFails(db.doc(path).delete()).catch(() => expect.fail(who));
      }
      await assertFails(db.collection("proofContents/03/filer").get(SERVER)).catch(() => expect.fail(who));
      await assertFails(db.collection("reactions/03/svar").get(SERVER)).catch(() => expect.fail(who));
    }
  });
});

describe("Hermans prøvebevis", () => {
  /** Alle som ikke er Herman, og Herman selv med feil i innloggingen. */
  function notHerman(): [string, Db][] {
    return [...[PAPASAN, ...AUDIENCE].map((email): [string, Db] => [email, google(email)]), ...outsiders()];
  }

  it("Herman får levere, og tidspunktet er serverens", async () => {
    const before = Date.now();
    await assertSucceeds(tryOut(google(HERMAN), "01"));
    const proof = await stored("trialProofs/01");
    expect(Object.keys(proof!).sort()).toEqual(["deliveredAt", "shared"]);
    expect(proof!.shared).toBe(false);
    expect(Math.abs((proof!.deliveredAt as firebase.firestore.Timestamp).toMillis() - before)).toBeLessThan(MINUTE);
    expect(await stored("trialProofContents/01")).toEqual(CONTENT);
    /* Papasans måned er ikke rørt. */
    expect(await stored("proofs/01")).toBeUndefined();
    expect(await stored("proofContents/01")).toBeUndefined();
  });

  it("Herman får lese dem: leveringene ett og ett og alle i ett, innholdet bare ett og ett", async () => {
    const db = google(HERMAN);
    for (const month of ["02", "03"]) await assertSucceeds(db.doc(`trialProofs/${month}`).get(SERVER));
    expect((await assertSucceeds(db.doc("trialProofs/01").get(SERVER))).exists).toBe(false);
    const all = await assertSucceeds(db.collection("trialProofs").get(SERVER));
    expect(all.docs.map((proof) => proof.id)).toEqual(["02", "03"]);
    const content = await assertSucceeds(db.doc("trialProofContents/02").get(SERVER));
    expect(content.data()).toMatchObject({ text: "Prøve februar", thumb: THUMB });
    expect((await assertSucceeds(db.doc("trialProofContents/01").get(SERVER))).exists).toBe(false);
    await assertFails(db.collection("trialProofContents").get(SERVER));
    await assertFails(db.collection("trialProofContents").limit(1).get(SERVER));
  });

  it("ingen andre får lese dem, heller ikke når prøvebeviset er delt", async () => {
    for (const [who, db] of notHerman()) {
      for (const month of ["01", "02", "03"]) {
        await assertFails(db.doc(`trialProofs/${month}`).get(SERVER)).catch(() => expect.fail(`${who} ${month}`));
        await assertFails(db.doc(`trialProofContents/${month}`).get(SERVER)).catch(() => expect.fail(`${who} ${month}`));
      }
      for (const name of ["trialProofs", "trialProofContents"]) {
        await assertFails(db.collection(name).get(SERVER)).catch(() => expect.fail(`${who} ${name}`));
        await assertFails(db.collection(name).limit(1).get(SERVER)).catch(() => expect.fail(`${who} ${name}`));
      }
    }
  });

  it("ingen andre får levere, dele, endre eller slette dem", async () => {
    const proof = { deliveredAt: serverTime(), shared: false };
    for (const [who, db] of notHerman()) {
      await assertFails(tryOut(db, "01")).catch(() => expect.fail(who));
      /* 09 har innhold fra før. Da er det bare rollen som står i veien. */
      await assertFails(db.doc("trialProofs/09").set(proof)).catch(() => expect.fail(who));
      await assertFails(db.doc("trialProofs/02").update({ shared: true })).catch(() => expect.fail(who));
      await assertFails(db.doc("trialProofContents/02").update({ text: "Ny tekst" })).catch(() => expect.fail(who));
      for (const path of ["trialProofs/02", "trialProofs/03", "trialProofContents/02", "trialProofContents/03"]) {
        await assertFails(db.doc(path).delete()).catch(() => expect.fail(`${who} ${path}`));
      }
      await assertFails(clearTrial(db, "02")).catch(() => expect.fail(who));
    }
    expect(await stored("trialProofs/01")).toBeUndefined();
    expect(await stored("trialProofs/02")).toMatchObject({ shared: false });
    expect(await stored("trialProofContents/02")).toMatchObject({ text: "Prøve februar" });
    await assertSucceeds(google(HERMAN).doc("trialProofs/09").set(proof));
  });

  it("Herman får prøve før måneden har åpnet, men Papasan får fortsatt ikke levere", async () => {
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc("months/01").update({ opensAt: fromNow(MINUTE) }),
    );
    await assertSucceeds(tryOut(google(HERMAN), "01"));
    await assertFails(deliver(google(PAPASAN), "01"));
    expect(await stored("proofs/01")).toBeUndefined();
    /* Prøven gir ham heller ingen vei inn blant de ekte. */
    await assertFails(deliver(google(HERMAN), "01"));
  });

  it("måneden må hete noe riktig, som når Papasan leverer", async () => {
    for (const month of ["13", "1", "0", "januar"]) {
      await assertFails(tryOut(google(HERMAN), month)).catch(() => expect.fail(month));
    }
  });

  it("leveringen har de samme kravene som Papasans", async () => {
    const db = google(HERMAN);
    const good = { deliveredAt: serverTime(), shared: false };
    const bad: [string, Parts][] = [
      ["uten innhold", { content: null }],
      ["uten leveringen", { proof: null }],
      ["et annet tidspunkt", { proof: { ...good, deliveredAt: fromNow(0) } }],
      ["shared er tekst", { proof: { ...good, shared: "true" } }],
      ["et felt for mye", { proof: { ...good, trial: true } }],
      ["et felt for lite", { proof: { deliveredAt: serverTime() } }],
      ["for lang tekst", { content: { ...CONTENT, text: text(2001) } }],
      ["teksten er et tall", { content: { ...CONTENT, text: 7 } }],
      ["ingen filer", { content: { ...CONTENT, files: [] } }],
      ["for mange filer", { content: { ...CONTENT, files: files(21) } }],
      ["filene er ikke en liste", { content: { ...CONTENT, files: "trial/01/a" } }],
      ["et felt for mye i innholdet", { content: { ...CONTENT, shared: true } }],
      ["innhold uten thumb", { content: { text: "Tekst", files: FILES } }],
    ];
    for (const [what, parts] of bad) await assertFails(tryOut(db, "01", parts)).catch(() => expect.fail(what));
    expect(await stored("trialProofs/01")).toBeUndefined();
    expect(await stored("trialProofContents/01")).toBeUndefined();
    const longest = { proof: { ...good, shared: true }, content: { ...CONTENT, text: text(2000), files: files(20) } };
    await assertSucceeds(tryOut(db, "01", longest));
  });

  it("kravene står ett sted i regelfila, og brukes både til Papasans bevis og til prøvebeviset", () => {
    /* Forsøkene over kan ikke finne alt som ville vært forskjellig med to kopier. */
    const uses = (rule: string) => RULES.split("\n").filter((line) => !line.trim().startsWith("//") && line.includes(`&& ${rule}`));
    expect(uses("isDelivery(month)")).toHaveLength(2);
    expect(uses("hasOpened(month)")).toEqual([expect.stringContaining("hasRole('papasan')")]);
    /* Innholdet: levert og endret, for hver av de to. */
    expect(uses("isContent()")).toHaveLength(4);
    const calls = (rule: string) =>
      RULES.split("\n").filter((line) => !/^\s*(\/\/|function )/.test(line) && line.includes(rule));
    expect(calls("isSharing()")).toHaveLength(2);
    expect(calls("isChange()")).toHaveLength(2);
  });

  it("Herman får ikke levere to ganger, og ikke endre innholdet alene etterpå", async () => {
    const db = google(HERMAN);
    await assertSucceeds(tryOut(db, "01"));
    for (const month of ["01", "02", "03"]) await assertFails(tryOut(db, month));
    await assertFails(db.doc("trialProofContents/02").update({ text: "Ny tekst" }));
    await assertFails(db.doc("trialProofContents/02").set(CONTENT));
  });

  it("Herman får dele det, én vei, og ingenting annet samtidig", async () => {
    const proof = google(HERMAN).doc("trialProofs/02");
    await assertFails(proof.update({ shared: true, deliveredAt: serverTime() }));
    await assertFails(proof.update({ shared: true, text: "Tekst" }));
    await assertFails(proof.update({ shared: "true" }));
    const before = await stored("trialProofs/02");
    await assertSucceeds(proof.update({ shared: true }));
    expect(await stored("trialProofs/02")).toEqual({ ...before, shared: true });
    await assertFails(proof.update({ shared: false }));
    await assertFails(google(HERMAN).doc("trialProofs/01").update({ shared: true }));
  });

  it("Herman får endre det, begge veier, og bare sitt eget", async () => {
    const into = { proofs: "trialProofs", contents: "trialProofContents" };
    const db = google(HERMAN);
    const before = await stored("trialProofs/03");
    await assertSucceeds(change(db, "03", {}, into));
    expect(await stored("trialProofs/03")).toMatchObject({ shared: false, deliveredAt: before!.deliveredAt });
    expect(await stored("trialProofContents/03")).toEqual(NEW_CONTENT);
    await assertSucceeds(change(db, "03", { proof: { shared: true, changedAt: serverTime() } }, into));
    /* Papasans mars er urørt. */
    expect(await stored("proofContents/03")).toMatchObject({ text: "Tekst mars" });
    await assertFails(change(db, "03", { proof: { shared: true, changedAt: fromNow(-1000) } }, into));
    await assertFails(change(db, "03", { content: { ...NEW_CONTENT, files: [] } }, into));
    await assertFails(change(db, "03", { proof: null }, into));
    await assertFails(change(db, "01", {}, into));
    for (const [who, other] of notHerman()) await assertFails(change(other, "03", {}, into)).catch(() => expect.fail(who));
  });

  it("Herman får slette det, delt eller ikke, og så levere på nytt", async () => {
    const db = google(HERMAN);
    for (const month of ["02", "03"]) {
      await assertSucceeds(clearTrial(db, month));
      expect(await stored(`trialProofs/${month}`)).toBeUndefined();
      expect(await stored(`trialProofContents/${month}`)).toBeUndefined();
      await assertSucceeds(tryOut(db, month));
    }
  });

  it("å slette går også når det ikke er noe der, eller bare det ene dokumentet", async () => {
    const db = google(HERMAN);
    await assertSucceeds(clearTrial(db, "01"));
    await assertSucceeds(clearTrial(db, "09"));
    expect(await stored("trialProofContents/09")).toBeUndefined();
  });

  it("prøvebeviset er aldri et ekte bevis: Herman får ikke levere et, dele et eller slette et", async () => {
    const db = google(HERMAN);
    await assertFails(deliver(db, "01"));
    /* Heller ikke halvt om halvt, der det ene dokumentet ligger blant prøvebevisene. */
    await assertFails(deliver(db, "01", {}, { proofs: "proofs", contents: "trialProofContents" }));
    await assertFails(deliver(db, "01", {}, { proofs: "trialProofs", contents: "proofContents" }));
    await assertFails(db.doc("proofs/02").update({ shared: true }));
    for (const path of ["proofs/02", "proofs/03", "proofContents/02", "proofContents/03", "reactions/03"]) {
      await assertFails(db.doc(path).delete()).catch(() => expect.fail(path));
    }
    expect(await stored("proofs/01")).toBeUndefined();
    expect(await stored("trialProofs/01")).toBeUndefined();
  });

  it("et delt prøvebevis åpner ingenting blant de ekte, og kan ikke stemples", async () => {
    const db = google(HERMAN);
    await assertSucceeds(tryOut(db, "01", { proof: { deliveredAt: serverTime(), shared: true } }));
    await assertFails(stamp(db, "01"));
    await assertFails(db.doc("proofContents/01").get(SERVER));
    await assertSucceeds(db.doc("trialProofs/02").update({ shared: true }));
    await assertFails(stamp(db, "02"));
    for (const email of OTHERS) await assertFails(google(email).doc("proofContents/02").get(SERVER));
  });

  it("prøvebeviset står ikke i veien for Papasan, og hans bevis ikke i veien for prøven", async () => {
    await assertSucceeds(tryOut(google(HERMAN), "01"));
    await assertSucceeds(deliver(google(PAPASAN), "01"));
    await assertSucceeds(tryOut(google(HERMAN), "04"));
    await assertSucceeds(clearTrial(google(HERMAN), "01"));
    expect(await stored("proofs/01")).toMatchObject({ shared: false });
    expect(await stored("proofContents/01")).toEqual(CONTENT);
  });

  it("ingen får lese eller skrive under et prøvebevis, heller ikke Herman", async () => {
    const paths = ["trialProofs/03/filer/a", "trialProofContents/03/filer/a"];
    await env.withSecurityRulesDisabled(async (context) => {
      for (const path of paths) await context.firestore().doc(path).set({ a: 1 });
    });
    for (const [who, db] of [["Herman", google(HERMAN)] as [string, Db], ...notHerman()]) {
      for (const path of paths) {
        await assertFails(db.doc(path).get(SERVER)).catch(() => expect.fail(`${who} ${path}`));
        await assertFails(db.doc(path).set({ a: 2 })).catch(() => expect.fail(`${who} ${path}`));
        await assertFails(db.doc(path).delete()).catch(() => expect.fail(`${who} ${path}`));
      }
    }
  });
});
