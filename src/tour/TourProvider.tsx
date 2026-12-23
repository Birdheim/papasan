import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { loadProofContent } from "../data/proof";
import { loadTour } from "../data/tour";
import { preloadStorage, proofsOn } from "../firebase";
import { now } from "../lib/clock";
import { keptMonths } from "../lib/poster";
import { createProofCache } from "../lib/proof-cache";
import { opensAt } from "../lib/schedule";
import type { Role, TourMonth } from "../types";
import { TourContext, type Tour } from "./context";

type Props = {
  /** Den som er sluppet inn, eller null når ingen er det. */
  me: Role | null;
  children: ReactNode;
};

/** Så lenge er et svar ferskt nok når fanen kommer fram igjen. */
const FRESH_MS = 5000;

/** Klokka turnéen spørres med. Ser Herman Papasans side før gaven er gitt, ser han julaften. */
function clock(trial: boolean): Date {
  const time = now();
  return trial && time < opensAt(1) ? opensAt(1) : time;
}

/** Står over hele siden, også døra, så plakaten på veggen er den samme før og etter at han er
    sluppet inn. Henter turnéen når gjesten er inne, og på nytt hver gang fanen kommer fram igjen,
    så en fane som har stått åpen over natta ikke viser gårsdagen. */
export function TourProvider({ me, children }: Props) {
  /* Herman ser siden slik Papasan ser den. Går han ut, er det over. */
  const [asPapasan, setTrial] = useState(false);
  if (asPapasan && me !== "herman") setTrial(false);
  const trial = asPapasan && me === "herman";
  const role = trial ? "papasan" : me;

  const [tour, setTour] = useState<Tour>({ status: "loading" });
  /* Bare svaret på det siste spørsmålet teller. */
  const latest = useRef(0);
  const asked = useRef(0);

  /* Etter en levering, en deling eller et stempel hentes turnéen på nytt. Da står månedene vi
     hadde til svaret kommer, så billetten ikke blir borte under den som ser på. De holdes
     her, over skjermene: en billett åpnet fra arkivet lukkes tilbake til Backstage, og raden
     han åpnet, må stå der selv om svaret ikke har kommet. */
  const [kept, setKept] = useState<TourMonth[] | null>(null);

  /* Innholdet i bevisene: det lille bildet til radene og hele beviset til billetten. Lageret
     hører til den som er inne. Slipper en annen inn, begynner det tomt, så ingen får se noe
     en annen fikk lese. Det leser ingenting før noen ber om det. */
  /* Hermans prøvebevis ligger for seg selv. Turnéen sier hvilke måneder det gjelder. */
  const [tried] = useState(() => new Set<number>());
  const read = useCallback((n: number) => loadProofContent(n, tried.has(n)), [tried]);
  const [shelf, setShelf] = useState(() => ({ role, trial, contents: createProofCache(read) }));

  /* Månedene hører også til den som er inne. Går han ut, eller slipper en annen inn, er de borte
     før noe tegnes. */
  const changed = shelf.role !== role || shelf.trial !== trial;
  const shown = changed ? null : keptMonths(kept, tour);
  if (changed) {
    setShelf({ role, trial, contents: createProofCache(read) });
    setTour({ status: "loading" });
  }
  if (shown !== kept) setKept(shown);

  const refresh = useCallback(() => {
    if (role == null) return;
    const id = ++latest.current;
    asked.current = Date.now();
    loadTour(role, clock(trial), trial).then(
      (months) => {
        if (id !== latest.current) return;
        tried.clear();
        for (const { n, proof } of months) if (proof?.trial) tried.add(n);
        setTour({ status: "ready", months });
      },
      () => {
        /* Feiler en oppfriskning, står det vi allerede har. */
        if (id === latest.current) setTour((old) => (old.status === "ready" ? old : { status: "no-contact" }));
      },
    );
  }, [role, trial, tried]);

  /* Koden for Storage hentes med en gang gjesten er inne, og ikke først når han leverer. */
  useEffect(() => {
    if (role != null) preloadStorage();
  }, [role]);

  useEffect(() => {
    const answers = latest;
    refresh();
    const onVisible = () => {
      /* Googles vindu har akkurat lukket seg, og turnéen er alt på vei. */
      if (document.visibilityState === "visible" && Date.now() - asked.current > FRESH_MS) refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      /* Et svar som er på vei, var til den som var inne da det ble spurt. */
      answers.current++;
    };
  }, [refresh]);

  /* En deling eller et stempel kan bli ferdig etter at Herman har byttet side. Da er det siden han
     står på nå, som skal hentes på nytt. */
  const newest = useRef(refresh);
  useLayoutEffect(() => {
    newest.current = refresh;
  }, [refresh]);
  const again = useCallback(() => newest.current(), []);
  const reload = useCallback(() => {
    setTour({ status: "loading" });
    again();
  }, [again]);

  return (
    <TourContext.Provider
      value={{
        tour,
        months: shown,
        role,
        me,
        trial,
        proofs: proofsOn || trial,
        setTrial,
        reload,
        refresh: again,
        contents: shelf.contents,
      }}
    >
      {children}
    </TourContext.Provider>
  );
}
