import Masthead from "../components/Masthead";
import Screen from "../components/Screen";

/** Innloggingen (01-logg-inn). Knappen gjør ingenting ennå. Innlogging med Google kommer med Firebase. */
export default function Login() {
  return (
    <Screen>
      <Masthead left="HERMAN PRESENTERER" right="LUKKET ARRANGEMENT" />
      <div className="guestlist">
        <span className="mono">GJESTELISTE</span>
        <ol className="guestlist-names">
          <li>
            <span className="mono">01</span>
            <span className="guestlist-name">PAPASAN</span>
          </li>
          <li>
            <span className="mono">02</span>
            <span className="guestlist-name">HERMAN</span>
          </li>
        </ol>
        <p className="guestlist-rule">Står du ikke på lista, kommer du ikke inn.</p>
        <button type="button" className="guestlist-login">
          LOGG INN MED GOOGLE
        </button>
        <p className="guestlist-note mono">INGEN NYTT PASSORD Å HUSKE.</p>
      </div>
      <div className="edge-line edge-line--bottom mono">
        <span>PRIVAT SIDE</span>
        <span>INGEN ANDRE SER NOE</span>
      </div>
    </Screen>
  );
}
