/* Det seed.mjs trenger for å gjøre challenges.local.json om til dokumenter i months, og for å
   se etter at det som ligger i prosjektet, er som det skal.
   Ligger for seg selv så det kan prøves mot emulatoren (rules-tests/seed.emu.ts).
   Ingenting her skriver ut eller gjengir en tittel, en tekst eller en adresse, heller ikke i
   feilmeldinger. */

const ALLOWED = ["month", "title", "text", "place", "typeface"];

/** 4 blir "04", slik dokumentene heter. */
export function two(n) {
  return String(n).padStart(2, "0");
}

/** Når billetten åpner. Lydprøven er måned 0 og åpner sammen med januar.
 * @param {Date[]} openingTimes
 * @param {number} month
 */
function opening(openingTimes, month) {
  return openingTimes[Math.max(month, 1) - 1];
}

/** Fila er ikke som den skal. problems sier hva som er galt, uten å gjengi innholdet. */
export class ChallengeFileError extends Error {
  /** @param {string[]} problems */
  constructor(problems) {
    super(problems.join("\n"));
    this.problems = problems;
  }
}

/**
 * Leser og kontrollerer innholdet i challenges.local.json.
 * @param {string} json
 * @returns {{ month: number, title: string, text: string, place?: string, typeface?: string }[]}
 */
export function readChallenges(json) {
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    /* Feilen fra JSON.parse siterer fila, så den sendes ikke videre. */
    throw new ChallengeFileError(["Fila er ikke gyldig JSON."]);
  }
  if (!Array.isArray(parsed)) throw new ChallengeFileError(["Fila må være en liste: [ { ... }, { ... } ]"]);
  if (parsed.length === 0) throw new ChallengeFileError(["Lista er tom."]);

  const problems = [];
  const seen = new Set();
  const challenges = [];

  parsed.forEach((entry, index) => {
    const where = `Oppføring ${index + 1}`;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      problems.push(`${where}: må være et objekt med month, title og text.`);
      return;
    }
    const before = problems.length;
    if (Object.keys(entry).some((key) => !ALLOWED.includes(key))) {
      problems.push(`${where}: har et felt som ikke er kjent. Kjente felt: ${ALLOWED.join(", ")}.`);
    }
    const { month, title, text, place, typeface } = entry;
    if (!Number.isInteger(month) || month < 0 || month > 12) {
      problems.push(`${where}: month må være et heltall fra 1 til 12, eller 0 for lydprøven.`);
    } else if (seen.has(month)) {
      problems.push(`${where}: måned ${month} står mer enn én gang.`);
    } else {
      seen.add(month);
    }
    if (typeof title !== "string" || title.trim() === "") problems.push(`${where}: title mangler eller er tom.`);
    if (typeof text !== "string" || text.trim() === "") problems.push(`${where}: text mangler eller er tom.`);
    if (place !== undefined && typeof place !== "string") problems.push(`${where}: place må være tekst.`);
    if (typeface !== undefined && typeof typeface !== "string") problems.push(`${where}: typeface må være tekst.`);
    if (problems.length > before) return;

    const challenge = { month, title, text };
    /* Tomme valgfrie felt utelates, så et felt enten mangler eller betyr noe. */
    if (place) challenge.place = place;
    if (typeface) challenge.typeface = typeface;
    challenges.push(challenge);
  });

  if (problems.length > 0) throw new ChallengeFileError(problems);
  return challenges.sort((a, b) => a.month - b.month);
}

/**
 * Leser og kontrollerer src/lib/opens-at.json: tolv tidspunkter i stigende rekkefølge.
 * @param {string} json
 * @returns {Date[]}
 */
export function readOpeningTimes(json) {
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("opens-at.json er ikke gyldig JSON.");
  }
  if (!Array.isArray(parsed) || parsed.length !== 12) throw new Error("opens-at.json må ha nøyaktig tolv tidspunkter.");
  const times = parsed.map((iso) => new Date(typeof iso === "string" ? iso : NaN));
  times.forEach((time, index) => {
    if (Number.isNaN(time.getTime()) || time.toISOString() !== parsed[index]) {
      throw new Error(`opens-at.json: tidspunkt ${index + 1} er ikke et gyldig tidspunkt i UTC.`);
    }
    if (index > 0 && time <= times[index - 1]) throw new Error("opens-at.json: tidspunktene må komme i rekkefølge.");
  });
  return times;
}

/**
 * Dokumentene slik de skal ligge i months. toTimestamp gjør en Date om til Firestores Timestamp.
 * @template T
 * @param {{ month: number, title: string, text: string, place?: string, typeface?: string }[]} challenges
 * @param {Date[]} openingTimes
 * @param {(when: Date) => T} toTimestamp
 */
export function monthDocuments(challenges, openingTimes, toTimestamp) {
  return challenges.map(({ month, ...fields }) => ({
    id: two(month),
    data: { ...fields, opensAt: toTimestamp(opening(openingTimes, month)) },
  }));
}

/**
 * Skriver dokumentene til months i én omgang. Hvert dokument erstattes helt.
 * @param {import("firebase-admin/firestore").Firestore} db
 * @param {{ id: string, data: Record<string, unknown> }[]} documents
 */
export async function writeMonths(db, documents) {
  const batch = db.batch();
  for (const { id, data } of documents) batch.set(db.collection("months").doc(id), data);
  await batch.commit();
}

/**
 * Prosjektet siden snakker med, slik det står i src/firebase-config.ts. Fila leses som tekst:
 * den er TypeScript og kan ikke lastes herfra. Gir null når den ikke har noen projectId.
 * @param {string} source
 * @returns {string | null}
 */
export function projectIdFromConfig(source) {
  const match = /\bprojectId\s*:\s*(["'])([^"']+)\1/.exec(source);
  return match ? match[2] : null;
}

/**
 * Det som er galt med et dokument i months, sagt uten å gjengi innholdet. Tom liste når alt er
 * i orden. isTimestamp sier om en verdi er Firestores Timestamp.
 * @param {Record<string, unknown> | undefined} data
 * @param {Date} opensAt  når måneden skal åpne, etter tabellen
 * @param {(value: unknown) => boolean} isTimestamp
 * @returns {string[]}
 */
export function monthProblems(data, opensAt, isTimestamp) {
  if (!data) return ["dokumentet finnes ikke"];
  const problems = [];
  if (typeof data.title !== "string" || data.title.trim() === "") problems.push("title mangler eller er tom");
  if (typeof data.text !== "string" || data.text.trim() === "") problems.push("text mangler eller er tom");
  if (data.opensAt === undefined) problems.push("opensAt mangler");
  else if (!isTimestamp(data.opensAt)) problems.push("opensAt er ikke et tidspunkt (Timestamp)");
  else if (data.opensAt.toMillis() !== opensAt.getTime()) problems.push("opensAt er ikke som i tabellen");
  return problems;
}

/**
 * Leser månedene tilbake etter skrivingen og sier hva som er galt med hver av dem.
 * @param {import("firebase-admin/firestore").Firestore} db
 * @param {string[]} ids  "00" til "12"
 * @param {Date[]} openingTimes
 * @param {(value: unknown) => boolean} isTimestamp
 * @returns {Promise<{ id: string, problems: string[] }[]>}
 */
export async function readBackMonths(db, ids, openingTimes, isTimestamp) {
  const snapshots = await Promise.all(ids.map((id) => db.collection("months").doc(id).get()));
  return snapshots.map((snapshot, index) => ({
    id: ids[index],
    problems: monthProblems(snapshot.data(), opening(openingTimes, Number(ids[index])), isTimestamp),
  }));
}

/** Rollene siden kjenner. Akkurat én papasan og én herman skal stå på lista. */
const ROLES = ["papasan", "herman", "mor", "minstemann"];

/**
 * Ser etter at gjestelista og månedene i prosjektet er som de skal. Leser bare.
 * @param {import("firebase-admin/firestore").Firestore} db
 * @param {Date[]} openingTimes
 * @param {(value: unknown) => boolean} isTimestamp
 */
export async function checkProject(db, openingTimes, isTimestamp) {
  const [guests, months] = await Promise.all([db.collection("guests").get(), db.collection("months").get()]);

  const byRole = Object.fromEntries(ROLES.map((role) => [role, 0]));
  let unknownRole = 0;
  let notLowerCase = 0;
  for (const guest of guests.docs) {
    const role = guest.data().role;
    if (ROLES.includes(role)) byRole[role]++;
    else unknownRole++;
    if (guest.id !== guest.id.toLowerCase()) notLowerCase++;
  }

  const found = new Map(months.docs.map((month) => [month.id, month.data()]));
  const expected = [0, ...openingTimes.map((_, index) => index + 1)].map(two);
  return {
    guests: { total: guests.size, byRole, unknownRole, notLowerCase },
    months: expected.map((id, index) => ({
      id,
      exists: found.has(id),
      problems: found.has(id) ? monthProblems(found.get(id), opening(openingTimes, index), isTimestamp) : [],
    })),
    /* Dokumenter i months som ikke heter 00 til 12. Siden ser bort fra dem. */
    strayMonths: months.docs.filter((month) => !expected.includes(month.id)).length,
  };
}

/**
 * Det checkProject fant, som linjer til skjermen, og om alt var i orden. En måned uten dokument
 * er ikke en feil: månedene kan legges inn etter hvert. Skriver aldri en adresse, en tittel
 * eller en tekst, og heller ikke en rolle siden ikke kjenner.
 * @param {Awaited<ReturnType<typeof checkProject>>} report
 * @returns {{ lines: string[], ok: boolean }}
 */
export function describeCheck(report) {
  const { guests, months, strayMonths } = report;
  const verdict = (fine) => (fine ? "ok" : "FEIL");
  const lowerCase = guests.notLowerCase === 0;
  const onePapasan = guests.byRole.papasan === 1;
  const oneHerman = guests.byRole.herman === 1;
  const knownRoles = guests.unknownRole === 0;

  const lines = [
    `Gjester: ${guests.total}`,
    ...ROLES.map((role) => `  ${role}: ${guests.byRole[role]}`),
    `  med en rolle siden ikke kjenner: ${guests.unknownRole} ${verdict(knownRoles)}`,
    `  navnet på dokumentet er adressen i små bokstaver: ${verdict(lowerCase)}${lowerCase ? "" : ` (${guests.notLowerCase} er det ikke)`}`,
    `  akkurat én papasan: ${verdict(onePapasan)}`,
    `  akkurat én herman: ${verdict(oneHerman)}`,
    "Måneder:",
    ...months.map(({ id, exists, problems }) => {
      if (!exists) return `  months/${id} finnes ikke`;
      return problems.length === 0 ? `  months/${id} ok` : `  months/${id} FEIL: ${problems.join(", ")}`;
    }),
  ];
  if (strayMonths > 0) lines.push(`  dokumenter i months som ikke heter 00 til 12: ${strayMonths} FEIL`);

  const monthsFine = months.every(({ problems }) => problems.length === 0) && strayMonths === 0;
  return { lines, ok: lowerCase && onePapasan && oneHerman && knownRoles && monthsFine };
}
