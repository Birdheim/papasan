import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { monthFromSearch, withoutMonth } from "../lib/ticket";
import Checking from "../screens/Checking";
import Door from "../screens/Door";
import FirstVisit from "../screens/FirstVisit";
import NoContact from "../screens/NoContact";
import NotOnList from "../screens/NotOnList";
import { TourProvider } from "../tour/TourProvider";
import type { Role } from "../types";
import { isInAppBrowser } from "./google";
import { introSeen, markIntroSeen } from "./intro";
import { useSession } from "./context";

/** Døra foran hele siden. Ingenting bak den vises før gjesten står på lista. */
export default function Gate({ children }: { children: ReactNode }) {
  const { session, interrupted, signIn, retry } = useSession();
  const [inApp] = useState(() => isInAppBrowser(window.navigator.userAgent));

  switch (session.status) {
    case "checking":
      return <Checking />;
    case "signed-out":
      return <Door inApp={inApp} interrupted={interrupted} onSignIn={signIn} />;
    case "not-on-list":
      return <NotOnList interrupted={interrupted} onSignIn={signIn} />;
    case "no-contact":
      return <NoContact onRetry={retry} />;
    case "guest":
      return <Guest role={session.role}>{children}</Guest>;
  }
}

/** Inne. Papasan får «slik virker det» først, én gang. Den er skrevet til ham, så de andre
    får den ikke av seg selv; de finner den bak passet. Kom gjesten fra en månedslenke
    (?m=3 foran #-tegnet), åpnes den billetten etterpå, og lenken tas ut av adressen. */
function Guest({ role, children }: { role: Role; children: ReactNode }) {
  const [introDone, setIntroDone] = useState(() => role !== "papasan" || introSeen());
  const linked = useRef(monthFromSearch(window.location.search));
  const navigate = useNavigate();

  useEffect(() => {
    const n = linked.current;
    if (!introDone || n == null) return;
    linked.current = null;
    window.history.replaceState(window.history.state, "", withoutMonth(window.location.href));
    navigate(`/m/${n}`, { replace: true });
  }, [introDone, navigate]);

  if (!introDone) {
    return (
      <FirstVisit
        onContinue={() => {
          markIntroSeen();
          setIntroDone(true);
        }}
      />
    );
  }
  return <TourProvider role={role}>{children}</TourProvider>;
}
