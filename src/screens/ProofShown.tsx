import type { Ref } from "react";
import type { MediaKind } from "../lib/proof-files";

/** Beviset slik det vises: bildene og videoene med adressen de hentes fra, og teksten. */
export type Shown = { media: { kind: MediaKind; number: number; url: string }[]; text: string };

type Props = {
  shown: Shown;
  /** Hele beviset, så fokus kan flyttes hit når det kom etter PRØV IGJEN. */
  box: Ref<HTMLDivElement>;
};

/** Bildene og videoene i full bredde, og så teksten med linjeskiftene sine. */
export default function ProofShown({ shown, box }: Props) {
  return (
    <div className="proof" tabIndex={-1} ref={box}>
      {shown.media.length > 0 && (
        <ul className="proof-files" role="list">
          {shown.media.map(({ kind, number, url }) => (
            <li className="print" key={url}>
              {/* Bilde og Video er foreløpige ord. Herman har ikke sagt ja til dem ennå. */}
              {kind === "image" ? (
                <img src={url} alt={`Bilde ${number}`} loading="lazy" />
              ) : (
                /* #t får telefonen til å tegne det første bildet i videoen i stedet for en svart rute. */
                <video src={`${url}#t=0.001`} controls playsInline preload="metadata" aria-label={`Video ${number}`} />
              )}
            </li>
          ))}
        </ul>
      )}
      {shown.text.trim() !== "" && <p className="ticket-text">{shown.text}</p>}
    </div>
  );
}
