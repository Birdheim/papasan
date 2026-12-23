import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { DeliveryCancelled, DeliveryRefused, deliver } from "../data/proof";
import { proofsOn } from "../firebase";
import { createCourier, type Courier, type Failure } from "../lib/courier";
import {
  deliveredIn,
  deliveryEvents,
  deskReducer,
  emptyDesk,
  filesOn,
  formAt,
  gone,
  heldAt,
  overtaken,
  sendingMonth,
  type Desk,
  type DeskEvent,
} from "../lib/proof-desk";
import { canDeliver } from "../lib/proof-form";
import { parseMonth } from "../lib/ticket";
import { useTour, type Tour } from "../tour/context";
import { ProofDeskContext, type Chosen, type Edit } from "./desk-context";
import { FROM_POSTER } from "./useClose";

const reduce = (desk: Desk<Chosen>, event: DeskEvent<Chosen>) => deskReducer(desk, event);
const start = () => emptyDesk<Chosen>();

/** Hvordan en levering som ikke ble noe av, endte. Alt vi ikke kjenner igjen, er uten kontakt. */
function failureOf(error: unknown): Failure {
  if (error instanceof DeliveryCancelled) return "cancelled";
  if (error instanceof DeliveryRefused) return "refused";
  return "failed";
}

/** Skranken: holder bevisskjemaene og leveringen over sidene, så ingenting blir borte når en
    billett lukkes. Er bryteren av (proofsOn er false), finnes den ikke: ingenting lyttes på,
    ingen føres noe sted, og siden er som i første utgave. */
export default function ProofDesk({ children }: { children: ReactNode }) {
  return proofsOn ? <OpenDesk>{children}</OpenDesk> : children;
}

function OpenDesk({ children }: { children: ReactNode }) {
  const { tour, trial, reload } = useTour();
  const navigate = useNavigate();
  /* Samme adresse og samme lesing av måneden som billetten selv bruker (TicketSheet). */
  const open = parseMonth(useMatch("/m/:n")?.params.n);
  const [desk, tell] = useReducer(reduce, undefined, start);

  /* Budet: ett for hele siden, så bare én levering går om gangen. Det lages første gang det
     trengs, og holder styr på svar som kommer for sent. */
  const courier = useRef<Courier | null>(null);

  /* Hvert svar om turnéen føres inn på skranken, én gang. Det skjer mens siden tegnes, så
     billetten aldri tegnes med et skjema som svaret nettopp gjorde ferdig. */
  const [answered, setAnswered] = useState<Tour | null>(null);
  if (tour !== answered) {
    setAnswered(tour);
    if (tour.status === "ready") tell({ type: "tour", delivered: deliveredIn(tour.months) });
  }

  const edit = (n: number, action: Edit) => tell({ type: "form", n, action });

  const send = (n: number) => {
    const form = formAt(desk, n);
    if (!canDeliver(form)) return;
    const input = { files: form.files.map((chosen) => chosen.file), text: form.text, shared: form.shared };
    courier.current ??= createCourier();
    courier.current.send((onProgress) => deliver(n, input, onProgress, undefined, trial), deliveryEvents(n, tell, reload), failureOf);
  };

  /* AVBRYT tar ham rett tilbake til skjemaet. Bare billetten som lastes opp, kan avbryte. */
  const cancel = (n: number) => {
    if (sendingMonth(desk) === n) courier.current?.cancel();
  };

  /* Viser turnéen alt et bevis for måneden som lastes opp, stoppes opplastingen. Budet sier
     da fra som ved AVBRYT, og skjemaet tas bort. Var det dette forsøket som alt var skrevet,
     gjør cancel ingenting, og budet sier fra som vanlig når svaret kommer. */
  const beaten = overtaken(desk);
  useEffect(() => {
    if (beaten != null) courier.current?.cancel();
  }, [beaten]);

  /* Mens et bevis er på vei opp, hører han hjemme på billetten for den måneden. Tilbake-knappen,
     et sveip fra kanten eller en adresse skrevet for hånd tar ham bort derfra, og HashRouter
     kan ikke holde igjen. Da føres han tilbake dit, slik plakaten åpner en billett, så
     krysset og Escape virker som før når opplastingen er over. */
  const held = heldAt(desk, open);
  useEffect(() => {
    if (held != null) navigate(`/m/${held}`, { state: FROM_POSTER });
  }, [held, navigate]);

  /* Nettleseren spør før siden lukkes eller lastes på nytt midt i en opplasting. */
  const sending = sendingMonth(desk) != null;
  useEffect(() => {
    if (!sending) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      /* Eldre nettlesere spør bare når denne er satt. */
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [sending]);

  /* Forhåndsvisningene til filer som ikke ligger på skranken lenger, slippes fra minnet: han
     tok fila bort, eller skjemaet er ferdig. */
  const kept = useRef(desk);
  useEffect(() => {
    for (const file of gone(kept.current, desk)) URL.revokeObjectURL(file.url);
    kept.current = desk;
  }, [desk]);

  /* Blir skranken borte (han logger ut, eller en annen slipper inn), stoppes opplastingen, og
     resten av forhåndsvisningene slippes. */
  useEffect(
    () => () => {
      courier.current?.drop();
      for (const file of filesOn(kept.current)) URL.revokeObjectURL(file.url);
    },
    [],
  );

  return <ProofDeskContext.Provider value={{ desk, edit, send, cancel }}>{children}</ProofDeskContext.Provider>;
}
