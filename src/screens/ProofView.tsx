import { useEffect, useId, useRef, useState } from "react";
import { fileUrl } from "../data/proof";
import type { ProofCache } from "../lib/proof-cache";
import { numbered } from "../lib/proof-files";
import { useTour } from "../tour/context";
import NoContactLine from "./NoContactLine";
import ProofShown, { type Shown } from "./ProofShown";

/** Svaret på ett forsøk på å hente beviset. shown er null når vi ikke får lese det. */
type Answer = { attempt: number; ok: true; shown: Shown | null } | { attempt: number; ok: false };

/* Innholdet hentes gjennom lageret radene også bruker (src/lib/proof-cache.ts). Har plakaten
   alt lest beviset for å få det lille bildet, leses det ikke en gang til. */
async function load(n: number, deliveredAt: Date, contents: ProofCache): Promise<Shown | null> {
  const content = await contents.get(n, deliveredAt);
  if (content == null) return null;
  const media = numbered(content.files);
  const urls = await Promise.all(media.map(({ file }) => fileUrl(file.path)));
  return {
    media: media.map(({ kind, number }, i) => ({ kind, number, url: urls[i] })),
    text: content.text,
  };
}

/** Selve beviset: bildene og videoene, og så teksten. Hentes når billetten åpnes, ikke sammen
    med plakaten. Mens det hentes, står det ingenting her. deliveredAt er når beviset ble
    levert (fra turnéen), og sier hvilken levering som skal vises. */
export default function ProofView({ n, deliveredAt }: { n: number; deliveredAt: Date }) {
  const { contents, refresh } = useTour();
  /* Leveringen som tall. Hver gang turnéen er hentet på nytt, er datoen en ny, men tallet er
     det samme så lenge det er samme levering, og da hentes ikke beviset en gang til. */
  const delivery = deliveredAt.getTime();
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const alertId = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let wanted = true;
    load(n, new Date(delivery), contents).then(
      (shown) => {
        if (wanted) setAnswer({ attempt, ok: true, shown });
      },
      () => {
        if (!wanted) return;
        setAnswer({ attempt, ok: false });
        /* Det trenger ikke være nettet: Papasan kan ha endret beviset eller tatt det bort mens
           siden sto åpen. Da er det turnéen som er gammel. */
        refresh();
      },
    );
    return () => {
      wanted = false;
    };
  }, [n, delivery, attempt, contents, refresh]);

  /* Bare svaret på det siste forsøket teller. Før det har kommet, hentes beviset ennå. */
  const current = answer?.attempt === attempt ? answer : null;
  const failed = current?.ok === false;
  /* Forrige forsøk fikk ikke kontakt, og et nytt er i gang. Knappen blir stående til svaret
     kommer, så fokus ikke blir borte, men linja tas bort så den kan sies på nytt. */
  const retrying = current == null && answer?.ok === false;
  const shown = current?.ok ? current.shown : null;

  /* Kom beviset etter PRØV IGJEN, ble knappen han sto på borte. Fokus går til beviset. */
  const arrived = shown != null && attempt > 0;
  useEffect(() => {
    if (arrived) box.current?.focus();
  }, [arrived]);

  return (
    <>
      <NoContactLine id={alertId} shown={failed} />
      {(failed || retrying) && (
        <button
          type="button"
          className="button"
          aria-describedby={failed ? alertId : undefined}
          aria-disabled={retrying || undefined}
          onClick={() => {
            if (failed) setAttempt(attempt + 1);
          }}
        >
          PRØV IGJEN
        </button>
      )}
      {shown && <ProofShown shown={shown} box={box} />}
    </>
  );
}
