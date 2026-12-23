import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nameSetting } from "../lib/lineup";
import { createProofCache, type ProofCache } from "../lib/proof-cache";
import { SessionContext } from "../session/context";
import { TourContext } from "../tour/context";
import type { ProofContent, Role, TourMonth } from "../types";
import Backstage from "./Backstage";
import Poster from "./Poster";
import Row from "./Row";

/* De små bildene på radene, som HTML. Det er ingen nettleser her: skjermene tegnes én gang til
   tekst, og testen ser på hva som står i radene før og etter at et bevis er lest. Slik vises
   det at plassen til bildet står der fra første tegning, med samme klasse og samme størrelse
   som bildet, så raden ikke flytter på seg når bildet kommer. Hvordan det ser ut på skjermen,
   må ses i en nettleser. */

const world = vi.hoisted(() => ({ proofsOn: true }));

vi.mock("../firebase", () => ({
  get proofsOn() {
    return world.proofsOn;
  },
}));
vi.mock("../lib/clock", () => ({ now: () => new Date("2027-03-25T12:00:00Z") }));

beforeEach(() => {
  world.proofsOn = true;
});

const THUMB = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
const DELIVERED = new Date("2027-03-21T12:00:00Z");

/** Plassen til bildet før det er der, og bildet når det er der. */
const PLACE = '<svg class="row-picture" width="44" height="33" aria-hidden="true"></svg>';
const PICTURE = `<img class="row-picture" src="${THUMB}" alt="" width="44" height="33"/>`;

/** Tolv måneder. Januar er levert og delt, februar er levert og ikke delt, mars er åpen, og
    resten har ikke åpnet. */
function tour(): TourMonth[] {
  return Array.from({ length: 12 }, (_, i): TourMonth => {
    const n = i + 1;
    return {
      n,
      challenge: n <= 3 ? { title: `Test ${n}`, text: "Tekst" } : null,
      proof: n <= 2 ? { deliveredAt: DELIVERED, shared: n === 1 } : null,
      reaction: null,
    };
  });
}

/** Et lager der bevisene for disse månedene alt er lest. */
async function cacheWith(read: number[]): Promise<ProofCache> {
  const content: ProofContent = { text: "Tekst", files: [], thumb: THUMB };
  const cache = createProofCache(async () => content);
  for (const n of read) await cache.get(n, DELIVERED);
  return cache;
}

/** Skjermen som HTML, for denne gjesten, med det lageret har. */
function drawn(screen: "poster" | "backstage", role: Role, contents: ProofCache, months = tour()): string {
  const value = {
    tour: { status: "ready" as const, months },
    months,
    role,
    me: role,
    trial: false,
    setTrial: () => {},
    reload: () => {},
    contents,
  };
  const session = {
    session: { status: "guest" as const, role, email: "gjest@example.com" },
    interrupted: false,
    signIn: () => {},
    retry: () => {},
    signOut: () => {},
  };
  return renderToStaticMarkup(
    <MemoryRouter>
      <SessionContext.Provider value={session}>
        <TourContext.Provider value={value}>
          {screen === "poster" ? <Poster months={months} /> : <Backstage />}
        </TourContext.Provider>
      </SessionContext.Provider>
    </MemoryRouter>,
  );
}

/** Raden for måneden, slik den står i HTML-en. */
function row(html: string, n: number): string {
  const found = new RegExp(`<li class="row [^>]*>(?:(?!</li>).)*id="(?:rad|arkiv)-${n}"(?:(?!</li>).)*</li>`).exec(html);
  if (!found) throw new Error(`fant ikke raden for ${n}`);
  return found[0];
}

describe("Row", () => {
  const played = tour()[0];
  const one = (picture: string | null | undefined) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <Row month={played} state="played" mark="done" picture={picture} setting={nameSetting("Test 1", "anton")} />
      </MemoryRouter>,
    );

  it("holder av plassen til bildet før det er der, mellom navnet og stempelet", () => {
    expect(one(null)).toContain(`Test 1</span></span></span>${PLACE}<span class="row-mark">GJORT</span>`);
  });

  it("bytter plassen mot bildet når det kommer, og ingenting annet i raden endres", () => {
    expect(one(null).split(PLACE)).toHaveLength(2);
    expect(one(THUMB)).toBe(one(null).replace(PLACE, PICTURE));
  });

  it("har verken plass eller bilde når raden ikke skal ha noe", () => {
    expect(one(undefined)).not.toContain("row-picture");
    expect(one(undefined)).toBe(one(null).replace(PLACE, ""));
  });

  it("plassen har samme klasse og samme størrelse som bildet, og størrelsen står på elementet", () => {
    const box = (html: string) => /<(?:svg|img) class="([^"]*)"[^>]*? width="(\d+)" height="(\d+)"/.exec(html)?.slice(1);
    expect(box(one(null))).toEqual(["row-picture", "44", "33"]);
    expect(box(one(THUMB))).toEqual(box(one(null)));
  });
});

describe("plakaten", () => {
  it("Papasan: plassen står på de spilte radene fra første tegning, før noe bevis er lest", async () => {
    const before = drawn("poster", "papasan", await cacheWith([]));
    expect(row(before, 1)).toContain(PLACE);
    expect(row(before, 2)).toContain(PLACE);
    expect(before.split(PLACE)).toHaveLength(3);
    expect(before).not.toContain('<img class="row-picture"');
  });

  it("når beviset er lest, byttes plassen mot bildet, og ingenting annet på plakaten endres", async () => {
    const before = drawn("poster", "papasan", await cacheWith([]));
    const after = drawn("poster", "papasan", await cacheWith([1]));
    expect(row(after, 1)).toBe(row(before, 1).replace(PLACE, PICTURE));
    expect(after).toBe(before.replace(row(before, 1), row(after, 1)));

    const both = drawn("poster", "papasan", await cacheWith([1, 2]));
    expect(both).toBe(before.replaceAll(PLACE, PICTURE));
  });

  it("et bevis uten bilde lar plassen stå: raden er den samme som før det ble lest", async () => {
    const content: ProofContent = { text: "Tekst", files: [], thumb: null };
    const cache = createProofCache(async () => content);
    await cache.get(1, DELIVERED);
    expect(drawn("poster", "papasan", cache)).toBe(drawn("poster", "papasan", await cacheWith([])));
  });

  it("et bevis lest for en annen levering av måneden gir ikke bilde: plassen står til det nye er lest", async () => {
    const months = tour();
    months[0] = { ...months[0], proof: { deliveredAt: new Date("2027-04-02T12:00:00Z"), shared: true } };
    const old = await cacheWith([1]);
    expect(row(drawn("poster", "papasan", old, months), 1)).toContain(PLACE);
    expect(drawn("poster", "papasan", old, months)).not.toContain(THUMB);
  });

  it("rader som ikke skal ha bilde, har ingen plass: ikke spilt, eller et bevis gjesten ikke får lese", async () => {
    const all = await cacheWith([1, 2]);
    for (const role of ["herman", "mor", "minstemann"] as const) {
      const html = drawn("poster", role, all);
      /* Januar er delt. Februar er ikke det, og får ikke bilde selv om lageret skulle ha det. */
      expect(row(html, 1), role).toContain(PICTURE);
      expect(row(html, 2), role).not.toContain("row-picture");
      expect(html.split("row-picture"), role).toHaveLength(2);
    }
    const his = drawn("poster", "papasan", all);
    for (let n = 3; n <= 12; n++) expect(row(his, n), String(n)).not.toContain("row-picture");
  });

  it("med bryteren av er det verken plass eller bilde på noen rad, hva lageret enn har", async () => {
    world.proofsOn = false;
    for (const role of ["papasan", "herman", "mor", "minstemann"] as const) {
      expect(drawn("poster", role, await cacheWith([1, 2])), role).not.toContain("row-picture");
    }
  });
});

describe("arkivet bak passet", () => {
  it("har plassen før bildet er der, og bildet etter, og ingenting annet endres", async () => {
    const before = drawn("backstage", "papasan", await cacheWith([]));
    const after = drawn("backstage", "papasan", await cacheWith([1]));
    for (const n of [1, 2]) expect(row(before, n)).toContain(PLACE);
    expect(after).toBe(before.replace(PLACE, PICTURE));
  });

  it("radene har sin egen id, for plakaten ligger under med de samme månedene", async () => {
    const html = drawn("backstage", "papasan", await cacheWith([]));
    expect(html).toContain('id="arkiv-1"');
    expect(html).not.toContain('id="rad-');
  });

  it("med bryteren av er det ikke noe arkiv, og ingen plass til noe bilde", async () => {
    world.proofsOn = false;
    const html = drawn("backstage", "papasan", await cacheWith([1, 2]));
    expect(html).not.toContain("row-picture");
    expect(html).not.toContain("arkiv-");
  });
});

describe("passet", () => {
  it("sier hvem som er logget inn, og har LOGG UT", async () => {
    for (const role of ["papasan", "herman", "mor", "minstemann"] as const) {
      const html = drawn("backstage", role, await cacheWith([]));
      expect(html, role).toContain(`<p class="holder-name">${role.toUpperCase()}</p>`);
      expect(html, role).toContain("gjest@example.com");
      expect(html, role).toContain("LOGG UT");
    }
  });

  it("bare Herman kan se siden som Papasan", async () => {
    for (const role of ["papasan", "herman", "mor", "minstemann"] as const) {
      expect(drawn("backstage", role, await cacheWith([])).includes("SE SOM PAPASAN"), role).toBe(role === "herman");
    }
  });
});
