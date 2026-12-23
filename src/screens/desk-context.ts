import { createContext, useContext } from "react";
import { formAt, type Desk } from "../lib/proof-desk";
import type { MediaKind } from "../lib/proof-files";
import { isGuarded, isUploading, type FormAction, type FormState } from "../lib/proof-form";
import type { ProofContent, ProofFile } from "../types";

/* Det billetten og bevisskjemaet får fra skranken (ProofDesk). Skjemaene ligger der, over
   sidene, så de står som han forlot dem når en billett lukkes og åpnes igjen. */

/** En fil i skjemaet: en han har valgt (file), eller en som alt er i beviset han endrer (stored).
    id er adressen til forhåndsvisningen, eller stien til fila i beviset. Filnavnet kan være
    privat og brukes ikke til noe. */
export type Chosen = { id: string; size: number; kind: MediaKind; url: string } & (
  | { file: File; stored?: undefined }
  | { stored: ProofFile; file?: undefined }
);

/** Beviset som skal endres. version er utgaven av det (versionOf i src/lib/poster.ts). */
export type Change = { before: ProofContent; version: string; shared: boolean; files: Chosen[] };

/** Det han selv gjør i skjemaet. Resten er det budet som sier fra om. */
export type Edit = Extract<FormAction<Chosen>, { type: "picked" | "removed" | "text" | "shared" }>;

export type ProofDeskValue = {
  desk: Desk<Chosen>;
  edit: (n: number, action: Edit) => void;
  /** LEVER BEVISET og PRØV IGJEN. Er en levering alt i gang, skjer ingenting. */
  send: (n: number) => void;
  /** AVBRYT, mens det lastes opp. */
  cancel: (n: number) => void;
  /** ENDRE. */
  change: (n: number, change: Change) => void;
  /** AVBRYT, i skjemaet når han endrer. */
  leave: (n: number) => void;
};

export const ProofDeskContext = createContext<ProofDeskValue | null>(null);

export type ProofFormValue = {
  state: FormState<Chosen>;
  edit: (action: Edit) => void;
  send: () => void;
  cancel: () => void;
  change: (change: Change) => void;
  leave: () => void;
};

/** Skjemaet for én måned, og det han kan gjøre med det. */
export function useProofForm(n: number): ProofFormValue {
  const value = useContext(ProofDeskContext);
  if (!value) throw new Error("useProofForm brukt utenfor ProofDesk");
  return {
    state: formAt(value.desk, n),
    edit: (action) => value.edit(n, action),
    send: () => value.send(n),
    cancel: () => value.cancel(n),
    change: (change) => value.change(n, change),
    leave: () => value.leave(n),
  };
}

/** Er beviset for denne måneden på vei opp akkurat nå? */
export function useSending(n: number | null): boolean {
  const value = useContext(ProofDeskContext);
  return value != null && n != null && isGuarded(formAt(value.desk, n));
}

/** Er det opplastingen som står på billetten for denne måneden? Også når den er ferdig, til turnéen er hentet igjen. */
export function useUploading(n: number | null): boolean {
  const value = useContext(ProofDeskContext);
  return value != null && n != null && isUploading(formAt(value.desk, n));
}
