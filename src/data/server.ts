import { NoContactError } from "../types";

/* Et spørsmål til serveren kan ende på tre måter: den svarer, den nekter, eller vi får ikke
   kontakt. At den nekter er også et svar: adressen står ikke på lista, eller måneden er ikke
   åpnet. Alt annet enn et svar blir NoContactError, også når det tar for lang tid. */

/** Serveren nektet å gi oss det vi spurte om. */
export const REFUSED: unique symbol = Symbol("nektet");
export type Refused = typeof REFUSED;

/** Så lenge venter vi på serveren før vi gir opp. */
export const PATIENCE_MS = 15_000;

/* Kodene som bare betyr dårlig eller ingen forbindelse. Firestore Lite gir "unknown" når
   telefonen er uten nett, og Storage gir opp med "storage/retry-limit-exceeded". Alle andre
   koder skrives i konsollen, for de tyder på feil i oppsettet og ikke i nettet. */
const QUIET: ReadonlySet<string> = new Set([
  "unknown",
  "unavailable",
  "deadline-exceeded",
  "cancelled",
  "internal",
  "auth/network-request-failed",
  "storage/retry-limit-exceeded",
]);

/** Koden i en feil fra Firebase, eller "unknown" når den ikke har noen. */
export function codeOf(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
  return typeof code === "string" ? code : "unknown";
}

/** Gjør en feil som ikke er et svar, om til NoContactError. Bare koden skrives i konsollen,
    og bare når den tyder på noe annet enn nettet: meldingen kan inneholde adresser. */
export function noContact(error: unknown): NoContactError {
  if (error instanceof NoContactError) return error;
  const code = codeOf(error);
  if (!QUIET.has(code)) console.error(code.includes("/") ? code : `firestore/${code}`);
  return new NoContactError(code, { cause: error });
}

/** Stiller spørsmålet og gir svaret, eller REFUSED når serveren nekter (permission-denied).
    Kaster NoContactError for alt annet, og når svaret ikke har kommet innen fristen. */
export function ask<T>(read: () => Promise<T>, patience: number = PATIENCE_MS): Promise<T | Refused> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new NoContactError("timeout")), patience);
    let reading: Promise<T>;
    try {
      reading = read();
    } catch (error) {
      reading = Promise.reject(error);
    }
    reading.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        if (codeOf(error) === "permission-denied") {
          resolve(REFUSED);
          return;
        }
        reject(noContact(error));
      },
    );
  });
}
