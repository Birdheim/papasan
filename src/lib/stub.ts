/* Talongen: det som står under utfordringen på en åpen billett, etter hvem som ser på.
   - Papasan leverer beviset, ser sitt eget hele tiden, og kan dele det senere.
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
  /** Linja om hvem som ser beviset, og knappen for å dele. Bare Papasan. */
  sharing: "shared" | "private" | null;
  /** Selve beviset: bilder, video og tekst. */
  content: boolean;
  /** Hermans stempel og kommentar. */
  reaction: boolean;
  /** Skjemaet der Herman stempler. */
  stampForm: boolean;
};

/** Delene talongen har for denne måneden og denne gjesten, eller null når den ikke har noen. */
export function stubParts(month: TourMonth, role: Role, proofs: boolean): StubParts | null {
  /* Uten utfordringen er billetten låst, og da er det ingenting under den. */
  if (month.challenge == null) return null;

  const { proof } = month;
  const stamped = month.reaction != null;

  if (proof == null) {
    if (role !== "papasan") return null;
    return { form: true, sharing: null, content: false, reaction: false, stampForm: false };
  }
  if (!proofs || proof.hidden) return null;
  if (role === "papasan") {
    return {
      form: false,
      sharing: proof.shared ? "shared" : "private",
      content: true,
      reaction: stamped,
      stampForm: false,
    };
  }
  if (!proof.shared) return null;
  return { form: false, sharing: null, content: true, reaction: stamped, stampForm: role === "herman" };
}
