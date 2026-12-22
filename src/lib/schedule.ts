import table from "./opens-at.json";
import { MONTHS, lastDay, osloDay } from "./tour";

/* Når billettene åpner. opens-at.json er den ene tabellen: siden bruker den til merkelappene,
   og skriptet som legger utfordringene i Firestore bruker den til opensAt, som sikkerhetsreglene
   sjekker. Tidene står i UTC og er midnatt norsk tid.
   Januar åpner julaften 2026, når gaven gis. De andre åpner den 1. i måneden sin.
   Telefonens klokke bestemmer bare hva siden spør om og hva det står på radene.
   Det er serveren som bestemmer hva som faktisk kan leses. */

const OPENS_AT: readonly Date[] = table.map((iso) => new Date(iso));

/** Tidspunktet billetten for måned n (1–12) åpner. */
export function opensAt(n: number): Date {
  return OPENS_AT[n - 1];
}

/** Har måned n åpnet på tidspunktet now? */
export function isOpenAt(n: number, now: Date): boolean {
  return now.getTime() >= opensAt(n).getTime();
}

/** En dato slik den skrives i Norge: "1. mars". */
export function osloDate(when: Date): string {
  const { month, day } = osloDay(when);
  return `${day}. ${MONTHS[month - 1].name}`;
}

/** Dagen måned n åpner: "1. mars". Januar gir "24. desember". */
export function openingDay(n: number): string {
  return osloDate(opensAt(n));
}

/** Fristen for måned n, siste dag i måneden: "31. januar". */
export function deadlineDay(n: number): string {
  return `${lastDay(n)}. ${MONTHS[n - 1].name}`;
}
