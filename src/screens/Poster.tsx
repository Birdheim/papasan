import { useState } from "react";
import { Link, Outlet, useMatch } from "react-router-dom";
import { proofsOn } from "../firebase";
import { now } from "../lib/clock";
import { keptMonths, rowInput, rowMark, rowStates, type RowMark, type RowState } from "../lib/poster";
import { openingDay } from "../lib/schedule";
import { MONTHS } from "../lib/tour";
import { useTour } from "../tour/context";
import type { TourMonth } from "../types";
import Checking from "./Checking";
import Logo from "./Logo";
import NoContact from "./NoContact";
import { FROM_POSTER } from "./useClose";

/** Plakaten: tolv rader, én per måned. Billetten legger seg over når en rad åpnes. */
export default function Poster() {
  const { tour, role, reload } = useTour();
  const ticketOpen = useMatch("/m/:n") != null;

  /* Etter en levering, en deling eller et stempel hentes turnéen på nytt. Da står månedene vi
     hadde til svaret kommer, så billetten ikke blir borte under den som ser på. */
  const [kept, setKept] = useState<TourMonth[] | null>(null);
  const months = keptMonths(kept, tour);
  if (months !== kept) setKept(months);

  if (tour.status === "no-contact") return <NoContact onRetry={reload} />;
  if (months == null) return <Checking />;

  const clock = now();
  const states = rowStates(months.map((month) => rowInput(month, role, clock)));

  return (
    <>
      <main className="plain poster" inert={ticketOpen}>
        <header className="poster-top">
          <h1 className="poster-logo">
            <Logo />
          </h1>
          <Link className="pass" to="/backstage" state={FROM_POSTER}>
            <img src={`${import.meta.env.BASE_URL}aaa-mark.svg`} alt="" width={36} height={30} />
            BACKSTAGE
          </Link>
        </header>
        <ol className="rows" role="list">
          {months.map((month, i) => (
            <Row key={month.n} month={month} state={states[i]} mark={rowMark(states[i], month, role, proofsOn)} />
          ))}
        </ol>
      </main>
      <Outlet context={months} />
    </>
  );
}

function Row({ month, state, mark }: { month: TourMonth; state: RowState; mark: RowMark | null }) {
  const title = month.challenge?.title;
  const body = (
    <>
      <span className="row-month">{MONTHS[month.n - 1].name}</span>
      {title == null ? (
        <span className="row-bar" aria-hidden="true" />
      ) : state === "played" ? (
        <s className="row-title">{title}</s>
      ) : (
        <span className="row-title">{title}</span>
      )}
      {mark && <span className="row-mark">{mark === "new-proof" ? "NYTT BEVIS" : "GJORT"}</span>}
      {state === "coming" && <span className="row-when">annonseres {openingDay(month.n)}</span>}
    </>
  );
  return (
    <li className={`row row--${state}`}>
      {/* En rad åpner billetten sin bare når vi har noe å vise på den. */}
      {title == null ? (
        <div className="row-inner" id={`rad-${month.n}`} tabIndex={-1}>
          {body}
        </div>
      ) : (
        <Link
          className="row-inner"
          id={`rad-${month.n}`}
          to={`/m/${month.n}`}
          state={FROM_POSTER}
          aria-current={state === "now" ? "true" : undefined}
        >
          {body}
        </Link>
      )}
    </li>
  );
}
