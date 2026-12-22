import nameOnBlack from "../assets/logo/papasan-name-on-black.svg";

/** Den håndtegnede logoen. Bredden settes der den brukes; høyden følger med. */
export default function Logo() {
  return <img className="logo" src={nameOnBlack} alt="Papasan" width={612} height={241} />;
}
