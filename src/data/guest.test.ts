import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoContactError } from "../types";
import { lookUpRole } from "./guest";

/* Firestore er byttet ut med en liksomserver: det som ligger i guests, og det den svarer med. */
const server = vi.hoisted(() => ({
  guests: new Map<string, Record<string, unknown>>(),
  fails: null as string | null,
  asked: [] as string[],
}));

vi.mock("../firebase", () => ({ db: {} }));
vi.mock("firebase/firestore/lite", () => ({
  doc: (_db: unknown, collection: string, id: string) => {
    if (id === "" || id.includes("/")) throw Object.assign(new Error("ugyldig"), { code: "invalid-argument" });
    return { collection, id };
  },
  getDoc: async (ref: { collection: string; id: string }) => {
    server.asked.push(`${ref.collection}/${ref.id}`);
    if (server.fails) throw Object.assign(new Error("feil"), { code: server.fails });
    const fields = ref.collection === "guests" ? server.guests.get(ref.id) : undefined;
    return { exists: () => fields !== undefined, get: (field: string) => fields?.[field] };
  },
}));

beforeEach(() => {
  server.guests = new Map([
    ["papasan@example.com", { role: "papasan" }],
    ["herman@example.com", { role: "herman" }],
    ["mor@example.com", { role: "mor" }],
    ["minstemann@example.com", { role: "minstemann" }],
  ]);
  server.fails = null;
  server.asked = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("lookUpRole", () => {
  it("gir rollen til den som står på lista", async () => {
    await expect(lookUpRole("papasan@example.com")).resolves.toBe("papasan");
    await expect(lookUpRole("herman@example.com")).resolves.toBe("herman");
    await expect(lookUpRole("mor@example.com")).resolves.toBe("mor");
    await expect(lookUpRole("minstemann@example.com")).resolves.toBe("minstemann");
  });

  it("gjør adressen om til små bokstaver før den slår opp", async () => {
    await expect(lookUpRole("Papasan@Example.COM")).resolves.toBe("papasan");
    expect(server.asked).toEqual(["guests/papasan@example.com"]);
  });

  it("gir null når dokumentet ikke finnes", async () => {
    await expect(lookUpRole("fremmed@example.com")).resolves.toBeNull();
  });

  it("gir null når reglene nekter", async () => {
    server.fails = "permission-denied";
    await expect(lookUpRole("papasan@example.com")).resolves.toBeNull();
  });

  it("gir null når rollen ikke er en av de fire", async () => {
    for (const role of ["admin", "Papasan", "MOR", "bror", "", 1, null, undefined]) {
      server.guests.set("rar@example.com", { role });
      await expect(lookUpRole("rar@example.com"), String(role)).resolves.toBeNull();
    }
  });

  it("gir null uten å spørre når adressen ikke kan være navn på et dokument", async () => {
    await expect(lookUpRole("")).resolves.toBeNull();
    await expect(lookUpRole("a/b@example.com")).resolves.toBeNull();
    expect(server.asked).toEqual([]);
  });

  it("kaster NoContactError når serveren ikke kan nås", async () => {
    for (const code of ["unknown", "unavailable", "deadline-exceeded", "unauthenticated", "not-found"]) {
      server.fails = code;
      await expect(lookUpRole("papasan@example.com"), code).rejects.toBeInstanceOf(NoContactError);
    }
  });
});
