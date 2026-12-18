import { Link } from "react-router-dom";
import BackLink from "../components/BackLink";
import Screen from "../components/Screen";
import Ticket from "../components/Ticket";
import { now } from "../lib/clock";
import { currentMonth, daysUntilOpen, MONTHS, two } from "../lib/tour";

/** En måned som ikke har åpnet ennå (08-laast-maaned). Utfordringen er sladdet. */
export default function Locked({ month }: { month: number }) {
  const today = now();
  const days = daysUntilOpen(month, today);
  const current = currentMonth(today);
  const { short, name } = MONTHS[month - 1];
  return (
    <Screen kind="ticket">
      <BackLink to="/plakaten">PLAKATEN</BackLink>
      <div className="ticket-stage">
        <Ticket month={month} className="ticket--locked">
          <div className="ticket-month">{short}</div>
          <div aria-hidden="true" className="redacted redacted--title" />
          <div aria-hidden="true" className="redacted redacted--line1" />
          <div aria-hidden="true" className="redacted redacted--line2" />
          <h1 className="locked-title">Ikke ennå</h1>
          <p className="locked-text">Billetten ligger i eska og åpner 1. {name}.</p>
          <div className="ticket-facts ticket-facts--two">
            <div className="ticket-fact">
              <span className="mono">ÅPNER</span>
              <span className="ticket-fact-value">01.{two(month)}</span>
            </div>
            <div className="ticket-fact">
              <span className="mono">OM</span>
              <span className="ticket-fact-value">
                {days} {days === 1 ? "DAG" : "DAGER"}
              </span>
            </div>
          </div>
        </Ticket>
      </div>
      {/* Før turnéen har startet finnes det ingen åpen måned å gå til, så da står ikke knappen der. */}
      {current !== null && (
        <Link className="button-outline" to={`/m/${current}`}>
          GÅ TIL {MONTHS[current - 1].name.toUpperCase()}
        </Link>
      )}
    </Screen>
  );
}
