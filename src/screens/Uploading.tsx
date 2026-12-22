import { useId, type Ref } from "react";

type Props = {
  /** Hele prosent, 0 til 100. */
  percent: number;
  /** Alt er sendt. Da er det ingenting igjen å avbryte. */
  finished: boolean;
  onCancel: () => void;
  /** Overskriften, så fokus kan flyttes hit når opplastingen tar skjemaets plass. */
  heading: Ref<HTMLHeadingElement>;
};

/** Mens beviset lastes opp. Står der skjemaet sto. */
export default function Uploading({ percent, finished, onCancel, heading }: Props) {
  const id = useId();
  return (
    <div className="upload">
      <h3 className="stub-heading" id={id} tabIndex={-1} ref={heading}>
        LASTER OPP BEVISET
      </h3>
      {/* Skjermleseren får tallet fra framdriftslinja og sier det i sitt eget tempo. Tallet i
          teksten er skjult for den, så det ikke leses to ganger eller ved hver endring. */}
      <p className="upload-percent" aria-hidden="true">{`${percent} %`}</p>
      <progress max={100} value={percent} aria-labelledby={id} />
      <p className="upload-line">Ikke lukk siden før den er ferdig. Videoen tar lengst.</p>
      <button type="button" className="button button--line" disabled={finished} onClick={onCancel}>
        AVBRYT
      </button>
    </div>
  );
}
