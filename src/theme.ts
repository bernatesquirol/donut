/**
 * Palettes + metrics shared by the pixi scene and the pixi widgets in
 * `src/ui`. The DOM screens have the same colours as CSS variables in
 * `public/style.css` — keep the two in step if you restyle.
 *
 * Within one palette every colour has to be different: `repaint` tells what a
 * drawn colour was for by its value.
 */
const dark = {
  bg: 0x131118,

  panelBg: 0x1d1a25,
  panelBorder: 0x3a3648,

  trackBg: 0x272331,
  trackBorder: 0x5a5570,

  accent: 0xc3c5e6,
  /** On top of the accent. */
  onAccent: 0x15131a,
  danger: 0xff8d92,
  /** The clock stopped. */
  warn: 0xf0c46a,

  /** The donut is the same piece of paper in both themes, and so is its ink. */
  donut: 0xa9abc8,
  ink: 0x121017,
  paper: 0xfdfcff,
  red: 0xc20f1e,
  /** On the donut, a letter that is not in play. */
  faint: 0x74769a,

  textDim: 0xc9c6d6,
  textBright: 0xf7f6fa,
};

export type Palette = typeof dark;

const light: Palette = {
  bg: 0xf7f6fa,

  panelBg: 0xffffff,
  panelBorder: 0xcfcddc,

  trackBg: 0xe6e5ef,
  trackBorder: 0x8f90ad,

  accent: 0x2b2740,
  onAccent: 0xfefefe,
  danger: 0xc10e1d,
  warn: 0x7d4b00,

  donut: dark.donut,
  ink: dark.ink,
  paper: dark.paper,
  red: dark.red,
  faint: dark.faint,

  textDim: 0x423e50,
  textBright: 0x131118,
};

export const palettes = { dark, light };

export type ThemeName = keyof typeof palettes;

/** The palette in use. Read it when drawing; `setPalette` changes it. */
export const theme: Palette = { ...dark };

export function setPalette(name: ThemeName): void {
  Object.assign(theme, palettes[name]);
}

export const metrics = {
  panelPad: 18,
  radius: 10,
} as const;

/** The same as `--sans` in public/style.css. */
const typewriter = "'American Typewriter', Cutive, 'Courier New', serif";

export const fonts = {
  ui: typewriter,
  /** Loud: letters, names, numbers. The same one, always in bold. */
  slab: typewriter,
} as const;

/**
 * Before drawing on a canvas: unlike a page, it does not draw again when a
 * font arrives. A font that does not come must not stop the show.
 */
export async function loadFonts(): Promise<void> {
  const wait = new Promise((done) => setTimeout(done, 3000));
  const all = ["American Typewriter", "Cutive"].flatMap((name) => [
    `20px '${name}'`,
    `700 20px '${name}'`,
  ]);
  await Promise.race([
    Promise.allSettled(all.map((font) => document.fonts.load(font, "Aç1"))),
    wait,
  ]);
}
