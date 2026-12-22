/* Bevisskjemaet på Papasans billett, uten skjerm: hva han har valgt og skrevet, og hvor
   leveringen står. Tre faser:
   - form: skjemaet. Han velger filer, skriver og bestemmer hvem som får se det.
   - sending: opplastingen går. Skjemaet er byttet ut, men alt han valgte ligger her ennå.
   - done: alt er sendt og beviset er skrevet. Siden venter på at turnéen hentes på nytt.
   Avbryter han, eller svikter nettet, er han tilbake i skjemaet med alt som det var.
   Skjemaet for hver måned ligger på skranken (proof-desk.ts), ikke i billetten, så det står
   som han forlot det når billetten lukkes og åpnes igjen. */

import { clip } from "./clip";
import { FILES_MAX, percent, type Refusal } from "./proof-files";

/** Så lang kan teksten være. Reglene for proofContents nekter lengre. */
export const TEXT_MAX = 2000;

/** Det skjemaet trenger å vite om en valgt fil. Skjermen legger selve fila og forhåndsvisningen ved. */
export type FormFile = { id: string; size: number };

export type FormState<F extends FormFile> = {
  files: F[];
  text: string;
  /** FAMMEN OG JEG er valgt fra start. */
  shared: boolean;
  /** Grunnene til at noe ikke slapp inn sist han valgte filer. */
  refused: Refusal[];
  /** Teller gangene han har valgt filer, så samme linje kan sies en gang til. */
  picks: number;
  phase: "form" | "sending" | "done";
  progress: { sent: number; total: number };
  /** Forrige forsøk fikk ikke kontakt, og han har ikke endret noe siden. */
  noContact: boolean;
};

export type FormAction<F extends FormFile> =
  | { type: "picked"; files: F[]; refused: Refusal[] }
  | { type: "removed"; id: string }
  | { type: "text"; text: string }
  | { type: "shared"; shared: boolean }
  | { type: "send" }
  | { type: "progress"; sent: number; total: number }
  | { type: "cancelled" }
  | { type: "failed" }
  | { type: "refused" }
  | { type: "delivered" }
  /** Turnéen er hentet på nytt etter leveringen, og beviset er ikke der. */
  | { type: "missing" };

export function emptyForm<F extends FormFile>(): FormState<F> {
  return {
    files: [],
    text: "",
    shared: true,
    refused: [],
    picks: 0,
    phase: "form",
    progress: { sent: 0, total: 0 },
    noContact: false,
  };
}

/** Kan han legge til flere filer? */
export function canAdd(state: FormState<FormFile>): boolean {
  return state.phase === "form" && state.files.length < FILES_MAX;
}

/** Kan beviset leveres? Det må minst være én fil. */
export function canDeliver(state: FormState<FormFile>): boolean {
  return state.phase === "form" && state.files.length >= 1 && state.files.length <= FILES_MAX;
}

/** Står opplastingen på skjermen i stedet for skjemaet? */
export function isUploading(state: FormState<FormFile>): boolean {
  return state.phase !== "form";
}

/** Skal billetten og siden holdes åpne? Bare mens noe faktisk er på vei opp. */
export function isGuarded(state: FormState<FormFile>): boolean {
  return state.phase === "sending";
}

/** Linjene om filer som ikke slapp inn, slik de skal stå nå. De gjelder det han valgte mens
    billetten var oppe: picksAtOpen er hvor mange ganger han hadde valgt filer da den ble åpnet.
    Skjemaet blir liggende når billetten lukkes, men en linje fra forrige gang skal ikke stå
    der, og ikke sies en gang til, når den åpnes igjen. */
export function shownRefusals(state: FormState<FormFile>, picksAtOpen: number): Refusal[] {
  return state.picks === picksAtOpen ? [] : state.refused;
}

/** Tallet som står på skjermen under opplastingen. Når beviset er skrevet, står det 100. */
export function shownPercent(state: FormState<FormFile>): number {
  return state.phase === "done" ? 100 : percent(state.progress);
}

/** Det som skjer med skjemaet. Noe som kommer i feil fase, endrer ingenting: et sent svar fra
    en avbrutt opplasting skal ikke røre skjemaet. Endrer han noe etter et mislykket forsøk,
    forsvinner linja om at vi ikke fikk kontakt. */
export function formReducer<F extends FormFile>(state: FormState<F>, action: FormAction<F>): FormState<F> {
  if (state.phase === "form") {
    switch (action.type) {
      case "picked": {
        const room = Math.max(0, FILES_MAX - state.files.length);
        const added = action.files.slice(0, room);
        return {
          ...state,
          files: added.length > 0 ? [...state.files, ...added] : state.files,
          refused: action.refused,
          picks: state.picks + 1,
          noContact: added.length > 0 ? false : state.noContact,
        };
      }
      case "removed": {
        const files = state.files.filter((file) => file.id !== action.id);
        if (files.length === state.files.length) return state;
        return { ...state, files, noContact: false };
      }
      case "text":
        return { ...state, text: clip(action.text, TEXT_MAX), noContact: false };
      case "shared":
        return { ...state, shared: action.shared, noContact: false };
      case "send": {
        if (!canDeliver(state)) return state;
        const total = state.files.reduce((sum, file) => sum + file.size, 0);
        return { ...state, phase: "sending", progress: { sent: 0, total }, refused: [], noContact: false };
      }
      default:
        return state;
    }
  }
  if (state.phase === "sending") {
    switch (action.type) {
      case "progress":
        return { ...state, progress: { sent: action.sent, total: action.total } };
      case "cancelled":
      case "refused":
        return { ...state, phase: "form" };
      case "failed":
        return { ...state, phase: "form", noContact: true };
      case "delivered":
        return { ...state, phase: "done" };
      default:
        return state;
    }
  }
  /* done. Beviset er skrevet, så turnéen skal vise det. Gjør den ikke det likevel, får han
     skjemaet tilbake med alt, uten noen linje, heller enn å bli stående på 100 for alltid. */
  if (action.type === "missing") return { ...state, phase: "form" };
  return state;
}
