/* Hermans stempel: ordene på skjermen, og skjemaet han stempler med. */

import type { Reaction, Stamp } from "../types";
import { clip } from "./clip";

/** Ordet som står på skjermen for hvert stempel. Herman har godkjent ordene. */
export const STAMP_WORDS: Readonly<Record<Stamp, string>> = {
  raatt: "RÅTT",
  godkjent: "GODKJENT",
  tvilsomt: "TVILSOMT",
};

/** Så lang kan kommentaren være. Reglene for reactions nekter lengre. */
export const COMMENT_MAX = 1000;

export type StampState = {
  /** Ingen er valgt før han velger, med mindre han har stemplet før. */
  stamp: Stamp | null;
  comment: string;
  /** busy: på vei til serveren. failed: fikk ikke kontakt, og han har ikke endret noe siden. */
  step: "idle" | "busy" | "failed";
};

export type StampAction =
  | { type: "stamp"; stamp: Stamp }
  | { type: "comment"; comment: string }
  | { type: "send" }
  | { type: "sent" }
  | { type: "failed" };

/** Skjemaet slik det åpner: tomt, eller med det han stemplet sist. */
export function stampStart(reaction: Reaction | null): StampState {
  return { stamp: reaction?.stamp ?? null, comment: clip(reaction?.comment ?? "", COMMENT_MAX), step: "idle" };
}

/** Kan han sende? Et stempel må være valgt, og forrige sending må være ferdig. */
export function canStamp(state: StampState): boolean {
  return state.stamp != null && state.step !== "busy";
}

/** Endrer han noe etter et mislykket forsøk, forsvinner linja om at vi ikke fikk kontakt.
    Det han endrer mens stempelet er på vei, blir stående til neste gang han sender. */
export function stampReducer(state: StampState, action: StampAction): StampState {
  const busy = state.step === "busy";
  switch (action.type) {
    case "stamp":
      return { ...state, stamp: action.stamp, step: busy ? "busy" : "idle" };
    case "comment":
      return { ...state, comment: clip(action.comment, COMMENT_MAX), step: busy ? "busy" : "idle" };
    case "send":
      return canStamp(state) ? { ...state, step: "busy" } : state;
    case "sent":
      return busy ? { ...state, step: "idle" } : state;
    case "failed":
      return busy ? { ...state, step: "failed" } : state;
  }
}
