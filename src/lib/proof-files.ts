/* Filene i et bevis: hva som slipper inn i skjemaet, hva de kalles når de vises, og hvor langt
   opplastingen er kommet. Serveren sjekker type og størrelse en gang til (storage.rules).
   Her sjekkes det først, så han får vite det før han har ventet på en opplasting. */

export type MediaKind = "image" | "video";

/** Grensen for én fil. Regelen på serveren krever under 300 MB, så akkurat 300 MB er for mye. */
export const FILE_MAX_BYTES = 300 * 1024 * 1024;

/** Så mange filer tar ett bevis. Reglene for proofContents nekter flere. */
export const FILES_MAX = 20;

/** Bilde eller video, etter MIME-typen. Alt annet gir null. */
export function mediaKind(type: string): MediaKind | null {
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  return null;
}

/** Hvorfor en fil ikke slipper inn: feil slags fil, eller for stor. */
export type Refusal = "type" | "size";

/** Grunnen til at fila ikke slipper inn, eller null når den gjør det. Typen sjekkes først:
    en stor fil som ikke er bilde eller video, er først og fremst feil slags fil. */
export function refusalFor(file: { type: string; size: number }): Refusal | null {
  if (mediaKind(file.type) == null) return "type";
  if (file.size >= FILE_MAX_BYTES) return "size";
  return null;
}

export type Sifted = {
  /** De som slipper inn: plassen i lista han valgte, og hva slags fil det er. */
  keep: { index: number; kind: MediaKind }[];
  /** Grunnene til at noen ikke slapp inn, hver grunn én gang. */
  refused: Refusal[];
};

/** Går gjennom det han valgte. room er hvor mange det er plass til.
    Er det ikke plass til flere, faller resten bort uten en linje: det finnes ingen godkjent
    tekst for det ennå. */
export function sift(picked: readonly { type: string; size: number }[], room: number): Sifted {
  const keep: Sifted["keep"] = [];
  const refused: Refusal[] = [];
  picked.forEach((file, index) => {
    const refusal = refusalFor(file);
    const kind = mediaKind(file.type);
    if (refusal != null || kind == null) {
      if (refusal != null && !refused.includes(refusal)) refused.push(refusal);
      return;
    }
    if (keep.length < room) keep.push({ index, kind });
  });
  return { keep, refused };
}

/** Filene slik de vises i beviset, med nummeret de kalles ved. Bilder og videoer telles hver
    for seg: bilde 1, video 1, bilde 2. En fil som verken er bilde eller video, vises ikke. */
export function numbered<T extends { type: string }>(
  files: readonly T[],
): { file: T; kind: MediaKind; number: number }[] {
  const count = { image: 0, video: 0 };
  const out: { file: T; kind: MediaKind; number: number }[] = [];
  for (const file of files) {
    const kind = mediaKind(file.type);
    if (kind == null) continue;
    count[kind] += 1;
    out.push({ file, kind, number: count[kind] });
  }
  return out;
}

/** Så langt er opplastingen kommet, i hele prosent. Rundet ned, så 100 først står der når
    alt er sendt. */
export function percent(progress: { sent: number; total: number }): number {
  const { sent, total } = progress;
  if (!(total > 0) || !Number.isFinite(sent)) return 0;
  /* Ganger før deling, så 29 av 100 blir 29 og ikke 28,999. */
  const whole = Math.floor((sent * 100) / total);
  return Math.min(100, Math.max(0, whole));
}
