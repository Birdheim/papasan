import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, type RulesTestEnvironment, type TokenOptions } from "@firebase/rules-unit-testing";
import type firebase from "firebase/compat/app";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  AUDIENCE,
  BUCKET,
  GUEST_LIST,
  HERMAN,
  MINUTE,
  OTHERS,
  PAPASAN,
  STRANGER,
  UNKNOWN_ROLE,
  connect,
  fill,
  fillBucket,
  fromNow,
  googleToken,
  storedUnder,
} from "./emulator";

/* Reglene for filene (storage.rules), prøvd mot Storage-emulatoren med Firestore-emulatoren
   ved siden av: reglene slår opp rollen og beviset der.
   Hver test som skal nektes, endrer akkurat én ting fra en test som slipper gjennom. */

type Bucket = firebase.storage.Storage;

const RULES = readFileSync(new URL("../storage.rules", import.meta.url), "utf8");

const PNG = { bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), contentType: "image/png" };
const IMAGE = { contentType: "image/png" };

let env: RulesTestEnvironment;

/* Før hver test:
   01 er ikke levert, men har en fil fra et forsøk. 02 er levert og ikke delt. 03 er levert og delt.
   10 har et bevis der shared er teksten "true". annet/x ligger utenfor det reglene nevner.
   Hermans prøvebevis (trial): 01 er ikke levert, men har en fil. 02 er levert og ikke delt,
   03 er levert og delt. */
beforeAll(async () => {
  env = await connect();
});

beforeEach(async () => {
  await fill(env, {
    ...GUEST_LIST,
    "proofs/02": { deliveredAt: fromNow(-MINUTE), shared: false },
    "proofs/03": { deliveredAt: fromNow(-MINUTE), shared: true },
    "proofs/10": { deliveredAt: fromNow(-MINUTE), shared: "true" },
    "trialProofs/02": { deliveredAt: fromNow(-MINUTE), shared: false },
    "trialProofs/03": { deliveredAt: fromNow(-MINUTE), shared: true },
  });
  await fillBucket(env, {
    "proof/01/x": PNG,
    "proof/02/x": PNG,
    "proof/03/x": PNG,
    "proof/10/x": PNG,
    "trial/01/x": PNG,
    "trial/02/x": PNG,
    "trial/03/x": PNG,
    "annet/x": PNG,
  });
});

afterAll(async () => {
  await env.cleanup();
});

/** Bøtta slik den ser ut for en som er logget inn med Google og har en bekreftet adresse. */
function google(email: string, overrides: TokenOptions = {}): Bucket {
  return env.authenticatedContext(`uid-${email.toLowerCase()}`, googleToken(email, overrides)).storage(`gs://${BUCKET}`);
}

function signedOut(): Bucket {
  return env.unauthenticatedContext().storage(`gs://${BUCKET}`);
}

/** De som aldri skal slippe til. De to siste er Papasan selv, med feil i innloggingen. */
function outsiders(): [string, Bucket][] {
  return [
    ["ikke logget inn", signedOut()],
    ["fremmed", google(STRANGER)],
    ["ukjent rolle", google(UNKNOWN_ROLE)],
    ["Papasan, ubekreftet adresse", google(PAPASAN, { email_verified: false })],
    ["Papasan, med passord", google(PAPASAN, { firebase: { sign_in_provider: "password" } })],
  ];
}

/** Alle som kan tenkes å prøve seg: de fire på lista, og de som aldri skal slippe til. */
function everyone(): [string, Bucket][] {
  return [...[PAPASAN, ...OTHERS].map((email): [string, Bucket] => [email, google(email)]), ...outsiders()];
}

/** Legger en fil i bøtta forbi reglene, uten å tømme den først. */
async function place(path: string): Promise<void> {
  await env.withSecurityRulesDisabled(async (context) => {
    await context.storage(`gs://${BUCKET}`).ref(path).put(PNG.bytes, { contentType: PNG.contentType });
  });
}

/** Laster opp noen få byte, eller så mange testen ber om. */
function upload(bucket: Bucket, path: string, metadata: firebase.storage.UploadMetadata = IMAGE, size = 8): Promise<unknown> {
  return bucket.ref(path).put(new Uint8Array(size), metadata).then();
}

/** Begge måtene siden henter en fil på: adressen den vises fra, og opplysningene om den. */
function look(bucket: Bucket, path: string): Promise<unknown>[] {
  return [bucket.ref(path).getDownloadURL(), bucket.ref(path).getMetadata()];
}

async function allFail(requests: Promise<unknown>[], who = ""): Promise<void> {
  await Promise.all(requests.map((request) => assertFails(request).catch(() => expect.fail(`slapp gjennom: ${who}`))));
}

async function allSucceed(requests: Promise<unknown>[]): Promise<void> {
  await Promise.all(requests.map((request) => assertSucceeds(request)));
}

describe("Fila med reglene for Storage", () => {
  it("er den firebase.json peker på, så det som prøves her er det som legges ut", () => {
    const config = JSON.parse(readFileSync(new URL("../firebase.json", import.meta.url), "utf8"));
    expect(config.storage.rules).toBe("storage.rules");
    expect(config.emulators.storage).toEqual({ host: "127.0.0.1", port: 9199 });
  });

  it("slår opp høyst to dokumenter i Firestore i hver regel", () => {
    /* Emulatoren håndhever ikke grensen på to dokumenter, så den telles her: rollen hentes
       ett sted, og det eneste andre dokumentet er beviset. For filene i proof er det Papasans
       bevis, og for filene i trial er det prøvebeviset, aldri begge. */
    const lookups = (part: string) =>
      part.split("\n").filter((line) => !line.trim().startsWith("//") && /firestore\.(get|exists)\(/.test(line));
    expect(lookups(RULES).filter((line) => line.includes("/guests/"))).toHaveLength(1);
    const [real, trial, ...rest] = RULES.split("match /trial/{month}/{id}");
    expect(rest).toEqual([]);
    const proofs = lookups(real).filter((line) => !line.includes("/guests/"));
    expect(proofs.length).toBeGreaterThan(0);
    expect(proofs.every((line) => /\(proofPath\(month\)\)/.test(line))).toBe(true);
    expect(lookups(trial).map((line) => line.trim())).toEqual(["&& !firestore.exists(trialProofPath(month));"]);
    const documents = RULES.match(/\/databases\/\(default\)\/documents\/(\w+)\//g);
    expect([...new Set(documents)].sort()).toEqual([
      "/databases/(default)/documents/guests/",
      "/databases/(default)/documents/proofs/",
      "/databases/(default)/documents/trialProofs/",
    ]);
  });
});

describe("Hvem som får se filene", () => {
  it("Papasan ser sine egne: ikke levert, levert og delt", async () => {
    const bucket = google(PAPASAN);
    for (const month of ["01", "02", "03"]) await allSucceed(look(bucket, `proof/${month}/x`));
  });

  it("Papasan ser dem også når adressen i tokenen har store bokstaver", async () => {
    await allSucceed(look(google("Papasan@Example.COM"), "proof/02/x"));
  });

  it("Herman, mor og minstemann ser dem når beviset er delt", async () => {
    for (const email of OTHERS) await allSucceed(look(google(email), "proof/03/x"));
  });

  it("Herman, mor og minstemann ser dem ikke når beviset ikke er delt", async () => {
    for (const email of OTHERS) await allFail(look(google(email), "proof/02/x"), email);
  });

  it("Herman, mor og minstemann ser dem ikke før det er levert, og ikke når shared ikke er nøyaktig sann", async () => {
    for (const email of OTHERS) {
      await allFail(look(google(email), "proof/01/x"), email);
      await allFail(look(google(email), "proof/10/x"), email);
    }
  });

  it("Herman, mor og minstemann ser dem så snart beviset er delt", async () => {
    await env.withSecurityRulesDisabled((context) => context.firestore().doc("proofs/02").update({ shared: true }));
    for (const email of OTHERS) await allSucceed(look(google(email), "proof/02/x"));
  });

  it("ingen utenfor ser dem, selv når beviset er delt", async () => {
    for (const [who, bucket] of outsiders()) await allFail(look(bucket, "proof/03/x"), who);
    await allFail(look(google(HERMAN, { email_verified: false }), "proof/03/x"));
    await allFail(look(google(HERMAN, { firebase: { sign_in_provider: "password" } }), "proof/03/x"));
  });

  it("ingen får liste opp filene, heller ikke Papasan", async () => {
    for (const email of [PAPASAN, HERMAN]) {
      const bucket = google(email);
      await allFail([
        bucket.ref("proof/03").listAll(),
        bucket.ref("proof/03").list({ maxResults: 1 }),
        bucket.ref("proof").listAll(),
        bucket.ref().listAll(),
      ]);
    }
  });

  it("ingen ser det som ligger utenfor proof/{måned}/{fil}", async () => {
    for (const email of [PAPASAN, HERMAN]) await allFail(look(google(email), "annet/x"), email);
  });

  it("heller ikke mor, minstemann eller noen utenfor får liste opp filene", async () => {
    const others: [string, Bucket][] = [...AUDIENCE.map((email): [string, Bucket] => [email, google(email)]), ...outsiders()];
    for (const [who, bucket] of others) {
      await allFail(
        [
          bucket.ref("proof/03").listAll(),
          bucket.ref("proof/03").list({ maxResults: 1 }),
          bucket.ref("proof").listAll(),
          bucket.ref().listAll(),
        ],
        who,
      );
    }
  });

  it("ingen i det hele tatt ser det som ligger utenfor, heller ikke ett nivå over eller under en delt måned", async () => {
    await place("proof/x");
    await place("proof/03/mappe/x");
    for (const [who, bucket] of everyone()) {
      await allFail([...look(bucket, "annet/x"), ...look(bucket, "proof/x"), ...look(bucket, "proof/03/mappe/x")], who);
    }
  });

  it("slipper ikke inn med passord selv om kontoen også er koblet til Google", async () => {
    /* Det er måten han logget inn på denne gangen som teller, ikke hva kontoen er koblet til. */
    const linked = (email: string) =>
      google(email, { firebase: { sign_in_provider: "password", identities: { "google.com": ["1"], email: [email] } } });
    await allFail(look(linked(PAPASAN), "proof/03/x"), "Papasan");
    await allFail(look(linked(HERMAN), "proof/03/x"), "Herman");
    await allFail([upload(linked(PAPASAN), "proof/01/ny"), linked(PAPASAN).ref("proof/01/x").delete()], "Papasan");
    expect(await storedUnder(env, "proof/01")).toEqual(["proof/01/x"]);
  });
});

describe("Papasan laster opp", () => {
  it("får laste opp bilder og video til en måned som ikke er levert", async () => {
    const bucket = google(PAPASAN);
    await assertSucceeds(upload(bucket, "proof/01/bilde", { contentType: "image/png" }));
    await assertSucceeds(upload(bucket, "proof/01/jpeg", { contentType: "image/jpeg" }));
    await assertSucceeds(upload(bucket, "proof/01/heic", { contentType: "image/heic" }));
    await assertSucceeds(upload(bucket, "proof/01/video", { contentType: "video/mp4" }));
    await assertSucceeds(upload(bucket, "proof/01/mov", { contentType: "video/quicktime" }));
    await assertSucceeds(upload(bucket, "proof/12/bilde"));
    expect(await storedUnder(env, "proof/01")).toEqual([
      "proof/01/bilde",
      "proof/01/heic",
      "proof/01/jpeg",
      "proof/01/mov",
      "proof/01/video",
      "proof/01/x",
    ]);
  });

  it("ingen andre får laste opp: verken Herman, mor, minstemann eller noen utenfor", async () => {
    for (const email of OTHERS) await allFail([upload(google(email), "proof/01/ny")], email);
    for (const [who, bucket] of outsiders()) await allFail([upload(bucket, "proof/01/ny")], who);
    expect(await storedUnder(env, "proof/01")).toEqual(["proof/01/x"]);
  });

  it("får ikke laste opp til en måned som er levert, delt eller ikke", async () => {
    await allFail([upload(google(PAPASAN), "proof/02/ny"), upload(google(PAPASAN), "proof/03/ny")]);
  });

  it("får laste opp helt til beviset er skrevet, og ikke etter", async () => {
    await assertSucceeds(upload(google(PAPASAN), "proof/01/før"));
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc("proofs/01").set({ deliveredAt: fromNow(0), shared: false }),
    );
    await assertFails(upload(google(PAPASAN), "proof/01/etter"));
  });

  it("får ikke laste opp under et navn som ikke er en måned", async () => {
    for (const month of ["13", "1", "00", "januar", "001", "01x"]) {
      await allFail([upload(google(PAPASAN), `proof/${month}/ny`)], month);
    }
  });

  it("får ikke laste opp annet enn bilder og video", async () => {
    for (const contentType of ["text/plain", "application/pdf", "application/octet-stream", "audio/mpeg", "ximage/png"]) {
      await allFail([upload(google(PAPASAN), "proof/01/ny", { contentType })], contentType);
    }
    /* Uten noen type i det hele tatt. */
    await assertFails(google(PAPASAN).ref("proof/01/ny").put(new Uint8Array(8)).then());
  });

  it("får ikke laste opp en nettside, et skript eller et arkiv", async () => {
    for (const contentType of ["text/html", "application/xhtml+xml", "application/javascript", "text/javascript", "application/zip"]) {
      await allFail([upload(google(PAPASAN), "proof/01/ny", { contentType })], contentType);
    }
    expect(await storedUnder(env, "proof/01")).toEqual(["proof/01/x"]);
  });

  it("typene som slipper gjennom, står som bilder og video i storage.rules", () => {
    /* En type til i regelen ville ikke forsøkene over oppdaget, om det ikke var en av dem. */
    expect(RULES).toContain("request.resource.contentType.matches('image/.*|video/.*')\n");
  });

  it("får ikke skrive over en fil som ligger der", async () => {
    await assertFails(upload(google(PAPASAN), "proof/01/x"));
    await assertSucceeds(upload(google(PAPASAN), "proof/01/ny"));
    await assertFails(upload(google(PAPASAN), "proof/01/ny"));
  });

  it("får ikke endre opplysningene om en fil", async () => {
    await assertFails(google(PAPASAN).ref("proof/01/x").updateMetadata({ contentType: "video/mp4" }));
    await assertFails(google(PAPASAN).ref("proof/01/x").updateMetadata({ customMetadata: { a: "b" } }));
  });

  it("ingen får skrive over en fil eller endre opplysningene om den, verken før eller etter levering", async () => {
    /* 01 er ikke levert, 02 er levert, 03 er levert og delt. Etter levering skal ingenting endres. */
    for (const [who, bucket] of everyone()) {
      for (const month of ["01", "02", "03"]) {
        const path = `proof/${month}/x`;
        await allFail([upload(bucket, path)], `${who} ${month}`);
        await allFail(
          [
            bucket.ref(path).updateMetadata({ contentType: "video/mp4" }),
            bucket.ref(path).updateMetadata({ customMetadata: { a: "b" } }),
          ],
          `${who} ${month}`,
        );
      }
    }
  });

  it("ingen andre får legge en ny fil til et bevis som er levert, heller ikke når det er delt", async () => {
    const others: [string, Bucket][] = [...OTHERS.map((email): [string, Bucket] => [email, google(email)]), ...outsiders()];
    for (const [who, bucket] of others) {
      await allFail([upload(bucket, "proof/02/ny"), upload(bucket, "proof/03/ny")], who);
    }
    expect(await storedUnder(env, "proof/03")).toEqual(["proof/03/x"]);
  });

  it("ingen i det hele tatt får laste opp eller slette utenfor proof/{måned}/{fil}", async () => {
    for (const [who, bucket] of everyone()) {
      await allFail([upload(bucket, "annet/ny"), upload(bucket, "proof/ny"), bucket.ref("annet/x").delete()], who);
    }
    expect(await storedUnder(env, "annet")).toEqual(["annet/x"]);
  });

  it("får ikke laste opp noe annet sted", async () => {
    const bucket = google(PAPASAN);
    await allFail([
      upload(bucket, "annet/ny"),
      upload(bucket, "proof/ny"),
      upload(bucket, "proof/01/mappe/ny"),
      upload(bucket, "ny"),
      upload(bucket, "proofs/01/ny"),
    ]);
  });
});

describe("Opprydding etter en avbrutt levering", () => {
  it("Papasan får slette en fil i en måned som ikke er levert", async () => {
    await assertSucceeds(google(PAPASAN).ref("proof/01/x").delete());
    expect(await storedUnder(env, "proof/01")).toEqual([]);
  });

  it("Papasan får ikke slette noe etter levering, delt eller ikke", async () => {
    await assertFails(google(PAPASAN).ref("proof/02/x").delete());
    await assertFails(google(PAPASAN).ref("proof/03/x").delete());
    expect(await storedUnder(env, "proof/02")).toEqual(["proof/02/x"]);
  });

  it("ingen andre får slette noe", async () => {
    for (const email of OTHERS) {
      await assertFails(google(email).ref("proof/01/x").delete());
      await assertFails(google(email).ref("proof/03/x").delete());
    }
    for (const [who, bucket] of outsiders()) await allFail([bucket.ref("proof/01/x").delete()], who);
    expect(await storedUnder(env, "proof/01")).toEqual(["proof/01/x"]);
  });

  it("ingen får slette noe utenfor proof/{måned}/{fil}", async () => {
    await assertFails(google(PAPASAN).ref("annet/x").delete());
  });
});

describe("Filene i Hermans prøvebevis", () => {
  /** Alle som ikke er Herman, og Herman selv med feil i innloggingen. */
  function notHerman(): [string, Bucket][] {
    return [
      ...everyone().filter(([who]) => who !== HERMAN),
      ["Herman, ubekreftet adresse", google(HERMAN, { email_verified: false })],
      ["Herman, med passord", google(HERMAN, { firebase: { sign_in_provider: "password" } })],
    ];
  }

  it("Herman ser dem, levert eller ikke, delt eller ikke", async () => {
    const bucket = google(HERMAN);
    for (const month of ["01", "02", "03"]) await allSucceed(look(bucket, `trial/${month}/x`));
  });

  it("ingen andre ser dem, heller ikke når prøvebeviset er delt", async () => {
    for (const [who, bucket] of notHerman()) {
      for (const month of ["01", "02", "03"]) await allFail(look(bucket, `trial/${month}/x`), `${who} ${month}`);
    }
  });

  it("ingen får liste dem opp, heller ikke Herman", async () => {
    for (const [who, bucket] of everyone()) {
      await allFail(
        [bucket.ref("trial/03").listAll(), bucket.ref("trial/03").list({ maxResults: 1 }), bucket.ref("trial").listAll()],
        who,
      );
    }
  });

  it("Herman får laste opp bilder og video til en måned der prøven ikke er levert", async () => {
    const bucket = google(HERMAN);
    await assertSucceeds(upload(bucket, "trial/01/bilde"));
    await assertSucceeds(upload(bucket, "trial/01/video", { contentType: "video/quicktime" }));
    /* 10 er levert av Papasan. Det står ikke i veien for prøven. */
    await assertSucceeds(upload(bucket, "trial/10/bilde"));
    expect(await storedUnder(env, "trial/01")).toEqual(["trial/01/bilde", "trial/01/video", "trial/01/x"]);
  });

  it("med de samme grensene som for Papasan: ikke etter levering, og bare til en måned", async () => {
    const bucket = google(HERMAN);
    for (const month of ["02", "03", "13", "1", "00", "januar", "001", "01x"]) {
      await allFail([upload(bucket, `trial/${month}/ny`)], month);
    }
    await allFail([upload(bucket, "trial/ny"), upload(bucket, "trial/01/mappe/ny"), upload(bucket, "trials/01/ny")]);
  });

  it("med de samme grensene som for Papasan: ikke annet enn bilder og video, og ikke over en fil som ligger der", async () => {
    const bucket = google(HERMAN);
    for (const contentType of ["text/plain", "text/html", "application/pdf", "application/javascript", "audio/mpeg", "ximage/png"]) {
      await allFail([upload(bucket, "trial/01/ny", { contentType })], contentType);
    }
    await assertFails(upload(bucket, "trial/01/x"));
    await assertFails(bucket.ref("trial/01/x").updateMetadata({ contentType: "video/mp4" }));
    /* Kravene, også størrelsen, står ett sted og brukes to ganger. */
    expect(RULES.split("&& isNewFile(month)")).toHaveLength(3);
    expect(RULES.split("request.resource.size")).toHaveLength(2);
  });

  it("ingen andre får laste opp eller slette der, heller ikke Papasan", async () => {
    for (const [who, bucket] of notHerman()) {
      await allFail([upload(bucket, "trial/01/ny"), upload(bucket, "trial/03/ny")], who);
      await allFail([bucket.ref("trial/01/x").delete(), bucket.ref("trial/03/x").delete()], who);
    }
    expect(await storedUnder(env, "trial/01")).toEqual(["trial/01/x"]);
    expect(await storedUnder(env, "trial/03")).toEqual(["trial/03/x"]);
  });

  it("Herman får slette når som helst, også etter levering", async () => {
    for (const month of ["01", "02", "03"]) {
      await assertSucceeds(google(HERMAN).ref(`trial/${month}/x`).delete());
      expect(await storedUnder(env, `trial/${month}`)).toEqual([]);
    }
  });

  it("Herman får fortsatt ikke laste opp eller slette noe blant Papasans filer", async () => {
    const bucket = google(HERMAN);
    await allFail([upload(bucket, "proof/01/ny"), upload(bucket, "proof/12/ny")]);
    for (const month of ["01", "02", "03"]) await allFail([bucket.ref(`proof/${month}/x`).delete()], month);
    expect(await storedUnder(env, "proof/01")).toEqual(["proof/01/x"]);
  });

  it("prøvebeviset stenger ikke for Papasan: han laster opp til en måned der bare prøven er levert", async () => {
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc("trialProofs/01").set({ deliveredAt: fromNow(-MINUTE), shared: true }),
    );
    await assertSucceeds(upload(google(PAPASAN), "proof/01/ny"));
    /* Og at prøven er delt, åpner ikke filene hans for de andre. */
    for (const email of OTHERS) await allFail(look(google(email), "proof/01/ny"), email);
  });
});

describe("Grensen for hvor stor en fil kan være", () => {
  const LIMIT = 300 * 1024 * 1024;

  it("står som 300 MB i storage.rules", () => {
    expect(RULES).toContain("request.resource.size < 300 * 1024 * 1024");
  });

  /* Prøvd med ekte størrelser: to opplastinger på 300 MB til emulatoren på denne maskinen.
     Det tar et par sekunder for hver. */
  it("en fil på 300 MB minus én byte går, en fil på nøyaktig 300 MB går ikke", { timeout: 120_000 }, async () => {
    await assertSucceeds(upload(google(PAPASAN), "proof/01/under", { contentType: "video/mp4" }, LIMIT - 1));
    await assertFails(upload(google(PAPASAN), "proof/01/paa", { contentType: "video/mp4" }, LIMIT));
    expect(await storedUnder(env, "proof/01")).toEqual(["proof/01/under", "proof/01/x"]);
  });
});
