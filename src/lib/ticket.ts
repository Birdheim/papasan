/** Leser et månedsnummer, 1 til 12. Null foran tåles, så 03 er også mars. Alt annet gir null. */
export function parseMonth(text: string | null | undefined): number | null {
  return text != null && /^(0?[1-9]|1[0-2])$/.test(text) ? Number(text) : null;
}

/** Leser måneden fra QR-koden på en papirbillett: ?m=1 til ?m=12.
    ?m= står foran #-tegnet som HashRouter bruker, så gi inn window.location.search. */
export function monthFromSearch(search: string): number | null {
  return parseMonth(new URLSearchParams(search).get("m"));
}
