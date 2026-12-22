import { describe, expect, it } from "vitest";
import { createCourier, type CourierEvents, type Failure, type Progress, type Running } from "./courier";

class Cancelled extends Error {}
class Refused extends Error {}

const failureOf = (error: unknown): Failure =>
  error instanceof Cancelled ? "cancelled" : error instanceof Refused ? "refused" : "failed";

/** En liksomlevering som testen styrer: når den blir ferdig, og hva som skjer ved cancel(). */
function fakeDelivery() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  let report: (progress: Progress) => void = () => {};
  const done = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  const state = { cancels: 0 };
  const start = (onProgress: (progress: Progress) => void): Running => {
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

/** Skriver ned alt budet sier fra om, i rekkefølge. */
function recorder() {
  const log: string[] = [];
  const events: CourierEvents = {
    started: () => log.push("started"),
    progress: (progress) => log.push(`progress ${progress.sent}/${progress.total}`),
    delivered: () => log.push("delivered"),
    stopped: (why) => log.push(`stopped ${why}`),
    deliveredLate: () => log.push("deliveredLate"),
  };
  return { log, events };
}

/** Lar løftene som er avgjort, få sagt fra. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("budet", () => {
  it("en levering som går bra: i gang, framdrift, levert", async () => {
    const courier = createCourier();
    const delivery = fakeDelivery();
    const { log, events } = recorder();
    expect(courier.send(delivery.start, events, failureOf)).toBe(true);
    delivery.report({ sent: 10, total: 100 });
    delivery.report({ sent: 100, total: 100 });
    delivery.resolve();
    await settle();
    expect(log).toEqual(["started", "progress 10/100", "progress 100/100", "delivered"]);
  });

  it("framdrift som meldes med en gang leveringen starter, kommer med, etter started", () => {
    const courier = createCourier();
    const { log, events } = recorder();
    courier.send(
      (onProgress) => {
        onProgress({ sent: 0, total: 100 });
        return { done: new Promise<void>(() => {}), cancel() {} };
      },
      events,
      failureOf,
    );
    expect(log).toEqual(["started", "progress 0/100"]);
  });

  it("ett forsøk om gangen: et nytt mens det første går, starter ingenting", () => {
    const courier = createCourier();
    const first = fakeDelivery();
    const second = fakeDelivery();
    const one = recorder();
    const two = recorder();
    let secondStarted = false;
    expect(courier.send(first.start, one.events, failureOf)).toBe(true);
    expect(
      courier.send(
        (onProgress) => {
          secondStarted = true;
          return second.start(onProgress);
        },
        two.events,
        failureOf,
      ),
    ).toBe(false);
    expect(secondStarted).toBe(false);
    expect(two.log).toEqual([]);
  });

  it("uten kontakt: stoppet som failed, og et nytt forsøk kan starte", async () => {
    const courier = createCourier();
    const delivery = fakeDelivery();
    const { log, events } = recorder();
    courier.send(delivery.start, events, failureOf);
    delivery.reject(new Error("nett"));
    await settle();
    expect(log).toEqual(["started", "stopped failed"]);

    const again = fakeDelivery();
    const next = recorder();
    expect(courier.send(again.start, next.events, failureOf)).toBe(true);
    again.resolve();
    await settle();
    expect(next.log).toEqual(["started", "delivered"]);
  });

  it("nektet av serveren: stoppet som refused", async () => {
    const courier = createCourier();
    const delivery = fakeDelivery();
    const { log, events } = recorder();
    courier.send(delivery.start, events, failureOf);
    delivery.reject(new Refused());
    await settle();
    expect(log).toEqual(["started", "stopped refused"]);
  });

  it("AVBRYT: opplastingen stoppes, og skjemaet får vite det med en gang", () => {
    const courier = createCourier();
    const delivery = fakeDelivery();
    const { log, events } = recorder();
    courier.send(delivery.start, events, failureOf);
    courier.cancel();
    expect(delivery.state.cancels).toBe(1);
    expect(log).toEqual(["started", "stopped cancelled"]);
  });

  it("etter AVBRYT sier den avbrutte opplastingen ikke mer til skjemaet", async () => {
    const courier = createCourier();
    const delivery = fakeDelivery();
    const { log, events } = recorder();
    courier.send(delivery.start, events, failureOf);
    courier.cancel();
    delivery.report({ sent: 90, total: 100 });
    delivery.reject(new Cancelled());
    await settle();
    expect(log).toEqual(["started", "stopped cancelled"]);
  });

  it("AVBRYT som kom for sent: ble beviset skrevet likevel, får siden vite det", async () => {
    const courier = createCourier();
    const delivery = fakeDelivery();
    const { log, events } = recorder();
    courier.send(delivery.start, events, failureOf);
    courier.cancel();
    delivery.resolve();
    await settle();
    expect(log).toEqual(["started", "stopped cancelled", "deliveredLate"]);
  });

  it("etter AVBRYT kan han levere på nytt, og det gamle forsøket blander seg ikke inn", async () => {
    const courier = createCourier();
    const old = fakeDelivery();
    const first = recorder();
    courier.send(old.start, first.events, failureOf);
    courier.cancel();

    const fresh = fakeDelivery();
    const second = recorder();
    expect(courier.send(fresh.start, second.events, failureOf)).toBe(true);
    old.report({ sent: 50, total: 100 });
    old.reject(new Error("nett"));
    await settle();
    fresh.report({ sent: 20, total: 100 });
    fresh.resolve();
    await settle();
    expect(first.log).toEqual(["started", "stopped cancelled"]);
    expect(second.log).toEqual(["started", "progress 20/100", "delivered"]);
  });

  it("opplastingen sier selv at den ble avbrutt: stoppet som cancelled", async () => {
    const courier = createCourier();
    const delivery = fakeDelivery();
    const { log, events } = recorder();
    courier.send(delivery.start, events, failureOf);
    delivery.reject(new Cancelled());
    await settle();
    expect(log).toEqual(["started", "stopped cancelled"]);
  });

  it("AVBRYT uten noe i gang gjør ingenting", () => {
    const courier = createCourier();
    expect(() => courier.cancel()).not.toThrow();
    expect(() => courier.drop()).not.toThrow();
  });

  it("kommer leveringen aldri i gang, stoppes den som failed og et nytt forsøk kan starte", () => {
    const courier = createCourier();
    const { log, events } = recorder();
    expect(
      courier.send(
        () => {
          throw new Error("feil");
        },
        events,
        failureOf,
      ),
    ).toBe(true);
    expect(log).toEqual(["started", "stopped failed"]);
    const next = recorder();
    expect(courier.send(fakeDelivery().start, next.events, failureOf)).toBe(true);
  });

  it("skjemaet er borte: opplastingen stoppes, og ingen får høre mer", async () => {
    const courier = createCourier();
    const delivery = fakeDelivery();
    const { log, events } = recorder();
    courier.send(delivery.start, events, failureOf);
    courier.drop();
    expect(delivery.state.cancels).toBe(1);
    delivery.report({ sent: 50, total: 100 });
    delivery.reject(new Cancelled());
    await settle();
    expect(log).toEqual(["started"]);
  });

  it("skjemaet er borte, men beviset ble skrevet: siden får vite det", async () => {
    const courier = createCourier();
    const delivery = fakeDelivery();
    const { log, events } = recorder();
    courier.send(delivery.start, events, failureOf);
    courier.drop();
    delivery.resolve();
    await settle();
    expect(log).toEqual(["started", "deliveredLate"]);
  });

  it("når leveringen er ferdig, er det ingenting igjen å avbryte", async () => {
    const courier = createCourier();
    const delivery = fakeDelivery();
    const { log, events } = recorder();
    courier.send(delivery.start, events, failureOf);
    delivery.resolve();
    await settle();
    courier.cancel();
    courier.drop();
    expect(delivery.state.cancels).toBe(0);
    expect(log).toEqual(["started", "delivered"]);
  });
});
