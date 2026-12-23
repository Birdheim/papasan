/* Det lille bildet på en spilt rad. Idet Papasan leverer, lager nettleseren ett lite JPEG-bilde
   av det første bildet i beviset. Det legges som en data-URL i dokumentet med innholdet
   (proofContents), så plakaten aldri trenger å hente bildene i full størrelse.
   Bildet er pynt. Lar det seg ikke lage (bare video, et format nettleseren ikke leser, eller en
   ødelagt fil), blir det tomt, og leveringen går som ellers. Leveringen passer selv på hvor
   lenge den venter på bildet (deliver i src/data/proof.ts).
   Nettleseren leser og tegner. Det ligger bak to små ting, Decode og Picture, så alt det andre
   her kan prøves uten et lerret. */

import { mediaKind } from "./proof-files";

/** Så mange tegn kan bildet være som tekst. Reglene for proofContents nekter lengre. */
export const THUMB_MAX = 30_000;

/** Slik ser bildet ut som tekst: en data-URL med JPEG i base64, og ingenting annet. /9j/ er de
    tre første bytene i enhver JPEG-fil. Det samme mønsteret står i firestore.rules. */
export const THUMB_PATTERN = "^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$";

const pattern = new RegExp(THUMB_PATTERN);

/** Den lengste siden i bildet, i piksler. */
export const THUMB_SIDE = 160;

/* Forsøkene, etter tur: lengste side og kvaliteten på JPEG-en. Det første gir noen tusen tegn
   for et vanlig bilde og holder nesten alltid. De neste er for bilder med uvanlig mye i seg. */
const ATTEMPTS: readonly { side: number; quality: number }[] = [
  { side: THUMB_SIDE, quality: 0.8 },
  { side: THUMB_SIDE, quality: 0.6 },
  { side: THUMB_SIDE, quality: 0.4 },
  { side: 120, quality: 0.5 },
  { side: 80, quality: 0.5 },
];

/** Er dette et lite bilde som kan lagres og vises? Det spørres om det tre steder: idet bildet
    er laget, idet beviset skrives, og idet det leses fra serveren. Bare det som slipper
    gjennom her, settes inn i en <img>. */
export function isThumb(value: unknown): value is string {
  return typeof value === "string" && value.length <= THUMB_MAX && pattern.test(value);
}

/** Et bilde nettleseren har lest, snudd riktig vei. */
export type Picture = {
  width: number;
  height: number;
  /** Tegner bildet i denne størrelsen og gir det som JPEG i en data-URL. */
  jpeg(width: number, height: number, quality: number): string;
  /** Slipper bildet fra minnet. */
  close(): void;
};

/** Leser en bildefil. Avvises når den ikke lar seg lese. */
export type Decode = (file: Blob) => Promise<Picture>;

/** Størrelsen bildet tegnes i: den lengste siden blir høyst side, og forholdet mellom sidene
    holdes. Et bilde som er mindre enn det, forstørres ikke. null når bildet ikke har noen
    størrelse. */
export function fitted(width: number, height: number, side: number): { width: number; height: number } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return null;
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Bildet som JPEG i en data-URL, eller "" når ingen av forsøkene ga noe som får plass. */
function shrunk(picture: Picture): string {
  for (const { side, quality } of ATTEMPTS) {
    const size = fitted(picture.width, picture.height, side);
    if (size == null) return "";
    const made = picture.jpeg(size.width, size.height, quality);
    if (isThumb(made)) return made;
  }
  return "";
}

/** Det lille bildet for et bevis, eller "" når det ikke har noe.
    Bildet lages av den første fila som er et bilde. Er det ingen (bare video), eller lar den
    seg ikke lese, blir det tomt: det hentes ikke noe ut av en video, og neste bilde prøves ikke.
    Avvises aldri. Svarer når nettleseren har lest fila, hvor lang tid det enn tar.
    decoders er måtene å lese fila på, prøvd etter tur. Uten noen (under Node) blir det tomt. */
export async function thumbOf(files: readonly Blob[], decoders: readonly Decode[] = browserDecoders()): Promise<string> {
  const file = files.find((entry) => mediaKind(entry.type) === "image");
  if (file == null) return "";
  try {
    for (const decode of decoders) {
      let picture: Picture;
      try {
        picture = await decode(file);
      } catch {
        /* Denne måten gikk ikke. Den neste prøves. */
        continue;
      }
      /* Bildet tegnes først og slippes fra minnet etterpå, også når tegningen kaster. */
      try {
        return shrunk(picture);
      } finally {
        picture.close();
      }
    }
  } catch {
    /* Tegningen eller slippet kastet. Da blir det ikke noe bilde. */
  }
  return "";
}

/* Herfra og ned: nettleserens del. Den kan ikke prøves uten en nettleser, så den gjør så lite
   som mulig. */

/** Måtene nettleseren kan lese et bilde på. Uten et lerret å tegne på er det ingen. */
function browserDecoders(): Decode[] {
  if (typeof document === "undefined") return [];
  const decoders: Decode[] = [];
  if (typeof createImageBitmap === "function") decoders.push(viaBitmap);
  if (typeof Image === "function") decoders.push(viaElement);
  return decoders;
}

/** createImageBitmap, bedt om å snu bildet slik kameraet holdt det (EXIF). En nettleser som
    ikke kjenner den beskjeden, avviser, og da prøves <img>. */
async function viaBitmap(file: Blob): Promise<Picture> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  return {
    width: bitmap.width,
    height: bitmap.height,
    jpeg: (width, height, quality) => drawn(bitmap, width, height, quality),
    close: () => bitmap.close(),
  };
}

/** Et <img>-element. Der snur nettleseren bildet etter EXIF av seg selv. */
async function viaElement(file: Blob): Promise<Picture> {
  const url = URL.createObjectURL(file);
  const element = new Image();
  try {
    element.src = url;
    await element.decode();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return {
    width: element.naturalWidth,
    height: element.naturalHeight,
    jpeg: (width, height, quality) => drawn(element, width, height, quality),
    close: () => URL.revokeObjectURL(url),
  };
}

/** Tegner bildet på et lerret i denne størrelsen, og gir lerretet som JPEG. */
function drawn(source: CanvasImageSource, width: number, height: number, quality: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context == null) return "";
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", quality);
}
