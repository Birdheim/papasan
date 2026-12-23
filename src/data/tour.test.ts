import { Timestamp } from "firebase/firestore/lite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { opensAt } from "../lib/schedule";
import { NoContactError } from "../types";
import { loadTour } from "./tour";

/* Firestore er byttet ut med en liksomserver. Den har dokumenter, husker hva den ble spurt om,
   og nekter Papasan måneder som ikke har åpnet etter serverens egen klokke, slik reglene gjør. */
type Fields = Record<string, unknown>;

const server = vi.hoisted(() => ({
  months: new Map<string, Record<string, unknown>>(),
  proofs: new Map<string, Record<string, unknown>>(),
  reactions: new Map<string, Record<string, unknown>>(),
  trialProofs: new Map<string, Record<string, unknown>>(),
  /** Bryteren i src/firebase.ts: er bevis slått på? */
  proofsOn: false,
  /** Månedene serveren lar Papasan lese. */
  opened: new Set<string>(),
  /** Lesinger som feiler, med koden de feiler med. */
  fails: new Map<string, string>(),
  gets: [] as string[],
  lists: [] as string[],
}));

vi.mock("../firebase", () => ({
  db: {},
  get proofsOn() {
    return server.proofsOn;
  },
}));
vi.mock("firebase/firestore/lite", async (original) => ({
  Timestamp: (await original<typeof import("firebase/firestore/lite")>()).Timestamp,
  doc: (_db: unknown, collection: string, id: string) => ({ path: `${collection}/${id}`, id }),
  collection: (_db: unknown, name: string) => ({ path: name }),
  getDoc: async (ref: { path: string; id: string }) => {
    server.gets.push(ref.path);
    const code = server.fails.get(ref.path);
    if (code) throw Object.assign(new Error("feil"), { code });
    if (!server.opened.has(ref.id)) throw Object.assign(new Error("nektet"), { code: "permission-denied" });
    const fields = server.months.get(ref.id);
    return { id: ref.id, exists: () => fields !== undefined, data: () => fields };
  },
  getDocs: async (ref: { path: string }) => {
    server.lists.push(ref.path);
    const code = server.fails.get(ref.path);
    if (code) throw Object.assign(new Error("feil"), { code });
    const { months, proofs, reactions, trialProofs } = server;
    const documents = { months, proofs, reactions, trialProofs }[ref.path]!;
    return { docs: [...documents].map(([id, fields]) => ({ id, data: () => fields })) };
  },
}));

function month(n: number): Fields {
  return { title: `Test ${n}`, text: `Tekst ${n}`, opensAt: Timestamp.fromDate(opensAt(n)) };
}

const EVE = new Date("2026-12-24T17:00:00Z");
const MARCH = new Date("2027-03-15T12:00:00Z");
const DELIVERED = new Date("2027-01-20T18:30:00.000Z");

beforeEach(() => {
  server.months = new Map(Array.from({ length: 12 }, (_, i) => [String(i + 1).padStart(2, "0"), month(i + 1)]));
  server.proofs = new Map();
  server.reactions = new Map();
  server.trialProofs = new Map();
  server.proofsOn = false;
  server.opened = new Set(["01"]);
  server.fails = new Map();
  server.gets = [];
  server.lists = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("loadTour for Papasan", () => {
  it("gir tolv måneder i rekkefølge", async () => {
    const tour = await loadTour("papasan", EVE);
    expect(tour.map((m) => m.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("spør bare om månedene som har åpnet etter klokka, og aldri om hele samlingen", async () => {
    const tour = await loadTour("papasan", EVE);
    expect(server.gets.toSorted()).toEqual(["months/00", "months/01"]);
    expect(server.lists).toEqual(["proofs"]);
    expect(tour[0].challenge).toEqual({ title: "Test 1", text: "Tekst 1" });
    for (const later of tour.slice(1)) expect(later.challenge).toBeNull();
  });

  it("spør ikke om noen måned før januar har åpnet", async () => {
    const tour = await loadTour("papasan", new Date("2026-12-23T22:59:59Z"));
    expect(server.gets).toEqual([]);
    expect(tour.every((m) => m.challenge === null)).toBe(true);
  });

  it("spør om alle som har åpnet i mars, med to sifre i navnet", async () => {
    server.opened = new Set(["01", "02", "03"]);
    const tour = await loadTour("papasan", MARCH);
    expect(server.gets.toSorted()).toEqual(["months/00", "months/01", "months/02", "months/03"]);
    expect(tour.map((m) => m.challenge?.title ?? null).slice(0, 4)).toEqual(["Test 1", "Test 2", "Test 3", null]);
  });

  it("lar serveren bestemme: en måned den nekter, er låst selv om klokka her sier åpen", async () => {
    server.opened = new Set(["01", "02"]);
    const tour = await loadTour("papasan", MARCH);
    expect(tour[2].challenge).toBeNull();
    expect(tour[1].challenge).not.toBeNull();
  });

  it("gir null for en åpnet måned som ikke har noe dokument", async () => {
    server.opened = new Set(["01", "02", "03"]);
    server.months.delete("02");
    const tour = await loadTour("papasan", MARCH);
    expect(tour[1].challenge).toBeNull();
    expect(tour[0].challenge).not.toBeNull();
    expect(tour[2].challenge).not.toBeNull();
  });

  it("gir null for en måned uten tittel og tekst", async () => {
    server.months.set("01", { opensAt: Timestamp.fromDate(opensAt(1)) });
    const tour = await loadTour("papasan", EVE);
    expect(tour[0].challenge).toBeNull();
  });

  it("kaster NoContactError når én av lesingene ikke når serveren", async () => {
    server.opened = new Set(["01", "02", "03"]);
    server.fails.set("months/02", "unavailable");
    await expect(loadTour("papasan", MARCH)).rejects.toBeInstanceOf(NoContactError);
  });
});

describe("loadTour for Herman", () => {
  it("leser hele samlingen i ett og får alle utfordringene, uansett klokke", async () => {
    const tour = await loadTour("herman", EVE);
    expect(server.gets).toEqual([]);
    expect(server.lists.toSorted()).toEqual(["months", "proofs"]);
    expect(tour.map((m) => m.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(tour.map((m) => m.challenge?.title)).toEqual(Array.from({ length: 12 }, (_, i) => `Test ${i + 1}`));
  });

  it("gir null der det ikke finnes noe dokument, og ser bort fra dokumenter som ikke er måneder", async () => {
    server.months.delete("05");
    server.months.set("13", month(1));
    server.months.set("1", month(1));
    server.months.set("notat", { title: "Test", text: "Tekst" });
    const tour = await loadTour("herman", EVE);
    expect(tour).toHaveLength(12);
    expect(tour[4].challenge).toBeNull();
    expect(tour.filter((m) => m.challenge !== null)).toHaveLength(11);
  });

  it("tar med sted og skrift", async () => {
    server.months.set("03", { ...month(3), place: "Sted", typeface: "Skrift" });
    const tour = await loadTour("herman", EVE);
    expect(tour[2].challenge).toEqual({ title: "Test 3", text: "Tekst 3", place: "Sted", typeface: "Skrift" });
  });

  it("gir tolv tomme måneder når reglene nekter", async () => {
    server.fails.set("months", "permission-denied");
    server.fails.set("proofs", "permission-denied");
    const tour = await loadTour("herman", EVE);
    expect(tour).toHaveLength(12);
    expect(tour.every((m) => m.challenge === null && m.proof === null)).toBe(true);
  });

  it("kaster NoContactError når serveren ikke kan nås", async () => {
    server.fails.set("months", "unknown");
    await expect(loadTour("herman", EVE)).rejects.toBeInstanceOf(NoContactError);
  });
});

describe("bevisene i loadTour", () => {
  it("leses i én lesing for begge roller og legges på riktig måned", async () => {
    server.proofs.set("01", { deliveredAt: Timestamp.fromDate(DELIVERED), shared: true });
    for (const role of ["papasan", "herman"] as const) {
      server.lists = [];
      const tour = await loadTour(role, EVE);
      expect(server.lists.filter((path) => path === "proofs")).toHaveLength(1);
      expect(tour[0].proof).toEqual({ deliveredAt: DELIVERED, shared: true });
      for (const later of tour.slice(1)) expect(later.proof).toBeNull();
    }
  });

  it("er ikke delt uten at shared er nøyaktig true", async () => {
    server.proofs.set("01", { deliveredAt: Timestamp.fromDate(DELIVERED) });
    server.proofs.set("02", { deliveredAt: Timestamp.fromDate(DELIVERED), shared: "ja" });
    const tour = await loadTour("herman", EVE);
    expect(tour[0].proof).toEqual({ deliveredAt: DELIVERED, shared: false });
    expect(tour[1].proof).toEqual({ deliveredAt: DELIVERED, shared: false });
  });

  it("regnes som manglende uten Timestamp i deliveredAt, eller med et navn som ikke er en måned", async () => {
    server.proofs.set("01", { shared: true });
    server.proofs.set("02", { deliveredAt: DELIVERED.toISOString(), shared: true });
    server.proofs.set("2", { deliveredAt: Timestamp.fromDate(DELIVERED), shared: true });
    const tour = await loadTour("herman", EVE);
    expect(tour.every((m) => m.proof === null)).toBe(true);
  });

  it("vises også på en måned Papasan ikke får lese", async () => {
    server.proofs.set("04", { deliveredAt: Timestamp.fromDate(DELIVERED), shared: false });
    const tour = await loadTour("papasan", EVE);
    expect(tour[3]).toEqual({
      n: 4,
      challenge: null,
      proof: { deliveredAt: DELIVERED, shared: false },
      reaction: null,
    });
  });

  it("gir NoContactError når lesingen ikke når serveren", async () => {
    server.fails.set("proofs", "deadline-exceeded");
    await expect(loadTour("papasan", EVE)).rejects.toBeInstanceOf(NoContactError);
  });
});

describe("Hermans stempler i loadTour", () => {
  const STAMPED = new Date("2027-02-03T09:15:00.000Z");
  const reaction = { stamp: "godkjent", comment: "Kommentar", stampedAt: Timestamp.fromDate(STAMPED) };

  it("leses ikke når bevis er slått av: da er alt som i den første utgaven", async () => {
    server.reactions.set("01", reaction);
    for (const role of ["papasan", "herman", "mor", "minstemann"] as const) {
      server.lists = [];
      const tour = await loadTour(role, EVE);
      expect(server.lists, role).not.toContain("reactions");
      expect(tour.every((m) => m.reaction === null), role).toBe(true);
    }
  });

  it("leses i én lesing for alle fire når bevis er slått på, og legges på riktig måned", async () => {
    server.proofsOn = true;
    server.reactions.set("03", reaction);
    for (const role of ["papasan", "herman", "mor", "minstemann"] as const) {
      server.lists = [];
      const tour = await loadTour(role, EVE);
      expect(server.lists.filter((path) => path === "reactions"), role).toHaveLength(1);
      expect(tour[2].reaction, role).toEqual({ stamp: "godkjent", comment: "Kommentar", stampedAt: STAMPED });
      expect(tour.filter((m) => m.reaction !== null), role).toHaveLength(1);
    }
  });

  it("leser ikke proofContents med plakaten, verken av eller på", async () => {
    for (const on of [false, true]) {
      server.proofsOn = on;
      server.gets = [];
      server.lists = [];
      await loadTour("herman", EVE);
      expect([...server.gets, ...server.lists].some((path) => path.startsWith("proofContents"))).toBe(false);
    }
  });

  it("regnes som manglende uten et kjent stempel, uten tidspunkt, eller med et navn som ikke er en måned", async () => {
    server.proofsOn = true;
    server.reactions.set("01", { ...reaction, stamp: "bra" });
    server.reactions.set("02", { stamp: "raatt", comment: "Kommentar" });
    server.reactions.set("3", reaction);
    server.reactions.set("13", reaction);
    const tour = await loadTour("herman", EVE);
    expect(tour.every((m) => m.reaction === null)).toBe(true);
  });

  it("gir tolv måneder uten stempel når reglene nekter", async () => {
    server.proofsOn = true;
    server.reactions.set("01", reaction);
    server.fails.set("reactions", "permission-denied");
    const tour = await loadTour("papasan", EVE);
    expect(tour).toHaveLength(12);
    expect(tour.every((m) => m.reaction === null)).toBe(true);
    expect(tour[0].challenge).not.toBeNull();
  });

  it("gir NoContactError når lesingen ikke når serveren", async () => {
    server.proofsOn = true;
    server.fails.set("reactions", "unavailable");
    await expect(loadTour("papasan", EVE)).rejects.toBeInstanceOf(NoContactError);
  });
});

describe("lydprøven", () => {
  const SOUNDCHECK = { title: "Test 0", text: "Tekst 0", opensAt: Timestamp.fromDate(opensAt(0)) };

  it("står først når den er åpnet, og de tolv kommer etter", async () => {
    server.months.set("00", SOUNDCHECK);
    server.opened = new Set(["00", "01"]);
    for (const role of ["papasan", "herman", "mor", "minstemann"] as const) {
      const tour = await loadTour(role, EVE);
      expect(tour.map(({ n }) => n), role).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      expect(tour[0].challenge?.title, role).toBe("Test 0");
    }
  });

  it("er ikke med når den ikke finnes, eller når serveren nekter", async () => {
    expect((await loadTour("herman", EVE)).map(({ n }) => n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    server.months.set("00", SOUNDCHECK);
    expect((await loadTour("papasan", EVE))[0].n).toBe(1);
  });

  it("det spørres ikke om den før julaften", async () => {
    await loadTour("papasan", new Date("2026-12-23T22:59:59Z"));
    expect(server.gets).toEqual([]);
  });

  it("beviset, stempelet og prøven hører til den, selv om nummeret er null", async () => {
    server.proofsOn = true;
    server.months.set("00", SOUNDCHECK);
    server.opened = new Set(["00", "01"]);
    const changedAt = new Date("2027-01-21T10:00:00.000Z");
    const fields = { deliveredAt: Timestamp.fromDate(DELIVERED), shared: true };
    server.trialProofs.set("00", fields);
    expect((await loadTour("papasan", EVE, true))[0].proof).toEqual({ deliveredAt: DELIVERED, shared: true, trial: true });
    server.proofs.set("00", { ...fields, changedAt: Timestamp.fromDate(changedAt) });
    server.reactions.set("00", { stamp: "raatt", comment: "", stampedAt: Timestamp.fromDate(changedAt) });
    const [first] = await loadTour("herman", EVE);
    expect(first.proof).toEqual({ deliveredAt: DELIVERED, shared: true, changedAt });
    expect(first.reaction?.stamp).toBe("raatt");
  });
});

describe("loadTour med trial: Herman ser det Papasan ser", () => {
  const STAMPED = new Date("2027-02-03T09:15:00.000Z");
  const TRIED = new Date("2027-02-05T10:00:00.000Z");
  const reaction = { stamp: "godkjent", comment: "Kommentar", stampedAt: Timestamp.fromDate(STAMPED) };
  const delivered = (shared: boolean): Fields => ({ deliveredAt: Timestamp.fromDate(DELIVERED), shared });
  const tried = (shared: boolean): Fields => ({ deliveredAt: Timestamp.fromDate(TRIED), shared });

  beforeEach(() => {
    server.proofsOn = true;
    server.opened = new Set(["01", "02", "03"]);
  });

  it("spør bare om månedene som har åpnet, én og én, også når rollen er herman", async () => {
    for (const role of ["papasan", "herman"] as const) {
      server.gets = [];
      server.lists = [];
      const tour = await loadTour(role, MARCH, true);
      expect(server.gets.toSorted(), role).toEqual(["months/00", "months/01", "months/02", "months/03"]);
      expect(server.lists.toSorted(), role).toEqual(["proofs", "reactions", "trialProofs"]);
      expect(tour.map((m) => m.challenge?.title ?? null).slice(0, 4), role).toEqual(["Test 1", "Test 2", "Test 3", null]);
    }
  });

  it("legger prøvebeviset på måneden, merket trial, delt eller ikke", async () => {
    server.trialProofs.set("01", tried(false));
    server.trialProofs.set("02", tried(true));
    const tour = await loadTour("papasan", MARCH, true);
    expect(tour[0].proof).toStrictEqual({ deliveredAt: TRIED, shared: false, trial: true });
    expect(tour[1].proof).toStrictEqual({ deliveredAt: TRIED, shared: true, trial: true });
    for (const later of tour.slice(2)) expect(later.proof).toBeNull();
  });

  it("Papasans eget bevis går foran prøvebeviset, og er skjult når det ikke er delt", async () => {
    server.proofs.set("01", delivered(false));
    server.proofs.set("02", delivered(true));
    server.proofs.set("03", delivered(false));
    server.trialProofs.set("01", tried(true));
    server.trialProofs.set("02", tried(false));
    const tour = await loadTour("papasan", MARCH, true);
    expect(tour[0].proof).toStrictEqual({ deliveredAt: DELIVERED, shared: false, hidden: true });
    expect(tour[1].proof).toStrictEqual({ deliveredAt: DELIVERED, shared: true });
    expect(tour[2].proof).toStrictEqual({ deliveredAt: DELIVERED, shared: false, hidden: true });
  });

  it("stempelet følger Papasans bevis, og står aldri på et prøvebevis", async () => {
    server.proofs.set("01", delivered(true));
    server.trialProofs.set("02", tried(true));
    server.reactions.set("01", reaction);
    server.reactions.set("02", reaction);
    const tour = await loadTour("papasan", MARCH, true);
    expect(tour[0].reaction).toEqual({ stamp: "godkjent", comment: "Kommentar", stampedAt: STAMPED });
    expect(tour[1].proof?.trial).toBe(true);
    expect(tour[1].reaction).toBeNull();
  });

  it("leser ikke prøvebevisene når bevis er slått av", async () => {
    server.proofsOn = false;
    server.proofs.set("02", delivered(false));
    server.trialProofs.set("01", tried(true));
    const tour = await loadTour("papasan", MARCH, true);
    expect(server.lists).toEqual(["proofs"]);
    expect(tour[0].proof).toBeNull();
    expect(tour[1].proof).toStrictEqual({ deliveredAt: DELIVERED, shared: false, hidden: true });
  });

  it("regnes som manglende uten Timestamp i deliveredAt, eller med et navn som ikke er en måned", async () => {
    server.trialProofs.set("01", { shared: true });
    server.trialProofs.set("2", tried(true));
    server.trialProofs.set("13", tried(true));
    const tour = await loadTour("papasan", MARCH, true);
    expect(tour.every((m) => m.proof === null)).toBe(true);
  });

  it("gir turnéen uten prøvebevis når reglene nekter", async () => {
    server.proofs.set("01", delivered(true));
    server.trialProofs.set("02", tried(true));
    server.fails.set("trialProofs", "permission-denied");
    const tour = await loadTour("papasan", MARCH, true);
    expect(tour[0].proof).toStrictEqual({ deliveredAt: DELIVERED, shared: true });
    expect(tour[1].proof).toBeNull();
    expect(tour[1].challenge).not.toBeNull();
  });

  it("gir NoContactError når lesingen av prøvebevisene ikke når serveren", async () => {
    server.fails.set("trialProofs", "unavailable");
    await expect(loadTour("papasan", MARCH, true)).rejects.toBeInstanceOf(NoContactError);
  });

  it("uten trial er alt som før: prøvebevisene leses ikke, og ingen felt kommer til", async () => {
    server.proofs.set("01", delivered(false));
    server.proofs.set("02", delivered(true));
    server.trialProofs.set("03", tried(true));
    server.reactions.set("02", reaction);
    for (const role of ["papasan", "herman", "mor", "minstemann"] as const) {
      server.lists = [];
      const tour = await loadTour(role, MARCH);
      expect(server.lists, role).not.toContain("trialProofs");
      expect(tour[0].proof, role).toStrictEqual({ deliveredAt: DELIVERED, shared: false });
      expect(tour[1].proof, role).toStrictEqual({ deliveredAt: DELIVERED, shared: true });
      expect(tour[1].reaction, role).not.toBeNull();
      expect(tour[2].proof, role).toBeNull();
      expect(await loadTour(role, MARCH, false), role).toStrictEqual(tour);
    }
  });
});
