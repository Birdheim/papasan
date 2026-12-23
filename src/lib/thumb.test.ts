import { afterEach, describe, expect, it, vi } from "vitest";
import { THUMB_MAX, THUMB_PATTERN, THUMB_SIDE, fitted, isThumb, thumbOf, type Decode, type Picture } from "./thumb";

/* Det lille bildet, uten nettleser og uten lerret. Lesingen og tegningen er byttet ut: testen
   bestemmer hvor stort bildet er, hva tegningen gir, og om og når lesingen svarer. */

const START = "data:image/jpeg;base64,/9j/";

/** En data-URL slik et lerret gir den, akkurat så mange tegn lang. */
function jpegOf(length: number): string {
  return START + "A".repeat(length - START.length);
}

const SMALL = jpegOf(4000);

/* Et filnavn som aldri skal dukke opp noe sted. */
const NAME = "FILNAVN-SOM-IKKE-SKAL-VISES";

function file(type: string): File {
  return new File([new Uint8Array(10)], NAME, { type });
}

type Drawn = { width: number; height: number; quality: number };

/** Et lest bilde. made bestemmer hva hver tegning gir. Husker tegningene, og om det er sluppet.
    Som i nettleseren kan et bilde som er sluppet, ikke tegnes: da kaster tegningen. */
function picture(width: number, height: number, made: (draw: Drawn, attempt: number) => string = () => SMALL) {
  const state = { drawn: [] as Drawn[], closed: 0 };
  const read: Picture = {
    width,
    height,
    jpeg(w, h, quality) {
      if (state.closed > 0) throw new Error("InvalidStateError");
      state.drawn.push({ width: w, height: h, quality });
      return made({ width: w, height: h, quality }, state.drawn.length);
    },
    close() {
      state.closed++;
    },
  };
  return { read, state };
}

/** En leser som gir dette bildet, og husker hvilke filer den ble bedt om å lese. */
function reader(read: Picture): { decode: Decode; asked: Blob[] } {
  const asked: Blob[] = [];
  return {
    asked,
    decode: async (blob) => {
      asked.push(blob);
      return read;
    },
  };
}

const broken: Decode = () => Promise.reject(new Error("kan ikke lese fila"));

/** Lar alt som venter på et svar som allerede er gitt, gå videre. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("isThumb", () => {
  it("tar en data-URL med JPEG i base64", () => {
    expect(isThumb(SMALL)).toBe(true);
    expect(isThumb(`${START}4AAQSkZJRgABAQ==`)).toBe(true);
    expect(isThumb(`${START}4AAQSkZJRgABA+/=`)).toBe(true);
    expect(isThumb(`${START}A`)).toBe(true);
  });

  it("tar akkurat 30 000 tegn, og ikke ett til", () => {
    expect(THUMB_MAX).toBe(30_000);
    expect(isThumb(jpegOf(30_000))).toBe(true);
    expect(isThumb(jpegOf(30_001))).toBe(false);
    expect(isThumb(jpegOf(1_000_000))).toBe(false);
  });

  it("tar ikke den tomme teksten: uten bilde er det ikke noe bilde", () => {
    expect(isThumb("")).toBe(false);
  });

  it("tar ikke noe annet enn tekst", () => {
    for (const value of [undefined, null, 7, true, [SMALL], { thumb: SMALL }, new String(SMALL)]) {
      expect(isThumb(value), String(value)).toBe(false);
    }
  });

  it("tar ikke andre slags innhold, adresser eller kode", () => {
    const rest = "A".repeat(100);
    const others = [
      `data:text/html;base64,${rest}`,
      `data:text/html,<script>alert(1)</script>`,
      `data:image/svg+xml;base64,${rest}`,
      `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>`,
      `data:image/png;base64,iVBORw0KGgo${rest}`,
      `data:image/gif;base64,R0lGODlh${rest}`,
      `data:image/webp;base64,UklGR${rest}`,
      `data:image/jpg;base64,/9j/${rest}`,
      `data:application/octet-stream;base64,/9j/${rest}`,
      "javascript:alert(1)",
      `javascript:alert(1)//${START}${rest}`,
      "https://example.com/bilde.jpg",
      "//example.com/bilde.jpg",
      "blob:https://example.com/0a1b2c",
      "proof/01/a",
      "/9j/4AAQSkZJRg==",
    ];
    for (const value of others) expect(isThumb(value), value.slice(0, 40)).toBe(false);
  });

  it("tar ikke en JPEG-URL med noe foran, noe bak eller noe inni som ikke er base64", () => {
    const rest = "A".repeat(100);
    const almost = [
      ` ${START}${rest}`,
      `${START}${rest} `,
      `${START}${rest}\n`,
      `\n${START}${rest}`,
      `${START}${rest}\nhttps://example.com/`,
      `${START}${rest}" onerror="alert(1)`,
      `${START}${rest}#x`,
      `${START}${rest}?x=1`,
      `${START}AAAA AAAA`,
      `${START}AAAA-AAAA_`,
      `${START}AAAA%2F`,
      `${START}${rest}===`,
      `${START}=`,
      START,
      `${START}==AAAA`,
      `DATA:IMAGE/JPEG;BASE64,/9j/${rest}`,
      `data:image/jpeg;charset=utf-8;base64,/9j/${rest}`,
      `data:image/jpeg,/9j/${rest}`,
      `data:image/jpeg;base64,${rest}`,
      `data:image/jpeg;base64,iVBORw0KGgo${rest}`,
      `data:image/jpeg;base64, /9j/${rest}`,
    ];
    for (const value of almost) expect(isThumb(value), JSON.stringify(value.slice(0, 50))).toBe(false);
  });

  it("mønsteret er ett uttrykk fra første til siste tegn, så det kan stå uendret i reglene", () => {
    expect(THUMB_PATTERN.startsWith("^")).toBe(true);
    expect(THUMB_PATTERN.endsWith("$")).toBe(true);
    /* Ingenting i det som betyr noe annet i reglenes uttrykk enn i nettleserens. */
    expect(THUMB_PATTERN).not.toMatch(/[\\'(?]/);
  });
});

describe("fitted", () => {
  it("gjør den lengste siden 160 og holder forholdet mellom sidene", () => {
    expect(THUMB_SIDE).toBe(160);
    expect(fitted(4000, 3000, 160)).toEqual({ width: 160, height: 120 });
    expect(fitted(3000, 4000, 160)).toEqual({ width: 120, height: 160 });
    expect(fitted(4032, 3024, 160)).toEqual({ width: 160, height: 120 });
    expect(fitted(1920, 1080, 160)).toEqual({ width: 160, height: 90 });
    expect(fitted(2000, 2000, 160)).toEqual({ width: 160, height: 160 });
    expect(fitted(160, 160, 160)).toEqual({ width: 160, height: 160 });
  });

  it("runder til hele piksler", () => {
    expect(fitted(1000, 333, 160)).toEqual({ width: 160, height: 53 });
    expect(fitted(999, 1000, 160)).toEqual({ width: 160, height: 160 });
    expect(fitted(161, 100, 160)).toEqual({ width: 160, height: 99 });
  });

  it("forstørrer ikke et bilde som er mindre", () => {
    expect(fitted(100, 50, 160)).toEqual({ width: 100, height: 50 });
    expect(fitted(1, 1, 160)).toEqual({ width: 1, height: 1 });
    expect(fitted(159, 160, 160)).toEqual({ width: 159, height: 160 });
  });

  it("lar aldri en side bli null piksler, hvor langt og smalt bildet enn er", () => {
    expect(fitted(8000, 10, 160)).toEqual({ width: 160, height: 1 });
    expect(fitted(10, 8000, 160)).toEqual({ width: 1, height: 160 });
  });

  it("gir null for et bilde uten størrelse", () => {
    for (const [width, height] of [
      [0, 0],
      [0, 100],
      [100, 0],
      [-100, 100],
      [0.4, 100],
      [Number.NaN, 100],
      [100, Number.NaN],
      [Number.POSITIVE_INFINITY, 100],
      [100, Number.POSITIVE_INFINITY],
    ]) {
      expect(fitted(width, height, 160), `${width} x ${height}`).toBeNull();
    }
  });
});

describe("thumbOf: hvilken fil", () => {
  it("tar den første fila som er et bilde, også når det ligger video foran", async () => {
    const { read } = picture(4000, 3000);
    const { decode, asked } = reader(read);
    const files = [file("video/mp4"), file("image/jpeg"), file("image/png")];
    await expect(thumbOf(files, [decode])).resolves.toBe(SMALL);
    expect(asked).toEqual([files[1]]);
    expect(asked[0]).toBe(files[1]);
  });

  it("tar alle slags bilder, etter typen og ikke navnet", async () => {
    for (const type of ["image/jpeg", "image/png", "image/heic", "image/webp", "image/gif"]) {
      const { decode, asked } = reader(picture(800, 600).read);
      await expect(thumbOf([file(type)], [decode]), type).resolves.toBe(SMALL);
      expect(asked, type).toHaveLength(1);
    }
  });

  it("gir tomt for et bevis med bare video, uten å lese noe: det hentes ikke noe ut av en video", async () => {
    const { decode, asked } = reader(picture(800, 600).read);
    await expect(thumbOf([file("video/mp4"), file("video/quicktime")], [decode])).resolves.toBe("");
    expect(asked).toEqual([]);
  });

  it("gir tomt uten filer, og for filer som verken er bilde eller video", async () => {
    const { decode, asked } = reader(picture(800, 600).read);
    await expect(thumbOf([], [decode])).resolves.toBe("");
    await expect(thumbOf([file("application/pdf"), file("")], [decode])).resolves.toBe("");
    expect(asked).toEqual([]);
  });

  it("prøver ikke neste bilde når det første ikke lar seg lese", async () => {
    const asked: Blob[] = [];
    const decode: Decode = (blob) => {
      asked.push(blob);
      return Promise.reject(new Error("HEIC"));
    };
    const files = [file("image/heic"), file("image/jpeg")];
    await expect(thumbOf(files, [decode])).resolves.toBe("");
    expect(asked).toEqual([files[0]]);
  });
});

describe("thumbOf: størrelse og kvalitet", () => {
  it("tegner bildet én gang, med 160 piksler på den lengste siden, når det får plass", async () => {
    const landscape = picture(4000, 3000);
    await expect(thumbOf([file("image/jpeg")], [reader(landscape.read).decode])).resolves.toBe(SMALL);
    expect(landscape.state.drawn).toEqual([{ width: 160, height: 120, quality: 0.8 }]);

    const portrait = picture(3024, 4032);
    await thumbOf([file("image/jpeg")], [reader(portrait.read).decode]);
    expect(portrait.state.drawn).toEqual([{ width: 120, height: 160, quality: 0.8 }]);
  });

  it("senker først kvaliteten og så størrelsen til bildet får plass", async () => {
    /* De fire første tegningene blir for lange. */
    const fifth = jpegOf(29_000);
    const stubborn = picture(4000, 3000, (_draw, attempt) => (attempt < 5 ? jpegOf(THUMB_MAX + 1) : fifth));
    await expect(thumbOf([file("image/jpeg")], [reader(stubborn.read).decode])).resolves.toBe(fifth);
    expect(stubborn.state.drawn).toEqual([
      { width: 160, height: 120, quality: 0.8 },
      { width: 160, height: 120, quality: 0.6 },
      { width: 160, height: 120, quality: 0.4 },
      { width: 120, height: 90, quality: 0.5 },
      { width: 80, height: 60, quality: 0.5 },
    ]);
    /* Aldri større og aldri bedre enn forsøket før. */
    const drawn = stubborn.state.drawn;
    for (let i = 1; i < drawn.length; i++) {
      expect(drawn[i].width).toBeLessThanOrEqual(drawn[i - 1].width);
      expect(drawn[i].width < drawn[i - 1].width || drawn[i].quality < drawn[i - 1].quality).toBe(true);
    }
  });

  it("stopper på det første forsøket som får plass", async () => {
    const second = jpegOf(THUMB_MAX);
    const once = picture(4000, 3000, (_draw, attempt) => (attempt < 2 ? jpegOf(THUMB_MAX + 1) : second));
    await expect(thumbOf([file("image/jpeg")], [reader(once.read).decode])).resolves.toBe(second);
    expect(once.state.drawn).toHaveLength(2);
  });

  it("gir opp med tomt når ingen av forsøkene får plass", async () => {
    const huge = picture(4000, 3000, () => jpegOf(THUMB_MAX + 1));
    await expect(thumbOf([file("image/jpeg")], [reader(huge.read).decode])).resolves.toBe("");
    expect(huge.state.drawn).toHaveLength(5);
    expect(huge.state.closed).toBe(1);
  });

  it("gir tomt når lerretet gir noe annet enn JPEG", async () => {
    for (const made of ["data:image/png;base64,iVBORw0KGgo=", "data:,", "", "https://example.com/a.jpg"]) {
      const odd = picture(4000, 3000, () => made);
      await expect(thumbOf([file("image/jpeg")], [reader(odd.read).decode]), made).resolves.toBe("");
    }
  });

  it("forstørrer ikke et lite bilde", async () => {
    const little = picture(64, 48);
    await thumbOf([file("image/png")], [reader(little.read).decode]);
    expect(little.state.drawn).toEqual([{ width: 64, height: 48, quality: 0.8 }]);
  });

  it("gir tomt for et bilde uten størrelse, uten å tegne", async () => {
    const empty = picture(0, 0);
    await expect(thumbOf([file("image/png")], [reader(empty.read).decode])).resolves.toBe("");
    expect(empty.state.drawn).toEqual([]);
    expect(empty.state.closed).toBe(1);
  });

  it("slipper bildet fra minnet når det er tegnet, én gang", async () => {
    const one = picture(4000, 3000);
    await thumbOf([file("image/jpeg")], [reader(one.read).decode]);
    expect(one.state.closed).toBe(1);
  });

  it("tegner først og slipper etterpå, også når det trengs flere forsøk: et sluppet bilde kan ikke tegnes", async () => {
    const order: string[] = [];
    const read: Picture = {
      width: 4000,
      height: 3000,
      jpeg: () => {
        order.push("tegnet");
        return order.length < 3 ? jpegOf(THUMB_MAX + 1) : SMALL;
      },
      close: () => {
        order.push("sluppet");
      },
    };
    await expect(thumbOf([file("image/jpeg")], [reader(read).decode])).resolves.toBe(SMALL);
    expect(order).toEqual(["tegnet", "tegnet", "tegnet", "sluppet"]);
  });
});

describe("thumbOf: når noe går galt", () => {
  it("gir tomt når fila ikke lar seg lese, for eksempel HEIC i Chrome eller en ødelagt fil", async () => {
    await expect(thumbOf([file("image/heic")], [broken])).resolves.toBe("");
  });

  it("prøver den neste måten å lese på når den første ikke går", async () => {
    const second = picture(4000, 3000);
    const { decode, asked } = reader(second.read);
    const image = file("image/jpeg");
    await expect(thumbOf([image], [broken, decode])).resolves.toBe(SMALL);
    expect(asked).toEqual([image]);
    expect(second.state.closed).toBe(1);
  });

  it("bruker ikke den neste måten når den første gikk", async () => {
    const first = reader(picture(4000, 3000).read);
    const second = reader(picture(800, 600).read);
    await thumbOf([file("image/jpeg")], [first.decode, second.decode]);
    expect(first.asked).toHaveLength(1);
    expect(second.asked).toEqual([]);
  });

  it("gir tomt når ingen av måtene går", async () => {
    await expect(thumbOf([file("image/jpeg")], [broken, broken])).resolves.toBe("");
  });

  it("gir tomt når det ikke finnes noen måte å lese på, som under Node", async () => {
    await expect(thumbOf([file("image/jpeg")], [])).resolves.toBe("");
    /* Uten leserne nettleseren har: createImageBitmap og <img> finnes ikke her. */
    await expect(thumbOf([file("image/jpeg")])).resolves.toBe("");
  });

  it("gir tomt når leseren kaster i stedet for å avvise", async () => {
    const throwing: Decode = () => {
      throw new Error("kastet");
    };
    await expect(thumbOf([file("image/jpeg")], [throwing])).resolves.toBe("");
  });

  it("gir tomt når tegningen kaster, og slipper bildet likevel", async () => {
    const tainted = picture(4000, 3000, () => {
      throw new Error("SecurityError");
    });
    await expect(thumbOf([file("image/jpeg")], [reader(tainted.read).decode])).resolves.toBe("");
    expect(tainted.state.closed).toBe(1);
  });

  it("gir tomt når bildet ikke lar seg slippe", async () => {
    const stuck = picture(4000, 3000);
    stuck.read.close = () => {
      throw new Error("kastet");
    };
    await expect(thumbOf([file("image/jpeg")], [reader(stuck.read).decode])).resolves.toBe("");
  });

  it("skriver aldri noe i konsollen, hva som enn går galt", async () => {
    const spies = [vi.spyOn(console, "error"), vi.spyOn(console, "warn"), vi.spyOn(console, "log")];
    for (const spy of spies) spy.mockImplementation(() => {});
    const tainted = picture(4000, 3000, () => {
      throw new Error(NAME);
    });
    await thumbOf([file("image/heic")], [broken, broken]);
    await thumbOf([file("image/jpeg")], [reader(tainted.read).decode]);
    await thumbOf([file("image/jpeg")], [reader(picture(4000, 3000, () => jpegOf(THUMB_MAX + 1)).read).decode]);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe("thumbOf: tiden", () => {
  /* thumbOf har ingen frist selv. Hvor lenge det ventes på bildet, bestemmer leveringen
     (deliver i src/data/proof.ts). */

  /** En lesing som blir hengende til testen slipper den. */
  function hanging() {
    let release!: (read: Picture) => void;
    let fail!: (error: unknown) => void;
    const asked: Blob[] = [];
    const decode: Decode = (blob) => {
      asked.push(blob);
      return new Promise<Picture>((resolve, reject) => {
        release = resolve;
        fail = reject;
      });
    };
    return { decode, asked, release: (read: Picture) => release(read), fail: (error: unknown) => fail(error) };
  }

  it("gir bildet når lesingen svarer, hvor lang tid den enn brukte", async () => {
    vi.useFakeTimers();
    const slow = hanging();
    const ended = vi.fn();
    void thumbOf([file("image/jpeg")], [slow.decode]).then(ended);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ended).not.toHaveBeenCalled();

    const late = picture(4000, 3000);
    slow.release(late.read);
    await settle();
    expect(ended).toHaveBeenCalledExactlyOnceWith(SMALL);
    expect(late.state.drawn).toHaveLength(1);
    expect(late.state.closed).toBe(1);
  });

  it("prøver den neste måten når den første feiler, hvor sent det enn er", async () => {
    vi.useFakeTimers();
    const first = hanging();
    const second = reader(picture(4000, 3000).read);
    const ended = vi.fn();
    void thumbOf([file("image/jpeg")], [first.decode, second.decode]).then(ended);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(second.asked).toEqual([]);
    first.fail(new Error("kjenner ikke from-image"));
    await settle();
    expect(second.asked).toHaveLength(1);
    expect(ended).toHaveBeenCalledExactlyOnceWith(SMALL);
  });

  it("setter aldri noen klokke", async () => {
    vi.useFakeTimers();
    void thumbOf([file("image/jpeg")], [hanging().decode]);
    void thumbOf([file("video/mp4")], [broken]);
    void thumbOf([file("image/jpeg")], []);
    await thumbOf([file("image/jpeg")], [reader(picture(4000, 3000).read).decode]);
    await thumbOf([file("image/jpeg")], [broken]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("thumbOf: nettleserens del, med liksom-lerret", () => {
  /* Lerretet, createImageBitmap og <img> finnes ikke under Node. Her er de byttet ut med
     liksomutgaver som husker hva de ble bedt om. Det viser at delene er koblet riktig sammen,
     ikke at en nettleser tegner riktig: det må ses i en nettleser. */
  type Exported = { type: string; quality: number | undefined; width: number; height: number };

  function browser(made: string = SMALL) {
    const state = { canvases: 0, drawn: [] as unknown[][], exported: [] as Exported[], context: true };
    vi.stubGlobal("document", {
      createElement(tag: string) {
        expect(tag).toBe("canvas");
        state.canvases++;
        const canvas = {
          width: 0,
          height: 0,
          getContext(kind: string) {
            expect(kind).toBe("2d");
            if (!state.context) return null;
            return {
              imageSmoothingQuality: "low",
              /* Som i nettleseren: et bilde som er sluppet, kan ikke tegnes. */
              drawImage: (...args: unknown[]) => {
                if ((args[0] as { closed?: boolean }).closed) throw new Error("InvalidStateError");
                state.drawn.push(args);
              },
            };
          },
          toDataURL(type: string, quality?: number) {
            state.exported.push({ type, quality, width: canvas.width, height: canvas.height });
            return made;
          },
        };
        return canvas;
      },
    });
    return state;
  }

  /** createImageBitmap som gir et bilde i denne størrelsen. */
  function bitmaps(width: number, height: number) {
    const bitmap = {
      width,
      height,
      closed: false,
      close: vi.fn(() => {
        bitmap.closed = true;
      }),
    };
    const create = vi.fn(async (_file: Blob, _options?: ImageBitmapOptions) => bitmap);
    vi.stubGlobal("createImageBitmap", create);
    return { bitmap, create };
  }

  /** <img> som leser fila, eller ikke klarer det. Som i nettleseren har bildet ingen størrelse
      før decode() har svart. */
  function images(width: number, height: number, readable = true) {
    const made: { src: string }[] = [];
    class FakeImage {
      src = "";
      naturalWidth = 0;
      naturalHeight = 0;
      constructor() {
        made.push(this);
      }
      async decode(): Promise<void> {
        /* Lesingen tar litt tid. */
        await Promise.resolve();
        if (!readable) throw new Error("EncodingError");
        this.naturalWidth = width;
        this.naturalHeight = height;
      }
    }
    vi.stubGlobal("Image", FakeImage);
    return made;
  }

  it("leser med createImageBitmap, bedt om å snu bildet slik kameraet holdt det, og tegner det i 160 piksler", async () => {
    const state = browser();
    const { bitmap, create } = bitmaps(4000, 3000);
    const image = file("image/jpeg");
    await expect(thumbOf([file("video/mp4"), image])).resolves.toBe(SMALL);

    expect(create).toHaveBeenCalledExactlyOnceWith(image, { imageOrientation: "from-image" });
    expect(state.drawn).toEqual([[bitmap, 0, 0, 160, 120]]);
    expect(state.exported).toEqual([{ type: "image/jpeg", quality: 0.8, width: 160, height: 120 }]);
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it("et stående bilde blir stående", async () => {
    const state = browser();
    bitmaps(3024, 4032);
    await thumbOf([file("image/jpeg")]);
    expect(state.exported).toEqual([{ type: "image/jpeg", quality: 0.8, width: 120, height: 160 }]);
  });

  it("leser gjennom <img> når createImageBitmap ikke kjenner beskjeden om å snu bildet", async () => {
    const state = browser();
    const create = vi.fn(() => Promise.reject(new TypeError("imageOrientation")));
    vi.stubGlobal("createImageBitmap", create);
    const made = images(3000, 4000);
    const url = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:liksom");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const image = file("image/jpeg");

    await expect(thumbOf([image])).resolves.toBe(SMALL);
    expect(create).toHaveBeenCalledTimes(1);
    expect(url).toHaveBeenCalledExactlyOnceWith(image);
    expect(made).toHaveLength(1);
    expect(made[0].src).toBe("blob:liksom");
    expect(state.drawn).toEqual([[made[0], 0, 0, 120, 160]]);
    expect(state.exported).toEqual([{ type: "image/jpeg", quality: 0.8, width: 120, height: 160 }]);
    /* Adressen til fila slippes når bildet er tegnet. */
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:liksom");
  });

  it("leser gjennom <img> i en nettleser uten createImageBitmap", async () => {
    browser();
    vi.stubGlobal("createImageBitmap", undefined);
    const made = images(800, 600);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:liksom");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    await expect(thumbOf([file("image/png")])).resolves.toBe(SMALL);
    expect(made).toHaveLength(1);
  });

  it("gir tomt når ingen av dem klarer fila, og slipper adressen til den", async () => {
    const state = browser();
    vi.stubGlobal("createImageBitmap", () => Promise.reject(new Error("InvalidStateError")));
    images(0, 0, false);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:liksom");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    await expect(thumbOf([file("image/heic")])).resolves.toBe("");
    expect(state.canvases).toBe(0);
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:liksom");
  });

  it("gir tomt når nettleseren ikke gir noe lerret å tegne på", async () => {
    const state = browser();
    state.context = false;
    const { bitmap } = bitmaps(4000, 3000);
    await expect(thumbOf([file("image/jpeg")])).resolves.toBe("");
    expect(state.exported).toEqual([]);
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it("senker kvaliteten og størrelsen på lerretet til bildet får plass", async () => {
    const state = browser(jpegOf(THUMB_MAX + 1));
    bitmaps(4000, 3000);
    await expect(thumbOf([file("image/jpeg")])).resolves.toBe("");
    expect(state.exported.map(({ width, quality }) => [width, quality])).toEqual([
      [160, 0.8],
      [160, 0.6],
      [160, 0.4],
      [120, 0.5],
      [80, 0.5],
    ]);
  });

  it("leser ikke noe når beviset bare er video", async () => {
    browser();
    const { create } = bitmaps(4000, 3000);
    await expect(thumbOf([file("video/mp4")])).resolves.toBe("");
    expect(create).not.toHaveBeenCalled();
  });
});
