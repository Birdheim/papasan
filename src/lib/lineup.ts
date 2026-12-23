import { FACES, HOUSE, type FaceKey } from "./faces";

/* Regnestykket bak festivalplakaten: hvor stort hvert navn står, hvor et langt navn brytes, og
   hvem som deler linje. Alt er brøker av satsbredden (arket uten margene), så det er det samme
   arket på alle telefoner. Stilarket (sheet.css) gjør resten.

   Hovednavnet, måneden som gjelder nå, er alltid det største. De andre åpne og spilte navnene
   måles i enheter: én enhet er den minste høyden et navn settes i. */

/** Skriftstørrelsen på hovednavnet er aldri større enn dette. */
const NOW_MAX = 0.44;
/** Er hovednavnet minst så høyt på én linje, brytes det ikke. */
const NOW_GOOD = 0.19;
/** Hovednavnet beholder sin egen skrift bare når det blir minst så høyt. */
const NOW_LEAST = 0.14;
/** Et lavere hovednavn enn dette tåler ikke det slitte trykket. */
const NOW_WORN = 0.125;
/** Et enkelt ord som er bredere enn dette (em), settes i husskriften. */
const WORD_MAX = 17;
/** To navn på samme linje, uten luften mellom dem. */
const LINE = 15.5;
/** Ett navn alene på linja. */
const FULL = 16.5;
/** Navnet på billetten, på én linje. */
const TICKET_FULL = 12;
/** Den smaleste cella: måned, stempel og bilde skal ha plass. */
const CELL = 7.7;
/** Det høyeste et spilt navn blir. */
const PLAYED_MAX = 1.3;
/** Det høyeste et åpent navn som ikke er levert, blir. */
const OPEN_MAX = 2.05;

/** Bokstaver som stikker opp over de store. */
const TALL = /[ÅÉÈÊÖÜÄÓÒÔÁÀÂÍÌÎÚÙÛÑÕÃ]/;

export type Fit = {
  face: FaceKey;
  /** Én linje, eller to når navnet er brutt ved et mellomrom. */
  lines: string[];
  /** Bredden av den bredeste linja, i em. */
  em: number;
};

/** Navnet slik det blir satt i skriften. */
function shown(text: string, face: FaceKey): string {
  return FACES[face].case === "upper" ? text.toUpperCase() : text.slice(0, 1).toUpperCase() + text.slice(1);
}

function width(set: string, face: FaceKey): number {
  const { widths, safe } = FACES[face];
  let sum = 0;
  for (const letter of set) sum += widths[letter] ?? widths.max;
  return sum * safe;
}

/** Bredden av en linje i em. */
export function em(text: string, face: FaceKey): number {
  return width(shown(text, face), face);
}

/** To linjer, brutt der den bredeste av dem blir smalest. null når navnet er ett ord. */
function broken(title: string, face: FaceKey): Fit | null {
  const words = title.split(" ");
  let best: Fit | null = null;
  for (let k = 1; k < words.length; k++) {
    const first = words.slice(0, k).join(" ");
    const second = words.slice(k).join(" ");
    const under = FACES[face].case === "upper" ? em(second, face) : width(second, face);
    const widest = Math.max(em(first, face), under);
    if (best == null || widest < best.em) best = { face, lines: [first, second], em: widest };
  }
  return best;
}

/** Hovednavnet. lead er høyden på bokstavene som brøk av satsbredden. */
export function fitNow(title: string, own: FaceKey): Fit & { lead: number } {
  const sized = (fit: Fit) => ({ ...fit, lead: FACES[fit.face].measure * Math.min(NOW_MAX, 1 / fit.em) });
  const best = (face: FaceKey) => {
    const whole = sized({ face, lines: [title], em: em(title, face) });
    if (whole.lead >= NOW_GOOD) return whole;
    const two = broken(title, face);
    const parted = two && sized(two);
    return parted && parted.lead > whole.lead ? parted : whole;
  };
  const fit = best(own);
  return fit.lead >= NOW_LEAST || own === HOUSE ? fit : best(HOUSE);
}

/** Alle andre navn: én linje, når det ikke er for bredt for en hel. */
export function fitName(title: string, face: FaceKey): Fit {
  const whole = { face, lines: [title], em: em(title, face) };
  if (whole.em / FACES[face].cap <= FULL) return whole;
  const two = broken(title, face);
  if (two) return two;
  return whole.em > WORD_MAX && face !== HOUSE ? { face: HOUSE, lines: [title], em: em(title, HOUSE) } : whole;
}

/** Nivået til hver teipede måned, i rekkefølge: den første har en linje for seg selv (1), så
    kommer linjer med to (2) og med tre (3). Aldri ett lite navn til overs. */
export function comingTiers(count: number): number[] {
  if (count === 0) return [];
  const rest = count - 1;
  if (rest === 1) return [1, 2];
  const pairs = [0, 2, 1][rest % 3];
  return [1, ...Array<number>(2 * pairs).fill(2), ...Array<number>(rest - 2 * pairs).fill(3)];
}

/** Den største høyden (i enheter) to navn kan dele linje med. Under 1 deler de ikke. */
function pairSize(a: number, b: number): number {
  const room = (size: number) => Math.max(a * size, CELL) + Math.max(b * size, CELL);
  if (room(PLAYED_MAX) <= LINE) return PLAYED_MAX;
  let low = 0;
  let high = PLAYED_MAX;
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (room(middle) <= LINE) low = middle;
    else high = middle;
  }
  return low;
}

export type Size = {
  /** Høyden på bokstavene, i enheter. */
  s: number;
  /** Navnet har linja for seg selv. */
  alone: boolean;
};

/** Legger ut de åpne månedene som ikke er hovednavnet. ratio er bredden av navnet delt på
    høyden av bokstavene. To spilte navn deler linje når begge får plass, og da er de like
    store. Et åpent navn deler aldri, og det gjør heller ikke et bredt (LineupRow.wide). */
export function layOut(names: readonly { ratio: number; open: boolean; wide?: boolean }[]): Size[] {
  const sizes: Size[] = [];
  while (sizes.length < names.length) {
    const name = names[sizes.length];
    const next = names[sizes.length + 1];
    if (!name.open && !name.wide && next && !next.open && !next.wide) {
      const s = pairSize(name.ratio, next.ratio);
      if (s >= 1) {
        sizes.push({ s, alone: false }, { s, alone: false });
        continue;
      }
    }
    sizes.push({ s: Math.min(name.open ? OPEN_MAX : PLAYED_MAX, FULL / name.ratio), alone: true });
  }
  return sizes;
}

/** Navnet på billetten: én linje når bokstavene blir høye nok, ellers to. */
export function fitTicket(title: string, face: FaceKey): Fit {
  const whole = { face, lines: [title], em: em(title, face) };
  return whole.em / FACES[face].cap <= TICKET_FULL ? whole : (broken(title, face) ?? whole);
}

/** Det raden trenger for å sette navnet. */
export type Setting = Fit & {
  /** Første linje har ring eller aksent, og trenger luft over seg. */
  tall: boolean;
  /** Mangler på hovednavnet. */
  size?: Size;
};

function setting(fit: Fit, size?: Size): Setting {
  return {
    face: fit.face,
    lines: fit.lines,
    em: fit.em,
    tall: TALL.test(shown(fit.lines[0], fit.face)),
    ...(size && { size }),
  };
}

/** Navnet alene, uten naboer: på billetten og i arkivet. */
export function nameSetting(title: string, face: FaceKey): Setting {
  return setting(fitName(title, face));
}

export type LineupRow = {
  state: "played" | "now" | "open" | "coming";
  /** null når vi ikke har navnet. */
  title: string | null;
  face: FaceKey;
  /** Ordet over navnet står helt ut (LYDPRØVE, ikke tre bokstaver), så raden har linja alene. */
  wide?: boolean;
};

export type Placed = {
  setting: Setting | null;
  /** 1–3 på en måned som kommer, ellers null. */
  tier: number | null;
};

export type Lineup = {
  /** Høyden på hovednavnet, eller null når ingen måned er rød. */
  lead: number | null;
  /** Hovednavnet er for lavt for det slitte trykket. */
  small: boolean;
  /** Én per rad, i samme rekkefølge som radene kom. */
  placed: Placed[];
};

/** Hele plakaten. rows er de tolv månedene, januar først. */
export function lineup(rows: readonly LineupRow[]): Lineup {
  const tiers = comingTiers(rows.filter((row) => row.state === "coming").length);
  let coming = 0;
  let lead: number | null = null;
  const placed: Placed[] = [];
  const names: { at: number; fit: Fit; ratio: number; open: boolean; wide?: boolean }[] = [];
  rows.forEach((row, at) => {
    const tier = row.state === "coming" ? tiers[coming++] : null;
    placed.push({ setting: null, tier });
    if (row.title == null) return;
    if (row.state === "now") {
      const fit = fitNow(row.title, row.face);
      lead = fit.lead;
      placed[at].setting = setting(fit);
      return;
    }
    const fit = fitName(row.title, row.face);
    names.push({ at, fit, ratio: fit.em / FACES[fit.face].cap, open: row.state === "open" || tier === 1, wide: row.wide });
  });
  layOut(names).forEach((size, i) => {
    placed[names[i].at].setting = setting(names[i].fit, size);
  });
  return { lead, small: lead != null && lead < NOW_WORN, placed };
}
