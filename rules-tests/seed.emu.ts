import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { initializeApp as initializeAdmin } from "firebase-admin/app";
import { Timestamp, getFirestore, type Firestore } from "firebase-admin/firestore";
import { GoogleAuthProvider, signInWithCredential, signOut } from "firebase/auth";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ChallengeFileError,
  checkProject,
  describeCheck,
  monthDocuments,
  monthProblems,
  projectIdFromConfig,
  readBackMonths,
  readChallenges,
  readOpeningTimes,
  writeMonths,
} from "../scripts/challenges.mjs";
import { loadTour } from "../src/data/tour";
import { auth } from "../src/firebase";
import {
  FIRESTORE,
  GUEST_LIST,
  HERMAN,
  HOUR,
  MINSTEMANN,
  MOR,
  PAPASAN,
  PROJECT,
  UNKNOWN_ROLE,
  YEAR,
  clearAccounts,
  connect,
  fill,
  fromNow,
  mustBeEmulated,
} from "./emulator";

/* Skriptet som legger utfordringene i det ekte prosjektet (scripts/seed.mjs), prøvd så langt
   det går uten det ekte prosjektet: kontrollen av fila, dokumentene det lager, skrivingen
   mot emulatoren, og at selve kommandoen nekter når den skal. */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OPENING_TIMES = readFileSync(join(ROOT, "src/lib/opens-at.json"), "utf8");

/* Kjennemerker som aldri skal dukke opp i noe skriptet skriver ut. */
const TITLE = "TITTEL-SOM-IKKE-SKAL-VISES";
const TEXT = "TEKST-SOM-IKKE-SKAL-VISES";

function file(entries: unknown): string {
  return JSON.stringify(entries);
}

/** Det readChallenges klager på, eller null når fila er i orden. */
function problemsWith(json: string): string[] | null {
  try {
    readChallenges(json);
    return null;
  } catch (error) {
    if (error instanceof ChallengeFileError) return error.problems;
    throw error;
  }
}

describe("kontrollen av challenges.local.json", () => {
  it("godtar noen av månedene, i hvilken som helst rekkefølge, og sorterer dem", () => {
    const challenges = readChallenges(
      file([
        { month: 12, title: "Test desember", text: "Tekst" },
        { month: 1, title: "Test januar", text: "Tekst\nmed linjeskift", place: "Sted", typeface: "Skrift" },
      ]),
    );
    expect(challenges).toEqual([
      { month: 1, title: "Test januar", text: "Tekst\nmed linjeskift", place: "Sted", typeface: "Skrift" },
      { month: 12, title: "Test desember", text: "Tekst" },
    ]);
  });

  it("godtar eksempelfila", () => {
    const example = readFileSync(join(ROOT, "challenges.example.json"), "utf8");
    expect(readChallenges(example).map((challenge) => challenge.month)).toEqual([1, 2]);
  });

  it("utelater valgfrie felt som er tomme", () => {
    expect(readChallenges(file([{ month: 3, title: "Test", text: "Tekst", place: "", typeface: "" }]))).toEqual([
      { month: 3, title: "Test", text: "Tekst" },
    ]);
  });

  it("nekter alt som ikke er en liste med minst én oppføring", () => {
    for (const json of ["", "{", "{}", "null", '"tekst"', "[]", "12"]) expect(problemsWith(json), json).toHaveLength(1);
  });

  it("nekter måneder som ikke er hele tall fra 0 til 12", () => {
    for (const month of [13, -1, 1.5, "1", null, undefined, true]) {
      expect(problemsWith(file([{ month, title: "Test", text: "Tekst" }])), String(month)).toEqual([
        "Oppføring 1: month må være et heltall fra 1 til 12, eller 0 for lydprøven.",
      ]);
    }
  });

  it("nekter samme måned to ganger", () => {
    const twice = [
      { month: 4, title: "Test", text: "Tekst" },
      { month: 4, title: "Test", text: "Tekst" },
    ];
    expect(problemsWith(file(twice))).toEqual(["Oppføring 2: måned 4 står mer enn én gang."]);
  });

  it("nekter tittel og tekst som mangler, er tomme eller ikke er tekst", () => {
    for (const bad of [undefined, "", "   ", 7, null, ["a"]]) {
      expect(problemsWith(file([{ month: 1, title: bad, text: "Tekst" }]))).toEqual(["Oppføring 1: title mangler eller er tom."]);
      expect(problemsWith(file([{ month: 1, title: "Test", text: bad }]))).toEqual(["Oppføring 1: text mangler eller er tom."]);
    }
  });

  it("nekter sted og skrift som ikke er tekst", () => {
    expect(problemsWith(file([{ month: 1, title: "Test", text: "Tekst", place: 5 }]))).toEqual(["Oppføring 1: place må være tekst."]);
    expect(problemsWith(file([{ month: 1, title: "Test", text: "Tekst", typeface: null }]))).toEqual([
      "Oppføring 1: typeface må være tekst.",
    ]);
  });

  it("nekter felt den ikke kjenner", () => {
    const problems = problemsWith(file([{ month: 1, title: "Test", text: "Tekst", opensAt: "2020-01-01", tekst: "x" }]));
    expect(problems).toHaveLength(1);
    expect(problems![0]).toContain("felt som ikke er kjent");
  });

  it("nekter oppføringer som ikke er objekter", () => {
    expect(problemsWith(file(["tekst", null, [1]]))).toHaveLength(3);
  });

  it("melder alle feilene på en gang, og gjengir aldri tittel eller tekst", () => {
    const problems = problemsWith(
      file([
        { month: 1, title: TITLE, text: TEXT },
        { month: 1, title: TITLE, text: TEXT },
        { month: 99, title: TITLE, text: "" },
        { month: 3, title: TITLE, text: TEXT, [TEXT]: TITLE },
      ]),
    );
    expect(problems).toHaveLength(4);
    expect(problems!.join("\n")).not.toContain(TITLE);
    expect(problems!.join("\n")).not.toContain(TEXT);
    const broken = problemsWith(`[{ "month": 1, "title": "${TITLE}", "text": "${TEXT}" `);
    expect(broken).toEqual(["Fila er ikke gyldig JSON."]);
  });
});

describe("åpningstidene skriptet bruker", () => {
  it("er de samme tolv som siden bruker", () => {
    const times = readOpeningTimes(OPENING_TIMES);
    expect(times).toHaveLength(12);
    expect(times[0].toISOString()).toBe("2026-12-23T23:00:00.000Z");
    expect(times.map((time) => time.toISOString())).toEqual(JSON.parse(OPENING_TIMES));
  });

  it("nektes når tabellen ikke er tolv gyldige tidspunkter i rekkefølge", () => {
    const table: string[] = JSON.parse(OPENING_TIMES);
    expect(() => readOpeningTimes(JSON.stringify(table.slice(0, 11)))).toThrow();
    expect(() => readOpeningTimes(JSON.stringify([...table.slice(0, 11), "i morgen"]))).toThrow();
    expect(() => readOpeningTimes(JSON.stringify([...table.slice(0, 11), "2027-12-01"]))).toThrow();
    expect(() => readOpeningTimes(JSON.stringify([table[1], table[0], ...table.slice(2)]))).toThrow();
    expect(() => readOpeningTimes(JSON.stringify([...table.slice(0, 11), 5]))).toThrow();
    expect(() => readOpeningTimes("ikke json")).toThrow();
  });
});

describe("dokumentene skriptet skriver, mot emulatoren", () => {
  let env: RulesTestEnvironment;
  let admin: Firestore;

  const toTimestamp = (when: Date) => Timestamp.fromDate(when);

  beforeAll(async () => {
    mustBeEmulated(auth);
    process.env.FIRESTORE_EMULATOR_HOST = `${FIRESTORE.host}:${FIRESTORE.port}`;
    admin = getFirestore(initializeAdmin({ projectId: PROJECT }, "seed-proeve"));
    env = await connect();
  });

  beforeEach(async () => {
    await fill(env, {
      [`guests/${PAPASAN}`]: { role: "papasan" },
      [`guests/${HERMAN}`]: { role: "herman" },
    });
    await signOut(auth);
    await clearAccounts();
  });

  afterAll(async () => {
    await signOut(auth);
    await clearAccounts();
    await env.cleanup();
  });

  function asGoogle(email: string) {
    return env
      .authenticatedContext(`uid-${email}`, { email, email_verified: true, firebase: { sign_in_provider: "google.com" } })
      .firestore();
  }

  it("heter 01 til 12 og får opensAt fra tabellen, som Timestamp", async () => {
    const challenges = readChallenges(
      file([
        { month: 1, title: "Test januar", text: "Tekst januar" },
        { month: 11, title: "Test november", text: "Tekst november", place: "Sted", typeface: "Skrift" },
      ]),
    );
    await writeMonths(admin, monthDocuments(challenges, readOpeningTimes(OPENING_TIMES), toTimestamp));

    const written = await admin.collection("months").get();
    expect(written.docs.map((month) => month.id)).toEqual(["01", "11"]);
    const january = written.docs[0].data();
    expect(Object.keys(january).sort()).toEqual(["opensAt", "text", "title"]);
    expect(january.opensAt).toBeInstanceOf(Timestamp);
    expect(january.opensAt.toDate().toISOString()).toBe("2026-12-23T23:00:00.000Z");
    const november = written.docs[1].data();
    expect(november).toMatchObject({ title: "Test november", text: "Tekst november", place: "Sted", typeface: "Skrift" });
    expect(november.opensAt.toDate().toISOString()).toBe("2027-10-31T23:00:00.000Z");
  });

  it("lydprøven er måned 0: den heter 00 og åpner sammen med januar", async () => {
    const times = readOpeningTimes(OPENING_TIMES);
    const challenges = readChallenges(
      file([
        { month: 1, title: "Test januar", text: "Tekst januar" },
        { month: 0, title: "Test lydprøve", text: "Tekst lydprøve" },
      ]),
    );
    expect(challenges.map(({ month }) => month)).toEqual([0, 1]);
    await writeMonths(admin, monthDocuments(challenges, times, toTimestamp));
    const soundcheck = (await admin.doc("months/00").get()).data()!;
    expect(soundcheck).toEqual({
      title: "Test lydprøve",
      text: "Tekst lydprøve",
      opensAt: Timestamp.fromDate(new Date("2026-12-23T23:00:00.000Z")),
    });
    const isTimestamp = (value: unknown) => value instanceof Timestamp;
    expect(await readBackMonths(admin, ["00", "01"], times, isTimestamp)).toEqual([
      { id: "00", problems: [] },
      { id: "01", problems: [] },
    ]);
  });

  it("erstatter hele dokumentet og lar andre måneder være", async () => {
    const times = readOpeningTimes(OPENING_TIMES);
    const first = readChallenges(
      file([
        { month: 2, title: "Test februar", text: "Første", place: "Sted" },
        { month: 3, title: "Test mars", text: "Tekst mars" },
      ]),
    );
    await writeMonths(admin, monthDocuments(first, times, toTimestamp));
    const second = readChallenges(file([{ month: 2, title: "Test februar", text: "Andre" }]));
    await writeMonths(admin, monthDocuments(second, times, toTimestamp));

    const february = (await admin.doc("months/02").get()).data()!;
    expect(february.text).toBe("Andre");
    expect("place" in february).toBe(false);
    expect((await admin.doc("months/03").get()).data()).toMatchObject({ text: "Tekst mars" });
  });

  it("gir dokumenter reglene kan regne med: åpnet leses av Papasan, ikke åpnet nektes", async () => {
    /* Egne tidspunkter her, så testen ikke avhenger av hvilken dag den kjøres. */
    const times = Array.from({ length: 12 }, (_, i) => fromNow(i === 0 ? -HOUR : YEAR + i * HOUR));
    const challenges = readChallenges(
      file([
        { month: 1, title: "Test januar", text: "Tekst januar" },
        { month: 2, title: "Test februar", text: "Tekst februar" },
      ]),
    );
    await writeMonths(admin, monthDocuments(challenges, times, toTimestamp));

    const papasan = asGoogle(PAPASAN);
    const january = await assertSucceeds(papasan.doc("months/01").get({ source: "server" }));
    expect(january.data()).toMatchObject({ title: "Test januar" });
    await assertFails(papasan.doc("months/02").get({ source: "server" }));
    const all = await assertSucceeds(asGoogle(HERMAN).collection("months").get({ source: "server" }));
    expect(all.size).toBe(2);
  });

  it("gir dokumenter siden kan lese med loadTour", async () => {
    const times = Array.from({ length: 12 }, (_, i) => fromNow(i < 2 ? -HOUR : YEAR + i * HOUR));
    const challenges = readChallenges(
      file([
        { month: 1, title: "Test januar", text: "Tekst januar", place: "Sted" },
        { month: 2, title: "Test februar", text: "Tekst februar" },
        { month: 3, title: "Test mars", text: "Tekst mars" },
      ]),
    );
    await writeMonths(admin, monthDocuments(challenges, times, toTimestamp));

    const google = JSON.stringify({ sub: "google-papasan", email: PAPASAN, email_verified: true });
    await signInWithCredential(auth, GoogleAuthProvider.credential(google));
    const tour = await loadTour("papasan", new Date("2027-03-20T12:00:00Z"));
    expect(tour.slice(0, 3).map((month) => month.challenge)).toEqual([
      { title: "Test januar", text: "Tekst januar", place: "Sted" },
      { title: "Test februar", text: "Tekst februar" },
      null,
    ]);
  });
});

describe("prosjektet siden bruker, lest ut av src/firebase-config.ts", () => {
  it("finner projectId uansett anførselstegn og mellomrom", () => {
    expect(projectIdFromConfig('export const firebaseConfig = {\n  apiKey: "a",\n  projectId: "demo-ett",\n};')).toBe("demo-ett");
    expect(projectIdFromConfig("const c = { projectId:'demo-to' }")).toBe("demo-to");
    expect(projectIdFromConfig('{ projectId :  "demo-tre" }')).toBe("demo-tre");
  });

  it("gir null når den ikke står der, og lar seg ikke lure av andre felt", () => {
    expect(projectIdFromConfig("")).toBeNull();
    expect(projectIdFromConfig('export const firebaseConfig = { apiKey: "a" };')).toBeNull();
    expect(projectIdFromConfig('{ authDomain: "demo-ett.firebaseapp.com", storageBucket: "demo-ett.appspot.com" }')).toBeNull();
    expect(projectIdFromConfig('{ myprojectId: "demo-ett" }')).toBeNull();
    expect(projectIdFromConfig('{ projectId: "" }')).toBeNull();
    expect(projectIdFromConfig("{ projectId: PROJECT }")).toBeNull();
  });

  it("finner en projectId i fila slik den faktisk ser ut", () => {
    /* Bare at den finnes og ser ut som et prosjektnavn. Hvilket prosjekt det er, prøves ikke her. */
    const found = projectIdFromConfig(readFileSync(join(ROOT, "src/firebase-config.ts"), "utf8"));
    expect(found).toMatch(/^[a-z][a-z0-9-]+$/);
  });
});

describe("kontrollen av et dokument i months", () => {
  const opensAt = new Date("2027-02-28T23:00:00.000Z");
  const isTimestamp = (value: unknown) => value instanceof Timestamp;
  const good = { title: "Test mars", text: "Tekst mars", opensAt: Timestamp.fromDate(opensAt) };

  it("har ingenting å si om et dokument som er som det skal, med eller uten sted og skrift", () => {
    expect(monthProblems(good, opensAt, isTimestamp)).toEqual([]);
    expect(monthProblems({ ...good, place: "Sted", typeface: "Skrift" }, opensAt, isTimestamp)).toEqual([]);
  });

  it("sier fra om et dokument som ikke finnes", () => {
    expect(monthProblems(undefined, opensAt, isTimestamp)).toEqual(["dokumentet finnes ikke"]);
  });

  it("sier fra om tittel og tekst som mangler, er tomme eller ikke er tekst", () => {
    for (const bad of [undefined, "", "   ", 7, null]) {
      expect(monthProblems({ ...good, title: bad }, opensAt, isTimestamp)).toEqual(["title mangler eller er tom"]);
      expect(monthProblems({ ...good, text: bad }, opensAt, isTimestamp)).toEqual(["text mangler eller er tom"]);
    }
  });

  it("sier fra om opensAt som mangler, ikke er et tidspunkt, eller ikke er som i tabellen", () => {
    const { opensAt: _, ...without } = good;
    expect(monthProblems(without, opensAt, isTimestamp)).toEqual(["opensAt mangler"]);
    for (const bad of [opensAt.toISOString(), opensAt.getTime(), opensAt, null, { seconds: 1, nanoseconds: 0 }]) {
      expect(monthProblems({ ...good, opensAt: bad }, opensAt, isTimestamp)).toEqual(["opensAt er ikke et tidspunkt (Timestamp)"]);
    }
    for (const off of [-HOUR, 1, HOUR]) {
      const wrong = Timestamp.fromMillis(opensAt.getTime() + off);
      expect(monthProblems({ ...good, opensAt: wrong }, opensAt, isTimestamp)).toEqual(["opensAt er ikke som i tabellen"]);
    }
  });

  it("melder alt på en gang, og gjengir aldri tittel eller tekst", () => {
    const problems = monthProblems({ title: TITLE, text: 7, opensAt: TEXT, [TITLE]: TEXT }, opensAt, isTimestamp);
    expect(problems).toHaveLength(2);
    expect(problems.join()).not.toContain(TITLE);
    expect(problems.join()).not.toContain(TEXT);
  });
});

describe("kontrollen av prosjektet, mot emulatoren", () => {
  let env: RulesTestEnvironment;
  let admin: Firestore;

  const times = readOpeningTimes(OPENING_TIMES);
  const isTimestamp = (value: unknown) => value instanceof Timestamp;
  const toTimestamp = (when: Date) => Timestamp.fromDate(when);
  const { [`guests/${UNKNOWN_ROLE}`]: _, ...FOUR_GUESTS } = GUEST_LIST;

  /** Tre måneder skrevet slik skriptet gjør det. */
  async function seedThree(): Promise<void> {
    const challenges = readChallenges(
      file([
        { month: 1, title: TITLE, text: TEXT },
        { month: 2, title: TITLE, text: TEXT, place: "Sted" },
        { month: 12, title: TITLE, text: TEXT },
      ]),
    );
    await writeMonths(admin, monthDocuments(challenges, times, toTimestamp));
  }

  async function check() {
    const report = await checkProject(admin, times, isTimestamp);
    return { report, ...describeCheck(report) };
  }

  beforeAll(async () => {
    process.env.FIRESTORE_EMULATOR_HOST = `${FIRESTORE.host}:${FIRESTORE.port}`;
    admin = getFirestore(initializeAdmin({ projectId: PROJECT }, "seed-kontroll"));
    env = await connect();
  });

  beforeEach(async () => {
    await fill(env, FOUR_GUESTS);
  });

  afterAll(async () => {
    await env.cleanup();
  });

  it("readBackMonths sier ok om månedene skriptet nettopp skrev", async () => {
    await seedThree();
    expect(await readBackMonths(admin, ["01", "02", "12"], times, isTimestamp)).toEqual([
      { id: "01", problems: [] },
      { id: "02", problems: [] },
      { id: "12", problems: [] },
    ]);
  });

  it("readBackMonths sier hva som er galt med hver måned, uten å gjengi innholdet", async () => {
    await seedThree();
    await admin.doc("months/01").update({ opensAt: times[0].toISOString() });
    await admin.doc("months/02").update({ opensAt: Timestamp.fromDate(times[2]), title: "" });
    const readBack = await readBackMonths(admin, ["01", "02", "03", "12"], times, isTimestamp);
    expect(readBack).toEqual([
      { id: "01", problems: ["opensAt er ikke et tidspunkt (Timestamp)"] },
      { id: "02", problems: ["title mangler eller er tom", "opensAt er ikke som i tabellen"] },
      { id: "03", problems: ["dokumentet finnes ikke"] },
      { id: "12", problems: [] },
    ]);
    expect(JSON.stringify(readBack)).not.toContain(TEXT);
  });

  it("sier at alt er som det skal med fire gjester og månedene skriptet skrev", async () => {
    await seedThree();
    const { report, lines, ok } = await check();
    expect(ok).toBe(true);
    expect(report.guests).toEqual({
      total: 4,
      byRole: { papasan: 1, herman: 1, mor: 1, minstemann: 1 },
      unknownRole: 0,
      notLowerCase: 0,
    });
    expect(report.months.map((month) => month.exists)).toEqual([false, true, true, ...Array(9).fill(false), true]);
    expect(lines).toContain("Gjester: 4");
    expect(lines).toContain("  papasan: 1");
    expect(lines).toContain("  herman: 1");
    expect(lines).toContain("  mor: 1");
    expect(lines).toContain("  minstemann: 1");
    expect(lines).toContain("  akkurat én papasan: ok");
    expect(lines).toContain("  akkurat én herman: ok");
    expect(lines).toContain("  navnet på dokumentet er adressen i små bokstaver: ok");
    expect(lines).toContain("  months/01 ok");
    expect(lines).toContain("  months/03 finnes ikke");
    expect(lines).toContain("  months/12 ok");
    expect(lines.filter((line) => line.startsWith("  months/"))).toHaveLength(13);
    expect(lines.join("\n")).not.toContain("FEIL");
  });

  it("skriver aldri en adresse, en tittel, en tekst eller en ukjent rolle", async () => {
    await seedThree();
    await admin.doc("guests/Store.Bokstaver@Example.com").set({ role: "HEMMELIG-ROLLE" });
    const { lines, report } = await check();
    const written = lines.join("\n") + JSON.stringify(report);
    for (const secret of ["@", "example.com", "papasan@", "Store.Bokstaver", "HEMMELIG-ROLLE", TITLE, TEXT, "Sted"]) {
      expect(written).not.toContain(secret);
    }
  });

  it("er i orden uten en eneste måned: de kan legges inn etter hvert", async () => {
    const { lines, ok } = await check();
    expect(ok).toBe(true);
    expect(lines.filter((line) => line.endsWith("finnes ikke"))).toHaveLength(13);
  });

  it("sier fra når et dokument i guests ikke heter adressen i små bokstaver", async () => {
    await admin.doc("guests/Tante@Example.com").set({ role: "mor" });
    const { report, lines, ok } = await check();
    expect(ok).toBe(false);
    expect(report.guests.notLowerCase).toBe(1);
    expect(lines).toContain("  navnet på dokumentet er adressen i små bokstaver: FEIL (1 er det ikke)");
  });

  it("sier fra når det ikke er akkurat én papasan og akkurat én herman", async () => {
    await admin.doc("guests/en-til@example.com").set({ role: "papasan" });
    let result = await check();
    expect(result.ok).toBe(false);
    expect(result.lines).toContain("  papasan: 2");
    expect(result.lines).toContain("  akkurat én papasan: FEIL");
    expect(result.lines).toContain("  akkurat én herman: ok");

    await admin.doc("guests/en-til@example.com").delete();
    await admin.doc(`guests/${HERMAN}`).delete();
    result = await check();
    expect(result.ok).toBe(false);
    expect(result.lines).toContain("  herman: 0");
    expect(result.lines).toContain("  akkurat én herman: FEIL");
    expect(result.lines).toContain("  akkurat én papasan: ok");
  });

  it("godtar at mor eller minstemann mangler: bare papasan og herman må være der", async () => {
    await admin.doc(`guests/${MOR}`).delete();
    await admin.doc(`guests/${MINSTEMANN}`).delete();
    const { lines, ok } = await check();
    expect(ok).toBe(true);
    expect(lines).toContain("Gjester: 2");
  });

  it("sier fra om en rolle siden ikke kjenner, og om et dokument uten rolle", async () => {
    await admin.doc(`guests/${UNKNOWN_ROLE}`).set({ role: "roadie" });
    await admin.doc("guests/uten-rolle@example.com").set({});
    const { report, lines, ok } = await check();
    expect(ok).toBe(false);
    expect(report.guests.unknownRole).toBe(2);
    expect(lines).toContain("  med en rolle siden ikke kjenner: 2 FEIL");
  });

  it("sier fra om en måned der opensAt er tekst, mangler, eller ikke er som i tabellen", async () => {
    await seedThree();
    await admin.doc("months/01").update({ opensAt: times[0].toISOString() });
    await admin.doc("months/02").update({ opensAt: Timestamp.fromMillis(times[1].getTime() + HOUR) });
    await admin.doc("months/03").set({ title: TITLE, text: TEXT });
    const { lines, ok } = await check();
    expect(ok).toBe(false);
    expect(lines).toContain("  months/01 FEIL: opensAt er ikke et tidspunkt (Timestamp)");
    expect(lines).toContain("  months/02 FEIL: opensAt er ikke som i tabellen");
    expect(lines).toContain("  months/03 FEIL: opensAt mangler");
    expect(lines).toContain("  months/12 ok");
  });

  it("sier fra om dokumenter i months som ikke heter 00 til 12", async () => {
    await seedThree();
    await admin.doc("months/1").set({ title: TITLE, text: TEXT, opensAt: toTimestamp(times[0]) });
    const { lines, ok } = await check();
    expect(ok).toBe(false);
    expect(lines).toContain("  dokumenter i months som ikke heter 00 til 12: 1 FEIL");
  });

  it("skriver ingenting: databasen er den samme etterpå", async () => {
    await seedThree();
    const before = JSON.stringify((await admin.collection("months").get()).docs.map((month) => [month.id, month.updateTime]));
    await check();
    await readBackMonths(admin, ["01", "02", "03"], times, isTimestamp);
    const after = JSON.stringify((await admin.collection("months").get()).docs.map((month) => [month.id, month.updateTime]));
    expect(after).toBe(before);
    expect((await admin.collection("guests").get()).size).toBe(4);
  });
});

describe("kommandoen node scripts/seed.mjs", () => {
  let copy: string;
  let keyFile: string;

  /* En kopi av skriptet i en egen mappe med samme oppbygning, så testen aldri leser eller
     rører den ekte challenges.local.json. */
  beforeAll(() => {
    copy = mkdtempSync(join(tmpdir(), "seed-proeve-"));
    mkdirSync(join(copy, "scripts"));
    mkdirSync(join(copy, "src/lib"), { recursive: true });
    cpSync(join(ROOT, "scripts/seed.mjs"), join(copy, "scripts/seed.mjs"));
    cpSync(join(ROOT, "scripts/challenges.mjs"), join(copy, "scripts/challenges.mjs"));
    cpSync(join(ROOT, "src/lib/opens-at.json"), join(copy, "src/lib/opens-at.json"));
    symlinkSync(join(ROOT, "node_modules"), join(copy, "node_modules"), "dir");
    keyFile = join(copy, "nokkel.json");
    writeFileSync(keyFile, JSON.stringify({ type: "service_account", project_id: "demo-seed-proeve" }));
  });

  /* Kopien får sitt eget oppsett for siden, med samme prosjekt som nøkkelfila i testen.
     Det ekte oppsettet (src/firebase-config.ts) kopieres ikke. */
  function siteConfig(source: string | null): void {
    const file = join(copy, "src/firebase-config.ts");
    if (source === null) rmSync(file, { force: true });
    else writeFileSync(file, source);
  }

  beforeEach(() => {
    siteConfig('export const firebaseConfig = {\n  apiKey: "demo",\n  projectId: "demo-seed-proeve",\n};\n');
    writeFileSync(
      join(copy, "challenges.local.json"),
      file([
        { month: 5, title: TITLE, text: TEXT },
        { month: 1, title: TITLE, text: TEXT, place: "Sted" },
      ]),
    );
  });

  afterAll(() => {
    rmSync(copy, { recursive: true, force: true });
  });

  /** Kjører kopien av skriptet. Miljøet er tomt for alt som har med Firebase å gjøre, pluss det testen gir. */
  function seed(args: string[], extra: Record<string, string>): Promise<{ code: number; output: string }> {
    const env: Record<string, string | undefined> = { ...process.env, ...extra };
    for (const name of [
      "FIRESTORE_EMULATOR_HOST",
      "FIREBASE_AUTH_EMULATOR_HOST",
      "GOOGLE_APPLICATION_CREDENTIALS",
      "npm_config_dry_run",
      "npm_config_check",
    ]) {
      if (!(name in extra)) delete env[name];
    }
    return new Promise((resolve) => {
      execFile(process.execPath, [join(copy, "scripts/seed.mjs"), ...args], { env, cwd: copy }, (error, stdout, stderr) => {
        resolve({ code: typeof error?.code === "number" ? error.code : error ? 1 : 0, output: stdout + stderr });
      });
    });
  }

  it("nekter når FIRESTORE_EMULATOR_HOST er satt", async () => {
    const run = await seed([], { FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(run.code).toBe(1);
    expect(run.output).toContain("FIRESTORE_EMULATOR_HOST");
    expect(run.output).not.toContain("Prosjekt:");
    const dry = await seed(["--dry-run"], { FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(dry.code).toBe(1);
  });

  it("nekter uten GOOGLE_APPLICATION_CREDENTIALS, også ved tørrkjøring", async () => {
    for (const args of [[], ["--dry-run"]]) {
      const run = await seed(args, {});
      expect(run.code).toBe(1);
      expect(run.output).toContain("GOOGLE_APPLICATION_CREDENTIALS");
      expect(run.output).not.toContain("Prosjekt:");
    }
  });

  it("nekter en nøkkelfil som mangler eller ikke er en tjenestekonto", async () => {
    const missing = await seed(["--dry-run"], { GOOGLE_APPLICATION_CREDENTIALS: join(copy, "finnes-ikke.json") });
    expect(missing.code).toBe(1);
    const wrong = join(copy, "feil.json");
    writeFileSync(wrong, JSON.stringify({ type: "authorized_user", project_id: "demo-seed-proeve" }));
    const notServiceAccount = await seed(["--dry-run"], { GOOGLE_APPLICATION_CREDENTIALS: wrong });
    expect(notServiceAccount.code).toBe(1);
    expect(notServiceAccount.output).not.toContain("Prosjekt:");
  });

  it("sier ved tørrkjøring hvilket prosjekt og hvilke måneder, og aldri tittel eller tekst", async () => {
    const run = await seed(["--dry-run"], { GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(run.code).toBe(0);
    expect(run.output).toContain("Prosjekt: demo-seed-proeve");
    expect(run.output).toContain("Måneder:  01, 05");
    expect(run.output).toContain("months/01 åpner 2026-12-23T23:00:00.000Z");
    expect(run.output).toContain("ingenting er skrevet");
    expect(run.output).not.toContain(TITLE);
    expect(run.output).not.toContain(TEXT);
  });

  it("går videre til skrivingen uten --dry-run, og sier bare koden når den feiler", async () => {
    /* Nøkkelfila i testen har ingen nøkkel, så skrivingen stopper på denne maskinen før noe sendes. */
    const run = await seed([], { GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(run.code).toBe(1);
    expect(run.output).toContain("Prosjekt: demo-seed-proeve");
    expect(run.output).toContain("Skrivingen feilet (app/invalid-credential).");
    expect(run.output).not.toContain("ingenting er skrevet");
    expect(run.output).not.toContain(TITLE);
    expect(run.output).not.toContain(TEXT);
  });

  it("tørrkjører også når npm har tatt --dry-run selv: npm run seed --dry-run, uten -- foran", async () => {
    /* Da får skriptet ingen valg, bare npm_config_dry_run i miljøet. Uten dette ville
       en tørrkjøring som var skrevet litt feil, blitt en ekte skriving. */
    const run = await seed([], { GOOGLE_APPLICATION_CREDENTIALS: keyFile, npm_config_dry_run: "true" });
    expect(run.code).toBe(0);
    expect(run.output).toContain("Prosjekt: demo-seed-proeve");
    expect(run.output).toContain("ingenting er skrevet");
    expect(run.output).not.toContain("Skrivingen feilet");
    const off = await seed([], { GOOGLE_APPLICATION_CREDENTIALS: keyFile, npm_config_dry_run: "false" });
    expect(off.output).toContain("Skrivingen feilet (app/invalid-credential).");
  });

  it("stopper på en fil med feil, uten å gjengi innholdet", async () => {
    writeFileSync(
      join(copy, "challenges.local.json"),
      file([
        { month: 1, title: TITLE, text: TEXT },
        { month: 1, title: TITLE, text: TEXT },
        { month: 2, title: TITLE, text: TEXT, ekstra: TEXT },
      ]),
    );
    const run = await seed(["--dry-run"], { GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(run.code).toBe(1);
    expect(run.output).toContain("Oppføring 2: måned 1 står mer enn én gang.");
    expect(run.output).toContain("Oppføring 3");
    expect(run.output).not.toContain("Prosjekt:");
    expect(run.output).not.toContain(TITLE);
    expect(run.output).not.toContain(TEXT);

    writeFileSync(join(copy, "challenges.local.json"), `[{ "month": 1, "title": "${TITLE}", "text": "${TEXT}" `);
    const broken = await seed(["--dry-run"], { GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(broken.code).toBe(1);
    expect(broken.output).not.toContain(TITLE);
    expect(broken.output).not.toContain(TEXT);
  });

  it("stopper når challenges.local.json ikke finnes, og når den får et valg den ikke kjenner", async () => {
    rmSync(join(copy, "challenges.local.json"));
    const missing = await seed(["--dry-run"], { GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(missing.code).toBe(1);
    expect(missing.output).toContain("challenges.example.json");
    const unknown = await seed(["--force"], { GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(unknown.code).toBe(1);
    expect(unknown.output).toContain("--dry-run");
    expect(unknown.output).toContain("--check");
  });

  it("nekter når nøkkelfila hører til et annet prosjekt enn det siden bruker", async () => {
    siteConfig('export const firebaseConfig = { projectId: "demo-et-annet-prosjekt" };\n');
    for (const args of [[], ["--dry-run"], ["--check"]]) {
      const run = await seed(args, { GOOGLE_APPLICATION_CREDENTIALS: keyFile });
      expect(run.code, args.join()).toBe(1);
      expect(run.output).toContain("demo-seed-proeve");
      expect(run.output).toContain("demo-et-annet-prosjekt");
      expect(run.output).toContain("src/firebase-config.ts");
      expect(run.output).not.toContain("Prosjekt:");
      expect(run.output).not.toContain("feilet");
    }
  });

  it("nekter når src/firebase-config.ts mangler eller ikke har noen projectId", async () => {
    siteConfig(null);
    const missing = await seed(["--dry-run"], { GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(missing.code).toBe(1);
    expect(missing.output).toContain("src/firebase-config.ts");
    expect(missing.output).not.toContain("Prosjekt:");

    siteConfig('export const firebaseConfig = { apiKey: "demo" };\n');
    const without = await seed([], { GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(without.code).toBe(1);
    expect(without.output).toContain("projectId");
    expect(without.output).not.toContain("feilet");
  });

  it("--check leser bare: trenger ikke challenges.local.json, og sier bare koden når lesingen feiler", async () => {
    /* Nøkkelfila i testen har ingen nøkkel, så lesingen stopper på denne maskinen før noe sendes. */
    rmSync(join(copy, "challenges.local.json"));
    const run = await seed(["--check"], { GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(run.code).toBe(1);
    expect(run.output).toContain("Prosjekt: demo-seed-proeve");
    expect(run.output).toContain("Lesingen feilet (app/invalid-credential).");
    expect(run.output).not.toContain("Skrivingen");
    expect(run.output).not.toContain("challenges.local.json");
  });

  it("kontrollerer også når npm har tatt --check selv: npm run seed --check, uten -- foran", async () => {
    /* Uten dette ville en kontroll som var skrevet litt feil, blitt en ekte skriving. */
    const run = await seed([], { GOOGLE_APPLICATION_CREDENTIALS: keyFile, npm_config_check: "true" });
    expect(run.code).toBe(1);
    expect(run.output).toContain("Lesingen feilet (app/invalid-credential).");
    expect(run.output).not.toContain("Skrivingen");
    expect(run.output).not.toContain("Måneder:");
    const off = await seed([], { GOOGLE_APPLICATION_CREDENTIALS: keyFile, npm_config_check: "false" });
    expect(off.output).toContain("Skrivingen feilet (app/invalid-credential).");
  });

  it("nekter --check og --dry-run samtidig, uansett hvordan de kom inn", async () => {
    const both = await seed(["--check", "--dry-run"], { GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(both.code).toBe(1);
    expect(both.output).not.toContain("feilet");
    expect(both.output).not.toContain("Prosjekt:");
    const viaNpm = await seed(["--dry-run"], { GOOGLE_APPLICATION_CREDENTIALS: keyFile, npm_config_check: "true" });
    expect(viaNpm.code).toBe(1);
    expect(viaNpm.output).not.toContain("ingenting er skrevet");
  });

  it("--check nekter også når FIRESTORE_EMULATOR_HOST er satt", async () => {
    const run = await seed(["--check"], { FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", GOOGLE_APPLICATION_CREDENTIALS: keyFile });
    expect(run.code).toBe(1);
    expect(run.output).toContain("FIRESTORE_EMULATOR_HOST");
    expect(run.output).not.toContain("Prosjekt:");
  });
});
