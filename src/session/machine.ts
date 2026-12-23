import type { Role } from "../types";

/* Hvem som står i døra, uten React. Firebase sier hvem som er logget inn, og lista i
   Firestore sier om den personen slipper inn og som hvem. Alt det gjør mot omverdenen
   får det inn utenfra (deps), så rekkefølger og forsinkelser kan prøves i testene. */

export type Session =
  | { status: "checking" }
  | { status: "signed-out" }
  | { status: "not-on-list" }
  | { status: "no-contact" }
  | { status: "guest"; role: Role; /** Adressen han er logget inn med. */ email: string };

export type Snapshot = {
  session: Session;
  /** Innloggingsvinduet ble lukket eller stoppet sist det ble åpnet. */
  interrupted: boolean;
};

type User = { email: string | null };

export type Deps = {
  watchUser: (callback: (user: User | null) => void) => () => void;
  lookUpRole: (email: string) => Promise<Role | null>;
  startGoogleSignIn: () => Promise<"signed-in" | "interrupted" | "no-contact">;
  signOutQuietly: () => Promise<void>;
  /** Så lenge venter vi på det første svaret om hvem som er logget inn. På telefon kan det
      svaret bli hengende når nettet er dårlig, og da skal ikke logoen stå alene for alltid. */
  patience: number;
};

export type SessionMachine = {
  start: () => () => void;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => Snapshot;
  signIn: () => void;
  retry: () => void;
  signOut: () => void;
};

export function createSessionMachine(deps: Deps): SessionMachine {
  let snapshot: Snapshot = { session: { status: "checking" }, interrupted: false };
  const listeners = new Set<() => void>();

  /* Adressen til den som er logget inn, til når oppslaget må prøves på nytt. */
  let email: string | null = null;
  /* Har Firebase svart på hvem som er logget inn? */
  let answered = false;
  /* Bare svaret på det siste oppslaget og det siste innloggingsforsøket teller. */
  let lookup = 0;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function set(next: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) listener();
  }

  function waitForAnswer() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!answered) set({ session: { status: "no-contact" } });
    }, deps.patience);
  }

  function resolve(address: string) {
    const id = ++lookup;
    set({ session: { status: "checking" } });
    deps.lookUpRole(address).then(
      (role) => {
        if (id !== lookup) return;
        if (role) {
          set({ session: { status: "guest", role, email: address } });
        } else {
          /* Feil konto logges ut, men beskjeden blir stående til han velger en annen. */
          set({ session: { status: "not-on-list" } });
          void deps.signOutQuietly();
        }
      },
      () => {
        if (id === lookup) set({ session: { status: "no-contact" } });
      },
    );
  }

  function onUser(user: User | null) {
    answered = true;
    clearTimeout(timer);
    lookup++;
    email = user?.email ?? null;
    if (user?.email) {
      resolve(user.email);
    } else if (user) {
      /* En konto uten adresse kan ikke stå på lista. */
      set({ session: { status: "not-on-list" } });
      void deps.signOutQuietly();
    } else if (snapshot.session.status !== "not-on-list") {
      set({ session: { status: "signed-out" } });
    }
  }

  return {
    /** Begynner å følge med på hvem som er logget inn. Svaret er funksjonen som stopper det. */
    start() {
      const stop = deps.watchUser(onUser);
      if (!answered) waitForAnswer();
      return () => {
        stop();
        clearTimeout(timer);
        lookup++;
        attempt++;
      };
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    getSnapshot: () => snapshot,

    /** Kalles rett fra trykket på knappen. Vinduet åpnes først av alt: ingenting må skje
        foran startGoogleSignIn, ellers stopper Safari vinduet. */
    signIn() {
      const opening = deps.startGoogleSignIn();
      const mine = ++attempt;
      if (snapshot.interrupted) set({ interrupted: false });
      opening.then(
        (outcome) => {
          /* Et forsøk som er erstattet av et nyere, har ikke noe å melde. */
          if (mine !== attempt) return;
          if (outcome === "interrupted") set({ interrupted: true });
          else if (outcome === "no-contact") set({ session: { status: "no-contact" } });
        },
        () => {
          if (mine === attempt) set({ interrupted: true });
        },
      );
    },

    /** PRØV IGJEN. Vet vi ikke ennå hvem som er logget inn, venter vi en runde til.
        Døra vises ikke før vi vet det, for han kan være logget inn. */
    retry() {
      if (!answered) {
        set({ session: { status: "checking" } });
        waitForAnswer();
      } else if (email) {
        resolve(email);
      } else {
        set({ session: { status: "signed-out" } });
      }
    },

    /** LOGG UT. Døra kommer med en gang, og venter ikke på Firebase. Et oppslag som er på vei,
        teller ikke lenger. */
    signOut() {
      lookup++;
      attempt++;
      email = null;
      set({ session: { status: "signed-out" }, interrupted: false });
      void deps.signOutQuietly();
    },
  };
}
