import { createContext, useContext } from "react";
import type { Role, TourMonth } from "../types";

/* Turnéen slik serveren gir oss den: tolv måneder, med utfordringen der vi får lese den
   og beviset der det finnes. */

export type Tour =
  | { status: "loading" }
  | { status: "no-contact" }
  | { status: "ready"; months: TourMonth[] };

export type TourValue = { tour: Tour; role: Role; reload: () => void };

export const TourContext = createContext<TourValue | null>(null);

export function useTour(): TourValue {
  const value = useContext(TourContext);
  if (!value) throw new Error("useTour brukt utenfor TourProvider");
  return value;
}
