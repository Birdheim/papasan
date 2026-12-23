import { collection, doc, getDoc, getDocs } from "firebase/firestore/lite";
import { db, proofsOn } from "../firebase";
import { isOpenAt } from "../lib/schedule";
import { SOUNDCHECK, two } from "../lib/tour";
import type { Challenge, ProofStatus, Reaction, Role, TourMonth } from "../types";
import { challengeFrom, monthFromId, proofFrom, reactionFrom } from "./parse";
import { rehearsedProofs } from "./rehearsal";
import { REFUSED, ask } from "./server";

/* Turnéen slik serveren gir oss den. Herman får lese alle månedene i ett. Papasan, mor og
   minstemann får bare lese en måned som har åpnet, så for dem spør vi om én og én, og bare
   om dem som har åpnet etter klokka her. Reglene på serveren har siste ord: nekter den, er
   måneden låst. Hermans stempler leses bare når bevis er slått på (proofsOn).
   Med trial er det Herman som ser siden slik Papasan ser den. Da er prøvebevisene hans med. */

const NUMBERS = Array.from({ length: 13 }, (_, n) => n);

/** Tolv måneder, n = 1..12 i rekkefølge, og lydprøven (n = 0) først når vi får lese den. Får vi
    ikke det, er den ikke med: plakaten har ingen teip som røper den. challenge er null der serveren ikke ga oss den,
    proof er null der ingenting er levert, og reaction er null der Herman ikke har stemplet.
    Kaster NoContactError når serveren ikke kan nås.
    trial er Herman som ser det Papasan ser: bare månedene som har åpnet, og prøvebeviset hans
    der Papasan ikke har levert (trialMonth). */
export async function loadTour(role: Role, now: Date, trial = false): Promise<TourMonth[]> {
  const [challenges, proofs, reactions, trials] = await Promise.all([
    role === "herman" && !trial ? everyChallenge() : openedChallenges(now),
    everyProof("proofs"),
    proofsOn ? everyReaction() : new Map<number, Reaction>(),
    trial ? everyTrial() : new Map<number, ProofStatus>(),
  ]);
  return NUMBERS.filter((n) => n !== SOUNDCHECK || challenges.has(n)).map((n) => {
    const month: TourMonth = {
      n,
      challenge: challenges.get(n) ?? null,
      proof: proofs.get(n) ?? null,
      reaction: reactions.get(n) ?? null,
    };
    return trial ? trialMonth(month, trials.get(n) ?? null) : month;
  });
}

/** Måneden slik Herman får den når han ser det Papasan ser. Papasans eget bevis går alltid
    foran, og er skjult når det ikke er delt. Ellers står prøvebeviset der, uten stempel: et
    stempel hører til Papasans bevis. */
function trialMonth(month: TourMonth, tried: ProofStatus | null): TourMonth {
  if (month.proof) return month.proof.shared ? month : { ...month, proof: { ...month.proof, hidden: true } };
  return tried ? { ...month, proof: { ...tried, trial: true }, reaction: null } : month;
}

/** Herman: hele months i én lesing. */
async function everyChallenge(): Promise<Map<number, Challenge>> {
  const found = new Map<number, Challenge>();
  const answer = await ask(() => getDocs(collection(db, "months")));
  if (answer === REFUSED) return found;
  for (const month of answer.docs) {
    const n = monthFromId(month.id);
    const challenge = challengeFrom(month.data());
    if (n != null && challenge) found.set(n, challenge);
  }
  return found;
}

/** Papasan, mor og minstemann: én lesing for hver måned som har åpnet etter klokka.
    De andre månedene spør vi ikke om. */
async function openedChallenges(now: Date): Promise<Map<number, Challenge>> {
  const found = new Map<number, Challenge>();
  await Promise.all(
    NUMBERS.filter((n) => isOpenAt(n, now)).map(async (n) => {
      const answer = await ask(() => getDoc(doc(db, "months", two(n))));
      const challenge = answer === REFUSED ? null : challengeFrom(answer.data());
      if (challenge) found.set(n, challenge);
    }),
  );
  return found;
}

/** Alle fire: hele proofs i én lesing. Bare Herman: hele trialProofs, på samme måte. */
async function everyProof(name: "proofs" | "trialProofs"): Promise<Map<number, ProofStatus>> {
  const found = new Map<number, ProofStatus>();
  const answer = await ask(() => getDocs(collection(db, name)));
  if (answer === REFUSED) return found;
  for (const status of answer.docs) {
    const n = monthFromId(status.id);
    const proof = proofFrom(status.data());
    if (n != null && proof) found.set(n, proof);
  }
  return found;
}

/** Hermans prøver. Er opplastingen av, ligger de bare på telefonen hans. */
async function everyTrial(): Promise<Map<number, ProofStatus>> {
  return proofsOn ? everyProof("trialProofs") : rehearsedProofs();
}

/** Alle fire: hele reactions i én lesing. */
async function everyReaction(): Promise<Map<number, Reaction>> {
  const found = new Map<number, Reaction>();
  const answer = await ask(() => getDocs(collection(db, "reactions")));
  if (answer === REFUSED) return found;
  for (const stamped of answer.docs) {
    const n = monthFromId(stamped.id);
    const reaction = reactionFrom(stamped.data());
    if (n != null && reaction) found.set(n, reaction);
  }
  return found;
}
