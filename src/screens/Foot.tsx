import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Nederst på døra: knappen, på sidens egen svart. Veggen tones ut over den. */
export default function Foot({ id, away, children }: { id?: string; away?: boolean; children: ReactNode }) {
  const foot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--foot-h", `${foot.current!.offsetHeight}px`);
  });
  return (
    <>
      <div className="door-fade" data-away={away || undefined} aria-hidden="true" />
      <div className="door-foot" id={id} data-away={away || undefined} inert={away} ref={foot}>
        {children}
      </div>
    </>
  );
}
