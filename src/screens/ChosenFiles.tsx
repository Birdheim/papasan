import type { MouseEvent, ReactNode, RefObject } from "react";
import type { MediaKind } from "../lib/proof-files";

/** En fil han har valgt, slik lista viser den. url er forhåndsvisningen. Filnavnet vises aldri. */
export type ChosenFile = { id: string; kind: MediaKind; url: string };

type Props<F extends ChosenFile> = {
  files: readonly F[];
  /** id-en til overskriften lista hører til. */
  labelledBy: string;
  onRemove: (file: F) => void;
  /** Dit fokus går når den siste fila er tatt bort. */
  whenEmpty: RefObject<HTMLButtonElement | null>;
  /** Knappen som legger til flere. Den ligger som et tomt bilde sist i rekka, eller null når det er fullt. */
  add: ReactNode;
};

/** Filene han har valgt, som bilder teipet på talongen, hvert med et kryss for å ta det bort. */
export default function ChosenFiles<F extends ChosenFile>({ files, labelledBy, onRemove, whenEmpty, add }: Props<F>) {
  /* Knappen han trykket på blir borte. Fokus går til naboen, så det ikke havner utenfor billetten. */
  const remove = (event: MouseEvent<HTMLButtonElement>, file: F) => {
    const item = event.currentTarget.closest("li");
    const neighbour = item?.nextElementSibling ?? item?.previousElementSibling;
    const next = neighbour?.querySelector("button") ?? whenEmpty.current;
    onRemove(file);
    next?.focus();
  };

  return (
    <ul className="prints" role="list" aria-labelledby={labelledBy}>
      {files.map((file) => (
        <li className="print" key={file.id}>
          {file.kind === "image" ? (
            <img src={file.url} alt="" />
          ) : (
            /* #t får telefonen til å tegne det første bildet i videoen i stedet for en svart rute. */
            <video
              src={`${file.url}#t=0.001`}
              muted
              playsInline
              preload="metadata"
              disablePictureInPicture
              aria-hidden="true"
              tabIndex={-1}
            />
          )}
          {/* Fjern er foreløpig. Herman har ikke sagt ja til ordet ennå. */}
          <button type="button" className="remove" aria-label="Fjern" onClick={(event) => remove(event, file)}>
            ×
          </button>
        </li>
      ))}
      {add && <li className="print print--add">{add}</li>}
    </ul>
  );
}
