import { useEffect, useRef, type CSSProperties } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { proofsOn } from "../firebase";
import { HOUSE } from "../lib/faces";
import { em } from "../lib/lineup";
import { deadlineDay, openingDay, osloDate } from "../lib/schedule";
import { stubParts } from "../lib/stub";
import { parseMonth } from "../lib/ticket";
import { MONTHS } from "../lib/tour";
import { useTour } from "../tour/context";
import { useSending } from "./desk-context";
import ProofStub from "./ProofStub";
import { useClose } from "./useClose";

/** Bredden av tittelen og av det lengste ordet i den, i em. Stilarket setter tittelen på én
    linje når den blir stor nok, og ellers så stort som det lengste ordet tillater. */
function titleFit(title: string): CSSProperties {
  const word = Math.max(...title.split(/\s+/).map((part) => em(part, HOUSE)));
  return { ["--line" as string]: em(title, HOUSE).toFixed(3), ["--word" as string]: word.toFixed(3) };
}

/** Billetten for én måned, over plakaten. Åpen når vi har utfordringen, ellers låst. */
export default function TicketSheet() {
  const n = parseMonth(useParams().n);
  const { role, months } = useTour();
  const ticket = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /* Skranken (ProofDesk) vet om beviset for denne måneden er på vei opp. Da skal billetten
     ikke kunne lukkes ved et uhell: verken krysset eller Escape virker, og AVBRYT er veien ut. */
  const busy = useSending(n);
  const { sheet, onClick } = useClose(busy);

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

  if (n == null) return <Navigate to="/" replace />;
  if (months == null || role == null) return null;

  const month = months[n - 1];
  const { challenge, proof } = month;
  /* Talongen under utfordringen. Er bryteren av, finnes den ikke. */
  const parts = stubParts(month, role, proofsOn);

  return (
    <div className="sheet" ref={sheet} role="dialog" aria-modal="true" aria-labelledby="billett-tittel">
      <div className="sheet-dim" />
      <div className="sheet-body">
        <div className="sheet-top">
          <p className="sheet-heading">{MONTHS[n - 1].name}</p>
          {/* Lukk er foreløpig. Herman har ikke sagt ja til ordet ennå. */}
          <Link className="close" to="/" replace aria-label="Lukk" aria-disabled={busy || undefined} onClick={onClick}>
            ×
          </Link>
        </div>
        {challenge ? (
          <article className="slip ticket" ref={ticket}>
            <h2
              id="billett-tittel"
              className="ticket-title"
              tabIndex={-1}
              ref={heading}
              style={titleFit(challenge.title)}
            >
              {challenge.title}
            </h2>
            <p className="ticket-text">{challenge.text}</p>
            {/* Januar står uten fristlinje. Det har Herman bestemt. */}
            {n !== 1 && <p className="ticket-deadline">Frist {deadlineDay(n)}</p>}
            {proof && (
              <p className="ticket-done">
                <span className="stamp">GJORT</span> <span>{osloDate(proof.deliveredAt)}</span>
              </p>
            )}
            {/* key: en annen måned er en annen talong, med sitt eget skjema. */}
            {parts && <ProofStub key={n} n={n} month={month} parts={parts} />}
          </article>
        ) : (
          <article className="slip ticket" data-m={n}>
            <span className="row-bar" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <h2 id="billett-tittel" className="ticket-locked" tabIndex={-1} ref={heading}>
              dørene åpner <span>{openingDay(n)}</span>
            </h2>
          </article>
        )}
      </div>
    </div>
  );
}
