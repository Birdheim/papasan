import { describe, expect, it } from "vitest";
import type { Reaction, Role, TourMonth } from "../types";
import { ROLES } from "../types";
import { keptMonths, rowInput, rowMark, rowStates, type RowInput, type RowState } from "./poster";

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
      expect(rowInput(march, role, before)).toEqual({ opened: true, delivered: false });
      expect(rowInput({ ...march, challenge: null }, role, after)).toEqual({ opened: false, delivered: false });
    }
  });

  it("Herman: har utfordringen hele tiden, men måneden er åpnet først når klokka har passert", () => {
    expect(rowInput(march, "herman", before)).toEqual({ opened: false, delivered: false });
    expect(rowInput(march, "herman", after)).toEqual({ opened: true, delivered: false });
  });

  it("levert når det finnes et bevis og vi har utfordringen", () => {
    for (const role of [...audience, "herman"] as Role[]) {
      expect(rowInput({ ...march, proof }, role, after)).toEqual({ opened: true, delivered: true });
    }
  });

  it("et bevis uten utfordring gjør ikke raden spilt", () => {
    for (const role of [...audience, "herman"] as Role[]) {
      expect(rowInput({ n: 3, challenge: null, proof, reaction: null }, role, after)).toEqual({ opened: false, delivered: false });
    }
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
