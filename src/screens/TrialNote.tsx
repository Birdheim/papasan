import { useId, useState } from "react";
import { removeTrial } from "../data/proof";
import { useTour } from "../tour/context";
import type { ProofStatus } from "../types";
import NoContactLine from "./NoContactLine";

type Props = { n: number; proof: ProofStatus | null };

/** Bare for Herman, når han ser siden slik Papasan ser den: linja som sier at det han leverer, er
    en prøve, og knappen som tar den bort, så han kan prøve igjen. */
export default function TrialNote({ n, proof }: Props) {
  const { trial, reload } = useTour();
  const [step, setStep] = useState<"idle" | "busy" | "failed">("idle");
  const alertId = useId();
  if (!trial || (proof && !proof.trial)) return null;

  const remove = () => {
    if (step === "busy") return;
    setStep("busy");
    /* Knappen står til turnéen er hentet på nytt. Da er skjemaet tilbake. */
    removeTrial(n).then(
      () => {
        setStep("idle");
        reload();
      },
      () => setStep("failed"),
    );
  };

  return (
    <div className="act">
      <p className="trial-note">Dette er en prøve. Papasan ser den ikke.</p>
      {proof && (
        <>
          <NoContactLine id={alertId} shown={step === "failed"} />
          <button
            type="button"
            className="button button--line"
            aria-describedby={step === "failed" ? alertId : undefined}
            aria-disabled={step === "busy" || undefined}
            onClick={remove}
          >
            {step === "failed" ? "PRØV IGJEN" : "FJERN PRØVEN"}
          </button>
        </>
      )}
    </div>
  );
}
