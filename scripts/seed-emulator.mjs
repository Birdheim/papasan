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
   Det har også det lille bildet til raden på plakaten (thumb), slik siden lager det av det
   første bildet når Papasan leverer. Det er også laget her.
   Video lages ikke her. Den prøves ved å levere en fra skjemaet på siden.
   Lydprøven er nummer 0, og er med bare når den står i --open: --open=0,1.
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

/* Nummer 0 er lydprøven. Den er med bare når den er nevnt i --open. */
const MONTHS = [
  "lydprøve",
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
    const from = match ? Number(match[1]) : -1;
    const to = match ? Number(match[2] ?? match[1]) : 0;
    if (from < 0 || to > 12 || from > to) stop(`--${name}: «${part.trim()}» er ikke en måned fra 1 til 12, eller 0.`);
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

/** Kodene i en Huffman-tabell, slik JPEG regner dem ut: counts er antall koder for hver
    lengde fra 1 til 16, og symbols er symbolene i samme rekkefølge. */
function huffmanCodes(counts, symbols) {
  const codes = new Map();
  let code = 0;
  let at = 0;
  counts.forEach((count, i) => {
    for (let k = 0; k < count; k++) codes.set(symbols[at++], { code: code++, length: i + 1 });
    code <<= 1;
  });
  return codes;
}

/** Én bit av en JPEG-fil: merket, lengden og innholdet. */
function jpegSegment(marker, content) {
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xff00 | marker, 0);
  head.writeUInt16BE(content.length + 2, 2);
  return Buffer.concat([head, Buffer.from(content)]);
}

/** Et lite JPEG-bilde med samme motiv som png(): en ensfarget flate med en lysere stripe
    nederst. Bredden og høyden må gå opp i 8.
    Hver rute på 8 × 8 piksler har én farge. Da er det bare snittet i ruta (DC) å skrive, og
    alt det andre er null, så det trengs verken cosinustransformasjon eller de lange tabellene. */
function jpeg(width, height, [red, green, blue]) {
  /* Tabellen for snittet er den vanlige fra JPEG-standarden. Den for resten har bare ett
     symbol: «ikke mer i denne ruta». */
  const dcCounts = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
  const dcSymbols = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const acCounts = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const acSymbols = [0];
  const dc = huffmanCodes(dcCounts, dcSymbols);
  const endOfBlock = huffmanCodes(acCounts, acSymbols).get(0);

  /* Bitene, skrevet byte for byte. Etter en byte med bare enere kommer en null, så den ikke
     leses som et merke. */
  const data = [];
  let pending = 0;
  let filled = 0;
  const put = (value, length) => {
    for (let i = length - 1; i >= 0; i--) {
      pending = (pending << 1) | ((value >> i) & 1);
      if (++filled < 8) continue;
      data.push(pending);
      if (pending === 0xff) data.push(0);
      pending = 0;
      filled = 0;
    }
  };

  /* Fargen som lyshet og to fargeforskjeller (YCbCr), slik JPEG lagrer den. */
  const ycc = (r, g, b) =>
    [
      0.299 * r + 0.587 * g + 0.114 * b,
      128 - 0.168736 * r - 0.331264 * g + 0.5 * b,
      128 + 0.5 * r - 0.418688 * g - 0.081312 * b,
    ].map((value) => Math.min(255, Math.max(0, Math.round(value))));

  /* Snittet skrives som forskjellen fra forrige rute, for hver av de tre for seg. */
  const before = [0, 0, 0];
  for (let y = 0; y < height; y += 8) {
    const lift = y >= height * 0.85 ? 70 : 0;
    const colour = ycc(red + lift, green + lift, blue + lift);
    for (let x = 0; x < width; x += 8) {
      colour.forEach((value, i) => {
        const change = value - 128 - before[i];
        before[i] = value - 128;
        const size = change === 0 ? 0 : 32 - Math.clz32(Math.abs(change));
        put(dc.get(size).code, dc.get(size).length);
        if (size > 0) put(change > 0 ? change : change + (1 << size) - 1, size);
        put(endOfBlock.code, endOfBlock.length);
      });
    }
  }
  /* Den siste byten fylles med enere. */
  while (filled !== 0) put(1, 1);

  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xe0, [...Buffer.from("JFIF\0", "latin1"), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    /* Alt deles på 8. Da er tallet som skrives for en rute, fargen selv. */
    jpegSegment(0xdb, [0, ...Array(64).fill(8)]),
    jpegSegment(0xc0, [8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]),
    jpegSegment(0xc4, [0x00, ...dcCounts, ...dcSymbols]),
    jpegSegment(0xc4, [0x10, ...acCounts, ...acSymbols]),
    jpegSegment(0xda, [3, 1, 0, 2, 0, 3, 0, 0, 63, 0]),
    Buffer.from(data),
    Buffer.from([0xff, 0xd9]),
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

if (!open.has(0)) missing.add(0);

for (let n = 0; n <= 12; n++) {
  if (!missing.has(n)) {
    batch.set(db.doc(`months/${two(n)}`), {
      title: `Test ${MONTHS[n]}`,
      text: `Tekst for ${MONTHS[n]}.\nAndre linje.`,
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
      text: `Tekst til beviset for ${MONTHS[n]}.\nAndre linje.`,
      files: files.map(({ path, type, content }) => ({ path, type, size: content.length })),
      /* Det første bildet, forminsket til 160 piksler på den lengste siden. */
      thumb: `data:image/jpeg;base64,${jpeg(120, 160, [150, 40, 30]).toString("base64")}`,
    });
  }
  if (stamped.has(n)) {
    batch.set(db.doc(`reactions/${two(n)}`), {
      stamp: STAMPS[(n + 2) % STAMPS.length],
      comment: `Kommentar til ${MONTHS[n]}.\nAndre linje.`,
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

const all = Array.from({ length: 13 }, (_, n) => n);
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
