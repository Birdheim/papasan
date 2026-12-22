/** Kutter teksten til høyst max tegn, slik JavaScript og tekstfeltet teller dem.
    Feltene har maxlength, men innliming og diktering kan komme forbi i noen nettlesere, og
    serveren nekter hele beviset hvis teksten er for lang. Et tegn som er laget av to (en emoji)
    deles ikke i to. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  const splitsPair = last >= 0xd800 && last <= 0xdbff;
  return text.slice(0, splitsPair ? max - 1 : max);
}
