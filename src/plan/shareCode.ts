import { MAX_CLOCK } from '../core/solver';
import { isUsablePlan, type StoredPlan, type UncheckedPlan } from './content';

/**
 * Plans as a short text that fits in a link: compact JSON, deflated, in URL-safe base64. In a link it sits after the #,
 * a part of the address that browsers never send to a server.
 */
export const LINK_TOKEN = 'plan=';
/** As much as a browser can store, so any backup can be read again. */
const MAX_TEXT = 5e6;

/** One plan, or everything from one browser as it is in a backup file. */
export type Shared = { plan: UncheckedPlan } | { backup: unknown };
type Shareable = StoredPlan & { name: string };

async function deflate(text: string) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Stops early on text that would unpack to something huge. */
async function inflate(code: string) {
  const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_TEXT) {
      void reader.cancel();
      throw new Error('Unpacks to too much text');
    }
    parts.push(value);
  }
  return new Blob(parts).text();
}

const orUndefined = <T extends object>(o: T) => (Object.keys(o).length ? o : undefined);
const mapValues = <A, B>(o: Record<string, A>, f: (v: A) => B) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const compact = (plan: Shareable) => ({
  n: plan.name || undefined,
  g: plan.goals.map((g) => [g.id, parseFloat(g.text)]),
  m: plan.preset === 'standard' ? undefined : plan.preset,
  r: orUndefined(plan.rec),
  // Which other plans a part comes from means nothing to someone else.
  b: orUndefined(Object.keys(plan.bring)),
  a: orUndefined(plan.partly),
  s: plan.speed > 1 ? plan.speed : undefined,
  // Rounded up, so that rounding never asks for one more machine.
  e: orUndefined(mapValues(plan.pace, (v) => Math.min(MAX_CLOCK, Math.ceil(v * 1e4 - 1e-6) / 1e4))),
  x: orUndefined(mapValues(plan.pos, (p) => [p.x, p.y])),
  w: plan.site ? [plan.site.x, plan.site.y, plan.site.auto ? 1 : 0, plan.nodes] : undefined,
  k: plan.miner,
  f: plan.minerSpeed,
});

const expand = (data: unknown): UncheckedPlan => {
  const t = asRecord(data);
  const [x, y, auto, nodes] = asList(t.w);
  const site = t.w ? { site: { x, y, auto: !!auto }, nodes } : {};
  return {
    name: t.n,
    goals: asList(t.g).map((goal) => {
      const [id, amount] = asList(goal);
      return { id, text: String(amount) };
    }),
    preset: t.m || 'standard',
    rec: t.r,
    bring: Object.fromEntries(asList(t.b).map((item) => [String(item), true])),
    partly: t.a,
    speed: t.s,
    pace: t.e,
    pos: mapValues(asRecord(t.x), (position) => {
      const [x, y] = asList(position);
      return { x, y };
    }),
    miner: t.k,
    minerSpeed: t.f,
    ...site,
  };
};

export const encodePlan = (plan: Shareable) => deflate(JSON.stringify({ p: compact(plan) }));

/** A whole backup as a text, for where no file can be saved. */
export const encodeBackup = (json: string) => deflate(`{"b":${json}}`);

/** The code in a whole link, or in only the text after "plan=". */
export const codeIn = (text: string) => text.trim().split(LINK_TOKEN).pop()!.split(/[&\s]/)[0];

export async function decode(text: string): Promise<Shared> {
  const code = codeIn(text);
  if (!/^[\w-]{8,}$/.test(code) || code.length > MAX_TEXT) throw new Error('Not a plan');
  const data = asRecord(JSON.parse(await inflate(code)));
  if (data.b) return { backup: data.b };
  const plan = expand(data.p);
  if (!isUsablePlan(plan)) throw new Error('Not a plan');
  return { plan };
}
