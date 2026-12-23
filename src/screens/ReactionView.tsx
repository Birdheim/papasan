import { osloDate } from "../lib/schedule";
import { STAMP_WORDS } from "../lib/stamp";
import type { Reaction } from "../types";

/** Hermans stempel og kommentar: ordet og datoen det ble satt, skrevet som GJORT og datoen,
    og kommentaren under med linjeskiftene sine. */
export default function ReactionView({ reaction }: { reaction: Reaction }) {
  return (
    <div className="reaction">
      <p className="ticket-done">
        <span className="stamp">{STAMP_WORDS[reaction.stamp]}</span> <span>{osloDate(reaction.stampedAt)}</span>
      </p>
      {reaction.comment.trim() !== "" && <p className="ticket-text">{reaction.comment}</p>}
    </div>
  );
}
