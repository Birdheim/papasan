/* Radene på plakaten. Én rad per måned, og hver rad er i én av fire tilstander:
   - played: beviset er levert. Strøket over, med GJORT.
   - now: den nyeste måneden som kan leveres, så lenge den ikke er levert. Den ene røde raden.
   - open: en annen åpen måned uten bevis. Hvit og lesbar, ikke strøket over. Det er en eldre måned,
     eller januar i romjula: den kan leses, men ikke leveres før januar er her.
   - coming: ikke åpnet ennå.
   En levert måned er spilt med en gang, så det kan være dager uten noen rød rad. */

import type { ProofStatus, Role, TourMonth } from "../types";
import { isOpenAt, waitsAt } from "./schedule";

export type RowState = "played" | "now" | "open" | "coming";

export type RowInput = {
  /** Serveren har gitt oss utfordringen. For Herman må også klokka ha passert åpningstiden. */
  opened: boolean;
  /** Åpnet, men kan ikke leveres ennå (waitsAt i schedule.ts). */
  waits?: boolean;
  /** Det finnes et bevis for måneden. */
  delivered: boolean;
};

/** Tilstanden for hver rad, i den rekkefølgen månedene kommer. */
export function rowStates(rows: readonly RowInput[]): RowState[] {
  let newest = -1;
  rows.forEach((row, i) => {
    if (row.opened && !row.waits) newest = i;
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
    waits: waitsAt(month.n, now),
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

/** Tidspunktet som sier hvilken utgave av beviset det er: da det ble levert, eller endret sist. */
export function editionOf(proof: { deliveredAt: Date; changedAt?: Date }): Date {
  return proof.changedAt ?? proof.deliveredAt;
}

/** Utgaven av beviset slik det står i turnéen: når det ble skrevet sist, og hvem som ser det. */
export function versionOf(proof: Pick<ProofStatus, "deliveredAt" | "changedAt" | "shared">): string {
  return `${editionOf(proof).getTime()} ${proof.shared}`;
}

/** En måned raden skal ha det lille bildet for: måneden (0–12), og når beviset ble levert eller
    endret sist. Tidspunktet sier hvilken utgave bildet hører til (src/lib/proof-cache.ts). */
export type PictureMonth = { n: number; deliveredAt: Date };

/** Månedene det skal hentes et lite bilde til, for den som ser på. months er månedene i rekkefølge.
    Det er de samme på plakaten og i arkivet bak passet. */
export function pictureMonths(months: readonly TourMonth[], role: Role, now: Date, proofsOn: boolean): PictureMonth[] {
  if (!proofsOn) return [];
  const states = rowStates(months.map((month) => rowInput(month, role, now)));
  return months.flatMap((month, i) =>
    month.proof != null && rowPicture(states[i], month, role, proofsOn)
      ? [{ n: month.n, deliveredAt: editionOf(month.proof) }]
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

/** Måneden med dette nummeret, eller null når den ikke er med. */
export function monthAt(months: readonly TourMonth[], n: number): TourMonth | null {
  return months.find((month) => month.n === n) ?? null;
}

/** Måneden den røde raden er for, eller null når ingen er rød. */
export function currentMonth(months: readonly TourMonth[], role: Role, now: Date): number | null {
  const at = rowStates(months.map((month) => rowInput(month, role, now))).indexOf("now");
  return at === -1 ? null : months[at].n;
}
