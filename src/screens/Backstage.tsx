import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { proofsOn } from "../firebase";
import { archiveView } from "../lib/archive";
import { now } from "../lib/clock";
import { faceOf } from "../lib/faces";
import { nameSetting } from "../lib/lineup";
import { useTour } from "../tour/context";
import Row from "./Row";
import Steps from "./Steps";
import { useClose } from "./useClose";
import { usePictures } from "./usePictures";

/** Backstage er baksiden av passet: slik virker det, og under det arkivet. Arkivet er de spilte
    månedene, og hver rad åpner billetten sin, som på plakaten. */
export default function Backstage() {
  const { sheet, onClick } = useClose();
  const { tour, months, role } = useTour();
  const heading = useRef<HTMLHeadingElement>(null);
  /* De små bildene, de samme som på plakaten. Er bryteren av, spørres det ikke om noen. */
  const pictures = usePictures(months);

  /* Fokus går hit når passet snus, og tilbake til passet når Backstage lukkes. Kommer han fra en
     billett i arkivet, har den alt gitt fokus tilbake til raden sin. */
  useEffect(() => {
    if (!sheet.current?.contains(document.activeElement)) heading.current?.focus({ preventScroll: true });
    return () => document.querySelector<HTMLElement>(".pass")?.focus({ preventScroll: true });
  }, [sheet]);

  /* Er bryteren av (proofsOn er false), finnes det ikke noe arkiv. */
  const archive = role == null ? null : archiveView(tour.status, months, role, now(), proofsOn);
  const rows = archive?.status === "ready" ? archive.rows : [];

  return (
    <div className="sheet" ref={sheet} role="dialog" aria-modal="true" aria-labelledby="backstage-tittel">
      <div className="sheet-dim" />
      <div className="sheet-body">
        <div className="sheet-top">
          <h2 id="backstage-tittel" className="sheet-heading" tabIndex={-1} ref={heading}>
            BACKSTAGE
          </h2>
          {/* Lukk er foreløpig. Herman har ikke sagt ja til ordet ennå. */}
          <Link className="close" to="/" replace aria-label="Lukk" onClick={onClick}>
            ×
          </Link>
        </div>
        <div className="slip pass-back">
          <Steps />
          {/* Arkivet har ingen overskrift. Uten spilte måneder står det ingenting her. */}
          {rows.length > 0 && (
            <ol className="rows archive" role="list">
              {rows.map(({ month, mark }) => (
                <Row
                  key={month.n}
                  month={month}
                  state="played"
                  mark={mark}
                  picture={pictures.get(month.n)}
                  setting={
                    month.challenge && nameSetting(month.challenge.title, faceOf(month.n, month.challenge.typeface))
                  }
                  archived
                />
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
