import { useTour } from "../tour/context";
import type { ProofStatus } from "../types";

/** Bare for Herman, når han ser siden slik Papasan ser den: linja som sier at det han leverer, er
    en prøve. Han kan endre den og ta den bort, som Papasan kan med sitt. */
export default function TrialNote({ proof }: { proof: ProofStatus | null }) {
  const { trial } = useTour();
  if (!trial || (proof && !proof.trial)) return null;
  return <p className="trial-note">Dette er en prøve. Papasan ser den ikke.</p>;
}
