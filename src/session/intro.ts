/* Om Papasan har sett «slik virker det». Den vises én gang, rett etter første innlogging. */

const KEY = "papasan.forklaring-sett";

export function introSeen(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function markIntroSeen(): void {
  try {
    window.localStorage.setItem(KEY, "1");
  } catch {
    /* Uten lagring vises forklaringen igjen neste gang. Det er til å leve med. */
  }
}
