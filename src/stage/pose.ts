/* Døra: veggen sett på avstand, og gangen bort til plakaten. Bare regnestykker. */

/** Lavere vinduer enn dette (en telefon på tvers) har ingen gang. */
export const LOW = 480;

/** Arket på avstand: logoen er 224 px bred på en telefon på 390. */
const FAR = 0.66;

export type Room = {
  width: number;
  height: number;
  /** Vegg over arket når han står foran det. */
  top: number;
  /** Knappen og linja nederst. */
  foot: number;
  /** Høyden på arket med tolv teipede navn. */
  sheet: number;
  /** Bredden på veggen, i bildene. */
  wall: number;
  phone: boolean;
};

export type Pose = {
  scale: number;
  y: number;
  /** Hvor langt veggen bruker på å bli svart over knappen. */
  fade: number;
  /** Bare i lave vinduer: arket alene henger så lite. */
  shrink: number;
};

/** Hvor langt unna veggen står, så arket henger litt over midten og slutter over knappen. */
export function pose({ width, height, top, foot, sheet, wall, phone }: Room): Pose {
  /* aldri så lite at skjermen viser forbi kanten på bildene */
  const least = Math.min(0.9, width / wall);
  let scale = Math.max(FAR, least);
  const footTop = height - foot;
  const fade = Math.max(70, Math.min(130, height * 0.15));
  const room = footTop - fade * 0.85;
  let y = Math.max(top, Math.round(height * 0.115));
  let shrink = 1;
  if (y + sheet * scale > room) y = Math.max(phone ? 24 : top, Math.floor(room - sheet * scale));
  if (height < LOW) {
    y = Math.min(y, 16);
    shrink = Math.min(1, Math.max(0.2, (footTop - 24 - y) / (sheet * scale)));
  } else if (y + sheet * scale > room) {
    scale = Math.max((room - y) / sheet, least, 0.5);
  }
  return { scale, y: y - top, fade, shrink };
}

const ease = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

/** Gangen: avstanden krymper jevnt og bremser til slutt, og det han ser, vokser som én delt på
    avstanden. Slik ser det ut å gå mot en vegg. */
export function walkFrames({ scale, y }: Pick<Pose, "scale" | "y">): { offset: number; transform: string }[] {
  const steps = 28;
  const start = 1 / scale;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const offset = i / steps;
    const now = 1 / (start + (1 - start) * ease(offset));
    const left = scale === 1 ? 0 : 1 - (now - scale) / (1 - scale);
    return { offset, transform: `translateY(${(y * left).toFixed(2)}px) scale(${now.toFixed(4)})` };
  });
}
