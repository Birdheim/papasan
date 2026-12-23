import type { MouseEvent } from "react";
import { useCallback, useEffect } from "react";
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

/** Papiret over plakaten, og veien ut av det: krysset, som fortsatt er en lenke til plakaten,
    og Escape. busy er mens det ikke kan lukkes. */
export function useClose(busy = false) {
  const navigate = useNavigate();
  const state: unknown = useLocation().state;
  const { sheet, leave } = useSlip();
  const fromPoster =
    typeof state === "object" && state !== null && "fromPoster" in state && state.fromPoster === true;

  const close = useCallback(() => {
    if (busy) return;
    leave(() => {
      if (fromPoster) navigate(-1);
      else navigate("/", { replace: true });
    });
  }, [busy, fromPoster, leave, navigate]);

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

  return { sheet, onClick };
}
