/**
 * Shapes as if cut from paper with scissors, always the same for the same
 * name: a contestant keeps their donut for the whole show, on every screen.
 *
 * Everything is in units of the shape's own radius, around its centre.
 */
export type Point = [x: number, y: number];

export interface DonutShape {
  outer: Point[];
  /** Starts at the top and runs clockwise, like the letters. */
  hole: Point[];
  /** Where the middle of the hole is. */
  centre: Point;
}

/** No outline comes nearer the middle than this, so letters have paper. */
export const OUTER_MIN = 0.9;

const TURN = Math.PI * 2;

export function donutShape(name: string): DonutShape {
  const random = randomFrom(name);
  const centre: Point = [(random() - 0.5) * 0.05, (random() - 0.5) * 0.05];
  return {
    centre,
    outer: cut(random, 0.95, 0.05, 20, 0.4),
    hole: cut(random, 0.56, 0.07, 11, 0.2).map(([x, y]) => [
      x + centre[0],
      y + centre[1],
    ]),
  };
}

/** A small uneven disc of radius 1. */
export function snippet(name: string): Point[] {
  return cut(randomFrom(name), 0.97, 0.03, 9, 0.4);
}

/** How a name is compared: capitals and spaces around it are not a new donut. */
export function sameName(a: string, b: string): boolean {
  return plain(a) === plain(b);
}

/** The last part of a closed outline, up to where it started: an open line. */
export function lastPart(points: Point[], fraction: number): Point[] {
  const from = (1 - Math.max(0, Math.min(1, fraction))) * points.length;
  const whole = Math.min(points.length - 1, Math.floor(from));
  const a = points[whole];
  const b = points[(whole + 1) % points.length];
  const t = from - whole;
  return [
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
    ...points.slice(whole + 1),
    points[0],
  ];
}

/**
 * A closed outline: slow waves for the hand, uneven snips for the scissors,
 * and some snips left straight. It strays from `radius` by `wave` at most,
 * so whatever is drawn on it can count on the room.
 */
function cut(
  random: () => number,
  radius: number,
  wave: number,
  snips: number,
  straight: number,
): Point[] {
  const waves = [2, 3, 4].map((times) => ({
    times,
    size: (0.4 + random() * 0.6) / times,
    from: random() * TURN,
  }));
  const most = waves.reduce((sum, w) => sum + w.size, 0) + 0.25;
  const corners = Array.from({ length: snips }, (_, i): Point => {
    // The first corner stays at the top, where the clock starts.
    const slip = i ? (random() - 0.5) * 0.55 : 0;
    const angle = ((i + slip) / snips) * TURN - Math.PI / 2;
    const off =
      waves.reduce(
        (sum, w) => sum + w.size * Math.sin(w.times * angle + w.from),
        0,
      ) +
      (random() - 0.5) * 0.5;
    const r = radius + (wave * off) / most;
    return [Math.cos(angle) * r, Math.sin(angle) * r];
  });

  const at = (i: number) => corners[(i + snips) % snips];
  const outline: Point[] = [];
  const steps = 8;
  for (let i = 0; i < snips; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const line = random() < straight;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      outline.push(
        line
          ? [b[0] + (c[0] - b[0]) * t, b[1] + (c[1] - b[1]) * t]
          : [
              curve(a[0], b[0], c[0], d[0], t),
              curve(a[1], b[1], c[1], d[1], t),
            ],
      );
    }
  }
  return outline;
}

/** Catmull-Rom: a smooth way from b to c that knows where it comes from. */
function curve(a: number, b: number, c: number, d: number, t: number): number {
  return (
    b +
    0.5 *
      t *
      (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
  );
}

function plain(name: string): string {
  return name.trim().toLocaleLowerCase("ca").normalize("NFC");
}

/** Numbers from 0 to 1 that only depend on the name. FNV-1a, then mulberry32. */
function randomFrom(name: string): () => number {
  let seed = 2166136261;
  for (const c of plain(name)) {
    seed = Math.imul(seed ^ c.codePointAt(0)!, 16777619);
  }
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
