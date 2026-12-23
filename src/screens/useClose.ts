import type { MouseEvent, PointerEvent } from "react";
import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useSlip } from "./useSlip";

/* Å lukke en billett eller backstage skal ikke legge noe nytt i historikken, for da åpner
   Tilbake-knappen det som nettopp ble lukket. Kom vi fra en rad eller fra passet, går vi ett
   steg tilbake, dit vi kom fra: plakaten, eller Backstage når billetten ble åpnet fra arkivet.
   Kom vi rett inn (en månedslenke, eller en adresse skrevet inn), har vi ikke vært på plakaten,
   og da byttes adressen ut med den. */

/** Det passet og radene sender med når de åpner backstage eller en billett. Radene står på
    plakaten og i arkivet bak passet, og sender det samme begge steder. */
export const FROM_POSTER = { fromPoster: true } as const;
/** Radene i arkivet: billetten ligger over Backstage, og Backstage kommer tilbake når den lukkes. */
export const FROM_ARCHIVE = { fromPoster: true, fromArchive: true } as const;

const says = (state: unknown, key: string) =>
  typeof state === "object" && state !== null && (state as Record<string, unknown>)[key] === true;

/** Traff trykket utenfor papiret? Krysset har sitt eget. */
const isOutside = (target: EventTarget) => target instanceof Element && target.closest(".slip,.close") == null;

/** Papiret over plakaten, og veiene ut av det: krysset, som fortsatt er en lenke til plakaten,
    Escape, og et trykk utenfor papiret (outside settes på laget). busy er mens det ikke kan lukkes.
    close kan ta med noe som skal skje når papiret er borte. stayDim: et annet papir kommer med en
    gang, og plakaten er dempet hele tiden. print er måneden når papiret er en billett som skrives ut. */
export function useClose(busy = false, print: number | null = null) {
  const navigate = useNavigate();
  const state: unknown = useLocation().state;
  const { sheet, leave, settled } = useSlip(print);
  const fromPoster = says(state, "fromPoster");
  const fromArchive = says(state, "fromArchive");

  const close = useCallback(
    (then?: () => void, stayDim = false) => {
      if (busy) return;
      leave(() => {
        if (fromPoster) navigate(-1);
        else navigate("/", { replace: true });
        then?.();
      }, fromArchive || stayDim);
    },
    [busy, fromPoster, fromArchive, leave, navigate],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  const onClick = useCallback(
    (event: MouseEvent) => {
      event.preventDefault();
      close();
    },
    [close],
  );

  /* Trykket må både begynne og slutte utenfor: han kan merke tekst på papiret og slippe ved siden
     av. Mens papiret er på vei opp, teller det ikke: da er det det andre trykket på raden. Skriver
     han i et felt, er trykket ved siden av måten å få bort tastaturet på, og gjør bare det. */
  const began = useRef(false);
  const outside = {
    onPointerDown: (event: PointerEvent) => {
      const field = document.activeElement;
      const writing = field instanceof HTMLTextAreaElement;
      began.current = settled.current && isOutside(event.target) && !writing;
      if (writing && isOutside(event.target)) field.blur();
    },
    /* Mens papiret er på vei, skal ikke et trykk ved siden av ta fokus fra det. */
    onMouseDown: (event: MouseEvent) => {
      if (!settled.current && isOutside(event.target)) event.preventDefault();
    },
    onClick: (event: MouseEvent) => {
      if (began.current && isOutside(event.target)) close();
      began.current = false;
    },
  };

  return { sheet, onClick, close, outside };
}
