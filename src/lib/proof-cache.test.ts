import { describe, expect, it, vi } from "vitest";
import type { ProofContent } from "../types";
import { createProofCache, thumbsFor } from "./proof-cache";

/* Lageret for innholdet i bevisene, uten Firebase: lesingen er byttet ut, og testen bestemmer
   hva den svarer og når. */

const THUMB = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

/* Når beviset ble levert, slik turnéen sier det. AGAIN er samme måned levert en gang til, etter
   at det første beviset er tatt bort for hånd. */
const WHEN = new Date("2027-03-21T12:00:00Z");
const AGAIN = new Date("2027-04-02T12:00:00Z");

function content(text: string, thumb: string | null = THUMB): ProofContent {
  return { text, files: [{ path: "proof/01/a", type: "image/jpeg", size: 1 }], thumb };
}

/** En lesing testen svarer på selv, én gang for hvert spørsmål. Venter flere på samme måned,
    svares den eldste først. answerNewest svarer den nyeste. */
function server() {
  const asked: number[] = [];
  const waiting: { n: number; resolve: (content: ProofContent | null) => void; reject: (error: unknown) => void }[] = [];
  const read = (n: number) => {
    asked.push(n);
    return new Promise<ProofContent | null>((resolve, reject) => {
      waiting.push({ n, resolve, reject });
    });
  };
  const take = (at: number, n: number) => {
    if (at < 0) throw new Error(`ingen venter på ${n}`);
    return waiting.splice(at, 1)[0];
  };
  const next = (n: number) => take(waiting.findIndex((one) => one.n === n), n);
  const newest = (n: number) => take(waiting.findLastIndex((one) => one.n === n), n);
  return {
    read,
    asked,
    answer: (n: number, value: ProofContent | null) => next(n).resolve(value),
    answerNewest: (n: number, value: ProofContent | null) => newest(n).resolve(value),
    fail: (n: number, error: unknown = new Error("permission-denied")) => next(n).reject(error),
  };
}

/** Lar alt som venter på et svar som allerede er gitt, gå videre. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

describe("createProofCache", () => {
  it("leser ingenting før noen ber om det", () => {
    const { read, asked } = server();
    const cache = createProofCache(read);
    expect(asked).toEqual([]);
    expect(cache.known().size).toBe(0);
  });

  it("gir innholdet serveren svarte med", async () => {
    const { read, answer } = server();
    const cache = createProofCache(read);
    const january = content("Januar");
    const got = cache.get(1, WHEN);
    answer(1, january);
    await expect(got).resolves.toBe(january);
  });

  it("leser hvert bevis én gang: raden og billetten deler svaret", async () => {
    const { read, asked, answer } = server();
    const cache = createProofCache(read);
    const january = content("Januar");

    /* Plakaten ber om bildet, og han åpner billetten før svaret har kommet. */
    cache.want(1, WHEN);
    const onTicket = cache.get(1, WHEN);
    expect(asked).toEqual([1]);
    answer(1, january);
    await expect(onTicket).resolves.toBe(january);

    /* Han lukker og åpner billetten igjen, og plakaten tegnes på nytt. */
    await expect(cache.get(1, WHEN)).resolves.toBe(january);
    cache.want(1, WHEN);
    await settle();
    expect(asked).toEqual([1]);
  });

  it("leser hver måned for seg", async () => {
    const { read, asked, answer } = server();
    const cache = createProofCache(read);
    cache.want(1, WHEN);
    cache.want(2, WHEN);
    cache.want(1, WHEN);
    cache.want(12, WHEN);
    expect(asked).toEqual([1, 2, 12]);
    answer(2, content("Februar"));
    await settle();
    expect([...cache.known().keys()]).toEqual([2]);
    answer(1, content("Januar"));
    answer(12, content("Desember"));
    await settle();
    expect([...cache.known().keys()].sort((a, b) => a - b)).toEqual([1, 2, 12]);
    expect(cache.known().get(12)).toEqual({ deliveredAt: WHEN.getTime(), content: content("Desember") });
  });

  it("tar ikke vare på et nei: etter en deling spørres det på nytt", async () => {
    const { read, asked, fail, answer } = server();
    const cache = createProofCache(read);

    /* Mor åpner billetten før beviset er delt. */
    const refused = cache.get(2, WHEN);
    fail(2);
    await expect(refused).rejects.toThrow("permission-denied");
    expect(cache.known().size).toBe(0);

    /* Papasan deler. Neste gang noen ber om det, spørres serveren igjen. */
    const february = content("Februar");
    const allowed = cache.get(2, WHEN);
    expect(asked).toEqual([2, 2]);
    answer(2, february);
    await expect(allowed).resolves.toBe(february);
    expect(cache.known().get(2)?.content).toBe(february);
  });

  it("tar ikke vare på et bevis som mangler: etter en levering spørres det på nytt", async () => {
    const { read, asked, answer } = server();
    const cache = createProofCache(read);

    const missing = cache.get(3, WHEN);
    answer(3, null);
    await expect(missing).resolves.toBeNull();
    expect(cache.known().size).toBe(0);

    const march = content("Mars");
    const delivered = cache.get(3, WHEN);
    expect(asked).toEqual([3, 3]);
    answer(3, march);
    await expect(delivered).resolves.toBe(march);
  });

  it("tar ikke vare på en lesing som ikke nådde fram: PRØV IGJEN leser på nytt", async () => {
    const { read, asked, fail, answer } = server();
    const cache = createProofCache(read);
    const first = cache.get(1, WHEN);
    fail(1, new Error("unavailable"));
    await expect(first).rejects.toThrow("unavailable");

    const second = cache.get(1, WHEN);
    expect(asked).toEqual([1, 1]);
    answer(1, content("Januar"));
    await expect(second).resolves.toMatchObject({ text: "Januar" });
  });

  it("alle som ventet på samme lesing, får samme feil", async () => {
    const { read, asked, fail } = server();
    const cache = createProofCache(read);
    const first = cache.get(1, WHEN);
    const second = cache.get(1, WHEN);
    expect(asked).toEqual([1]);
    fail(1, new Error("unavailable"));
    await expect(first).rejects.toThrow("unavailable");
    await expect(second).rejects.toThrow("unavailable");
  });

  it("want sier aldri fra når det går galt", async () => {
    const { read, fail, answer } = server();
    const cache = createProofCache(read);
    expect(cache.want(1, WHEN)).toBeUndefined();
    cache.want(2, WHEN);
    fail(1);
    answer(2, null);
    /* En avvisning ingen tok imot, ville felt hele kjøringen. Den får tid til å vise seg. */
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(cache.known().size).toBe(0);
  });

  it("tåler en lesing som kaster i stedet for å avvise", async () => {
    const cache = createProofCache(() => {
      throw new Error("kastet");
    });
    expect(() => cache.want(1, WHEN)).not.toThrow();
    await expect(cache.get(1, WHEN)).rejects.toThrow("kastet");
  });

  it("sier fra til dem som lytter når et bevis kommer, og ikke ellers", async () => {
    const { read, answer, fail } = server();
    const cache = createProofCache(read);
    const heard = vi.fn();
    const stop = cache.subscribe(heard);

    cache.want(1, WHEN);
    cache.want(2, WHEN);
    cache.want(3, WHEN);
    await settle();
    expect(heard).not.toHaveBeenCalled();

    fail(1);
    answer(2, null);
    await settle();
    expect(heard).not.toHaveBeenCalled();

    answer(3, content("Mars"));
    await settle();
    expect(heard).toHaveBeenCalledTimes(1);
    /* Den som lytter, ser beviset med en gang. */
    expect(cache.known().has(3)).toBe(true);

    stop();
    cache.want(4, WHEN);
    answer(4, content("April"));
    await settle();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("known er det samme kartet til noe nytt kommer, og et nytt kart da", async () => {
    const { read, answer } = server();
    const cache = createProofCache(read);
    const empty = cache.known();
    expect(cache.known()).toBe(empty);

    cache.want(1, WHEN);
    cache.want(2, WHEN);
    await settle();
    expect(cache.known()).toBe(empty);

    answer(2, null);
    await settle();
    expect(cache.known()).toBe(empty);

    answer(1, content("Januar"));
    await settle();
    const one = cache.known();
    expect(one).not.toBe(empty);
    expect(empty.size).toBe(0);
    expect(cache.known()).toBe(one);

    /* Å be om noe lageret har, endrer ingenting. */
    cache.want(1, WHEN);
    await cache.get(1, WHEN);
    expect(cache.known()).toBe(one);
  });

  it("hører til én levering: er beviset tatt bort og måneden levert på nytt, leses det nye", async () => {
    const { read, asked, answer } = server();
    const cache = createProofCache(read);
    const old = content("Det gamle");
    cache.want(1, WHEN);
    answer(1, old);
    await settle();
    expect(cache.known().get(1)).toEqual({ deliveredAt: WHEN.getTime(), content: old });

    /* Turnéen sier nå at januar ble levert en annen gang. Det gamle svaret gis ikke ut. */
    const fresh = content("Det nye");
    const onTicket = cache.get(1, AGAIN);
    cache.want(1, AGAIN);
    expect(asked).toEqual([1, 1]);
    answer(1, fresh);
    await expect(onTicket).resolves.toBe(fresh);
    expect(cache.known().get(1)).toEqual({ deliveredAt: AGAIN.getTime(), content: fresh });

    /* Den nye leveringen leses også bare én gang. */
    await expect(cache.get(1, AGAIN)).resolves.toBe(fresh);
    expect(asked).toEqual([1, 1]);
  });

  it("samme levering er samme tidspunkt, ikke samme dato-objekt: turnéen lager nye hver gang den hentes", async () => {
    const { read, asked, answer } = server();
    const cache = createProofCache(read);
    const january = content("Januar");
    cache.want(1, new Date(WHEN.getTime()));
    cache.want(1, new Date(WHEN.getTime()));
    expect(asked).toEqual([1]);
    answer(1, january);
    await settle();
    await expect(cache.get(1, new Date(WHEN.getTime()))).resolves.toBe(january);
    expect(asked).toEqual([1]);
  });

  it("sier fra når den nye leveringen er lest, så raden bytter bilde", async () => {
    const { read, answer } = server();
    const cache = createProofCache(read);
    cache.want(1, WHEN);
    answer(1, content("Det gamle"));
    await settle();
    const before = cache.known();

    const heard = vi.fn();
    cache.subscribe(heard);
    cache.want(1, AGAIN);
    await settle();
    /* Til svaret kommer, er lageret som det var. thumbsFor gir ikke det gamle bildet videre. */
    expect(heard).not.toHaveBeenCalled();
    expect(cache.known()).toBe(before);
    answer(1, content("Det nye"));
    await settle();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(cache.known()).not.toBe(before);
  });

  it("en lesing for en eldre levering som svarer sent, tas ikke vare på, hvilket svar som enn kommer først", async () => {
    for (const oldFirst of [true, false]) {
      const { read, asked, answer, answerNewest } = server();
      const cache = createProofCache(read);
      const old = content("Det gamle");
      const fresh = content("Det nye");

      /* Det spørres om januar. Før svaret kommer, sier turnéen at januar er levert på nytt. */
      const first = cache.get(1, WHEN);
      const second = cache.get(1, AGAIN);
      expect(asked).toEqual([1, 1]);

      const heard = vi.fn();
      cache.subscribe(heard);
      if (oldFirst) {
        answer(1, old);
        await settle();
        /* Det gamle svaret kom mens den nye lesingen var i gang. Det tas ikke vare på. */
        expect(heard).not.toHaveBeenCalled();
        expect(cache.known().size).toBe(0);
        answer(1, fresh);
      } else {
        answerNewest(1, fresh);
        await settle();
        answer(1, old);
      }
      await expect(first).resolves.toBe(old);
      await expect(second).resolves.toBe(fresh);
      expect(heard).toHaveBeenCalledTimes(1);
      expect(cache.known().get(1)).toEqual({ deliveredAt: AGAIN.getTime(), content: fresh });

      /* Den nye leveringen er lest, og leses ikke en gang til. */
      await expect(cache.get(1, AGAIN)).resolves.toBe(fresh);
      expect(asked).toEqual([1, 1]);
    }
  });

  it("en eldre lesing som feiler sent, rører ikke den nye", async () => {
    const { read, asked, fail, answer } = server();
    const cache = createProofCache(read);
    const first = cache.get(1, WHEN);
    const second = cache.get(1, AGAIN);
    const waiting = cache.get(1, AGAIN);
    fail(1, new Error("unavailable"));
    await expect(first).rejects.toThrow("unavailable");

    /* Den nye lesingen er fortsatt i gang, og den som spør imens, venter på den. */
    void cache.get(1, AGAIN);
    expect(asked).toEqual([1, 1]);
    const fresh = content("Det nye");
    answer(1, fresh);
    await expect(second).resolves.toBe(fresh);
    await expect(waiting).resolves.toBe(fresh);
  });

  it("to lagre deler ingenting: det en gjest fikk lese, ligger ikke igjen til den neste", async () => {
    const first = server();
    const second = server();
    const papasan = createProofCache(first.read);
    const mor = createProofCache(second.read);

    const own = papasan.get(1, WHEN);
    first.answer(1, content("Ikke delt"));
    await own;
    expect(papasan.known().size).toBe(1);

    expect(mor.known().size).toBe(0);
    const hers = mor.get(1, WHEN);
    expect(second.asked).toEqual([1]);
    second.fail(1);
    await expect(hers).rejects.toThrow("permission-denied");
    expect(mor.known().size).toBe(0);
  });
});

describe("thumbsFor", () => {
  const kept = (text: string, thumb: string | null, deliveredAt = WHEN) => ({
    deliveredAt: deliveredAt.getTime(),
    content: content(text, thumb),
  });
  const known = new Map([
    [1, kept("Januar", THUMB)],
    [2, kept("Februar", null)],
    [3, kept("Mars", `${THUMB.slice(0, -2)}AA`)],
  ]);
  /** Månedene det er bedt om, alle levert da. */
  const wanted = (months: number[], deliveredAt = WHEN) => months.map((n) => ({ n, deliveredAt }));

  it("gir bildene til månedene det er bedt om", () => {
    expect([...thumbsFor(wanted([1, 3]), known)]).toEqual([
      [1, THUMB],
      [3, `${THUMB.slice(0, -2)}AA`],
    ]);
  });

  it("har med hver måned det er bedt om, med null der det ikke er noe bilde: plassen holdes av", () => {
    /* Februar har et bevis uten bilde. April er ikke lest ennå. */
    expect([...thumbsFor(wanted([1, 2, 4]), known)]).toEqual([
      [1, THUMB],
      [2, null],
      [4, null],
    ]);
  });

  it("har ikke med en måned det ikke er bedt om, selv om lageret har den", () => {
    /* Billetten kan ha lest et bevis raden ikke skal vise bilde for. */
    expect(thumbsFor([], known).size).toBe(0);
    expect([...thumbsFor(wanted([3]), known).keys()]).toEqual([3]);
  });

  it("gir null for alle når lageret er tomt", () => {
    expect([...thumbsFor(wanted([1, 2, 3]), new Map())]).toEqual([
      [1, null],
      [2, null],
      [3, null],
    ]);
  });

  it("gir ikke bildet fra en annen levering av samme måned", () => {
    /* Januar er tatt bort og levert på nytt. Lageret har ennå bare det gamle beviset. */
    expect([...thumbsFor(wanted([1, 3], AGAIN), known)]).toEqual([
      [1, null],
      [3, null],
    ]);
    const mixed = [...wanted([1], AGAIN), ...wanted([3])];
    expect([...thumbsFor(mixed, known)]).toEqual([
      [1, null],
      [3, `${THUMB.slice(0, -2)}AA`],
    ]);
    /* Samme tidspunkt i et annet dato-objekt er samme levering. */
    expect(thumbsFor(wanted([1], new Date(WHEN.getTime())), known).get(1)).toBe(THUMB);
  });

  it("gir aldri fra seg noe annet enn et lite JPEG-bilde, hva lageret enn skulle inneholde", () => {
    const others = [
      "",
      "data:text/html;base64,PHNjcmlwdD4=",
      "data:image/svg+xml;base64,PHN2Zz4=",
      "javascript:alert(1)",
      "https://example.com/bilde.jpg",
      `${THUMB}" onerror="alert(1)`,
      `data:image/jpeg;base64,/9j/${"A".repeat(30_000)}`,
    ];
    const odd = new Map(others.map((bad, i) => [i + 1, kept("Tekst", bad)]));
    odd.set(12, kept("Desember", THUMB));
    expect([...thumbsFor(wanted([1, 2, 3, 4, 5, 6, 7, 12]), odd)]).toEqual([
      [1, null],
      [2, null],
      [3, null],
      [4, null],
      [5, null],
      [6, null],
      [7, null],
      [12, THUMB],
    ]);
  });
});
