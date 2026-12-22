type Props = { id: string; shown: boolean };

/** Linja på billetten når serveren ikke svarer. Avsnittet står der hele tiden, tomt, så en
    skjermleser sier linja i det den kommer. Knappen PRØV IGJEN hører til den som bruker linja,
    og peker hit med aria-describedby. */
export default function NoContactLine({ id, shown }: Props) {
  return (
    <p className="alert" role="alert" id={id}>
      {shown && "Får ikke kontakt."}
    </p>
  );
}
