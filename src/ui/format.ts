export function pct(n: number | null | undefined): string {
  return n === null || n === undefined ? '?' : `${n}%`;
}

export function num(n: number | null | undefined): string {
  return n === null || n === undefined ? '?' : Math.round(n).toLocaleString('en-GB');
}

export function prob(p: number): string {
  if (p >= 0.9995) return '100%';
  if (p <= 0.0005) return '0%';
  const v = p * 100;
  return `${v.toFixed(v % 1 === 0 ? 0 : 1)}%`;
}

export function strength(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString('en-GB') : n.toLocaleString('en-GB', { maximumFractionDigits: 2 });
}

export function dateTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function plural(n: number, word: string, pluralWord = `${word}s`): string {
  return `${n.toLocaleString('en-GB')} ${n === 1 ? word : pluralWord}`;
}

export function initial(name: string): string {
  const letters = name.replace(/[^A-Za-z]/g, '');
  return (letters[0] ?? '?').toUpperCase();
}
