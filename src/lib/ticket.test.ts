import { describe, expect, it } from "vitest";
import { monthFromSearch, withoutMonth } from "./ticket";

/* Månedslenkene skal fortsette å virke. Disse testene holder dem fast. */
describe("monthFromSearch", () => {
  it("leser alle tolv månedene", () => {
    for (let n = 1; n <= 12; n++) expect(monthFromSearch(`?m=${n}`)).toBe(n);
  });

  it("leser lydprøven", () => {
    expect(monthFromSearch("?m=0")).toBe(0);
    expect(monthFromSearch("?m=00")).toBe(0);
  });

  it("tåler null foran og andre ting i adressen", () => {
    expect(monthFromSearch("?m=03")).toBe(3);
    expect(monthFromSearch("?x=1&m=7")).toBe(7);
    expect(monthFromSearch("?m=12&x=1")).toBe(12);
  });

  it("gir null når det ikke er en måned", () => {
    for (const s of ["", "?", "?m=", "?m=000", "?m=13", "?m=1.5", "?m=-1", "?m=mars", "?n=3"]) {
      expect(monthFromSearch(s)).toBeNull();
    }
  });
});

describe("withoutMonth", () => {
  it("fjerner m og lar resten av adressen stå", () => {
    expect(withoutMonth("https://x.test/papasan/?m=3#/m/3")).toBe("https://x.test/papasan/#/m/3");
    expect(withoutMonth("https://x.test/papasan/?m=3")).toBe("https://x.test/papasan/");
    expect(withoutMonth("https://x.test/papasan/?now=2027-03-01&m=3#/")).toBe(
      "https://x.test/papasan/?now=2027-03-01#/",
    );
  });

  it("endrer ingenting når det ikke er noen m", () => {
    expect(withoutMonth("https://x.test/papasan/#/backstage")).toBe("https://x.test/papasan/#/backstage");
    expect(withoutMonth("https://x.test/papasan/")).toBe("https://x.test/papasan/");
  });

  it("fjerner også en m som ikke er en måned", () => {
    expect(withoutMonth("https://x.test/papasan/?m=13#/")).toBe("https://x.test/papasan/#/");
  });

  it("blir på samme vert også når stien begynner med to skråstreker", () => {
    const href = "https://x.test//papasan/?m=3";
    expect(new URL(withoutMonth(href), href).origin).toBe("https://x.test");
  });
});
