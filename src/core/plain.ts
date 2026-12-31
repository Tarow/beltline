export type Plain = Record<string, unknown>;
export const isPlain = (v: unknown): v is Plain => !!v && typeof v === 'object' && !Array.isArray(v);

/** The same text for the same content, whatever order it was written in. */
export const textOf = (value: unknown) =>
  JSON.stringify(value, (_, v: unknown) =>
    isPlain(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );
