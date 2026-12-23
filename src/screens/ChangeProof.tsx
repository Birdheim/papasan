import { useEffect, useId, useRef, useState } from "react";
import { fileUrl, removeProof } from "../data/proof";
import { proofsOn } from "../firebase";
import { editionOf, versionOf } from "../lib/poster";
import { numbered } from "../lib/proof-files";
import { useTour } from "../tour/context";
import type { ProofStatus } from "../types";
import { useProofForm, type Chosen } from "./desk-context";
import NoContactLine from "./NoContactLine";

/** Nederst på billetten når beviset er levert: ENDRE åpner skjemaet igjen med det han leverte, og
    FJERN tar beviset bort. Det kan ikke gjøres om, så det spørres én gang til. Da bytter knappene
    plass, så et dobbelttrykk på FJERN treffer AVBRYT. */
export default function ChangeProof({ n, proof }: { n: number; proof: ProofStatus }) {
  const { trial, contents, reload, refresh } = useTour();
  const { change } = useProofForm(n);
  const [step, setStep] = useState<"idle" | "sure" | "busy">("idle");
  const [failed, setFailed] = useState(false);
  const alertId = useId();
  /* Lukket han billetten mens filene ble hentet, skal ikke skjemaet dukke opp av seg selv. */
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  /* Går det ikke, sier linja det, og knappene står som de sto. */
  const run = async (job: () => Promise<void>) => {
    if (step === "busy") return;
    setFailed(false);
    setStep("busy");
    try {
      await job();
    } catch {
      setFailed(true);
      setStep(step);
      /* Er beviset endret fra en annen telefon, er det turnéen som er gammel. */
      if (job === open) refresh();
    }
  };

  const open = async () => {
    const before = await contents.get(n, editionOf(proof));
    if (before == null) throw new Error("ingen bevis");
    const files = await Promise.all(
      numbered(before.files).map(
        async ({ file, kind }): Promise<Chosen> => ({
          id: file.path,
          size: file.size,
          kind,
          stored: file,
          url: await fileUrl(file.path),
        }),
      ),
    );
    if (here.current) change({ before, version: versionOf(proof), shared: proof.shared, files });
    setStep("idle");
  };

  /* Knappene står stille til turnéen er hentet på nytt. Da er skjemaet tilbake. */
  const remove = async () => {
    await removeProof(n, trial);
    reload();
  };

  const sure = step === "sure";
  const button = { type: "button", "aria-disabled": step === "busy" || undefined } as const;
  return (
    <div className="act">
      <NoContactLine id={alertId} shown={failed} />
      <p className="alert" role="alert">
        {sure && "Da er beviset borte for godt."}
      </p>
      <div className="pair">
        {/* Er opplastingen av, ligger prøven bare på telefonen, og kan ikke endres. */}
        {(sure || proofsOn) && (
          <button
            {...button}
            className={sure ? "button" : "button button--line"}
            onClick={() => void run(sure ? remove : open)}
          >
            {sure ? "FJERN" : "ENDRE"}
          </button>
        )}
        <button
          {...button}
          className="button button--line"
          onClick={() => {
            if (step === "busy") return;
            setFailed(false);
            setStep(sure ? "idle" : "sure");
          }}
        >
          {sure ? "AVBRYT" : "FJERN"}
        </button>
      </div>
    </div>
  );
}
