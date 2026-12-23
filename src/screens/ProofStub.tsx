import { useState } from "react";
import { editionOf } from "../lib/poster";
import { deliveryDay } from "../lib/schedule";
import type { StubParts } from "../lib/stub";
import { useTour } from "../tour/context";
import type { TourMonth } from "../types";
import ChangeProof from "./ChangeProof";
import { useProofForm } from "./desk-context";
import ProofForm from "./ProofForm";
import ProofView from "./ProofView";
import ReactionView from "./ReactionView";
import Sharing from "./Sharing";
import StampForm from "./StampForm";
import TrialNote from "./TrialNote";

type Props = {
  n: number;
  month: TourMonth;
  /** Hvilke deler denne gjesten har på denne billetten. Bestemt i src/lib/stub.ts. */
  parts: StubParts;
};

/** Talongen: det som står under utfordringen. Skjemaet der Papasan leverer, eller beviset med
    deling, stempel og kommentar. Endrer han beviset, står skjemaet der beviset sto. */
export default function ProofStub({ n, month, parts }: Props) {
  const { trial } = useTour();
  const { proof, reaction } = month;
  /* Ser Herman siden slik Papasan ser den, er det bare prøven han kan endre, aldri Papasans bevis. */
  const mine = parts.change && (!trial || proof?.trial === true);
  const changing = useProofForm(n).state.before != null && mine;
  const form = parts.form || changing;

  /* Åpnet talongen med skjemaet, eller med beviset? Kommer det andre mens den står åpen, er det
     noe han nettopp gjorde, og fokus går dit. Det gjelder også når billetten ble åpnet på nytt
     midt i opplastingen, for eksempel etter Tilbake-knappen. */
  const [first] = useState(form);
  const [turned, setTurned] = useState(false);
  if (form !== first && !turned) setTurned(true);

  if (parts.waits) {
    return (
      <div className="stub">
        <p className="later">Du kan levere fra {deliveryDay()}.</p>
      </div>
    );
  }
  return (
    <div className="stub">
      <TrialNote proof={proof} />
      {form ? (
        <ProofForm key={changing ? "endre" : "ny"} n={n} arrived={turned || form !== first} />
      ) : (
        <>
          {parts.sharing && <Sharing n={n} shared={parts.sharing === "shared"} arrived={turned || form !== first} />}
          {parts.content && proof && <ProofView n={n} deliveredAt={editionOf(proof)} />}
          {parts.reaction && reaction && <ReactionView reaction={reaction} />}
          {parts.stampForm && <StampForm n={n} reaction={reaction} />}
          {mine && proof && <ChangeProof n={n} proof={proof} />}
        </>
      )}
    </div>
  );
}
