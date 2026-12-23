/* Talongen: det som står under utfordringen på en åpen billett, etter hvem som ser på.
   - Papasan leverer beviset, ser sitt eget hele tiden, og kan dele det senere, endre det og ta det
     bort. Januar kan han lese fra julaften, men ikke levere før januar er her (waits).
   - Herman, mor og minstemann ser beviset først når det er delt. Før det ser de bare GJORT.
   - Herman stempler et delt bevis.
   - Ser Herman siden slik Papasan ser den, er prøvebeviset hans som Papasans eget, og Papasans
     bevis er skjult til det er delt (hidden). Da står det bare GJORT, også der.
   Er opplastingen av (proofs er false), har bare Papasan en talong: skjemaet, som han ikke kan levere
   ennå. Serveren har siste ord uansett: dette bestemmer bare hva siden prøver å vise. */

import type { Role, TourMonth } from "../types";

export type StubParts = {
  /** Skjemaet der Papasan leverer beviset. */
  form: boolean;
  /** Linja om når han kan levere, der skjemaet kommer. Bare Papasan. */
  waits: boolean;
  /** Linja om hvem som ser beviset, og knappen for å dele. Bare Papasan. */
  sharing: "shared" | "private" | null;
  /** Selve beviset: bilder, video og tekst. */
  content: boolean;
  /** Hermans stempel og kommentar. */
  reaction: boolean;
  /** Skjemaet der Herman stempler. */
  stampForm: boolean;
  /** Knappene for å endre beviset og ta det bort. Bare Papasan. */
  change: boolean;
};

const NOTHING: StubParts = {
  form: false,
  waits: false,
  sharing: null,
  content: false,
  reaction: false,
  stampForm: false,
  change: false,
};

/** Delene talongen har for denne måneden og denne gjesten, eller null når den ikke har noen.
    waits: måneden er åpen, men kan ikke leveres ennå. */
export function stubParts(month: TourMonth, role: Role, proofs: boolean, waits = false): StubParts | null {
  /* Uten utfordringen er billetten låst, og da er det ingenting under den. */
  if (month.challenge == null) return null;

  const { proof } = month;
  const stamped = month.reaction != null;

  if (proof == null) {
    if (role !== "papasan") return null;
    return waits ? { ...NOTHING, waits } : { ...NOTHING, form: true };
  }
  if (!proofs || proof.hidden) return null;
  if (role === "papasan") {
    return { ...NOTHING, sharing: proof.shared ? "shared" : "private", content: true, reaction: stamped, change: true };
  }
  if (!proof.shared) return null;
  return { ...NOTHING, content: true, reaction: stamped, stampForm: role === "herman" };
}
