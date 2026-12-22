import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type UserCredential } from "firebase/auth";
import { auth } from "../firebase";

/* Innlogging med Google. Firebase holder styr på hvem som er logget inn. Om den personen
   står på lista, avgjøres et annet sted (src/data/guest.ts). */

export { isInAppBrowser } from "./in-app-browser";

export type SignedInUser = { email: string | null };

type SignInOutcome = "signed-in" | "interrupted" | "no-contact";

/* prompt=select_account: Google spør alltid hvilken konto, også når bare én er logget inn. */
const google = new GoogleAuthProvider();
google.setCustomParameters({ prompt: "select_account" });

/** Sier fra om hvem som er logget inn, eller null, nå og hver gang det endrer seg.
    Returnerer en funksjon som stopper det. Etter at den er kalt, kommer det ikke flere beskjeder. */
export function watchUser(callback: (user: SignedInUser | null) => void): () => void {
  let watching = true;
  const stop = onAuthStateChanged(auth, (user) => {
    if (watching) callback(user ? { email: user.email } : null);
  });
  return () => {
    watching = false;
    stop();
  };
}

/* Det Firebase melder når vinduet ble lukket, stoppet av nettleseren eller erstattet av et nytt. */
const INTERRUPTED: ReadonlySet<string> = new Set([
  "auth/popup-closed-by-user",
  "auth/cancelled-popup-request",
  "auth/popup-blocked",
  "auth/user-cancelled",
]);

function outcomeOf(error: unknown): SignInOutcome {
  const code = codeOf(error);
  if (code === "auth/network-request-failed") return "no-contact";
  /* Alt annet vises som avbrutt. Koden skrives i konsollen, så feilen kan finnes. */
  if (!INTERRUPTED.has(code)) console.error(code);
  return "interrupted";
}

function codeOf(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
  return typeof code === "string" ? code : "auth/unknown";
}

/** Åpner Googles innloggingsvindu. Vinduet åpnes i samme øyeblikk som funksjonen kalles.
    Ingenting må vente foran signInWithPopup, ellers stopper Safari vinduet. */
export function startGoogleSignIn(): Promise<"signed-in" | "interrupted" | "no-contact"> {
  let opened: Promise<UserCredential>;
  try {
    opened = signInWithPopup(auth, google);
  } catch (error) {
    opened = Promise.reject(error);
  }
  return opened.then((): SignInOutcome => "signed-in", outcomeOf);
}

/** Logger ut. Går det ikke, sier den ingenting. */
export function signOutQuietly(): Promise<void> {
  return signOut(auth).catch(() => {});
}
