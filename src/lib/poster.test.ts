import { describe, expect, it } from "vitest";
import type { Reaction, Role, TourMonth } from "../types";
import { ROLES } from "../types";
import {
  currentMonth,
  editionOf,
  keptMonths,
  monthAt,
  pictureMonths,
  rowInput,
  rowMark,
  rowPicture,
  rowStates,
  type RowInput,
  type RowState,
} from "./poster";
import { stubParts } from "./stub";

/** Tolv rader der de første `opened` månedene er åpne og månedene i `delivered` (1–12) er levert. */
function year(opened: number, delivered: number[] = []): RowInput[] {
  return Array.from({ length: 12 }, (_, i) => ({
    opened: i < opened,
    delivered: delivered.includes(i + 1),
  }));
}

describe("rowStates", () => {
  it("julaften: januar er rød, resten kommer", () => {
    expect(rowStates(year(1))).toEqual(["now", ...Array(11).fill("coming")]);
  });

  it("januar levert i romjula: spilt, og ingen rød rad før februar åpner", () => {
    const states = rowStates(year(1, [1]));
    expect(states[0]).toBe("played");
    expect(states).not.toContain("now");
    expect(states.slice(1)).toEqual(Array(11).fill("coming"));
  });

  it("5. februar uten januar levert: februar er rød, januar er hvit og åpen", () => {
    const states = rowStates(year(2));
    expect(states.slice(0, 3)).toEqual(["open", "now", "coming"]);
  });

  it("5. februar med januar levert: januar spilt, februar rød", () => {
    expect(rowStates(year(2, [1])).slice(0, 3)).toEqual(["played", "now", "coming"]);
  });

  it("nyeste måned levert, en eldre ikke: den eldre blir ikke rød", () => {
    expect(rowStates(year(2, [2])).slice(0, 3)).toEqual(["open", "played", "coming"]);
  });

  it("det er aldri mer enn én rød rad", () => {
    for (let opened = 0; opened <= 12; opened++) {
      const reds = rowStates(year(opened)).filter((s) => s === "now");
      expect(reds.length).toBe(opened === 0 ? 0 : 1);
    }
  });

  it("ingenting åpnet: alt kommer", () => {
    expect(rowStates(year(0))).toEqual(Array(12).fill("coming"));
  });

  it("alt levert: alt er spilt", () => {
    const all = Array.from({ length: 12 }, (_, i) => i + 1);
    expect(rowStates(year(12, all))).toEqual(Array(12).fill("played"));
  });

  it("etter turnéåret er desember den røde til den er levert", () => {
    const states = rowStates(year(12, [1, 2, 3]));
    expect(states[11]).toBe("now");
    expect(states.slice(0, 3)).toEqual(["played", "played", "played"]);
    expect(states.slice(3, 11)).toEqual(Array(8).fill("open"));
  });

  it("en måned serveren ikke ga oss teller som ikke åpnet, selv om en senere er åpen", () => {
    const rows = year(3);
    rows[1] = { opened: false, delivered: false };
    expect(rowStates(rows).slice(0, 4)).toEqual(["open", "coming", "now", "coming"]);
  });
});

describe("rowInput", () => {
  const challenge = { title: "Tittel", text: "Tekst" };
  const proof = { deliveredAt: new Date("2027-03-21T12:00:00Z"), shared: false };
  const march: TourMonth = { n: 3, challenge, proof: null, reaction: null };
  const before = new Date("2027-02-20T12:00:00Z");
  const after = new Date("2027-03-02T12:00:00Z");
  const audience: Role[] = ["papasan", "mor", "minstemann"];

  it("Papasan og publikum: åpnet når serveren har gitt oss utfordringen, uansett klokke", () => {
    for (const role of audience) {
      expect(rowInput(march, role, before)).toEqual({ opened: true, waits: false, delivered: false });
      expect(rowInput({ ...march, challenge: null }, role, after)).toEqual({ opened: false, waits: false, delivered: false });
    }
  });

  it("Herman: har utfordringen hele tiden, men måneden er åpnet først når klokka har passert", () => {
    expect(rowInput(march, "herman", before)).toEqual({ opened: false, waits: false, delivered: false });
    expect(rowInput(march, "herman", after)).toEqual({ opened: true, waits: false, delivered: false });
  });

  it("levert når det finnes et bevis og vi har utfordringen", () => {
    for (const role of [...audience, "herman"] as Role[]) {
      expect(rowInput({ ...march, proof }, role, after)).toEqual({ opened: true, waits: false, delivered: true });
    }
  });

  it("et bevis uten utfordring gjør ikke raden spilt", () => {
    for (const role of [...audience, "herman"] as Role[]) {
      expect(rowInput({ n: 3, challenge: null, proof, reaction: null }, role, after)).toEqual({ opened: false, waits: false, delivered: false });
    }
  });
});

describe("romjula: lydprøven og januar", () => {
  const at = (iso: string) => new Date(iso);
  const month = (n: number, proof: TourMonth["proof"] = null): TourMonth => ({
    n,
    challenge: n < 2 ? { title: "Tittel", text: "Tekst" } : null,
    proof,
    reaction: null,
  });
  const states = (months: TourMonth[], role: Role, now: Date) => rowStates(months.map((m) => rowInput(m, role, now)));
  const proof = { deliveredAt: at("2026-12-24T18:00:00Z"), shared: true };
  const LAST = at("2026-12-31T22:59:59Z");
  const FIRST = at("2026-12-31T23:00:00Z");

  it("julaften er lydprøven rød, og januar er åpen og hvit", () => {
    for (const role of ROLES) {
      const eve = states([month(0), month(1), month(2)], role, at("2026-12-24T17:00:00Z"));
      expect(eve, role).toEqual(["now", "open", "coming"]);
      expect(currentMonth([month(0), month(1), month(2)], role, at("2026-12-24T17:00:00Z")), role).toBe(0);
    }
  });

  it("er lydprøven levert, er ingen rød før januar er her", () => {
    expect(states([month(0, proof), month(1)], "papasan", LAST)).toEqual(["played", "open"]);
    expect(states([month(0, proof), month(1)], "papasan", FIRST)).toEqual(["played", "now"]);
  });

  it("er den ikke levert, tar januar over fra midnatt, og den står åpen", () => {
    expect(states([month(0), month(1)], "papasan", LAST)).toEqual(["now", "open"]);
    expect(states([month(0), month(1)], "papasan", FIRST)).toEqual(["open", "now"]);
  });

  it("uten lydprøven er ingen rød i romjula", () => {
    expect(states([month(1), month(2)], "papasan", LAST)).toEqual(["open", "coming"]);
  });
});

describe("utgaven av beviset", () => {
  const deliveredAt = new Date("2027-01-20T18:00:00Z");
  const changedAt = new Date("2027-01-21T18:00:00Z");

  it("er da det ble levert, til det blir endret", () => {
    expect(editionOf({ deliveredAt })).toBe(deliveredAt);
    expect(editionOf({ deliveredAt, changedAt })).toBe(changedAt);
  });

  it("er det raden henter det lille bildet for", () => {
    const month: TourMonth = {
      n: 0,
      challenge: { title: "Tittel", text: "Tekst" },
      proof: { deliveredAt, changedAt, shared: true },
      reaction: null,
    };
    expect(pictureMonths([month], "mor", changedAt, true)).toEqual([{ n: 0, deliveredAt: changedAt }]);
  });
});

describe("monthAt", () => {
  it("finner måneden på nummeret, også lydprøven, og gir null når den ikke er med", () => {
    const months = [1, 2].map((n): TourMonth => ({ n, challenge: null, proof: null, reaction: null }));
    const zero: TourMonth = { ...months[0], n: 0 };
    expect(monthAt(months, 2)).toBe(months[1]);
    expect(monthAt(months, 0)).toBeNull();
    expect(monthAt([zero, ...months], 0)).toBe(zero);
    expect(monthAt([zero, ...months], 1)).toBe(months[0]);
  });
});

describe("rowMark", () => {
  const challenge = { title: "Tittel", text: "Tekst" };
  const deliveredAt = new Date("2027-03-21T12:00:00Z");
  const reaction: Reaction = { stamp: "raatt", comment: "", stampedAt: new Date("2027-03-22T12:00:00Z") };
  const unshared: TourMonth = { n: 3, challenge, proof: { deliveredAt, shared: false }, reaction: null };
  const shared: TourMonth = { n: 3, challenge, proof: { deliveredAt, shared: true }, reaction: null };
  const stamped: TourMonth = { ...shared, reaction };
  const everyone: readonly Role[] = ROLES;

  it("Herman, delt bevis uten stempel: NYTT BEVIS", () => {
    expect(rowMark("played", shared, "herman", true)).toBe("new-proof");
  });

  it("Herman, bevis som ikke er delt: GJORT, for han har ingenting å se på", () => {
    expect(rowMark("played", unshared, "herman", true)).toBe("done");
  });

  it("Herman, bevis han har stemplet: GJORT", () => {
    expect(rowMark("played", stamped, "herman", true)).toBe("done");
  });

  it("ingen andre ser NYTT BEVIS", () => {
    for (const role of everyone.filter((r) => r !== "herman")) {
      for (const month of [unshared, shared, stamped]) expect(rowMark("played", month, role, true)).toBe("done");
    }
  });

  it("med bryteren av er alle spilte rader GJORT, som i første utgave", () => {
    for (const role of everyone) {
      for (const month of [unshared, shared, stamped]) expect(rowMark("played", month, role, false)).toBe("done");
    }
  });

  it("en rad som ikke er spilt, har ikke noe merke", () => {
    const notPlayed: RowState[] = ["now", "open", "coming"];
    for (const state of notPlayed) {
      for (const role of everyone) {
        expect(rowMark(state, shared, role, true)).toBeNull();
        expect(rowMark(state, { n: 3, challenge, proof: null, reaction: null }, role, true)).toBeNull();
        expect(rowMark(state, shared, role, false)).toBeNull();
      }
    }
  });
});

describe("rowPicture", () => {
  const challenge = { title: "Tittel", text: "Tekst" };
  const deliveredAt = new Date("2027-03-21T12:00:00Z");
  const reaction: Reaction = { stamp: "raatt", comment: "", stampedAt: new Date("2027-03-22T12:00:00Z") };
  const unshared: TourMonth = { n: 3, challenge, proof: { deliveredAt, shared: false }, reaction: null };
  const shared: TourMonth = { n: 3, challenge, proof: { deliveredAt, shared: true }, reaction: null };
  const stamped: TourMonth = { ...shared, reaction };
  const undelivered: TourMonth = { n: 3, challenge, proof: null, reaction: null };
  const everyone: readonly Role[] = ROLES;
  const others = everyone.filter((role) => role !== "papasan");

  it("Papasan får bilde på hver spilt rad, delt eller ikke: beviset er hans eget", () => {
    for (const month of [unshared, shared, stamped]) expect(rowPicture("played", month, "papasan", true)).toBe(true);
  });

  it("Herman, mor og minstemann får bilde bare når beviset er delt", () => {
    expect(others).toHaveLength(3);
    for (const role of others) {
      expect(rowPicture("played", shared, role, true), role).toBe(true);
      expect(rowPicture("played", stamped, role, true), role).toBe(true);
      expect(rowPicture("played", unshared, role, true), role).toBe(false);
    }
  });

  it("en rad som ikke er spilt, får aldri bilde", () => {
    const notPlayed: RowState[] = ["now", "open", "coming"];
    for (const state of notPlayed) {
      for (const role of everyone) {
        for (const month of [unshared, shared, stamped, undelivered]) {
          expect(rowPicture(state, month, role, true)).toBe(false);
        }
      }
    }
  });

  it("uten bevis er det ikke noe bilde, hva raden enn sier", () => {
    for (const role of everyone) expect(rowPicture("played", undelivered, role, true)).toBe(false);
  });

  it("med bryteren av får ingen rad bilde", () => {
    const states: RowState[] = ["played", "now", "open", "coming"];
    for (const state of states) {
      for (const role of everyone) {
        for (const month of [unshared, shared, stamped, undelivered]) {
          expect(rowPicture(state, month, role, false)).toBe(false);
        }
      }
    }
  });

  it("et skjult bevis får aldri bilde, og et prøvebevis er som Papasans eget", () => {
    const hidden: TourMonth = { ...unshared, proof: { deliveredAt, shared: false, hidden: true } };
    for (const role of everyone) {
      expect(rowPicture("played", hidden, role, true), role).toBe(false);
      expect(stubParts(hidden, role, true), role).toBeNull();
    }
    for (const shared of [false, true]) {
      const tried: TourMonth = { ...unshared, proof: { deliveredAt, shared, trial: true } };
      expect(rowPicture("played", tried, "papasan", true)).toBe(true);
    }
  });

  it("svarer det samme som billetten gjør om selve beviset", () => {
    /* Bildet er en del av beviset. Raden skal aldri vise mer enn billetten, og heller ikke mindre. */
    for (const proofsOn of [true, false]) {
      for (const role of everyone) {
        for (const month of [unshared, shared, stamped, undelivered]) {
          const onTicket = stubParts(month, role, proofsOn)?.content === true;
          expect(rowPicture("played", month, role, proofsOn), `${role} ${proofsOn}`).toBe(onTicket);
        }
      }
    }
  });
});

describe("pictureMonths", () => {
  const deliveredAt = new Date("2027-03-21T12:00:00Z");
  const now = new Date("2027-03-25T12:00:00Z");
  const everyone: readonly Role[] = ROLES;

  /** Tolv måneder. De første `opened` har utfordring. proofs sier hvilke som er levert, og om
      de er delt. */
  function tour(opened: number, proofs: Record<number, boolean> = {}): TourMonth[] {
    return Array.from({ length: 12 }, (_, i): TourMonth => {
      const n = i + 1;
      return {
        n,
        challenge: n <= opened ? { title: `Test ${n}`, text: "Tekst" } : null,
        proof: n in proofs ? { deliveredAt, shared: proofs[n] } : null,
        reaction: null,
      };
    });
  }

  /** Månedene det hentes bilde til, som tall. */
  function numbers(months: TourMonth[], role: Role, proofsOn: boolean): number[] {
    return pictureMonths(months, role, now, proofsOn).map(({ n }) => n);
  }

  it("Papasan: alle de spilte månedene, i rekkefølge", () => {
    expect(numbers(tour(3, { 1: true, 2: false }), "papasan", true)).toEqual([1, 2]);
    expect(numbers(tour(3, { 3: false, 1: false }), "papasan", true)).toEqual([1, 3]);
  });

  it("de andre tre: bare de spilte månedene som er delt", () => {
    for (const role of everyone.filter((r) => r !== "papasan")) {
      expect(numbers(tour(3, { 1: true, 2: false, 3: true }), role, true), role).toEqual([1, 3]);
      expect(numbers(tour(3, { 1: false, 2: false }), role, true), role).toEqual([]);
    }
  });

  it("ingen spilte måneder: ingenting å hente", () => {
    for (const role of everyone) expect(numbers(tour(3), role, true)).toEqual([]);
  });

  it("et bevis for en måned uten utfordring gir ikke noe bilde: raden er ikke spilt", () => {
    for (const role of everyone) {
      expect(numbers(tour(2, { 1: true, 5: true }), role, true), role).toEqual([1]);
    }
  });

  it("hele året spilt og delt: tolv bilder, ett for hver måned", () => {
    const all = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, true]));
    for (const role of everyone) {
      expect(numbers(tour(12, all), role, true)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    }
  });

  it("er akkurat de månedene der billetten viser beviset og raden er spilt", () => {
    const months = tour(4, { 1: true, 2: false, 3: true, 7: true });
    for (const role of everyone) {
      const states = rowStates(months.map((month) => rowInput(month, role, now)));
      const onTicket = months
        .filter((month, i) => states[i] === "played" && stubParts(month, role, true)?.content === true)
        .map((month) => month.n);
      expect(numbers(months, role, true), role).toEqual(onTicket);
    }
  });

  it("sier når hvert bevis ble levert, så bildet hentes for akkurat den leveringen", () => {
    const again = new Date("2027-04-02T12:00:00Z");
    const months = tour(3, { 1: true, 2: true });
    months[1] = { ...months[1], proof: { deliveredAt: again, shared: true } };
    for (const role of everyone) {
      expect(pictureMonths(months, role, now, true), role).toEqual([
        { n: 1, deliveredAt },
        { n: 2, deliveredAt: again },
      ]);
    }
  });

  it("det spørres aldri om et skjult bevis, men om prøvebevisene, delt eller ikke", () => {
    const months = tour(4, { 1: false, 2: false, 3: true, 4: true });
    months[0] = { ...months[0], proof: { deliveredAt, shared: false, hidden: true } };
    months[1] = { ...months[1], proof: { deliveredAt, shared: false, trial: true } };
    months[2] = { ...months[2], proof: { deliveredAt, shared: true, trial: true } };
    expect(numbers(months, "papasan", true)).toEqual([2, 3, 4]);
    /* Raden for det skjulte beviset er spilt likevel, med GJORT. */
    const states = rowStates(months.map((month) => rowInput(month, "papasan", now)));
    expect(states.slice(0, 4)).toEqual(["played", "played", "played", "played"]);
    expect(rowMark(states[0], months[0], "papasan", true)).toBe("done");
  });

  it("med bryteren av hentes ingenting, for noen", () => {
    const all = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, true]));
    for (const role of everyone) {
      expect(numbers(tour(12, all), role, false)).toEqual([]);
      expect(numbers(tour(3, { 1: true, 2: false }), role, false)).toEqual([]);
    }
  });
});

describe("keptMonths", () => {
  const months = (title: string): TourMonth[] => [{ n: 1, challenge: { title, text: "Tekst" }, proof: null, reaction: null }];
  const old = months("Test januar");
  const fresh = months("Test januar");

  it("første gang: ingenting å vise før turnéen er hentet", () => {
    expect(keptMonths(null, { status: "loading" })).toBeNull();
    expect(keptMonths(null, { status: "no-contact" })).toBeNull();
  });

  it("klar: månedene serveren ga oss", () => {
    expect(keptMonths(null, { status: "ready", months: fresh })).toBe(fresh);
    expect(keptMonths(old, { status: "ready", months: fresh })).toBe(fresh);
  });

  it("hentes på nytt: de forrige står til svaret kommer", () => {
    expect(keptMonths(old, { status: "loading" })).toBe(old);
  });

  it("uten kontakt slippes de forrige, så de ikke kommer tilbake når det prøves igjen", () => {
    const afterFailure = keptMonths(old, { status: "no-contact" });
    expect(afterFailure).toBeNull();
    expect(keptMonths(afterFailure, { status: "loading" })).toBeNull();
  });
});
