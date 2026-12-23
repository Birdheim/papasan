import { describe, expect, it } from "vitest";
import type { ProofStatus, Reaction, Role, TourMonth } from "../types";
import { ROLES } from "../types";
import { stubParts } from "./stub";

const challenge = { title: "Test januar", text: "Tekst" };
const delivered = new Date("2027-01-20T12:00:00Z");
const unshared: ProofStatus = { deliveredAt: delivered, shared: false };
const shared: ProofStatus = { deliveredAt: delivered, shared: true };
const reaction: Reaction = { stamp: "godkjent", comment: "Tekst", stampedAt: new Date("2027-01-21T12:00:00Z") };

function month(proof: ProofStatus | null = null, stamped: Reaction | null = null): TourMonth {
  return { n: 1, challenge, proof, reaction: stamped };
}

const audience: Role[] = ["mor", "minstemann"];
const others: Role[] = ["herman", "mor", "minstemann"];

describe("stubParts med opplastingen av", () => {
  it("Papasan ser skjemaet på en åpen måned, og ikke noe annet", () => {
    expect(stubParts(month(), "papasan", false)).toEqual(stubParts(month(), "papasan", true));
    expect(stubParts({ ...month(), challenge: null }, "papasan", false)).toBeNull();
  });

  it("ingen andre har noen talong, og et levert bevis vises ikke for noen", () => {
    for (const role of others) expect(stubParts(month(), role, false)).toBeNull();
    for (const role of ROLES) {
      for (const m of [month(unshared), month(shared), month(shared, reaction)]) {
        expect(stubParts(m, role, false)).toBeNull();
      }
    }
  });
});

describe("stubParts med bryteren på", () => {
  it("en låst billett har ingen talong", () => {
    for (const role of ROLES) {
      expect(stubParts({ n: 1, challenge: null, proof: null, reaction: null }, role, true)).toBeNull();
      expect(stubParts({ n: 1, challenge: null, proof: shared, reaction }, role, true)).toBeNull();
    }
  });

  it("åpen måned uten bevis: Papasan får skjemaet, og ikke noe annet", () => {
    expect(stubParts(month(), "papasan", true)).toEqual({
      form: true,
      waits: false,
      sharing: null,
      content: false,
      reaction: false,
      stampForm: false,
      change: false,
    });
  });

  it("åpen måned som ikke kan leveres ennå: Papasan får linja om når, og ikke noe skjema", () => {
    const parts = stubParts(month(), "papasan", true, true);
    expect(parts).toMatchObject({ waits: true, form: false, content: false, change: false });
    for (const role of others) expect(stubParts(month(), role, true, true)).toBeNull();
    /* Er det levert likevel, vises beviset som ellers. */
    expect(stubParts(month(shared), "papasan", true, true)).toEqual(stubParts(month(shared), "papasan", true));
  });

  it("åpen måned uten bevis: de andre får ingenting", () => {
    for (const role of others) expect(stubParts(month(), role, true)).toBeNull();
  });

  it("Papasan, levert men ikke delt: beviset sitt, og knappen for å dele", () => {
    expect(stubParts(month(unshared), "papasan", true)).toEqual({
      form: false,
      waits: false,
      sharing: "private",
      content: true,
      reaction: false,
      stampForm: false,
      change: true,
    });
  });

  it("Papasan, delt: beviset sitt og at det er delt, og stempelet når det finnes", () => {
    expect(stubParts(month(shared), "papasan", true)).toEqual({
      form: false,
      waits: false,
      sharing: "shared",
      content: true,
      reaction: false,
      stampForm: false,
      change: true,
    });
    expect(stubParts(month(shared, reaction), "papasan", true)).toEqual({
      form: false,
      waits: false,
      sharing: "shared",
      content: true,
      reaction: true,
      stampForm: false,
      change: true,
    });
  });

  it("ikke delt: Herman, mor og minstemann ser ingenting mer enn GJORT", () => {
    for (const role of others) expect(stubParts(month(unshared), role, true)).toBeNull();
  });

  it("delt: mor og minstemann ser beviset, og stempelet når det finnes", () => {
    for (const role of audience) {
      expect(stubParts(month(shared), role, true)).toEqual({
        form: false,
        waits: false,
        sharing: null,
        content: true,
        reaction: false,
        stampForm: false,
        change: false,
      });
      expect(stubParts(month(shared, reaction), role, true)?.reaction).toBe(true);
    }
  });

  it("delt: Herman ser beviset og får stemple, første gang og på nytt", () => {
    expect(stubParts(month(shared), "herman", true)).toEqual({
      form: false,
      waits: false,
      sharing: null,
      content: true,
      reaction: false,
      stampForm: true,
      change: false,
    });
    expect(stubParts(month(shared, reaction), "herman", true)).toEqual({
      form: false,
      waits: false,
      sharing: null,
      content: true,
      reaction: true,
      stampForm: true,
      change: false,
    });
  });

  it("bare Papasan får skjemaet og delingen, og bare Herman får stemple", () => {
    const months = [month(), month(unshared), month(shared), month(shared, reaction)];
    for (const role of ROLES) {
      for (const m of months) {
        const parts = stubParts(m, role, true);
        if (role !== "papasan") {
          expect(parts?.form ?? false).toBe(false);
          expect(parts?.sharing ?? null).toBeNull();
          expect(parts?.change ?? false).toBe(false);
        }
        if (role !== "herman") expect(parts?.stampForm ?? false).toBe(false);
      }
    }
  });

  it("et skjult bevis har ingen talong: måneden er levert, men Herman får ikke lese beviset", () => {
    for (const role of ROLES) {
      expect(stubParts(month({ ...unshared, hidden: true }), role, true), role).toBeNull();
      expect(stubParts(month({ ...unshared, hidden: true }), role, false), role).toBeNull();
    }
  });

  it("et prøvebevis er som Papasans eget: det vises, og kan deles", () => {
    for (const proof of [unshared, shared]) {
      const parts = stubParts(month({ ...proof, trial: true }), "papasan", true);
      expect(parts).not.toBeNull();
      expect(parts).toEqual(stubParts(month(proof), "papasan", true));
    }
  });

  it("skjemaet og beviset står aldri samtidig", () => {
    const months = [month(), month(unshared), month(shared), month(shared, reaction)];
    for (const role of ROLES) {
      for (const m of months) {
        const parts = stubParts(m, role, true);
        if (parts) expect(parts.form && parts.content).toBe(false);
      }
    }
  });
});
