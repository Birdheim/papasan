import { readFileSync } from "node:fs";
import { initializeTestEnvironment, type RulesTestEnvironment, type TokenOptions } from "@firebase/rules-unit-testing";
import type { Auth } from "firebase/auth";

/* Felles for testene mot emulatorene: hvor de står, og hvordan databasen og filene fylles.
   Adressene er oppdiktet, og tekstene er plassholdere. */

export const PROJECT = "demo-papasan";
export const FIRESTORE = { host: "127.0.0.1", port: 8080 };
export const STORAGE = { host: "127.0.0.1", port: 9199 };
export const AUTH = "http://127.0.0.1:9099";
/** Bøtta siden bruker med emulatorene (src/firebase.ts) og seed-emulator.mjs fyller. */
export const BUCKET = "demo-papasan.firebasestorage.app";

export const PAPASAN = "papasan@example.com";
export const HERMAN = "herman@example.com";
export const MOR = "mor@example.com";
export const MINSTEMANN = "minstemann@example.com";
/** De to som ser på. De får lese det samme som Papasan. */
export const AUDIENCE = [MOR, MINSTEMANN];
/** De tre som ikke er Papasan. De ser innholdet i et bevis bare når det er delt. */
export const OTHERS = [HERMAN, MOR, MINSTEMANN];
export const STRANGER = "fremmed@example.com";
/** Står på lista, men med en rolle siden ikke kjenner. */
export const UNKNOWN_ROLE = "ukjent-rolle@example.com";

/** De fire på lista og en med ukjent rolle, slik dokumentene ligger i guests. */
export const GUEST_LIST: Documents = {
  [`guests/${PAPASAN}`]: { role: "papasan" },
  [`guests/${HERMAN}`]: { role: "herman" },
  [`guests/${MOR}`]: { role: "mor" },
  [`guests/${MINSTEMANN}`]: { role: "minstemann" },
  [`guests/${UNKNOWN_ROLE}`]: { role: "roadie" },
};

/** Et tidspunkt så mange millisekunder fra nå. Negativt er bakover. */
export function fromNow(ms: number): Date {
  return new Date(Date.now() + ms);
}

/** Det lille bildet i et bevis, slik siden skriver det: en data-URL med JPEG i base64. Her er
    det bare begynnelsen av en JPEG-fil. Reglene ser på formen, ikke på om det lar seg tegne. */
export const THUMB = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const YEAR = 365 * 24 * HOUR;

/** Stopper testene hvis sidens egen kode (src/firebase.ts) ikke peker på emulatorene.
    Uten VITE_EMULATORS=1 ville den snakket med det ekte prosjektet. */
export function mustBeEmulated(auth: Auth): void {
  if (auth.app.options.projectId !== PROJECT || auth.emulatorConfig?.host !== "127.0.0.1") {
    throw new Error("src/firebase.ts peker ikke på emulatorene. Kjør testene med npm run test:rules.");
  }
}

function rules(file: string): string {
  return readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
}

/** Kobler til emulatorene for Firestore og Storage, og laster reglene fra firestore.rules og
    storage.rules. Reglene for Storage slår opp i Firestore, så begge må være med. */
export function connect(): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { ...FIRESTORE, rules: rules("firestore.rules") },
    storage: { ...STORAGE, rules: rules("storage.rules") },
  });
}

/** Det reglene ser i tokenen til en som er logget inn med Google og har en bekreftet adresse.
    overrides bytter ut ett og ett felt, for testene som endrer akkurat én ting. */
export function googleToken(email: string, overrides: TokenOptions = {}): TokenOptions {
  return {
    email,
    email_verified: true,
    firebase: { sign_in_provider: "google.com", identities: { "google.com": ["1"], email: [email] } },
    ...overrides,
  };
}

export type Documents = Record<string, Record<string, unknown>>;

/** Tømmer databasen og legger inn dokumentene, forbi reglene. Navnet er hele stien: "months/01". */
export async function fill(env: RulesTestEnvironment, documents: Documents): Promise<void> {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all(Object.entries(documents).map(([path, fields]) => db.doc(path).set(fields)));
  });
}

export type StoredFile = { bytes: Uint8Array; contentType: string };

/** Sletter alle filene i Storage-emulatoren. Adressen finnes bare der. clearStorage() i
    testverktøyet tar bare det som ligger øverst i en annen bøtte, så den brukes ikke. */
export async function emptyBucket(): Promise<void> {
  const response = await fetch(`http://${STORAGE.host}:${STORAGE.port}/internal/reset`, { method: "POST" });
  if (!response.ok) throw new Error(`Storage-emulatoren svarte ${response.status}`);
}

/** Tømmer bøtta og legger inn filene, forbi reglene. Navnet er hele stien: "proof/01/a". */
export async function fillBucket(env: RulesTestEnvironment, files: Record<string, StoredFile>): Promise<void> {
  await emptyBucket();
  await env.withSecurityRulesDisabled(async (context) => {
    const bucket = context.storage(`gs://${BUCKET}`);
    for (const [path, file] of Object.entries(files)) {
      await bucket.ref(path).put(file.bytes, { contentType: file.contentType });
    }
  });
}

/** Stiene til alt som ligger under en mappe i bøtta, sett forbi reglene. */
export async function storedUnder(env: RulesTestEnvironment, folder: string): Promise<string[]> {
  let paths: string[] = [];
  await env.withSecurityRulesDisabled(async (context) => {
    const listed = await context.storage(`gs://${BUCKET}`).ref(folder).listAll();
    paths = listed.items.map((item) => item.fullPath).sort();
  });
  return paths;
}

/** Sletter alle kontoene i Auth-emulatoren. */
export async function clearAccounts(): Promise<void> {
  const response = await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  if (!response.ok) throw new Error(`Auth-emulatoren svarte ${response.status}`);
}
