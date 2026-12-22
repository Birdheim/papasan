import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoContactError } from "../types";
import { PATIENCE_MS, REFUSED, ask, codeOf, noContact } from "./server";

/** En feil slik Firebase kaster dem: med en kode. */
function failure(code: string) {
  return Object.assign(new Error("melding som ikke skal skrives noe sted"), { code });
}

let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ask", () => {
  it("gir svaret når serveren svarer", async () => {
    await expect(ask(() => Promise.resolve("svar"))).resolves.toBe("svar");
  });

  it("gir REFUSED når serveren nekter, og skriver ingenting", async () => {
    await expect(ask(() => Promise.reject(failure("permission-denied")))).resolves.toBe(REFUSED);
    expect(logged).not.toHaveBeenCalled();
  });

  it("kaster NoContactError uten å skrive noe når det bare er forbindelsen", async () => {
    for (const code of [
      "unknown",
      "unavailable",
      "deadline-exceeded",
      "cancelled",
      "internal",
      "auth/network-request-failed",
      "storage/retry-limit-exceeded",
    ]) {
      await expect(ask(() => Promise.reject(failure(code))), code).rejects.toBeInstanceOf(NoContactError);
    }
    expect(logged).not.toHaveBeenCalled();
  });

  it("regner det som ingen kontakt når Storage nekter, og skriver koden: bare Firestore svarer med et nei", async () => {
    await expect(ask(() => Promise.reject(failure("storage/unauthorized")))).rejects.toBeInstanceOf(NoContactError);
    expect(logged).toHaveBeenLastCalledWith("storage/unauthorized");
  });

  it("kaster NoContactError og skriver koden, bare koden, for alt annet", async () => {
    for (const code of ["unauthenticated", "not-found", "failed-precondition", "resource-exhausted", "invalid-argument"]) {
      await expect(ask(() => Promise.reject(failure(code))), code).rejects.toBeInstanceOf(NoContactError);
      expect(logged).toHaveBeenLastCalledWith(`firestore/${code}`);
    }
    await expect(ask(() => Promise.reject(failure("auth/user-token-expired")))).rejects.toBeInstanceOf(NoContactError);
    expect(logged).toHaveBeenLastCalledWith("auth/user-token-expired");
  });

  it("regner en feil uten kode som ingen kontakt", async () => {
    await expect(ask(() => Promise.reject(new TypeError("Load failed")))).rejects.toBeInstanceOf(NoContactError);
    await expect(ask(() => Promise.reject("tekst"))).rejects.toBeInstanceOf(NoContactError);
  });

  it("tar imot en feil som kastes før spørsmålet er stilt", async () => {
    await expect(
      ask(() => {
        throw failure("invalid-argument");
      }),
    ).rejects.toBeInstanceOf(NoContactError);
  });

  it("tar vare på den opprinnelige feilen", async () => {
    const original = failure("unavailable");
    const error = await ask(() => Promise.reject(original)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NoContactError);
    expect((error as NoContactError).cause).toBe(original);
  });

  it("gir opp etter omtrent 15 sekunder", async () => {
    expect(PATIENCE_MS).toBe(15_000);
    vi.useFakeTimers();
    let outcome = "venter";
    ask(() => new Promise<string>(() => {})).then(
      () => (outcome = "svar"),
      (error: unknown) => (outcome = error instanceof NoContactError ? "ingen kontakt" : "annet"),
    );
    await vi.advanceTimersByTimeAsync(PATIENCE_MS - 1);
    expect(outcome).toBe("venter");
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome).toBe("ingen kontakt");
  });

  it("lar ikke klokka gå videre når svaret har kommet", async () => {
    vi.useFakeTimers();
    await expect(ask(() => Promise.resolve(1))).resolves.toBe(1);
    await expect(ask(() => Promise.reject(failure("permission-denied")))).resolves.toBe(REFUSED);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("et svar som kommer etter fristen, endrer ingenting", async () => {
    vi.useFakeTimers();
    let late!: (value: string) => void;
    const asked = ask(() => new Promise<string>((resolve) => (late = resolve)));
    const outcome = asked.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(PATIENCE_MS);
    late("for sent");
    expect(await outcome).toBeInstanceOf(NoContactError);
  });
});

describe("codeOf", () => {
  it("gir koden i en feil fra Firebase", () => {
    expect(codeOf(failure("permission-denied"))).toBe("permission-denied");
    expect(codeOf(failure("storage/unauthorized"))).toBe("storage/unauthorized");
  });

  it("gir unknown for alt som ikke har en kode i tekst", () => {
    for (const error of [new Error("uten kode"), "tekst", null, undefined, 7, { code: 7 }, {}]) {
      expect(codeOf(error)).toBe("unknown");
    }
  });
});

describe("noContact", () => {
  it("gjør en feil om til NoContactError med koden som melding, og tar vare på den opprinnelige", () => {
    const original = failure("unavailable");
    const error = noContact(original);
    expect(error).toBeInstanceOf(NoContactError);
    expect(error.message).toBe("unavailable");
    expect(error.cause).toBe(original);
    expect(logged).not.toHaveBeenCalled();
  });

  it("lar en NoContactError være som den er", () => {
    const already = new NoContactError("timeout");
    expect(noContact(already)).toBe(already);
    expect(logged).not.toHaveBeenCalled();
  });

  it("skriver koden, bare koden, når den tyder på noe annet enn nettet", () => {
    noContact(failure("storage/quota-exceeded"));
    expect(logged).toHaveBeenLastCalledWith("storage/quota-exceeded");
    noContact(failure("failed-precondition"));
    expect(logged).toHaveBeenLastCalledWith("firestore/failed-precondition");
    expect(JSON.stringify(logged.mock.calls)).not.toContain("melding");
  });
});
