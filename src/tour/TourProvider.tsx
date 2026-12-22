import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { loadTour } from "../data/tour";
import { preloadStorage } from "../firebase";
import { now } from "../lib/clock";
import type { Role } from "../types";
import { TourContext, type Tour } from "./context";

type Props = { role: Role; children: ReactNode };

/** Henter turnéen når gjesten er inne, og på nytt hver gang fanen kommer fram igjen,
    så en fane som har stått åpen over natta ikke viser gårsdagen. */
export function TourProvider({ role, children }: Props) {
  const [tour, setTour] = useState<Tour>({ status: "loading" });
  /* Bare svaret på det siste spørsmålet teller. */
  const latest = useRef(0);

  const refresh = useCallback(() => {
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
  useEffect(preloadStorage, []);

  useEffect(() => {
    refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const reload = useCallback(() => {
    setTour({ status: "loading" });
    refresh();
  }, [refresh]);

  return <TourContext.Provider value={{ tour, role, reload }}>{children}</TourContext.Provider>;
}
