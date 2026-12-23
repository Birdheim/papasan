import { describe, expect, it } from "vitest";
import table from "./opens-at.json";
import { deadlineDay, deliveryDay, isBeforeTour, isOpenAt, openingDay, opensAt, osloDate, waitsAt } from "./schedule";

/** Klokka i Norge på et tidspunkt, regnet ut uten hjelp fra koden som testes. */
function oslo(when: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Oslo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(when);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    time: `${get("hour")}:${get("minute")}:${get("second")}`,
  };
}

describe("åpningstidene", () => {
  it("er tolv, og hver er et gyldig tidspunkt skrevet i UTC", () => {
    expect(table).toHaveLength(12);
    for (const iso of table) expect(new Date(iso).toISOString()).toBe(iso);
  });

  it("er alle midnatt norsk tid", () => {
    for (let n = 1; n <= 12; n++) expect(oslo(opensAt(n)).time).toBe("0:0:0");
  });

  it("januar åpner julaften 2026", () => {
    expect(oslo(opensAt(1))).toMatchObject({ year: 2026, month: 12, day: 24 });
  });

  it("februar til desember åpner den 1. i måneden sin i 2027", () => {
    for (let n = 2; n <= 12; n++) {
      expect(oslo(opensAt(n))).toMatchObject({ year: 2027, month: n, day: 1 });
    }
  });

  it("kommer i rekkefølge", () => {
    for (let n = 2; n <= 12; n++) {
      expect(opensAt(n).getTime()).toBeGreaterThan(opensAt(n - 1).getTime());
    }
  });
});

describe("romjula", () => {
  const LAST = new Date("2026-12-31T22:59:59Z");
  const FIRST = new Date("2026-12-31T23:00:00Z");

  it("lydprøven åpner sammen med januar", () => {
    expect(opensAt(0)).toEqual(opensAt(1));
    expect(isOpenAt(0, new Date("2026-12-23T22:59:59Z"))).toBe(false);
    expect(isOpenAt(0, new Date("2026-12-23T23:00:00Z"))).toBe(true);
  });

  it("januar kan leveres fra midnatt norsk tid natt til 1. januar", () => {
    expect(oslo(FIRST)).toEqual({ year: 2027, month: 1, day: 1, time: "0:0:0" });
    expect(waitsAt(1, opensAt(1))).toBe(true);
    expect(waitsAt(1, LAST)).toBe(true);
    expect(waitsAt(1, FIRST)).toBe(false);
    expect(deliveryDay()).toBe("1. januar");
  });

  it("ingen andre må vente, og lydprøven kan leveres med en gang", () => {
    for (const n of [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) expect(waitsAt(n, opensAt(n)), String(n)).toBe(false);
  });

  it("hilsenen henger til turnéen starter", () => {
    expect(isBeforeTour(new Date("2026-12-23T18:00:00Z"))).toBe(true);
    expect(isBeforeTour(LAST)).toBe(true);
    expect(isBeforeTour(FIRST)).toBe(false);
  });
});

describe("isOpenAt", () => {
  it("januar er stengt sekundet før julaften og åpen fra midnatt", () => {
    expect(isOpenAt(1, new Date("2026-12-23T22:59:59Z"))).toBe(false);
    expect(isOpenAt(1, new Date("2026-12-23T23:00:00Z"))).toBe(true);
  });

  it("på julaften er bare januar åpen", () => {
    const eve = new Date("2026-12-24T17:00:00Z");
    expect(isOpenAt(1, eve)).toBe(true);
    for (let n = 2; n <= 12; n++) expect(isOpenAt(n, eve)).toBe(false);
  });

  it("april åpner ved norsk midnatt også etter at klokka er stilt til sommertid", () => {
    expect(isOpenAt(4, new Date("2027-03-31T21:59:59Z"))).toBe(false);
    expect(isOpenAt(4, new Date("2027-03-31T22:00:00Z"))).toBe(true);
  });

  it("november åpner ved norsk midnatt etter at klokka er stilt tilbake", () => {
    expect(isOpenAt(11, new Date("2027-10-31T22:59:59Z"))).toBe(false);
    expect(isOpenAt(11, new Date("2027-10-31T23:00:00Z"))).toBe(true);
  });

  it("alt er åpent etter turnéåret", () => {
    for (let n = 1; n <= 12; n++) expect(isOpenAt(n, new Date("2028-01-15T12:00:00Z"))).toBe(true);
  });
});

describe("datoene som står på siden", () => {
  it("åpningsdagen", () => {
    expect(openingDay(1)).toBe("24. desember");
    expect(openingDay(2)).toBe("1. februar");
    expect(openingDay(3)).toBe("1. mars");
    expect(openingDay(12)).toBe("1. desember");
  });

  it("fristen er siste dag i måneden", () => {
    expect(deadlineDay(1)).toBe("31. januar");
    expect(deadlineDay(2)).toBe("28. februar");
    expect(deadlineDay(4)).toBe("30. april");
    expect(deadlineDay(12)).toBe("31. desember");
  });

  it("en dato skrives etter norsk tid, ikke etter UTC", () => {
    expect(osloDate(new Date("2027-01-31T23:30:00Z"))).toBe("1. februar");
    expect(osloDate(new Date("2026-12-28T10:00:00Z"))).toBe("28. desember");
  });
});
