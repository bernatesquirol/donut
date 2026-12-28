import { Graphics, Text, type Application, type Container } from "pixi.js";
import { palettes, theme, type Palette } from "../theme";
import { onTheme } from "../themeSwitch";

/**
 * Keep a canvas in the page's theme. Returns how to stop.
 *
 * What is already drawn is recoloured where it is. Building the scene again
 * would be simpler, but the console's match lives with it, and nobody should
 * lose a round for turning the lights on.
 */
export function followTheme(app: Application): () => void {
  return onTheme((now, before) => {
    const swap = new Map<unknown, number>();
    for (const name of Object.keys(palettes.dark) as (keyof Palette)[]) {
      swap.set(palettes[before][name], palettes[now][name]);
    }
    app.renderer.background.color = theme.bg;
    recolour(app.stage, swap);
  });
}

function recolour(node: Container, swap: Map<unknown, number>): void {
  if (node instanceof Text) {
    const fill = swap.get(node.style.fill);
    if (fill !== undefined) node.style.fill = fill;
  } else if (node instanceof Graphics) {
    // Two shapes can share one style, and it must only change once.
    const done = new Set<object>();
    for (const step of node.context.instructions) {
      if (step.action === "texture" || done.has(step.data.style)) continue;
      done.add(step.data.style);
      const colour = swap.get(step.data.style.color);
      if (colour !== undefined) step.data.style.color = colour;
    }
    // What its own drawing methods call; there is no public way to say it.
    (node.context as unknown as { onUpdate(): void }).onUpdate();
  }
  for (const child of node.children) recolour(child, swap);
}
