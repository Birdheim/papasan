import { doc, getDoc, type DocumentReference } from "firebase/firestore/lite";
import { db } from "../firebase";
import { ROLES, type Role } from "../types";
import { REFUSED, ask } from "./server";

/* Gjestelista: guests/{adresse} i Firestore, med adressen i små bokstaver som navn på
   dokumentet. Herman legger inn dokumentene for hånd, ett for hver av de fire. */

/** Rollen til adressen, eller null når den ikke står på lista: dokumentet finnes ikke,
    reglene nekter, eller rollen er ukjent. Kaster NoContactError når serveren ikke kan nås. */
export async function lookUpRole(email: string): Promise<Role | null> {
  let guest: DocumentReference;
  try {
    guest = doc(db, "guests", email.toLowerCase());
  } catch {
    /* En adresse som ikke kan være navn på et dokument, kan ikke stå på lista. */
    return null;
  }
  const answer = await ask(() => getDoc(guest));
  if (answer === REFUSED || !answer.exists()) return null;
  const role: unknown = answer.get("role");
  return ROLES.find((known) => known === role) ?? null;
}
