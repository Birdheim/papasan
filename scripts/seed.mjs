/* Legger utfordringene inn i det ekte prosjektet: months/{01..12} i Firestore, og lydprøven i
   months/00.

   Utfordringene står i challenges.local.json i rota av prosjektet. Git ser ikke den fila.
   Formen står i challenges.example.json. Fila kan ha noen av månedene eller alle; måneder
   som ikke står der, røres ikke. Når en måned åpner, hentes fra src/lib/opens-at.json,
   den samme tabellen siden bruker, så siden og reglene aldri er uenige.

     GOOGLE_APPLICATION_CREDENTIALS=/sti/til/nøkkelfil.json npm run seed -- --dry-run
     GOOGLE_APPLICATION_CREDENTIALS=/sti/til/nøkkelfil.json npm run seed
     GOOGLE_APPLICATION_CREDENTIALS=/sti/til/nøkkelfil.json npm run seed -- --check

   --dry-run kontrollerer fila og sier hva som ville blitt skrevet, uten å skrive noe.
   --check leser gjestelista og månedene i prosjektet og sier om de er som de skal, uten å
   skrive noe og uten å lese challenges.local.json.
   Etter en skriving leses månedene tilbake og kontrolleres, én linje for hver.
   Skriptet nekter når nøkkelfila hører til et annet prosjekt enn det siden bruker
   (projectId i src/firebase-config.ts).
   Skriptet skriver aldri ut en tittel, en tekst eller en adresse. */

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  ChallengeFileError,
  checkProject,
  describeCheck,
  monthDocuments,
  projectIdFromConfig,
  readBackMonths,
  readChallenges,
  readOpeningTimes,
  writeMonths,
} from "./challenges.mjs";

const CHALLENGES = new URL("../challenges.local.json", import.meta.url);
const OPENING_TIMES = new URL("../src/lib/opens-at.json", import.meta.url);
const SITE_CONFIG = new URL("../src/firebase-config.ts", import.meta.url);

function stop(message) {
  console.error(message);
  process.exit(1);
}

/** Leser en fil, eller stopper med en beskjed som ikke gjengir innholdet. */
function read(file, missing) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return stop(missing);
  }
}

/** Koden i en feil fra Firebase. Meldingen brukes ikke, i tilfelle den gjengir noe av innholdet. */
function codeOf(error) {
  return typeof error === "object" && error !== null && "code" in error ? String(error.code) : "ukjent feil";
}

let dryRun = false;
let check = false;
try {
  const { values } = parseArgs({
    options: { "dry-run": { type: "boolean", default: false }, check: { type: "boolean", default: false } },
  });
  dryRun = values["dry-run"];
  check = values.check;
} catch {
  stop("Kjenner bare --dry-run og --check.");
}
/* npm run seed --dry-run, uten -- foran: da tar npm valget selv og sender det ikke videre,
   men sier fra i miljøet. Det skal også være en tørrkjøring, ikke en skriving. Det samme
   gjelder --check. */
if (process.env.npm_config_dry_run === "true") dryRun = true;
if (process.env.npm_config_check === "true") check = true;

/* Aldri mot en emulator ved et uhell: dette skriptet er for det ekte prosjektet. */
if (process.env.FIRESTORE_EMULATOR_HOST) {
  stop("FIRESTORE_EMULATOR_HOST er satt. Dette skriptet skriver til det ekte prosjektet.\nBruk npm run seed:emu for emulatoren.");
}

const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!keyFile) {
  stop("GOOGLE_APPLICATION_CREDENTIALS er ikke satt. Den skal peke på nøkkelfila til prosjektet.");
}

/* Prosjektet leses fra nøkkelfila, så det som står på skjermen er det som blir skrevet til. */
let projectId;
try {
  const key = JSON.parse(read(keyFile, "Finner ikke nøkkelfila GOOGLE_APPLICATION_CREDENTIALS peker på."));
  if (key.type !== "service_account" || typeof key.project_id !== "string" || key.project_id === "") throw new Error();
  projectId = key.project_id;
} catch {
  stop("Nøkkelfila er ikke en nøkkel for en tjenestekonto (service account) med project_id.");
}

/* Nøkkelfila må høre til prosjektet siden snakker med. Ellers havner utfordringene et sted
   siden aldri leser, eller i et prosjekt som ikke har noe med denne siden å gjøre. */
const siteProjectId = projectIdFromConfig(read(SITE_CONFIG, "Finner ikke src/firebase-config.ts."));
if (!siteProjectId) stop("Finner ingen projectId i src/firebase-config.ts.");
if (projectId !== siteProjectId) {
  stop(
    `Nøkkelfila hører til prosjektet ${projectId}, men siden bruker ${siteProjectId} (src/firebase-config.ts).\nIngenting er lest eller skrevet.`,
  );
}

const openingTimes = (() => {
  try {
    return readOpeningTimes(read(OPENING_TIMES, "Finner ikke src/lib/opens-at.json."));
  } catch (error) {
    return stop(error instanceof Error ? error.message : "Noe gikk galt under lesingen.");
  }
})();

/** Databasen i det ekte prosjektet, og sjekken som sier om en verdi er et tidspunkt der. */
async function connect() {
  const { cert, initializeApp } = await import("firebase-admin/app");
  const { getFirestore, Timestamp } = await import("firebase-admin/firestore");
  const app = initializeApp({ credential: cert(keyFile), projectId });
  return { db: getFirestore(app), isTimestamp: (value) => value instanceof Timestamp };
}

if (check && dryRun) stop("Bruk enten --check eller --dry-run, ikke begge.");

if (check) {
  console.log(`Prosjekt: ${projectId}`);
  let outcome;
  try {
    const { db, isTimestamp } = await connect();
    outcome = describeCheck(await checkProject(db, openingTimes, isTimestamp));
  } catch (error) {
    stop(`Lesingen feilet (${codeOf(error)}).`);
  }
  for (const line of outcome.lines) console.log(line);
  console.log(outcome.ok ? "Kontroll: alt er som det skal. Ingenting er skrevet." : "Kontroll: noe er galt, se FEIL over. Ingenting er skrevet.");
  process.exit(outcome.ok ? 0 : 1);
}

let documents;
try {
  const challenges = readChallenges(
    read(CHALLENGES, "Finner ikke challenges.local.json. Lag den etter mønsteret i challenges.example.json."),
  );
  const { Timestamp } = await import("firebase-admin/firestore");
  documents = monthDocuments(challenges, openingTimes, (when) => Timestamp.fromDate(when));
} catch (error) {
  if (error instanceof ChallengeFileError) {
    stop(`challenges.local.json er ikke som den skal:\n${error.problems.map((problem) => `  ${problem}`).join("\n")}`);
  }
  stop(error instanceof Error ? error.message : "Noe gikk galt under lesingen.");
}

console.log(`Prosjekt: ${projectId}`);
console.log(`Måneder:  ${documents.map((document) => document.id).join(", ")}`);
for (const { id, data } of documents) console.log(`  months/${id} åpner ${data.opensAt.toDate().toISOString()}`);

if (dryRun) {
  console.log("Tørrkjøring: ingenting er skrevet.");
  process.exit(0);
}

let connection;
try {
  connection = await connect();
  await writeMonths(connection.db, documents);
} catch (error) {
  stop(`Skrivingen feilet (${codeOf(error)}).`);
}

console.log(`Skrevet: ${documents.length} ${documents.length === 1 ? "måned" : "måneder"} til ${projectId}.`);

/* Les tilbake det som ble skrevet. Reglene sammenligner klokka med opensAt, så et tidspunkt
   som har blitt til tekst, eller som ikke er som i tabellen, ville holdt måneden stengt eller
   åpnet den for tidlig. */
let readBack;
try {
  readBack = await readBackMonths(
    connection.db,
    documents.map((document) => document.id),
    openingTimes,
    connection.isTimestamp,
  );
} catch (error) {
  stop(`Skrevet, men kontrollen etterpå feilet (${codeOf(error)}). Kjør npm run seed -- --check.`);
}

console.log("Kontroll av det som ble skrevet:");
for (const { id, problems } of readBack) {
  console.log(problems.length === 0 ? `  months/${id} ok` : `  months/${id} FEIL: ${problems.join(", ")}`);
}
if (readBack.some(({ problems }) => problems.length > 0)) stop("Noe er galt med det som ligger i prosjektet. Se FEIL over.");

process.exit(0);
