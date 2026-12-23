import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { loadProofContent } from "../data/proof";
import { loadTour } from "../data/tour";
import { preloadStorage } from "../firebase";
import { now } from "../lib/clock";
import { keptMonths } from "../lib/poster";
import { createProofCache } from "../lib/proof-cache";
import type { Role, TourMonth } from "../types";
import { TourContext, type Tour } from "./context";

type Props = {
  /** Den som er sluppet inn, eller null når ingen er det. */
  role: Role | null;
  children: ReactNode;
};

/** Står over hele siden, også døra, så plakaten på veggen er den samme før og etter at han er
    sluppet inn. Henter turnéen når gjesten er inne, og på nytt hver gang fanen kommer fram igjen,
    så en fane som har stått åpen over natta ikke viser gårsdagen. */
export function TourProvider({ role, children }: Props) {
  const [tour, setTour] = useState<Tour>({ status: "loading" });
  /* Bare svaret på det siste spørsmålet teller. */
  const latest = useRef(0);

  /* Etter en levering, en deling eller et stempel hentes turnéen på nytt. Da står månedene vi
     hadde til svaret kommer, så billetten ikke blir borte under den som ser på. De holdes
     her, over skjermene: en billett åpnet fra arkivet lukkes tilbake til Backstage, og raden
     han åpnet, må stå der selv om svaret ikke har kommet. */
  const [kept, setKept] = useState<TourMonth[] | null>(null);

  /* Innholdet i bevisene: det lille bildet til radene og hele beviset til billetten. Lageret
     hører til den som er inne. Slipper en annen inn, begynner det tomt, så ingen får se noe
     en annen fikk lese. Det leser ingenting før noen ber om det. */
  const [shelf, setShelf] = useState(() => ({ role, contents: createProofCache(loadProofContent) }));

  /* Månedene hører også til den som er inne. Går han ut, eller slipper en annen inn, er de borte
     før noe tegnes. */
  const changed = shelf.role !== role;
  const shown = changed ? null : keptMonths(kept, tour);
  if (changed) {
    setShelf({ role, contents: createProofCache(loadProofContent) });
    setTour({ status: "loading" });
  }
  if (shown !== kept) setKept(shown);

  const refresh = useCallback(() => {
    if (role == null) return;
    const id = ++latest.current;
    loadTour(role, now()).then(
      (months) => {
        if (id === latest.current) setTour({ status: "ready", months });
      },
      () => {
        /* Feiler en oppfriskning, står det vi allerede har. */
        if (id === latest.current) setTour((old) => (old.status === "ready" ? old : { status: "no-contact" }));
      },
    );
  }, [role]);

  /* Koden for Storage hentes med en gang gjesten er inne, og ikke først når han leverer. */
  useEffect(() => {
    if (role != null) preloadStorage();
  }, [role]);

  useEffect(() => {
    const answers = latest;
    refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      /* Et svar som er på vei, var til den som var inne da det ble spurt. */
      answers.current++;
    };
  }, [refresh]);

  const reload = useCallback(() => {
    setTour({ status: "loading" });
    refresh();
  }, [refresh]);

  return (
    <TourContext.Provider value={{ tour, months: shown, role, reload, contents: shelf.contents }}>
      {children}
    </TourContext.Provider>
  );
}
