import type { ProofContent, ProofStatus } from "../types";

/* Hermans prøver mens opplastingen er av (uploadsLive i src/firebase-config.ts). Alt går for seg som
   når den er på, men ingenting sendes noe sted: filene, teksten og valget ligger i minnet på hans
   egen telefon, og er borte når siden lastes på nytt. Bare Herman kommer hit, når han ser siden slik
   Papasan ser den. Er opplastingen på, går prøvene til serveren, og denne fila er ikke i bruk. */

type Rehearsed = { status: ProofStatus; content: ProofContent };

const kept = new Map<number, Rehearsed>();

/** Så lang tid bruker en prøve på å bli «lastet opp». */
const TAKES_MS = 2600;
const STEP_MS = 100;

/** Prøvene han har levert, slik turnéen spør om dem. */
export function rehearsedProofs(): Map<number, ProofStatus> {
  return new Map([...kept].map(([n, { status }]) => [n, status]));
}

export function rehearsedContent(n: number): ProofContent | null {
  return kept.get(n)?.content ?? null;
}

/** Leverer prøven. stopped er feilen den avvises med når cancel() er kalt. */
export function rehearse(
  n: number,
  input: { files: File[]; text: string; shared: boolean },
  onProgress: (progress: { sent: number; total: number }) => void,
  makeThumb: (files: readonly File[]) => Promise<string>,
  stopped: () => Error,
): { done: Promise<void>; cancel(): void } {
  const total = input.files.reduce((sum, file) => sum + file.size, 0);
  const picture = makeThumb(input.files).catch(() => "");
  let cancel = () => {};
  const sent = new Promise<void>((resolve, reject) => {
    const began = Date.now();
    const timer = setInterval(() => {
      const part = Math.min(1, (Date.now() - began) / TAKES_MS);
      onProgress({ sent: Math.round(total * part), total });
      if (part < 1) return;
      clearInterval(timer);
      resolve();
    }, STEP_MS);
    cancel = () => {
      clearInterval(timer);
      reject(stopped());
    };
  });
  const done = sent.then(async () => {
    const thumb = await picture;
    const files = input.files.map((file) => ({ path: URL.createObjectURL(file), type: file.type, size: file.size }));
    forgetRehearsed(n);
    kept.set(n, {
      status: { deliveredAt: new Date(), shared: input.shared },
      content: { text: input.text, files, thumb: thumb || null },
    });
  });
  return { done, cancel: () => cancel() };
}

export function shareRehearsed(n: number): void {
  const mine = kept.get(n);
  if (mine) kept.set(n, { ...mine, status: { ...mine.status, shared: true } });
}

/** Tar bort prøven, og slipper filene fra minnet. */
export function forgetRehearsed(n: number): void {
  for (const { path } of kept.get(n)?.content.files ?? []) URL.revokeObjectURL(path);
  kept.delete(n);
}
