/**
 * Palettes + metrics shared by the pixi scene and the pixi widgets in
 * `src/ui`. The DOM screens have the same colours as CSS variables in
 * `public/style.css` — keep the two in step if you restyle.
 *
 * Within one palette every colour has to be different: `repaint` tells what a
 * drawn colour was for by its value.
 */
const dark = {
  bg: 0x0b0d11,

  panelBg: 0x12151c,
  panelBorder: 0x222836,

  trackBg: 0x1a1f29,
  trackBorder: 0x2a3140,

  accent: 0x2fbfa8,
  /** On top of the accent. */
  onAccent: 0x08120f,
  danger: 0xff5c8a,
  /** Passed letters and the clock in its last few seconds. */
  warn: 0xe8a33c,
  /** The letter on the table. Stands out more than anything on the stage. */
  spot: 0xffffff,

  /** Behind a letter that was ruled. */
  correctBg: 0x11463d,
  wrongBg: 0x4a1526,
  passedBg: 0x40320f,
  /** A letter that is not in play. */
  faint: 0x39404e,

  textDim: 0x6b7686,
  textBright: 0xe8edf5,
};

export type Palette = typeof dark;

const light: Palette = {
  bg: 0xf1f4f9,

  panelBg: 0xffffff,
  panelBorder: 0xd5dce8,

  trackBg: 0xe6ebf3,
  trackBorder: 0xbcc6d6,

  accent: 0x08705f,
  onAccent: 0xfefefe,
  danger: 0xbf1f50,
  warn: 0x855900,
  spot: 0x05070a,

  correctBg: 0xbfe9e0,
  wrongBg: 0xfbd0de,
  passedBg: 0xf7e2ad,
  faint: 0xa3aec0,

  textDim: 0x566173,
  textBright: 0x151a23,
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

export const fonts = {
  ui: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
} as const;
