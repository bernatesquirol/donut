import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

/** The smallest a headline gets on its own, and a whole panel after that. */
const MIN_WORD = 0.3;
const MIN_PANEL = 0.25;

/**
 * A panel whose content always fits it, however long the texts are.
 *
 * First each `.fit-word` inside — the headlines — shrinks until its longest
 * word fits the width; it can still wrap between words. If everything
 * together is then too tall or too wide, the whole content is laid out in a
 * bigger box and scaled down into this one.
 */
export function Fit(props: {
  /** For the content, which is what the styles lay out. */
  class: string;
  children: ComponentChildren;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = outer.current!;
    const content = inner.current!;
    const run = () => fit(box, content);
    run();
    const size = new ResizeObserver(run);
    size.observe(box);
    // Texts change without this component drawing again: a clock, a count.
    const texts = new MutationObserver(run);
    texts.observe(content, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    // A word popping in measures wrong until it has landed.
    content.addEventListener("animationend", run);
    return () => {
      content.removeEventListener("animationend", run);
      size.disconnect();
      texts.disconnect();
    };
  }, []);

  return (
    <div class="fit" ref={outer}>
      <div class={`fit-inner ${props.class}`} ref={inner}>
        {props.children}
      </div>
    </div>
  );
}

function fit(box: HTMLElement, content: HTMLElement): void {
  const width = box.clientWidth;
  const height = box.clientHeight;
  if (!width || !height) return;

  const lay = (scale: number): boolean => {
    content.style.width = `${width / scale}px`;
    content.style.minHeight = `${height / scale}px`;
    content.style.transform = scale === 1 ? "" : `scale(${scale})`;
    return (
      content.scrollWidth <= Math.ceil(width / scale) &&
      content.scrollHeight <= Math.ceil(height / scale)
    );
  };

  lay(1);
  for (const el of content.querySelectorAll<HTMLElement>(".fit-word")) {
    el.classList.remove("broken");
    let k = 1;
    // More than once: what does not grow with the letters makes the first a guess.
    for (let i = 0; i < 3; i++) {
      el.style.setProperty("--fit", String(k));
      if (el.scrollWidth <= el.clientWidth) break;
      k = Math.max(MIN_WORD, k * (el.clientWidth / el.scrollWidth) * 0.99);
    }
    el.style.setProperty("--fit", String(k));
    // Still too long: better cut in two than off the screen.
    if (el.scrollWidth > el.clientWidth) el.classList.add("broken");
  }

  if (lay(1)) return;
  let low = MIN_PANEL;
  let high = 1;
  for (let i = 0; i < 7; i++) {
    const mid = (low + high) / 2;
    if (lay(mid)) low = mid;
    else high = mid;
  }
  lay(low);
}
