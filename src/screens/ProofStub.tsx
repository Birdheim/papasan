import { useState } from "react";
import type { StubParts } from "../lib/stub";
import type { TourMonth } from "../types";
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
    deling, stempel og kommentar. */
export default function ProofStub({ n, month, parts }: Props) {
  /* Åpnet talongen med skjemaet? Kommer beviset mens den står åpen, er det nettopp levert.
     Det gjelder også når billetten ble åpnet på nytt midt i opplastingen, for eksempel etter
     Tilbake-knappen: skjemaet står der til turnéen viser beviset. */
  const [openedWithForm] = useState(parts.form);

  return (
    <div className="stub">
      <TrialNote n={n} proof={month.proof} />
      {parts.form && <ProofForm n={n} />}
      {parts.sharing && <Sharing n={n} shared={parts.sharing === "shared"} arrived={openedWithForm} />}
      {parts.content && month.proof && <ProofView n={n} deliveredAt={month.proof.deliveredAt} />}
      {parts.reaction && month.reaction && <ReactionView reaction={month.reaction} />}
      {parts.stampForm && <StampForm n={n} reaction={month.reaction} />}
    </div>
  );
}
