import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "../types";
import { createSessionMachine, type Deps } from "./machine";

type Outcome = "signed-in" | "interrupted" | "no-contact";

/** Et løfte testen selv avgjør når og hvordan ender. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** En dør der testen spiller Firebase: den sier hvem som er logget inn, og svarer på oppslag. */
function door() {
  let tell: ((user: { email: string | null } | null) => void) | null = null;
  const lookups: { email: string; answer: ReturnType<typeof deferred<Role | null>> }[] = [];
  const attempts: ReturnType<typeof deferred<Outcome>>[] = [];
  const deps: Deps = {
    watchUser: vi.fn((callback) => {
      tell = callback;
      return () => {
        tell = null;
      };
    }),
    lookUpRole: vi.fn((email: string) => {
      const answer = deferred<Role | null>();
      lookups.push({ email, answer });
      return answer.promise;
    }),
    startGoogleSignIn: vi.fn(() => {
      const outcome = deferred<Outcome>();
      attempts.push(outcome);
      return outcome.promise;
    }),
    signOutQuietly: vi.fn(() => Promise.resolve()),
    patience: 15_000,
  };
  const machine = createSessionMachine(deps);
  const stop = machine.start();
  return {
    machine,
    deps,
    stop,
    lookups,
    attempts,
    /** Firebase sier hvem som er logget inn. */
    user: (email: string | null | undefined) => tell?.(email === undefined ? null : { email }),
    status: () => machine.getSnapshot().session.status,
    /** Lar løftene som er avgjort, få kjørt ferdig. */
    settle: () => vi.advanceTimersByTimeAsync(0),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("døra", () => {
  it("viser bare logoen til Firebase har svart, og døra når ingen er logget inn", () => {
    const d = door();
    expect(d.status()).toBe("checking");
    d.user(undefined);
    expect(d.status()).toBe("signed-out");
  });

  it("slipper inn den som står på lista, med rollen sin", async () => {
    const d = door();
    d.user("papasan@example.com");
    expect(d.status()).toBe("checking");
    expect(d.lookups[0].email).toBe("papasan@example.com");
    d.lookups[0].answer.resolve("papasan");
    await d.settle();
    expect(d.machine.getSnapshot().session).toEqual({ status: "guest", role: "papasan", email: "papasan@example.com" });
  });

  it("den som ikke står på lista logges ut, og beskjeden blir stående etterpå", async () => {
    const d = door();
    d.user("fremmed@example.com");
    d.lookups[0].answer.resolve(null);
    await d.settle();
    expect(d.status()).toBe("not-on-list");
    expect(d.deps.signOutQuietly).toHaveBeenCalledTimes(1);
    d.user(undefined);
    expect(d.status()).toBe("not-on-list");
  });

  it("etter feil konto slipper riktig konto inn", async () => {
    const d = door();
    d.user("fremmed@example.com");
    d.lookups[0].answer.resolve(null);
    await d.settle();
    d.user(undefined);
    d.machine.signIn();
    d.user("herman@example.com");
    d.lookups[1].answer.resolve("herman");
    await d.settle();
    expect(d.machine.getSnapshot().session).toEqual({ status: "guest", role: "herman", email: "herman@example.com" });
  });

  it("en konto uten adresse står ikke på lista", () => {
    const d = door();
    d.user(null);
    expect(d.status()).toBe("not-on-list");
    expect(d.deps.lookUpRole).not.toHaveBeenCalled();
    expect(d.deps.signOutQuietly).toHaveBeenCalledTimes(1);
  });

  it("går tilbake til døra når gjesten blir logget ut", async () => {
    const d = door();
    d.user("papasan@example.com");
    d.lookups[0].answer.resolve("papasan");
    await d.settle();
    d.user(undefined);
    expect(d.status()).toBe("signed-out");
  });

  it("LOGG UT viser døra med en gang, og et oppslag som er på vei, slipper ingen inn igjen", async () => {
    const d = door();
    d.user("papasan@example.com");
    d.lookups[0].answer.resolve("papasan");
    await d.settle();
    d.user("papasan@example.com");
    d.machine.signOut();
    expect(d.status()).toBe("signed-out");
    expect(d.deps.signOutQuietly).toHaveBeenCalledTimes(1);
    d.lookups[1].answer.resolve("papasan");
    await d.settle();
    expect(d.status()).toBe("signed-out");
    d.user(undefined);
    expect(d.status()).toBe("signed-out");
  });

  it("etter LOGG UT kan han logge inn igjen", async () => {
    const d = door();
    d.user("herman@example.com");
    d.lookups[0].answer.resolve("herman");
    await d.settle();
    d.machine.signOut();
    d.user(undefined);
    d.machine.signIn();
    d.user("herman@example.com");
    d.lookups[1].answer.resolve("herman");
    await d.settle();
    expect(d.status()).toBe("guest");
  });

  it("et gammelt oppslag teller ikke når en annen har logget inn i mellomtiden", async () => {
    const d = door();
    d.user("fremmed@example.com");
    d.user("papasan@example.com");
    d.lookups[1].answer.resolve("papasan");
    await d.settle();
    d.lookups[0].answer.resolve(null);
    await d.settle();
    expect(d.machine.getSnapshot().session).toEqual({ status: "guest", role: "papasan", email: "papasan@example.com" });
    expect(d.deps.signOutQuietly).not.toHaveBeenCalled();
  });
});

describe("ikke kontakt", () => {
  it("oppslaget feiler: får ikke kontakt, og PRØV IGJEN slår opp på nytt", async () => {
    const d = door();
    d.user("papasan@example.com");
    d.lookups[0].answer.reject(new Error("nett"));
    await d.settle();
    expect(d.status()).toBe("no-contact");
    d.machine.retry();
    expect(d.status()).toBe("checking");
    expect(d.lookups[1].email).toBe("papasan@example.com");
    d.lookups[1].answer.resolve("papasan");
    await d.settle();
    expect(d.status()).toBe("guest");
  });

  it("Firebase svarer aldri: logoen står ikke alene lenger enn fristen", async () => {
    const d = door();
    await vi.advanceTimersByTimeAsync(14_999);
    expect(d.status()).toBe("checking");
    await vi.advanceTimersByTimeAsync(1);
    expect(d.status()).toBe("no-contact");
  });

  it("PRØV IGJEN før Firebase har svart venter en runde til, og viser ikke døra", async () => {
    const d = door();
    await vi.advanceTimersByTimeAsync(15_000);
    d.machine.retry();
    expect(d.status()).toBe("checking");
    await vi.advanceTimersByTimeAsync(15_000);
    expect(d.status()).toBe("no-contact");
  });

  it("et sent svar fra Firebase går videre som vanlig", async () => {
    const d = door();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(d.status()).toBe("no-contact");
    d.user("papasan@example.com");
    expect(d.status()).toBe("checking");
    d.lookups[0].answer.resolve("papasan");
    await d.settle();
    expect(d.status()).toBe("guest");
  });

  it("fristen gjelder ikke lenger når Firebase har svart", async () => {
    const d = door();
    d.user(undefined);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.status()).toBe("signed-out");
  });

  it("innloggingen får ikke kontakt: PRØV IGJEN går tilbake til døra", async () => {
    const d = door();
    d.user(undefined);
    d.machine.signIn();
    d.attempts[0].resolve("no-contact");
    await d.settle();
    expect(d.status()).toBe("no-contact");
    d.machine.retry();
    expect(d.status()).toBe("signed-out");
  });
});

describe("innloggingsvinduet", () => {
  it("åpnes i samme øyeblikk som knappen trykkes", () => {
    const d = door();
    d.user(undefined);
    d.machine.signIn();
    expect(d.deps.startGoogleSignIn).toHaveBeenCalledTimes(1);
  });

  it("lukket vindu gir beskjeden, og et nytt forsøk tar den bort", async () => {
    const d = door();
    d.user(undefined);
    d.machine.signIn();
    d.attempts[0].resolve("interrupted");
    await d.settle();
    expect(d.machine.getSnapshot().interrupted).toBe(true);
    expect(d.status()).toBe("signed-out");
    d.machine.signIn();
    expect(d.machine.getSnapshot().interrupted).toBe(false);
  });

  it("et forsøk som er erstattet av et nytt, melder ikke at det ble avbrutt", async () => {
    const d = door();
    d.user(undefined);
    d.machine.signIn();
    d.machine.signIn();
    d.attempts[0].resolve("interrupted");
    await d.settle();
    expect(d.machine.getSnapshot().interrupted).toBe(false);
    d.attempts[1].resolve("interrupted");
    await d.settle();
    expect(d.machine.getSnapshot().interrupted).toBe(true);
  });

  it("et erstattet forsøk uten kontakt bytter ikke skjerm", async () => {
    const d = door();
    d.user(undefined);
    d.machine.signIn();
    d.machine.signIn();
    d.attempts[0].resolve("no-contact");
    await d.settle();
    expect(d.status()).toBe("signed-out");
  });

  it("vellykket innlogging endrer ingenting selv: det er Firebase som sier hvem som kom inn", async () => {
    const d = door();
    d.user(undefined);
    d.machine.signIn();
    d.attempts[0].resolve("signed-in");
    await d.settle();
    expect(d.status()).toBe("signed-out");
    expect(d.machine.getSnapshot().interrupted).toBe(false);
  });

  it("skulle innloggingen kaste, vises det som avbrutt", async () => {
    const d = door();
    d.user(undefined);
    d.machine.signIn();
    d.attempts[0].reject(new Error("uventet"));
    await d.settle();
    expect(d.machine.getSnapshot().interrupted).toBe(true);
  });
});

describe("stopp", () => {
  it("etter stopp skjer det ikke noe mer", async () => {
    const d = door();
    d.user("papasan@example.com");
    d.stop();
    d.lookups[0].answer.resolve("papasan");
    await d.settle();
    expect(d.status()).toBe("checking");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.status()).toBe("checking");
  });

  it("sier fra til den som lytter, og slutter når den melder seg av", () => {
    const d = door();
    const listener = vi.fn();
    const off = d.machine.subscribe(listener);
    d.user(undefined);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    d.user("papasan@example.com");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
