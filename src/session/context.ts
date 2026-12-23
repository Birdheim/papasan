import { createContext, useContext } from "react";
import type { Snapshot } from "./machine";

export type { Session } from "./machine";

export type SessionValue = Snapshot & {
  signIn: () => void;
  retry: () => void;
  signOut: () => void;
};

export const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession brukt utenfor SessionProvider");
  return value;
}
