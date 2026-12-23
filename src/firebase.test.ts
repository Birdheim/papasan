import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { firebaseConfig, uploadsLive } from "./firebase-config";

/* Firebase er byttet ut. Testene ser bare på hva src/firebase.ts ber om når den lastes:
   hvilket prosjekt, om emulatorene kobles til, og når Storage hentes. */
const sdk = vi.hoisted(() => ({
  initializeApp: vi.fn((config: unknown) => ({ config })),
  connectAuthEmulator: vi.fn(),
  connectFirestoreEmulator: vi.fn(),
  connectStorageEmulator: vi.fn(),
  getStorage: vi.fn((app: unknown) => ({ name: "storage", app })),
  /** Hvor mange ganger koden for Storage er hentet. */
  storageLoads: 0,
  /** Hentingen av koden for Storage feiler. */
  storageBroken: false,
  auth: { name: "auth" },
  db: { name: "db" },
}));

vi.mock("firebase/app", () => ({ initializeApp: sdk.initializeApp }));
vi.mock("firebase/auth", () => ({ getAuth: () => sdk.auth, connectAuthEmulator: sdk.connectAuthEmulator }));
vi.mock("firebase/firestore/lite", () => ({
  getFirestore: () => sdk.db,
  connectFirestoreEmulator: sdk.connectFirestoreEmulator,
  setLogLevel: () => {},
}));

/** Koden for Storage, slik den ser ut neste gang noen henter den. Den hentes med import()
    først når noen spør, så testene kan telle hentingene og la en av dem feile. */
function storageModule(): void {
  vi.doMock("firebase/storage", () => {
    sdk.storageLoads++;
    if (sdk.storageBroken) throw new Error("fikk ikke hentet Storage");
    return { getStorage: sdk.getStorage, connectStorageEmulator: sdk.connectStorageEmulator };
  });
}

/** Laster src/firebase.ts på nytt, slik den ville blitt lastet med disse innstillingene. */
async function load(settings: { dev: boolean; emulators?: string }): Promise<typeof import("./firebase")> {
  vi.resetModules();
  storageModule();
  vi.stubEnv("DEV", settings.dev);
  vi.stubEnv("PROD", !settings.dev);
  vi.stubEnv("VITE_EMULATORS", settings.emulators);
  return import("./firebase");
}

function connectedToEmulators(): boolean {
  return (
    sdk.connectAuthEmulator.mock.calls.length > 0 ||
    sdk.connectFirestoreEmulator.mock.calls.length > 0 ||
    sdk.connectStorageEmulator.mock.calls.length > 0
  );
}

beforeEach(() => {
  sdk.initializeApp.mockClear();
  sdk.connectAuthEmulator.mockClear();
  sdk.connectFirestoreEmulator.mockClear();
  sdk.connectStorageEmulator.mockClear();
  sdk.getStorage.mockClear();
  sdk.storageLoads = 0;
  sdk.storageBroken = false;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("./firebase-config");
  vi.restoreAllMocks();
});

/** Slår på bryteren uploadsLive. */
function uploadsTurnedOn(): void {
  vi.doMock("./firebase-config", () => ({ firebaseConfig, uploadsLive: true }));
}

/** Slår den av, slik den sto før prosjektet hadde Storage. */
function uploadsTurnedOff(): void {
  vi.doMock("./firebase-config", () => ({ firebaseConfig, uploadsLive: false }));
}

/** Lar alt som venter på et svar som allerede er gitt, gå videre. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

describe("src/firebase.ts", () => {
  it("går til emulatorene og liksomprosjektet med npm run dev:emu", async () => {
    await load({ dev: true, emulators: "1" });
    expect(sdk.initializeApp).toHaveBeenCalledTimes(1);
    expect(sdk.initializeApp.mock.calls[0][0]).toMatchObject({ projectId: "demo-papasan" });
    expect(sdk.connectAuthEmulator).toHaveBeenCalledWith(sdk.auth, "http://127.0.0.1:9099", expect.anything());
    expect(sdk.connectFirestoreEmulator).toHaveBeenCalledWith(sdk.db, "127.0.0.1", 8080);
  });

  it("går til det ekte prosjektet under utvikling uten VITE_EMULATORS", async () => {
    for (const emulators of [undefined, "", "0", "true"]) {
      sdk.initializeApp.mockClear();
      await load({ dev: true, emulators });
      expect(sdk.initializeApp, String(emulators)).toHaveBeenCalledExactlyOnceWith(firebaseConfig);
      expect(connectedToEmulators(), String(emulators)).toBe(false);
    }
  });

  it("kobler aldri til emulatorene på den ferdige siden, selv om VITE_EMULATORS er satt", async () => {
    await load({ dev: false, emulators: "1" });
    expect(sdk.initializeApp).toHaveBeenCalledExactlyOnceWith(firebaseConfig);
    expect(connectedToEmulators()).toBe(false);
  });
});

describe("proofsOn", () => {
  it("er alltid på med emulatorene", async () => {
    expect((await load({ dev: true, emulators: "1" })).proofsOn).toBe(true);
  });

  it("følger bryteren uploadsLive ellers, også når VITE_EMULATORS er satt på den ferdige siden", async () => {
    expect((await load({ dev: true })).proofsOn).toBe(uploadsLive);
    expect((await load({ dev: false })).proofsOn).toBe(uploadsLive);
    expect((await load({ dev: false, emulators: "1" })).proofsOn).toBe(uploadsLive);
  });

  it("står på: Storage og reglene er lagt ut", () => {
    expect(uploadsLive).toBe(true);
  });
});

describe("loadStorage", () => {
  it("henter ikke Storage når siden lastes, verken med emulatorene eller uten", async () => {
    for (const settings of [{ dev: true, emulators: "1" }, { dev: true }, { dev: false }]) {
      await load(settings);
      expect(sdk.storageLoads).toBe(0);
      expect(sdk.getStorage).not.toHaveBeenCalled();
    }
  });

  it("henter Storage for samme app første gang noen spør, og bare én gang", async () => {
    const firebase = await load({ dev: false });
    const first = firebase.loadStorage();
    const second = firebase.loadStorage();
    expect(second).toBe(first);
    const kit = await first;
    expect(sdk.storageLoads).toBe(1);
    expect(sdk.getStorage).toHaveBeenCalledExactlyOnceWith(sdk.initializeApp.mock.results[0].value);
    expect(kit.storage).toBe(sdk.getStorage.mock.results[0].value);
    expect(kit.sdk.getStorage).toBe(sdk.getStorage);
    await firebase.loadStorage();
    expect(sdk.storageLoads).toBe(1);
    expect(sdk.getStorage).toHaveBeenCalledTimes(1);
  });

  it("kobler Storage til emulatoren på 127.0.0.1:9199 med npm run dev:emu, én gang", async () => {
    const firebase = await load({ dev: true, emulators: "1" });
    expect(sdk.connectStorageEmulator).not.toHaveBeenCalled();
    const kit = await firebase.loadStorage();
    await firebase.loadStorage();
    expect(sdk.connectStorageEmulator).toHaveBeenCalledExactlyOnceWith(kit.storage, "127.0.0.1", 9199);
  });

  it("gir liksomprosjektet en bøtte, for uten den får ikke Storage noe sted å legge filene", async () => {
    await load({ dev: true, emulators: "1" });
    expect(sdk.initializeApp.mock.calls[0][0]).toMatchObject({ storageBucket: "demo-papasan.firebasestorage.app" });
  });

  it("kobler aldri Storage til emulatoren ellers", async () => {
    for (const settings of [{ dev: true }, { dev: true, emulators: "0" }, { dev: false }, { dev: false, emulators: "1" }]) {
      const firebase = await load(settings);
      await firebase.loadStorage();
      expect(sdk.connectStorageEmulator, JSON.stringify(settings)).not.toHaveBeenCalled();
    }
  });

  it("avvises når Storage ikke lar seg hente, og prøver på nytt neste gang", async () => {
    const firebase = await load({ dev: false });
    sdk.storageBroken = true;
    await expect(firebase.loadStorage()).rejects.toThrow();
    expect(sdk.getStorage).not.toHaveBeenCalled();

    sdk.storageBroken = false;
    storageModule();
    const again = firebase.loadStorage();
    const kit = await again;
    expect(sdk.storageLoads).toBe(2);
    expect(kit.storage).toBe(sdk.getStorage.mock.results[0].value);
    expect(firebase.loadStorage()).toBe(again);
  });
});

describe("preloadStorage", () => {
  it("henter Storage med en gang når bevis er slått på, og bare én gang", async () => {
    uploadsTurnedOn();
    const firebase = await load({ dev: false });
    expect(firebase.proofsOn).toBe(true);
    expect(sdk.storageLoads).toBe(0);

    firebase.preloadStorage();
    firebase.preloadStorage();
    await settle();
    expect(sdk.storageLoads).toBe(1);
    expect(sdk.getStorage).toHaveBeenCalledExactlyOnceWith(sdk.initializeApp.mock.results[0].value);
    expect(sdk.connectStorageEmulator).not.toHaveBeenCalled();

    /* Den som leverer etterpå, får det som alt er hentet. */
    const kit = await firebase.loadStorage();
    expect(kit.storage).toBe(sdk.getStorage.mock.results[0].value);
    expect(sdk.storageLoads).toBe(1);
  });

  it("henter Storage med emulatorene, koblet til emulatoren", async () => {
    const firebase = await load({ dev: true, emulators: "1" });
    firebase.preloadStorage();
    await settle();
    expect(sdk.storageLoads).toBe(1);
    expect(sdk.connectStorageEmulator).toHaveBeenCalledTimes(1);
  });

  it("henter ingenting når bevis er slått av", async () => {
    uploadsTurnedOff();
    for (const settings of [{ dev: true }, { dev: false }, { dev: false, emulators: "1" }]) {
      const firebase = await load(settings);
      expect(firebase.proofsOn, JSON.stringify(settings)).toBe(false);
      firebase.preloadStorage();
      await settle();
      expect(sdk.storageLoads, JSON.stringify(settings)).toBe(0);
      expect(sdk.getStorage, JSON.stringify(settings)).not.toHaveBeenCalled();
    }
  });

  it("sier aldri fra når Storage ikke lar seg hente, og den som trenger det etterpå, får prøve på nytt", async () => {
    const written = [vi.spyOn(console, "error"), vi.spyOn(console, "warn"), vi.spyOn(console, "log")];
    for (const spy of written) spy.mockImplementation(() => {});
    uploadsTurnedOn();
    const firebase = await load({ dev: false });
    sdk.storageBroken = true;

    /* Gir ingenting tilbake som kan avvises. En avvisning ingen tar imot, stopper testene:
       vitest melder den som en feil. */
    expect(firebase.preloadStorage()).toBeUndefined();
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sdk.storageLoads).toBe(1);
    for (const spy of written) expect(spy).not.toHaveBeenCalled();

    sdk.storageBroken = false;
    storageModule();
    const kit = await firebase.loadStorage();
    expect(sdk.storageLoads).toBe(2);
    expect(kit.storage).toBe(sdk.getStorage.mock.results[0].value);
  });
});
