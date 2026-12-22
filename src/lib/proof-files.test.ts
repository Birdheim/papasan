import { describe, expect, it } from "vitest";
import { FILES_MAX, FILE_MAX_BYTES, mediaKind, numbered, percent, refusalFor, sift } from "./proof-files";

const MB = 1024 * 1024;

describe("mediaKind", () => {
  it("kjenner bilder og videoer på MIME-typen", () => {
    expect(mediaKind("image/jpeg")).toBe("image");
    expect(mediaKind("image/heic")).toBe("image");
    expect(mediaKind("video/mp4")).toBe("video");
    expect(mediaKind("video/quicktime")).toBe("video");
  });

  it("alt annet er ingen av delene", () => {
    for (const type of ["", "application/pdf", "audio/mpeg", "text/plain", "image", "video", "ximage/png"]) {
      expect(mediaKind(type)).toBeNull();
    }
  });
});

describe("refusalFor", () => {
  it("et bilde og en video under grensen slipper inn", () => {
    expect(refusalFor({ type: "image/png", size: 1 })).toBeNull();
    expect(refusalFor({ type: "video/mp4", size: 299 * MB })).toBeNull();
    expect(refusalFor({ type: "video/mp4", size: FILE_MAX_BYTES - 1 })).toBeNull();
  });

  it("grensen er 300 MB, og akkurat 300 MB er for mye, som i reglene på serveren", () => {
    expect(FILE_MAX_BYTES).toBe(300 * MB);
    expect(refusalFor({ type: "video/mp4", size: FILE_MAX_BYTES })).toBe("size");
    expect(refusalFor({ type: "image/jpeg", size: FILE_MAX_BYTES + 1 })).toBe("size");
  });

  it("feil slags fil nektes for typen, også når den er for stor", () => {
    expect(refusalFor({ type: "application/pdf", size: 10 })).toBe("type");
    expect(refusalFor({ type: "", size: 10 })).toBe("type");
    expect(refusalFor({ type: "application/zip", size: FILE_MAX_BYTES * 2 })).toBe("type");
  });
});

describe("sift", () => {
  const image = { type: "image/jpeg", size: 2 * MB };
  const video = { type: "video/mp4", size: 80 * MB };
  const pdf = { type: "application/pdf", size: MB };
  const huge = { type: "video/mp4", size: 301 * MB };

  it("alt som er bilde eller video og lite nok, slipper inn i den rekkefølgen han valgte", () => {
    expect(sift([image, video, image], FILES_MAX)).toEqual({
      keep: [
        { index: 0, kind: "image" },
        { index: 1, kind: "video" },
        { index: 2, kind: "image" },
      ],
      refused: [],
    });
  });

  it("feil slags fil legges ikke til, og grunnen meldes", () => {
    expect(sift([pdf, image], FILES_MAX)).toEqual({ keep: [{ index: 1, kind: "image" }], refused: ["type"] });
  });

  it("for stor fil legges ikke til, og grunnen meldes", () => {
    expect(sift([image, huge], FILES_MAX)).toEqual({ keep: [{ index: 0, kind: "image" }], refused: ["size"] });
  });

  it("hver grunn meldes én gang, i den rekkefølgen de kom", () => {
    expect(sift([huge, pdf, huge, pdf, video], FILES_MAX)).toEqual({
      keep: [{ index: 4, kind: "video" }],
      refused: ["size", "type"],
    });
  });

  it("ingenting valgt gir ingenting", () => {
    expect(sift([], FILES_MAX)).toEqual({ keep: [], refused: [] });
  });

  it("det er plass til tjue, og de som ikke får plass faller bort uten en grunn", () => {
    expect(FILES_MAX).toBe(20);
    const many = Array.from({ length: 25 }, () => image);
    const all = sift(many, FILES_MAX);
    expect(all.keep.map((kept) => kept.index)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(all.refused).toEqual([]);
    expect(sift(many, 2).keep.map((kept) => kept.index)).toEqual([0, 1]);
    expect(sift(many, 0).keep).toEqual([]);
    expect(sift(many, -3).keep).toEqual([]);
  });

  it("en nektet fil bruker ikke opp en plass, og meldes også når det er fullt", () => {
    expect(sift([pdf, image, huge, video], 1)).toEqual({ keep: [{ index: 1, kind: "image" }], refused: ["type", "size"] });
    expect(sift([pdf], 0)).toEqual({ keep: [], refused: ["type"] });
  });
});

describe("numbered", () => {
  it("bilder og videoer telles hver for seg, i rekkefølgen de ligger", () => {
    const files = [
      { type: "image/jpeg", path: "a" },
      { type: "video/mp4", path: "b" },
      { type: "image/png", path: "c" },
      { type: "video/quicktime", path: "d" },
    ];
    expect(numbered(files).map(({ kind, number, file }) => [kind, number, file.path])).toEqual([
      ["image", 1, "a"],
      ["video", 1, "b"],
      ["image", 2, "c"],
      ["video", 2, "d"],
    ]);
  });

  it("en fil som verken er bilde eller video, vises ikke og bruker ikke opp et nummer", () => {
    const files = [{ type: "image/jpeg" }, { type: "application/pdf" }, { type: "image/jpeg" }];
    expect(numbered(files).map(({ kind, number }) => [kind, number])).toEqual([
      ["image", 1],
      ["image", 2],
    ]);
  });

  it("ingen filer gir ingen", () => {
    expect(numbered([])).toEqual([]);
  });
});

describe("percent", () => {
  it("hele tall, rundet ned", () => {
    expect(percent({ sent: 0, total: 1000 })).toBe(0);
    expect(percent({ sent: 424, total: 1000 })).toBe(42);
    expect(percent({ sent: 429, total: 1000 })).toBe(42);
    expect(percent({ sent: 1, total: 3 })).toBe(33);
    expect(percent({ sent: 2, total: 3 })).toBe(66);
  });

  it("100 står der først når alt er sendt", () => {
    expect(percent({ sent: 999, total: 1000 })).toBe(99);
    expect(percent({ sent: 300 * MB - 1, total: 300 * MB })).toBe(99);
    expect(percent({ sent: 1000, total: 1000 })).toBe(100);
  });

  it("blir aldri en prosent for lite av avrunding i regnestykket", () => {
    for (let sent = 0; sent <= 100; sent++) expect(percent({ sent, total: 100 })).toBe(sent);
    expect(percent({ sent: 29, total: 100 })).toBe(29);
    expect(percent({ sent: 57 * MB, total: 100 * MB })).toBe(57);
  });

  it("holder seg mellom 0 og 100, også med tall som ikke gir mening", () => {
    expect(percent({ sent: 1200, total: 1000 })).toBe(100);
    expect(percent({ sent: -5, total: 1000 })).toBe(0);
    expect(percent({ sent: 0, total: 0 })).toBe(0);
    expect(percent({ sent: 10, total: 0 })).toBe(0);
    expect(percent({ sent: 10, total: -1 })).toBe(0);
    expect(percent({ sent: Number.NaN, total: 10 })).toBe(0);
    expect(percent({ sent: 10, total: Number.NaN })).toBe(0);
    expect(percent({ sent: Number.POSITIVE_INFINITY, total: 10 })).toBe(0);
  });
});
