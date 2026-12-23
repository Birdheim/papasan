import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { GoogleAuthProvider, signInWithCredential, signOut } from "firebase/auth";
import firebase from "firebase/compat/app";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DeliveryCancelled,
  DeliveryRefused,
  deliver,
  fileUrl,
  loadProofContent,
  removeProof,
  removeTrial,
  shareProof,
  stampProof,
  type Delivery,
  type DeliveryProgress,
} from "../src/data/proof";
import { loadTour } from "../src/data/tour";
import { auth, proofsOn } from "../src/firebase";
import { NoContactError, type Role } from "../src/types";
import {
  BUCKET,
  GUEST_LIST,
  HERMAN,
  HOUR,
  MINSTEMANN,
  MINUTE,
  MOR,
  PAPASAN,
  STRANGER,
  THUMB,
  YEAR,
  clearAccounts,
  connect,
  fill,
  fillBucket,
  fromNow,
  mustBeEmulated,
  storedUnder,
} from "./emulator";

/* Sidens egen kode for bevis (src/data/proof.ts) mot alle tre emulatorene: innlogging slik
   vinduet gjør det, opplasting til Storage, og skriving og lesing gjennom reglene. */

type Fields = Record<string, unknown>;
type Timestamp = firebase.firestore.Timestamp;

let env: RulesTestEnvironment;

const IN_MAY = new Date("2027-05-20T12:00:00Z");
const DELIVERED = new Date("2027-01-20T18:30:00.000Z");

/* Et filnavn som aldri skal dukke opp noe sted: verken i en sti, i databasen eller i konsollen. */
const NAME = "FILNAVN-SOM-IKKE-SKAL-VISES";
const TEXT = "Tekst\nmed to linjer";

const THE_OTHERS: [string, Role][] = [
  [HERMAN, "herman"],
  [MOR, "mor"],
  [MINSTEMANN, "minstemann"],
];

/* Februar har det lille bildet til plakaten. Mars har ikke noe: der står feltet tomt i
   databasen, og siden leser det som at bildet mangler. */
const FEBRUARY = {
  text: "Tekst februar",
  files: [
    { path: "proof/02/a", type: "image/png", size: 8 },
    { path: "proof/02/b", type: "video/mp4", size: 16 },
  ],
  thumb: THUMB,
};
const MARCH = { text: "Tekst mars", files: [{ path: "proof/03/a", type: "image/png", size: 8 }], thumb: "" };
const MARCH_READ = { ...MARCH, thumb: null };

/** Lager det lille bildet, i stedet for lerretet nettleseren har og Node ikke har. */
const withThumb = async () => THUMB;

function bytes(size: number, first = 1): Uint8Array<ArrayBuffer> {
  const content = new Uint8Array(size);
  for (let i = 0; i < size; i++) content[i] = (first + i) % 251;
  return content;
}

/** En fil slik telefonen gir den: innhold, navn og type. */
function file(size: number, type: string, first = 1): File {
  return new File([bytes(size, first)], `${NAME}-${first}`, { type });
}

/* Før hver test: 01 og 05 har åpnet og er ikke levert. 02 er levert og ikke delt.
   03 er levert og delt. 04 åpner om et år. */
beforeAll(async () => {
  mustBeEmulated(auth);
  env = await connect();
});

beforeEach(async () => {
  await signOut(auth);
  await clearAccounts();
  await fill(env, {
    ...GUEST_LIST,
    "months/01": { title: "Test januar", text: "Tekst januar", opensAt: fromNow(-HOUR) },
    "months/02": { title: "Test februar", text: "Tekst februar", opensAt: fromNow(-HOUR) },
    "months/03": { title: "Test mars", text: "Tekst mars", opensAt: fromNow(-HOUR) },
    "months/04": { title: "Test april", text: "Tekst april", opensAt: fromNow(YEAR) },
    "months/05": { title: "Test mai", text: "Tekst mai", opensAt: fromNow(-HOUR) },
    "proofs/02": { deliveredAt: DELIVERED, shared: false },
    "proofs/03": { deliveredAt: DELIVERED, shared: true },
    "proofContents/02": FEBRUARY,
    "proofContents/03": MARCH,
  });
  await fillBucket(env, {
    "proof/02/a": { bytes: bytes(8, 20), contentType: "image/png" },
    "proof/02/b": { bytes: bytes(16, 30), contentType: "video/mp4" },
    "proof/03/a": { bytes: bytes(8, 40), contentType: "image/png" },
  });
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  await signOut(auth);
  await clearAccounts();
  await env.cleanup();
});

/** Logger inn slik Googles vindu gjør det mot emulatoren: med en liksom-token fra Google. */
async function signIn(email: string): Promise<void> {
  await signOut(auth);
  const fromGoogle = JSON.stringify({ sub: `google-${email.toLowerCase()}`, email, email_verified: true });
  await signInWithCredential(auth, GoogleAuthProvider.credential(fromGoogle));
}

/** Det som ligger i databasen, lest forbi reglene. */
async function stored(path: string): Promise<Fields | undefined> {
  let fields: Fields | undefined;
  await env.withSecurityRulesDisabled(async (context) => {
    fields = (await context.firestore().doc(path).get()).data();
  });
  return fields;
}

/** Fila slik den ligger i bøtta, lest forbi reglene: type, størrelse og innhold. */
async function storedFile(path: string): Promise<{ contentType: string; size: number; content: Uint8Array }> {
  let found!: { contentType: string; size: number; content: Uint8Array };
  await env.withSecurityRulesDisabled(async (context) => {
    const ref = context.storage(`gs://${BUCKET}`).ref(path);
    const metadata = await ref.getMetadata();
    const response = await fetch(await ref.getDownloadURL());
    found = {
      contentType: metadata.contentType ?? "",
      size: metadata.size,
      content: new Uint8Array(await response.arrayBuffer()),
    };
  });
  return found;
}

/** Venter til opprydningen etter et forsøk er ferdig: den går i bakgrunnen. */
async function emptied(folder: string, left: string[] = []): Promise<void> {
  await vi.waitFor(async () => expect(await storedUnder(env, folder)).toEqual(left), { timeout: 10_000, interval: 100 });
}

/** Alt som er skrevet i konsollen. Der skal det bare stå koder. */
function logged(spy: ReturnType<typeof vi.spyOn>): string {
  return JSON.stringify(spy.mock.calls);
}

describe("bevis er slått på med emulatorene", () => {
  it("proofsOn er sann", () => {
    expect(proofsOn).toBe(true);
  });
});

describe("deliver: Papasan leverer et bevis", () => {
  it("laster opp filene, skriver begge dokumentene og melder framdrift helt fram", async () => {
    await signIn(PAPASAN);
    /* Én liten fil, og én som er stor nok til å lastes opp i flere biter. */
    const small = file(1000, "image/png", 1);
    const large = file(700 * 1024, "video/mp4", 2);
    const total = small.size + large.size;
    const seen: DeliveryProgress[] = [];
    const before = Date.now();

    await deliver(1, { files: [small, large], text: TEXT, shared: false }, (progress) => seen.push({ ...progress })).done;

    expect(seen[0]).toEqual({ sent: 0, total });
    expect(seen.at(-1)).toEqual({ sent: total, total });
    expect(seen.every((progress) => progress.total === total)).toBe(true);
    expect(seen.every((progress, i) => i === 0 || progress.sent >= seen[i - 1].sent)).toBe(true);
    expect(seen.some((progress) => progress.sent > 0 && progress.sent < total)).toBe(true);

    const proof = await stored("proofs/01");
    expect(Object.keys(proof!).sort()).toEqual(["deliveredAt", "shared"]);
    expect(proof!.shared).toBe(false);
    expect(proof!.deliveredAt).toBeInstanceOf(firebase.firestore.Timestamp);
    expect(Math.abs((proof!.deliveredAt as Timestamp).toMillis() - before)).toBeLessThan(MINUTE);

    const content = await stored("proofContents/01");
    expect(Object.keys(content!).sort()).toEqual(["files", "text", "thumb"]);
    expect(content!.text).toBe(TEXT);
    /* Under Node er det ikke noe lerret å tegne på. Da leveres beviset med tomt bilde, slik
       det gjør i en nettleser som ikke klarer å lese fila. */
    expect(content!.thumb).toBe("");
    const files = content!.files as { path: string; type: string; size: number }[];
    expect(files.map(({ type, size }) => ({ type, size }))).toEqual([
      { type: "image/png", size: small.size },
      { type: "video/mp4", size: large.size },
    ]);
    for (const { path } of files) expect(path).toMatch(/^proof\/01\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);

    expect(await storedUnder(env, "proof/01")).toEqual(files.map(({ path }) => path).sort());
    const first = await storedFile(files[0].path);
    expect(first.contentType).toBe("image/png");
    expect(first.size).toBe(small.size);
    expect(first.content).toEqual(bytes(1000, 1));
    const second = await storedFile(files[1].path);
    expect(second.contentType).toBe("video/mp4");
    expect(second.content).toEqual(bytes(700 * 1024, 2));

    /* Navnet fila hadde på telefonen, er ikke brukt noe sted. */
    expect(JSON.stringify([proof, content, await storedUnder(env, "proof/01")])).not.toContain(NAME);
  });

  it("gir et bevis siden kan lese igjen: på plakaten og på billetten", async () => {
    await signIn(PAPASAN);
    await deliver(1, { files: [file(500, "image/jpeg")], text: "", shared: true }, () => {}).done;

    const tour = await loadTour("papasan", IN_MAY);
    expect(tour[0].proof?.shared).toBe(true);
    expect(Math.abs(tour[0].proof!.deliveredAt.getTime() - Date.now())).toBeLessThan(MINUTE);
    const content = await loadProofContent(1);
    expect(content).toEqual({ text: "", files: [{ path: expect.any(String), type: "image/jpeg", size: 500 }], thumb: null });
    const shown = await fetch(await fileUrl(content!.files[0].path));
    expect(shown.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await shown.arrayBuffer())).toEqual(bytes(500));
  });

  it("leverer det lille bildet sammen med beviset, og siden leser det igjen", async () => {
    await signIn(PAPASAN);
    const seen: DeliveryProgress[] = [];
    const input = { files: [file(1000, "image/jpeg"), file(2000, "video/mp4", 2)], text: TEXT, shared: true };
    await deliver(1, input, (progress) => seen.push({ ...progress }), withThumb).done;

    const content = await stored("proofContents/01");
    expect(Object.keys(content!).sort()).toEqual(["files", "text", "thumb"]);
    expect(content!.thumb).toBe(THUMB);
    /* Bildet står bare der: ikke i dokumentet alle fire får lese, og ikke som en fil. */
    expect(Object.keys((await stored("proofs/01"))!).sort()).toEqual(["deliveredAt", "shared"]);
    expect(await storedUnder(env, "proof/01")).toHaveLength(2);
    /* Framdriften teller filene, ikke bildet. */
    expect(seen[0]).toEqual({ sent: 0, total: 3000 });
    expect(seen.at(-1)).toEqual({ sent: 3000, total: 3000 });

    const read = await loadProofContent(1);
    expect(read!.thumb).toBe(THUMB);
    for (const [email] of THE_OTHERS) {
      await signIn(email);
      expect((await loadProofContent(1))!.thumb, email).toBe(THUMB);
    }
  });

  it("leverer det største bildet reglene tar, på 30 000 tegn", async () => {
    await signIn(PAPASAN);
    const start = "data:image/jpeg;base64,/9j/";
    const longest = start + "A".repeat(30_000 - start.length);
    await deliver(1, { files: [file(1000, "image/png")], text: TEXT, shared: false }, () => {}, async () => longest).done;
    expect((await stored("proofContents/01"))!.thumb).toBe(longest);
    expect((await loadProofContent(1))!.thumb).toBe(longest);
  });

  it("leverer beviset uten bilde når det som ble laget, ikke er noe reglene tar: serveren nekter det ikke", async () => {
    await signIn(PAPASAN);
    const start = "data:image/jpeg;base64,/9j/";
    const bad: [number, string][] = [
      [1, start + "A".repeat(30_001 - start.length)],
      [5, "data:image/svg+xml;base64,PHN2Zz4="],
    ];
    for (const [n, made] of bad) {
      await deliver(n, { files: [file(1000, "image/png")], text: TEXT, shared: false }, () => {}, async () => made).done;
      expect((await stored(`proofContents/0${n}`))!.thumb, String(n)).toBe("");
      expect((await loadProofContent(n))!.thumb, String(n)).toBeNull();
    }
  });

  it("leverer beviset uten bilde når bildet ikke lot seg lage", async () => {
    await signIn(PAPASAN);
    const failing = () => Promise.reject(new Error("kan ikke lese fila"));
    await deliver(1, { files: [file(1000, "image/heic")], text: TEXT, shared: false }, () => {}, failing).done;
    expect((await stored("proofContents/01"))!.thumb).toBe("");
    expect(await storedUnder(env, "proof/01")).toHaveLength(1);
  });

  it("kan levere tjue filer", async () => {
    await signIn(PAPASAN);
    const files = Array.from({ length: 20 }, (_, i) => file(100 + i, "image/png", i));
    await deliver(5, { files, text: TEXT, shared: false }, () => {}).done;
    expect(await storedUnder(env, "proof/05")).toHaveLength(20);
    const content = await loadProofContent(5);
    expect(content!.files.map((entry) => entry.size)).toEqual(files.map((entry) => entry.size));
  });

  it("blir nektet når måneden allerede er levert, og rører ikke det som ligger der", async () => {
    await signIn(PAPASAN);
    const delivery = deliver(2, { files: [file(1000, "image/png")], text: TEXT, shared: true }, () => {});
    await expect(delivery.done).rejects.toBeInstanceOf(DeliveryRefused);
    expect(await stored("proofs/02")).toMatchObject({ shared: false });
    expect(await stored("proofContents/02")).toEqual(FEBRUARY);
    await emptied("proof/02", ["proof/02/a", "proof/02/b"]);
  });

  it("blir nektet for alle andre enn Papasan, og ingenting blir liggende", async () => {
    for (const email of [HERMAN, MOR, MINSTEMANN, STRANGER]) {
      await signIn(email);
      const delivery = deliver(1, { files: [file(1000, "image/png")], text: TEXT, shared: true }, () => {});
      await expect(delivery.done, email).rejects.toBeInstanceOf(DeliveryRefused);
    }
    await signOut(auth);
    await expect(deliver(1, { files: [file(1000, "image/png")], text: TEXT, shared: true }, () => {}).done).rejects.toBeInstanceOf(
      DeliveryRefused,
    );
    expect(await stored("proofs/01")).toBeUndefined();
    expect(await stored("proofContents/01")).toBeUndefined();
    await emptied("proof/01");
  });

  it("blir nektet for en måned som ikke har åpnet, og rydder bort filene den rakk å laste opp", async () => {
    await signIn(PAPASAN);
    const delivery = deliver(4, { files: [file(1000, "image/png"), file(2000, "video/mp4")], text: TEXT, shared: false }, () => {});
    await expect(delivery.done).rejects.toBeInstanceOf(DeliveryRefused);
    expect(await stored("proofs/04")).toBeUndefined();
    expect(await stored("proofContents/04")).toBeUndefined();
    await emptied("proof/04");
  });

  it("blir nektet når én av filene ikke er bilde eller video, og rydder bort de andre", async () => {
    await signIn(PAPASAN);
    const delivery = deliver(1, { files: [file(1000, "image/png"), file(1000, "application/pdf")], text: TEXT, shared: false }, () => {});
    await expect(delivery.done).rejects.toBeInstanceOf(DeliveryRefused);
    expect(await stored("proofs/01")).toBeUndefined();
    await emptied("proof/01");
  });

  it("blir nektet uten å laste opp noe når det er for mange filer, ingen filer eller for lang tekst", async () => {
    await signIn(PAPASAN);
    const onProgress = vi.fn();
    const many = Array.from({ length: 21 }, (_, i) => file(10, "image/png", i));
    await expect(deliver(1, { files: many, text: TEXT, shared: false }, onProgress).done).rejects.toBeInstanceOf(DeliveryRefused);
    await expect(deliver(1, { files: [], text: TEXT, shared: false }, onProgress).done).rejects.toBeInstanceOf(DeliveryRefused);
    const long = "a".repeat(2001);
    await expect(deliver(1, { files: [file(10, "image/png")], text: long, shared: false }, onProgress).done).rejects.toBeInstanceOf(
      DeliveryRefused,
    );
    expect(onProgress).not.toHaveBeenCalled();
    expect(await storedUnder(env, "proof/01")).toEqual([]);
    expect(await stored("proofs/01")).toBeUndefined();
  });

  it("skriver aldri filnavn eller tekst i konsollen, heller ikke når den blir nektet", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await signIn(PAPASAN);
    await deliver(1, { files: [file(1000, "image/png")], text: TEXT, shared: false }, () => {}).done;
    await expect(deliver(1, { files: [file(1000, "image/png")], text: TEXT, shared: false }, () => {}).done).rejects.toBeInstanceOf(
      DeliveryRefused,
    );
    for (const spy of [error, log, warn]) {
      expect(logged(spy)).not.toContain(NAME);
      expect(logged(spy)).not.toContain("to linjer");
      expect(logged(spy)).not.toContain("example.com");
    }
  });
});

describe("deliver: AVBRYT", () => {
  it("midt i en fil: avvises med DeliveryCancelled og etterlater verken dokumenter eller filer", async () => {
    await signIn(PAPASAN);
    const seen: DeliveryProgress[] = [];
    const delivery = deliver(1, { files: [file(1000, "image/png"), file(4 * 1024 * 1024, "video/mp4")], text: TEXT, shared: true }, (progress) => {
      seen.push({ ...progress });
      /* Avbryter når den store fila er godt i gang. */
      if (progress.sent > 1000) delivery.cancel();
    });
    await expect(delivery.done).rejects.toBeInstanceOf(DeliveryCancelled);
    const reported = seen.length;
    expect(seen.at(-1)!.sent).toBeLessThan(seen.at(-1)!.total);

    await emptied("proof/01");
    expect(await stored("proofs/01")).toBeUndefined();
    expect(await stored("proofContents/01")).toBeUndefined();
    /* Etter AVBRYT kommer det ikke flere meldinger om framdrift. */
    expect(seen).toHaveLength(reported);
  });

  it("idet den siste biten av en fil er på vei: fila som dukker opp etterpå, blir også slettet", async () => {
    await signIn(PAPASAN);
    /* Rekkefølgen fra nettleseren, tvunget fram: forespørselen med den siste biten blir avbrutt
       hos oss, slettingen får svaret «finnes ikke», og først da får serveren biten og gjør fila
       ferdig. Uten et nytt forsøk på å slette ville den blitt liggende. */
    const real = globalThis.fetch;
    let delivery: Delivery | null = null;
    /* Fila som ble avbrutt: stien, forespørselen som holdes igjen, og svaret den til slutt fikk. */
    const late = { path: "", send: null as (() => Promise<Response>) | null, answer: 0 };
    /* Svarene på forsøkene på å slette akkurat den fila. Andre tester kan ha opprydning på vei. */
    const deletes: number[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (new Headers(init?.headers).get("X-Goog-Upload-Command") === "upload, finalize") {
        late.path = url.searchParams.get("name") ?? "";
        late.send = () => real(input, init);
        delivery?.cancel();
        throw new TypeError("avbrutt");
      }
      const response = await real(input, init);
      if (init?.method === "DELETE" && late.send && decodeURIComponent(url.pathname).endsWith(`/${late.path}`)) {
        /* Slettingen har fått sitt svar. Først nå får serveren den siste biten. */
        if (deletes.length === 0) late.answer = (await late.send()).status;
        deletes.push(response.status);
      }
      return response;
    });

    /* Én liten fil som kommer helt opp, og én som er stor nok til å lastes opp i flere biter. */
    delivery = deliver(1, { files: [file(1000, "image/png"), file(700 * 1024, "video/mp4", 2)], text: TEXT, shared: true }, () => {});
    await expect(delivery.done).rejects.toBeInstanceOf(DeliveryCancelled);

    /* Den store fila fantes ikke da det ble ryddet. Så kom den, og er alene igjen. */
    await vi.waitFor(() => expect(deletes).toEqual([404]), { timeout: 4000, interval: 20 });
    expect(late.answer).toBe(200);
    expect(late.path).toMatch(/^proof\/01\//);
    await emptied("proof/01", [late.path]);
    expect((await storedFile(late.path)).size).toBe(700 * 1024);

    /* Opprydningen prøver igjen etter fem sekunder, og da er den der. */
    await emptied("proof/01");
    expect(deletes).toEqual([404, 204]);
    expect(await stored("proofs/01")).toBeUndefined();
    expect(await stored("proofContents/01")).toBeUndefined();
  });

  it("mellom to filer: den første fila slettes igjen", async () => {
    await signIn(PAPASAN);
    const first = file(2000, "image/png");
    const delivery = deliver(1, { files: [first, file(3000, "image/png", 2)], text: TEXT, shared: false }, (progress) => {
      if (progress.sent >= first.size) delivery.cancel();
    });
    await expect(delivery.done).rejects.toBeInstanceOf(DeliveryCancelled);
    await emptied("proof/01");
    expect(await stored("proofs/01")).toBeUndefined();
    expect(await stored("proofContents/01")).toBeUndefined();
  });

  it("før noe er lastet opp: ingenting er skrevet", async () => {
    await signIn(PAPASAN);
    const delivery = deliver(1, { files: [file(1000, "image/png")], text: TEXT, shared: false }, () => {});
    delivery.cancel();
    await expect(delivery.done).rejects.toBeInstanceOf(DeliveryCancelled);
    await emptied("proof/01");
    expect(await stored("proofs/01")).toBeUndefined();
  });

  it("etter AVBRYT kan han levere på nytt, fra null", async () => {
    await signIn(PAPASAN);
    const input = { files: [file(1000, "image/png"), file(600 * 1024, "video/mp4", 2)], text: TEXT, shared: false };
    const first = deliver(1, input, (progress) => {
      if (progress.sent > 1000) first.cancel();
    });
    await expect(first.done).rejects.toBeInstanceOf(DeliveryCancelled);

    const seen: DeliveryProgress[] = [];
    await deliver(1, input, (progress) => seen.push({ ...progress })).done;
    expect(seen[0].sent).toBe(0);
    const content = await stored("proofContents/01");
    await emptied("proof/01", (content!.files as { path: string }[]).map(({ path }) => path).sort());
  });

  it("etter at beviset er levert, gjør AVBRYT ingenting", async () => {
    await signIn(PAPASAN);
    const delivery = deliver(1, { files: [file(1000, "image/png")], text: TEXT, shared: false }, () => {});
    await delivery.done;
    delivery.cancel();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await stored("proofs/01")).toBeDefined();
    expect(await storedUnder(env, "proof/01")).toHaveLength(1);
  });
});

describe("shareProof: Papasan deler et bevis som var «bare jeg»", () => {
  it("gjør det synlig for de andre, og endrer ikke når det ble levert", async () => {
    await signIn(PAPASAN);
    await shareProof(2);
    const proof = await stored("proofs/02");
    expect(proof!.shared).toBe(true);
    expect((proof!.deliveredAt as Timestamp).toDate()).toEqual(DELIVERED);
    expect((await loadTour("papasan", IN_MAY))[1].proof).toEqual({ deliveredAt: DELIVERED, shared: true });
  });

  it("går bra også når det allerede er delt", async () => {
    await signIn(PAPASAN);
    await shareProof(2);
    await expect(shareProof(2)).resolves.toBeUndefined();
    await expect(shareProof(3)).resolves.toBeUndefined();
  });

  it("avvises for de andre, og beviset er fortsatt ikke delt", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const email of [HERMAN, MOR, MINSTEMANN, STRANGER]) {
      await signIn(email);
      await expect(shareProof(2), email).rejects.toBeInstanceOf(NoContactError);
    }
    expect((await stored("proofs/02"))!.shared).toBe(false);
    expect(error).toHaveBeenCalledWith("firestore/permission-denied");
    expect(logged(error)).not.toContain("example.com");
  });

  it("avvises når det ikke finnes noe bevis å dele", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await signIn(PAPASAN);
    await expect(shareProof(1)).rejects.toBeInstanceOf(NoContactError);
    expect(await stored("proofs/01")).toBeUndefined();
  });
});

describe("stampProof: Herman stempler et delt bevis", () => {
  it("skriver stempel, kommentar og serverens tidspunkt, og plakaten får det med", async () => {
    await signIn(HERMAN);
    const before = Date.now();
    await stampProof(3, { stamp: "raatt", comment: "Kommentar\nmed to linjer" });

    const reaction = await stored("reactions/03");
    expect(Object.keys(reaction!).sort()).toEqual(["comment", "stamp", "stampedAt"]);
    expect(reaction).toMatchObject({ stamp: "raatt", comment: "Kommentar\nmed to linjer" });
    expect(Math.abs((reaction!.stampedAt as Timestamp).toMillis() - before)).toBeLessThan(MINUTE);

    const tour = await loadTour("herman", IN_MAY);
    expect(tour[2].reaction).toEqual({ stamp: "raatt", comment: "Kommentar\nmed to linjer", stampedAt: expect.any(Date) });
    expect(tour[1].reaction).toBeNull();
  });

  it("erstatter det som sto der, så ofte han vil", async () => {
    await signIn(HERMAN);
    await stampProof(3, { stamp: "raatt", comment: "Første" });
    await stampProof(3, { stamp: "tvilsomt", comment: "" });
    expect(await stored("reactions/03")).toMatchObject({ stamp: "tvilsomt", comment: "" });
    await stampProof(3, { stamp: "godkjent", comment: "Tredje" });
    expect((await loadTour("herman", IN_MAY))[2].reaction).toMatchObject({ stamp: "godkjent", comment: "Tredje" });
  });

  it("avvises for et bevis som ikke er delt, og for en måned uten bevis", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await signIn(HERMAN);
    await expect(stampProof(2, { stamp: "raatt", comment: "Tekst" })).rejects.toBeInstanceOf(NoContactError);
    await expect(stampProof(1, { stamp: "raatt", comment: "Tekst" })).rejects.toBeInstanceOf(NoContactError);
    expect(await stored("reactions/02")).toBeUndefined();
    expect(await stored("reactions/01")).toBeUndefined();
  });

  it("avvises for alle andre enn Herman", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const email of [PAPASAN, MOR, MINSTEMANN, STRANGER]) {
      await signIn(email);
      await expect(stampProof(3, { stamp: "godkjent", comment: "Tekst" }), email).rejects.toBeInstanceOf(NoContactError);
    }
    expect(await stored("reactions/03")).toBeUndefined();
  });

  it("vises for alle fire på plakaten", async () => {
    await signIn(HERMAN);
    await stampProof(3, { stamp: "godkjent", comment: "Tekst" });
    for (const [email, role] of [[PAPASAN, "papasan"], ...THE_OTHERS] as [string, Role][]) {
      await signIn(email);
      const tour = await loadTour(role, IN_MAY);
      expect(tour[2].reaction, role).toMatchObject({ stamp: "godkjent", comment: "Tekst" });
      expect(tour.filter((month) => month.reaction !== null), role).toHaveLength(1);
    }
  });
});

describe("loadProofContent: hvem som får lese innholdet", () => {
  it("Papasan leser sitt eget, delt eller ikke, og får null der ingenting er levert", async () => {
    await signIn(PAPASAN);
    await expect(loadProofContent(2)).resolves.toEqual(FEBRUARY);
    await expect(loadProofContent(3)).resolves.toEqual(MARCH_READ);
    await expect(loadProofContent(1)).resolves.toBeNull();
  });

  it("Herman, mor og minstemann leser det delte, og får null for det som ikke er delt", async () => {
    for (const [email] of THE_OTHERS) {
      await signIn(email);
      await expect(loadProofContent(3), email).resolves.toEqual(MARCH_READ);
      await expect(loadProofContent(2), email).resolves.toBeNull();
      await expect(loadProofContent(1), email).resolves.toBeNull();
    }
  });

  it("en fremmed og en som ikke er logget inn får null, også for det delte", async () => {
    await signIn(STRANGER);
    await expect(loadProofContent(3)).resolves.toBeNull();
    await signOut(auth);
    await expect(loadProofContent(3)).resolves.toBeNull();
  });
});

describe("fileUrl: hvem som får en adresse å vise fila fra", () => {
  it("Papasan får adressen til sine egne filer, delt eller ikke, og den gir fila", async () => {
    await signIn(PAPASAN);
    const unshared = await fetch(await fileUrl("proof/02/b"));
    expect(unshared.headers.get("content-type")).toBe("video/mp4");
    expect(new Uint8Array(await unshared.arrayBuffer())).toEqual(bytes(16, 30));
    const shared = await fetch(await fileUrl("proof/03/a"));
    expect(new Uint8Array(await shared.arrayBuffer())).toEqual(bytes(8, 40));
  });

  it("Herman, mor og minstemann får adressen når beviset er delt", async () => {
    for (const [email] of THE_OTHERS) {
      await signIn(email);
      const shown = await fetch(await fileUrl("proof/03/a"));
      expect(shown.headers.get("content-type"), email).toBe("image/png");
      expect(new Uint8Array(await shown.arrayBuffer()), email).toEqual(bytes(8, 40));
    }
  });

  it("Herman, mor og minstemann får ingen adresse når beviset ikke er delt", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [email] of THE_OTHERS) {
      await signIn(email);
      await expect(fileUrl("proof/02/a"), email).rejects.toBeInstanceOf(NoContactError);
      await expect(fileUrl("proof/02/b"), email).rejects.toBeInstanceOf(NoContactError);
    }
    /* Bare koden skrives, aldri stien eller adressen. */
    expect(error).toHaveBeenCalledWith("storage/unauthorized");
    expect(logged(error)).not.toContain("proof/02");
    expect(logged(error)).not.toContain("example.com");
  });

  it("en fremmed og en som ikke er logget inn får ingen adresse, også for det delte", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await signIn(STRANGER);
    await expect(fileUrl("proof/03/a")).rejects.toBeInstanceOf(NoContactError);
    await signOut(auth);
    await expect(fileUrl("proof/03/a")).rejects.toBeInstanceOf(NoContactError);
  });

  it("avvises for en fil som ikke finnes", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await signIn(PAPASAN);
    await expect(fileUrl("proof/03/finnes-ikke")).rejects.toBeInstanceOf(NoContactError);
    expect(error).toHaveBeenCalledWith("storage/object-not-found");
  });
});

describe("hele gangen: levert som «bare jeg», så delt, så stemplet", () => {
  it("de andre ser ingenting før det er delt, og alle ser stempelet til slutt", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await signIn(PAPASAN);
    await deliver(1, { files: [file(1200, "image/png")], text: TEXT, shared: false }, () => {}, withThumb).done;
    const his = await loadProofContent(1);
    expect(his!.text).toBe(TEXT);
    /* Det lille bildet følger beviset: de andre får det i samme øyeblikk som resten, ikke før. */
    expect(his!.thumb).toBe(THUMB);
    const path = his!.files[0].path;

    for (const [email, role] of THE_OTHERS) {
      await signIn(email);
      const tour = await loadTour(role, IN_MAY);
      expect(tour[0].proof?.shared, role).toBe(false);
      await expect(loadProofContent(1), role).resolves.toBeNull();
      await expect(fileUrl(path), role).rejects.toBeInstanceOf(NoContactError);
    }
    await expect(stampProof(1, { stamp: "raatt", comment: "Tekst" })).rejects.toBeInstanceOf(NoContactError);

    await signIn(PAPASAN);
    await shareProof(1);

    for (const [email, role] of THE_OTHERS) {
      await signIn(email);
      await expect(loadProofContent(1), role).resolves.toEqual(his);
      const shown = await fetch(await fileUrl(path));
      expect(new Uint8Array(await shown.arrayBuffer()), role).toEqual(bytes(1200));
    }

    await signIn(HERMAN);
    await stampProof(1, { stamp: "godkjent", comment: "Kommentar" });

    await signIn(PAPASAN);
    const tour = await loadTour("papasan", IN_MAY);
    expect(tour[0].proof?.shared).toBe(true);
    expect(tour[0].reaction).toMatchObject({ stamp: "godkjent", comment: "Kommentar" });
    /* En levering nummer to blir nektet, og filene i den ryddes bort. */
    await expect(deliver(1, { files: [file(10, "image/png")], text: "", shared: true }, () => {}).done).rejects.toBeInstanceOf(
      DeliveryRefused,
    );
    await emptied("proof/01", [path]);
  });
});

describe("ENDRE og FJERN: Papasan ombestemmer seg", () => {
  const front = { type: "image/png" };

  it("endrer beviset: beholder ett bilde, tar bort ett, legger til ett, og dagen det ble levert, står", async () => {
    await signIn(PAPASAN);
    await deliver(1, { files: [file(100, front.type, 1), file(200, "video/mp4", 2)], text: TEXT, shared: true }, () => {}, withThumb).done;
    await signIn(HERMAN);
    await stampProof(1, { stamp: "godkjent", comment: "Bra" });
    await signIn(PAPASAN);
    const content = (await loadProofContent(1))!;
    const delivered = (await stored("proofs/01"))!.deliveredAt;
    const [kept, gone] = content.files;

    const input = { files: [file(300, "image/jpeg", 3)], text: "Ny tekst", shared: true, before: { content, kept: [kept] } };
    await deliver(1, input, () => {}, withThumb).done;

    const changed = (await loadProofContent(1))!;
    expect(changed.text).toBe("Ny tekst");
    expect(changed.thumb).toBe(THUMB);
    expect(changed.files.map(({ type, size }) => ({ type, size }))).toEqual([
      { type: "image/png", size: 100 },
      { type: "image/jpeg", size: 300 },
    ]);
    await emptied("proof/01", changed.files.map(({ path }) => path).sort());
    expect(changed.files.map(({ path }) => path)).not.toContain(gone.path);

    const proof = await stored("proofs/01");
    expect(proof!.deliveredAt).toEqual(delivered);
    /* De andre ser det nye, og stempelet står. */
    await signIn(MOR);
    expect((await loadProofContent(1))!.text).toBe("Ny tekst");
    const january = (await loadTour("mor", IN_MAY)).find(({ n }) => n === 1)!;
    expect(january.reaction?.stamp).toBe("godkjent");
    expect(january.proof!.changedAt!.getTime()).toBeGreaterThanOrEqual(january.proof!.deliveredAt.getTime());
  });

  it("gjør han det til BARE JEG, er stempelet borte og de andre ser det ikke", async () => {
    await signIn(HERMAN);
    await stampProof(3, { stamp: "raatt", comment: "" });
    await signIn(PAPASAN);
    const content = (await loadProofContent(3))!;
    await deliver(3, { files: [], text: "", shared: false, before: { content, kept: content.files } }, () => {}).done;
    expect(await stored("reactions/03")).toBeUndefined();
    await signIn(MOR);
    expect(await loadProofContent(3)).toBeNull();
    expect(await storedUnder(env, "proof/03")).toEqual(["proof/03/a"]);
  });

  it("avbryter han endringen, står beviset som det var", async () => {
    await signIn(PAPASAN);
    const content = (await loadProofContent(2))!;
    const input = { files: [file(4 * 1024 * 1024, "video/mp4")], text: "Ny tekst", shared: true, before: { content, kept: [] } };
    const delivery = deliver(2, input, ({ sent }) => sent > 1000 && delivery.cancel());
    await expect(delivery.done).rejects.toBeInstanceOf(DeliveryCancelled);
    expect(await stored("proofContents/02")).toEqual(FEBRUARY);
    expect(await stored("proofs/02")).toMatchObject({ shared: false });
    await emptied("proof/02", ["proof/02/a", "proof/02/b"]);
  });

  it("er beviset tatt bort fra en annen telefon, blir endringen nektet, og ingenting blir liggende", async () => {
    await signIn(PAPASAN);
    const content = (await loadProofContent(2))!;
    await removeProof(2);
    const input = { files: [file(100, front.type)], text: "", shared: true, before: { content, kept: content.files } };
    await expect(deliver(2, input, () => {}).done).rejects.toThrow();
    expect(await stored("proofs/02")).toBeUndefined();
    expect(await stored("proofContents/02")).toBeUndefined();
    await emptied("proof/02");
  });

  it("tar det bort: dokumentene, stempelet og filene, og måneden kan leveres på nytt", async () => {
    await signIn(HERMAN);
    await stampProof(3, { stamp: "tvilsomt", comment: "Hm" });
    await signIn(PAPASAN);
    await removeProof(3);
    for (const path of ["proofs/03", "proofContents/03", "reactions/03"]) expect(await stored(path), path).toBeUndefined();
    await emptied("proof/03");
    await expect(removeProof(3)).resolves.toBeUndefined();
    await deliver(3, { files: [file(100, front.type)], text: "", shared: true }, () => {}).done;
    expect(await stored("proofs/03")).toMatchObject({ shared: true });
  });

  it("ingen andre får endre eller ta bort Papasans bevis", async () => {
    await signIn(PAPASAN);
    const content = (await loadProofContent(3))!;
    for (const email of [HERMAN, MOR, MINSTEMANN, STRANGER]) {
      await signIn(email);
      const input = { files: [], text: "", shared: true, before: { content, kept: content.files } };
      await expect(deliver(3, input, () => {}).done, email).rejects.toBeInstanceOf(DeliveryRefused);
      await expect(removeProof(3), email).rejects.toBeInstanceOf(NoContactError);
    }
    expect(await stored("proofContents/03")).toEqual(MARCH);
    expect(await storedUnder(env, "proof/03")).toEqual(["proof/03/a"]);
  });

  it("Herman endrer og tar bort sin egen prøve, og Papasans bevis er urørt", async () => {
    await signIn(HERMAN);
    await deliver(3, { files: [file(100, front.type)], text: TEXT, shared: true }, () => {}, withThumb, true).done;
    const content = (await loadProofContent(3, true))!;
    await deliver(3, { files: [], text: "Ny", shared: false, before: { content, kept: content.files } }, () => {}, withThumb, true).done;
    expect((await loadProofContent(3, true))!.text).toBe("Ny");
    await removeProof(3, true);
    expect(await stored("trialProofs/03")).toBeUndefined();
    await emptied("trial/03");
    expect(await stored("proofContents/03")).toEqual(MARCH);
    expect(await storedUnder(env, "proof/03")).toEqual(["proof/03/a"]);
  });
});

describe("Herman prøver en levering selv, i Papasans visning", () => {
  /** Turnéen slik Herman får den når han ser det Papasan ser. */
  const asPapasan = () => loadTour("papasan", IN_MAY, true);

  /** Papasans måneder og filer, for å se at ingenting av det Herman gjør, rører dem. */
  async function untouched(): Promise<unknown> {
    const paths = ["01", "02", "03"].flatMap((month) => [`proofs/${month}`, `proofContents/${month}`, `reactions/${month}`]);
    return {
      documents: await Promise.all(paths.map(stored)),
      files: await Promise.all(["01", "02", "03"].map((month) => storedUnder(env, `proof/${month}`))),
    };
  }

  it("hele gangen: levert, sett, delt og slettet, og så levert på nytt", async () => {
    const before = await untouched();
    await signIn(HERMAN);
    /* Papasans egne bevis står der: februar er ikke delt og er skjult, mars er delt. */
    const first = await asPapasan();
    expect(first.map((month) => month.proof).slice(0, 4)).toStrictEqual([
      null,
      { deliveredAt: DELIVERED, shared: false, hidden: true },
      { deliveredAt: DELIVERED, shared: true },
      null,
    ]);

    const small = file(1000, "image/png", 1);
    const large = file(700 * 1024, "video/mp4", 2);
    const seen: DeliveryProgress[] = [];
    const input = { files: [small, large], text: TEXT, shared: false };
    await deliver(1, input, (progress) => seen.push({ ...progress }), withThumb, true).done;
    expect(seen.at(-1)).toEqual({ sent: small.size + large.size, total: small.size + large.size });

    /* På serveren: dokumentene og filene ligger for seg selv. */
    expect(Object.keys((await stored("trialProofs/01"))!).sort()).toEqual(["deliveredAt", "shared"]);
    const kept = await stored("trialProofContents/01");
    expect(kept).toMatchObject({ text: TEXT, thumb: THUMB });
    const paths = (kept!.files as { path: string }[]).map(({ path }) => path);
    for (const path of paths) expect(path).toMatch(/^trial\/01\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(await storedUnder(env, "trial/01")).toEqual([...paths].sort());
    expect(JSON.stringify(kept)).not.toContain(NAME);

    /* På siden: raden er spilt, og billetten viser beviset og filene. */
    const tried = (await asPapasan())[0];
    expect(tried.proof).toStrictEqual({ deliveredAt: expect.any(Date), shared: false, trial: true });
    expect(tried.reaction).toBeNull();
    await expect(loadProofContent(1, true)).resolves.toEqual({ text: TEXT, files: kept!.files, thumb: THUMB });
    const shown = await fetch(await fileUrl(paths[1]));
    expect(shown.headers.get("content-type")).toBe("video/mp4");
    expect(new Uint8Array(await shown.arrayBuffer())).toEqual(bytes(700 * 1024, 2));

    await shareProof(1, true);
    await expect(shareProof(1, true)).resolves.toBeUndefined();
    expect((await asPapasan())[0].proof).toStrictEqual({ ...tried.proof!, shared: true });
    /* I Hermans egen visning finnes det ikke, og det kan ikke leveres to ganger. */
    expect((await loadTour("herman", IN_MAY))[0].proof).toBeNull();
    await expect(deliver(1, input, () => {}, withThumb, true).done).rejects.toBeInstanceOf(DeliveryRefused);

    await removeTrial(1);
    expect(await stored("trialProofs/01")).toBeUndefined();
    expect(await stored("trialProofContents/01")).toBeUndefined();
    await emptied("trial/01");
    expect((await asPapasan())[0].proof).toBeNull();

    await deliver(1, { ...input, files: [small] }, () => {}, withThumb, true).done;
    expect((await asPapasan())[0].proof?.trial).toBe(true);
    expect(await untouched()).toEqual(before);
  });

  it("ingen andre ser prøvebeviset, heller ikke når det er delt", async () => {
    await signIn(HERMAN);
    await deliver(1, { files: [file(1000, "image/png")], text: TEXT, shared: true }, () => {}, withThumb, true).done;
    const path = (await loadProofContent(1, true))!.files[0].path;

    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [email, role] of [
      [PAPASAN, "papasan"],
      [MOR, "mor"],
      [MINSTEMANN, "minstemann"],
      [STRANGER, "papasan"],
      [null, "papasan"],
    ] as [string | null, Role][]) {
      await (email ? signIn(email) : signOut(auth));
      const who = email ?? "ikke logget inn";
      expect((await loadTour(role, IN_MAY))[0].proof, who).toBeNull();
      expect((await loadTour(role, IN_MAY, true))[0].proof, who).toBeNull();
      await expect(loadProofContent(1, true), who).resolves.toBeNull();
      await expect(fileUrl(path), who).rejects.toBeInstanceOf(NoContactError);
    }
  });

  it("ingen andre får levere, dele eller slette et prøvebevis", async () => {
    await signIn(HERMAN);
    await deliver(1, { files: [file(1000, "image/png")], text: TEXT, shared: false }, () => {}, withThumb, true).done;
    const files = await storedUnder(env, "trial/01");

    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const email of [PAPASAN, MOR, MINSTEMANN, STRANGER, null]) {
      await (email ? signIn(email) : signOut(auth));
      const who = email ?? "ikke logget inn";
      const delivery = deliver(5, { files: [file(1000, "image/png")], text: TEXT, shared: true }, () => {}, withThumb, true);
      await expect(delivery.done, who).rejects.toBeInstanceOf(DeliveryRefused);
      await expect(shareProof(1, true), who).rejects.toBeInstanceOf(NoContactError);
      await expect(removeTrial(1), who).rejects.toBeInstanceOf(NoContactError);
    }
    expect(await stored("trialProofs/05")).toBeUndefined();
    expect(await storedUnder(env, "trial/05")).toEqual([]);
    expect(await stored("trialProofs/01")).toMatchObject({ shared: false });
    expect(await storedUnder(env, "trial/01")).toEqual(files);
  });

  it("får prøve en måned som ikke har åpnet ennå", async () => {
    await signIn(HERMAN);
    const delivery = deliver(4, { files: [file(1000, "image/png")], text: TEXT, shared: false }, () => {}, withThumb, true);
    await delivery.done;
    expect(await stored("trialProofs/04")).toBeDefined();
    expect(await stored("proofs/04")).toBeUndefined();
  });

  it("AVBRYT etterlater verken dokumenter eller filer", async () => {
    await signIn(HERMAN);
    const input = { files: [file(1000, "image/png"), file(4 * 1024 * 1024, "video/mp4")], text: TEXT, shared: true };
    const delivery = deliver(
      1,
      input,
      (progress) => {
        if (progress.sent > 1000) delivery.cancel();
      },
      withThumb,
      true,
    );
    await expect(delivery.done).rejects.toBeInstanceOf(DeliveryCancelled);
    await emptied("trial/01");
    expect(await stored("trialProofs/01")).toBeUndefined();
    expect(await stored("trialProofContents/01")).toBeUndefined();
  });

  it("Papasan leverer måneden etterpå: hans bevis går foran, og prøven kan fortsatt slettes", async () => {
    await signIn(HERMAN);
    await deliver(1, { files: [file(1000, "image/png")], text: TEXT, shared: true }, () => {}, withThumb, true).done;
    await signIn(PAPASAN);
    await deliver(1, { files: [file(2000, "image/png")], text: "Papasans", shared: false }, () => {}, withThumb).done;
    const his = await untouched();

    await signIn(HERMAN);
    expect((await asPapasan())[0].proof).toStrictEqual({ deliveredAt: expect.any(Date), shared: false, hidden: true });
    await expect(loadProofContent(1)).resolves.toBeNull();
    await removeTrial(1);
    await emptied("trial/01");
    expect(await untouched()).toEqual(his);
  });

  it("removeTrial: er det ikke noe der, går det bra", async () => {
    await signIn(HERMAN);
    await expect(removeTrial(1)).resolves.toBeUndefined();
    /* Heller ikke for en måned Papasan har levert. Hans bevis står. */
    const before = await untouched();
    await expect(removeTrial(2)).resolves.toBeUndefined();
    expect(await untouched()).toEqual(before);
  });

  it("removeTrial: stopper den halvveis, tar et nytt forsøk resten", async () => {
    await signIn(HERMAN);
    const input = { files: [file(1000, "image/png"), file(2000, "image/png", 2)], text: TEXT, shared: false };
    await deliver(1, input, () => {}, withThumb, true).done;

    /* Filene går bort, men nettet svikter idet dokumentene skal slettes. */
    const real = globalThis.fetch;
    const broken = vi.spyOn(globalThis, "fetch").mockImplementation(async (request, init) => {
      const url = typeof request === "string" ? request : request instanceof URL ? request.href : request.url;
      if (url.includes(":commit")) throw new TypeError("nettet er borte");
      return real(request, init);
    });
    await expect(removeTrial(1)).rejects.toBeInstanceOf(NoContactError);
    broken.mockRestore();
    expect(await storedUnder(env, "trial/01")).toEqual([]);
    expect(await stored("trialProofs/01")).toBeDefined();
    expect(await stored("trialProofContents/01")).toBeDefined();

    /* Filene finnes ikke lenger. Det er ingen feil. */
    await removeTrial(1);
    expect(await stored("trialProofs/01")).toBeUndefined();
    expect(await stored("trialProofContents/01")).toBeUndefined();
    await deliver(1, input, () => {}, withThumb, true).done;
    expect((await asPapasan())[0].proof?.trial).toBe(true);
  });
});
