import { useEffect, useSyncExternalStore } from "react";
import { proofsOn } from "../firebase";
import { now } from "../lib/clock";
import { pictureMonths } from "../lib/poster";
import { thumbsFor } from "../lib/proof-cache";
import { useTour } from "../tour/context";
import type { TourMonth } from "../types";

/** De små bildene til de spilte radene, etter måned. Til plakaten og til arkivet bak passet.
    En måned som er med her, har plass til et bilde på raden sin: bildet, eller null så lenge
    det ikke er der. En måned som ikke er med, skal ikke ha noe bilde.
    Bildene hentes etter at radene står på skjermen, og radene venter aldri på dem: et bilde
    kommer inn i raden sin når det er der. Kommer det ikke, står plassen tom, og ingen får vite
    det. Det spørres bare om bevis den som ser på, får lese (rowPicture i src/lib/poster.ts),
    og med bryteren av spørres det ikke om noe. */
export function usePictures(months: readonly TourMonth[] | null): ReadonlyMap<number, string | null> {
  const { role, contents } = useTour();
  /* Det lageret har. Er bildet der fra før, for eksempel når han kommer tilbake fra en billett,
     er det med fra første tegning. */
  const known = useSyncExternalStore(contents.subscribe, contents.known, contents.known);

  /* Spør når turnéen er der, og hver gang den er hentet på nytt: etter en levering eller en
     deling er det nye rader som kan få bilde. Det lageret alt har eller venter på fra samme
     levering, leses ikke en gang til. */
  useEffect(() => {
    if (months == null || role == null) return;
    for (const { n, deliveredAt } of pictureMonths(months, role, now(), proofsOn)) contents.want(n, deliveredAt);
  }, [months, role, contents]);

  return thumbsFor(months == null || role == null ? [] : pictureMonths(months, role, now(), proofsOn), known);
}
