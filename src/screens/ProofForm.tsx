import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { FILES_MAX, sift, type Refusal } from "../lib/proof-files";
import { TEXT_MAX, canAdd, canDeliver, isUploading, shownPercent, shownRefusals } from "../lib/proof-form";
import ChosenFiles from "./ChosenFiles";
import { useProofForm, type Chosen } from "./desk-context";
import NoContactLine from "./NoContactLine";
import Uploading from "./Uploading";

const REFUSALS: Readonly<Record<Refusal, string>> = {
  type: "Bare bilder og video.",
  size: "Fila er for stor. Grensen er 300 MB.",
};

/** Der Papasan leverer beviset: bilder eller video, noen ord, og hvem som får se det.
    Mens det lastes opp, står opplastingen der skjemaet sto.
    Det han har valgt og skrevet, og selve leveringen, ligger på skranken (ProofDesk) og ikke
    her. Blir billetten borte, er ingenting tapt og ingenting stoppet, og skjemaet står som
    han forlot det når den åpnes igjen. */
export default function ProofForm({ n }: { n: number }) {
  const { state, edit, send, cancel } = useProofForm(n);
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  const uploadHeading = useRef<HTMLHeadingElement>(null);

  const uploading = isUploading(state);
  /* Linjene om filer som ikke slapp inn, gjelder det han velger mens billetten er oppe. En
     linje fra før billetten ble lukket, står ikke der når den åpnes igjen. */
  const [picksAtOpen] = useState(state.picks);
  const refused = shownRefusals(state, picksAtOpen);

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    /* Tømmes, så den samme fila kan velges en gang til etter at den er tatt bort. */
    event.target.value = "";
    const { keep, refused } = sift(picked, FILES_MAX - state.files.length);
    const files = keep.map(({ index, kind }): Chosen => {
      const file = picked[index];
      const url = URL.createObjectURL(file);
      return { id: url, size: file.size, kind, file, url };
    });
    edit({ type: "picked", files, refused });
  };

  /* Forhåndsvisningen slippes fra minnet av skranken, når fila ikke ligger der lenger. */
  const remove = (file: Chosen) => edit({ type: "removed", id: file.id });

  /* Det som har fokus blir borte når skjemaet og opplastingen bytter plass. Fokus følger med:
     til overskriften når opplastingen kommer, til knappen når skjemaet er tilbake. Åpnes
     billetten midt i en opplasting (han gikk tilbake og ble ført hit igjen), går fokus også til
     overskriften, så opplastingen er det han ser og hører. */
  const wasUploading = useRef(false);
  useEffect(() => {
    if (uploading) uploadHeading.current?.focus();
    else if (wasUploading.current) submit.current?.focus();
    wasUploading.current = uploading;
  }, [uploading]);

  const filesId = `${id}-filer`;
  const textId = `${id}-tekst`;
  const whoId = `${id}-hvem`;
  const whoLineId = `${id}-hvem-linje`;
  const alertId = `${id}-kontakt`;

  return (
    <div className="proof-form">
      {uploading ? (
        <Uploading
          percent={shownPercent(state)}
          finished={state.phase === "done"}
          onCancel={cancel}
          heading={uploadHeading}
        />
      ) : (
        <>
          <div className="field">
            <h3 className="stub-heading" id={filesId}>
              BILDER ELLER VIDEO
            </h3>
            <ChosenFiles files={state.files} labelledBy={filesId} onRemove={remove} whenEmpty={add} />
            <input
              ref={picker}
              className="picker"
              type="file"
              accept="image/*,video/*"
              multiple
              tabIndex={-1}
              aria-hidden="true"
              onChange={pick}
            />
            <button
              ref={add}
              type="button"
              className="button button--line"
              aria-describedby={filesId}
              disabled={!canAdd(state)}
              onClick={() => picker.current?.click()}
            >
              LEGG TIL
            </button>
            <div className="alert" role="alert">
              {refused.map((refusal) => (
                <p key={`${state.picks}-${refusal}`}>{REFUSALS[refusal]}</p>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor={textId}>HVORDAN GIKK DET?</label>
            <textarea
              id={textId}
              rows={4}
              maxLength={TEXT_MAX}
              value={state.text}
              onChange={(event) => edit({ type: "text", text: event.target.value })}
            />
          </div>

          <fieldset className="choice" aria-describedby={whoLineId}>
            <legend>HVEM FÅR SE DET?</legend>
            <label className="option">
              <input
                type="radio"
                name={whoId}
                checked={state.shared}
                onChange={() => edit({ type: "shared", shared: true })}
              />
              <span>FAMMEN OG JEG</span>
            </label>
            <label className="option">
              <input
                type="radio"
                name={whoId}
                checked={!state.shared}
                onChange={() => edit({ type: "shared", shared: false })}
              />
              <span>BARE JEG</span>
            </label>
            {/* Linja byttes når han velger, og en skjermleser sier den nye. */}
            <p className="choice-line" id={whoLineId} role="status">
              {state.shared ? "Fammen får se det med en gang." : "Du kan dele det senere fra billetten."}
            </p>
          </fieldset>
        </>
      )}

      <div className="act">
        <NoContactLine id={alertId} shown={state.noContact} />
        {/* Én knapp som blir stående. Etter et forsøk uten kontakt heter den PRØV IGJEN og
            leverer på nytt, til han endrer noe i skjemaet. */}
        {!uploading && (
          <button
            ref={submit}
            type="button"
            className="button"
            aria-describedby={state.noContact ? alertId : undefined}
            disabled={!canDeliver(state)}
            onClick={send}
          >
            {state.noContact ? "PRØV IGJEN" : "LEVER BEVISET"}
          </button>
        )}
      </div>
    </div>
  );
}
