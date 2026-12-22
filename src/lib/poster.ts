/* Radene på plakaten. Én rad per måned, og hver rad er i én av fire tilstander:
   - played: beviset er levert. Strøket over, med GJORT.
   - now: den nyeste åpne måneden, så lenge den ikke er levert. Den ene røde raden.
   - open: en eldre åpen måned uten bevis. Hvit og lesbar, ikke strøket over.
   - coming: ikke åpnet ennå.
   En levert måned er spilt med en gang, så det kan være dager uten noen rød rad. */

import type { Role, TourMonth } from "../types";
import { isOpenAt } from "./schedule";

export type RowState = "played" | "now" | "open" | "coming";

export type RowInput = {
  /** Serveren har gitt oss utfordringen. For Herman må også klokka ha passert åpningstiden. */
  opened: boolean;
  /** Det finnes et bevis for måneden. */
  delivered: boolean;
};

/** Tilstanden for hver rad. rows[0] er januar. */
export function rowStates(rows: readonly RowInput[]): RowState[] {
  let newest = -1;
  rows.forEach((row, i) => {
    if (row.opened) newest = i;
  });
  return rows.map((row, i) => {
    if (row.delivered) return "played";
    if (!row.opened) return "coming";
    return i === newest ? "now" : "open";
  });
}

/** Hva raden trenger å vite om måneden, for den som ser på.
    Åpnet betyr at serveren har gitt oss utfordringen. Herman får alle uansett dato, så for
    ham må også klokka ha passert åpningstiden. En måned uten utfordring er ikke åpnet for
    noen, og regnes heller ikke som levert: da er det ingenting å vise på raden. */
export function rowInput(month: TourMonth, role: Role, now: Date): RowInput {
  const known = month.challenge != null;
  return {
    opened: known && (role !== "herman" || isOpenAt(month.n, now)),
    delivered: known && month.proof != null,
  };
}

/** Merket på en spilt rad: done er GJORT, new-proof er NYTT BEVIS. */
export type RowMark = "done" | "new-proof";

/** Merket raden får, eller null når den ikke er spilt.
    NYTT BEVIS står der bare for Herman, og bare når beviset er delt og han ikke har stemplet
    det ennå. Før det er delt, har han ingenting å se på. Er bryteren av (proofsOn er false),
    sier ingen rad det. */
export function rowMark(state: RowState, month: TourMonth, role: Role, proofsOn: boolean): RowMark | null {
  if (state !== "played") return null;
  const fresh = proofsOn && role === "herman" && month.proof?.shared === true && month.reaction == null;
  return fresh ? "new-proof" : "done";
}

/** Turnéen slik plakaten får den: på vei, uten kontakt, eller klar med tolv måneder. */
export type TourAnswer =
  | { status: "loading" }
  | { status: "no-contact" }
  | { status: "ready"; months: TourMonth[] };

/** Månedene plakaten viser, eller null når den ikke har noen å vise. kept er dem den viste sist.
    Hentes turnéen på nytt etter en levering, en deling eller et stempel, står de forrige til
    svaret kommer, så billetten ikke blir borte under den som ser på. Får vi ikke kontakt,
    slippes de: da skal skjermen med PRØV IGJEN komme, og etter den begynner vi på nytt. */
export function keptMonths(kept: TourMonth[] | null, tour: TourAnswer): TourMonth[] | null {
  if (tour.status === "ready") return tour.months;
  if (tour.status === "no-contact") return null;
  return kept;
}
