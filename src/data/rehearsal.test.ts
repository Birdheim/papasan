import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeliveryCancelled, deliver, fileUrl, loadProofContent, removeTrial, shareProof } from "./proof";
import { loadTour } from "./tour";

/* Hermans prøver mens opplastingen er av: alt skal virke, og ingenting skal sendes. Enhver skriving,
   og enhver lesing av noe annet enn måneder og leverte bevis, er en feil her. */

const server = vi.hoisted(() => ({ asked: [] as string[] }));

vi.mock("../firebase", () => ({
  db: {},
  proofsOn: false,
  loadStorage: () => {
    server.asked.push("storage");
    return Promise.reject(new Error("skal ikke hentes"));
  },
}));

vi.mock("firebase/firestore/lite", async (original) => {
  const write = (what: string) => () => {
    server.asked.push(what);
    return Promise.reject(new Error("skal ikke skrives"));
  };
  return {
    Timestamp: (await original<typeof import("firebase/firestore/lite")>()).Timestamp,
    serverTimestamp: () => null,
    collection: (_db: unknown, path: string) => ({ path }),
    doc: (_db: unknown, path: string, id: string) => ({ path: `${path}/${id}` }),
    getDoc: async ({ path }: { path: string }) => {
      server.asked.push(path);
      return { data: () => ({ title: "Test", text: "Tekst" }) };
    },
    getDocs: async ({ path }: { path: string }) => {
      server.asked.push(path);
      return { docs: [] };
    },
    setDoc: write("setDoc"),
    updateDoc: write("updateDoc"),
    writeBatch: write("writeBatch"),
  };
});

const EVE = new Date("2026-12-24T12:00:00Z");
const picture = () => new File(["12345678"], "privat-navn.jpg", { type: "image/jpeg" });
const input = () => ({ files: [picture()], text: "Det gikk fint", shared: false });
const january = async (trial = true) => (await loadTour("papasan", EVE, trial)).find(({ n }) => n === 1)!;

beforeEach(() => {
  vi.useFakeTimers();
  server.asked = [];
});

afterEach(async () => {
  await removeTrial(1);
  vi.useRealTimers();
});

async function delivered() {
  const progress: number[] = [];
  const delivery = deliver(1, input(), ({ sent }) => progress.push(sent), async () => "data:,", true);
  await vi.advanceTimersByTimeAsync(4000);
  await delivery.done;
  return progress;
}

describe("en prøve med opplastingen av", () => {
  it("leveres, teller opp til alt er sendt, og står på måneden som en prøve", async () => {
    const progress = await delivered();
    expect(progress).toEqual(progress.toSorted((a, b) => a - b));
    expect(progress.at(-1)).toBe(8);
    expect((await january()).proof).toMatchObject({ shared: false, trial: true });
  });

  it("kan vises, deles og tas bort", async () => {
    await delivered();
    const content = await loadProofContent(1, true);
    expect(content?.text).toBe("Det gikk fint");
    const path = content!.files[0].path;
    expect(path).toMatch(/^blob:/);
    expect(await fileUrl(path)).toBe(path);
    await shareProof(1, true);
    expect((await january()).proof?.shared).toBe(true);
    await removeTrial(1);
    expect((await january()).proof).toBeNull();
    expect(await loadProofContent(1, true)).toBeNull();
  });

  it("AVBRYT stopper den, og da er ingenting levert", async () => {
    const delivery = deliver(1, input(), () => {}, async () => "", true);
    const ended = expect(delivery.done).rejects.toBeInstanceOf(DeliveryCancelled);
    await vi.advanceTimersByTimeAsync(500);
    delivery.cancel();
    await ended;
    await vi.advanceTimersByTimeAsync(4000);
    expect((await january()).proof).toBeNull();
  });

  it("sender ingenting og henter ikke Storage, og Papasans egen side ser den ikke", async () => {
    await delivered();
    await loadProofContent(1, true);
    await shareProof(1, true);
    expect(server.asked).toEqual([]);
    expect((await january(false)).proof).toBeNull();
    await january();
    expect(new Set(server.asked)).toEqual(new Set(["months/00", "months/01", "proofs"]));
  });
});
