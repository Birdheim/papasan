import { Timestamp } from "firebase/firestore/lite";
import { isThumb } from "../lib/thumb";
import { two } from "../lib/tour";
import { STAMPS, type Challenge, type ProofContent, type ProofFile, type ProofStatus, type Reaction } from "../types";

/* Fra dokumentene i Firestore til typene siden bruker. Et dokument som mangler det det må ha,
   regnes som om det ikke fantes. */

type Fields = Record<string, unknown> | undefined;

const NUMBER_BY_ID = new Map(Array.from({ length: 13 }, (_, n) => [two(n), n]));

/** "03" gir 3, og "00" er lydprøven. Alt annet enn "00" til "12" gir null. */
export function monthFromId(id: string): number | null {
  return NUMBER_BY_ID.get(id) ?? null;
}

/** months/{01..12}. Uten både tittel og tekst er det ingen utfordring. */
export function challengeFrom(data: Fields): Challenge | null {
  if (!data || typeof data.title !== "string" || typeof data.text !== "string") return null;
  const challenge: Challenge = { title: data.title, text: data.text };
  if (typeof data.place === "string" && data.place !== "") challenge.place = data.place;
  if (typeof data.typeface === "string" && data.typeface !== "") challenge.typeface = data.typeface;
  return challenge;
}

/** proofs/{01..12}. Uten tidspunktet det ble levert, er det ikke levert. */
export function proofFrom(data: Fields): ProofStatus | null {
  if (!data || !(data.deliveredAt instanceof Timestamp)) return null;
  const proof: ProofStatus = { deliveredAt: data.deliveredAt.toDate(), shared: data.shared === true };
  if (data.changedAt instanceof Timestamp) proof.changedAt = data.changedAt.toDate();
  return proof;
}

/** Én fil i lista. Uten sti, type og størrelse kan den ikke vises, og da er den ikke med. */
function fileFrom(entry: unknown): ProofFile | null {
  if (typeof entry !== "object" || entry === null) return null;
  const { path, type, size } = entry as Record<string, unknown>;
  if (typeof path !== "string" || path === "" || typeof type !== "string" || typeof size !== "number") return null;
  return { path, type, size };
}

/** proofContents/{01..12}. Uten både tekst og en liste med filer er det ikke noe bevis å vise.
    Teksten kan være tom: den er valgfri.
    Det lille bildet (thumb) tas bare med når det er akkurat det siden selv lager: en kort
    data-URL med JPEG. Alt annet blir null, og beviset er like gyldig uten. */
export function proofContentFrom(data: Fields): ProofContent | null {
  if (!data || typeof data.text !== "string" || !Array.isArray(data.files)) return null;
  const files = data.files.map(fileFrom).filter((file) => file !== null);
  return { text: data.text, files, thumb: isThumb(data.thumb) ? data.thumb : null };
}

/** reactions/{01..12}. Uten et stempel siden kjenner og tidspunktet det ble satt, er det ikke
    stemplet. Kommentaren er valgfri. */
export function reactionFrom(data: Fields): Reaction | null {
  if (!data || !(data.stampedAt instanceof Timestamp)) return null;
  const stamp = STAMPS.find((known) => known === data.stamp);
  if (!stamp) return null;
  return { stamp, comment: typeof data.comment === "string" ? data.comment : "", stampedAt: data.stampedAt.toDate() };
}
