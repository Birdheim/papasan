import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { FACES, HOUSE, faceOf } from "../lib/faces";
import { em, fitTicket } from "../lib/lineup";
import { now } from "../lib/clock";
import { monthAt } from "../lib/poster";
import { deadlineDay, openingDay, osloDate, waitsAt } from "../lib/schedule";
import { stubParts } from "../lib/stub";
import { parseMonth } from "../lib/ticket";
import { monthName } from "../lib/tour";
import { useTour } from "../tour/context";
import { useSending, useUploading } from "./desk-context";
import ProofStub from "./ProofStub";
import { useClose } from "./useClose";

/** Billetten for én måned, over plakaten. Åpen når vi har utfordringen, ellers låst. */
export default function TicketSheet() {
  const n = parseMonth(useParams().n);
  const { role, months, proofs } = useTour();
  const ticket = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /* Skranken (ProofDesk) vet om beviset for denne måneden er på vei opp. Da skal billetten
     ikke kunne lukkes ved et uhell: verken krysset eller Escape virker, og AVBRYT er veien ut. */
  const busy = useSending(n);
  /* Står opplastingen på billetten, er det den han kommer tilbake til, og da skrives ingenting ut. */
  const uploading = useUploading(n);
  const { sheet, onClick, outside } = useClose(busy, uploading ? null : n);

  /* Fokus går til billetten når den åpnes, og tilbake til raden når den lukkes. Har talongen
     alt tatt fokus, får den beholde det: åpnes billetten midt i en opplasting (han gikk tilbake
     og ble ført hit igjen), er det opplastingen han skal se og høre, ikke toppen av billetten.
     Ble billetten åpnet fra arkivet, er det Backstage som står der når den er lukket. Ryddingen
     her kjører etter at skjermen er byttet, så den finner raden i arkivet. */
  useEffect(() => {
    const focused = document.activeElement;
    const taken = focused !== heading.current && ticket.current?.contains(focused);
    if (!taken) heading.current?.focus({ preventScroll: true });
    return () => {
      const row = document.getElementById(`arkiv-${n}`) ?? document.getElementById(`rad-${n}`);
      row?.focus({ preventScroll: true });
    };
  }, [n]);

  /* Måneden han sto på uten bevis. Kommer beviset mens billetten er oppe, er det nettopp levert,
     og da slås stempelet ned mens han ser på. */
  const [waited, setWaited] = useState<number | null>(null);
  const month = n != null && months != null ? monthAt(months, n) : null;
  const waiting = month != null && month.proof == null;
  if (waiting && waited !== n) setWaited(n);

  if (n == null) return <Navigate to="/" replace />;
  if (months == null || role == null) return null;
  /* Lydprøven finnes ikke før vi får lese den. */
  if (month == null) return <Navigate to="/" replace />;

  const { challenge, proof } = month;
  const parts = stubParts(month, role, proofs, waitsAt(n, now()));

  const name = monthName(n);
  /* Navnet står i månedens egen skrift, som på plakaten. */
  const fit = challenge && fitTicket(challenge.title, faceOf(n, challenge.typeface));

  return (
    <div className="sheet" ref={sheet} role="dialog" aria-modal="true" aria-labelledby="billett-tittel" {...outside}>
      <div className="sheet-dim" />
      <div className="sheet-body">
        <div className="sheet-top">
          {/* Lukk er foreløpig. Herman har ikke sagt ja til ordet ennå. */}
          <Link className="close" to="/" replace aria-label="Lukk" aria-disabled={busy || undefined} onClick={onClick}>
            ×
          </Link>
        </div>
        {/* Billetten er i to deler, med hakk og perforering mellom: utfordringen, og talongen. */}
        <article className="slip ticket" data-m={n} ref={ticket}>
          <div className="ticket-main">
            <p className="ticket-band">PAPASAN PÅ TURNÉ 2027</p>
            <p className="ticket-month" style={{ ["--em" as string]: em(name, HOUSE).toFixed(3) }}>
              {name}
            </p>
            {challenge && fit ? (
              <>
                <h2
                  id="billett-tittel"
                  className="ticket-title"
                  data-face={fit.face}
                  tabIndex={-1}
                  ref={heading}
                  style={{ ["--em" as string]: fit.em.toFixed(3), ["--cap" as string]: FACES[fit.face].cap }}
                >
                  {fit.lines.map((line, i) => (
                    <span className="row-line" key={i}>
                      {/* Mellomrommet er for den som får navnet lest opp. */}
                      {i > 0 && " "}
                      {line}
                    </span>
                  ))}
                </h2>
                <p className="ticket-text">{challenge.text}</p>
              </>
            ) : (
              <>
                <span className="row-bar" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <h2 id="billett-tittel" className="ticket-locked" tabIndex={-1} ref={heading}>
                  dørene åpner <span>{openingDay(n)}</span>
                </h2>
              </>
            )}
          </div>
          <div className="ticket-stub">
            <p className="ticket-line">
              <span>
                NR. {String(n).padStart(2, "0")} / 12
              </span>
              {/* Januar står uten fristlinje. Det har Herman bestemt. Lydprøven har ingen frist. */}
              {challenge && !proof && n > 1 && <span>Frist {deadlineDay(n)}</span>}
            </p>
            {challenge && proof && (
              <p className="ticket-done">
                <span className={waited === n ? "stamp stamp--lands" : "stamp"}>GJORT</span> <span>{osloDate(proof.deliveredAt)}</span>
              </p>
            )}
            {/* key: en annen måned er en annen talong, med sitt eget skjema. */}
            {parts && <ProofStub key={n} n={n} month={month} parts={parts} />}
          </div>
        </article>
      </div>
    </div>
  );
}
