import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { monthFromSearch, withoutMonth } from "../lib/ticket";
import Door from "../screens/Door";
import FirstVisit from "../screens/FirstVisit";
import NoContact from "../screens/NoContact";
import NotOnList from "../screens/NotOnList";
import ProofDesk from "../screens/ProofDesk";
import { useSetMonths } from "../stage/faces";
import { arrivedBefore } from "../stage/seen";
import Stage, { type Phase } from "../stage/Stage";
import { useTour } from "../tour/context";
import { TourProvider } from "../tour/TourProvider";
import { useSession } from "./context";
import { isInAppBrowser } from "./google";
import { introSeen, markIntroSeen } from "./intro";

/** Døra foran hele siden. Ingenting bak den vises før gjesten står på lista.
    Veggen og plakaten står der hele tiden. Det som skifter, er hvor langt unna han står, og hva
    som ligger foran. */
export default function Gate({ children }: { children: ReactNode }) {
  const { session } = useSession();
  return (
    <TourProvider me={session.status === "guest" ? session.role : null}>
      <Front>{children}</Front>
    </TourProvider>
  );
}

/** Rekkefølgen første gang: knappen, Googles vindu, sjekken, «slik virker det», og så gangen bort
    til plakaten. Månedene hentes mens han leser. Den som har vært her før, begynner foran plakaten. */
function Front({ children }: { children: ReactNode }) {
  const { session, interrupted, signIn, retry } = useSession();
  const { tour, months: loaded, role, trial, reload } = useTour();
  const months = useSetMonths(loaded);
  const [inApp] = useState(() => isInAppBrowser(window.navigator.userAgent));

  /* Papasan får «slik virker det» først, én gang. Den er skrevet til ham, så de andre får den
     ikke av seg selv; de finner den bak passet. */
  const [introDone, setIntroDone] = useState(introSeen);
  const intro = role === "papasan" && !introDone;
  /* Lappen ligger over plakaten. Først da kommer navnene på arket, så han aldri ser det skifte. */
  const [laid, setLaid] = useState(false);
  if (laid && !intro) setLaid(false);

  const lost = session.status === "no-contact" || (role != null && !intro && tour.status === "no-contact");
  const door = lost || session.status === "signed-out" || session.status === "not-on-list";
  const [phase, setPhase] = useState<Phase>(() => (arrivedBefore() ? "near" : "far"));
  /* Herman ser siden slik Papasan ser den: helt fra begynnelsen, hver gang. */
  const [tried, setTried] = useState(trial);
  if (tried !== trial) {
    setTried(trial);
    setPhase(trial ? "far" : "near");
    setIntroDone(!trial && introSeen());
  }
  if (door && phase !== "far") setPhase("far");

  const rows = !lost && (!intro || laid) ? months : null;
  const inside = rows != null && !intro && phase === "near";

  const open = [useMatch("/m/:n"), useMatch("/backstage")].some((match) => match != null);

  /* Kom gjesten fra en månedslenke (?m=3 foran #-tegnet), åpnes den billetten når han er framme,
     og lenken tas ut av adressen. Til den er åpen, regnes plakaten som dekket, så teipen på en ny
     måned venter til han kan se den. */
  const [linked, setLinked] = useState(() => monthFromSearch(window.location.search));
  if (linked != null && inside && open) setLinked(null);
  const navigate = useNavigate();
  useEffect(() => {
    if (!inside || linked == null) return;
    window.history.replaceState(window.history.state, "", withoutMonth(window.location.href));
    navigate(`/m/${linked}`, { replace: true });
  }, [inside, linked, navigate]);

  const onLaid = useCallback(() => setLaid(true), []);

  return (
    <>
      <Stage
        phase={phase}
        onPhase={setPhase}
        months={rows}
        go={rows != null && !intro}
        covered={intro || (inside && (open || linked != null))}
        replay={trial}
      />
      {lost ? (
        <NoContact onRetry={session.status === "no-contact" ? retry : reload} />
      ) : session.status === "not-on-list" ? (
        <NotOnList interrupted={interrupted} onSignIn={signIn} />
      ) : (
        phase === "far" && (
          <Door inApp={inApp} interrupted={interrupted} away={session.status !== "signed-out"} onSignIn={signIn} />
        )
      )}
      {intro && (
        <FirstVisit
          onLaid={onLaid}
          onContinue={() => {
            if (!trial) markIntroSeen();
            setIntroDone(true);
          }}
        />
      )}
      {/* Skranken ligger over sidene: der er bevisskjemaene og leveringen, så de ikke blir borte når
          en billett lukkes eller han går tilbake midt i en opplasting. */}
      {role != null && <ProofDesk key={trial ? "trial" : role}>{inside && children}</ProofDesk>}
    </>
  );
}
