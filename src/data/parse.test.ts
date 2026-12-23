import { Timestamp } from "firebase/firestore/lite";
import { describe, expect, it } from "vitest";
import { challengeFrom, monthFromId, proofContentFrom, proofFrom, reactionFrom } from "./parse";

describe("monthFromId", () => {
  it("leser to sifre fra 01 til 12", () => {
    expect(monthFromId("01")).toBe(1);
    expect(monthFromId("09")).toBe(9);
    expect(monthFromId("12")).toBe(12);
  });

  it("00 er lydprøven", () => expect(monthFromId("00")).toBe(0));

  it("godtar ingenting annet", () => {
    for (const id of ["1", "0", "13", "001", " 01", "januar", ""]) expect(monthFromId(id), id).toBeNull();
  });
});

describe("challengeFrom", () => {
  it("leser tittel og tekst", () => {
    expect(challengeFrom({ title: "Test januar", text: "Tekst\nmed to linjer" })).toEqual({
      title: "Test januar",
      text: "Tekst\nmed to linjer",
    });
  });

  it("tar med sted og skrift når de står der", () => {
    expect(challengeFrom({ title: "Test", text: "Tekst", place: "Sted", typeface: "Skrift" })).toEqual({
      title: "Test",
      text: "Tekst",
      place: "Sted",
      typeface: "Skrift",
    });
  });

  it("utelater sted og skrift som er tomme eller ikke er tekst", () => {
    expect(challengeFrom({ title: "Test", text: "Tekst", place: "", typeface: 7 })).toEqual({ title: "Test", text: "Tekst" });
  });

  it("tar ikke med andre felt, som opensAt", () => {
    expect(challengeFrom({ title: "Test", text: "Tekst", opensAt: Timestamp.fromMillis(0) })).toEqual({
      title: "Test",
      text: "Tekst",
    });
  });

  it("regner et dokument uten tittel og tekst som manglende", () => {
    expect(challengeFrom(undefined)).toBeNull();
    expect(challengeFrom({})).toBeNull();
    expect(challengeFrom({ title: "Test" })).toBeNull();
    expect(challengeFrom({ text: "Tekst" })).toBeNull();
    expect(challengeFrom({ title: 1, text: "Tekst" })).toBeNull();
    expect(challengeFrom({ title: "Test", text: null })).toBeNull();
  });
});

describe("proofFrom", () => {
  const when = new Date("2027-01-20T18:30:00.000Z");

  it("leser tidspunktet og om det er delt", () => {
    expect(proofFrom({ deliveredAt: Timestamp.fromDate(when), shared: true })).toEqual({ deliveredAt: when, shared: true });
    expect(proofFrom({ deliveredAt: Timestamp.fromDate(when), shared: false })).toEqual({ deliveredAt: when, shared: false });
  });

  it("regner det som ikke delt når shared ikke er nøyaktig true", () => {
    for (const shared of [undefined, null, "true", 1, {}]) {
      expect(proofFrom({ deliveredAt: Timestamp.fromDate(when), shared })).toEqual({ deliveredAt: when, shared: false });
    }
  });

  it("regner et dokument uten Timestamp i deliveredAt som manglende", () => {
    expect(proofFrom(undefined)).toBeNull();
    expect(proofFrom({})).toBeNull();
    expect(proofFrom({ shared: true })).toBeNull();
    expect(proofFrom({ deliveredAt: when, shared: true })).toBeNull();
    expect(proofFrom({ deliveredAt: when.toISOString() })).toBeNull();
    expect(proofFrom({ deliveredAt: when.getTime() })).toBeNull();
    expect(proofFrom({ deliveredAt: { seconds: 1, nanoseconds: 0 } })).toBeNull();
  });
});

describe("proofContentFrom", () => {
  const files = [
    { path: "proof/01/a", type: "image/png", size: 1200 },
    { path: "proof/01/b", type: "video/mp4", size: 3400 },
  ];

  /* Det lille bildet, slik siden lager det: en data-URL med JPEG i base64. */
  const thumb = `data:image/jpeg;base64,/9j/${"A".repeat(400)}==`;

  it("leser teksten og filene, i rekkefølgen de ligger", () => {
    expect(proofContentFrom({ text: "Tekst\nmed to linjer", files, thumb: "" })).toEqual({
      text: "Tekst\nmed to linjer",
      files,
      thumb: null,
    });
  });

  it("tar en tom tekst: den er valgfri", () => {
    expect(proofContentFrom({ text: "", files, thumb: "" })).toEqual({ text: "", files, thumb: null });
  });

  it("leser det lille bildet når det er en data-URL med JPEG", () => {
    expect(proofContentFrom({ text: "Tekst", files, thumb })).toEqual({ text: "Tekst", files, thumb });
  });

  it("tar det lille bildet på akkurat 30 000 tegn, og ikke ett til", () => {
    const start = "data:image/jpeg;base64,/9j/";
    const longest = start + "A".repeat(30_000 - start.length);
    expect(proofContentFrom({ text: "Tekst", files, thumb: longest })?.thumb).toBe(longest);
    expect(proofContentFrom({ text: "Tekst", files, thumb: `${longest}A` })).toEqual({ text: "Tekst", files, thumb: null });
  });

  it("et bevis uten feltet thumb er like gyldig, og har ikke noe bilde", () => {
    expect(proofContentFrom({ text: "Tekst", files })).toEqual({ text: "Tekst", files, thumb: null });
  });

  it("gir null for et lite bilde som ikke er en data-URL med JPEG, og beholder resten av beviset", () => {
    const others = [
      "",
      7,
      null,
      true,
      [thumb],
      { url: thumb },
      "data:text/html;base64,PHNjcmlwdD4=",
      "data:image/svg+xml;base64,PHN2Zz4=",
      "data:image/png;base64,iVBORw0KGgo=",
      "javascript:alert(1)",
      "https://example.com/bilde.jpg",
      "proof/01/a",
      ` ${thumb}`,
      `${thumb}\n`,
      `${thumb}" onerror="alert(1)`,
    ];
    for (const bad of others) {
      expect(proofContentFrom({ text: "Tekst", files, thumb: bad }), JSON.stringify(bad).slice(0, 40)).toEqual({
        text: "Tekst",
        files,
        thumb: null,
      });
    }
  });

  it("tar ikke med andre felt, verken i dokumentet eller i en fil", () => {
    const content = proofContentFrom({
      text: "Tekst",
      files: [{ path: "proof/01/a", type: "image/png", size: 1, name: "Navn" }],
      shared: true,
    });
    expect(content).toEqual({ text: "Tekst", files: [{ path: "proof/01/a", type: "image/png", size: 1 }], thumb: null });
    expect(Object.keys(content!).sort()).toEqual(["files", "text", "thumb"]);
  });

  it("utelater en fil som mangler sti, type eller størrelse, og beholder resten", () => {
    const content = proofContentFrom({
      text: "Tekst",
      files: [
        { type: "image/png", size: 1 },
        { path: "", type: "image/png", size: 1 },
        { path: "proof/01/a", size: 1 },
        { path: "proof/01/a", type: "image/png" },
        { path: "proof/01/a", type: "image/png", size: "1" },
        { path: 7, type: "image/png", size: 1 },
        "proof/01/a",
        null,
        files[1],
      ],
    });
    expect(content).toEqual({ text: "Tekst", files: [files[1]], thumb: null });
  });

  it("gir en tom liste når ingen av filene kan brukes", () => {
    expect(proofContentFrom({ text: "Tekst", files: [] })).toEqual({ text: "Tekst", files: [], thumb: null });
    expect(proofContentFrom({ text: "Tekst", files: [null] })).toEqual({ text: "Tekst", files: [], thumb: null });
  });

  it("regner et dokument uten tekst eller uten liste med filer som manglende", () => {
    expect(proofContentFrom(undefined)).toBeNull();
    expect(proofContentFrom({})).toBeNull();
    expect(proofContentFrom({ text: "Tekst" })).toBeNull();
    expect(proofContentFrom({ files })).toBeNull();
    expect(proofContentFrom({ text: 7, files })).toBeNull();
    expect(proofContentFrom({ text: null, files })).toBeNull();
    expect(proofContentFrom({ text: "Tekst", files: "proof/01/a" })).toBeNull();
    expect(proofContentFrom({ text: "Tekst", files: { 0: files[0] } })).toBeNull();
    /* Et bilde alene er ikke et bevis. */
    expect(proofContentFrom({ thumb })).toBeNull();
    expect(proofContentFrom({ text: "Tekst", thumb })).toBeNull();
    expect(proofContentFrom({ files, thumb })).toBeNull();
  });
});

describe("reactionFrom", () => {
  const when = new Date("2027-02-03T09:15:00.000Z");
  const stampedAt = Timestamp.fromDate(when);

  it("leser stempelet, kommentaren og tidspunktet", () => {
    expect(reactionFrom({ stamp: "raatt", comment: "Kommentar\nmed to linjer", stampedAt })).toEqual({
      stamp: "raatt",
      comment: "Kommentar\nmed to linjer",
      stampedAt: when,
    });
  });

  it("kjenner de tre stemplene", () => {
    for (const stamp of ["raatt", "godkjent", "tvilsomt"]) {
      expect(reactionFrom({ stamp, comment: "", stampedAt })?.stamp).toBe(stamp);
    }
  });

  it("gir en tom kommentar når den mangler eller ikke er tekst", () => {
    for (const comment of [undefined, null, 7, ["Tekst"]]) {
      expect(reactionFrom({ stamp: "godkjent", comment, stampedAt })).toEqual({ stamp: "godkjent", comment: "", stampedAt: when });
    }
  });

  it("regner et dokument med et stempel siden ikke kjenner som manglende", () => {
    for (const stamp of ["bra", "RAATT", "rått", "", 1, null, undefined, ["raatt"]]) {
      expect(reactionFrom({ stamp, comment: "Tekst", stampedAt }), String(stamp)).toBeNull();
    }
  });

  it("regner et dokument uten Timestamp i stampedAt som manglende", () => {
    expect(reactionFrom(undefined)).toBeNull();
    expect(reactionFrom({})).toBeNull();
    expect(reactionFrom({ stamp: "raatt", comment: "Tekst" })).toBeNull();
    expect(reactionFrom({ stamp: "raatt", comment: "Tekst", stampedAt: when })).toBeNull();
    expect(reactionFrom({ stamp: "raatt", comment: "Tekst", stampedAt: when.toISOString() })).toBeNull();
    expect(reactionFrom({ stamp: "raatt", comment: "Tekst", stampedAt: { seconds: 1, nanoseconds: 0 } })).toBeNull();
  });

  it("tar ikke med andre felt", () => {
    expect(reactionFrom({ stamp: "tvilsomt", comment: "Tekst", stampedAt, shared: true })).toEqual({
      stamp: "tvilsomt",
      comment: "Tekst",
      stampedAt: when,
    });
  });
});
