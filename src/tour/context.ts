import { createContext, useContext } from "react";
import type { ProofCache } from "../lib/proof-cache";
import type { Role, TourMonth } from "../types";

/* Turnéen slik serveren gir oss den: tolv måneder, med utfordringen der vi får lese den
   og beviset der det finnes. */

export type Tour =
  | { status: "loading" }
  | { status: "no-contact" }
  | { status: "ready"; months: TourMonth[] };

/** tour er svaret slik det står nå. months er månedene skjermene viser: de forrige blir stående
    mens turnéen hentes på nytt, og er null når det ikke er noen å vise. contents er innholdet
    i bevisene, lest én gang for radene og billetten (src/lib/proof-cache.ts).
    role er null til noen er sluppet inn. Da er det heller ingen måneder. */
export type TourValue = {
  tour: Tour;
  months: TourMonth[] | null;
  role: Role | null;
  reload: () => void;
  contents: ProofCache;
};

export const TourContext = createContext<TourValue | null>(null);

export function useTour(): TourValue {
  const value = useContext(TourContext);
  if (!value) throw new Error("useTour brukt utenfor TourProvider");
  return value;
}
