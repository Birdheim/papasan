import { describe, expect, it } from "vitest";
import { FACES, MONTH_FACES, faceFont, faceOf, faceSheet, isHired, type FaceKey } from "./faces";
import { comingTiers, fitName, fitNow, layOut, lineup, nameSetting, type LineupRow } from "./lineup";

/* Tallene er regnet ut med det samme regnestykket som plakaten ble tegnet med. Navnene er oppdiktet. */

describe("hovednavnet", () => {
  it.each<[string, FaceKey, FaceKey, string[], number, number]>([
    ["Prøvenavn", "anton", "anton", ["Prøvenavn"], 4.351, 0.1974],
    ["Et navn til prøve", "ultra", "anton", ["Et navn", "til prøve"], 3.641, 0.2359],
    ["Et navn til prøve", "grenze", "grenze", ["Et navn", "til prøve"], 3.371, 0.1629],
    ["Mm", "bungee", "bungee", ["Mm"], 1.732, 0.3168],
    ["Åse prøver noe", "shrikhand", "anton", ["Åse prøver", "noe"], 4.473, 0.1921],
    ["Prøve", "marker", "marker", ["Prøve"], 3.5, 0.2114],
  ])("%s i %s", (title, own, face, lines, em, lead) => {
    const fit = fitNow(title, own);
    expect(fit.face).toBe(face);
    expect(fit.lines).toEqual(lines);
    expect(fit.em).toBeCloseTo(em, 2);
    expect(fit.lead).toBeCloseTo(lead, 3);
  });

  it("er aldri bredere enn arket, og får husskriften når dens egen blir for lav", () => {
    for (const own of Object.keys(FACES) as FaceKey[]) {
      const fit = fitNow("ABCDEFGHIJKLMNOPQRSTU", own);
      expect(fit.face).toBe("anton");
      expect(fit.lead / FACES.anton.measure).toBeCloseTo(1 / fit.em);
    }
  });
});

describe("de andre navnene", () => {
  it.each<[string, FaceKey, FaceKey, string[], number]>([
    ["Et navn til prøve", "ultra", "ultra", ["Et navn", "til prøve"], 6.546],
    ["Et navn til prøve", "grenze", "grenze", ["Et navn til prøve"], 6.618],
    ["ABCDEFGHIJKLMNOPQRSTU", "ultra", "anton", ["ABCDEFGHIJKLMNOPQRSTU"], 9.988],
    ["Åse prøver noe", "shrikhand", "shrikhand", ["Åse prøver noe"], 9.675],
  ])("%s i %s", (title, own, face, lines, em) => {
    const fit = fitName(title, own);
    expect(fit.face).toBe(face);
    expect(fit.lines).toEqual(lines);
    expect(fit.em).toBeCloseTo(em, 2);
  });

  it("lydprøven deler aldri linje, og stjeler ikke plassen til den neste", () => {
    const name = (ratio: number) => ({ ratio, open: false });
    const sizes = layOut([{ ...name(5), wide: true }, name(5), name(5)]);
    expect(sizes.map(({ alone }) => alone)).toEqual([true, false, false]);
    expect(layOut([name(5), { ...name(5), wide: true }]).map(({ alone }) => alone)).toEqual([true, true]);
  });

  it("to spilte deler linje når begge får plass, og et åpent navn står alene", () => {
    const name = (ratio: number, open = false) => ({ ratio, open });
    const sizes = layOut([name(5), name(6), name(12), name(4, true), name(4), name(9)]);
    expect(sizes.map(({ alone }) => alone)).toEqual([false, false, true, true, true, true]);
    expect(sizes.map(({ s }) => s)).toEqual([1.3, 1.3, 1.3, 2.05, 1.3, 1.3]);
  });
});

describe("månedene som kommer", () => {
  it("den første har en linje for seg selv, og det blir aldri ett lite navn til overs", () => {
    for (let count = 1; count <= 12; count++) {
      const tiers = comingTiers(count);
      expect(tiers).toHaveLength(count);
      expect(tiers[0]).toBe(1);
      expect(tiers.filter((tier) => tier === 1)).toHaveLength(1);
      expect(tiers.filter((tier) => tier === 3).length % 3).toBe(0);
      if (count !== 2) expect(tiers.filter((tier) => tier === 2).length % 2).toBe(0);
    }
    expect(comingTiers(0)).toEqual([]);
    expect(comingTiers(11)).toEqual([1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3]);
  });
});

describe("hele plakaten", () => {
  const row = (state: LineupRow["state"], title: string | null = null): LineupRow => ({ state, title, face: "anton" });

  it("julaften: januar er rød, og de elleve andre har teip og ikke noe navn", () => {
    const { lead, placed } = lineup([row("now", "Prøvenavn"), ...Array.from({ length: 11 }, () => row("coming"))]);
    expect(lead).toBeGreaterThan(0.14);
    expect(placed[0].tier).toBeNull();
    expect(placed.slice(1).map(({ tier }) => tier)).toEqual(comingTiers(11));
    expect(placed.slice(1).every(({ setting }) => setting == null)).toBe(true);
  });

  it("uten rød måned er det ikke noe hovednavn", () => {
    expect(lineup([row("played", "Prøvenavn"), row("coming")]).lead).toBeNull();
  });

  it("et kort hovednavn tåler det slitte trykket, et på 21 bokstaver gjør ikke det", () => {
    expect(lineup([row("now", "Prøve")]).small).toBe(false);
    expect(lineup([row("now", "ABCDEFGHIJKLMNOPQRSTU")]).small).toBe(true);
  });

  it("Herman ser navnene under teipen, og den første av dem står alene og stor", () => {
    const { placed } = lineup([row("coming", "Prøve"), row("coming", "Prøve"), row("coming", "Prøve")]);
    expect(placed.map(({ tier }) => tier)).toEqual([1, 2, 2]);
    expect(placed.map(({ setting }) => setting?.size?.alone)).toEqual([true, false, false]);
    expect(placed[0].setting!.size!.s).toBeGreaterThan(placed[1].setting!.size!.s);
  });

  it("en ring over første linje får luft", () => {
    expect(nameSetting("Åse", "anton").tall).toBe(true);
    expect(nameSetting("Prøve", "anton").tall).toBe(false);
  });
});

describe("skriftene", () => {
  it("følger måneden, men en skrift på utfordringen går foran", () => {
    expect(faceOf(1)).toBe("anton");
    expect(faceOf(1, "bungee")).toBe("bungee");
    expect(faceOf(1, "finnes ikke")).toBe("anton");
    expect(faceOf(1, "toString")).toBe("anton");
    for (let n = 1; n <= 12; n++) expect(FACES[faceOf(n)]).toBeDefined();
  });

  it("Google blir spurt om det samme alfabetet for alle", () => {
    const others = (Object.keys(FACES) as FaceKey[]).filter(isHired);
    const alphabet = new URL(faceSheet(["ultra"])).searchParams.get("text");
    expect(alphabet).toMatch(/^ABC/);
    for (const key of others) expect(new URL(faceSheet([key])).searchParams.get("text")).toBe(alphabet);
    /* Alle hentes i ett, og husskriften er på siden fra før. */
    const all = new URL(faceSheet(others)).searchParams;
    expect(all.getAll("family")).toHaveLength(others.length);
    expect(all.getAll("text")).toEqual([alphabet]);
    expect(MONTH_FACES).not.toContain("anton");
  });

  it("nettleseren spørres om skriften med vekten og navnet sitt", () => {
    expect(faceFont("rozha")).toBe('400 20px "Rozha One"');
    expect(faceFont("grenze")).toBe('900 20px "Grenze Gotisch"');
  });
});
