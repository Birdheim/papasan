import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import type { Setting } from "../lib/lineup";
import type { RowMark, RowState } from "../lib/poster";
import { deliveryDay, openingDay } from "../lib/schedule";
import { SOUNDCHECK, monthName } from "../lib/tour";
import type { TourMonth } from "../types";
import { FROM_ARCHIVE, FROM_POSTER } from "./useClose";

type Props = {
  month: TourMonth;
  /** Tilstanden raden er i. Bestemt i src/lib/poster.ts. */
  state: RowState;
  /** Åpen, men kan ikke leveres ennå. Da står dagen den kan leveres fra, der måneden ellers står. */
  waits?: boolean;
  /** Merket på en spilt rad, eller null. Også bestemt i src/lib/poster.ts. */
  mark: RowMark | null;
  /** Det lille bildet fra beviset, som data-URL. null når raden skal ha et bilde som ikke er
      der: det er ikke hentet ennå, eller beviset har ikke noe. undefined når raden ikke skal
      ha bilde: den er ikke spilt, eller den som ser på, får ikke lese beviset (usePictures). */
  picture: string | null | undefined;
  /** Hvordan navnet settes. Regnet ut i src/lib/lineup.ts. null når vi ikke har navnet. */
  setting: Setting | null;
  /** Hvor stor teipen er på en måned som kommer (1–3). */
  tier?: number | null;
  /** Hovednavnet er for lavt for det slitte trykket. */
  small?: boolean;
  /** Raden står i arkivet bak passet. Plakaten ligger under, så id-en må være en annen. */
  archived?: boolean;
};

/* Sidene i det lille bildet på raden, i piksler. Stilarket gir størrelsen på skjermen. */
const WIDTH = 44;
const HEIGHT = 33;

/** Teipen over et navn. */
function Bar({ strips = 3 }: { strips?: number }) {
  return (
    <span className="row-bar" aria-hidden="true">
      {Array.from({ length: strips }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}

/** Et navn som er teipet over og ikke sier noe mer: slik er alle tolv fra døra. Linja over teipen er
    der, men synes ikke, så raden er like høy som når den sier hvilken måned det er. */
export function TapedRow({ n, tier }: { n: number; tier: number }) {
  return (
    <li className="row row--coming" data-m={n} data-tier={tier}>
      <div className="row-inner">
        <span className="row-when">{n}</span>
        <Bar strips={tier === 0 ? 7 : 3} />
      </div>
    </li>
  );
}

/** Ett navn for én måned: på plakaten, og i arkivet bak passet. Åpner billetten for måneden.
    Billetten finner raden igjen på id-en når den lukkes, og gir den fokus. */
export default function Row({ month, state, waits, mark, picture, setting, tier, small, archived }: Props) {
  const { n } = month;
  const name = monthName(n);
  const title = setting && (
    <span className="row-title">
      {setting.lines.map((line, i) => (
        <span className="row-line" key={i}>
          {/* Mellomrommet er for den som får navnet lest opp. */}
          {i > 0 && " "}
          {line}
        </span>
      ))}
    </span>
  );
  const body = (
    <>
      {state === "coming" ? (
        <span className="row-when">
          <span className="row-when-word">annonseres</span> <span className="row-when-date">{openingDay(n)}</span>
        </span>
      ) : waits || n === SOUNDCHECK ? (
        <span className="row-month">{waits ? deliveryDay() : name}</span>
      ) : (
        /* På de små vises bare tre bokstaver av måneden. Hele navnet er der for den som får det lest opp. */
        <span className="row-month">
          {name.slice(0, 3)}
          <span className="row-month-rest">{name.slice(3)}</span>
        </span>
      )}
      {state === "played" ? <span className="row-name">{title}</span> : title}
      {state === "coming" && <Bar />}
      {/* Bildet er pynt ved siden av navnet, så det har ingen tekst. Det er en data-URL som
          har vært gjennom isThumb i src/lib/thumb.ts, både da beviset ble lest og rett før
          den kom hit (thumbsFor). Til bildet er der, holdes plassen av med en tom tegning:
          samme klasse og samme størrelse på elementet, så ingenting i raden flytter seg når
          bildet kommer. */}
      {picture === null && <svg className="row-picture" width={WIDTH} height={HEIGHT} aria-hidden="true" />}
      {picture != null && <img className="row-picture" src={picture} alt="" width={WIDTH} height={HEIGHT} />}
      {mark &&
        (mark === "new-proof" ? (
          <span className="row-mark row-mark--new">NYTT BEVIS</span>
        ) : (
          <span className="row-mark">GJORT</span>
        ))}
    </>
  );

  const classes = ["row", `row--${state}`];
  if (waits) classes.push("row--waits");
  if (setting == null) classes.push("row--blank");
  if (setting?.tall) classes.push("row--tall");
  if (setting?.size?.alone && state !== "open" && tier !== 1) classes.push("row--alone");
  if (state === "now" && small) classes.push("row--small");
  const style = setting && {
    "--em": setting.em.toFixed(2),
    ...(setting.size && { "--s": setting.size.s.toFixed(3) }),
  };
  const id = `${archived ? "arkiv" : "rad"}-${n}`;

  return (
    <li
      className={classes.join(" ")}
      data-m={n}
      data-face={setting?.face}
      data-tier={tier ?? undefined}
      style={(style ?? undefined) as CSSProperties | undefined}
    >
      {/* En rad åpner billetten sin bare når vi har noe å vise på den. */}
      {setting == null ? (
        <div className="row-inner" id={id} tabIndex={-1}>
          {body}
        </div>
      ) : (
        <Link
          className="row-inner"
          id={id}
          to={`/m/${n}`}
          state={archived ? FROM_ARCHIVE : FROM_POSTER}
          aria-current={state === "now" ? "true" : undefined}
        >
          {body}
        </Link>
      )}
    </li>
  );
}
