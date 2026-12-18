import nameOnBlack from "../assets/logo/papasan-name-on-black.svg";

type Props = {
  /** De to små linjene helt øverst. */
  left: string;
  right: string;
  /** Logoen er sidens overskrift, unntatt der skjermen har en egen overskrift lenger ned. */
  logoIsHeading?: boolean;
};

/** Toppen av innloggingen, forklaringen og de to plakatene: to små linjer, logoen og det røde båndet. */
export default function Masthead({ left, right, logoIsHeading = true }: Props) {
  const logo = <img className="masthead-logo" src={nameOnBlack} alt="Papasan" width={350} height={138} />;
  return (
    <>
      <div className="edge-line mono">
        <span>{left}</span>
        <span>{right}</span>
      </div>
      {logoIsHeading ? <h1 className="masthead-name">{logo}</h1> : <div className="masthead-name">{logo}</div>}
      <div className="tour-band">
        <span className="tour-band-title">På turné 2027</span>
        <span className="mono">12 MÅNEDER</span>
      </div>
    </>
  );
}
