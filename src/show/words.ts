/** "Ona", "Ona i Pol", "Ona, Pol i Jan". */
export function listNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} i ${names[names.length - 1]}`;
}

export function pointsLabel(n: number): string {
  return n === 1 ? "1 punt" : `${n} punts`;
}

/** "de Maria", "d'Anna": a name after "de". */
export function deName(name: string): string {
  return /^h?[aeiouàèéíòóú]/i.test(name) ? `d'${name}` : `de ${name}`;
}

/**
 * A quote's option as the public reads it: "Teresa Clarís (ventdelpla)" is
 * only "Teresa Clarís". Where they come from is for the host to tell.
 */
export function publicName(label: string): string {
  return label.replace(/\s*\([^()]*\)\s*$/, "").trim() || label;
}
