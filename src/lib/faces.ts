import numbers from "./faces.json";
import { SOUNDCHECK } from "./tour";

/* Skriftene navnene på plakaten står i. Hver måned har sin, som bandene på en festivalplakat.
   Skriften følger måneden og ikke utfordringen, så koden sier ingenting om hva utfordringene er.
   Står det en skrift på utfordringen selv (typeface i databasen), gjelder den i stedet.
   Tallene i faces.json er målt i nettleseren: hvor bred hver bokstav er, og hvor høye de store
   bokstavene er, i em. Med dem kan siden regne ut hvor stort et navn kan stå uten å måle det. */

export type Face = {
  /** upper: navnet settes i store bokstaver. title: som Herman skrev det, med stor forbokstav. */
  case: string;
  /** Høyden på de store bokstavene. */
  cap: number;
  /** Høyden som teller når navnet er hovednavnet. */
  measure: number;
  /** Bredden ganges med denne: plass til bokstaver som går ut av boksen sin. */
  safe: number;
  widths: Record<string, number>;
};

export type FaceKey = keyof typeof numbers;

export const FACES: Record<FaceKey, Face> = numbers;

/** Husskriften: måneden, stemplene og det røde navnet når dets egen skrift er for bred. */
export const HOUSE: FaceKey = "anton";

const BY_MONTH: readonly FaceKey[] = [
  "anton",
  "caprasimo",
  "rozha",
  "sancreek",
  "shrikhand",
  "bungee",
  "protest",
  "ultra",
  "marker",
  "grenze",
  "ultra",
  "anton",
];

function isFace(key: string | undefined): key is FaceKey {
  return key != null && Object.hasOwn(FACES, key);
}

/** Skriften navnet for måned n står i. Lydprøven står i husskriften. */
export function faceOf(n: number, typeface?: string): FaceKey {
  if (isFace(typeface)) return typeface;
  return n === SOUNDCHECK ? HOUSE : BY_MONTH[n - 1];
}

/** Navnene Google Fonts kjenner skriftene under. Husskriften er med på siden fra før. */
const FAMILY: Record<Exclude<FaceKey, "anton">, string> = {
  ultra: "Ultra",
  sancreek: "Sancreek",
  grenze: "Grenze+Gotisch:wght@900",
  shrikhand: "Shrikhand",
  bungee: "Bungee",
  rozha: "Rozha+One",
  marker: "Permanent+Marker",
  caprasimo: "Caprasimo",
  protest: "Protest+Strike",
};

/* Google blir spurt om det samme, faste alfabetet for alle skriftene, så fila blir liten.
   Aldri om bokstavene i et navn: da kunne adressen røpe det. */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZÆØÅÉÈÊÖÜÄabcdefghijklmnopqrstuvwxyzæøåéèêöüä0123456789 .-,'!?&()/";

type Hired = Exclude<FaceKey, "anton">;

export const isHired = (key: FaceKey): key is Hired => key !== "anton";

/** Skriftene månedene står i når ingenting annet er sagt, uten husskriften. */
export const MONTH_FACES: readonly Hired[] = [...new Set(BY_MONTH)].filter(isHired);

/** Adressen skriftene hentes fra, alle i ett. */
export function faceSheet(keys: readonly Hired[]): string {
  const families = keys.map((key) => `family=${FAMILY[key]}`).join("&");
  return `https://fonts.googleapis.com/css2?${families}&text=${encodeURIComponent(ALPHABET)}&display=swap`;
}

/** Skriften slik nettleseren spørres om den: vekt, størrelse og navn. */
export function faceFont(key: Hired): string {
  const [name, weight = "400"] = FAMILY[key].split(":wght@");
  return `${weight} 20px "${name.replaceAll("+", " ")}"`;
}
