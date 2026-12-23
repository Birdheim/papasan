import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { lookUpRole } from "../data/guest";
import { PATIENCE_MS } from "../data/server";
import { forgetArrival } from "../stage/seen";
import { SessionContext } from "./context";
import { signOutQuietly, startGoogleSignIn, watchUser } from "./google";
import { createSessionMachine } from "./machine";

/** Kobler døra (machine.ts) til Firebase og til React. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [machine] = useState(() =>
    createSessionMachine({ watchUser, lookUpRole, startGoogleSignIn, signOutQuietly, patience: PATIENCE_MS }),
  );
  useEffect(() => machine.start(), [machine]);
  const snapshot = useSyncExternalStore(machine.subscribe, machine.getSnapshot);
  const value = useMemo(() => {
    const signOut = () => {
      forgetArrival();
      machine.signOut();
    };
    return { ...snapshot, signIn: machine.signIn, retry: machine.retry, signOut };
  }, [snapshot, machine]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
