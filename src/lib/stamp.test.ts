import { describe, expect, it } from "vitest";
import { STAMPS, type Reaction } from "../types";
import { COMMENT_MAX, STAMP_WORDS, canStamp, stampReducer, stampStart, type StampAction, type StampState } from "./stamp";

function after(actions: StampAction[], from: StampState = stampStart(null)): StampState {
  return actions.reduce(stampReducer, from);
}

describe("STAMP_WORDS", () => {
  it("har de tre godkjente ordene, ett for hvert stempel", () => {
    expect(STAMPS.map((stamp) => STAMP_WORDS[stamp])).toEqual(["RÅTT", "GODKJENT", "TVILSOMT"]);
  });
});

describe("stempelskjemaet", () => {
  it("åpner uten noe valgt og kan ikke sendes", () => {
    const state = stampStart(null);
    expect(state).toEqual({ stamp: null, comment: "", step: "idle" });
    expect(canStamp(state)).toBe(false);
    expect(stampReducer(state, { type: "send" })).toBe(state);
  });

  it("åpner med det han stemplet sist", () => {
    const reaction: Reaction = { stamp: "tvilsomt", comment: "Tekst", stampedAt: new Date("2027-01-21T12:00:00Z") };
    const state = stampStart(reaction);
    expect(state).toEqual({ stamp: "tvilsomt", comment: "Tekst", step: "idle" });
    expect(canStamp(state)).toBe(true);
  });

  it("kan sendes når et stempel er valgt, med eller uten kommentar", () => {
    expect(canStamp(after([{ type: "stamp", stamp: "raatt" }]))).toBe(true);
    expect(canStamp(after([{ type: "comment", comment: "Tekst" }]))).toBe(false);
  });

  it("kommentaren holdes innenfor 1000 tegn", () => {
    expect(COMMENT_MAX).toBe(1000);
    expect(after([{ type: "comment", comment: "x".repeat(1200) }]).comment).toHaveLength(1000);
  });

  it("send, og så svar: tilbake til ro, med det han sendte stående", () => {
    const sending = after([{ type: "stamp", stamp: "godkjent" }, { type: "comment", comment: "Tekst" }, { type: "send" }]);
    expect(sending.step).toBe("busy");
    expect(canStamp(sending)).toBe(false);
    expect(stampReducer(sending, { type: "send" })).toBe(sending);
    const sent = stampReducer(sending, { type: "sent" });
    expect(sent).toEqual({ stamp: "godkjent", comment: "Tekst", step: "idle" });
    expect(canStamp(sent)).toBe(true);
  });

  it("uten kontakt: linja kommer, og han kan prøve igjen med det samme", () => {
    const failed = after([{ type: "stamp", stamp: "raatt" }, { type: "send" }, { type: "failed" }]);
    expect(failed.step).toBe("failed");
    expect(canStamp(failed)).toBe(true);
    expect(stampReducer(failed, { type: "send" }).step).toBe("busy");
  });

  it("linja blir borte når han endrer noe", () => {
    const failed = after([{ type: "stamp", stamp: "raatt" }, { type: "send" }, { type: "failed" }]);
    expect(stampReducer(failed, { type: "stamp", stamp: "tvilsomt" }).step).toBe("idle");
    expect(stampReducer(failed, { type: "comment", comment: "Tekst" }).step).toBe("idle");
  });

  it("det han endrer mens stempelet er på vei, blir stående uten å forstyrre sendingen", () => {
    const sending = after([{ type: "stamp", stamp: "raatt" }, { type: "send" }, { type: "comment", comment: "Tekst" }]);
    expect(sending).toEqual({ stamp: "raatt", comment: "Tekst", step: "busy" });
  });

  it("et svar som ikke hører til noen sending, endrer ingenting", () => {
    const idle = after([{ type: "stamp", stamp: "raatt" }]);
    expect(stampReducer(idle, { type: "sent" })).toBe(idle);
    expect(stampReducer(idle, { type: "failed" })).toBe(idle);
  });
});
