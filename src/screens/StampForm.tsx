import { useId, useReducer } from "react";
import { stampProof } from "../data/proof";
import { COMMENT_MAX, STAMP_WORDS, canStamp, stampReducer, stampStart } from "../lib/stamp";
import { useTour } from "../tour/context";
import { STAMPS, type Reaction } from "../types";
import NoContactLine from "./NoContactLine";

type Props = {
  n: number;
  /** Det han stemplet sist, eller null. Skjemaet åpner med det. */
  reaction: Reaction | null;
};

/** Der Herman stempler et delt bevis og skriver en kommentar. Han kan sende på nytt senere,
    og da erstattes begge deler. */
export default function StampForm({ n, reaction }: Props) {
  const { reload, refresh } = useTour();
  const [state, dispatch] = useReducer(stampReducer, reaction, stampStart);
  const id = useId();
  const commentId = `${id}-kommentar`;
  const alertId = `${id}-kontakt`;

  const send = () => {
    if (state.stamp == null || !canStamp(state)) return;
    dispatch({ type: "send" });
    stampProof(n, { stamp: state.stamp, comment: state.comment }).then(
      () => {
        dispatch({ type: "sent" });
        reload();
      },
      () => {
        dispatch({ type: "failed" });
        /* Papasan kan ha tatt beviset bort, eller gjort det til bare sitt. Da skal det vises. */
        refresh();
      },
    );
  };

  return (
    <div className="stamp-form">
      <fieldset className="choice">
        <legend>DITT STEMPEL</legend>
        <div className="stamps">
          {STAMPS.map((stamp) => (
            <label key={stamp} className="stamp-choice">
              <input
                type="radio"
                name={`${id}-stempel`}
                checked={state.stamp === stamp}
                onChange={() => dispatch({ type: "stamp", stamp })}
              />
              <span className="stamp">{STAMP_WORDS[stamp]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="field">
        <label htmlFor={commentId}>KOMMENTAR</label>
        <textarea
          id={commentId}
          rows={2}
          maxLength={COMMENT_MAX}
          value={state.comment}
          onChange={(event) => dispatch({ type: "comment", comment: event.target.value })}
        />
      </div>

      <div className="act">
        <NoContactLine id={alertId} shown={state.step === "failed"} />
        {/* Én knapp som blir stående, så fokus ikke blir borte. Uten kontakt heter den PRØV IGJEN
            og sender på nytt, til han endrer noe. Mens den venter på serveren, gjør et trykk
            ingenting. */}
        <button
          type="button"
          className="button"
          aria-describedby={state.step === "failed" ? alertId : undefined}
          aria-disabled={state.step === "busy" || undefined}
          disabled={state.stamp == null}
          onClick={send}
        >
          {state.step === "failed" ? "PRØV IGJEN" : "SEND"}
        </button>
      </div>
    </div>
  );
}
