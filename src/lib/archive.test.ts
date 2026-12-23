import { describe, expect, it } from "vitest";
import type { ProofStatus, Reaction, Role, TourMonth } from "../types";
import { ROLES } from "../types";
import { archiveRows, archiveView, type ArchiveRow } from "./archive";
import { rowInput, rowMark, rowStates, type TourAnswer } from "./poster";

const ALL = Array.from({ length: 12 }, (_, i) => i + 1);

const deliveredAt = new Date("2027-03-21T12:00:00Z");
const unshared: ProofStatus = { deliveredAt, shared: false };
const shared: ProofStatus = { deliveredAt, shared: true };
const reaction: Reaction = { stamp: "godkjent", comment: "Tekst", stampedAt: new Date("2027-03-22T12:00:00Z") };

/** Tolv måneder, januar først. known er månedene serveren ga oss utfordringen for, proofs er
    bevisene etter måned, og stamped er månedene Herman har stemplet. */
function year(known: number[], proofs: Record<number, ProofStatus> = {}, stamped: number[] = []): TourMonth[] {
  return ALL.map((n) => ({
    n,
    challenge: known.includes(n) ? { title: `Test ${n}`, text: "Tekst" } : null,
    proof: proofs[n] ?? null,
    reaction: stamped.includes(n) ? reaction : null,
  }));
}

const numbers = (rows: ArchiveRow[]) => rows.map((row) => row.month.n);
const marks = (rows: ArchiveRow[]) => rows.map((row) => row.mark);

/* Julaften før turnéen, en dag i mars, og etter at året er over. */
const christmasEve = new Date("2026-12-24T12:00:00Z");
const march = new Date("2027-03-25T12:00:00Z");
const afterwards = new Date("2028-01-05T12:00:00Z");
const times = [christmasEve, march, afterwards];

const audience: Role[] = ["papasan", "mor", "minstemann"];

describe("archiveRows", () => {
  it("ingenting er levert: arkivet er tomt for alle", () => {
    for (const role of ROLES) {
      expect(archiveRows(year([1, 2, 3]), role, march, true)).toEqual([]);
      expect(archiveRows(year([]), role, march, true)).toEqual([]);
    }
  });

  it("de spilte månedene i månedsrekkefølge, og ikke de som bare er åpne", () => {
    const months = year([1, 2, 3], { 1: shared, 3: unshared });
    expect(numbers(archiveRows(months, "papasan", march, true))).toEqual([1, 3]);
  });

  it("gir raden hele måneden, slik turnéen ga den", () => {
    const months = year([1, 2, 3], { 2: shared }, [2]);
    const rows = archiveRows(months, "papasan", march, true);
    expect(rows).toHaveLength(1);
    expect(rows[0].month).toBe(months[1]);
  });

  it("alle fire har de samme månedene i arkivet, delt eller ikke", () => {
    const months = year(ALL, { 1: shared, 3: unshared });
    for (const role of ROLES) expect(numbers(archiveRows(months, role, march, true))).toEqual([1, 3]);
  });

  it("alt levert: alle tolv", () => {
    const months = year(ALL, Object.fromEntries(ALL.map((n) => [n, shared])));
    for (const role of ROLES) expect(numbers(archiveRows(months, role, afterwards, true))).toEqual(ALL);
  });

  it("Papasan, mor og minstemann: merket er GJORT, delt eller ikke, stemplet eller ikke", () => {
    const months = year([1, 2, 3], { 1: unshared, 2: shared, 3: shared }, [3]);
    for (const role of audience) {
      expect(marks(archiveRows(months, role, march, true))).toEqual(["done", "done", "done"]);
    }
  });

  it("Herman: NYTT BEVIS på et delt bevis han ikke har stemplet, ellers GJORT", () => {
    const months = year(ALL, { 1: unshared, 2: shared, 3: shared }, [3]);
    const rows = archiveRows(months, "herman", march, true);
    expect(numbers(rows)).toEqual([1, 2, 3]);
    expect(marks(rows)).toEqual(["done", "new-proof", "done"]);
  });

  it("et bevis for en måned serveren ikke ga oss utfordringen til, er ikke med", () => {
    /* Uten utfordringen er billetten låst, og raden har ingenting å åpne. */
    const months = year([1], { 1: shared, 2: shared });
    for (const role of ROLES) expect(numbers(archiveRows(months, role, march, true))).toEqual([1]);
  });

  it("klokka flytter ingen måned inn eller ut: et bevis er et bevis", () => {
    /* Herman har alle utfordringene hele tiden. Går klokka hans feil, så mars ikke har åpnet
       hos ham, er den leverte måneden like fullt spilt, som på plakaten. */
    const months = year(ALL, { 1: shared, 3: unshared });
    for (const role of ROLES) {
      for (const now of times) expect(numbers(archiveRows(months, role, now, true))).toEqual([1, 3]);
    }
  });

  it("er alltid enig med plakaten: akkurat radene som er spilt der, med samme merke", () => {
    const tours = [
      year([]),
      year([1]),
      year([1], { 1: unshared }),
      year([1, 2, 3], { 1: shared, 3: unshared }, [1]),
      year([1, 3], { 1: shared, 2: shared, 3: shared }),
      year(ALL, { 2: shared, 5: unshared, 12: shared }, [12]),
      year(ALL, Object.fromEntries(ALL.map((n) => [n, shared])), [1, 2, 3]),
    ];
    for (const months of tours) {
      for (const role of ROLES) {
        for (const now of times) {
          const states = rowStates(months.map((month) => rowInput(month, role, now)));
          const played = months.filter((_, i) => states[i] === "played");
          const rows = archiveRows(months, role, now, true);
          expect(rows.map((row) => row.month)).toEqual(played);
          for (const row of rows) expect(row.mark).toBe(rowMark("played", row.month, role, true));
        }
      }
    }
  });

  it("med bryteren av er arkivet tomt for alle, uansett hva som er levert", () => {
    const tours = [
      year([1, 2, 3]),
      year([1, 2, 3], { 1: unshared, 2: shared }),
      year(ALL, Object.fromEntries(ALL.map((n) => [n, shared])), ALL),
    ];
    for (const months of tours) {
      for (const role of ROLES) {
        for (const now of times) expect(archiveRows(months, role, now, false)).toEqual([]);
      }
    }
  });
});

describe("archiveView", () => {
  const months = year(ALL, { 1: shared, 3: unshared });
  const everyStatus: TourAnswer["status"][] = ["loading", "no-contact", "ready"];

  it("med bryteren av er det aldri noe å vente på og aldri noe å vise, uansett hva turnéen sier", () => {
    /* Backstage er som i første utgave: stegene, med en gang, og ingenting under. */
    for (const status of everyStatus) {
      for (const kept of [null, months]) {
        for (const role of ROLES) {
          expect(archiveView(status, kept, role, march, false)).toEqual({ status: "ready", rows: [] });
        }
      }
    }
  });

  it("uten kontakt: som plakaten", () => {
    for (const role of ROLES) {
      expect(archiveView("no-contact", null, role, march, true)).toEqual({ status: "no-contact" });
    }
  });

  it("turnéen er på vei, og vi har ingen måneder ennå: venter, som plakaten", () => {
    for (const role of ROLES) {
      expect(archiveView("loading", null, role, march, true)).toEqual({ status: "waiting" });
    }
  });

  it("turnéen hentes på nytt: radene vi hadde, står til svaret kommer", () => {
    /* Etter en deling eller et stempel lukkes billetten tilbake hit. Raden han åpnet, må stå
       der, ellers har fokus ingen steder å gå. */
    const view = archiveView("loading", months, "herman", march, true);
    expect(view.status).toBe("ready");
    expect(view.status === "ready" && numbers(view.rows)).toEqual([1, 3]);
  });

  it("klar: radene i arkivet, de samme som archiveRows gir", () => {
    for (const role of ROLES) {
      expect(archiveView("ready", months, role, march, true)).toEqual({
        status: "ready",
        rows: archiveRows(months, role, march, true),
      });
    }
    const herman = archiveView("ready", months, "herman", march, true);
    expect(herman.status === "ready" && marks(herman.rows)).toEqual(["new-proof", "done"]);
  });

  it("klar uten spilte måneder: ingen rader, så det står ingenting under stegene", () => {
    for (const role of ROLES) {
      expect(archiveView("ready", year([1, 2, 3]), role, march, true)).toEqual({ status: "ready", rows: [] });
    }
  });
});
