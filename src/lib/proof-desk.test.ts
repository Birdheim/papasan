import { describe, expect, it } from "vitest";
import type { ProofContent } from "../types";
import { createCourier, type Failure, type Progress, type Running } from "./courier";
import {
  deliveredIn,
  deliveryEvents,
  deskReducer,
  emptyDesk,
  filesOn,
  formAt,
  gone,
  heldAt,
  overtaken,
  sendingMonth,
  type Desk,
  type DeskEvent,
} from "./proof-desk";
import { canDeliver, emptyForm, isUploading, shownPercent, type FormAction, type FormFile } from "./proof-form";

type TestDesk = Desk<FormFile>;

const a: FormFile = { id: "a", size: 400 };
const b: FormFile = { id: "b", size: 600 };
const c: FormFile = { id: "c", size: 50 };

const APRIL = 4;
const MAY = 5;

/** Kjører hendelsene etter hverandre, fra en tom skranke eller fra from. */
function after(events: DeskEvent<FormFile>[], from: TestDesk = emptyDesk()): TestDesk {
  return events.reduce<TestDesk>(deskReducer, from);
}

const on = (n: number, action: FormAction<FormFile>): DeskEvent<FormFile> => ({ type: "form", n, action });
const picked = (n: number, ...files: FormFile[]) => on(n, { type: "picked", files, refused: [] });
const tour = (...delivered: number[]): DeskEvent<FormFile> => tourOf("v1", ...delivered);
/** Turnéen, der bevisene er i denne utgaven. */
const tourOf = (version: string, ...delivered: number[]): DeskEvent<FormFile> => ({
  type: "tour",
  delivered: new Map(delivered.map((n) => [n, version])),
});

/** April er fylt ut: to filer, en tekst, og BARE JEG. */
const filled = (): TestDesk =>
  after([picked(APRIL, a, b), on(APRIL, { type: "text", text: "Tekst" }), on(APRIL, { type: "shared", shared: false })]);
const sending = (): TestDesk => after([on(APRIL, { type: "send" })], filled());
const done = (): TestDesk => after([on(APRIL, { type: "delivered" })], sending());

describe("skranken fra start", () => {
  it("har et tomt skjema for hver måned, og ingenting på vei opp", () => {
    const desk = emptyDesk<FormFile>();
    for (let n = 1; n <= 12; n++) expect(formAt(desk, n)).toEqual(emptyForm());
    expect(sendingMonth(desk)).toBeNull();
    expect(filesOn(desk)).toEqual([]);
  });

  it("gir det samme tomme skjemaet hver gang, så ingenting ser endret ut", () => {
    const desk = emptyDesk<FormFile>();
    expect(formAt(desk, APRIL)).toBe(formAt(desk, APRIL));
  });

  it("en hendelse som ikke endrer skjemaet, endrer ikke skranken", () => {
    const empty = emptyDesk<FormFile>();
    expect(deskReducer(empty, on(APRIL, { type: "send" }))).toBe(empty);
    const desk = filled();
    expect(deskReducer(desk, on(APRIL, { type: "removed", id: "finnes-ikke" }))).toBe(desk);
    expect(deskReducer(desk, on(APRIL, { type: "progress", sent: 1, total: 2 }))).toBe(desk);
  });
});

describe("ett skjema per måned", () => {
  it("skjemaet står som han forlot det", () => {
    const form = formAt(filled(), APRIL);
    expect(form.files).toEqual([a, b]);
    expect(form.text).toBe("Tekst");
    expect(form.shared).toBe(false);
    expect(form.phase).toBe("form");
  });

  it("det han gjør i én måned, rører ikke en annen", () => {
    const april = filled();
    const both = after([picked(MAY, c), on(MAY, { type: "text", text: "Annet" })], april);
    expect(formAt(both, APRIL)).toBe(formAt(april, APRIL));
    expect(formAt(both, MAY).files).toEqual([c]);
    expect(formAt(both, MAY).text).toBe("Annet");
    expect(formAt(both, MAY).shared).toBe(true);
    expect(filesOn(both)).toEqual([a, b, c]);
  });

  it("skjemaet for mai står urørt mens april leveres, fra første byte til beviset vises", () => {
    const start = after([picked(MAY, c), on(MAY, { type: "text", text: "Annet" })], filled());
    const may = formAt(start, MAY);
    const steps: DeskEvent<FormFile>[] = [
      on(APRIL, { type: "send" }),
      on(APRIL, { type: "progress", sent: 500, total: 1000 }),
      tour(),
      on(APRIL, { type: "delivered" }),
      tour(APRIL),
    ];
    let desk = start;
    for (const step of steps) {
      desk = deskReducer(desk, step);
      expect(formAt(desk, MAY)).toBe(may);
    }
    expect(desk.forms.has(APRIL)).toBe(false);
    expect(canDeliver(formAt(desk, MAY))).toBe(true);
  });
});

describe("hvor han må være", () => {
  it("ingenting på vei opp: han kan være hvor han vil", () => {
    for (const desk of [emptyDesk<FormFile>(), filled(), done()]) {
      expect(sendingMonth(desk)).toBeNull();
      for (const open of [null, APRIL, MAY]) expect(heldAt(desk, open)).toBeNull();
    }
  });

  it("mens april lastes opp, må han stå på billetten for april", () => {
    const desk = sending();
    expect(sendingMonth(desk)).toBe(APRIL);
    expect(heldAt(desk, APRIL)).toBeNull();
  });

  it("gikk han til plakaten, backstage eller en adresse som ikke finnes, føres han tilbake", () => {
    expect(heldAt(sending(), null)).toBe(APRIL);
  });

  it("gikk han til en annen billett, føres han også tilbake", () => {
    expect(heldAt(sending(), MAY)).toBe(APRIL);
    expect(heldAt(sending(), 12)).toBe(APRIL);
  });

  it("etter AVBRYT, uten kontakt, nektet eller levert holdes han ikke lenger", () => {
    const ends: FormAction<FormFile>["type"][] = ["cancelled", "failed", "refused", "delivered"];
    for (const type of ends) {
      const desk = after([on(APRIL, { type } as FormAction<FormFile>)], sending());
      expect(sendingMonth(desk)).toBeNull();
      expect(heldAt(desk, null)).toBeNull();
    }
  });

  it("et halvt utfylt skjema i en annen måned holder ham ikke", () => {
    const desk = after([picked(MAY, c)], sending());
    expect(sendingMonth(desk)).toBe(APRIL);
    expect(heldAt(desk, MAY)).toBe(APRIL);
  });
});

describe("når turnéen svarer", () => {
  it("levert herfra, og turnéen viser beviset: skjemaet er ferdig og tas bort", () => {
    const desk = after([tour(APRIL)], done());
    expect(desk.forms.has(APRIL)).toBe(false);
    expect(formAt(desk, APRIL)).toEqual(emptyForm());
    expect(filesOn(desk)).toEqual([]);
  });

  it("levert fra en annen telefon mens skjemaet sto halvt utfylt: skjemaet tas bort", () => {
    const desk = after([tour(APRIL)], filled());
    expect(desk.forms.has(APRIL)).toBe(false);
  });

  it("mens opplastingen går, blir skjemaet liggende selv om turnéen viser et bevis", () => {
    const before = sending();
    const desk = after([tour(APRIL)], before);
    expect(formAt(desk, APRIL)).toBe(formAt(before, APRIL));
    expect(sendingMonth(desk)).toBe(APRIL);
  });

  it("og tas bort straks budet har sagt sitt, uansett hva det sa", () => {
    const ends: FormAction<FormFile>["type"][] = ["cancelled", "failed", "refused", "delivered"];
    for (const type of ends) {
      const desk = after([tour(APRIL), on(APRIL, { type } as FormAction<FormFile>)], sending());
      expect(desk.forms.has(APRIL)).toBe(false);
      expect(sendingMonth(desk)).toBeNull();
    }
  });

  it("en måned uten bevis beholder skjemaet sitt", () => {
    const before = after([picked(MAY, c)], filled());
    const desk = after([tour(1, 2, 3)], before);
    expect(desk.forms).toBe(before.forms);
    expect(desk.delivered).toEqual(new Map([[1, "v1"], [2, "v1"], [3, "v1"]]));
  });

  it("levert herfra, men turnéen viser ikke beviset: skjemaet tilbake med alt, uten noen linje", () => {
    const desk = after([tour()], done());
    const form = formAt(desk, APRIL);
    expect(form.phase).toBe("form");
    expect(form.files).toEqual([a, b]);
    expect(form.text).toBe("Tekst");
    expect(form.shared).toBe(false);
    expect(form.noContact).toBe(false);
    expect(canDeliver(form)).toBe(true);
  });

  it("svaret vi hadde fra før leveringen, sender ham ikke tilbake til skjemaet", () => {
    /* Turnéen ble hentet uten bevis mens opplastingen gikk. Så ble beviset skrevet. */
    const desk = after([tour(), on(APRIL, { type: "delivered" })], sending());
    const form = formAt(desk, APRIL);
    expect(form.phase).toBe("done");
    expect(isUploading(form)).toBe(true);
    expect(shownPercent(form)).toBe(100);
  });

  it("et svar uten bevis rører ikke et skjema som fylles ut eller lastes opp", () => {
    for (const before of [filled(), sending()]) {
      expect(after([tour()], before).forms).toBe(before.forms);
    }
  });

  it("det som skjer med skjemaet for en måned som har et bevis, blir ikke liggende", () => {
    const empty = after([tour(APRIL)]);
    expect(deskReducer(empty, picked(APRIL, a))).toBe(empty);
  });
});

describe("filene som er borte", () => {
  it("ingenting er borte når han bare skriver eller velger hvem som får se det", () => {
    const before = filled();
    const now = after([on(APRIL, { type: "text", text: "Mer" }), on(APRIL, { type: "shared", shared: true })], before);
    expect(gone(before, now)).toEqual([]);
    expect(gone(before, before)).toEqual([]);
  });

  it("ingenting er borte mens opplastingen går, eller når han avbryter", () => {
    const before = filled();
    const going = after([on(APRIL, { type: "send" }), on(APRIL, { type: "progress", sent: 1, total: 1000 })], before);
    expect(gone(before, going)).toEqual([]);
    expect(gone(going, after([on(APRIL, { type: "cancelled" })], going))).toEqual([]);
  });

  it("en fil han tok bort, er borte, og bare den", () => {
    const before = after([picked(MAY, c)], filled());
    const now = after([on(APRIL, { type: "removed", id: "a" })], before);
    expect(gone(before, now)).toEqual([a]);
  });

  it("en fil han la til, er ikke borte", () => {
    const before = filled();
    expect(gone(before, after([picked(APRIL, c)], before))).toEqual([]);
  });

  it("når skjemaet er ferdig, er alle filene i det borte, og ingen fra andre måneder", () => {
    const before = after([picked(MAY, c), on(APRIL, { type: "send" }), on(APRIL, { type: "delivered" })], filled());
    const now = after([tour(APRIL)], before);
    expect(gone(before, now)).toEqual([a, b]);
    expect(filesOn(now)).toEqual([c]);
  });

  it("kom skjemaet tilbake fordi beviset manglet, er ingen filer borte", () => {
    const before = done();
    expect(gone(before, after([tour()], before))).toEqual([]);
  });
});

describe("månedene som har et bevis", () => {
  it("er dem turnéen viser et bevis for", () => {
    const months = [
      { n: 1, proof: { deliveredAt: new Date(0), shared: true } },
      { n: 2, proof: null },
      { n: 3, proof: { deliveredAt: new Date(0), shared: false } },
    ];
    /* En endring og en deling gir en ny utgave. */
    const changed = { deliveredAt: new Date(0), changedAt: new Date(5), shared: true };
    expect(deliveredIn([{ n: 0, proof: changed }])).toEqual(new Map([[0, "5 true"]]));
    expect(deliveredIn(months)).toEqual(new Map([[1, "0 true"], [3, "0 false"]]));
    expect(deliveredIn([])).toEqual(new Map());
  });
});

class Cancelled extends Error {}
class Refused extends Error {}

const failureOf = (error: unknown): Failure =>
  error instanceof Cancelled ? "cancelled" : error instanceof Refused ? "refused" : "failed";

/** En liksomlevering som testen styrer. */
function fakeDelivery() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  let report: (progress: Progress) => void = () => {};
  const done = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  const state = { started: 0, cancels: 0 };
  const start = (onProgress: (progress: Progress) => void): Running => {
    state.started += 1;
    report = onProgress;
    return {
      done,
      cancel() {
        state.cancels += 1;
      },
    };
  };
  return { start, state, resolve, reject, report: (progress: Progress) => report(progress) };
}

/** Skranken og budet koblet sammen slik ProofDesk gjør det: ett bud for alle månedene. */
function counter(from: TestDesk = emptyDesk()) {
  const courier = createCourier();
  const world = { desk: from, reloads: 0, refreshes: 0 };
  const tell = (event: DeskEvent<FormFile>) => {
    world.desk = deskReducer(world.desk, event);
  };
  /** LEVER BEVISET eller PRØV IGJEN på billetten for måned n. */
  const send = (n: number, delivery: ReturnType<typeof fakeDelivery>) => {
    if (!canDeliver(formAt(world.desk, n))) return;
    courier.send(
      delivery.start,
      deliveryEvents<FormFile>(
        n,
        tell,
        () => {
          world.reloads += 1;
        },
        () => {
          world.refreshes += 1;
        },
      ),
      failureOf,
    );
  };
  /** AVBRYT på billetten for måned n. */
  const cancel = (n: number) => {
    if (sendingMonth(world.desk) === n) courier.cancel();
  };
  return { world, tell, send, cancel, drop: () => courier.drop() };
}

/** Lar løftene som er avgjort, få sagt fra. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("en opplasting turnéen har gått forbi", () => {
  it("ingenting er gått forbi når ingenting lastes opp, eller måneden ikke har et bevis", () => {
    expect(overtaken(emptyDesk<FormFile>())).toBeNull();
    expect(overtaken(after([tour(APRIL)], filled()))).toBeNull();
    expect(overtaken(sending())).toBeNull();
    expect(overtaken(after([tour(MAY)], sending()))).toBeNull();
  });

  it("måneden som lastes opp, er gått forbi når turnéen viser et bevis for den", () => {
    expect(overtaken(after([tour(APRIL)], sending()))).toBe(APRIL);
    expect(overtaken(after([tour(MAY, APRIL)], sending()))).toBe(APRIL);
  });

  it("ved 100 er det ikke noe å stoppe: da venter skjemaet bare på turnéen", () => {
    expect(overtaken(after([tour(APRIL)], done()))).toBeNull();
  });
});

describe("skranken og budet sammen", () => {
  it("en levering som går bra: opplasting, 100, turnéen hentes, skjemaet er ferdig", async () => {
    const { world, tell, send } = counter(filled());
    const delivery = fakeDelivery();
    send(APRIL, delivery);
    expect(sendingMonth(world.desk)).toBe(APRIL);
    delivery.report({ sent: 424, total: 1000 });
    expect(shownPercent(formAt(world.desk, APRIL))).toBe(42);
    delivery.resolve();
    await settle();
    expect(formAt(world.desk, APRIL).phase).toBe("done");
    expect(shownPercent(formAt(world.desk, APRIL))).toBe(100);
    expect(sendingMonth(world.desk)).toBeNull();
    expect(world.reloads).toBe(1);
    tell(tour(APRIL));
    expect(world.desk.forms.has(APRIL)).toBe(false);
  });

  it("LEVER BEVISET en gang til mens det lastes opp, starter ingenting", () => {
    const { world, send } = counter(filled());
    const first = fakeDelivery();
    const second = fakeDelivery();
    send(APRIL, first);
    const going = world.desk;
    send(APRIL, second);
    expect(second.state.started).toBe(0);
    expect(world.desk).toBe(going);
  });

  it("en annen måned kan ikke leveres mens én er på vei opp, og skjemaet dens står urørt", () => {
    const { world, send } = counter(after([picked(MAY, c)], filled()));
    const april = fakeDelivery();
    const may = fakeDelivery();
    send(APRIL, april);
    const going = world.desk;
    send(MAY, may);
    expect(may.state.started).toBe(0);
    expect(world.desk).toBe(going);
    expect(sendingMonth(world.desk)).toBe(APRIL);
    expect(formAt(world.desk, MAY).phase).toBe("form");
  });

  it("AVBRYT og så LEVER BEVISET med en gang: det nye forsøket går, det gamle blander seg ikke inn", async () => {
    const { world, send, cancel } = counter(filled());
    const old = fakeDelivery();
    send(APRIL, old);
    old.report({ sent: 900, total: 1000 });
    cancel(APRIL);
    expect(old.state.cancels).toBe(1);
    expect(formAt(world.desk, APRIL).phase).toBe("form");
    expect(formAt(world.desk, APRIL).files).toEqual([a, b]);

    const fresh = fakeDelivery();
    send(APRIL, fresh);
    expect(fresh.state.started).toBe(1);
    expect(formAt(world.desk, APRIL).phase).toBe("sending");
    expect(shownPercent(formAt(world.desk, APRIL))).toBe(0);

    old.report({ sent: 950, total: 1000 });
    old.reject(new Cancelled());
    await settle();
    expect(formAt(world.desk, APRIL).phase).toBe("sending");
    expect(shownPercent(formAt(world.desk, APRIL))).toBe(0);
    expect(world.reloads).toBe(0);

    fresh.report({ sent: 200, total: 1000 });
    fresh.resolve();
    await settle();
    expect(formAt(world.desk, APRIL).phase).toBe("done");
    expect(world.reloads).toBe(1);
  });

  it("AVBRYT på en annen billett enn den som lastes opp, stopper ingenting", () => {
    const { world, send, cancel } = counter(filled());
    const delivery = fakeDelivery();
    send(APRIL, delivery);
    cancel(MAY);
    expect(delivery.state.cancels).toBe(0);
    expect(sendingMonth(world.desk)).toBe(APRIL);
  });

  it("uten kontakt: skjemaet tilbake med linja, turnéen hentes ikke, og PRØV IGJEN leverer på nytt", async () => {
    const { world, send } = counter(filled());
    const first = fakeDelivery();
    send(APRIL, first);
    first.reject(new Error("nett"));
    await settle();
    expect(formAt(world.desk, APRIL).phase).toBe("form");
    expect(formAt(world.desk, APRIL).noContact).toBe(true);
    expect(world.reloads).toBe(0);
    const again = fakeDelivery();
    send(APRIL, again);
    expect(again.state.started).toBe(1);
    expect(formAt(world.desk, APRIL).noContact).toBe(false);
  });

  it("nektet av serveren: skjemaet tilbake uten linje, og turnéen hentes", async () => {
    const { world, tell, send } = counter(filled());
    const delivery = fakeDelivery();
    send(APRIL, delivery);
    delivery.reject(new Refused());
    await settle();
    expect(formAt(world.desk, APRIL).phase).toBe("form");
    expect(formAt(world.desk, APRIL).noContact).toBe(false);
    expect(formAt(world.desk, APRIL).turnedAway).toBe(false);
    expect(world.reloads).toBe(1);
    /* Måneden var levert fra en annen telefon. */
    tell(tour(APRIL));
    expect(world.desk.forms.has(APRIL)).toBe(false);
  });

  it("nektet av serveren, og beviset er ikke der når turnéen er hentet: da står linja der", async () => {
    const { world, tell, send } = counter(filled());
    const delivery = fakeDelivery();
    send(APRIL, delivery);
    delivery.reject(new Refused());
    await settle();
    expect(formAt(world.desk, APRIL).turnedAway).toBe(false);
    tell(tour(MAY));
    expect(formAt(world.desk, APRIL)).toMatchObject({ phase: "form", turnedAway: true });
    const again = fakeDelivery();
    send(APRIL, again);
    expect(again.state.started).toBe(1);
    expect(formAt(world.desk, APRIL).turnedAway).toBe(false);
  });

  it("AVBRYT som kom for sent: turnéen hentes, og skjemaet er ferdig når den viser beviset", async () => {
    const { world, tell, send, cancel } = counter(filled());
    const delivery = fakeDelivery();
    send(APRIL, delivery);
    cancel(APRIL);
    expect(formAt(world.desk, APRIL).phase).toBe("form");
    delivery.resolve();
    await settle();
    expect(world.reloads).toBe(1);
    tell(tour(APRIL));
    expect(world.desk.forms.has(APRIL)).toBe(false);
  });

  it("turnéen viser beviset mens det lastes opp: budet stoppes, skjemaet tas bort, han holdes ikke", async () => {
    const { world, tell, send, cancel } = counter(filled());
    const delivery = fakeDelivery();
    send(APRIL, delivery);
    delivery.report({ sent: 300, total: 1000 });
    /* Et tidligere forsøk kom fram likevel, eller han leverte fra en annen telefon. */
    tell(tour(APRIL));
    expect(overtaken(world.desk)).toBe(APRIL);
    /* Det ProofDesk gjør da. */
    cancel(overtaken(world.desk)!);
    expect(delivery.state.cancels).toBe(1);
    expect(world.desk.forms.has(APRIL)).toBe(false);
    expect(overtaken(world.desk)).toBeNull();
    expect(sendingMonth(world.desk)).toBeNull();
    expect(heldAt(world.desk, null)).toBeNull();

    /* Det den stoppede opplastingen sier etterpå, rører ingenting. */
    delivery.reject(new Cancelled());
    await settle();
    expect(world.desk.forms.has(APRIL)).toBe(false);
    expect(world.reloads).toBe(0);

    /* Og budet er ledig: en annen måned kan leveres. */
    tell(picked(MAY, c));
    const may = fakeDelivery();
    send(MAY, may);
    expect(may.state.started).toBe(1);
  });

  it("skranken er borte: opplastingen stoppes, og skjemaet hører ikke mer", async () => {
    const { world, send, drop } = counter(filled());
    const delivery = fakeDelivery();
    send(APRIL, delivery);
    const going = world.desk;
    drop();
    expect(delivery.state.cancels).toBe(1);
    delivery.report({ sent: 500, total: 1000 });
    delivery.reject(new Cancelled());
    await settle();
    expect(world.desk).toBe(going);
    expect(world.reloads).toBe(0);
  });
});

describe("ENDRE", () => {
  const before: ProofContent = { text: "Slik det var", files: [], thumb: null };
  const change: DeskEvent<FormFile> = { type: "change", n: APRIL, before, version: "v1", shared: false, files: [a, b] };
  const changing = () => after([tour(APRIL), change]);
  const sent = () => after([picked(APRIL, c), on(APRIL, { type: "send" })], changing());

  it("åpner skjemaet med beviset som er levert", () => {
    expect(formAt(changing(), APRIL)).toEqual({
      ...emptyForm(),
      before,
      version: "v1",
      files: [a, b],
      text: "Slik det var",
      shared: false,
    });
    expect(canDeliver(formAt(changing(), APRIL))).toBe(true);
  });

  it("skjemaet står selv om turnéen viser beviset, også når han skriver og når turnéen hentes på nytt", () => {
    const desk = after([on(APRIL, { type: "text", text: "Nytt" }), tour(APRIL)], changing());
    expect(formAt(desk, APRIL)).toMatchObject({ before, text: "Nytt", files: [a, b] });
  });

  it("AVBRYT går ut uten å levere, og bare fra en endring", () => {
    expect(after([{ type: "leave", n: APRIL }], changing()).forms.has(APRIL)).toBe(false);
    const fresh = filled();
    expect(deskReducer(fresh, { type: "leave", n: APRIL })).toBe(fresh);
    const up = sent();
    expect(deskReducer(up, { type: "leave", n: APRIL })).toBe(up);
  });

  it("opplastingen stoppes ikke av at beviset finnes fra før", () => {
    expect(sendingMonth(sent())).toBe(APRIL);
    expect(overtaken(sent())).toBeNull();
    expect(overtaken(after([tour(APRIL)], sent()))).toBeNull();
    expect(formAt(after([tour(APRIL)], sent()), APRIL).phase).toBe("sending");
  });

  it("er den levert, står opplastingen på 100 til turnéen har svart, og så er skjemaet borte", () => {
    const delivered = after([on(APRIL, { type: "delivered" })], sent());
    expect(shownPercent(formAt(delivered, APRIL))).toBe(100);
    expect(after([tour(APRIL)], delivered).forms.has(APRIL)).toBe(false);
  });

  it("svikter nettet eller avbryter han, står skjemaet med alt", () => {
    for (const type of ["failed", "cancelled"] as const) {
      expect(formAt(after([on(APRIL, { type }), tour(APRIL)], sent()), APRIL)).toMatchObject({ before, files: [a, b, c], phase: "form" });
    }
  });

  it("nekter serveren, sier linja det når turnéen har svart", () => {
    const desk = after([on(APRIL, { type: "refused" }), tour(APRIL)], sent());
    expect(formAt(desk, APRIL)).toMatchObject({ before, turnedAway: true, asking: false, files: [a, b, c] });
  });

  it("er beviset tatt bort fra en annen telefon, er skjemaet det tomme", () => {
    expect(formAt(after([tour()], changing()), APRIL)).toEqual(emptyForm());
    expect(formAt(after([on(APRIL, { type: "refused" }), tour()], sent()), APRIL)).toEqual(emptyForm());
  });

  it("viser turnéen en annen utgave, er skjemaet borte, og beviset som er der, vises", () => {
    const typed = after([on(APRIL, { type: "text", text: "Nytt" })], changing());
    expect(after([tourOf("v2", APRIL)], typed).forms.has(APRIL)).toBe(false);
    /* Også når svaret på hans egen endring ble borte, og når AVBRYT kom for sent. */
    for (const type of ["failed", "cancelled", "refused"] as const) {
      expect(after([on(APRIL, { type }), tourOf("v2", APRIL)], sent()).forms.has(APRIL), type).toBe(false);
    }
  });

  it("mens den er på vei opp, får budet si sitt først", () => {
    expect(formAt(after([tourOf("v2", APRIL)], sent()), APRIL).phase).toBe("sending");
  });

  it("ENDRE to ganger, eller på en utgave som er blitt gammel, gjør ingenting", () => {
    const typed = after([on(APRIL, { type: "text", text: "Nytt" })], changing());
    expect(deskReducer(typed, change)).toBe(typed);
    const newer = after([tourOf("v2", APRIL)]);
    expect(deskReducer(newer, change)).toBe(newer);
  });

  it("er det ingenting å laste opp, står det 100 med en gang", () => {
    const desk = after([on(APRIL, { type: "send" }), on(APRIL, { type: "progress", sent: 0, total: 0 })], changing());
    expect(shownPercent(formAt(desk, APRIL))).toBe(100);
  });

  it("et bevis på vei opp kan ikke byttes ut med en endring", () => {
    const up = sending();
    expect(deskReducer(up, change)).toBe(up);
  });
});
