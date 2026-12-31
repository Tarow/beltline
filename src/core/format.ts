/** The most a product can be set to. */
export const MAX_RATE = 100_000;
/** The most someone can have of a raw material. */
export const MAX_SUPPLY = 1_000_000;

/** "Foundries", or "Foundry" for one. */
export const nounFor = (n: number, noun: string) => {
  if (n === 1) return noun;
  if (/(Foundry|Refinery|factory)$/.test(noun)) return noun.replace(/y$/, 'ies');
  return noun.replace(/( Mk\.\d)?$/, 's$1');
};
/** "1,200 Foundries". */
export const countOf = (n: number, noun: string) => `${n.toLocaleString('en-US')} ${nounFor(n, noun)}`;

/** Two decimals below 1, otherwise one. */
export const formatAmount = (n: number) =>
  (Math.abs(n) < 1 ? Math.round(n * 100) / 100 : Math.round(n * 10) / 10).toLocaleString('en-US');

/** Reads what a person typed: 1,200 and 1'200 are twelve hundred, 1,5 is one and a half. */
export const parseAmount = (input: string | number) => {
  let text = String(input)
    .trim()
    .replace(/([\d.,])[\s'’]+(?=[\d.,])/g, '$1');
  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) text = comma > dot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  else if (comma >= 0) {
    const thousands = /^\d{1,3}(,\d{3})+$/.test(text) && !text.startsWith('0');
    text = thousands ? text.replace(/,/g, '') : text.replace(',', '.');
  }
  return parseFloat(text);
};

/** The rate a stored amount stands for, kept within what the planner can work with. */
export const toRate = (text: string) => {
  const n = parseFloat(text);
  return n > 0 ? Math.min(n, MAX_RATE) : 1;
};

// The small margins keep floating point noise from adding a hundredth.
/** Rounded down, for amounts that can't be more than there is. */
export const floorHundredths = (n: number) => Math.floor(n * 100 + 1e-6) / 100;
export const ceilHundredths = (n: number) => Math.ceil(n * 100 - 1e-6) / 100;

/** "A, B and C". */
export const joinNames = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '');

/** For sorting names the way people count: "Steel 2" before "Steel 10". */
export const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

/** "14:05", the way it is written where the person lives. */
export const formatTime = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
/** Today, Yesterday, or the date. */
export function formatDay(at: number, now = Date.now()) {
  const day = (time: number) => new Date(time).toDateString();
  if (day(at) === day(now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day(at) === yesterday.toDateString()) return 'Yesterday';
  return new Date(at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}
/** "yesterday, 14:05", for the middle of a sentence. */
export const formatMoment = (at: number) =>
  `${formatDay(at).replace(/^(Today|Yesterday)$/, (day) => day.toLowerCase())}, ${formatTime(at)}`;
