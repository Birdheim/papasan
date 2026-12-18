import { Link } from "react-router-dom";
import Arrow from "../components/Arrow";
import Masthead from "../components/Masthead";
import Screen from "../components/Screen";

/** Forklaringen (02-hva-er-dette): hva gaven er, i fire steg. */
export default function Intro() {
  return (
    <Screen>
      <Masthead left="HERMAN PRESENTERER" right="INGEN REFUSJON" logoIsHeading={false} />
      <div className="intro-title">
        <span className="mono">TIL PAPASAN FRA HERMAN</span>
        <h1>Julegaven din</h1>
      </div>
      <ol className="intro-steps">
        <li>
          <span aria-hidden="true">1</span>
          <p>Du har fått tolv utfordringer. Én for hver måned i 2027.</p>
        </li>
        <li>
          <span aria-hidden="true">2</span>
          <p>Hver utfordring er en billett. De ligger i eska. Åpne én om gangen.</p>
        </li>
        <li>
          <span aria-hidden="true">3</span>
          <p>Gjør utfordringen, og ta bilde eller video som bevis.</p>
        </li>
        <li>
          <span aria-hidden="true">4</span>
          <p>Last opp beviset her. Jeg får se det når du deler det.</p>
        </li>
      </ol>
      <p className="intro-signoff">God tur. Hilsen Herman</p>
      <Link className="intro-go" to="/plakaten">
        TIL PLAKATEN
        <Arrow direction="right" size={24} stroke={2.5} />
      </Link>
      <div className="edge-line intro-foot mono">
        <span>DU FINNER DETTE IGJEN PÅ PLAKATEN</span>
      </div>
    </Screen>
  );
}
