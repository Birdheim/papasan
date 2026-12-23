/* Innholdet i bevisene, lest én gang og delt mellom radene og billetten. Radene på plakaten og
   i arkivet trenger det lille bildet, og billetten trenger hele beviset. Begge ligger i samme
   dokument, så det leses én gang for hver levering.
   Bare et bevis vi faktisk fikk, tas vare på. Innholdet i et bevis kan ikke endres etter at det
   er levert (firestore.rules), så det kan bli stående. Men et bevis kan tas bort for hånd i
   Firebase-konsollen, og måneden kan leveres på nytt. Derfor hører det lageret har, til én
   levering: den som spør, sier når beviset ble levert (deliveredAt, fra turnéen), og det som
   ble lest for en annen levering av samme måned, gis aldri ut.
   Et nei, et dokument som mangler og en lesing som ikke nådde fram, tas aldri vare på. Da
   spørres det på nytt neste gang noen ber om det, så en levering eller en deling aldri blir
   stående med et gammelt svar.
   Lageret lever så lenge samme gjest er inne (TourProvider). Det kjenner verken Firebase eller
   skjermen: lesingen gis inn. */

import type { ProofContent } from "../types";
import { isThumb } from "./thumb";

/** Et bevis lageret har: innholdet, og når leveringen det hører til, ble levert (i
    millisekunder). */
export type Kept = { deliveredAt: number; content: ProofContent };

export type ProofCache = {
  /** Innholdet i beviset for måneden, levert da, eller null når vi ikke får lese det. Til
      billetten. Avvises med det lesingen avvises med. Spør ikke serveren om noe vi har eller
      venter på. */
  get(n: number, deliveredAt: Date): Promise<ProofContent | null>;
  /** Ber om innholdet uten å vente på svaret. Til radene: går det ikke, sies det aldri fra. */
  want(n: number, deliveredAt: Date): void;
  /** Bevisene vi har, etter måned. Det samme kartet hver gang, til noe nytt kommer. */
  known(): ReadonlyMap<number, Kept>;
  /** Sier fra hver gang et bevis kommer til. Svaret er hvordan en slutter å lytte. */
  subscribe(listener: () => void): () => void;
};

/** Et tomt lager. read leser ett bevis fra serveren (loadProofContent i src/data/proof.ts). */
export function createProofCache(read: (n: number) => Promise<ProofContent | null>): ProofCache {
  let kept: ReadonlyMap<number, Kept> = new Map();
  /* Lesingene som er i gang, og leveringen hver av dem gjelder. Den som spør om samme levering
     imens, får samme svar. */
  const asking = new Map<number, { deliveredAt: number; reading: Promise<ProofContent | null> }>();
  const listeners = new Set<() => void>();

  function get(n: number, delivered: Date): Promise<ProofContent | null> {
    const deliveredAt = delivered.getTime();
    const have = kept.get(n);
    if (have?.deliveredAt === deliveredAt) return Promise.resolve(have.content);
    const running = asking.get(n);
    if (running?.deliveredAt === deliveredAt) return running.reading;

    /* Er det spurt om en annen levering av måneden før svaret kom, er det den lesingen som
       gjelder, og dette svaret tas ikke vare på. */
    const current = () => asking.get(n)?.reading === reading;
    const reading: Promise<ProofContent | null> = new Promise<ProofContent | null>((resolve) => resolve(read(n))).then(
      (content) => {
        if (!current()) return content;
        asking.delete(n);
        if (content) {
          kept = new Map(kept).set(n, { deliveredAt, content });
          for (const listener of [...listeners]) listener();
        }
        return content;
      },
      (error: unknown) => {
        if (current()) asking.delete(n);
        throw error;
      },
    );
    asking.set(n, { deliveredAt, reading });
    return reading;
  }

  return {
    get,
    want(n, deliveredAt) {
      get(n, deliveredAt).catch(() => {});
    },
    known: () => kept,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** De små bildene til radene, etter måned. Hver måned i wanted er med: med bildet fra beviset,
    eller med null så lenge vi ikke har beviset fra den leveringen, og når det ikke har noe
    bilde. Raden holder av plassen uansett (Row.tsx), så den ikke flytter på seg når bildet
    kommer. Det som kommer ut herfra, settes rett inn i en <img>. Derfor spørres det en gang til
    om det er et lite bilde, selv om lesingen alt har spurt (parse.ts). */
export function thumbsFor(
  wanted: readonly { n: number; deliveredAt: Date }[],
  known: ReadonlyMap<number, Kept>,
): Map<number, string | null> {
  const thumbs = new Map<number, string | null>();
  for (const { n, deliveredAt } of wanted) {
    const have = known.get(n);
    const thumb = have?.deliveredAt === deliveredAt.getTime() ? have.content.thumb : null;
    thumbs.set(n, isThumb(thumb) ? thumb : null);
  }
  return thumbs;
}
