import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, type RulesTestEnvironment, type TokenOptions } from "@firebase/rules-unit-testing";
import firebase from "firebase/compat/app";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AUDIENCE,
  HERMAN,
  HOUR,
  MINSTEMANN,
  MINUTE,
  MOR,
  PAPASAN,
  STRANGER,
  THUMB,
  YEAR,
  connect,
  fill,
  fromNow,
} from "./emulator";

/* Sikkerhetsreglene, prøvd mot Firestore-emulatoren. Numrene i overskriftene er numrene i
   lista over hva reglene skal holde. Overskriftene uten nummer kommer i tillegg.
   Hver test leser eller skriver som én bestemt person. */

type Db = firebase.firestore.Firestore;

const SERVER = { source: "server" } as const;

let env: RulesTestEnvironment;

/* Månedene i databasen:
   01 åpnet for en time siden, 02 åpner om et år, 03 finnes ikke,
   04 åpner om ett minutt, 05 åpnet for ett sekund siden, 06 mangler opensAt, 07 har tekst i opensAt.
   Utenom det reglene nevner ligger tre dokumenter: ett under en måned, ett under et bevis og
   ett i en samling for seg. Ingen skal komme til dem. */
beforeAll(async () => {
  env = await connect();
  await fill(env, {
    [`guests/${PAPASAN}`]: { role: "papasan" },
    [`guests/${HERMAN}`]: { role: "herman" },
    [`guests/${MOR}`]: { role: "mor" },
    [`guests/${MINSTEMANN}`]: { role: "minstemann" },
    "guests/ukjent-rolle@example.com": { role: "roadie" },
    "guests/Store@Example.com": { role: "papasan" },
    "months/01": { title: "Test januar", text: "Tekst januar", opensAt: fromNow(-HOUR) },
    "months/02": { title: "Test februar", text: "Tekst februar", opensAt: fromNow(YEAR) },
    "months/04": { title: "Test april", text: "Tekst april", opensAt: fromNow(MINUTE) },
    "months/05": { title: "Test mai", text: "Tekst mai", opensAt: fromNow(-1000) },
    "months/06": { title: "Test juni", text: "Tekst juni" },
    "months/07": { title: "Test juli", text: "Tekst juli", opensAt: "2020-01-01T00:00:00.000Z" },
    "proofs/01": { deliveredAt: fromNow(-MINUTE), shared: false },
    "proofContents/01": { text: "Tekst", files: [{ path: "proof/01/a", type: "image/png", size: 1 }], thumb: THUMB },
    "months/01/notater/a": { title: "Test notat", text: "Tekst notat", opensAt: fromNow(-HOUR) },
    "proofs/01/filer/a": { deliveredAt: fromNow(-MINUTE), shared: true },
    "annet/sted": { a: 1 },
  });
});

afterAll(async () => {
  await env.cleanup();
});

/** Databasen slik den ser ut for en som er logget inn med Google og har en bekreftet adresse. */
function google(email: string, overrides: TokenOptions = {}): Db {
  return env
    .authenticatedContext(`uid-${email.toLowerCase()}`, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: "google.com", identities: { "google.com": ["1"], email: [email] } },
      ...overrides,
    })
    .firestore();
}

/** Skrivingene ingen får gjøre, i alle samlingene. Januar er levert og ikke delt her. Det Papasan
    kan gjøre med det (dele, endre og ta bort), prøves i proof-rules.emu.ts. */
function everyWrite(db: Db): Promise<unknown>[] {
  const month = { title: "Test", text: "Tekst", opensAt: fromNow(-HOUR) };
  const proof = { deliveredAt: fromNow(0), shared: true };
  const content = { text: "Tekst", files: [{ path: "proof/01/a", type: "image/png", size: 1 }], thumb: THUMB };
  const reaction = { stamp: "godkjent", comment: "Tekst", stampedAt: firebase.firestore.FieldValue.serverTimestamp() };
  return [
    db.doc("guests/ny@example.com").set({ role: "papasan" }),
    db.doc(`guests/${PAPASAN}`).set({ role: "herman" }),
    db.doc(`guests/${PAPASAN}`).update({ role: "herman" }),
    db.doc(`guests/${PAPASAN}`).delete(),
    db.doc(`guests/${HERMAN}`).update({ role: "papasan" }),
    db.doc(`guests/${STRANGER}`).set({ role: "papasan" }),
    db.doc("months/01").set(month),
    db.doc("months/01").update({ text: "Ny tekst" }),
    db.doc("months/01").delete(),
    db.doc("months/02").update({ opensAt: fromNow(-HOUR) }),
    db.doc("months/03").set(month),
    db.collection("months").add(month),
    db.doc("proofs/01").set(proof),
    db.doc("proofs/01").update({ shared: false }),
    db.doc("proofs/01").update({ deliveredAt: fromNow(0) }),
    db.doc("proofs/01").delete(),
    db.doc("proofs/02").set(proof),
    db.collection("proofs").add(proof),
    db.doc("proofContents/01").set(content),
    db.doc("proofContents/02").set(content),
    db.collection("proofContents").add(content),
    db.doc("reactions/01").set(reaction),
    db.doc("reactions/02").set(reaction),
    db.collection("reactions").add(reaction),
    db.doc("annet/sted").set({ a: 1 }),
  ];
}

/** Alle måtene å lese månedene og bevisene på. */
function everyTourRead(db: Db): Promise<unknown>[] {
  return [
    db.doc("months/01").get(SERVER),
    db.doc("months/02").get(SERVER),
    db.doc("months/03").get(SERVER),
    db.collection("months").get(SERVER),
    db.collection("months").where("opensAt", "<=", fromNow(0)).get(SERVER),
    db.doc("proofs/01").get(SERVER),
    db.doc("proofs/02").get(SERVER),
    db.collection("proofs").get(SERVER),
  ];
}

async function allFail(requests: Promise<unknown>[]): Promise<void> {
  await Promise.all(requests.map((request) => assertFails(request)));
}

describe("Fila med reglene", () => {
  it("er den firebase.json peker på, så det som prøves her er det som legges ut", () => {
    /* Testene laster firestore.rules selv (rules-tests/emulator.ts). Utleggingen og
       npm run emulators bruker fila firebase.json peker på. De to må være den samme. */
    const config = JSON.parse(readFileSync(new URL("../firebase.json", import.meta.url), "utf8"));
    expect(config.firestore.rules).toBe("firestore.rules");
  });
});

describe("1. Ikke logget inn", () => {
  it("får ikke lese noe", async () => {
    const db = env.unauthenticatedContext().firestore();
    await allFail([
      db.doc(`guests/${PAPASAN}`).get(SERVER),
      db.doc(`guests/${STRANGER}`).get(SERVER),
      db.collection("guests").get(SERVER),
      ...everyTourRead(db),
      db.doc("annet/sted").get(SERVER),
    ]);
  });

  it("får ikke skrive noe", async () => {
    await allFail(everyWrite(env.unauthenticatedContext().firestore()));
  });
});

describe("2. Logget inn med Google, men ikke på lista", () => {
  it("får slå opp seg selv, og finner ingenting", async () => {
    const own = await assertSucceeds(google(STRANGER).doc(`guests/${STRANGER}`).get(SERVER));
    expect(own.exists).toBe(false);
  });

  it("får ikke slå opp andre eller lese lista", async () => {
    const db = google(STRANGER);
    await allFail([
      db.doc(`guests/${PAPASAN}`).get(SERVER),
      db.doc(`guests/${HERMAN}`).get(SERVER),
      db.collection("guests").get(SERVER),
    ]);
  });

  it("får ikke lese måneder eller bevis", async () => {
    await allFail(everyTourRead(google(STRANGER)));
  });

  it("får ikke skrive noe, heller ikke sette seg selv på lista", async () => {
    await allFail(everyWrite(google(STRANGER)));
  });

  it("får ikke sette seg selv på lista, uansett hvilken rolle han velger", async () => {
    const own = google(STRANGER).doc(`guests/${STRANGER}`);
    for (const role of ["papasan", "herman", "mor", "minstemann"]) await assertFails(own.set({ role }));
  });
});

describe("3. Papasan", () => {
  it("får lese en måned som har åpnet", async () => {
    const january = await assertSucceeds(google(PAPASAN).doc("months/01").get(SERVER));
    expect(january.data()).toMatchObject({ title: "Test januar", text: "Tekst januar" });
  });

  it("får ikke lese en måned som åpner i framtida", async () => {
    await assertFails(google(PAPASAN).doc("months/02").get(SERVER));
  });

  it("får ikke lese en måned som ikke har noe dokument", async () => {
    await assertFails(google(PAPASAN).doc("months/03").get(SERVER));
  });

  it("får ikke lese en måned der opensAt mangler eller ikke er et tidspunkt", async () => {
    await assertFails(google(PAPASAN).doc("months/06").get(SERVER));
    await assertFails(google(PAPASAN).doc("months/07").get(SERVER));
  });

  it("får ikke lese hele samlingen, verken uten eller med where på opensAt", async () => {
    const months = google(PAPASAN).collection("months");
    await allFail([
      months.get(SERVER),
      months.where("opensAt", "<=", fromNow(0)).get(SERVER),
      months.where("opensAt", "<=", fromNow(-2 * HOUR)).get(SERVER),
      months.orderBy("opensAt").limit(1).get(SERVER),
    ]);
  });

  it("får lese bevisene, ett og ett og alle i ett", async () => {
    const db = google(PAPASAN);
    const one = await assertSucceeds(db.doc("proofs/01").get(SERVER));
    expect(one.data()).toMatchObject({ shared: false });
    const none = await assertSucceeds(db.doc("proofs/02").get(SERVER));
    expect(none.exists).toBe(false);
    const all = await assertSucceeds(db.collection("proofs").get(SERVER));
    expect(all.docs.map((proof) => proof.id)).toEqual(["01"]);
  });

  it("får ikke skrive noe i guests, months eller proofs", async () => {
    await allFail(everyWrite(google(PAPASAN)));
  });
});

describe("4. Herman", () => {
  it("får lese hver måned, uansett når den åpner", async () => {
    const db = google(HERMAN);
    for (const id of ["01", "02", "04", "05", "06", "07"]) {
      const month = await assertSucceeds(db.doc(`months/${id}`).get(SERVER));
      expect(month.exists, id).toBe(true);
    }
    const missing = await assertSucceeds(db.doc("months/03").get(SERVER));
    expect(missing.exists).toBe(false);
  });

  it("får lese hele samlingen i ett, også med where", async () => {
    const months = google(HERMAN).collection("months");
    const all = await assertSucceeds(months.get(SERVER));
    expect(all.docs.map((month) => month.id)).toEqual(["01", "02", "04", "05", "06", "07"]);
    const coming = await assertSucceeds(months.where("opensAt", ">", fromNow(HOUR)).get(SERVER));
    expect(coming.docs.map((month) => month.id)).toEqual(["02"]);
  });

  it("får lese bevisene", async () => {
    const all = await assertSucceeds(google(HERMAN).collection("proofs").get(SERVER));
    expect(all.size).toBe(1);
  });

  it("får ikke skrive noe fra siden", async () => {
    await allFail(everyWrite(google(HERMAN)));
  });
});

describe("Mor og minstemann ser det samme som Papasan", () => {
  it("får lese en måned som har åpnet", async () => {
    for (const email of AUDIENCE) {
      const january = await assertSucceeds(google(email).doc("months/01").get(SERVER));
      expect(january.data(), email).toMatchObject({ title: "Test januar", text: "Tekst januar" });
    }
  });

  it("får ikke lese en måned som åpner i framtida, som mangler, eller som har feil i opensAt", async () => {
    for (const email of AUDIENCE) {
      const db = google(email);
      await allFail([
        db.doc("months/02").get(SERVER),
        db.doc("months/03").get(SERVER),
        db.doc("months/06").get(SERVER),
        db.doc("months/07").get(SERVER),
      ]);
    }
  });

  it("får ikke lese hele samlingen, verken uten eller med where på opensAt", async () => {
    for (const email of AUDIENCE) {
      const months = google(email).collection("months");
      await allFail([
        months.get(SERVER),
        months.where("opensAt", "<=", fromNow(0)).get(SERVER),
        months.orderBy("opensAt").limit(1).get(SERVER),
      ]);
    }
  });

  it("får lese bevisene, ett og ett og alle i ett", async () => {
    for (const email of AUDIENCE) {
      const db = google(email);
      const one = await assertSucceeds(db.doc("proofs/01").get(SERVER));
      expect(one.data(), email).toMatchObject({ shared: false });
      const all = await assertSucceeds(db.collection("proofs").get(SERVER));
      expect(all.docs.map((proof) => proof.id)).toEqual(["01"]);
    }
  });

  it("får slå opp seg selv, og ingen andre", async () => {
    const mor = await assertSucceeds(google(MOR).doc(`guests/${MOR}`).get(SERVER));
    expect(mor.data()).toEqual({ role: "mor" });
    const minstemann = await assertSucceeds(google(MINSTEMANN).doc(`guests/${MINSTEMANN}`).get(SERVER));
    expect(minstemann.data()).toEqual({ role: "minstemann" });
    await allFail([
      google(MOR).doc(`guests/${PAPASAN}`).get(SERVER),
      google(MOR).doc(`guests/${MINSTEMANN}`).get(SERVER),
      google(MINSTEMANN).doc(`guests/${HERMAN}`).get(SERVER),
      google(MOR).collection("guests").get(SERVER),
      google(MINSTEMANN).collection("guests").get(SERVER),
    ]);
  });

  it("får ikke skrive noe", async () => {
    for (const email of AUDIENCE) await allFail(everyWrite(google(email)));
  });

  it("slipper ikke inn uten bekreftet adresse eller med en annen innlogging enn Google", async () => {
    for (const email of AUDIENCE) {
      const unverified = google(email, { email_verified: false });
      await allFail([unverified.doc(`guests/${email}`).get(SERVER), ...everyTourRead(unverified)]);
      const password = google(email, { firebase: { sign_in_provider: "password" } });
      await allFail([password.doc(`guests/${email}`).get(SERVER), ...everyTourRead(password)]);
    }
  });
});

describe("5. På lista, men adressen er ikke bekreftet", () => {
  it("slipper ikke inn, verken som Papasan eller Herman", async () => {
    for (const email of [PAPASAN, HERMAN]) {
      const db = google(email, { email_verified: false });
      await allFail([db.doc(`guests/${email}`).get(SERVER), ...everyTourRead(db), ...everyWrite(db)]);
    }
  });

  it("slipper ikke inn når email_verified mangler helt", async () => {
    const db = env
      .authenticatedContext("uid-uten", { email: HERMAN, firebase: { sign_in_provider: "google.com" } })
      .firestore();
    await allFail([db.doc(`guests/${HERMAN}`).get(SERVER), ...everyTourRead(db)]);
  });
});

describe("6. På lista, men logget inn på en annen måte enn med Google", () => {
  it("slipper ikke inn med passord, telefon, egen token, anonymt eller en annen tjeneste", async () => {
    for (const provider of ["password", "phone", "custom", "anonymous", "apple.com", "facebook.com"] as const) {
      const db = google(HERMAN, { firebase: { sign_in_provider: provider } });
      await allFail([db.doc(`guests/${HERMAN}`).get(SERVER), ...everyTourRead(db), ...everyWrite(db)]);
    }
  });

  it("slipper ikke inn uten noen adresse i det hele tatt", async () => {
    const db = env.authenticatedContext("uid-ingen").firestore();
    await allFail([db.doc(`guests/${HERMAN}`).get(SERVER), ...everyTourRead(db)]);
  });

  it("slipper ikke inn med passord selv om kontoen også er koblet til Google", async () => {
    /* Det er måten han logget inn på denne gangen som teller, ikke hva kontoen er koblet til. */
    for (const email of [PAPASAN, HERMAN]) {
      const db = google(email, {
        firebase: { sign_in_provider: "password", identities: { "google.com": ["1"], email: [email] } },
      });
      await allFail([db.doc(`guests/${email}`).get(SERVER), ...everyTourRead(db), ...everyWrite(db)]);
    }
  });
});

describe("7. Gjestelista", () => {
  it("hver gjest får slå opp seg selv", async () => {
    const papasan = await assertSucceeds(google(PAPASAN).doc(`guests/${PAPASAN}`).get(SERVER));
    expect(papasan.data()).toEqual({ role: "papasan" });
    const herman = await assertSucceeds(google(HERMAN).doc(`guests/${HERMAN}`).get(SERVER));
    expect(herman.data()).toEqual({ role: "herman" });
  });

  it("ingen får slå opp den andre", async () => {
    await assertFails(google(PAPASAN).doc(`guests/${HERMAN}`).get(SERVER));
    await assertFails(google(HERMAN).doc(`guests/${PAPASAN}`).get(SERVER));
  });

  it("ingen får lese hele lista", async () => {
    for (const email of [PAPASAN, HERMAN]) {
      const guests = google(email).collection("guests");
      await allFail([guests.get(SERVER), guests.where("role", "==", "papasan").get(SERVER)]);
    }
  });

  it("en gjest med en rolle som ikke finnes, får ikke lese noen måned og ingen bevis", async () => {
    const db = google("ukjent-rolle@example.com");
    const own = await assertSucceeds(db.doc("guests/ukjent-rolle@example.com").get(SERVER));
    expect(own.data()).toEqual({ role: "roadie" });
    await allFail([...everyTourRead(db), ...everyWrite(db)]);
  });
});

describe("Alt reglene ikke nevner, er stengt også for gjestene", () => {
  const guests = [PAPASAN, HERMAN, MOR, MINSTEMANN, "ukjent-rolle@example.com"];

  it("ingen gjest får lese en samling reglene ikke nevner", async () => {
    for (const email of guests) {
      const db = google(email);
      await allFail([db.doc("annet/sted").get(SERVER), db.collection("annet").get(SERVER)]);
    }
  });

  it("ingen gjest får lese det som ligger under en måned eller et bevis", async () => {
    for (const email of guests) {
      const db = google(email);
      await allFail([
        db.doc("months/01/notater/a").get(SERVER),
        db.collection("months/01/notater").get(SERVER),
        db.doc("proofs/01/filer/a").get(SERVER),
        db.collection("proofs/01/filer").get(SERVER),
      ]);
    }
  });

  it("ingen utenfor får lese det som ligger under en måned eller et bevis", async () => {
    for (const db of [env.unauthenticatedContext().firestore(), google(STRANGER)]) {
      await allFail([
        db.doc("months/01/notater/a").get(SERVER),
        db.collection("months/01/notater").get(SERVER),
        db.doc("proofs/01/filer/a").get(SERVER),
        db.collection("proofs/01/filer").get(SERVER),
      ]);
    }
  });

  it("ingen gjest får skrive under en måned eller et bevis", async () => {
    for (const email of guests) {
      const db = google(email);
      await allFail([
        db.doc("months/01/notater/ny").set({ a: 1 }),
        db.doc("months/01/notater/a").update({ a: 1 }),
        db.doc("months/01/notater/a").delete(),
        db.doc("proofs/01/filer/ny").set({ a: 1 }),
        db.doc("proofs/01/filer/a").update({ a: 1 }),
        db.doc("proofs/01/filer/a").delete(),
      ]);
    }
  });
});

describe("8. Store og små bokstaver i adressen", () => {
  it("en adresse med store bokstaver er samme person som dokumentet med små", async () => {
    const db = google("Papasan@Example.COM");
    const own = await assertSucceeds(db.doc(`guests/${PAPASAN}`).get(SERVER));
    expect(own.data()).toEqual({ role: "papasan" });
    await assertSucceeds(db.doc("months/01").get(SERVER));
    await assertSucceeds(db.collection("proofs").get(SERVER));
    await assertFails(db.doc("months/02").get(SERVER));
  });

  it("gjelder også Herman", async () => {
    const all = await assertSucceeds(google("HERMAN@EXAMPLE.COM").collection("months").get(SERVER));
    expect(all.size).toBe(6);
  });

  it("gir ikke tilgang til den andres dokument", async () => {
    await assertFails(google("Papasan@Example.COM").doc(`guests/${HERMAN}`).get(SERVER));
  });

  it("et dokument som er lagt inn med store bokstaver i navnet, slipper ingen inn", async () => {
    const db = google("Store@Example.com");
    await assertFails(db.doc("guests/Store@Example.com").get(SERVER));
    const lower = await assertSucceeds(db.doc("guests/store@example.com").get(SERVER));
    expect(lower.exists).toBe(false);
    await allFail(everyTourRead(db));
  });
});

describe("9. Grensen i tid", () => {
  it("en måned som åpner om ett minutt, er stengt for Papasan", async () => {
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc("months/04").update({ opensAt: fromNow(MINUTE) }),
    );
    await assertFails(google(PAPASAN).doc("months/04").get(SERVER));
  });

  it("en måned som åpnet for ett sekund siden, er åpen for Papasan", async () => {
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc("months/05").update({ opensAt: fromNow(-1000) }),
    );
    const may = await assertSucceeds(google(PAPASAN).doc("months/05").get(SERVER));
    expect(may.data()).toMatchObject({ title: "Test mai" });
  });

  it("måneden åpner av seg selv når tida er inne, uten at noe skrives", async () => {
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc("months/04").update({ opensAt: fromNow(1500) }),
    );
    await assertFails(google(PAPASAN).doc("months/04").get(SERVER));
    await new Promise((resolve) => setTimeout(resolve, 2500));
    /* En ny tilkobling for den andre lesingen. I emulatoren er request.time tidspunktet
       tilkoblingen ble åpnet, så en lesing på en gammel tilkobling ser en gammel klokke.
       Siden leser med Firestore Lite, der hver lesing er sin egen forespørsel. */
    await assertSucceeds(google(PAPASAN).doc("months/04").get(SERVER));
  });
});
