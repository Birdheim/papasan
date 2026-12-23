import { useEffect, useMemo, type Ref } from "react";
import { Link } from "react-router-dom";
import { now } from "../lib/clock";
import { faceOf } from "../lib/faces";
import { lineup } from "../lib/lineup";
import { rowInput, rowMark, rowStates } from "../lib/poster";
import { isBeforeTour, waitsAt } from "../lib/schedule";
import { SOUNDCHECK } from "../lib/tour";
import { loadFaces } from "../stage/faces";
import { useTour } from "../tour/context";
import type { Role, TourMonth } from "../types";
import Greeting from "./Greeting";
import Logo from "./Logo";
import Row, { TapedRow } from "./Row";
import { FROM_POSTER } from "./useClose";
import { usePictures } from "./usePictures";

type Props = {
  /** Månedene, eller null: da er alle navnene teipet over, som fra døra. */
  months: TourMonth[] | null;
  ref?: Ref<HTMLElement>;
};

/* Størrelsen på de tolv teipede navnene fra døra: ett stort, ett mellomstort, og så mindre. */
const DOOR_TIERS = [0, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3];

/** Plakaten: tolv navn, ett per måned, satt som på en festivalplakat, og lydprøven foran dem.
    Måneden som gjelder nå, står øverst og rød. En billett legger seg over når et navn åpnes. */
export default function Poster({ months, ref }: Props) {
  const { role } = useTour();
  if (months == null || role == null) {
    return (
      <main className="poster poster--door" ref={ref} tabIndex={-1}>
        <header className="poster-top">
          <h1 className="poster-logo">
            <Logo />
          </h1>
        </header>
        <ol className="rows" role="list" aria-hidden="true">
          {DOOR_TIERS.map((tier, i) => (
            <TapedRow key={i} n={i + 1} tier={tier} />
          ))}
        </ol>
        {isBeforeTour(now()) && <Greeting />}
      </main>
    );
  }
  return (
    <main className={role === "herman" ? "poster poster--herman" : "poster"} ref={ref} tabIndex={-1}>
      <header className="poster-top">
        <h1 className="poster-logo">
          <Logo />
        </h1>
        <Link className="pass" to="/backstage" state={FROM_POSTER}>
          <img src={`${import.meta.env.BASE_URL}aaa-mark.svg`} alt="" width={40} height={33} />
          BACKSTAGE
        </Link>
      </header>
      <Months months={months} role={role} />
    </main>
  );
}

function Months({ months, role }: { months: TourMonth[]; role: Role }) {
  const { proofs } = useTour();
  /* De små bildene til de spilte radene. De kommer etter at plakaten står der. */
  const pictures = usePictures(months);

  const clock = now();
  const states = rowStates(months.map((month) => rowInput(month, role, clock)));
  const key = states.join();
  const { lead, small, placed } = useMemo(
    () =>
      lineup(
        months.map(({ n, challenge }, i) => ({
          state: states[i],
          title: challenge?.title ?? null,
          face: faceOf(n, challenge?.typeface),
          wide: n === SOUNDCHECK,
        })),
      ),
    /* states er en ny liste hver gang. key er det samme når innholdet er det. */
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [months, key],
  );
  useEffect(() => loadFaces(placed.flatMap(({ setting }) => setting?.face ?? [])), [placed]);

  /* Hovednavnet står først på arket, og først for tastatur og skjermleser også. */
  const order = months.map((_, i) => i);
  const red = states.indexOf("now");
  if (red > 0) order.unshift(...order.splice(red, 1));

  return (
    <ol className="rows" role="list" style={lead == null ? undefined : { ["--lead" as string]: lead.toFixed(4) }}>
      {order.map((i) => (
        <Row
          key={months[i].n}
          month={months[i]}
          state={states[i]}
          waits={states[i] === "open" && waitsAt(months[i].n, clock)}
          mark={rowMark(states[i], months[i], role, proofs)}
          picture={pictures.get(months[i].n)}
          setting={placed[i].setting}
          tier={placed[i].tier}
          small={small}
        />
      ))}
    </ol>
  );
}
