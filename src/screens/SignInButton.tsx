type Props = { onClick: () => void };

/** Den ene knappen på døra. Den åpner Googles innloggingsvindu. */
export default function SignInButton({ onClick }: Props) {
  return (
    <button type="button" className="button" onClick={onClick}>
      LOGG INN MED GOOGLE
    </button>
  );
}
