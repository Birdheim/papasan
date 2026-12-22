/* Budet: holder styr på den ene leveringen som er i gang, og hvem som får høre om hva.
   Det vanskelige er svarene som kommer for sent. Trykker han AVBRYT, er han tilbake i skjemaet
   med en gang, og det den avbrutte opplastingen sier etterpå, skal ikke røre skjemaet. Ett
   unntak: ble beviset skrevet likevel, er det levert, og da må siden få vite det.
   Ingenting her kjenner Firebase eller skjermen. Skjemaet gir inn hvordan en levering startes
   og hva som skal skje når den sier fra. */

export type Progress = { sent: number; total: number };

/** En levering som er i gang, slik deliver i src/data/proof.ts gir den. */
export type Running = { done: Promise<void>; cancel(): void };

/** Hvordan en levering som ikke ble noe av, endte: avbrutt, nektet av serveren, eller uten kontakt. */
export type Failure = "cancelled" | "refused" | "failed";

export type CourierEvents = {
  /** Forsøket er i gang. Kommer før alt annet. */
  started(): void;
  progress(progress: Progress): void;
  /** Beviset er skrevet, og skjemaet ventet på det. */
  delivered(): void;
  /** Forsøket endte uten at skjemaet fikk levert. */
  stopped(why: Failure): void;
  /** Beviset ble skrevet etter at skjemaet sluttet å vente: AVBRYT kom for sent, eller skjemaet
      er borte. */
  deliveredLate(): void;
};

export type Courier = {
  /** Starter et forsøk. Er et forsøk alt i gang, skjer ingenting, og svaret er false. */
  send(
    start: (onProgress: (progress: Progress) => void) => Running,
    events: CourierEvents,
    failureOf: (error: unknown) => Failure,
  ): boolean;
  /** AVBRYT. Opplastingen stoppes, og skjemaet får vite det med en gang, uten å vente på
      at det som alt er lastet opp, blir ryddet bort. */
  cancel(): void;
  /** Skjemaet er borte. Opplastingen stoppes, og ingen får høre mer om den. */
  drop(): void;
};

export function createCourier(): Courier {
  /* Forsøket som er i gang nå. Bare det får si fra til skjemaet. */
  let current: { running: Running | null; events: CourierEvents } | null = null;

  return {
    send(start, events, failureOf) {
      if (current) return false;
      const mine: { running: Running | null; events: CourierEvents } = { running: null, events };
      current = mine;
      events.started();

      let running: Running;
      try {
        running = start((progress) => {
          if (current === mine) events.progress(progress);
        });
      } catch {
        /* Kom leveringen aldri i gang, skal han ikke bli stående i opplastingen. */
        if (current === mine) {
          current = null;
          events.stopped("failed");
        }
        return true;
      }
      mine.running = running;
      /* Ble forsøket stoppet før det rakk å komme i gang, stoppes opplastingen nå. */
      if (current !== mine) running.cancel();

      running.done.then(
        () => {
          if (current === mine) {
            current = null;
            events.delivered();
          } else {
            events.deliveredLate();
          }
        },
        (error: unknown) => {
          if (current !== mine) return;
          current = null;
          events.stopped(failureOf(error));
        },
      );
      return true;
    },

    cancel() {
      const mine = current;
      if (!mine) return;
      current = null;
      mine.running?.cancel();
      mine.events.stopped("cancelled");
    },

    drop() {
      const mine = current;
      current = null;
      mine?.running?.cancel();
    },
  };
}
