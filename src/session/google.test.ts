import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isInAppBrowser, signOutQuietly, startGoogleSignIn, watchUser } from "./google";

/* Firebase er byttet ut. Testene styrer hva innloggingsvinduet ender med, og hva Firebase
   sier om hvem som er logget inn. */
const firebase = vi.hoisted(() => ({
  auth: { name: "auth" },
  providers: [] as { parameters: unknown }[],
  popup: vi.fn(),
  signOut: vi.fn(),
  listeners: [] as { tell: (user: unknown) => void; stopped: boolean }[],
}));

vi.mock("../firebase", () => ({ auth: firebase.auth }));
vi.mock("firebase/auth", () => ({
  GoogleAuthProvider: class {
    parameters: unknown = null;
    constructor() {
      firebase.providers.push(this);
    }
    setCustomParameters(parameters: unknown) {
      this.parameters = parameters;
    }
  },
  signInWithPopup: firebase.popup,
  signOut: firebase.signOut,
  onAuthStateChanged: (_auth: unknown, tell: (user: unknown) => void) => {
    const listener = { tell, stopped: false };
    firebase.listeners.push(listener);
    return () => {
      listener.stopped = true;
    };
  },
}));

function failure(code: string) {
  return Object.assign(new Error("melding som ikke skal skrives noe sted"), { code });
}

let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  firebase.popup.mockReset();
  firebase.signOut.mockReset();
  firebase.listeners.length = 0;
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("startGoogleSignIn", () => {
  it("åpner vinduet med en gang, før noe annet rekker å skje", () => {
    firebase.popup.mockReturnValue(new Promise(() => {}));
    void startGoogleSignIn();
    expect(firebase.popup).toHaveBeenCalledTimes(1);
  });

  it("bruker Google og ber alltid om valg av konto", () => {
    firebase.popup.mockReturnValue(new Promise(() => {}));
    void startGoogleSignIn();
    expect(firebase.providers).toHaveLength(1);
    expect(firebase.popup).toHaveBeenCalledWith(firebase.auth, firebase.providers[0]);
    expect(firebase.providers[0].parameters).toEqual({ prompt: "select_account" });
  });

  it("gir signed-in når innloggingen går gjennom", async () => {
    firebase.popup.mockResolvedValue({ user: {} });
    await expect(startGoogleSignIn()).resolves.toBe("signed-in");
  });

  it("gir interrupted uten å skrive noe når vinduet ble lukket eller stoppet", async () => {
    for (const code of [
      "auth/popup-closed-by-user",
      "auth/cancelled-popup-request",
      "auth/popup-blocked",
      "auth/user-cancelled",
    ]) {
      firebase.popup.mockRejectedValue(failure(code));
      await expect(startGoogleSignIn(), code).resolves.toBe("interrupted");
    }
    expect(logged).not.toHaveBeenCalled();
  });

  it("gir no-contact når nettet svikter", async () => {
    firebase.popup.mockRejectedValue(failure("auth/network-request-failed"));
    await expect(startGoogleSignIn()).resolves.toBe("no-contact");
    expect(logged).not.toHaveBeenCalled();
  });

  it("gir interrupted for alt annet, og skriver koden og bare koden", async () => {
    for (const code of ["auth/unauthorized-domain", "auth/internal-error", "auth/web-storage-unsupported"]) {
      firebase.popup.mockRejectedValue(failure(code));
      await expect(startGoogleSignIn(), code).resolves.toBe("interrupted");
      expect(logged).toHaveBeenLastCalledWith(code);
    }
    firebase.popup.mockRejectedValue(new Error("uten kode"));
    await expect(startGoogleSignIn()).resolves.toBe("interrupted");
    expect(logged).toHaveBeenLastCalledWith("auth/unknown");
  });

  it("tåler at Firebase kaster i stedet for å avvise", async () => {
    firebase.popup.mockImplementation(() => {
      throw failure("auth/argument-error");
    });
    await expect(startGoogleSignIn()).resolves.toBe("interrupted");
  });
});

describe("watchUser", () => {
  it("sier fra med adressen, og med null når ingen er logget inn", () => {
    const seen: unknown[] = [];
    watchUser((user) => seen.push(user));
    firebase.listeners[0].tell({ email: "papasan@example.com", uid: "1", displayName: "Test" });
    firebase.listeners[0].tell(null);
    firebase.listeners[0].tell({ email: null });
    expect(seen).toEqual([{ email: "papasan@example.com" }, null, { email: null }]);
  });

  it("sier aldri fra etter at den er stoppet", () => {
    const callback = vi.fn();
    const stop = watchUser(callback);
    stop();
    expect(firebase.listeners[0].stopped).toBe(true);
    firebase.listeners[0].tell({ email: "papasan@example.com" });
    firebase.listeners[0].tell(null);
    expect(callback).not.toHaveBeenCalled();
  });

  it("holder to lyttere fra hverandre", () => {
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = watchUser(first);
    watchUser(second);
    stopFirst();
    for (const listener of firebase.listeners) listener.tell(null);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("signOutQuietly", () => {
  it("logger ut", async () => {
    firebase.signOut.mockResolvedValue(undefined);
    await expect(signOutQuietly()).resolves.toBeUndefined();
    expect(firebase.signOut).toHaveBeenCalledWith(firebase.auth);
  });

  it("sier ingenting når det ikke går", async () => {
    firebase.signOut.mockRejectedValue(failure("auth/network-request-failed"));
    await expect(signOutQuietly()).resolves.toBeUndefined();
  });
});

describe("isInAppBrowser", () => {
  it("kan hentes herfra", () => {
    expect(isInAppBrowser("Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36")).toBe(true);
  });
});
