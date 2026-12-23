/* Arkivet bak passet: de spilte månedene, i rekkefølge. Hver rad står som den spilte raden på
   plakaten, og åpner billetten sin.
   Hva som er spilt, og hvilket merke raden får, bestemmes i poster.ts. Arkivet spør der, så
   plakaten og arkivet aldri er uenige.
   Er bryteren av (proofsOn er false), finnes det ikke noe arkiv: Backstage venter ikke på
   turnéen og viser ingen rader, og er som i første utgave. */

import type { Role, TourMonth } from "../types";
import { rowInput, rowMark, rowStates, type RowMark, type TourAnswer } from "./poster";

/** Én rad i arkivet: måneden, og merket den spilte raden har. */
export type ArchiveRow = { month: TourMonth; mark: RowMark };

/** Radene i arkivet for den som ser på. months er de tolv månedene, januar først. */
export function archiveRows(months: readonly TourMonth[], role: Role, now: Date, proofsOn: boolean): ArchiveRow[] {
  if (!proofsOn) return [];
  const states = rowStates(months.map((month) => rowInput(month, role, now)));
  const rows: ArchiveRow[] = [];
  months.forEach((month, i) => {
    /* Bare en spilt rad har et merke. */
    const mark = rowMark(states[i], month, role, proofsOn);
    if (mark) rows.push({ month, mark });
  });
  return rows;
}

/** Det Backstage har under stegene:
    - waiting: turnéen er på vei, og vi har ingen måneder å vise ennå.
    - no-contact: serveren svarer ikke.
    - ready: radene i arkivet. Er det ingen, står det ingenting der. */
export type ArchiveView = { status: "waiting" } | { status: "no-contact" } | { status: "ready"; rows: ArchiveRow[] };

/** Hva Backstage skal vise. tour er hvor turnéen står, og months er månedene vi har, eller
    null: de forrige blir stående mens turnéen hentes på nytt (keptMonths i poster.ts).
    Uten kontakt og uten måneder gjør Backstage som plakaten. Er bryteren av, er det aldri noe
    å vente på og aldri noe å vise, uansett hva turnéen sier. */
export function archiveView(
  tour: TourAnswer["status"],
  months: readonly TourMonth[] | null,
  role: Role,
  now: Date,
  proofsOn: boolean,
): ArchiveView {
  if (!proofsOn) return { status: "ready", rows: [] };
  if (tour === "no-contact") return { status: "no-contact" };
  if (months == null) return { status: "waiting" };
  return { status: "ready", rows: archiveRows(months, role, now, proofsOn) };
}
