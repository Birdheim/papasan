import { Link } from "react-router-dom";
import Bolt from "../components/Bolt";
import Masthead from "../components/Masthead";
import Screen from "../components/Screen";
import { now } from "../lib/clock";
import { isOpen, MONTHS, two } from "../lib/tour";

/* Teipbitene som dekker månedene som ikke har åpnet. Hver måned har sin egen bit, med bredde i px
   og helning i grader. April til desember er som i tegningen (03-plakaten). Januar til mars er
   ikke tegnet som teip, så de tre er laget i samme stil. */
const TAPES = [
  { width: 96, tilt: 0.9 },
  { width: 112, tilt: -1.1 },
  { width: 88, tilt: 0.7 },
  { width: 104, tilt: -1.2 },
  { width: 84, tilt: 1 },
  { width: 108, tilt: -0.6 },
  { width: 92, tilt: 1.4 },
  { width: 76, tilt: -1.5 },
  { width: 64, tilt: 0.8 },
  { width: 80, tilt: -1 },
  { width: 88, tilt: 1.2 },
  { width: 68, tilt: -0.8 },
];

/* Tre måneder på hver rad. Radene blir mindre nedover, som på en festivalplakat.
   Januar til mars har samme størrelse som den største tegnede raden. */
const ROWS = [
  { months: [1, 2, 3], size: "large" },
  { months: [4, 5, 6], size: "large" },
  { months: [7, 8, 9], size: "medium" },
  { months: [10, 11, 12], size: "small" },
];

/** Plakaten (03-plakaten), forsiden til Papasan.
    Foreløpig er bare månedene som ikke har åpnet med. Den hvite blokken med månedens utfordring
    og titlene som er gjort, kommer når utfordringene og bevisene ligger i Firebase. */
export default function Poster() {
  const today = now();
  const rows = ROWS.map((row) => ({ ...row, months: row.months.filter((n) => !isOpen(n, today)) })).filter(
    (row) => row.months.length > 0,
  );
  /* teller bevis som er levert, når de finnes */
  const done = 0;
  return (
    <Screen>
      <Masthead left="HERMAN PRESENTERER" right="INGEN REFUSJON" />
      <div className="poster-tagline mono">
        <Bolt width={11} height={16} />
        <span>JANUAR–DESEMBER · ÉN I MÅNEDEN</span>
        <Bolt width={11} height={16} />
      </div>
      {rows.length > 0 && (
        <div className="poster-tapes">
          {rows.map((row) => (
            <div key={row.months[0]} className={`poster-tape-row poster-tape-row--${row.size}`}>
              {row.months.map((n) => (
                <Link key={n} className="poster-tape" to={`/m/${n}`}>
                  <span className="poster-tape-label mono">
                    {MONTHS[n - 1].short} · 01.{two(n)}
                  </span>
                  <span
                    aria-hidden="true"
                    className="poster-tape-strip"
                    style={{ width: TAPES[n - 1].width, transform: `rotate(${TAPES[n - 1].tilt}deg)` }}
                  />
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
      <p className="poster-rule mono">ETT NYTT BAND SLIPPES DEN 1. HVER MÅNED</p>
      <div className="edge-line poster-foot mono">
        <span>{done} AV 12 GJORT</span>
        <Link to="/hva-er-dette">HVA ER DETTE?</Link>
      </div>
    </Screen>
  );
}
