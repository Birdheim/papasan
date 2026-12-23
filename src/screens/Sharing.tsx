import { useEffect, useId, useRef, useState } from "react";
import { shareProof } from "../data/proof";
import { useTour } from "../tour/context";
import NoContactLine from "./NoContactLine";

type Props = {
  n: number;
  shared: boolean;
  /** Talongen viste skjemaet rett før: beviset er nettopp levert herfra. */
  arrived: boolean;
};

/** Papasans egen linje om hvem som ser beviset. Er det bare ham, kan han dele det herfra.
    Det kan ikke gjøres om, og det spørres ikke en gang til: skjemaet sa fra da han valgte. */
export default function Sharing({ n, shared, arrived }: Props) {
  const { trial, reload } = useTour();
  const [step, setStep] = useState<"idle" | "busy" | "failed">("idle");
  const alertId = useId();
  const line = useRef<HTMLParagraphElement>(null);

  /* Rett etter en levering, og rett etter en deling, er det han hadde fokus på blitt borte.
     Fokus går til linja, så han og en skjermleser er på rett sted. seen husker hva som sto
     der sist, så dette ikke skjer bare fordi billetten ble åpnet. */
  const seen = useRef<boolean | null>(null);
  useEffect(() => {
    const before = seen.current;
    seen.current = shared;
    if (before === null ? arrived : before !== shared) line.current?.focus();
  }, [shared, arrived]);

  if (shared) {
    return (
      <p className="stub-status" tabIndex={-1} ref={line}>
        DELT MED FAMMEN
      </p>
    );
  }

  const share = () => {
    if (step === "busy") return;
    setStep("busy");
    /* Etter et ja fra serveren står knappen stille til turnéen er hentet på nytt. Da sier
       billetten DELT MED FAMMEN, og knappen er borte. */
    shareProof(n, trial).then(reload, () => setStep("failed"));
  };

  return (
    <div className="sharing">
      <p className="stub-status" tabIndex={-1} ref={line}>
        BARE DU SER DETTE
      </p>
      <div className="act">
        <NoContactLine id={alertId} shown={step === "failed"} />
        {/* Én knapp som blir stående, så fokus ikke blir borte. Uten kontakt heter den PRØV IGJEN
            og deler på nytt. Mens den venter på serveren, gjør et trykk ingenting. */}
        <button
          type="button"
          className="button"
          aria-describedby={step === "failed" ? alertId : undefined}
          aria-disabled={step === "busy" || undefined}
          onClick={share}
        >
          {step === "failed" ? "PRØV IGJEN" : "DEL MED FAMMEN"}
        </button>
      </div>
    </div>
  );
}
