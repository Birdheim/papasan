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
    role er null til noen er sluppet inn. Da er det heller ingen måneder. Den sier hvem siden
    vises for. Det er den som er inne (me), bortsett fra når Herman ser siden slik Papasan ser
    den: da er role papasan og trial sann, og det han leverer, er et prøvebevis som bare han ser. */
export type TourValue = {
  tour: Tour;
  months: TourMonth[] | null;
  role: Role | null;
  me: Role | null;
  trial: boolean;
  /** Kan bevis leveres og vises for den som ser på? Når opplastingen er av, gjelder det bare
      Hermans prøver. */
  proofs: boolean;
  /** Bytter mellom Hermans egen side og Papasans. Gjør ingenting for de andre. */
  setTrial: (on: boolean) => void;
  reload: () => void;
  /** Som reload, men i det stille: får den ikke svar, står alt som det sto. */
  refresh: () => void;
  contents: ProofCache;
};

export const TourContext = createContext<TourValue | null>(null);

export function useTour(): TourValue {
  const value = useContext(TourContext);
  if (!value) throw new Error("useTour brukt utenfor TourProvider");
  return value;
}
