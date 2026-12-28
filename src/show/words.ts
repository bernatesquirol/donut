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
