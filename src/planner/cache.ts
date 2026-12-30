/** Keeps the latest answers to questions that are asked again on every redraw. */
export class Cache {
  private readonly entries = new Map<string, unknown>();
  private readonly last = new Map<string, { text: string; value: unknown }>();
  constructor(private readonly size = 400) {}

  /** Like `get`, but keeps only the last answer. For large ones that rarely come back. */
  latest<T>(name: string, key: unknown, make: () => T): T {
    const text = JSON.stringify(key);
    const last = this.last.get(name);
    if (last?.text === text) return last.value as T;
    const value = make();
    this.last.set(name, { text, value });
    return value;
  }

  get<T>(key: unknown, make: () => T): T {
    const text = JSON.stringify(key);
    if (this.entries.has(text)) return this.entries.get(text) as T;
    const value = make();
    this.entries.set(text, value);
    if (this.entries.size > this.size) this.entries.delete(this.entries.keys().next().value!);
    return value;
  }
}
