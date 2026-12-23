import { useEffect, useRef } from "react";
import Steps from "./Steps";
import { useSlip } from "./useSlip";

type Props = {
  onContinue: () => void;
};

/** Første gang Papasan er inne: slik virker det, én gang, før noe annet. */
export default function FirstVisit({ onContinue }: Props) {
  const { sheet, leave } = useSlip();
  const slip = useRef<HTMLDivElement>(null);
  /* Lappen kommer av seg selv. Fokus på den gjør at en skjermleser leser stegene. */
  useEffect(() => slip.current?.focus({ preventScroll: true }), []);

  return (
    <div className="sheet" ref={sheet}>
      <div className="sheet-dim" />
      <div className="sheet-body sheet-body--first">
        <div className="slip torn" ref={slip} tabIndex={-1}>
          <Steps />
          <button type="button" className="button" onClick={() => leave(onContinue)}>
            VIDERE
          </button>
        </div>
      </div>
    </div>
  );
}
