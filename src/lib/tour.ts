/* Turnéen: tolv billetter i 2027. En billett åpner den 1. i måneden sin og stenger siste dag
   i måneden. Alt går etter norsk tid, uansett hvor telefonen tror den er. */

export const TOUR_YEAR = 2027;

/** Lydprøven: en liten utfordring før turnéen starter, så Papasan får prøvd hele veien fra billett
    til bevis. Den har nummer 0 og står foran januar. Den er ikke en av de tolv, og har ingen frist. */
export const SOUNDCHECK = 0;

/** Månedene slik de står på plakaten og billettene (short) og i løpende tekst (name). */
export const MONTHS = [
  { short: "JAN", name: "januar" },
  { short: "FEB", name: "februar" },
  { short: "MAR", name: "mars" },
  { short: "APR", name: "april" },
  { short: "MAI", name: "mai" },
  { short: "JUN", name: "juni" },
  { short: "JUL", name: "juli" },
  { short: "AUG", name: "august" },
  { short: "SEP", name: "september" },
  { short: "OKT", name: "oktober" },
  { short: "NOV", name: "november" },
  { short: "DES", name: "desember" },
] as const;

/** Det som står på billett n: måneden, eller lydprøve. */
export function monthName(n: number): string {
  return n === SOUNDCHECK ? "lydprøve" : MONTHS[n - 1].name;
}

export type Day = { year: number; month: number; day: number };

const osloParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Oslo",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

/** Datoen i Norge på tidspunktet now. */
export function osloDay(now: Date): Day {
  const parts = osloParts.formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

/** Er billetten for måned n (1–12) åpnet? Den åpner ved midnatt natt til den 1. */
export function isOpen(n: number, now: Date): boolean {
  const { year, month } = osloDay(now);
  return year > TOUR_YEAR || (year === TOUR_YEAR && month >= n);
}

/** Måneden som er i gang nå, eller null før og etter turnéåret. */
export function currentMonth(now: Date): number | null {
  const { year, month } = osloDay(now);
  return year === TOUR_YEAR ? month : null;
}

/** Hele dager igjen til måned n åpner. Null eller mindre betyr at den er åpen. */
export function daysUntilOpen(n: number, now: Date): number {
  const { year, month, day } = osloDay(now);
  return Math.round((Date.UTC(TOUR_YEAR, n - 1, 1) - Date.UTC(year, month - 1, day)) / 86_400_000);
}

/** Siste dag i måned n. 2027 er ikke skuddår, så februar har 28. */
export function lastDay(n: number): number {
  return new Date(Date.UTC(TOUR_YEAR, n, 0)).getUTCDate();
}

/** 4 blir "04", slik datoer og billettnumre skrives. */
export function two(n: number): string {
  return String(n).padStart(2, "0");
}
