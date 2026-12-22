import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { GoogleAuthProvider, signInWithCredential, signOut } from "firebase/auth";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deliver, fileUrl, loadProofContent, shareProof, stampProof } from "../src/data/proof";
import { loadTour } from "../src/data/tour";
import { auth } from "../src/firebase";
import type { Role } from "../src/types";
import { HERMAN, MINSTEMANN, MOR, PAPASAN, clearAccounts, connect, mustBeEmulated, storedUnder } from "./emulator";

/* Skriptet som fyller emulatorene før siden prøves i nettleseren (scripts/seed-emulator.mjs),
   kjørt som kommando og lest med sidens egen kode. Viser at det skriptet legger inn, er noe
   reglene godtar og siden kan lese, og at begge bruker samme bøtte. */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const IN_MAY = new Date("2027-05-20T12:00:00Z");
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

let env: RulesTestEnvironment;

/** Kjører skriptet slik npm run seed:emu gjør det. */
function seed(args: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, ["scripts/seed-emulator.mjs", ...args], { cwd: ROOT }, (error, stdout, stderr) => {
      resolve({ code: typeof error?.code === "number" ? error.code : error ? 1 : 0, output: stdout + stderr });
    });
  });
}

/** Logger inn som en av kontoene skriptet har laget, slik innloggingsvinduet gjør det. */
async function signIn(role: Role, email: string): Promise<void> {
  await signOut(auth);
  const fromGoogle = JSON.stringify({ sub: `google-${role}`, email, email_verified: true });
  await signInWithCredential(auth, GoogleAuthProvider.credential(fromGoogle));
}

beforeAll(async () => {
  mustBeEmulated(auth);
  env = await connect();
});

beforeEach(async () => {
  await signOut(auth);
  await clearAccounts();
});

afterAll(async () => {
  await signOut(auth);
  await clearAccounts();
  await env.cleanup();
});

describe("kommandoen node scripts/seed-emulator.mjs", () => {
  it("lager de fire kontoene, klare i innloggingsvinduet, med hver sin rolle", async () => {
    const run = await seed(["--open=1"]);
    expect(run.code).toBe(0);
    for (const [role, email, name] of [
      ["papasan", PAPASAN, "Papasan (test)"],
      ["herman", HERMAN, "Herman (test)"],
      ["mor", MOR, "Mor (test)"],
      ["minstemann", MINSTEMANN, "Minstemann (test)"],
    ] as const) {
      await signIn(role, email);
      /* Samme konto som skriptet laget, ikke en ny. */
      expect(auth.currentUser?.uid, role).toBe(`test-${role}`);
      expect(auth.currentUser?.displayName, role).toBe(name);
      const tour = await loadTour(role, IN_MAY);
      expect(tour[0].challenge?.title, role).toBe("Test januar");
    }
  });

  it("legger inn bevis med tekst og to bilder som siden kan lese og vise", async () => {
    const run = await seed(["--open=1-4", "--played=1", "--shared=2", "--stamped=3", "--missing=12"]);
    expect(run.code).toBe(0);
    expect(run.output).toContain("Levert:        01");
    expect(run.output).toContain("Levert, delt:  02, 03");
    expect(run.output).toContain("Stemplet:      03");

    await signIn("papasan", PAPASAN);
    const tour = await loadTour("papasan", IN_MAY);
    expect(tour.map((month) => month.challenge !== null)).toEqual([true, true, true, true, ...Array(8).fill(false)]);
    expect(tour.map((month) => month.proof?.shared ?? null).slice(0, 4)).toEqual([false, true, true, null]);
    expect(tour.map((month) => month.reaction?.stamp ?? null).slice(0, 4)).toEqual([null, null, "tvilsomt", null]);
    expect(tour[2].reaction?.comment).toBe("Kommentar til mars.\nAndre linje.");

    for (const n of [1, 2, 3]) {
      const content = await loadProofContent(n);
      expect(content!.text).toContain("\n");
      expect(content!.files).toHaveLength(2);
      expect(await storedUnder(env, `proof/0${n}`)).toEqual(content!.files.map((file) => file.path).sort());
      for (const file of content!.files) {
        expect(file.path).toMatch(new RegExp(`^proof/0${n}/[0-9a-f-]{36}$`));
        expect(file.type).toBe("image/png");
        const shown = await fetch(await fileUrl(file.path));
        expect(shown.headers.get("content-type")).toBe("image/png");
        const bytes = new Uint8Array(await shown.arrayBuffer());
        expect(bytes.length).toBe(file.size);
        expect([...bytes.slice(0, 8)]).toEqual(PNG_SIGNATURE);
      }
    }
    await expect(loadProofContent(4)).resolves.toBeNull();
  });

  it("gir en tilstand der resten kan prøves fra siden: dele, stemple og levere", async () => {
    await seed(["--open=1-4", "--played=1", "--shared=2", "--stamped=3"]);

    await signIn("herman", HERMAN);
    await expect(loadProofContent(1)).resolves.toBeNull();
    expect((await loadProofContent(2))!.files).toHaveLength(2);
    await stampProof(2, { stamp: "raatt", comment: "Kommentar" });
    await stampProof(3, { stamp: "godkjent", comment: "" });

    await signIn("papasan", PAPASAN);
    await shareProof(1);
    await deliver(4, { files: [new File([new Uint8Array(100)], "x", { type: "image/png" })], text: "Tekst", shared: true }, () => {}).done;
    const tour = await loadTour("papasan", IN_MAY);
    expect(tour.map((month) => month.proof?.shared ?? null).slice(0, 4)).toEqual([true, true, true, true]);
    expect(tour.map((month) => month.reaction?.stamp ?? null).slice(0, 4)).toEqual([null, "raatt", "godkjent", null]);

    await signIn("mor", MOR);
    expect((await loadProofContent(1))!.files).toHaveLength(2);
  });

  it("begynner hver kjøring med tom database og tom bøtte", async () => {
    await seed(["--open=1-3", "--shared=1-3", "--stamped=2"]);
    expect(await storedUnder(env, "proof/01")).toHaveLength(2);

    const run = await seed(["--open=2"]);
    expect(run.code).toBe(0);
    for (const month of ["01", "02", "03"]) expect(await storedUnder(env, `proof/${month}`)).toEqual([]);
    await signIn("herman", HERMAN);
    const tour = await loadTour("herman", IN_MAY);
    expect(tour.every((month) => month.proof === null && month.reaction === null)).toBe(true);
    expect(tour.filter((month) => month.challenge !== null)).toHaveLength(12);
  });

  it("gir et stemplet bevis som også er delt, selv om bare --stamped er gitt", async () => {
    await seed(["--open=5", "--stamped=5"]);
    await signIn("minstemann", MINSTEMANN);
    const tour = await loadTour("minstemann", IN_MAY);
    expect(tour[4].proof?.shared).toBe(true);
    expect(tour[4].reaction?.stamp).toBe("godkjent");
    expect((await loadProofContent(5))!.files).toHaveLength(2);
  });

  it("stopper på valg den ikke kjenner og på måneder som ikke finnes", async () => {
    const unknown = await seed(["--delt=1"]);
    expect(unknown.code).toBe(1);
    expect(unknown.output).toContain("--stamped");
    const thirteen = await seed(["--stamped=13"]);
    expect(thirteen.code).toBe(1);
    expect(thirteen.output).toContain("--stamped");
  });
});
