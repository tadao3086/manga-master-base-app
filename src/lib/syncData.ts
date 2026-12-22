// クラウド保存のための、記録の形の変換とまとめ直し（画面・通信に依らない）
import { isStoredImage } from './storedImage';

type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;

/** 項目の順番によらず同じ文字になる JSON（中身が同じか比べるため） */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stable(x))).join(',')}]`;
  if (isObj(v))
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

/** 画像などの中身から、ところどころの値だけを取る（変わったかを早く見分けるため） */
function sample(b: ArrayBuffer): string {
  const u = new Uint8Array(b);
  let h = u.length;
  const step = Math.max(1, Math.floor(u.length / 512));
  for (let i = 0; i < u.length; i += step) h = (Math.imul(h, 31) + u[i]) | 0;
  return `${u.length}:${h}`;
}
/** 記録の簡単な指紋。端末の中で「前に合わせたときから変わったか」を見るためだけに使う */
export function fpOf(row: unknown): string {
  const light = (v: unknown): unknown => {
    if (v instanceof ArrayBuffer) return `buf:${sample(v)}`;
    if (v instanceof Blob) return `blob:${v.size}:${v.type}`;
    if (Array.isArray(v)) return v.map(light);
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, light(x)]));
    return v;
  };
  const s = stable(light(row));
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${s.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

export async function sha256(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(h, (x) => x.toString(16).padStart(2, '0')).join('');
}

export interface Packed {
  json: string;
  blobs: Map<string, ArrayBuffer>;
}
/** 記録を文字にする。画像は中身の指紋に置きかえ、中身は別に集める */
export async function pack(row: unknown): Promise<Packed> {
  const blobs = new Map<string, ArrayBuffer>();
  const keep = async (b: ArrayBuffer) => {
    const h = await sha256(b);
    blobs.set(h, b);
    return h;
  };
  const walk = async (v: unknown): Promise<unknown> => {
    if (isStoredImage(v)) return { $img: await keep(v.bytes), type: v.type };
    if (v instanceof ArrayBuffer) return { $buf: await keep(v) };
    if (v instanceof Blob) return { $blob: await keep(await v.arrayBuffer()), type: v.type };
    if (Array.isArray(v)) {
      const out: unknown[] = [];
      for (const x of v) out.push(await walk(x));
      return out;
    }
    if (isObj(v)) {
      const out: Obj = {};
      for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = await walk(x);
      return out;
    }
    return v;
  };
  return { json: stable(await walk(row)), blobs };
}
const refOf = (v: Obj): string | null => (['$img', '$buf', '$blob'] as const).map((k) => v[k]).find((x): x is string => typeof x === 'string') ?? null;
/** 文字にした記録が使っている画像の指紋 */
export function refsIn(json: string): string[] {
  return [...new Set([...json.matchAll(/"\$(?:img|buf|blob)":"([0-9a-f]{64})"/g)].map((m) => m[1]))];
}
export async function unpack(json: string, get: (hash: string) => Promise<ArrayBuffer>): Promise<Obj> {
  const walk = async (v: unknown): Promise<unknown> => {
    if (Array.isArray(v)) {
      const out: unknown[] = [];
      for (const x of v) out.push(await walk(x));
      return out;
    }
    if (!isObj(v)) return v;
    const ref = refOf(v);
    if (ref) {
      const bytes = await get(ref);
      const type = typeof v.type === 'string' ? v.type : '';
      if (v.$img) return { type, size: bytes.byteLength, bytes };
      return v.$buf ? bytes : new Blob([bytes], { type });
    }
    const out: Obj = {};
    for (const [k, x] of Object.entries(v)) out[k] = await walk(x);
    return out;
  };
  return (await walk(JSON.parse(json))) as Obj;
}

/**
 * 2つの端末で同じ記録を直したときのまとめ直し。前に合わせたとき（base）と比べて、
 * 片方だけが直した項目はその内容にする。両方が同じ項目を違う内容に直していたら conflict（サーバーの内容を残す）。
 * base が無い（はじめて合わせる）ときは、違う項目があれば conflict。
 */
export function merge3(base: Obj | null, mine: Obj, theirs: Obj): { value: Obj; conflict: boolean } {
  let conflict = false;
  const walk = (b: Obj | null, m: Obj, t: Obj): Obj => {
    const out: Obj = {};
    for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) {
      const [bv, mv, tv] = [b?.[k], m[k], t[k]];
      let v: unknown;
      if (stable(mv) === stable(tv)) v = tv;
      else if (k === 'updatedAt') v = String(mv ?? '') > String(tv ?? '') ? mv : tv;
      else if (b && stable(mv) === stable(bv)) v = tv;
      else if (b && stable(tv) === stable(bv)) v = mv;
      else if (isObj(mv) && isObj(tv) && !refOf(mv) && !refOf(tv)) v = walk(isObj(bv) ? bv : b ? {} : null, mv, tv);
      else {
        conflict = true;
        v = tv;
      }
      if (v !== undefined) out[k] = v;
    }
    return out;
  };
  return { value: walk(base, mine, theirs), conflict };
}
