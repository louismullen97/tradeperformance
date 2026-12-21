/** Drops repeats that differ only in case or spacing ("Long", "long ", "LONG"), keeping the first spelling. */
export function uniqueNoCase(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((v) => {
    const k = v.trim().toLowerCase();
    return k !== '' && !seen.has(k) && !!seen.add(k);
  });
}
