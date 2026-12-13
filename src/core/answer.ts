/** Fold text for comparison: case, accents on Latin letters, quotes, spacing, punctuation. */
export function normalizeAnswer(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―]/g, '-')
    .replace(/[^a-z0-9' -]/g, ' ')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Optimal string alignment distance (Damerau–Levenshtein with adjacent swaps). */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  if (!la) return lb;
  if (!lb) return la;
  let prev2: number[] = new Array(lb + 1).fill(0);
  let prev: number[] = Array.from({ length: lb + 1 }, (_, j) => j);
  let cur: number[] = new Array(lb + 1).fill(0);
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return prev[lb];
}

/** How many typos we forgive for an answer of this length. */
export function typoAllowance(expectedLength: number): number {
  if (expectedLength >= 9) return 2;
  if (expectedLength >= 5) return 1;
  return 0;
}

export type TypedVerdict = 'exact' | 'almost' | 'wrong';

/** Compare typed input against any accepted answer. */
export function checkTyped(input: string, accepted: string[]): TypedVerdict {
  const given = normalizeAnswer(input);
  if (!given) return 'wrong';
  let best: TypedVerdict = 'wrong';
  for (const raw of accepted) {
    const want = normalizeAnswer(raw);
    if (!want) continue;
    if (given === want) return 'exact';
    // Treat hyphen/space variants ("e-mail" vs "email", "take off" vs "take-off") as exact.
    if (given.replace(/[- ]/g, '') === want.replace(/[- ]/g, '')) return 'exact';
    const allowance = typoAllowance(want.replace(/[- ]/g, '').length);
    if (allowance && editDistance(given, want, allowance) <= allowance) best = 'almost';
  }
  return best;
}
