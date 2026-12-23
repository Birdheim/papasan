import table from "./opens-at.json";
import { MONTHS, SOUNDCHECK, lastDay, osloDay } from "./tour";

/* Når billettene åpner. opens-at.json er den ene tabellen: siden bruker den til merkelappene,
   og skriptet som legger utfordringene i Firestore bruker den til opensAt, som sikkerhetsreglene
   sjekker. Tidene står i UTC og er midnatt norsk tid.
   Januar åpner julaften 2026, når gaven gis. De andre åpner den 1. i måneden sin.
   Lydprøven åpner sammen med januar. Den kan han levere med en gang. Januar kan leses fra
   julaften, men leveres først når januar er her.
   Telefonens klokke bestemmer bare hva siden spør om og hva det står på radene.
   Det er serveren som bestemmer hva som faktisk kan leses. */

const OPENS_AT: readonly Date[] = table.map((iso) => new Date(iso));

/** Når januar kan leveres: midnatt norsk tid natt til 1. januar 2027. */
const JANUARY_STARTS = new Date("2026-12-31T23:00:00.000Z");

/** Tidspunktet billetten for måned n (1–12), eller lydprøven (0), åpner. */
export function opensAt(n: number): Date {
  return OPENS_AT[n === SOUNDCHECK ? 0 : n - 1];
}

/** Må han vente med å levere, selv om billetten er åpen? Det gjelder bare januar, i romjula.
    Det er siden som venter. Reglene på serveren tar imot fra billetten åpner. */
export function waitsAt(n: number, now: Date): boolean {
  return n === 1 && isBeforeTour(now);
}

/** Er det før turnéen starter? Til da henger det en hilsen på plakaten ved døra. */
export function isBeforeTour(now: Date): boolean {
  return now.getTime() < JANUARY_STARTS.getTime();
}

/** Dagen januar kan leveres fra: "1. januar". */
export function deliveryDay(): string {
  return osloDate(JANUARY_STARTS);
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
