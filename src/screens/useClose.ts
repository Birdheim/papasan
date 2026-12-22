import type { MouseEvent } from "react";
import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/* Å lukke en billett eller backstage skal ikke legge noe nytt i historikken, for da åpner
   Tilbake-knappen det som nettopp ble lukket. Kom vi fra plakaten, går vi ett steg tilbake.
   Kom vi rett inn (en månedslenke, eller en adresse skrevet inn), finnes det ingen plakat
   under, og da byttes siden ut med plakaten. */

/** Det plakaten sender med når den åpner en billett eller backstage. */
export const FROM_POSTER = { fromPoster: true } as const;

/** close lukker. onClick er til ×-lenken, som fortsatt peker på plakaten. */
export function useClose(): { close: () => void; onClick: (event: MouseEvent) => void } {
  const navigate = useNavigate();
  const state: unknown = useLocation().state;
  const fromPoster =
    typeof state === "object" && state !== null && "fromPoster" in state && state.fromPoster === true;

  const close = useCallback(() => {
    if (fromPoster) navigate(-1);
    else navigate("/", { replace: true });
  }, [fromPoster, navigate]);

  const onClick = useCallback(
    (event: MouseEvent) => {
      event.preventDefault();
      close();
    },
    [close],
  );

  return { close, onClick };
}
