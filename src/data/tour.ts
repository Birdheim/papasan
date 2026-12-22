import { collection, doc, getDoc, getDocs } from "firebase/firestore/lite";
import { db, proofsOn } from "../firebase";
import { isOpenAt } from "../lib/schedule";
import { two } from "../lib/tour";
import type { Challenge, ProofStatus, Reaction, Role, TourMonth } from "../types";
import { challengeFrom, monthFromId, proofFrom, reactionFrom } from "./parse";
import { REFUSED, ask } from "./server";

/* Turnéen slik serveren gir oss den. Herman får lese alle månedene i ett. Papasan, mor og
   minstemann får bare lese en måned som har åpnet, så for dem spør vi om én og én, og bare
   om dem som har åpnet etter klokka her. Reglene på serveren har siste ord: nekter den, er
   måneden låst. Hermans stempler leses bare når bevis er slått på (proofsOn). */

const NUMBERS = Array.from({ length: 12 }, (_, i) => i + 1);

/** Tolv måneder, n = 1..12 i rekkefølge. challenge er null der serveren ikke ga oss den,
    proof er null der ingenting er levert, og reaction er null der Herman ikke har stemplet.
    Kaster NoContactError når serveren ikke kan nås. */
export async function loadTour(role: Role, now: Date): Promise<TourMonth[]> {
  const [challenges, proofs, reactions] = await Promise.all([
    role === "herman" ? everyChallenge() : openedChallenges(now),
    everyProof(),
    proofsOn ? everyReaction() : new Map<number, Reaction>(),
  ]);
  return NUMBERS.map((n) => ({
    n,
    challenge: challenges.get(n) ?? null,
    proof: proofs.get(n) ?? null,
    reaction: reactions.get(n) ?? null,
  }));
}

/** Herman: hele months i én lesing. */
async function everyChallenge(): Promise<Map<number, Challenge>> {
  const found = new Map<number, Challenge>();
  const answer = await ask(() => getDocs(collection(db, "months")));
  if (answer === REFUSED) return found;
  for (const month of answer.docs) {
    const n = monthFromId(month.id);
    const challenge = challengeFrom(month.data());
    if (n && challenge) found.set(n, challenge);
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

/** Alle fire: hele proofs i én lesing. */
async function everyProof(): Promise<Map<number, ProofStatus>> {
  const found = new Map<number, ProofStatus>();
  const answer = await ask(() => getDocs(collection(db, "proofs")));
  if (answer === REFUSED) return found;
  for (const status of answer.docs) {
    const n = monthFromId(status.id);
    const proof = proofFrom(status.data());
    if (n && proof) found.set(n, proof);
  }
  return found;
}

/** Alle fire: hele reactions i én lesing. */
async function everyReaction(): Promise<Map<number, Reaction>> {
  const found = new Map<number, Reaction>();
  const answer = await ask(() => getDocs(collection(db, "reactions")));
  if (answer === REFUSED) return found;
  for (const stamped of answer.docs) {
    const n = monthFromId(stamped.id);
    const reaction = reactionFrom(stamped.data());
    if (n && reaction) found.set(n, reaction);
  }
  return found;
}
