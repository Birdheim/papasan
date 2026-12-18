import { describe, expect, it } from "vitest";
import { monthFromSearch } from "./ticket";

/* Adressene i QR-kodene kan aldri endres etter at billettene er trykket. Disse testene holder dem fast. */
describe("monthFromSearch", () => {
  it("leser alle tolv månedene slik de står i QR-kodene", () => {
    for (let n = 1; n <= 12; n++) expect(monthFromSearch(`?m=${n}`)).toBe(n);
  });

  it("tåler null foran og andre ting i adressen", () => {
    expect(monthFromSearch("?m=03")).toBe(3);
    expect(monthFromSearch("?x=1&m=7")).toBe(7);
    expect(monthFromSearch("?m=12&x=1")).toBe(12);
  });

  it("gir null når det ikke er en måned", () => {
    for (const s of ["", "?", "?m=", "?m=0", "?m=13", "?m=00", "?m=1.5", "?m=-1", "?m=mars", "?n=3"]) {
      expect(monthFromSearch(s)).toBeNull();
    }
  });
});
