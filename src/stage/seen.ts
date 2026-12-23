/* Det siden husker på denne telefonen, så ingenting spilles to ganger. Uten lagring spilles det
   igjen neste gang. Det er til å leve med. */

const ARRIVED = "papasan.ankomst-sett";
const TAPE = "papasan.teip-av";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* se over */
  }
}

/** Har han gått bort til plakaten før? Da begynner siden der. */
export const arrivedBefore = () => read(ARRIVED) === "1";
export const markArrived = () => write(ARRIVED, "1");
/** Han logget ut. Neste gang begynner siden ved døra. */
export const forgetArrival = () => write(ARRIVED, "0");

/** Er teipen tatt av måned n, eller en senere, før? */
export const tapeIsOff = (n: number) => Number(read(TAPE) ?? -1) >= n;
export const markTapeOff = (n: number) => write(TAPE, String(n));

/** Vil han ha lite bevegelse? Da står alt bare der. */
export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
