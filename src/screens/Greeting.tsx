import { useEffect, useRef, useState } from "react";
import { facesReady } from "../stage/faces";
import { calm } from "../stage/seen";

const LAY_MS = 420;
const BEFORE_MS = 350;

/** Hilsenen på plakaten ved døra: en teipbit tvers over arket, skrevet på med tusj. Den legges på
    mens han ser på, og går med arket når det rulles sammen. Den venter på skriften, så den aldri
    skifter når den ligger der. Står bare der til turnéen starter (Poster.tsx). */
export default function Greeting() {
  const [ready, setReady] = useState(false);
  const frame = useRef<HTMLElement>(null);
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    let wanted = true;
    void facesReady(["marker"]).then(() => wanted && setReady(true));
    return () => {
      wanted = false;
    };
  }, []);
  useEffect(() => {
    if (!ready || calm()) return;
    const timing = { duration: LAY_MS, delay: BEFORE_MS, easing: "cubic-bezier(.3,.1,.25,1)", fill: "backwards" } as const;
    const motions = [
      frame.current!.animate([{ transform: "translateX(-101%)" }, { transform: "translateX(0)" }], timing),
      strip.current!.animate([{ transform: "translateX(101%)" }, { transform: "translateX(0)" }], timing),
    ];
    return () => motions.forEach((motion) => motion.cancel());
  }, [ready]);
  return (
    ready && (
      <p className="greeting">
        <i ref={frame}>
          <b ref={strip}>God jul, Far</b>
        </i>
      </p>
    )
  );
}
