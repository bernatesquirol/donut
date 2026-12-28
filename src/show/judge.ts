import type { Answer, AskKind, PublicAsk } from "./types";

/**
 * Marking the public's answers automatically, so the admin only has to look
 * at the ones a machine cannot decide.
 *
 * Two standards, because the games ask for different things:
 *
 *   spell   Picalletres is a spelling test. Case is free; every accent, every
 *           l·l and every apostrophe has to be right.
 *   word    The donut. What counts is knowing the word: accents and stray
 *           punctuation are forgiven, and so is one slip of the thumb.
 *   song    Title and artist: generous — no accents, no punctuation, no
 *           leading article, a couple of typos, and for an artist any one of
 *           the people credited ("Shakira i Alejandro Sanz"). A song can list
 *           other titles and artists that are right too.
 *   quote   The option, which is either right or not.
 *
 * Answers are grouped by `answerKey`, and an admin override applies to the
 * whole group: correcting "pompeu fabra" once corrects everyone who wrote it.
 */

/** NFC, lower case, one kind of apostrophe and one kind of middle dot. */
export function tidy(s: string): string {
  return s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[’`´ʼ‘]/g, "'")
    .replace(/ŀ/g, "l·")
    .replace(/l\s*[.•∙⋅·]\s*l/g, "l·l")
    .replace(/\s+/g, " ")
    .trim();
}

/** For forgiving comparisons: no accents, no punctuation, no articles. */
export function loose(s: string): string {
  return tidy(s)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/l·l/g, "ll")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/^(the|el|la|els|les|l|en|na|lo|los|las|un|una) /, "")
    .replace(/\s+/g, " ")
    .trim();
}

function distance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(
        prev[j] + 1,
        prev[j - 1] + 1,
        diag + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diag = up;
    }
  }
  return prev[b.length];
}

function close(given: string, expected: string, slack: number): boolean {
  const g = loose(given);
  const e = loose(expected);
  if (!g || !e) return false;
  if (g === e || g.replace(/ /g, "") === e.replace(/ /g, "")) return true;
  return distance(g, e) <= slack;
}

export function sameSpelling(given: string, expected: string): boolean {
  return tidy(given) !== "" && tidy(given) === tidy(expected);
}

export function sameWord(given: string, expected: string): boolean {
  return close(given, expected, loose(expected).length >= 6 ? 1 : 0);
}

export function sameTitle(given: string, expected: string): boolean {
  const n = loose(expected).length;
  return close(given, expected, n >= 12 ? 2 : n >= 5 ? 1 : 0);
}

export function sameArtist(given: string, expected: string): boolean {
  if (sameTitle(given, expected)) return true;
  // Any one of the credited names.
  return expected
    .split(/\s+(?:i|y|&|and|feat\.?|ft\.?|amb)\s+|,\s*/i)
    .filter((p) => p.trim())
    .some((part) => sameTitle(given, part));
}

/** The main name and the others that count, "A; B". */
function accepted(main: string, also = ""): string[] {
  return [main, ...also.split(";")].filter((s) => s.trim());
}

/** The grouping key for an answer: what an override applies to. */
export function answerKey(
  kind: AskKind,
  a: Pick<Answer, "text" | "artist" | "option">,
): string {
  switch (kind) {
    case "quote":
      return `#${a.option}`;
    case "spell":
      return tidy(a.text ?? "");
    case "word":
      return loose(a.text ?? "");
    case "song":
      return `${loose(a.text ?? "")} | ${loose(a.artist ?? "")}`;
  }
}

export interface Verdict {
  /** The whole answer counts as right (for songs: the title). */
  correct: boolean;
  /** Songs: the artist too. */
  artist: boolean;
}

/** The machine's opinion, before the admin's overrides. */
export function autoVerdict(ask: PublicAsk, a: Answer): Verdict {
  const e = ask.expected;
  switch (ask.kind) {
    case "quote":
      return { correct: a.option === e.option, artist: false };
    case "spell":
      return { correct: sameSpelling(a.text ?? "", e.text), artist: false };
    case "word":
      return { correct: sameWord(a.text ?? "", e.text), artist: false };
    case "song": {
      const title = accepted(e.text, e.textAlso).some((t) =>
        sameTitle(a.text ?? "", t),
      );
      return {
        correct: title,
        artist:
          title &&
          accepted(e.artist, e.artistAlso).some((t) =>
            sameArtist(a.artist ?? "", t),
          ),
      };
    }
  }
}

/**
 * The verdict that counts. Songs carry two overrides per group — the key
 * itself for the title and `key + " ·artist"` for the artist.
 */
export function verdict(ask: PublicAsk, a: Answer): Verdict {
  const auto = autoVerdict(ask, a);
  const k = answerKey(ask.kind, a);
  const o = ask.overrides ?? {};
  const correct = k in o ? o[k] : auto.correct;
  const artistKey = `${k} ·artist`;
  const artist = correct && (artistKey in o ? o[artistKey] : auto.artist);
  return { correct, artist };
}
