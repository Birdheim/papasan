import { createServer, type AddressInfo, type Server } from "node:net";
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { initializeApp } from "firebase/app";
import { GoogleAuthProvider, createUserWithEmailAndPassword, signInWithCredential, signOut } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, type Firestore } from "firebase/firestore/lite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { lookUpRole } from "../src/data/guest";
import { ask } from "../src/data/server";
import { loadTour } from "../src/data/tour";
import { auth } from "../src/firebase";
import { signOutQuietly, watchUser, type SignedInUser } from "../src/session/google";
import { NoContactError } from "../src/types";
import {
  AUTH,
  HERMAN,
  MINSTEMANN,
  MOR,
  HOUR,
  MINUTE,
  PAPASAN,
  PROJECT,
  STRANGER,
  YEAR,
  clearAccounts,
  connect,
  fill,
  fromNow,
  mustBeEmulated,
} from "./emulator";

/* Sidens egen kode mot begge emulatorene: innlogging slik vinduet gjør det, og så lesing
   gjennom lookUpRole og loadTour. Det viser at reglene godtar en token Auth-emulatoren
   selv har laget, og ikke bare dem testene dikter opp. */

let env: RulesTestEnvironment;

/* Klokka siden tror den går etter. Serveren går etter sin egen. */
const BEFORE_THE_TOUR = new Date("2026-12-01T12:00:00Z");
const IN_MAY = new Date("2027-05-20T12:00:00Z");
const IN_JUNE = new Date("2027-06-20T12:00:00Z");

const DELIVERED = new Date("2027-01-20T18:30:00.000Z");

/* Månedene i databasen: 01 og 02 har åpnet, 03 åpner om et år, 04 finnes ikke,
   05 har åpnet, men mangler tittel og tekst. */
beforeAll(async () => {
  mustBeEmulated(auth);
  env = await connect();
  await fill(env, {
    [`guests/${PAPASAN}`]: { role: "papasan" },
    [`guests/${HERMAN}`]: { role: "herman" },
    [`guests/${MOR}`]: { role: "mor" },
    [`guests/${MINSTEMANN}`]: { role: "minstemann" },
    "guests/ukjent-rolle@example.com": { role: "roadie" },
    "months/01": { title: "Test januar", text: "Tekst januar", opensAt: fromNow(-HOUR) },
    "months/02": { title: "Test februar", text: "Tekst februar", opensAt: fromNow(-HOUR), place: "Sted", typeface: "Skrift" },
    "months/03": { title: "Test mars", text: "Tekst mars", opensAt: fromNow(YEAR) },
    "months/05": { opensAt: fromNow(-HOUR) },
    "proofs/01": { deliveredAt: DELIVERED, shared: false },
    "proofs/02": { deliveredAt: DELIVERED, shared: true },
    "proofs/03": { shared: true },
  });
});

beforeEach(async () => {
  await signOut(auth);
  await clearAccounts();
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  await signOut(auth);
  await clearAccounts();
  await env.cleanup();
});

/** Logger inn slik Googles vindu gjør det mot emulatoren: med en liksom-token fra Google. */
async function signInWithGoogle(email: string, claims: Record<string, unknown> = {}): Promise<void> {
  const fromGoogle = JSON.stringify({ sub: `google-${email.toLowerCase()}`, email, email_verified: true, ...claims });
  await signInWithCredential(auth, GoogleAuthProvider.credential(fromGoogle));
}

/** Merker adressen til en konto som bekreftet, slik bare den som eier prosjektet kan. */
async function confirmAddress(uid: string): Promise<void> {
  const response = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
    method: "POST",
    headers: { authorization: "Bearer owner", "content-type": "application/json" },
    body: JSON.stringify({ localId: uid, emailVerified: true }),
  });
  if (!response.ok) throw new Error(`Auth-emulatoren svarte ${response.status}`);
}

/** Det som står i tokenen Auth-emulatoren ga oss, og som reglene ser. */
async function tokenClaims(): Promise<Record<string, unknown>> {
  return (await auth.currentUser!.getIdTokenResult()).claims;
}

describe("innlogging med Google gjennom Auth-emulatoren", () => {
  it("gir en token med bekreftet adresse og google.com som innloggingsmåte", async () => {
    await signInWithGoogle(PAPASAN);
    expect(auth.currentUser?.email).toBe(PAPASAN);
    expect(await tokenClaims()).toMatchObject({
      email: PAPASAN,
      email_verified: true,
      firebase: { sign_in_provider: "google.com" },
    });
  });

  it("slipper Papasan inn: reglene godtar tokenen", async () => {
    await signInWithGoogle(PAPASAN);
    await expect(lookUpRole(auth.currentUser!.email!)).resolves.toBe("papasan");
  });

  it("slipper Herman inn", async () => {
    await signInWithGoogle(HERMAN);
    await expect(lookUpRole(auth.currentUser!.email!)).resolves.toBe("herman");
  });

  it("slipper mor og minstemann inn, med hver sin rolle", async () => {
    await signInWithGoogle(MOR);
    await expect(lookUpRole(auth.currentUser!.email!)).resolves.toBe("mor");
    await signOut(auth);
    await signInWithGoogle(MINSTEMANN);
    await expect(lookUpRole(auth.currentUser!.email!)).resolves.toBe("minstemann");
  });

  it("finner Papasan også når Google skriver adressen med store bokstaver", async () => {
    await signInWithGoogle("Papasan@Example.COM");
    await expect(lookUpRole(auth.currentUser!.email!)).resolves.toBe("papasan");
    const tour = await loadTour("papasan", IN_MAY);
    expect(tour[0].challenge?.title).toBe("Test januar");
  });
});

describe("den som ikke skal inn", () => {
  it("en fremmed Google-konto står ikke på lista og får ikke lese noe", async () => {
    await signInWithGoogle(STRANGER);
    await expect(lookUpRole(STRANGER)).resolves.toBeNull();
    await expect(lookUpRole(PAPASAN)).resolves.toBeNull();
    const tour = await loadTour("papasan", IN_MAY);
    expect(tour).toHaveLength(12);
    expect(tour.every((month) => month.challenge === null && month.proof === null)).toBe(true);
    const asHerman = await loadTour("herman", IN_MAY);
    expect(asHerman.every((month) => month.challenge === null && month.proof === null)).toBe(true);
  });

  it("ingen innlogget: nektet er et svar, ikke en feil", async () => {
    await expect(lookUpRole(PAPASAN)).resolves.toBeNull();
    const tour = await loadTour("herman", IN_MAY);
    expect(tour.every((month) => month.challenge === null && month.proof === null)).toBe(true);
  });

  it("en Google-konto der adressen ikke er bekreftet, slipper ikke inn", async () => {
    await signInWithGoogle(HERMAN, { email_verified: false });
    expect(await tokenClaims()).toMatchObject({ email_verified: false, firebase: { sign_in_provider: "google.com" } });
    await expect(lookUpRole(HERMAN)).resolves.toBeNull();
  });

  it("en konto med passord slipper ikke inn, selv med en adresse som står på lista", async () => {
    await createUserWithEmailAndPassword(auth, HERMAN, "bare-for-emulatoren");
    expect(await tokenClaims()).toMatchObject({ email: HERMAN, firebase: { sign_in_provider: "password" } });
    await expect(lookUpRole(HERMAN)).resolves.toBeNull();
    const tour = await loadTour("herman", IN_MAY);
    expect(tour.every((month) => month.challenge === null)).toBe(true);
  });

  it("en konto med passord slipper ikke inn selv når adressen er bekreftet", async () => {
    /* Kontoen i testen over stoppes allerede fordi adressen ikke er bekreftet. Her er den
       bekreftet, så det er innloggingsmåten alene som stopper den. */
    const { user } = await createUserWithEmailAndPassword(auth, HERMAN, "bare-for-emulatoren");
    await confirmAddress(user.uid);
    await user.getIdToken(true);
    expect(await tokenClaims()).toMatchObject({
      email: HERMAN,
      email_verified: true,
      firebase: { sign_in_provider: "password" },
    });
    await expect(lookUpRole(HERMAN)).resolves.toBeNull();
    const tour = await loadTour("herman", IN_MAY);
    expect(tour.every((month) => month.challenge === null && month.proof === null)).toBe(true);
  });
});

describe("loadTour mot emulatoren", () => {
  it("Papasan får de åpnede månedene, og serveren holder resten igjen", async () => {
    await signInWithGoogle(PAPASAN);
    const tour = await loadTour("papasan", IN_MAY);
    expect(tour.map((month) => month.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(tour[0]).toEqual({
      n: 1,
      challenge: { title: "Test januar", text: "Tekst januar" },
      proof: { deliveredAt: DELIVERED, shared: false },
      reaction: null,
    });
    expect(tour[1]).toEqual({
      n: 2,
      challenge: { title: "Test februar", text: "Tekst februar", place: "Sted", typeface: "Skrift" },
      proof: { deliveredAt: DELIVERED, shared: true },
      reaction: null,
    });
    /* Mars: klokka her sier åpen, serveren sier nei. April: finnes ikke. Mai: uten tittel og tekst. */
    for (const n of [3, 4, 5]) expect(tour[n - 1].challenge, String(n)).toBeNull();
    /* Beviset for mars mangler deliveredAt og regnes ikke. */
    for (const month of tour.slice(2)) expect(month.proof).toBeNull();
  });

  it("mor og minstemann får akkurat det samme som Papasan", async () => {
    await signInWithGoogle(PAPASAN);
    const his = await loadTour("papasan", IN_MAY);
    for (const [email, role] of [
      [MOR, "mor"],
      [MINSTEMANN, "minstemann"],
    ] as const) {
      await signOut(auth);
      await signInWithGoogle(email);
      await expect(loadTour(role, IN_MAY), role).resolves.toEqual(his);
    }
  });

  it("en gjest med en rolle siden ikke kjenner, står ikke på lista og får ingenting", async () => {
    await signInWithGoogle("ukjent-rolle@example.com");
    await expect(lookUpRole(auth.currentUser!.email!)).resolves.toBeNull();
    const tour = await loadTour("papasan", IN_MAY);
    expect(tour.every((month) => month.challenge === null && month.proof === null)).toBe(true);
  });

  it("Papasan får ingenting før klokka her sier at noe har åpnet", async () => {
    await signInWithGoogle(PAPASAN);
    const tour = await loadTour("papasan", BEFORE_THE_TOUR);
    expect(tour.every((month) => month.challenge === null)).toBe(true);
    expect(tour[0].proof).toEqual({ deliveredAt: DELIVERED, shared: false });
  });

  it("Herman får alle månedene som har et dokument, uansett klokke", async () => {
    await signInWithGoogle(HERMAN);
    const tour = await loadTour("herman", BEFORE_THE_TOUR);
    expect(tour.map((month) => month.challenge?.title ?? null)).toEqual([
      "Test januar",
      "Test februar",
      "Test mars",
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(tour.map((month) => month.proof?.shared ?? null).slice(0, 3)).toEqual([false, true, null]);
  });

  it("en måned åpner av seg selv når tida er inne, på samme tilkobling", async () => {
    await env.withSecurityRulesDisabled((context) =>
      context
        .firestore()
        .doc("months/06")
        .set({ title: "Test juni", text: "Tekst juni", opensAt: fromNow(1500) }),
    );
    await signInWithGoogle(PAPASAN);
    expect((await loadTour("papasan", IN_JUNE))[5].challenge).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect((await loadTour("papasan", IN_JUNE))[5].challenge).toEqual({ title: "Test juni", text: "Tekst juni" });
    await env.withSecurityRulesDisabled((context) => context.firestore().doc("months/06").delete());
  });

  it("en måned som åpner om ett minutt, er låst", async () => {
    await env.withSecurityRulesDisabled((context) =>
      context
        .firestore()
        .doc("months/07")
        .set({ title: "Test juli", text: "Tekst juli", opensAt: fromNow(MINUTE) }),
    );
    await signInWithGoogle(PAPASAN);
    expect((await loadTour("papasan", new Date("2027-07-20T12:00:00Z")))[6].challenge).toBeNull();
    await env.withSecurityRulesDisabled((context) => context.firestore().doc("months/07").delete());
  });
});

describe("watchUser mot emulatoren", () => {
  it("sier fra ved innlogging og utlogging, og tier etter at den er stoppet", async () => {
    const seen: (SignedInUser | null)[] = [];
    const stop = watchUser((user) => seen.push(user));
    await vi.waitFor(() => expect(seen).toEqual([null]));
    await signInWithGoogle(PAPASAN);
    await vi.waitFor(() => expect(seen).toEqual([null, { email: PAPASAN }]));
    await signOutQuietly();
    await vi.waitFor(() => expect(seen).toEqual([null, { email: PAPASAN }, null]));
    stop();
    await signInWithGoogle(HERMAN);
    await signOutQuietly();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(seen).toHaveLength(3);
  });
});

describe("når serveren ikke kan nås", () => {
  let silent: Server;
  let silentPort: number;
  let closedPort: number;

  /** En database som peker på en port der ingen Firestore svarer. */
  function databaseAt(port: number, name: string): Firestore {
    const db = getFirestore(initializeApp({ projectId: PROJECT, apiKey: "demo" }, name));
    connectFirestoreEmulator(db, "127.0.0.1", port);
    return db;
  }

  function listen(server: Server): Promise<number> {
    return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));
  }

  beforeAll(async () => {
    /* En server som tar imot og aldri svarer, og en port som er stengt. */
    silent = createServer(() => {});
    silentPort = await listen(silent);
    const closed = createServer();
    closedPort = await listen(closed);
    await new Promise((resolve) => closed.close(resolve));
  });

  afterAll(() => {
    silent.close();
  });

  it("gir Firestore Lite koden unknown, og ask gjør den til NoContactError uten å vente", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const db = databaseAt(closedPort, "stengt");
    const started = Date.now();
    const error = await ask(() => getDoc(doc(db, "guests", PAPASAN))).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NoContactError);
    expect((error as NoContactError).message).toBe("unknown");
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("gir ask opp med NoContactError når serveren aldri svarer", async () => {
    const db = databaseAt(silentPort, "taus");
    const started = Date.now();
    const error = await ask(() => getDoc(doc(db, "guests", PAPASAN)), 1000).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NoContactError);
    expect((error as NoContactError).message).toBe("timeout");
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
