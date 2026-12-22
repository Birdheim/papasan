import { useEffect, useRef, type MouseEvent } from "react";
import { Link, Navigate, useOutletContext, useParams } from "react-router-dom";
import { proofsOn } from "../firebase";
import { deadlineDay, openingDay, osloDate } from "../lib/schedule";
import { stubParts } from "../lib/stub";
import { parseMonth } from "../lib/ticket";
import { MONTHS } from "../lib/tour";
import { useTour } from "../tour/context";
import type { TourMonth } from "../types";
import { useSending } from "./desk-context";
import ProofStub from "./ProofStub";
import { useClose } from "./useClose";

/* Krysset mens noe lastes opp: lenken står der, men fører ingen steder. */
function stay(event: MouseEvent) {
  event.preventDefault();
}

/** Billetten for én måned, over plakaten. Åpen når vi har utfordringen, ellers låst. */
export default function TicketSheet() {
  const n = parseMonth(useParams().n);
  const months = useOutletContext<TourMonth[]>();
  const { role } = useTour();
  const { close, onClick } = useClose();
  const ticket = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /* Skranken (ProofDesk) vet om beviset for denne måneden er på vei opp. Da skal billetten
     ikke kunne lukkes ved et uhell: verken krysset eller Escape virker, og AVBRYT er veien ut. */
  const busy = useSending(n);

  /* Fokus går til billetten når den åpnes, og tilbake til raden når den lukkes. Har talongen
     alt tatt fokus, får den beholde det: åpnes billetten midt i en opplasting (han gikk tilbake
     og ble ført hit igjen), er det opplastingen han skal se og høre, ikke toppen av billetten. */
  useEffect(() => {
    const focused = document.activeElement;
    const taken = focused !== heading.current && ticket.current?.contains(focused);
    if (!taken) heading.current?.focus();
    return () => document.getElementById(`rad-${n}`)?.focus();
  }, [n]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close, busy]);

  if (n == null) return <Navigate to="/" replace />;

  const month = months[n - 1];
  const { challenge, proof } = month;
  /* Talongen under utfordringen. Er bryteren av, finnes den ikke, og billetten er som før. */
  const parts = stubParts(month, role, proofsOn);

  return (
    <div className="plain sheet" role="dialog" aria-modal="true" aria-labelledby="billett-tittel">
      <div className="sheet-top">
        <p className="ticket-month">{MONTHS[n - 1].name}</p>
        {/* Lukk er foreløpig. Herman har ikke sagt ja til ordet ennå. */}
        <Link
          className="close"
          to="/"
          replace
          aria-label="Lukk"
          aria-disabled={busy || undefined}
          onClick={busy ? stay : onClick}
        >
          ×
        </Link>
      </div>
      {challenge ? (
        <article className="ticket" ref={ticket}>
          <h2 id="billett-tittel" className="ticket-title" tabIndex={-1} ref={heading}>
            {challenge.title}
          </h2>
          <p className="ticket-text">{challenge.text}</p>
          {/* Frist er foreløpig. Herman har ikke sagt ja til ordet ennå. */}
          <p className="ticket-deadline">Frist {deadlineDay(n)}</p>
          {proof && (
            <p className="ticket-done">
              GJORT <span>{osloDate(proof.deliveredAt)}</span>
            </p>
          )}
          {/* key: en annen måned er en annen talong, med sitt eget skjema. */}
          {parts && <ProofStub key={n} n={n} month={month} parts={parts} />}
        </article>
      ) : (
        <article className="ticket">
          <h2 id="billett-tittel" className="ticket-locked" tabIndex={-1} ref={heading}>
            dørene åpner {openingDay(n)}
          </h2>
        </article>
      )}
    </div>
  );
}
