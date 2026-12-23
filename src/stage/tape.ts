/* Teipen over navnet på en ny måned. Den ligger der når han kommer bort til plakaten, og dras av
   mens han ser på: én gang per måned. */

const PULL_MS = 600;
const STRIP_MS = 240;

export type Slab = {
  /** Drar av bitene, den øverste først. done kalles når den siste er av. */
  pull: (hold: number, done: () => void) => void;
  remove: () => void;
};

/** Legger teip over det røde navnet. null når det ikke er noe rødt navn på arket. */
export function layTape(sheet: HTMLElement): Slab | null {
  const row = sheet.querySelector<HTMLElement>(".row--now");
  const inner = row?.querySelector<HTMLElement>(".row-inner");
  const title = row?.querySelector<HTMLElement>(".row-title");
  if (!row || !inner || !title) return null;

  const style = getComputedStyle(row);
  const value = (name: string) => style.getPropertyValue(name).trim();
  const tape = parseFloat(value("--tape")) || 15;
  /* Bitene ligger 3 px over hverandre. */
  const pitch = tape - 3;
  /* Runde bokstaver og Ø stikker litt ut over og under de andre. Teipen dekker det også. */
  const over = (parseFloat(value("--sink")) || 0.08) * parseFloat(getComputedStyle(title).fontSize);
  const height = title.offsetHeight + 2 * over;
  const count = Math.max(3, Math.ceil((height + 8 - tape) / pitch) + 1);

  const slab = document.createElement("span");
  slab.className = "tape-off";
  slab.setAttribute("aria-hidden", "true");
  slab.style.top = `${title.offsetTop - over - ((count - 1) * pitch + tape - height) / 2}px`;

  /* Bitene slutter og heller som månedens egen teip (tallene per måned står i sheet.css). */
  const ends = [
    ["--a", "--b", "--r1"],
    ["--c", "--d", "--r2"],
    ["--e", "--f", "--r3"],
  ];
  const strips = Array.from({ length: count }, (_, k) => {
    const [left, right, lean] = ends[k % 3];
    const pull = document.createElement("span");
    pull.className = "pull";
    pull.style.setProperty("--pa", value(left) || "0px");
    pull.style.setProperty("--pb", value(right) || "0px");
    pull.style.setProperty("--pr", value(lean) || value("--r1") || "0deg");
    pull.style.setProperty("--pt", `${(k * 137) % 520}px`);
    pull.style.zIndex = String(count - k);
    const frame = document.createElement("i");
    const strip = document.createElement("b");
    frame.append(strip);
    pull.append(frame);
    slab.append(pull);
    return { pull, frame, strip };
  });
  inner.append(slab);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const remove = () => {
    clearTimeout(timer);
    slab.remove();
  };

  return {
    remove,
    pull(hold, done) {
      const step = (PULL_MS - STRIP_MS) / (count - 1);
      strips.forEach(({ pull, frame, strip }, k) => {
        const w = pull.offsetWidth;
        const timing = { duration: STRIP_MS, delay: hold + k * step, easing: "cubic-bezier(.5,0,.9,.55)", fill: "both" } as const;
        /* Vinduet flytter seg mot høyre og teipen like langt tilbake, så det som er igjen av
           biten, ligger stille. */
        frame.animate([{ transform: "translateX(0)" }, { transform: `translateX(${w}px)` }], timing);
        strip.animate([{ transform: "translateX(0)" }, { transform: `translateX(${-w}px)` }], timing);
      });
      timer = setTimeout(() => {
        slab.remove();
        done();
      }, hold + PULL_MS + 50);
    },
  };
}
