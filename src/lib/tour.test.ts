import { describe, expect, it } from "vitest";
import { currentMonth, daysUntilOpen, isOpen, lastDay, osloDay, two } from "./tour";

/* Tidspunktene er skrevet i UTC. Norge er én time foran om vinteren og to om sommeren
   (sommertid fra 28. mars til 31. oktober i 2027). */
describe("norsk tid", () => {
  it("gir datoen i Norge, ikke i UTC", () => {
    expect(osloDay(new Date("2026-12-31T22:59:59Z"))).toEqual({ year: 2026, month: 12, day: 31 });
    expect(osloDay(new Date("2026-12-31T23:00:00Z"))).toEqual({ year: 2027, month: 1, day: 1 });
    expect(osloDay(new Date("2027-06-30T22:00:00Z"))).toEqual({ year: 2027, month: 7, day: 1 });
  });
});

describe("isOpen", () => {
  it("januar åpner ved midnatt norsk tid natt til 1. januar 2027", () => {
    expect(isOpen(1, new Date("2026-12-31T22:59:59Z"))).toBe(false);
    expect(isOpen(1, new Date("2026-12-31T23:00:00Z"))).toBe(true);
  });

  it("april åpner ved midnatt norsk sommertid", () => {
    expect(isOpen(4, new Date("2027-03-31T21:59:59Z"))).toBe(false);
    expect(isOpen(4, new Date("2027-03-31T22:00:00Z"))).toBe(true);
  });

  it("november åpner ved midnatt etter at sommertiden er slutt", () => {
    expect(isOpen(11, new Date("2027-10-31T22:59:59Z"))).toBe(false);
    expect(isOpen(11, new Date("2027-10-31T23:00:00Z"))).toBe(true);
  });

  it("ingenting er åpent før turnéen, og alt er åpent etter", () => {
    for (let n = 1; n <= 12; n++) {
      expect(isOpen(n, new Date("2026-12-24T17:00:00Z"))).toBe(false);
      expect(isOpen(n, new Date("2028-01-01T12:00:00Z"))).toBe(true);
    }
  });

  it("en åpnet måned er fortsatt åpen etter fristen", () => {
    expect(isOpen(3, new Date("2027-08-15T12:00:00Z"))).toBe(true);
  });
});

describe("currentMonth", () => {
  it("er måneden vi er i under turnéen", () => {
    expect(currentMonth(new Date("2027-03-21T12:00:00Z"))).toBe(3);
    expect(currentMonth(new Date("2027-12-31T22:59:59Z"))).toBe(12);
  });

  it("er null før og etter turnéåret", () => {
    expect(currentMonth(new Date("2026-12-24T17:00:00Z"))).toBeNull();
    expect(currentMonth(new Date("2027-12-31T23:00:00Z"))).toBeNull();
  });
});

describe("daysUntilOpen", () => {
  it("teller hele dager til den 1., slik den låste billetten viser", () => {
    expect(daysUntilOpen(4, new Date("2027-03-21T12:00:00Z"))).toBe(11);
    expect(daysUntilOpen(1, new Date("2026-12-24T17:00:00Z"))).toBe(8);
    expect(daysUntilOpen(4, new Date("2027-03-31T21:59:59Z"))).toBe(1);
  });

  it("teller riktig over overgangen til sommertid", () => {
    expect(daysUntilOpen(4, new Date("2027-03-27T12:00:00Z"))).toBe(5);
    expect(daysUntilOpen(11, new Date("2027-10-30T12:00:00Z"))).toBe(2);
  });
});

describe("lastDay", () => {
  it("februar 2027 har 28 dager", () => {
    expect(lastDay(2)).toBe(28);
  });

  it("gir fristen for hver måned", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(lastDay)).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  });
});

describe("two", () => {
  it("setter null foran ett siffer", () => {
    expect(two(4)).toBe("04");
    expect(two(12)).toBe("12");
  });
});
