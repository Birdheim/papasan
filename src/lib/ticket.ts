/** Leser et månedsnummer, 1 til 12, eller 0 for lydprøven. Null foran tåles, så 03 er også mars.
    Alt annet gir null. */
export function parseMonth(text: string | null | undefined): number | null {
  return text != null && /^(0?[0-9]|1[0-2])$/.test(text) ? Number(text) : null;
}

/** Leser måneden fra en månedslenke: ?m=1 til ?m=12, og ?m=0 for lydprøven.
    ?m= står foran #-tegnet som HashRouter bruker, så gi inn window.location.search. */
export function monthFromSearch(search: string): number | null {
  return parseMonth(new URLSearchParams(search).get("m"));
}

/** Adressen uten ?m=, til når månedslenken er brukt. Resten av adressen står som den var.
    Svaret er hele adressen, klar til history.replaceState. Bare stien holder ikke: en sti som
    begynner med to skråstreker, ville blitt lest som en annen vert. */
export function withoutMonth(href: string): string {
  const url = new URL(href);
  url.searchParams.delete("m");
  return url.href;
}
