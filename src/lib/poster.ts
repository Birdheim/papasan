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

/** Kan raden få det lille bildet fra beviset? Bare en spilt rad, og bare når den som ser på,
    får lese beviset: Papasan alltid, de andre tre når det er delt. Et bevis som er skjult
    (hidden), er Papasans, sett av Herman i Papasans visning, og det får han ikke lese. Da er
    det samme svar som for selve beviset på billetten (stubParts i stub.ts).
    Svaret bestemmer også om raden holder av plass til bildet, og om serveren blir spurt: det
    spørres aldri om et bevis en ikke får lese. Er bryteren av (proofsOn er false), får ingen
    rad noe bilde, og ingenting leses. */
export function rowPicture(state: RowState, month: TourMonth, role: Role, proofsOn: boolean): boolean {
  if (!proofsOn || state !== "played" || month.proof == null || month.proof.hidden) return false;
  return role === "papasan" || month.proof.shared;
}

/** En måned raden skal ha det lille bildet for: måneden (1–12), og når beviset ble levert.
    Tidspunktet sier hvilken levering bildet hører til (src/lib/proof-cache.ts). */
export type PictureMonth = { n: number; deliveredAt: Date };

/** Månedene det skal hentes et lite bilde til, for den som ser på. months er de tolv månedene,
    januar først. Det er de samme på plakaten og i arkivet bak passet. */
export function pictureMonths(months: readonly TourMonth[], role: Role, now: Date, proofsOn: boolean): PictureMonth[] {
  if (!proofsOn) return [];
  const states = rowStates(months.map((month) => rowInput(month, role, now)));
  return months.flatMap((month, i) =>
    month.proof != null && rowPicture(states[i], month, role, proofsOn)
      ? [{ n: month.n, deliveredAt: month.proof.deliveredAt }]
      : [],
  );
}

/** Turnéen slik plakaten får den: på vei, uten kontakt, eller klar med tolv måneder. */
export type TourAnswer =
  | { status: "loading" }
  | { status: "no-contact" }
  | { status: "ready"; months: TourMonth[] };

/** Månedene plakaten og Backstage viser, eller null når det ikke er noen å vise. kept er dem
    de viste sist. Hentes turnéen på nytt etter en levering, en deling eller et stempel, står de
    forrige til svaret kommer, så billetten ikke blir borte under den som ser på. Får vi ikke
    kontakt, slippes de: da skal skjermen med PRØV IGJEN komme, og etter den begynner vi på nytt. */
export function keptMonths(kept: TourMonth[] | null, tour: TourAnswer): TourMonth[] | null {
  if (tour.status === "ready") return tour.months;
  if (tour.status === "no-contact") return null;
  return kept;
}

/** Måneden den røde raden er for, eller null når ingen er rød. */
export function currentMonth(months: readonly TourMonth[], role: Role, now: Date): number | null {
  const at = rowStates(months.map((month) => rowInput(month, role, now))).indexOf("now");
  return at === -1 ? null : months[at].n;
}
