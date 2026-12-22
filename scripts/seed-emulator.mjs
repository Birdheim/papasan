/* Fyller emulatorene med liksomdata, så plakaten og billettene kan prøves i alle tilstander.
   Skriver bare til emulatorene på denne maskinen, aldri til det ekte prosjektet.

   Start emulatorene først (npm run emulators), og kjør så for eksempel:

     npm run seed:emu -- --open=1,2 --played=1 --missing=3

   --open=1,2     disse månedene åpnet for en time siden. Alle andre åpner om et år.
   --played=1     beviset for måneden er levert nå, men ikke delt («bare jeg»).
   --shared=1     beviset er levert nå og delt.
   --stamped=1    beviset er levert, delt og stemplet av Herman.
   --missing=3    måneden har ikke noe dokument.

   Et levert bevis har en tekst og to bilder, laget her: ett stående og ett liggende.
   Video lages ikke her. Den prøves ved å levere en fra skjemaet på siden.
   Tall kan også skrives som 1-12. Hver kjøring begynner med tom database og tom bøtte.
   Klokka i nettleseren bestemmer hva Papasan spør om, så åpne siden med ?now=2027-03-21
   foran #-tegnet for å late som det er mars. */

import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { crc32, deflateSync } from "node:zlib";

const PROJECT = "demo-papasan";
const FIRESTORE = "127.0.0.1:8080";
const AUTH = "127.0.0.1:9099";
const STORAGE = "127.0.0.1:9199";
/* Bøtta siden bruker med emulatorene. Den samme står i src/firebase.ts. */
const BUCKET = "demo-papasan.firebasestorage.app";

/* Settes før Admin SDK lastes. Med disse går alt til emulatorene, uansett hva som ellers
   står i miljøet, og nøkkelfila til det ekte prosjektet brukes ikke. */
process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE;
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH;
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

const MONTHS = [
  "januar",
  "februar",
  "mars",
  "april",
  "mai",
  "juni",
  "juli",
  "august",
  "september",
  "oktober",
  "november",
  "desember",
];

const GUESTS = [
  { email: "papasan@example.com", role: "papasan", name: "Papasan (test)" },
  { email: "herman@example.com", role: "herman", name: "Herman (test)" },
  { email: "mor@example.com", role: "mor", name: "Mor (test)" },
  { email: "minstemann@example.com", role: "minstemann", name: "Minstemann (test)" },
];

const HOUR = 60 * 60 * 1000;
const YEAR = 365 * 24 * HOUR;

/* Stemplene, i tur og orden, så alle tre kan ses: januar RÅTT, februar GODKJENT, mars TVILSOMT. */
const STAMPS = ["raatt", "godkjent", "tvilsomt"];

function stop(message) {
  console.error(message);
  process.exit(1);
}

/** 4 blir "04", slik dokumentene heter. */
function two(n) {
  return String(n).padStart(2, "0");
}

/** "1,3,5-7" blir [1, 3, 5, 6, 7]. */
function monthList(name, value) {
  const months = new Set();
  for (const part of (value ?? "").split(",").filter((piece) => piece.trim() !== "")) {
    const match = /^\s*(\d{1,2})(?:\s*-\s*(\d{1,2}))?\s*$/.exec(part);
    const from = match ? Number(match[1]) : 0;
    const to = match ? Number(match[2] ?? match[1]) : 0;
    if (from < 1 || to > 12 || from > to) stop(`--${name}: «${part.trim()}» er ikke en måned fra 1 til 12.`);
    for (let n = from; n <= to; n++) months.add(n);
  }
  return months;
}

function options() {
  try {
    const { values } = parseArgs({
      options: {
        open: { type: "string" },
        played: { type: "string" },
        shared: { type: "string" },
        stamped: { type: "string" },
        missing: { type: "string" },
      },
    });
    const stamped = monthList("stamped", values.stamped);
    return {
      open: monthList("open", values.open),
      played: monthList("played", values.played),
      /* Bare delte bevis kan stemples, så et stemplet bevis er også delt. */
      shared: new Set([...monthList("shared", values.shared), ...stamped]),
      stamped,
      missing: monthList("missing", values.missing),
    };
  } catch {
    return stop("Kjenner bare --open, --played, --shared, --stamped og --missing, alle med tall: --open=1,2");
  }
}

/** Én bit av en PNG-fil: lengde, navn, innhold og kontrollsum. */
function pngChunk(name, content) {
  const body = Buffer.concat([Buffer.from(name, "latin1"), content]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(content.length);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}

/** Et lite PNG-bilde: en ensfarget flate med en lysere stripe nederst, så en ser hva som er opp. */
function png(width, height, [red, green, blue]) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = [];
  for (let y = 0; y < height; y++) {
    const lift = y >= height * 0.85 ? 70 : 0;
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) row.set([red + lift, green + lift, blue + lift], 1 + x * 3);
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(Buffer.concat(rows))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Legger en fil i bøtta i emulatoren, forbi reglene. «Bearer owner» virker bare der. */
async function upload(path, type, content) {
  const response = await fetch(`http://${STORAGE}/v0/b/${BUCKET}/o?name=${encodeURIComponent(path)}`, {
    method: "POST",
    headers: { authorization: "Bearer owner", "content-type": type },
    body: content,
  });
  if (!response.ok) stop(`Fikk ikke lagt en fil i Storage-emulatoren (${response.status}).`);
}

/** Svarer emulatoren på denne adressen? */
async function answers(host) {
  try {
    await fetch(`http://${host}/`, { signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  }
}

const { open, played, shared, stamped, missing } = options();

if (!(await answers(FIRESTORE)) || !(await answers(AUTH)) || !(await answers(STORAGE))) {
  stop("Får ikke kontakt med emulatorene. Start dem i et annet vindu med: npm run emulators");
}

const { initializeApp } = await import("firebase-admin/app");
const { getAuth } = await import("firebase-admin/auth");
const { getFirestore, Timestamp } = await import("firebase-admin/firestore");

const app = initializeApp({ projectId: PROJECT });
const db = getFirestore(app);
const auth = getAuth(app);

/* Tøm databasen i emulatoren. Adressen finnes bare der. */
const cleared = await fetch(`http://${FIRESTORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, {
  method: "DELETE",
});
if (!cleared.ok) stop(`Fikk ikke tømt databasen i emulatoren (${cleared.status}).`);

/* Tøm bøtta også. Adressen finnes bare i emulatoren. */
const emptied = await fetch(`http://${STORAGE}/internal/reset`, { method: "POST" });
if (!emptied.ok) stop(`Fikk ikke tømt bøtta i emulatoren (${emptied.status}).`);

const now = Date.now();
const batch = db.batch();

for (const guest of GUESTS) {
  batch.set(db.doc(`guests/${guest.email}`), { role: guest.role });
}

for (let n = 1; n <= 12; n++) {
  if (!missing.has(n)) {
    batch.set(db.doc(`months/${two(n)}`), {
      title: `Test ${MONTHS[n - 1]}`,
      text: `Tekst for ${MONTHS[n - 1]}.\nAndre linje.`,
      opensAt: Timestamp.fromMillis(open.has(n) ? now - HOUR : now + YEAR),
    });
  }
  if (played.has(n) || shared.has(n)) {
    /* Som siden gjør det: filene får tilfeldige navn, og innholdet ligger for seg selv. */
    const files = [
      { path: `proof/${two(n)}/${randomUUID()}`, type: "image/png", content: png(360, 480, [150, 40, 30]) },
      { path: `proof/${two(n)}/${randomUUID()}`, type: "image/png", content: png(640, 360, [40, 70, 110]) },
    ];
    for (const file of files) await upload(file.path, file.type, file.content);
    batch.set(db.doc(`proofs/${two(n)}`), { deliveredAt: Timestamp.fromMillis(now), shared: shared.has(n) });
    batch.set(db.doc(`proofContents/${two(n)}`), {
      text: `Tekst til beviset for ${MONTHS[n - 1]}.\nAndre linje.`,
      files: files.map(({ path, type, content }) => ({ path, type, size: content.length })),
    });
  }
  if (stamped.has(n)) {
    batch.set(db.doc(`reactions/${two(n)}`), {
      stamp: STAMPS[(n - 1) % STAMPS.length],
      comment: `Kommentar til ${MONTHS[n - 1]}.\nAndre linje.`,
      stampedAt: Timestamp.fromMillis(now),
    });
  }
}

await batch.commit();

/* Kontoene i Auth-emulatoren, koblet til Google, så de står klare i innloggingsvinduet.
   De som finnes fra før, får stå, så en fane som er logget inn, ikke blir kastet ut. */
for (const guest of GUESTS) {
  const exists = await auth.getUserByEmail(guest.email).then(
    () => true,
    () => false,
  );
  if (exists) continue;
  const result = await auth.importUsers([
    {
      uid: `test-${guest.role}`,
      email: guest.email,
      emailVerified: true,
      displayName: guest.name,
      providerData: [
        { providerId: "google.com", uid: `google-${guest.role}`, email: guest.email, displayName: guest.name },
      ],
    },
  ]);
  if (result.failureCount > 0) stop(`Fikk ikke laget kontoen ${guest.email} i Auth-emulatoren.`);
}

function list(months) {
  return months.length > 0 ? months.map(two).join(", ") : "ingen";
}

const all = Array.from({ length: 12 }, (_, i) => i + 1);
const written = all.filter((n) => !missing.has(n));

console.log(`Emulatorene er fylt (prosjekt ${PROJECT}).`);
console.log(`  Gjester:       ${GUESTS.map((guest) => `${guest.email} (${guest.role})`).join(", ")}`);
console.log(`  Åpnet:         ${list(written.filter((n) => open.has(n)))}`);
console.log(`  Ikke åpnet:    ${list(written.filter((n) => !open.has(n)))}`);
console.log(`  Uten dokument: ${list(all.filter((n) => missing.has(n)))}`);
console.log(`  Levert:        ${list(all.filter((n) => played.has(n) && !shared.has(n)))}`);
console.log(`  Levert, delt:  ${list(all.filter((n) => shared.has(n)))}`);
console.log(`  Stemplet:      ${list(all.filter((n) => stamped.has(n)))}`);

process.exit(0);
