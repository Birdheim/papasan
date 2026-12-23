import { Timestamp } from "firebase/firestore/lite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoContactError } from "../types";
import {
  DeliveryCancelled,
  DeliveryRefused,
  deliver,
  fileUrl,
  loadProofContent,
  removeProof,
  removeTrial,
  shareProof,
  stampProof,
  type DeliveryProgress,
} from "./proof";
import { PATIENCE_MS } from "./server";

/* Firebase er byttet ut. Storage er en liksomtjeneste der testen selv bestemmer hvor langt en
   opplasting er kommet og hvordan den ender, og Firestore husker hva den ble bedt om.
   Slik kan det som ikke lar seg framkalle mot emulatorene, prøves: nett som svikter midtveis,
   AVBRYT akkurat idet beviset skrives, en opplasting som blir hengende, og en fil som dukker
   opp på serveren etter at den er forsøkt slettet. */

type Fields = Record<string, unknown>;

const NOW = { serverens: "tidspunkt" };

const fake = vi.hoisted(() => {
  /** Én opplasting. Testen flytter den fram, fullfører den eller lar den feile. */
  class Task {
    path: string;
    file: File;
    metadata: { contentType?: string };
    cancelled = false;
    /** Henger slik Storage kan: tar imot cancel(), men gir seg aldri. */
    deaf = false;
    private finished = false;
    private observers: ((snapshot: { bytesTransferred: number }) => void)[] = [];
    /** Alle som noen gang har lyttet. */
    private ever: ((snapshot: { bytesTransferred: number }) => void)[] = [];
    private resolve!: () => void;
    private reject!: (error: unknown) => void;
    private settled: Promise<void>;

    constructor(path: string, file: File, metadata: { contentType?: string }) {
      this.path = path;
      this.file = file;
      this.metadata = metadata;
      this.settled = new Promise((resolve, reject) => {
        this.resolve = resolve;
        this.reject = reject;
      });
      this.settled.catch(() => {});
    }
    on(_event: string, observer: (snapshot: { bytesTransferred: number }) => void) {
      this.observers.push(observer);
      this.ever.push(observer);
      return () => {
        this.observers = this.observers.filter((other) => other !== observer);
      };
    }
    get listeners() {
      return this.observers.length;
    }
    then(done: () => void, failed: (error: unknown) => void) {
      return this.settled.then(done, failed);
    }
    cancel() {
      /* Som i Storage: en opplasting som er ferdig, kan ikke avbrytes. */
      if (this.finished) return false;
      this.cancelled = true;
      if (!this.deaf) this.reject(Object.assign(new Error("avbrutt"), { code: "storage/canceled" }));
      return true;
    }
    progress(bytes: number) {
      for (const observer of this.observers) observer({ bytesTransferred: bytes });
    }
    /** En melding som var på vei da vi sluttet å lytte: Storage sender dem litt etterpå. */
    late(bytes: number) {
      for (const observer of this.ever) observer({ bytesTransferred: bytes });
    }
    finish() {
      this.finished = true;
      this.progress(this.file.size);
      this.resolve();
    }
    fail(code: string) {
      this.reject(Object.assign(new Error("melding som ikke skal skrives noe sted"), { code }));
    }
  }

  const state = {
    Task,
    tasks: [] as Task[],
    deleted: [] as string[],
    /** Så mange ganger svarer slettingen av en sti at fila ikke finnes, før den går bra. */
    notFound: new Map<string, number>(),
    /** Hentingen av Storage feiler med denne. */
    loadFails: null as unknown,
    loads: 0,
    storage: { maxUploadRetryTime: 600_000 },
    /** Er opplastingen på? */
    proofsOn: true,
    /** Det Firestore ble bedt om, i rekkefølge. */
    asked: [] as { what: string; path: string; fields?: Record<string, unknown> }[],
    documents: new Map<string, Record<string, unknown>>(),
    /** Det som feiler, med koden det feiler med. Nøkkelen er stien, "commit" for skrivingen
        av beviset, eller "update proofs/02" for bare én slags spørsmål. Koden "aldri" gir et
        spørsmål som aldri får svar. */
    fails: new Map<string, string>(),
    /** Skrivingen av beviset blir hengende til testen slipper den. */
    holdCommit: null as null | { release: () => void; fail: (code: string) => void },
    /** Det som ble skrevet i én omgang, for hver gang. deleted er et dokument som slettes,
        og updated et som må finnes fra før. */
    commits: [] as { path: string; fields: Record<string, unknown>; deleted?: true; updated?: true }[][],
  };
  return state;
});

vi.mock("../firebase", () => ({
  db: {},
  get proofsOn() {
    return fake.proofsOn;
  },
  loadStorage: () => {
    fake.loads++;
    if (fake.loadFails) return Promise.reject(fake.loadFails);
    return Promise.resolve({
      storage: fake.storage,
      sdk: {
        ref: (_storage: unknown, path: string) => ({ path }),
        uploadBytesResumable: (ref: { path: string }, file: File, metadata: { contentType?: string }) => {
          const task = new fake.Task(ref.path, file, metadata);
          fake.tasks.push(task);
          return task;
        },
        deleteObject: (ref: { path: string }) => {
          fake.deleted.push(ref.path);
          const missing = fake.notFound.get(ref.path) ?? 0;
          if (missing > 0) {
            fake.notFound.set(ref.path, missing - 1);
            /* Som i Storage: stien står i meldingen. Den skal ikke skrives noe sted. */
            const message = `melding som ikke skal skrives noe sted: ${ref.path}`;
            return Promise.reject(Object.assign(new Error(message), { code: "storage/object-not-found" }));
          }
          const code = fake.fails.get(ref.path);
          if (code === "aldri") return new Promise<void>(() => {});
          return code ? Promise.reject(Object.assign(new Error("fikk ikke slettet"), { code })) : Promise.resolve();
        },
        getDownloadURL: (ref: { path: string }) => {
          const code = fake.fails.get(ref.path);
          if (code === "aldri") return new Promise<string>(() => {});
          if (code) return Promise.reject(Object.assign(new Error("feil"), { code }));
          return Promise.resolve(`https://filer.invalid/${ref.path}?token=t`);
        },
      },
    });
  },
}));

vi.mock("firebase/firestore/lite", async (original) => {
  function failing(what: string, path = ""): Promise<never> | null {
    const code = fake.fails.get(`${what} ${path}`.trim()) ?? fake.fails.get(path);
    return code ? Promise.reject(Object.assign(new Error("melding som ikke skal skrives noe sted"), { code })) : null;
  }
  return {
    Timestamp: (await original<typeof import("firebase/firestore/lite")>()).Timestamp,
    serverTimestamp: () => NOW,
    doc: (_db: unknown, collection: string, id: string) => ({ path: `${collection}/${id}` }),
    getDoc: (ref: { path: string }) => {
      fake.asked.push({ what: "get", path: ref.path });
      return failing("get", ref.path) ?? Promise.resolve({ data: () => fake.documents.get(ref.path) });
    },
    setDoc: (ref: { path: string }, fields: Record<string, unknown>) => {
      fake.asked.push({ what: "set", path: ref.path, fields });
      return failing("set", ref.path) ?? Promise.resolve();
    },
    updateDoc: (ref: { path: string }, fields: Record<string, unknown>) => {
      fake.asked.push({ what: "update", path: ref.path, fields });
      return failing("update", ref.path) ?? Promise.resolve();
    },
    writeBatch: () => {
      const writes: { path: string; fields: Record<string, unknown>; deleted?: true; updated?: true }[] = [];
      return {
        set: (ref: { path: string }, fields: Record<string, unknown>) => writes.push({ path: ref.path, fields }),
        update: (ref: { path: string }, fields: Record<string, unknown>) =>
          writes.push({ path: ref.path, fields, updated: true }),
        delete: (ref: { path: string }) => writes.push({ path: ref.path, fields: {}, deleted: true }),
        commit: () => {
          fake.commits.push(writes);
          const failed = failing("commit");
          if (failed) return failed;
          if (!fake.holdCommit) return Promise.resolve();
          return new Promise<void>((resolve, reject) => {
            fake.holdCommit = {
              release: resolve,
              fail: (code) => reject(Object.assign(new Error("feil"), { code })),
            };
          });
        },
      };
    },
  };
});

/* Et filnavn og en tekst som aldri skal dukke opp i en sti eller i konsollen. */
const NAME = "FILNAVN-SOM-IKKE-SKAL-VISES";
const TEXT = "TEKST-SOM-IKKE-SKAL-VISES";

const THUMB_BEFORE = "data:image/jpeg;base64,/9j/FFFF";
const THUMB_NEW = "data:image/jpeg;base64,/9j/NNNN";

function file(size: number, type = "image/png"): File {
  return new File([new Uint8Array(size)], `${NAME}.png`, { type });
}

/** Lar alt som venter på et svar som allerede er gitt, gå videre. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** Utfallet av en levering, uten at testen stopper på en avvisning. */
function outcome(done: Promise<void>): Promise<unknown> {
  return done.then(
    () => "levert",
    (error: unknown) => error,
  );
}

let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  fake.tasks = [];
  fake.deleted = [];
  fake.notFound = new Map();
  fake.loadFails = null;
  fake.loads = 0;
  fake.storage = { maxUploadRetryTime: 600_000 };
  fake.asked = [];
  fake.documents = new Map();
  fake.fails = new Map();
  fake.holdCommit = null;
  fake.commits = [];
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/* Tidene i src/data/proof.ts: så lenge kan en fil stå stille, så lenge ventes det før en fil
   som ikke fantes, prøves slettet igjen, og så lenge venter en levering på det lille bildet. */
const STILL_MS = 150_000;
const TIDY_AGAIN_MS = [5_000, 30_000];
const THUMB_WAIT_MS = 4_000;

/** Siden, slik leveringen ser den: om den er framme, og hvem som vil vite når det endrer seg. */
function page(state: "visible" | "hidden" = "visible") {
  const listeners = new Set<() => void>();
  const document = {
    visibilityState: state,
    addEventListener: (event: string, listener: () => void) => {
      if (event === "visibilitychange") listeners.add(listener);
    },
    removeEventListener: (_event: string, listener: () => void) => {
      listeners.delete(listener);
    },
  };
  vi.stubGlobal("document", document);
  return {
    listeners,
    turn(to: "visible" | "hidden") {
      document.visibilityState = to;
      for (const listener of [...listeners]) listener();
    },
  };
}

/** Alt som er skrevet i konsollen, uansett hvor. */
function consoles() {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  return () => [...logged.mock.calls, ...log.mock.calls, ...warn.mock.calls];
}

describe("deliver", () => {
  it("laster opp én fil om gangen, til proof/{måned}/{tilfeldig navn}, med typen fra fila", async () => {
    const delivery = deliver(3, { files: [file(100, "image/jpeg"), file(200, "video/mp4")], text: TEXT, shared: false }, () => {});
    await settle();
    expect(fake.tasks).toHaveLength(1);
    expect(fake.tasks[0].metadata).toEqual({ contentType: "image/jpeg" });
    fake.tasks[0].finish();
    await settle();
    expect(fake.tasks).toHaveLength(2);
    expect(fake.tasks[1].metadata).toEqual({ contentType: "video/mp4" });
    fake.tasks[1].finish();
    await delivery.done;

    const paths = fake.tasks.map((task) => task.path);
    for (const path of paths) expect(path).toMatch(/^proof\/03\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(new Set(paths).size).toBe(2);
    expect(paths.join()).not.toContain(NAME);
  });

  it("skriver innholdet og leveringen i én omgang, først når alle filene er oppe", async () => {
    const delivery = deliver(1, { files: [file(100), file(200, "video/mp4")], text: TEXT, shared: true }, () => {});
    await settle();
    fake.tasks[0].finish();
    await settle();
    expect(fake.commits).toHaveLength(0);
    fake.tasks[1].finish();
    await delivery.done;

    expect(fake.commits).toHaveLength(1);
    expect(fake.commits[0]).toEqual([
      {
        path: "proofContents/01",
        fields: {
          text: TEXT,
          files: [
            { path: fake.tasks[0].path, type: "image/png", size: 100 },
            { path: fake.tasks[1].path, type: "video/mp4", size: 200 },
          ],
          /* Under Node er det ikke noe lerret å tegne på, så det lille bildet er tomt. */
          thumb: "",
        },
      },
      { path: "proofs/01", fields: { deliveredAt: NOW, shared: true } },
    ]);
    expect(fake.deleted).toEqual([]);
  });

  it("melder framdrift som summen over alle filene, fra null til alt", async () => {
    const seen: DeliveryProgress[] = [];
    const delivery = deliver(1, { files: [file(100), file(300)], text: "", shared: false }, (progress) => seen.push({ ...progress }));
    expect(seen).toEqual([{ sent: 0, total: 400 }]);
    await settle();
    fake.tasks[0].progress(40);
    fake.tasks[0].finish();
    await settle();
    fake.tasks[1].progress(150);
    fake.tasks[1].finish();
    await delivery.done;

    expect(seen.map((progress) => progress.sent)).toEqual([0, 40, 100, 100, 250, 400, 400]);
    expect(seen.every((progress) => progress.total === 400)).toBe(true);
  });

  it("lar aldri framdriften gå bakover eller over totalen", async () => {
    const seen: number[] = [];
    const delivery = deliver(1, { files: [file(100)], text: "", shared: false }, (progress) => seen.push(progress.sent));
    await settle();
    fake.tasks[0].progress(60);
    /* Etter et brudd teller Storage om igjen fra det serveren har fått. */
    fake.tasks[0].progress(20);
    fake.tasks[0].progress(500);
    fake.tasks[0].finish();
    await delivery.done;
    expect(seen).toEqual([0, 60, 60, 100, 100, 100]);
  });

  it("gir seg etter to minutter når en opplasting har stoppet opp", async () => {
    const delivery = deliver(1, { files: [file(100)], text: "", shared: false }, () => {});
    await settle();
    expect(fake.storage.maxUploadRetryTime).toBe(120_000);
    fake.tasks[0].finish();
    await delivery.done;
  });

  it("AVBRYT midt i en fil: stopper opplastingen, avvises med DeliveryCancelled og sletter det som kom opp", async () => {
    const seen: number[] = [];
    const delivery = deliver(1, { files: [file(100), file(200), file(300)], text: TEXT, shared: false }, (progress) =>
      seen.push(progress.sent),
    );
    await settle();
    fake.tasks[0].finish();
    await settle();
    fake.tasks[1].progress(50);
    delivery.cancel();

    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryCancelled);
    expect(fake.tasks[1].cancelled).toBe(true);
    expect(fake.tasks).toHaveLength(2);
    expect(fake.commits).toHaveLength(0);
    await settle();
    expect(fake.deleted).toEqual([fake.tasks[0].path, fake.tasks[1].path]);
    /* Ingen meldinger om framdrift etter AVBRYT. */
    expect(seen).toEqual([0, 100, 100, 150]);
  });

  it("AVBRYT mellom to filer: neste fil begynner ikke, og den første slettes", async () => {
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, (progress) => {
      if (progress.sent === 100) delivery.cancel();
    });
    await settle();
    fake.tasks[0].finish();
    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryCancelled);
    await settle();
    expect(fake.tasks).toHaveLength(1);
    expect(fake.commits).toHaveLength(0);
    expect(fake.deleted).toEqual([fake.tasks[0].path]);
  });

  it("AVBRYT idet den siste fila er oppe: beviset skrives ikke, og filene slettes", async () => {
    /* Alt er meldt som sendt to ganger: først av Storage, så idet fila regnes som ferdig.
       Det siste er rett før beviset skrives. */
    for (const when of [1, 2]) {
      fake.tasks = [];
      fake.deleted = [];
      let full = 0;
      const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, (progress) => {
        if (progress.sent === progress.total && ++full === when) delivery.cancel();
      });
      await settle();
      fake.tasks[0].finish();
      await settle();
      fake.tasks[1].finish();
      expect(await outcome(delivery.done), String(when)).toBeInstanceOf(DeliveryCancelled);
      await settle();
      expect(full, String(when)).toBe(when);
      expect(fake.commits, String(when)).toHaveLength(0);
      expect(fake.deleted, String(when)).toEqual([fake.tasks[0].path, fake.tasks[1].path]);
    }
  });

  it("en melding om framdrift som var på vei da han trykket AVBRYT, teller ikke", async () => {
    vi.useFakeTimers();
    const seen: number[] = [];
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, (progress) => seen.push(progress.sent));
    await vi.advanceTimersByTimeAsync(0);
    fake.tasks[0].progress(40);
    delivery.cancel();
    /* Leveringen har ikke rukket å slutte å lytte ennå. */
    expect(fake.tasks[0].listeners).toBe(1);
    fake.tasks[0].progress(60);
    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryCancelled);
    fake.tasks[0].late(70);
    await settle();
    expect(seen).toEqual([0, 40]);
    expect(fake.tasks[0].listeners).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("AVBRYT mens Storage hentes, og hentingen feiler: DeliveryCancelled, for det var det han ba om", async () => {
    fake.loadFails = new TypeError("Failed to fetch dynamically imported module");
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
    delivery.cancel();
    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryCancelled);
    expect(fake.tasks).toHaveLength(0);
    expect(logged).not.toHaveBeenCalled();
  });

  it("AVBRYT før Storage er hentet: ingenting lastes opp", async () => {
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
    delivery.cancel();
    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryCancelled);
    expect(fake.tasks).toHaveLength(0);
    expect(fake.deleted).toEqual([]);
  });

  it("AVBRYT mens beviset skrives, kommer for sent: leveringen fullføres, og ingenting slettes", async () => {
    fake.holdCommit = { release: () => {}, fail: () => {} };
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
    await settle();
    fake.tasks[0].finish();
    await settle();
    expect(fake.commits).toHaveLength(1);

    delivery.cancel();
    fake.holdCommit.release();
    expect(await outcome(delivery.done)).toBe("levert");
    await settle();
    expect(fake.deleted).toEqual([]);
  });

  it("AVBRYT mens beviset skrives, og så svikter nettet: NoContactError, og filene får ligge", async () => {
    /* Beviset kan ha kommet fram. Da må AVBRYT ikke få filene slettet. */
    fake.holdCommit = { release: () => {}, fail: () => {} };
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
    await settle();
    fake.tasks[0].finish();
    await settle();
    expect(fake.commits).toHaveLength(1);

    delivery.cancel();
    fake.holdCommit.fail("unknown");
    expect(await outcome(delivery.done)).toBeInstanceOf(NoContactError);
    await settle();
    expect(fake.deleted).toEqual([]);
  });

  it("nettet svikter midt i en fil: avvises med NoContactError og sletter det som kom opp", async () => {
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, () => {});
    await settle();
    fake.tasks[0].finish();
    await settle();
    fake.tasks[1].fail("storage/retry-limit-exceeded");

    expect(await outcome(delivery.done)).toBeInstanceOf(NoContactError);
    await settle();
    expect(fake.commits).toHaveLength(0);
    expect(fake.deleted).toEqual([fake.tasks[0].path, fake.tasks[1].path]);
    expect(logged).not.toHaveBeenCalled();
  });

  it("opprydningen sier aldri fra, heller ikke når den ikke får slettet", async () => {
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, () => {});
    await settle();
    fake.fails.set(fake.tasks[0].path, "storage/retry-limit-exceeded");
    fake.tasks[0].finish();
    await settle();
    fake.tasks[1].fail("storage/retry-limit-exceeded");
    expect(await outcome(delivery.done)).toBeInstanceOf(NoContactError);
    await settle();
    expect(fake.deleted).toHaveLength(2);
    expect(logged).not.toHaveBeenCalled();
  });

  it("et nytt forsøk begynner fra null, med nye navn", async () => {
    const input = { files: [file(100)], text: TEXT, shared: false };
    const first = deliver(1, input, () => {});
    await settle();
    fake.tasks[0].fail("storage/retry-limit-exceeded");
    await outcome(first.done);

    const seen: number[] = [];
    const second = deliver(1, input, (progress) => seen.push(progress.sent));
    await settle();
    fake.tasks[1].finish();
    await second.done;
    expect(seen[0]).toBe(0);
    expect(fake.tasks[1].path).not.toBe(fake.tasks[0].path);
    expect(fake.commits).toHaveLength(1);
  });

  it("Storage nekter (storage/unauthorized): avvises med DeliveryRefused og rydder", async () => {
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, () => {});
    await settle();
    fake.tasks[0].finish();
    await settle();
    fake.tasks[1].fail("storage/unauthorized");
    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryRefused);
    await settle();
    expect(fake.commits).toHaveLength(0);
    expect(fake.deleted).toEqual([fake.tasks[0].path, fake.tasks[1].path]);
    expect(logged).not.toHaveBeenCalled();
  });

  it("Firestore nekter (permission-denied): avvises med DeliveryRefused og rydder", async () => {
    fake.fails.set("commit", "permission-denied");
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
    await settle();
    fake.tasks[0].finish();
    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryRefused);
    await settle();
    expect(fake.deleted).toEqual([fake.tasks[0].path]);
  });

  it("nettet svikter mens beviset skrives: NoContactError, og filene får ligge", async () => {
    /* Da vet vi ikke om beviset kom fram. Slettet vi filene, kunne et bevis stått uten bilder. */
    fake.fails.set("commit", "unknown");
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
    await settle();
    fake.tasks[0].finish();
    expect(await outcome(delivery.done)).toBeInstanceOf(NoContactError);
    await settle();
    expect(fake.deleted).toEqual([]);
  });

  it("skrivingen av beviset får aldri svar: NoContactError etter fristen, og filene får ligge", async () => {
    vi.useFakeTimers();
    fake.holdCommit = { release: () => {}, fail: () => {} };
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
    const ended = outcome(delivery.done);
    await vi.advanceTimersByTimeAsync(0);
    fake.tasks[0].finish();
    await vi.advanceTimersByTimeAsync(PATIENCE_MS);
    expect(await ended).toBeInstanceOf(NoContactError);
    expect(fake.deleted).toEqual([]);
  });

  it("Storage lar seg ikke hente: NoContactError, og ingenting å rydde", async () => {
    fake.loadFails = new TypeError("Failed to fetch dynamically imported module");
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
    expect(await outcome(delivery.done)).toBeInstanceOf(NoContactError);
    expect(fake.tasks).toHaveLength(0);
    expect(fake.deleted).toEqual([]);
    expect(logged).not.toHaveBeenCalled();
  });

  it("en feil som ikke er nettet: NoContactError, og koden, bare koden, skrives", async () => {
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
    await settle();
    fake.tasks[0].fail("storage/quota-exceeded");
    expect(await outcome(delivery.done)).toBeInstanceOf(NoContactError);
    expect(logged.mock.calls).toEqual([["storage/quota-exceeded"]]);
  });

  it("nekter uten å spørre serveren når det er ingen filer, over tjue filer eller over 2000 tegn", async () => {
    const onProgress = vi.fn();
    const twentyOne = Array.from({ length: 21 }, () => file(1));
    expect(await outcome(deliver(1, { files: [], text: "", shared: false }, onProgress).done)).toBeInstanceOf(DeliveryRefused);
    expect(await outcome(deliver(1, { files: twentyOne, text: "", shared: false }, onProgress).done)).toBeInstanceOf(DeliveryRefused);
    expect(await outcome(deliver(1, { files: [file(1)], text: "a".repeat(2001), shared: false }, onProgress).done)).toBeInstanceOf(
      DeliveryRefused,
    );
    expect(fake.loads).toBe(0);
    expect(onProgress).not.toHaveBeenCalled();
  });

  it("tar tjue filer og 2000 tegn", async () => {
    const twenty = Array.from({ length: 20 }, () => file(1));
    const delivery = deliver(12, { files: twenty, text: "a".repeat(2000), shared: false }, () => {});
    for (let i = 0; i < 20; i++) {
      await settle();
      fake.tasks[i].finish();
    }
    await delivery.done;
    expect(fake.commits[0][0].path).toBe("proofContents/12");
    expect(fake.commits[0][0].fields.files).toHaveLength(20);
  });

  it("skriver aldri filnavn eller tekst i konsollen", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const code of ["storage/unauthorized", "storage/quota-exceeded", "storage/retry-limit-exceeded", "storage/unknown"]) {
      const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
      await settle();
      fake.tasks.at(-1)!.fail(code);
      await outcome(delivery.done);
    }
    const written = JSON.stringify([logged.mock.calls, log.mock.calls, warn.mock.calls]);
    expect(written).not.toContain(NAME);
    expect(written).not.toContain(TEXT);
    expect(written).not.toContain("proof/");
    expect(written).not.toContain("melding");
  });
});

describe("deliver: det lille bildet", () => {
  /* Bildet lages av makeThumb (thumbOf i src/lib/thumb.ts). Her er den byttet ut, så testen
     bestemmer hva den gir, og når. */
  const THUMB = `data:image/jpeg;base64,/9j/${"A".repeat(400)}==`;

  /** Det som ble skrevet i proofContents. */
  const written = () => fake.commits[0][0].fields;

  /** En lesing av bildet som blir hengende til testen slipper den. */
  function slow() {
    let release!: (thumb: string) => void;
    let fail!: (error: unknown) => void;
    const made = new Promise<string>((resolve, reject) => {
      release = resolve;
      fail = reject;
    });
    const maker = vi.fn((_files: readonly File[]) => made);
    return { maker, release, fail };
  }

  it("skriver bildet sammen med teksten og filene", async () => {
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: true }, () => {}, async () => THUMB);
    await settle();
    fake.tasks[0].finish();
    await delivery.done;
    expect(fake.commits).toHaveLength(1);
    expect(fake.commits[0]).toEqual([
      {
        path: "proofContents/01",
        fields: { text: TEXT, files: [{ path: fake.tasks[0].path, type: "image/png", size: 100 }], thumb: THUMB },
      },
      { path: "proofs/01", fields: { deliveredAt: NOW, shared: true } },
    ]);
  });

  it("lager bildet én gang, av filene slik de ble levert", async () => {
    const maker = vi.fn(async (_files: readonly File[]) => THUMB);
    const files = [file(100, "video/mp4"), file(200, "image/jpeg"), file(300)];
    const delivery = deliver(1, { files, text: TEXT, shared: false }, () => {}, maker);
    await settle();
    for (const _ of files) {
      fake.tasks.at(-1)!.finish();
      await settle();
    }
    await delivery.done;
    expect(maker).toHaveBeenCalledTimes(1);
    expect(maker.mock.calls[0][0]).toEqual(files);
    expect(maker.mock.calls[0][0][1]).toBe(files[1]);
  });

  it("lager bildet mens filene lastes opp, ikke etterpå", async () => {
    const maker = vi.fn(async (_files: readonly File[]) => THUMB);
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, () => {}, maker);
    /* Ikke før Storage er hentet: da kan han fortsatt angre uten at noe er gjort. */
    expect(maker).not.toHaveBeenCalled();
    await settle();
    expect(fake.tasks).toHaveLength(1);
    expect(maker).toHaveBeenCalledTimes(1);
    fake.tasks[0].finish();
    await settle();
    fake.tasks[1].finish();
    await delivery.done;
    expect(maker).toHaveBeenCalledTimes(1);
  });

  it("venter ikke på bildet for å laste opp: filene går sin gang mens det lages", async () => {
    const { maker, release } = slow();
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, () => {}, maker);
    await settle();
    fake.tasks[0].finish();
    await settle();
    expect(fake.tasks).toHaveLength(2);
    fake.tasks[1].finish();
    await settle();
    /* Alt er oppe. Nå ventes det bare på bildet. */
    expect(fake.commits).toHaveLength(0);
    release(THUMB);
    await delivery.done;
    expect(written().thumb).toBe(THUMB);
    expect(fake.deleted).toEqual([]);
  });

  it("rører ikke framdriften: tallene er de samme med og uten bilde", async () => {
    async function numbers(maker?: (files: readonly File[]) => Promise<string>) {
      fake.tasks = [];
      const seen: DeliveryProgress[] = [];
      const input = { files: [file(100), file(300)], text: "", shared: false };
      const delivery = deliver(1, input, (progress) => seen.push({ ...progress }), maker);
      await settle();
      fake.tasks[0].progress(40);
      fake.tasks[0].finish();
      await settle();
      fake.tasks[1].progress(150);
      fake.tasks[1].finish();
      await delivery.done;
      return seen;
    }
    const without = await numbers();
    expect(without.map((progress) => progress.sent)).toEqual([0, 40, 100, 100, 250, 400, 400]);
    expect(await numbers(async () => THUMB)).toEqual(without);
    expect(await numbers(async () => "")).toEqual(without);
    expect(await numbers(() => Promise.reject(new Error("kan ikke lese fila")))).toEqual(without);
  });

  it("leverer med tomt bilde når det ikke lot seg lage", async () => {
    const delivery = deliver(1, { files: [file(100, "video/mp4")], text: TEXT, shared: false }, () => {}, async () => "");
    await settle();
    fake.tasks[0].finish();
    expect(await outcome(delivery.done)).toBe("levert");
    expect(written().thumb).toBe("");
  });

  it("leverer med tomt bilde når lagingen feiler, og sier ingenting om det", async () => {
    const said = consoles();
    const makers: ((files: readonly File[]) => Promise<string>)[] = [
      () => Promise.reject(new Error(NAME)),
      () => {
        throw new Error(NAME);
      },
      /* En feil som ville blitt lest som et nei fra Storage om den slapp ut. */
      () => Promise.reject(Object.assign(new Error(NAME), { code: "storage/unauthorized" })),
    ];
    for (const maker of makers) {
      fake.tasks = [];
      fake.commits = [];
      const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, maker);
      await settle();
      fake.tasks[0].finish();
      expect(await outcome(delivery.done)).toBe("levert");
      expect(written().thumb).toBe("");
      expect(fake.deleted).toEqual([]);
    }
    /* En avvisning ingen tok imot, ville felt hele kjøringen. Den får tid til å vise seg. */
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(said()).toEqual([]);
  });

  it("skriver aldri noe annet enn et bilde reglene tar imot: alt annet blir tomt, og beviset leveres", async () => {
    const start = "data:image/jpeg;base64,/9j/";
    const others: unknown[] = [
      start + "A".repeat(30_001 - start.length),
      "data:text/html;base64,PHNjcmlwdD4=",
      "data:image/svg+xml;base64,PHN2Zz4=",
      "data:image/png;base64,iVBORw0KGgo=",
      "javascript:alert(1)",
      "https://example.com/bilde.jpg",
      `${THUMB}\n`,
      undefined,
      null,
      7,
      { thumb: THUMB },
    ];
    for (const bad of others) {
      fake.tasks = [];
      fake.commits = [];
      const maker = async () => bad as string;
      const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, maker);
      await settle();
      fake.tasks[0].finish();
      expect(await outcome(delivery.done), String(bad).slice(0, 30)).toBe("levert");
      expect(written().thumb, String(bad).slice(0, 30)).toBe("");
    }
  });

  it("tar bildet på akkurat 30 000 tegn", async () => {
    const start = "data:image/jpeg;base64,/9j/";
    const longest = start + "A".repeat(30_000 - start.length);
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, async () => longest);
    await settle();
    fake.tasks[0].finish();
    await delivery.done;
    expect(written().thumb).toBe(longest);
  });

  it("AVBRYT mens det ventes på bildet: DeliveryCancelled, beviset skrives ikke, og filene slettes", async () => {
    const { maker, release } = slow();
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, () => {}, maker);
    await settle();
    fake.tasks[0].finish();
    await settle();
    fake.tasks[1].finish();
    await settle();
    expect(fake.commits).toHaveLength(0);

    delivery.cancel();
    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryCancelled);
    await settle();
    expect(fake.commits).toHaveLength(0);
    expect(fake.deleted).toEqual([fake.tasks[0].path, fake.tasks[1].path]);

    /* Bildet som kommer etterpå, fører ikke til noe. */
    release(THUMB);
    await settle();
    expect(fake.commits).toHaveLength(0);
  });

  it("AVBRYT idet bildet er ferdig: så lenge beviset ikke er sendt, skrives det ikke", async () => {
    /* Bildet er ferdig, og AVBRYT kommer ett og ett øyeblikk senere, helt til beviset er sendt.
       Det er aldri noe imellom: enten er det avbrutt og ryddet, eller så er det levert. */
    let cancelled = 0;
    let delivered = 0;
    for (let ticks = 0; ticks < 16; ticks++) {
      fake.tasks = [];
      fake.commits = [];
      fake.deleted = [];
      const { maker, release } = slow();
      const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, maker);
      await settle();
      fake.tasks[0].finish();
      await settle();
      release(THUMB);
      for (let i = 0; i < ticks; i++) await Promise.resolve();
      const sent = fake.commits.length === 1;
      delivery.cancel();
      const result = await outcome(delivery.done);
      await settle();
      if (sent) {
        expect(result, String(ticks)).toBe("levert");
        expect(fake.deleted, String(ticks)).toEqual([]);
        delivered++;
      } else {
        expect(result, String(ticks)).toBeInstanceOf(DeliveryCancelled);
        expect(fake.commits, String(ticks)).toHaveLength(0);
        expect(fake.deleted, String(ticks)).toEqual([fake.tasks[0].path]);
        cancelled++;
      }
    }
    expect(cancelled).toBeGreaterThan(0);
    expect(delivered).toBeGreaterThan(0);
  });

  it("AVBRYT midt i en fil er som før, også mens bildet lages", async () => {
    const { maker, fail } = slow();
    const seen: number[] = [];
    const input = { files: [file(100), file(200), file(300)], text: TEXT, shared: false };
    const delivery = deliver(1, input, (progress) => seen.push(progress.sent), maker);
    await settle();
    fake.tasks[0].finish();
    await settle();
    fake.tasks[1].progress(50);
    delivery.cancel();

    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryCancelled);
    expect(fake.tasks[1].cancelled).toBe(true);
    expect(fake.tasks).toHaveLength(2);
    await settle();
    expect(fake.commits).toHaveLength(0);
    expect(fake.deleted).toEqual([fake.tasks[0].path, fake.tasks[1].path]);
    expect(seen).toEqual([0, 100, 100, 150]);

    /* At lagingen feiler etterpå, merkes ikke. */
    fail(new Error("for sent"));
    await settle();
    expect(logged).not.toHaveBeenCalled();
  });

  it("AVBRYT før Storage er hentet: bildet lages ikke", async () => {
    const maker = vi.fn(async (_files: readonly File[]) => THUMB);
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, maker);
    delivery.cancel();
    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryCancelled);
    await settle();
    expect(maker).not.toHaveBeenCalled();
    expect(fake.tasks).toHaveLength(0);
  });

  it("lager ikke noe bilde for en levering som nektes uten å spørre serveren, eller når Storage ikke lar seg hente", async () => {
    const maker = vi.fn(async (_files: readonly File[]) => THUMB);
    const many = Array.from({ length: 21 }, () => file(1));
    expect(await outcome(deliver(1, { files: [], text: "", shared: false }, () => {}, maker).done)).toBeInstanceOf(DeliveryRefused);
    expect(await outcome(deliver(1, { files: many, text: "", shared: false }, () => {}, maker).done)).toBeInstanceOf(DeliveryRefused);
    const long = { files: [file(1)], text: "a".repeat(2001), shared: false };
    expect(await outcome(deliver(1, long, () => {}, maker).done)).toBeInstanceOf(DeliveryRefused);

    fake.loadFails = new TypeError("Failed to fetch dynamically imported module");
    expect(await outcome(deliver(1, { files: [file(1)], text: "", shared: false }, () => {}, maker).done)).toBeInstanceOf(NoContactError);
    expect(maker).not.toHaveBeenCalled();
  });

  it("nettet svikter midt i en fil: som før, og bildet som var laget, skrives ingen steder", async () => {
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, () => {}, async () => THUMB);
    await settle();
    fake.tasks[0].finish();
    await settle();
    fake.tasks[1].fail("storage/retry-limit-exceeded");
    expect(await outcome(delivery.done)).toBeInstanceOf(NoContactError);
    await settle();
    expect(fake.commits).toHaveLength(0);
    expect(fake.deleted).toEqual([fake.tasks[0].path, fake.tasks[1].path]);
  });

  it("serveren nekter beviset: DeliveryRefused og opprydning, som før", async () => {
    fake.fails.set("commit", "permission-denied");
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, async () => THUMB);
    await settle();
    fake.tasks[0].finish();
    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryRefused);
    await settle();
    expect(fake.deleted).toEqual([fake.tasks[0].path]);
  });

  it("venter på bildet til fire sekunder etter at det ble begynt på, og leverer så uten", async () => {
    vi.useFakeTimers();
    page();
    const { maker, release } = slow();
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, maker);
    const ended = vi.fn();
    void outcome(delivery.done).then(ended);
    await vi.advanceTimersByTimeAsync(0);
    expect(maker).toHaveBeenCalledTimes(1);

    /* Fila er oppe etter ett sekund. Fra da ventes det bare på bildet: klokka som passer på
       en fil som står stille, er stoppet, og den eneste som går, er fristen for bildet. */
    await vi.advanceTimersByTimeAsync(1000);
    fake.tasks[0].finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.commits).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(THUMB_WAIT_MS - 1000 - 1);
    expect(fake.commits).toHaveLength(0);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toHaveBeenCalledExactlyOnceWith("levert");
    expect(written().thumb).toBe("");
    expect(fake.deleted).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);

    /* Bildet som kommer etterpå, fører ikke til noe. */
    release(THUMB);
    await vi.advanceTimersByTimeAsync(10 * STILL_MS);
    expect(fake.commits).toHaveLength(1);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("et bilde som kommer rett før fristen, er med, og da er klokka stoppet", async () => {
    vi.useFakeTimers();
    const { maker, release } = slow();
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, maker);
    const ended = vi.fn();
    void outcome(delivery.done).then(ended);
    await vi.advanceTimersByTimeAsync(0);
    fake.tasks[0].finish();
    await vi.advanceTimersByTimeAsync(THUMB_WAIT_MS - 1);
    expect(ended).not.toHaveBeenCalled();

    release(THUMB);
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalledExactlyOnceWith("levert");
    expect(written().thumb).toBe(THUMB);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("tok opplastingen lengre tid enn fristen, ventes det ikke på bildet i det hele tatt", async () => {
    vi.useFakeTimers();
    const { maker } = slow();
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, maker);
    const ended = vi.fn();
    void outcome(delivery.done).then(ended);
    await vi.advanceTimersByTimeAsync(THUMB_WAIT_MS + 6000);
    expect(ended).not.toHaveBeenCalled();

    fake.tasks[0].finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalledExactlyOnceWith("levert");
    expect(written().thumb).toBe("");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("et bilde som ble ferdig etter fristen, men før filene var oppe, er med: ingenting ventet på det", async () => {
    vi.useFakeTimers();
    const { maker, release } = slow();
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, () => {}, maker);
    await vi.advanceTimersByTimeAsync(THUMB_WAIT_MS + 500);
    release(THUMB);
    fake.tasks[0].finish();
    await vi.advanceTimersByTimeAsync(55_000);
    fake.tasks[1].finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(await outcome(delivery.done)).toBe("levert");
    expect(written().thumb).toBe(THUMB);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("AVBRYT mens det ventes på bildet stopper klokka: ingenting skrives når fristen er ute", async () => {
    vi.useFakeTimers();
    const { maker } = slow();
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, maker);
    const ended = vi.fn();
    void outcome(delivery.done).then(ended);
    await vi.advanceTimersByTimeAsync(0);
    fake.tasks[0].finish();
    await vi.advanceTimersByTimeAsync(2000);
    expect(ended).not.toHaveBeenCalled();

    delivery.cancel();
    await vi.advanceTimersByTimeAsync(0);
    expect(ended.mock.calls[0][0]).toBeInstanceOf(DeliveryCancelled);
    expect(fake.deleted).toEqual([fake.tasks[0].path]);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10 * THUMB_WAIT_MS);
    expect(fake.commits).toHaveLength(0);
  });

  describe("uten makeThumb: leveringen lager bildet selv, med thumbOf i src/lib/thumb.ts", () => {
    /** Nettleseren slik thumbOf ser den: en createImageBitmap som svarer når testen sier fra,
        og et liksom-lerret som gir THUMB. Siden er framme hele tiden. Det viser at leveringen
        er koblet til thumbOf, ikke at en nettleser tegner riktig. */
    function browser() {
      const state = { canvases: 0, drawn: [] as unknown[] };
      vi.stubGlobal("document", {
        visibilityState: "visible",
        addEventListener: () => {},
        removeEventListener: () => {},
        createElement: () => {
          state.canvases++;
          return {
            width: 0,
            height: 0,
            getContext: () => ({ drawImage: (source: unknown) => state.drawn.push(source) }),
            toDataURL: () => THUMB,
          };
        },
      });
      const bitmap = { width: 4000, height: 3000, close: vi.fn() };
      let release!: () => void;
      const read = new Promise<typeof bitmap>((resolve) => {
        release = () => resolve(bitmap);
      });
      const create = vi.fn((_file: Blob, _options?: ImageBitmapOptions) => read);
      vi.stubGlobal("createImageBitmap", create);
      return { state, bitmap, create, release };
    }

    it("leser det første bildet, tegner det og skriver det sammen med beviset", async () => {
      const { state, bitmap, create, release } = browser();
      release();
      const image = file(200, "image/jpeg");
      const delivery = deliver(1, { files: [file(100, "video/mp4"), image, file(300)], text: TEXT, shared: false }, () => {});
      await settle();
      for (let i = 0; i < 3; i++) {
        fake.tasks.at(-1)!.finish();
        await settle();
      }
      await delivery.done;

      expect(written().thumb).toBe(THUMB);
      expect(create).toHaveBeenCalledExactlyOnceWith(image, { imageOrientation: "from-image" });
      expect(state.drawn).toEqual([bitmap]);
      expect(state.canvases).toBe(1);
      expect(bitmap.close).toHaveBeenCalledTimes(1);
    });

    it("et bilde nettleseren brukte lang tid på, er med når opplastingen tok enda lengre", async () => {
      vi.useFakeTimers();
      const { state, bitmap, release } = browser();
      const delivery = deliver(1, { files: [file(100, "image/jpeg")], text: TEXT, shared: false }, () => {});
      /* Bildet er lest etter fire og et halvt sekund. Fila er oppe etter et minutt. */
      await vi.advanceTimersByTimeAsync(THUMB_WAIT_MS + 500);
      release();
      await vi.advanceTimersByTimeAsync(60_000 - THUMB_WAIT_MS - 500);
      fake.tasks[0].finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(await outcome(delivery.done)).toBe("levert");

      expect(written().thumb).toBe(THUMB);
      expect(state.drawn).toEqual([bitmap]);
      expect(bitmap.close).toHaveBeenCalledTimes(1);
    });

    it("en lesing som aldri svarer, holder ikke leveringen lenger enn fristen", async () => {
      vi.useFakeTimers();
      const { state, create } = browser();
      const delivery = deliver(1, { files: [file(100, "image/jpeg")], text: TEXT, shared: false }, () => {});
      const ended = vi.fn();
      void outcome(delivery.done).then(ended);
      await vi.advanceTimersByTimeAsync(0);
      expect(create).toHaveBeenCalledTimes(1);
      fake.tasks[0].finish();
      await vi.advanceTimersByTimeAsync(THUMB_WAIT_MS - 1);
      expect(ended).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(ended).toHaveBeenCalledExactlyOnceWith("levert");
      expect(written().thumb).toBe("");
      expect(state.canvases).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it("skriver aldri bildet i konsollen", async () => {
    const all = consoles();
    fake.fails.set("commit", "permission-denied");
    const refused = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, async () => THUMB);
    await settle();
    fake.tasks[0].finish();
    await outcome(refused.done);
    fake.fails.set("commit", "unknown");
    const failed = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, async () => THUMB);
    await settle();
    fake.tasks[1].finish();
    await outcome(failed.done);
    expect(JSON.stringify(all())).not.toContain("data:image");
  });
});

describe("deliver: en fil som står stille", () => {
  /** Første fil er oppe, og den andre henger: den sender ingenting, og gir seg aldri. */
  async function hanging(onProgress: (progress: DeliveryProgress) => void = () => {}) {
    const delivery = deliver(1, { files: [file(100), file(200), file(300)], text: TEXT, shared: false }, onProgress);
    const ended = vi.fn();
    void outcome(delivery.done).then(ended);
    await vi.advanceTimersByTimeAsync(0);
    fake.tasks[0].finish();
    await vi.advanceTimersByTimeAsync(0);
    fake.tasks[1].deaf = true;
    return { delivery, ended };
  }

  it("gir NoContactError når fila har stått stille for lenge, og rydder det som var begynt", async () => {
    vi.useFakeTimers();
    const { ended } = await hanging();

    await vi.advanceTimersByTimeAsync(STILL_MS - 1);
    expect(ended).not.toHaveBeenCalled();
    expect(fake.deleted).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended.mock.calls[0][0]).toBeInstanceOf(NoContactError);
    /* Opplastingen blir bedt om å gi seg, selv om den ikke hører etter. */
    expect(fake.tasks[1].cancelled).toBe(true);
    expect(fake.tasks).toHaveLength(2);
    expect(fake.commits).toHaveLength(0);
    expect(fake.deleted).toEqual([fake.tasks[0].path, fake.tasks[1].path]);
    expect(logged).not.toHaveBeenCalled();
  });

  it("venter lenger enn Storage selv, som gir seg etter STALL_MS", async () => {
    vi.useFakeTimers();
    await hanging();
    expect(STILL_MS).toBeGreaterThan(fake.storage.maxUploadRetryTime);
  });

  it("begynner å telle på nytt hver gang fila rører på seg", async () => {
    vi.useFakeTimers();
    const { ended } = await hanging();

    await vi.advanceTimersByTimeAsync(STILL_MS - 1);
    fake.tasks[1].progress(50);
    await vi.advanceTimersByTimeAsync(STILL_MS - 1);
    fake.tasks[1].progress(60);
    await vi.advanceTimersByTimeAsync(STILL_MS - 1);
    expect(ended).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(ended.mock.calls[0][0]).toBeInstanceOf(NoContactError);
  });

  it("teller for hver fil for seg", async () => {
    vi.useFakeTimers();
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, () => {});
    const ended = vi.fn();
    void outcome(delivery.done).then(ended);
    await vi.advanceTimersByTimeAsync(STILL_MS - 1);
    fake.tasks[0].finish();
    await vi.advanceTimersByTimeAsync(STILL_MS - 1);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(ended.mock.calls[0][0]).toBeInstanceOf(NoContactError);
    expect(fake.deleted).toEqual([fake.tasks[0].path, fake.tasks[1].path]);
  });

  it("begynner å telle på nytt når siden kommer fram igjen", async () => {
    vi.useFakeTimers();
    const screen = page();
    const { ended } = await hanging();
    expect(screen.listeners.size).toBe(1);

    await vi.advanceTimersByTimeAsync(STILL_MS - 1);
    screen.turn("hidden");
    screen.turn("visible");
    await vi.advanceTimersByTimeAsync(STILL_MS - 1);
    expect(ended).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(ended.mock.calls[0][0]).toBeInstanceOf(NoContactError);
    expect(screen.listeners.size).toBe(0);
  });

  it("gir seg ikke mens siden er skjult: bak en låst skjerm står opplastingen også stille", async () => {
    vi.useFakeTimers();
    const screen = page();
    const { ended } = await hanging();

    screen.turn("hidden");
    await vi.advanceTimersByTimeAsync(10 * STILL_MS);
    expect(ended).not.toHaveBeenCalled();
    expect(fake.tasks[1].cancelled).toBe(false);
    expect(fake.deleted).toEqual([]);

    /* Framme igjen får opplastingen en ny, hel frist. */
    screen.turn("visible");
    await vi.advanceTimersByTimeAsync(STILL_MS - 1);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(ended.mock.calls[0][0]).toBeInstanceOf(NoContactError);
    expect(fake.deleted).toEqual([fake.tasks[0].path, fake.tasks[1].path]);
  });

  it("en levering som har ligget skjult lenger enn fristen, kan fortsatt bli ferdig", async () => {
    vi.useFakeTimers();
    const screen = page();
    const { delivery, ended } = await hanging();

    screen.turn("hidden");
    await vi.advanceTimersByTimeAsync(2 * STILL_MS);
    screen.turn("visible");
    fake.tasks[1].finish();
    await vi.advanceTimersByTimeAsync(0);
    fake.tasks[2].finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalledExactlyOnceWith("levert");
    await delivery.done;
    expect(fake.commits).toHaveLength(1);
    expect(fake.deleted).toEqual([]);
  });

  it("er over når fristen er ute: det opplastingen gjør etterpå, teller ikke, og beviset skrives ikke", async () => {
    vi.useFakeTimers();
    const screen = page();
    const seen: number[] = [];
    const { ended } = await hanging((progress) => seen.push(progress.sent));
    fake.tasks[1].progress(50);
    await vi.advanceTimersByTimeAsync(STILL_MS);
    expect(ended.mock.calls[0][0]).toBeInstanceOf(NoContactError);
    expect(seen).toEqual([0, 100, 100, 150]);
    expect(fake.tasks[1].listeners).toBe(0);

    /* Opplastingen våkner: melder framdrift, også til den som har sluttet å lytte, og blir ferdig. */
    fake.tasks[1].progress(180);
    fake.tasks[1].late(190);
    fake.tasks[1].finish();
    fake.tasks[1].late(200);
    screen.turn("hidden");
    screen.turn("visible");
    await vi.advanceTimersByTimeAsync(10 * STILL_MS);

    expect(seen).toEqual([0, 100, 100, 150]);
    expect(fake.tasks).toHaveLength(2);
    expect(fake.commits).toHaveLength(0);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(fake.deleted).toEqual([fake.tasks[0].path, fake.tasks[1].path]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("AVBRYT mens fila henger: avvises med DeliveryCancelled med en gang, og rydder", async () => {
    vi.useFakeTimers();
    const screen = page();
    const { delivery, ended } = await hanging();
    await vi.advanceTimersByTimeAsync(STILL_MS - 1);

    delivery.cancel();
    /* Ingen tid har gått: det er nok at det som alt er avgjort, får gå videre. */
    await settle();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended.mock.calls[0][0]).toBeInstanceOf(DeliveryCancelled);
    expect(fake.tasks[1].cancelled).toBe(true);
    expect(fake.deleted).toEqual([fake.tasks[0].path, fake.tasks[1].path]);
    expect(fake.commits).toHaveLength(0);

    /* Klokka og lyttingen er borte: ingenting skjer når fristen ellers ville vært ute. */
    expect(vi.getTimerCount()).toBe(0);
    expect(screen.listeners.size).toBe(0);
    expect(fake.tasks[1].listeners).toBe(0);
    await vi.advanceTimersByTimeAsync(10 * STILL_MS);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(fake.deleted).toHaveLength(2);
  });

  it("AVBRYT etter at fristen er ute, gjør ingenting", async () => {
    vi.useFakeTimers();
    const { delivery, ended } = await hanging();
    await vi.advanceTimersByTimeAsync(STILL_MS);
    delivery.cancel();
    await vi.advanceTimersByTimeAsync(10 * STILL_MS);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended.mock.calls[0][0]).toBeInstanceOf(NoContactError);
    expect(fake.deleted).toHaveLength(2);
  });

  it("etter en vanlig levering er klokka og lyttingen borte", async () => {
    vi.useFakeTimers();
    const screen = page();
    const seen: number[] = [];
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, (progress) => seen.push(progress.sent));
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    expect(screen.listeners.size).toBe(1);
    fake.tasks[0].finish();
    await vi.advanceTimersByTimeAsync(0);
    fake.tasks[1].finish();
    await delivery.done;

    expect(vi.getTimerCount()).toBe(0);
    expect(screen.listeners.size).toBe(0);
    expect(fake.tasks.map((task) => task.listeners)).toEqual([0, 0]);
    const reported = seen.length;
    screen.turn("hidden");
    screen.turn("visible");
    fake.tasks[1].late(150);
    await vi.advanceTimersByTimeAsync(10 * STILL_MS);
    expect(vi.getTimerCount()).toBe(0);
    expect(seen).toHaveLength(reported);
    expect(fake.commits).toHaveLength(1);
    expect(fake.deleted).toEqual([]);
    expect(fake.tasks.every((task) => !task.cancelled)).toBe(true);
  });

  it("klokka og lyttingen er borte også når leveringen feiler eller blir nektet", async () => {
    vi.useFakeTimers();
    const screen = page();
    for (const code of ["storage/retry-limit-exceeded", "storage/unauthorized", "storage/quota-exceeded"]) {
      const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, () => {});
      const ended = outcome(delivery.done);
      await vi.advanceTimersByTimeAsync(0);
      fake.tasks.at(-1)!.fail(code);
      await ended;
      await settle();
      expect(vi.getTimerCount(), code).toBe(0);
      expect(screen.listeners.size, code).toBe(0);
      expect(fake.tasks.at(-1)!.listeners, code).toBe(0);
    }
  });

  it("klokka går ikke mens beviset skrives", async () => {
    vi.useFakeTimers();
    fake.holdCommit = { release: () => {}, fail: () => {} };
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
    await vi.advanceTimersByTimeAsync(0);
    fake.tasks[0].finish();
    await vi.advanceTimersByTimeAsync(0);
    /* Bare fristen for selve skrivingen står igjen. */
    expect(vi.getTimerCount()).toBe(1);
    fake.holdCommit.release();
    await delivery.done;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("skriver ingenting i konsollen, verken når fristen er ute eller etterpå", async () => {
    vi.useFakeTimers();
    const written = consoles();
    await hanging();
    fake.notFound.set(fake.tasks[1].path, 9);
    await vi.advanceTimersByTimeAsync(10 * STILL_MS);
    expect(written()).toEqual([]);
  });
});

describe("deliver: opprydningen når en fil ikke finnes ennå", () => {
  /** AVBRYT midt i den andre fila. Slettingen av den svarer «finnes ikke» så mange ganger. */
  async function cancelledLate(missing: number) {
    const delivery = deliver(1, { files: [file(100), file(200)], text: TEXT, shared: false }, () => {});
    const ended = outcome(delivery.done);
    await vi.advanceTimersByTimeAsync(0);
    fake.tasks[0].finish();
    await vi.advanceTimersByTimeAsync(0);
    const [first, second] = fake.tasks.map((task) => task.path);
    fake.notFound.set(second, missing);
    delivery.cancel();
    expect(await ended).toBeInstanceOf(DeliveryCancelled);
    await settle();
    return { first, second };
  }

  it("prøver igjen etter fem sekunder, og gir seg når fila er slettet", async () => {
    vi.useFakeTimers();
    const written = consoles();
    const { first, second } = await cancelledLate(1);
    expect(fake.deleted).toEqual([first, second]);

    await vi.advanceTimersByTimeAsync(TIDY_AGAIN_MS[0] - 1);
    expect(fake.deleted).toEqual([first, second]);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.deleted).toEqual([first, second, second]);

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10 * TIDY_AGAIN_MS[1]);
    expect(fake.deleted).toHaveLength(3);
    expect(written()).toEqual([]);
  });

  it("prøver en siste gang et halvt minutt senere", async () => {
    vi.useFakeTimers();
    const { first, second } = await cancelledLate(2);
    await vi.advanceTimersByTimeAsync(TIDY_AGAIN_MS[0]);
    expect(fake.deleted).toEqual([first, second, second]);

    await vi.advanceTimersByTimeAsync(TIDY_AGAIN_MS[1] - 1);
    expect(fake.deleted).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.deleted).toEqual([first, second, second, second]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gir seg stille etter tre forsøk", async () => {
    vi.useFakeTimers();
    const written = consoles();
    const { first, second } = await cancelledLate(99);
    await vi.advanceTimersByTimeAsync(TIDY_AGAIN_MS[0] + TIDY_AGAIN_MS[1]);
    expect(fake.deleted).toEqual([first, second, second, second]);

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(100 * TIDY_AGAIN_MS[1]);
    expect(fake.deleted).toHaveLength(4);
    expect(written()).toEqual([]);
  });

  it("venter ikke på noe når fila ble slettet med en gang", async () => {
    vi.useFakeTimers();
    const { first, second } = await cancelledLate(0);
    expect(fake.deleted).toEqual([first, second]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("prøver ikke igjen etter andre feil enn at fila ikke finnes", async () => {
    vi.useFakeTimers();
    const written = consoles();
    for (const code of ["storage/unauthorized", "storage/retry-limit-exceeded", "storage/unknown", "auth/network-request-failed"]) {
      fake.deleted = [];
      const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
      const ended = outcome(delivery.done);
      await vi.advanceTimersByTimeAsync(0);
      fake.fails.set(fake.tasks.at(-1)!.path, code);
      delivery.cancel();
      await ended;
      await settle();
      expect(fake.deleted, code).toHaveLength(1);
      expect(vi.getTimerCount(), code).toBe(0);
    }
    expect(written()).toEqual([]);
  });

  it("en feil etter «finnes ikke» avslutter forsøkene", async () => {
    vi.useFakeTimers();
    const { first, second } = await cancelledLate(1);
    fake.fails.set(second, "storage/unauthorized");
    await vi.advanceTimersByTimeAsync(TIDY_AGAIN_MS[0]);
    expect(fake.deleted).toEqual([first, second, second]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gjelder hver fil for seg", async () => {
    vi.useFakeTimers();
    const delivery = deliver(1, { files: [file(100), file(200), file(300)], text: TEXT, shared: false }, () => {});
    const ended = outcome(delivery.done);
    for (let i = 0; i < 2; i++) {
      await vi.advanceTimersByTimeAsync(0);
      fake.tasks[i].finish();
    }
    await vi.advanceTimersByTimeAsync(0);
    const [a, b, c] = fake.tasks.map((task) => task.path);
    fake.notFound.set(b, 1);
    fake.notFound.set(c, 2);
    delivery.cancel();
    await ended;
    await vi.advanceTimersByTimeAsync(TIDY_AGAIN_MS[0] + TIDY_AGAIN_MS[1]);
    expect(fake.deleted).toEqual([a, b, c, b, c, c]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gjelder all opprydning: når Storage nekter, når Firestore nekter, når nettet svikter, og når fila sto stille", async () => {
    vi.useFakeTimers();
    const written = consoles();
    const endings: Record<string, () => Promise<void>> = {
      "Storage nekter": async () => fake.tasks.at(-1)!.fail("storage/unauthorized"),
      "nettet svikter": async () => fake.tasks.at(-1)!.fail("storage/retry-limit-exceeded"),
      "fila sto stille": async () => {
        fake.tasks.at(-1)!.deaf = true;
        await vi.advanceTimersByTimeAsync(STILL_MS);
      },
      "Firestore nekter": async () => {
        fake.fails.set("commit", "permission-denied");
        fake.tasks.at(-1)!.finish();
      },
    };
    for (const [name, end] of Object.entries(endings)) {
      fake.deleted = [];
      const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {});
      const ended = outcome(delivery.done);
      await vi.advanceTimersByTimeAsync(0);
      const path = fake.tasks.at(-1)!.path;
      fake.notFound.set(path, 1);
      await end();
      expect(await ended, name).not.toBe("levert");
      await settle();
      expect(fake.deleted, name).toEqual([path]);
      await vi.advanceTimersByTimeAsync(TIDY_AGAIN_MS[0]);
      expect(fake.deleted, name).toEqual([path, path]);
      expect(vi.getTimerCount(), name).toBe(0);
    }
    /* Koden for at Storage nektet opplastingen, skrives ikke: det er et svar. Ingenting annet heller. */
    expect(written()).toEqual([]);
  });
});

describe("deliver med trial: Herman prøver en levering selv", () => {
  const THUMB = `data:image/jpeg;base64,/9j/${"A".repeat(400)}==`;
  const makeThumb = async () => THUMB;

  it("går samme vei som en ekte levering, og bare stedene er andre", async () => {
    const seen: DeliveryProgress[] = [];
    const input = { files: [file(100, "image/jpeg"), file(300, "video/mp4")], text: TEXT, shared: true };
    const delivery = deliver(3, input, (progress) => seen.push({ ...progress }), makeThumb, true);
    await settle();
    expect(fake.tasks).toHaveLength(1);
    expect(fake.tasks[0].metadata).toEqual({ contentType: "image/jpeg" });
    fake.tasks[0].finish();
    await settle();
    fake.tasks[1].finish();
    await delivery.done;

    const paths = fake.tasks.map((task) => task.path);
    for (const path of paths) expect(path).toMatch(/^trial\/03\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(new Set(paths).size).toBe(2);
    expect(fake.commits).toEqual([
      [
        {
          path: "trialProofContents/03",
          fields: {
            text: TEXT,
            files: [
              { path: paths[0], type: "image/jpeg", size: 100 },
              { path: paths[1], type: "video/mp4", size: 300 },
            ],
            thumb: THUMB,
          },
        },
        { path: "trialProofs/03", fields: { deliveredAt: NOW, shared: true } },
      ],
    ]);
    expect(seen.at(-1)).toEqual({ sent: 400, total: 400 });
    expect(fake.deleted).toEqual([]);
  });

  it("uten trial går alt til Papasans steder, også når det er sagt rett ut", async () => {
    const delivery = deliver(3, { files: [file(100)], text: TEXT, shared: false }, () => {}, makeThumb, false);
    await settle();
    fake.tasks[0].finish();
    await delivery.done;
    expect(fake.tasks[0].path).toMatch(/^proof\/03\//);
    expect(fake.commits[0].map(({ path }) => path)).toEqual(["proofContents/03", "proofs/03"]);
  });

  it("rydder i sin egen mappe: ved AVBRYT, når serveren nekter, når nettet svikter, og når fila står stille", async () => {
    vi.useFakeTimers();
    const endings: Record<string, [unknown, (cancel: () => void) => Promise<void>]> = {
      AVBRYT: [DeliveryCancelled, async (cancel) => cancel()],
      "Storage nekter": [DeliveryRefused, async () => fake.tasks.at(-1)!.fail("storage/unauthorized")],
      "nettet svikter": [NoContactError, async () => fake.tasks.at(-1)!.fail("storage/retry-limit-exceeded")],
      "fila står stille": [
        NoContactError,
        async () => {
          fake.tasks.at(-1)!.deaf = true;
          await vi.advanceTimersByTimeAsync(STILL_MS);
        },
      ],
      "Firestore nekter": [
        DeliveryRefused,
        async () => {
          fake.fails.set("commit", "permission-denied");
          fake.tasks.at(-1)!.finish();
        },
      ],
    };
    for (const [name, [kind, end]] of Object.entries(endings)) {
      fake.deleted = [];
      const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, makeThumb, true);
      const ended = outcome(delivery.done);
      await vi.advanceTimersByTimeAsync(0);
      const path = fake.tasks.at(-1)!.path;
      expect(path, name).toMatch(/^trial\/01\//);
      /* Fila er ikke der ennå første gang, og ryddes når den er kommet. */
      fake.notFound.set(path, 1);
      await end(() => delivery.cancel());
      expect(await ended, name).toBeInstanceOf(kind);
      await vi.advanceTimersByTimeAsync(TIDY_AGAIN_MS[0]);
      expect(fake.deleted, name).toEqual([path, path]);
      expect(vi.getTimerCount(), name).toBe(0);
    }
  });

  it("nettet svikter mens prøvebeviset skrives: NoContactError, og filene får ligge", async () => {
    fake.fails.set("commit", "unavailable");
    const delivery = deliver(1, { files: [file(100)], text: TEXT, shared: false }, () => {}, makeThumb, true);
    await settle();
    fake.tasks[0].finish();
    expect(await outcome(delivery.done)).toBeInstanceOf(NoContactError);
    await settle();
    expect(fake.deleted).toEqual([]);
  });
});

describe("deliver med before: Papasan endrer et bevis", () => {
  const image = (name: string) => ({ path: `proof/00/${name}`, type: "image/jpeg", size: 10 });
  const film = { path: "proof/00/film", type: "video/mp4", size: 20 };
  const [one, two] = [image("en"), image("to")];
  const content = { text: "Før", files: [one, film, two], thumb: THUMB_BEFORE };
  const drawn = async () => THUMB_NEW;

  beforeEach(() => {
    for (const path of ["proofContents/00", "trialProofContents/00"]) fake.documents.set(path, content);
  });

  /** Endrer lydprøven, og fullfører hver opplasting. */
  async function change(kept: (typeof one)[], files: File[], shared = true, trial = false) {
    const makeThumb = vi.fn(drawn);
    const delivery = deliver(0, { files, text: TEXT, shared, before: { content, kept } }, () => {}, makeThumb, trial);
    for (let i = 0; i < files.length; i++) {
      await settle();
      fake.tasks[i].finish();
    }
    await delivery.done;
    await settle();
    return { makeThumb, written: fake.commits[0][0].fields as { files: { path: string }[]; thumb: string; text: string } };
  }

  it("skriver innholdet om, lar leveringsdagen stå, og rører ikke stempelet", async () => {
    await change([one, film, two], []);
    expect(fake.tasks).toEqual([]);
    expect(fake.commits).toEqual([
      [
        { path: "proofContents/00", fields: { text: TEXT, files: [one, film, two], thumb: THUMB_BEFORE } },
        { path: "proofs/00", fields: { shared: true, changedAt: NOW }, updated: true },
      ],
    ]);
    expect(fake.deleted).toEqual([]);
  });

  it("nye filer kommer etter dem han beholder, og det lille bildet er det samme", async () => {
    const { written, makeThumb } = await change([one, two], [file(5)]);
    expect(written.files.map(({ path }) => path)).toEqual([one.path, two.path, fake.tasks[0].path]);
    expect(written.thumb).toBe(THUMB_BEFORE);
    expect(makeThumb).not.toHaveBeenCalled();
    /* Filmen er tatt bort. Den slettes når beviset er skrevet. */
    expect(fake.deleted).toEqual([film.path]);
  });

  it("tar han bort det første bildet, kommer det nye først, og det lille bildet er av det", async () => {
    const { written } = await change([film, two], [file(5)]);
    expect(written.files.map(({ path }) => path)).toEqual([fake.tasks[0].path, film.path, two.path]);
    expect(written.thumb).toBe(THUMB_NEW);
    expect(fake.deleted).toEqual([one.path]);
  });

  it("det lille bildet er aldri av et bilde han har tatt bort", async () => {
    const delivery = deliver(0, { files: [], text: "", shared: true, before: { content, kept: [film, two] } }, () => {});
    await delivery.done;
    expect(fake.commits[0][0].fields.thumb).toBe("");
  });

  it("blir det bare ham som ser det, tas stempelet bort i samme omgang", async () => {
    await change([one, film, two], [], false);
    expect(fake.commits[0].slice(1)).toEqual([
      { path: "proofs/00", fields: { shared: false, changedAt: NOW }, updated: true },
      { path: "reactions/00", fields: {}, deleted: true },
    ]);
  });

  it("Hermans prøve endres på sine egne steder, og rører aldri et stempel", async () => {
    await change([one], [file(5)], false, true);
    expect(fake.commits[0].map(({ path }) => path)).toEqual(["trialProofContents/00", "trialProofs/00"]);
    expect(fake.tasks[0].path).toMatch(/^trial\/00\//);
  });

  it("svikter det, slettes bare de nye filene, og beviset står som det var", async () => {
    fake.fails.set("commit", "permission-denied");
    const delivery = deliver(0, { files: [file(5)], text: "", shared: true, before: { content, kept: [one] } }, () => {});
    await settle();
    fake.tasks[0].finish();
    expect(await outcome(delivery.done)).toBeInstanceOf(DeliveryRefused);
    await settle();
    expect(fake.deleted).toEqual([fake.tasks[0].path]);
  });

  it("er beviset endret eller tatt bort fra en annen telefon, skrives ingenting, og de nye filene ryddes bort", async () => {
    const others = [undefined, { ...content, files: [one, film] }, { ...content, text: "Et annet" }];
    for (const [i, other] of others.entries()) {
      if (other) fake.documents.set("proofContents/00", other);
      else fake.documents.delete("proofContents/00");
      const delivery = deliver(0, { files: [file(5)], text: "", shared: true, before: { content, kept: [one] } }, () => {});
      await settle();
      fake.tasks[i].finish();
      expect(await outcome(delivery.done), String(i)).toBeInstanceOf(DeliveryRefused);
    }
    await settle();
    expect(fake.commits).toEqual([]);
    expect(fake.deleted).toEqual(fake.tasks.map(({ path }) => path));
  });

  it("får den ikke svar på hvordan beviset er nå, er det uten kontakt, og ingenting er skrevet", async () => {
    fake.fails.set("get proofContents/00", "unavailable");
    const delivery = deliver(0, { files: [], text: "", shared: true, before: { content, kept: [one] } }, () => {});
    expect(await outcome(delivery.done)).toBeInstanceOf(NoContactError);
    expect(fake.commits).toEqual([]);
  });

  it("filene han beholder, teller med i grensen på tjue, og det må være minst én", async () => {
    const kept = Array.from({ length: 20 }, (_, i) => image(String(i)));
    for (const [k, files] of [[kept, [file(5)]], [[], []]] as const) {
      const input = { files: [...files], text: "", shared: true, before: { content, kept: [...k] } };
      expect(await outcome(deliver(0, input, () => {}).done)).toBeInstanceOf(DeliveryRefused);
    }
    expect(fake.commits).toEqual([]);
  });
});

describe("removeProof", () => {
  const files = [{ path: "proof/00/en", type: "image/jpeg", size: 10 }, { path: "proof/00/to", type: "video/mp4", size: 20 }];

  it("tar bort innholdet, beviset og stempelet i én omgang, og så filene", async () => {
    fake.documents.set("proofContents/00", { text: "Før", files, thumb: "" });
    await removeProof(0);
    expect(fake.commits).toEqual([
      ["proofContents/00", "proofs/00", "reactions/00"].map((path) => ({ path, fields: {}, deleted: true })),
    ]);
    await settle();
    expect(fake.deleted.toSorted()).toEqual(["proof/00/en", "proof/00/to"]);
  });

  it("er det ikke noe der, er det som det skal", async () => {
    await expect(removeProof(0)).resolves.toBeUndefined();
    await settle();
    expect(fake.deleted).toEqual([]);
  });

  it("går det ikke, slettes ingen filer", async () => {
    fake.documents.set("proofContents/00", { text: "Før", files, thumb: "" });
    for (const code of ["unavailable", "permission-denied"]) {
      fake.fails.set("commit", code);
      await expect(removeProof(0), code).rejects.toBeInstanceOf(NoContactError);
    }
    await settle();
    expect(fake.deleted).toEqual([]);
  });

  it("ble svaret borte, men beviset ble slettet, ryddes filene i neste forsøk", async () => {
    fake.documents.set("proofContents/07", { text: "Før", files, thumb: "" });
    fake.fails.set("commit", "unavailable");
    await expect(removeProof(7)).rejects.toBeInstanceOf(NoContactError);
    fake.documents.delete("proofContents/07");
    fake.fails.delete("commit");
    await removeProof(7);
    await settle();
    expect(fake.deleted.toSorted()).toEqual(["proof/00/en", "proof/00/to"]);
    /* Etter det er de glemt. */
    await removeProof(7);
    await settle();
    expect(fake.deleted).toHaveLength(2);
  });

  it("med trial er det prøven som tas bort, og aldri Papasans bevis", async () => {
    await removeProof(0, true);
    expect(fake.commits.flat().map(({ path }) => path)).toEqual(["trialProofContents/00", "trialProofs/00"]);
  });
});

describe("removeTrial", () => {
  const PATHS = ["trial/02/a", "trial/02/b", "trial/02/c"];
  const GONE = [
    [
      { path: "trialProofContents/02", fields: {}, deleted: true },
      { path: "trialProofs/02", fields: {}, deleted: true },
    ],
  ];

  beforeEach(() => {
    fake.documents.set("trialProofContents/02", {
      text: TEXT,
      files: PATHS.map((path) => ({ path, type: "image/png", size: 5 })),
      thumb: "",
    });
  });

  it("sletter filene, og så innholdet og leveringen i samme omgang", async () => {
    await removeTrial(2);
    expect(fake.asked).toEqual([{ what: "get", path: "trialProofContents/02" }]);
    expect(fake.deleted).toEqual(PATHS);
    expect(fake.commits).toEqual(GONE);
    expect(logged).not.toHaveBeenCalled();
  });

  it("en fil som ikke finnes, er ikke en feil", async () => {
    vi.useFakeTimers();
    for (const path of PATHS) fake.notFound.set(path, 1);
    await removeTrial(2);
    expect(fake.deleted).toEqual(PATHS);
    expect(fake.commits).toEqual(GONE);
    expect(logged).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("er det ikke noe prøvebevis, går det bra, og Storage hentes ikke", async () => {
    fake.documents.clear();
    await removeTrial(2);
    expect(fake.loads).toBe(0);
    expect(fake.deleted).toEqual([]);
    expect(fake.commits).toEqual(GONE);
  });

  it("lot en fil seg ikke slette, står dokumentene, og et nytt forsøk tar resten", async () => {
    fake.fails.set(PATHS[1], "storage/retry-limit-exceeded");
    await expect(removeTrial(2)).rejects.toBeInstanceOf(NoContactError);
    expect(fake.commits).toEqual([]);

    /* De to andre er borte nå. */
    fake.fails.clear();
    fake.deleted = [];
    fake.notFound.set(PATHS[0], 1);
    fake.notFound.set(PATHS[2], 1);
    await removeTrial(2);
    expect(fake.deleted).toEqual(PATHS);
    expect(fake.commits).toEqual(GONE);
  });

  it("lot dokumentene seg ikke slette, går det å gjøre det om igjen", async () => {
    fake.fails.set("commit", "unavailable");
    await expect(removeTrial(2)).rejects.toBeInstanceOf(NoContactError);
    expect(fake.deleted).toEqual(PATHS);

    fake.fails.clear();
    fake.commits = [];
    for (const path of PATHS) fake.notFound.set(path, 1);
    await removeTrial(2);
    expect(fake.commits).toEqual(GONE);
  });

  it("rører ingenting når innholdet ikke lot seg lese: stiene til filene står bare der", async () => {
    for (const code of ["permission-denied", "unavailable"]) {
      fake.fails.set("trialProofContents/02", code);
      await expect(removeTrial(2), code).rejects.toBeInstanceOf(NoContactError);
    }
    expect(fake.deleted).toEqual([]);
    expect(fake.commits).toEqual([]);
  });

  it("kaster NoContactError når Storage ikke lar seg hente, og da står dokumentene", async () => {
    fake.loadFails = new TypeError("Failed to fetch dynamically imported module");
    await expect(removeTrial(2)).rejects.toBeInstanceOf(NoContactError);
    expect(fake.commits).toEqual([]);
  });

  it("gir opp etter fristen når Storage aldri svarer, og da står dokumentene", async () => {
    vi.useFakeTimers();
    fake.fails.set(PATHS[2], "aldri");
    const ended = removeTrial(2).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(PATIENCE_MS);
    expect(await ended).toBeInstanceOf(NoContactError);
    expect(fake.commits).toEqual([]);
  });

  it("nekter serveren, skrives koden og bare koden", async () => {
    const written = consoles();
    fake.fails.set(PATHS[0], "storage/unauthorized");
    await expect(removeTrial(2)).rejects.toBeInstanceOf(NoContactError);
    fake.fails.clear();
    fake.fails.set("commit", "permission-denied");
    await expect(removeTrial(2)).rejects.toBeInstanceOf(NoContactError);
    expect(written()).toEqual([["storage/unauthorized"], ["firestore/permission-denied"]]);
  });
});

describe("loadProofContent", () => {
  const thumb = `data:image/jpeg;base64,/9j/${"A".repeat(400)}==`;
  const stored: Fields = { text: "Tekst", files: [{ path: "proof/02/a", type: "image/png", size: 5 }], thumb };

  it("leser proofContents/{måned} med to sifre", async () => {
    fake.documents.set("proofContents/02", stored);
    await expect(loadProofContent(2)).resolves.toEqual(stored);
    expect(fake.asked).toEqual([{ what: "get", path: "proofContents/02" }]);
  });

  it("leser trialProofContents/{måned} med trial, og bare det", async () => {
    fake.documents.set("proofContents/02", stored);
    fake.documents.set("trialProofContents/02", { ...stored, text: "Prøve" });
    await expect(loadProofContent(2, true)).resolves.toEqual({ ...stored, text: "Prøve" });
    expect(fake.asked).toEqual([{ what: "get", path: "trialProofContents/02" }]);
    fake.fails.set("trialProofContents/02", "permission-denied");
    await expect(loadProofContent(2, true)).resolves.toBeNull();
  });

  it("gir beviset uten bilde når det lille bildet er tomt, mangler eller ikke er et JPEG-bilde", async () => {
    const { text, files } = stored;
    for (const bad of ["", undefined, "data:text/html;base64,PHNjcmlwdD4=", "https://example.com/bilde.jpg", 7]) {
      fake.documents.set("proofContents/02", bad === undefined ? { text, files } : { text, files, thumb: bad });
      await expect(loadProofContent(2), String(bad)).resolves.toEqual({ text, files, thumb: null });
    }
  });

  it("leser hver gang det blir spurt: lageret ligger utenfor (src/lib/proof-cache.ts)", async () => {
    fake.documents.set("proofContents/02", stored);
    await loadProofContent(2);
    await loadProofContent(2);
    expect(fake.asked).toEqual([
      { what: "get", path: "proofContents/02" },
      { what: "get", path: "proofContents/02" },
    ]);
  });

  it("gir null når serveren nekter, når dokumentet mangler, og når det ikke er et bevis", async () => {
    await expect(loadProofContent(2)).resolves.toBeNull();
    fake.documents.set("proofContents/02", { text: "Tekst" });
    await expect(loadProofContent(2)).resolves.toBeNull();
    fake.documents.set("proofContents/02", stored);
    fake.fails.set("proofContents/02", "permission-denied");
    await expect(loadProofContent(2)).resolves.toBeNull();
    expect(logged).not.toHaveBeenCalled();
  });

  it("kaster NoContactError når serveren ikke kan nås", async () => {
    fake.fails.set("proofContents/02", "unavailable");
    await expect(loadProofContent(2)).rejects.toBeInstanceOf(NoContactError);
  });
});

describe("fileUrl", () => {
  it("gir adressen Storage svarer med", async () => {
    await expect(fileUrl("proof/02/a")).resolves.toBe("https://filer.invalid/proof/02/a?token=t");
  });

  it("kaster NoContactError når Storage ikke kan nås, uten å skrive noe", async () => {
    fake.fails.set("proof/02/a", "storage/retry-limit-exceeded");
    await expect(fileUrl("proof/02/a")).rejects.toBeInstanceOf(NoContactError);
    expect(logged).not.toHaveBeenCalled();
  });

  it("kaster NoContactError når Storage ikke lar seg hente", async () => {
    fake.loadFails = new TypeError("Failed to fetch dynamically imported module");
    await expect(fileUrl("proof/02/a")).rejects.toBeInstanceOf(NoContactError);
  });

  it("kaster NoContactError og skriver koden, bare koden, når Storage nekter eller fila mangler", async () => {
    for (const code of ["storage/unauthorized", "storage/object-not-found"]) {
      fake.fails.set("proof/02/a", code);
      await expect(fileUrl("proof/02/a")).rejects.toBeInstanceOf(NoContactError);
      expect(logged).toHaveBeenLastCalledWith(code);
    }
    expect(JSON.stringify(logged.mock.calls)).not.toContain("proof/02");
  });

  it("gir opp etter fristen når Storage aldri svarer", async () => {
    vi.useFakeTimers();
    fake.fails.set("proof/02/a", "aldri");
    const ended = fileUrl("proof/02/a").catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(PATIENCE_MS - 1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await ended).toBeInstanceOf(NoContactError);
  });
});

describe("shareProof", () => {
  it("setter shared til sann, og ingenting annet", async () => {
    await shareProof(2);
    expect(fake.asked).toEqual([{ what: "update", path: "proofs/02", fields: { shared: true } }]);
  });

  it("deler prøvebeviset med trial, og spør det samme stedet når serveren nekter", async () => {
    await shareProof(2, true);
    expect(fake.asked).toEqual([{ what: "update", path: "trialProofs/02", fields: { shared: true } }]);
    fake.asked = [];
    fake.fails.set("update trialProofs/02", "permission-denied");
    fake.documents.set("trialProofs/02", { deliveredAt: Timestamp.fromMillis(0), shared: true });
    await expect(shareProof(2, true)).resolves.toBeUndefined();
    expect(fake.asked.map((request) => `${request.what} ${request.path}`)).toEqual([
      "update trialProofs/02",
      "get trialProofs/02",
    ]);
  });

  it("går bra når serveren nekter fordi beviset allerede er delt", async () => {
    fake.fails.set("update proofs/02", "permission-denied");
    fake.documents.set("proofs/02", { deliveredAt: Timestamp.fromMillis(0), shared: true });
    await expect(shareProof(2)).resolves.toBeUndefined();
    expect(fake.asked.map((request) => request.what)).toEqual(["update", "get"]);
    expect(logged).not.toHaveBeenCalled();
  });

  it("kaster NoContactError og skriver koden når serveren nekter og beviset ikke er delt", async () => {
    fake.fails.set("update proofs/02", "permission-denied");
    fake.documents.set("proofs/02", { deliveredAt: Timestamp.fromMillis(0), shared: false });
    await expect(shareProof(2)).rejects.toBeInstanceOf(NoContactError);
    expect(logged.mock.calls).toEqual([["firestore/permission-denied"]]);
  });

  it("kaster NoContactError når serveren nekter og det ikke finnes noe bevis", async () => {
    fake.fails.set("update proofs/02", "permission-denied");
    await expect(shareProof(2)).rejects.toBeInstanceOf(NoContactError);
    expect(fake.asked.map((request) => request.what)).toEqual(["update", "get"]);
  });

  it("kaster NoContactError når serveren nekter, og lesingen etterpå ikke når fram", async () => {
    fake.fails.set("update proofs/02", "permission-denied");
    fake.fails.set("get proofs/02", "unavailable");
    await expect(shareProof(2)).rejects.toBeInstanceOf(NoContactError);
  });

  it("kaster NoContactError når serveren nekter både skrivingen og lesingen", async () => {
    fake.fails.set("proofs/02", "permission-denied");
    await expect(shareProof(2)).rejects.toBeInstanceOf(NoContactError);
  });

  it("kaster NoContactError når serveren ikke kan nås", async () => {
    fake.fails.set("proofs/02", "unknown");
    await expect(shareProof(2)).rejects.toBeInstanceOf(NoContactError);
    expect(fake.asked).toHaveLength(1);
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("stampProof", () => {
  it("skriver stempel, kommentar og serverens tidspunkt, og erstatter hele dokumentet", async () => {
    await stampProof(7, { stamp: "tvilsomt", comment: "Kommentar" });
    expect(fake.asked).toEqual([
      { what: "set", path: "reactions/07", fields: { stamp: "tvilsomt", comment: "Kommentar", stampedAt: NOW } },
    ]);
  });

  it("kaster NoContactError og skriver koden når serveren nekter", async () => {
    fake.fails.set("reactions/07", "permission-denied");
    await expect(stampProof(7, { stamp: "raatt", comment: TEXT })).rejects.toBeInstanceOf(NoContactError);
    expect(logged.mock.calls).toEqual([["firestore/permission-denied"]]);
  });

  it("kaster NoContactError når serveren ikke kan nås", async () => {
    fake.fails.set("reactions/07", "deadline-exceeded");
    await expect(stampProof(7, { stamp: "raatt", comment: "" })).rejects.toBeInstanceOf(NoContactError);
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("feilene fra en levering", () => {
  it("er tre forskjellige, så skjermen kan skille dem", () => {
    expect(new DeliveryCancelled()).not.toBeInstanceOf(DeliveryRefused);
    expect(new DeliveryRefused()).not.toBeInstanceOf(DeliveryCancelled);
    expect(new DeliveryRefused()).not.toBeInstanceOf(NoContactError);
    expect(new DeliveryCancelled()).not.toBeInstanceOf(NoContactError);
  });
});
