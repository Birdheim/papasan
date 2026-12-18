/** Klokka siden går etter.
    Under utvikling (npm run dev) kan du late som det er en annen dag ved å skrive
    ?now=2027-03-21 foran #-tegnet i adressen. På den ferdige siden virker ikke det. */
export function now(): Date {
  if (import.meta.env.DEV && typeof window !== "undefined") {
    const pretend = new URLSearchParams(window.location.search).get("now");
    const date = pretend ? new Date(`${pretend}T12:00:00Z`) : null;
    if (date && !Number.isNaN(date.getTime())) return date;
  }
  return new Date();
}
