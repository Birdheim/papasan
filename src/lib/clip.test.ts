import { describe, expect, it } from "vitest";
import { clip } from "./clip";

describe("clip", () => {
  it("lar en tekst som er kort nok, være", () => {
    expect(clip("", 5)).toBe("");
    expect(clip("Tekst", 5)).toBe("Tekst");
    expect(clip("Tekst\nmed linjeskift", 2000)).toBe("Tekst\nmed linjeskift");
  });

  it("kutter en tekst som er for lang", () => {
    expect(clip("Tekst", 3)).toBe("Tek");
    expect(clip("x".repeat(2001), 2000)).toHaveLength(2000);
  });

  it("deler ikke et tegn som er laget av to", () => {
    /* \u{1F600} er en emoji. JavaScript teller den som to. */
    const text = "ab\u{1F600}";
    expect(text).toHaveLength(4);
    expect(clip(text, 4)).toBe(text);
    expect(clip(text, 3)).toBe("ab");
    expect(clip(text, 2)).toBe("ab");
  });

  it("æ, ø og å teller som ett tegn hver", () => {
    expect(clip("æøåæøå", 3)).toBe("æøå");
  });
});
