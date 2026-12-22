import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, type RulesTestEnvironment, type TokenOptions } from "@firebase/rules-unit-testing";
import firebase from "firebase/compat/app";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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

/* Regelfila som tekst, for det ene som ikke lar seg prøve med forsøk: at lista over stempler
   ikke har fått et ekstra. */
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
   13, 1, 00 og januar er åpnede måneder med navn som ikke er en måned. */
const FILES = [{ path: "proof/01/a", type: "image/png", size: 1 }];
const CONTENT: Fields = { text: "Tekst", files: FILES };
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
    "months/00": opened("Test"),
    "months/januar": opened("Test"),
    "proofs/02": { deliveredAt: fromNow(-MINUTE), shared: false },
    "proofs/03": { deliveredAt: fromNow(-MINUTE), shared: true },
    "proofs/04": { deliveredAt: fromNow(-MINUTE), shared: true },
    "proofs/10": { deliveredAt: fromNow(-MINUTE), shared: "true" },
    "proofs/11": { deliveredAt: fromNow(-MINUTE), shared: false },
    "proofContents/02": { text: "Tekst februar", files: [{ path: "proof/02/a", type: "image/png", size: 1 }] },
    "proofContents/03": { text: "Tekst mars", files: [{ path: "proof/03/a", type: "video/mp4", size: 2 }] },
    "proofContents/04": { text: "Tekst april", files: [{ path: "proof/04/a", type: "image/png", size: 1 }] },
    "proofContents/09": { text: "Tekst september", files: [{ path: "proof/09/a", type: "image/png", size: 1 }] },
    "proofContents/10": { text: "Tekst oktober", files: [{ path: "proof/10/a", type: "image/png", size: 1 }] },
    "reactions/03": { stamp: "godkjent", comment: "Tekst", stampedAt: fromNow(-MINUTE) },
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

/** Leveringen slik siden gjør den: innholdet og selve leveringen i samme omgang.
    null utelater det ene dokumentet. */
function deliver(
  db: Db,
  month: string,
  parts: { proof?: Fields | null; content?: Fields | null } = {},
): Promise<void> {
  const proof = parts.proof === undefined ? { deliveredAt: serverTime(), shared: false } : parts.proof;
  const content = parts.content === undefined ? CONTENT : parts.content;
  const batch = db.batch();
  if (content) batch.set(db.doc(`proofContents/${month}`), content);
  if (proof) batch.set(db.doc(`proofs/${month}`), proof);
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

  it("får levere for den første og den siste måneden i året", async () => {
    await env.withSecurityRulesDisabled((context) => context.firestore().doc("months/12").set(opened("Test desember")));
    await assertSucceeds(deliver(google(PAPASAN), "01"));
    await assertSucceeds(deliver(google(PAPASAN), "12"));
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
    for (const month of ["13", "1", "00", "januar"]) await assertFails(deliver(google(PAPASAN), month));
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
    await assertSucceeds(deliver(google(PAPASAN), "01", { content: { text: "", files: FILES } }));
    await undo("01");
    await assertSucceeds(deliver(google(PAPASAN), "01", { content: { text: text(2000), files: FILES } }));
  });

  it("teksten kan ikke være 2001 tegn, og ikke noe annet enn tekst", async () => {
    const db = google(PAPASAN);
    await assertFails(deliver(db, "01", { content: { text: text(2001), files: FILES } }));
    for (const bad of [7, null, ["Tekst"], { a: "Tekst" }]) {
      await assertFails(deliver(db, "01", { content: { text: bad, files: FILES } }));
    }
  });

  it("det kan være én fil, og det kan være tjue", async () => {
    await assertSucceeds(deliver(google(PAPASAN), "01", { content: { text: "Tekst", files: files(1) } }));
    await undo("01");
    await assertSucceeds(deliver(google(PAPASAN), "01", { content: { text: "Tekst", files: files(20) } }));
  });

  it("det kan ikke være ingen filer, ikke tjueen, og ikke noe annet enn en liste", async () => {
    const db = google(PAPASAN);
    await assertFails(deliver(db, "01", { content: { text: "Tekst", files: [] } }));
    await assertFails(deliver(db, "01", { content: { text: "Tekst", files: files(21) } }));
    for (const bad of ["proof/01/a", { 0: FILES[0] }, 1, null]) {
      await assertFails(deliver(db, "01", { content: { text: "Tekst", files: bad } }));
    }
  });

  it("får ikke ha andre felt, og ikke mangle noen", async () => {
    const db = google(PAPASAN);
    await assertFails(deliver(db, "01", { content: { text: "Tekst", files: FILES, shared: true } }));
    await assertFails(deliver(db, "01", { content: { text: "Tekst" } }));
    await assertFails(deliver(db, "01", { content: { files: FILES } }));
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

  it("kan ikke endres eller slettes, heller ikke av Papasan", async () => {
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

  it("kan ikke endres eller slettes av noen av de fire, verken når det er delt eller ikke", async () => {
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

  it("ingen får slette et bevis", async () => {
    for (const email of [PAPASAN, HERMAN, MOR, MINSTEMANN]) {
      await assertFails(google(email).doc("proofs/02").delete());
      await assertFails(google(email).doc("proofs/03").delete());
    }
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

  it("ingen får slette et stempel", async () => {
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
