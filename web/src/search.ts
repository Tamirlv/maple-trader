/** Lowercase, and treat anything that isn't a letter, digit or % as a space. */
function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim().split(' ').filter(Boolean);
}

/**
 * Forgiving scroll search: "one handed axe 10" finds "One-Handed Axe Attack 10%".
 * Every typed word must match the start of some word in the name, in any order.
 * A number means that exact %, so "10" finds 10% but not 100%.
 */
export function matchesSearch(name: string, query: string): boolean {
  const nameWords = words(name);
  return words(query).every((q) => {
    if (/^\d+%?$/.test(q)) {
      const pct = q.endsWith('%') ? q : `${q}%`;
      return nameWords.some((w) => w === q || w === pct);
    }
    return nameWords.some((w) => w.startsWith(q));
  });
}
