// クラウド保存：作品を、自分の MANGA MASTER BASE のサーバー（D1）にも自動で保存し、ログインしている端末どうしで同じ中身にする。
// ・ふだんの読み書きは今までどおり端末の中。電波が無くても使え、つながったときに合わせる
// ・ホーム画面のアイコンを消しても、入れ直してログインすれば戻る
// ・同じ記録を2つの端末で直したら、直した項目ごとにまとめる。同じ項目を違う内容に直していたら、
//   この端末の作品をまるごと「（iPhoneの分 …）」という別の作品として残し、元の作品はサーバーの内容にする（どちらも消えない）
// ・サンプル作品・AI権限・端末ごとの情報（meta）は合わせない
import { openDB, type IDBPDatabase } from 'idb';
import { DB_NAME, db, newId, now, resetConnection } from './db';
import { DATA_FORMAT_VERSION, STORES, type StoreName } from './types';
import { asCopy, b64ToBytes, bytesToB64, collectWork, isShared, splitParts, thisDevice } from './deviceTransfer';
import type { RestorePlan } from './backup';
import { fpOf, merge3, pack, refsIn, sha256, unpack, type Packed } from '../lib/syncData';

type Row = Record<string, unknown>;
/** 合わせる表。正式版 → 話 → 案 の順に送る（途中で受け取った端末で、つながりが切れて見えないように） */
const FIRST: StoreName[] = ['works', 'chapters', 'manuscripts', 'episodes'];
const NOT_SYNCED: StoreName[] = ['meta', 'aiPermissions'];
export const SYNCED: StoreName[] = [...FIRST, ...STORES.filter((s) => !FIRST.includes(s) && !NOT_SYNCED.includes(s))];
const PART_CHARS = 1_500_000;
const BIG_JSON = 200_000; // これより長い文章は、画像と同じ置き場に分けて置く
const PUSH_ROWS = 20;
const PUSH_CHARS = 800_000;
const PART_IMAGES = 6; // 画像つきの記録は、少しずつ書き込む（iPhone のメモリを使いすぎないため）

// ---------------- この端末の控え（前に合わせたときの内容） ----------------
interface BaseRow {
  key: string;
  rev: number;
  fp: string; // 合わせたときの、端末の中の記録の指紋（'' ＝まだ送っていない変更がある）
  json: string; // 合わせたときの内容（画像は指紋だけ）
}
interface State {
  k: 'state';
  cursor: number;
  epoch: string;
  mark: string;
  lastAt: string | null;
  cleanedAt: number;
}
let localP: Promise<IDBPDatabase> | null = null;
function local(): Promise<IDBPDatabase> {
  localP ??= openDB('mmb-sync', 1, {
    upgrade(d) {
      d.createObjectStore('base', { keyPath: 'key' });
      d.createObjectStore('state', { keyPath: 'k' });
    },
    terminated() {
      localP = null;
    },
  });
  localP.catch(() => (localP = null));
  return localP;
}
/** テスト用：別の端末に切り替えるとき */
export async function resetSyncConnection(): Promise<void> {
  if (localP) (await localP).close();
  localP = null;
  dirty.clear();
  dirtyAll = true;
  uploaded.clear();
  await resetConnection();
}

// ---------------- 画面に出す状態 ----------------
export interface SyncStatus {
  phase: 'off' | 'idle' | 'running' | 'error';
  progress: string;
  error: string | null;
  lastAt: string | null;
  /** クラウドの置き場がいっぱい・大きすぎるなどで、まだこの端末にしか無い記録の数 */
  unsaved: number;
  /** ほかの端末の変更を取り込んだ回数（画面を新しくする合図） */
  applied: number;
  /** 重なったので、別の作品として残したもの */
  copies: string[];
}
let status: SyncStatus = { phase: 'idle', progress: '', error: null, lastAt: null, unsaved: 0, applied: 0, copies: [] };
const listeners = new Set<() => void>();
export const syncStatus = () => status;
export function subscribeSync(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
function set(p: Partial<SyncStatus>) {
  status = { ...status, ...p };
  for (const l of listeners) l();
}
export const clearCopies = () => set({ copies: [] });

const OFF_KEY = 'mmb-sync-off';
export function syncEnabled(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) !== '1';
  } catch {
    return true;
  }
}

// ---------------- 通信 ----------------
class SyncError extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message);
  }
}
async function request(path: string, init: RequestInit = {}): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(path, { ...init, headers: { 'X-MMB-Req': '1', ...(init.headers ?? {}) }, credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new SyncError('いまは通信できません。つながったら自動で保存します。', 0);
  }
  if (r.status === 401) throw new SyncError('ログインが切れています。アプリを開き直してログインしてください。', 401);
  if (!r.ok) {
    const b = (await r.json().catch(() => null)) as { error?: string } | null;
    throw new SyncError(b?.error ?? `うまくいきませんでした（${r.status}）。`, r.status);
  }
  return r;
}
async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await request(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const b = (await r.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
  if (!b || b.ok === false) throw new SyncError(b?.error ?? '返事を読めませんでした。', r.status);
  return b;
}
export const cloudInfo = () => call<{ works: number; used: number; max: number }>('/api/sync/info');

/** 置いてあると確かめた画像（1回合わせる間だけ覚える。使われない画像はサーバーが片づけるため） */
const uploaded = new Set<string>();
async function download(hash: string): Promise<ArrayBuffer> {
  let text = '';
  for (let part = 1, parts = 1; part <= parts; part++) {
    const r = await request(`/api/sync/blob?hash=${hash}&part=${part}`);
    parts = Number(r.headers.get('X-Parts')) || 1;
    text += await r.text();
  }
  const bytes = b64ToBytes(text).buffer;
  if ((await sha256(bytes)) !== hash) throw new SyncError('画像が途中で壊れました。もう一度合わせます。', 0);
  return bytes;
}
async function upload(blobs: Map<string, ArrayBuffer>): Promise<void> {
  const ask = [...blobs.keys()].filter((h) => !uploaded.has(h));
  if (!ask.length) return;
  for (const h of (await call<{ have: string[] }>('/api/sync/have', { hashes: ask })).have) uploaded.add(h);
  for (const h of ask) {
    if (uploaded.has(h)) continue;
    const parts = splitParts(bytesToB64(new Uint8Array(blobs.get(h)!)), PART_CHARS);
    for (let i = 0; i < parts.length; i++) await request(`/api/sync/blob?hash=${h}&part=${i + 1}&parts=${parts.length}`, { method: 'PUT', body: parts[i] });
    uploaded.add(h);
  }
}

// ---------------- 端末の中の変更を見つける ----------------
const dirty = new Set<string>();
let dirtyAll = true;
let onDirty: () => void = () => {};
/** 記録の書き込みを見張る（どの画面からの書き込みも、保存の対象にするため） */
export function watchWrites(): void {
  const P = IDBObjectStore.prototype as IDBObjectStore & { mmbWatched?: boolean };
  if (P.mmbWatched) return;
  P.mmbWatched = true;
  const mark = (st: IDBObjectStore, id: unknown) => {
    if (st.transaction.db.name !== DB_NAME || !SYNCED.includes(st.name as StoreName)) return;
    if (typeof id === 'string') dirty.add(`${st.name}/${id}`);
    else dirtyAll = true;
    onDirty();
  };
  const { put, add, clear } = P;
  const del = P.delete;
  P.put = function (v, k) {
    mark(this, (v as Row)?.id);
    return k === undefined ? put.call(this, v) : put.call(this, v, k);
  };
  P.add = function (v, k) {
    mark(this, (v as Row)?.id);
    return k === undefined ? add.call(this, v) : add.call(this, v, k);
  };
  P.delete = function (k) {
    mark(this, k);
    return del.call(this, k);
  };
  P.clear = function () {
    mark(this, null);
    return clear.call(this);
  };
}

const split = (key: string): [StoreName, string] => {
  const i = key.indexOf('/');
  return [key.slice(0, i) as StoreName, key.slice(i + 1)];
};
async function readRow(key: string): Promise<Row | undefined> {
  const [s, id] = split(key);
  return (await (await db()).get(s, id)) as Row | undefined;
}

/** サンプル作品の記録か（端末ごとに入れるものなので合わせない） */
async function sampleTest(): Promise<(s: StoreName, r: Row) => boolean> {
  const d = await db();
  const works = new Set(((await d.getAll('works')) as Row[]).filter((w) => w.isSample).map((w) => w.id as string));
  if (!works.size) return (s, r) => s === 'works' && !!r.isSample;
  const eps = new Set<string>();
  for (const w of works) for (const id of await d.getAllKeysFromIndex('episodes', 'workId', w)) eps.add(id as string);
  return (s, r) => (s === 'works' ? !!r.isSample : works.has(r.workId as string) || eps.has(r.episodeId as string));
}

/** 端末の記録の指紋（full＝全部、そうでなければ変わった可能性のあるものだけ）。無い記録は null */
async function localPrints(full: boolean, keys: Set<string>, isSample: (s: StoreName, r: Row) => boolean): Promise<Map<string, string | null>> {
  const d = await db();
  const out = new Map<string, string | null>();
  if (!full) {
    for (const key of keys) {
      const r = await readRow(key);
      if (!r) out.set(key, null);
      else if (!isSample(split(key)[0], r)) out.set(key, fpOf(r));
    }
    return out;
  }
  for (const s of SYNCED) {
    // 1件ずつ見る（画像を全部いっぺんに読むと、iPhone のメモリが足りなくなるため）
    let c = await d.transaction(s).store.openCursor();
    while (c) {
      const r = c.value as Row;
      if (!isSample(s, r)) out.set(`${s}/${r.id}`, fpOf(r));
      c = await c.continue();
    }
  }
  for (const key of (await (await local()).getAllKeys('base')) as string[]) if (!out.has(key)) out.set(key, null);
  return out;
}

// ---------------- ほかの端末の変更を取り込む ----------------
interface RemoteRow {
  key: string;
  rev: number;
  deleted: boolean;
  json: string;
}
interface Op {
  key: string;
  expect: string | null; // 書き込む直前にもう一度確かめる、端末の中の記録の指紋
  base: BaseRow | null;
  kind: 'put' | 'delete' | 'none';
  row?: () => Promise<Row>;
  hasImage: boolean;
}

/** 分けて置いた長い文章を、元に戻す */
async function fullJson(json: string): Promise<string> {
  if (json.length > 200 || !json.startsWith('{"$body":')) return json;
  const { $body } = JSON.parse(json) as { $body: string };
  return new TextDecoder().decode(await download($body));
}

/** 重なった記録が入っている作品 */
async function workOf(s: StoreName, r: Row): Promise<string | null> {
  if (s === 'works') return r.id as string;
  if (s === 'trash' || isShared(s, r)) return null;
  if (typeof r.workId === 'string') return r.workId;
  const ep = typeof r.episodeId === 'string' ? ((await (await db()).get('episodes', r.episodeId)) as Row | undefined) : undefined;
  return (ep?.workId as string | undefined) ?? null;
}

const stamp = () => {
  const t = new Date();
  return `${t.getMonth() + 1}/${t.getDate()} ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`;
};

async function applyRemote(remote: RemoteRow[]): Promise<{ stale: boolean; changed: number }> {
  const l = await local();
  const ops: Op[] = [];
  const copyWorks = new Set<string>();
  const extra: { s: StoreName; row: Row }[] = [];
  const copies: string[] = [];
  const label = `${thisDevice().name}の分 ${stamp()}`;

  for (const r of remote) {
    const [s] = split(r.key);
    if (!SYNCED.includes(s)) continue;
    const base = ((await l.get('base', r.key)) as BaseRow | undefined) ?? null;
    if (base && base.rev >= r.rev) continue; // 自分が送ったもの
    const cur = await readRow(r.key);
    const fp = cur ? fpOf(cur) : null;
    const changed = base ? fp !== base.fp : !!cur;
    const op = (o: Partial<Op>) => ops.push({ key: r.key, expect: fp, base: null, kind: 'none', hasImage: false, ...o });
    if (r.deleted) {
      if (!cur) op({});
      else if (!changed) op({ kind: 'delete' });
      else op({ base: { key: r.key, rev: r.rev, fp: '', json: '' } }); // この端末で直していたら、消さずに残す
      continue;
    }
    const json = await fullJson(r.json);
    const imgs = refsIn(json);
    let mine: Packed | null = null;
    const load = async (text: string): Promise<Row> => {
      if (refsIn(text).length && cur) mine ??= await pack(cur);
      return unpack(text, async (h) => mine?.blobs.get(h) ?? download(h));
    };
    if (!cur || !changed) {
      op({ kind: 'put', row: () => load(json), base: { key: r.key, rev: r.rev, fp: '', json }, hasImage: imgs.length > 0 });
      continue;
    }
    mine = await pack(cur);
    if (mine.json === json) {
      op({ base: { key: r.key, rev: r.rev, fp: fp!, json } });
      continue;
    }
    const m = merge3(base?.json ? (JSON.parse(base.json) as Row) : null, JSON.parse(mine.json) as Row, JSON.parse(json) as Row);
    if (m.conflict) {
      const w = await workOf(s, cur);
      if (w && (await readRow(`works/${w}`))) copyWorks.add(w);
      else if (s === 'rules' || s === 'ownChars') {
        // 作品をまたいで使うものは、この端末の内容を別の1件として残す
        const name = s === 'rules' ? 'title' : 'name';
        extra.push({ s, row: { ...cur, id: newId(String(cur.id).split('_')[0]), [name]: `${String(cur[name] ?? '')}（${label}）`, updatedAt: now() } });
        copies.push(`${String(cur[name] ?? '')}（${label}）`);
      }
    }
    const text = JSON.stringify(m.value);
    op({ kind: 'put', row: () => load(text), base: { key: r.key, rev: r.rev, fp: 'merged', json }, hasImage: refsIn(text).length > 0 });
  }

  // 重なった作品は、書きかえる前に、この端末の内容をまるごと別の作品にする
  for (const w of copyWorks) {
    const stores = (await collectWork(w)) as RestorePlan['stores'];
    const title = `${String(stores.works[0].title ?? '作品')}（${label}）`;
    const c = asCopy({ manifest: {} as RestorePlan['manifest'], stores }, '');
    c.stores.works[0] = { ...c.stores.works[0], title };
    copies.push(title);
    for (const s of SYNCED) for (const row of c.stores[s] ?? []) if (!isShared(s, row)) extra.push({ s, row });
  }

  // 文章だけの記録は1回の処理でまとめて、画像つきは少しずつ書き込む
  const groups: Op[][] = [ops.filter((o) => !o.hasImage)];
  const withImage = ops.filter((o) => o.hasImage);
  for (let i = 0; i < withImage.length; i += PART_IMAGES) groups.push(withImage.slice(i, i + PART_IMAGES));
  let stale = false;
  let changed = 0;
  let done = 0;
  for (const [gi, group] of groups.entries()) {
    const rows = new Map<string, Row>();
    for (const o of group) if (o.kind === 'put') rows.set(o.key, await o.row!());
    const d = await db();
    const tx = d.transaction([...SYNCED], 'readwrite');
    tx.done.catch(() => {});
    const saved: Op[] = [];
    if (gi === 0) for (const e of extra) await tx.objectStore(e.s).put(e.row);
    for (const o of group) {
      const [s, id] = split(o.key);
      const st = tx.objectStore(s);
      const cur = (await st.get(id)) as Row | undefined;
      if ((cur ? fpOf(cur) : null) !== o.expect) {
        stale = true; // 取り込んでいる間に、この端末で書きかわった。次の回でまとめ直す
        continue;
      }
      if (o.kind === 'put') await st.put(rows.get(o.key)!);
      if (o.kind === 'delete') await st.delete(id);
      if (o.kind !== 'none') changed++;
      saved.push(o);
    }
    await tx.done;
    const lt = l.transaction('base', 'readwrite');
    for (const o of saved) {
      if (!o.base) await lt.store.delete(o.key);
      else {
        const row = rows.get(o.key);
        // まとめ直した記録は、サーバーとちがうので「まだ送っていない」にしておく
        await lt.store.put({ ...o.base, fp: o.base.fp === 'merged' ? '' : row ? fpOf(row) : o.base.fp });
        if (o.base.fp === 'merged' || o.base.fp === '') if (!row || o.base.fp === 'merged') dirty.add(o.key);
      }
    }
    await lt.done;
    done += group.length;
    if (ops.length > 30 || withImage.length) set({ progress: `ほかの端末の変更を受け取っています（${done}/${ops.length}）` });
  }
  if (copies.length) set({ copies: [...status.copies, ...copies] });
  return { stale, changed: changed + extra.length };
}

// ---------------- この端末の変更を送る ----------------
async function push(keys: string[], epoch: string): Promise<{ conflict: boolean; unsaved: number }> {
  const l = await local();
  let conflict = false;
  let unsaved = 0;
  let firstError: SyncError | null = null;
  let batch: { key: string; base: number; json?: string; blobs?: string[]; deleted?: boolean; fp: string; full: string }[] = [];
  let chars = 0;
  let done = 0;
  const flush = async () => {
    if (!batch.length) return;
    const b = batch;
    batch = [];
    chars = 0;
    const r = await call<{ results: { key: string; rev: number | null }[] }>('/api/sync/push', {
      device: thisDevice().name,
      fmt: DATA_FORMAT_VERSION,
      epoch,
      rows: b.map(({ fp: _f, full: _j, ...x }) => x),
    });
    const tx = l.transaction('base', 'readwrite');
    for (const [i, x] of b.entries()) {
      const rev = r.results[i]?.rev;
      if (rev == null) {
        conflict = true; // ほかの端末が先に直していた。受け取ってまとめ直してから送る
        dirty.add(x.key);
      } else if (x.deleted) await tx.store.delete(x.key);
      else await tx.store.put({ key: x.key, rev, fp: x.fp, json: x.full } satisfies BaseRow);
    }
    await tx.done;
    done += b.length;
    if (keys.length > PUSH_ROWS) set({ progress: `クラウドに保存しています（${done}/${keys.length}）` });
  };
  const order = (k: string) => SYNCED.indexOf(split(k)[0]);
  for (const key of [...keys].sort((a, b) => order(a) - order(b))) {
    const base = (await l.get('base', key)) as BaseRow | undefined;
    const row = await readRow(key);
    if (!row) {
      if (!base) continue;
      batch.push({ key, base: base.rev, deleted: true, fp: '', full: '' });
    } else {
      const fp = fpOf(row);
      if (base && base.fp === fp) continue;
      const p = await pack(row);
      for (const h of refsIn(base?.json ?? '')) uploaded.add(h);
      let json = p.json;
      if (json.length > BIG_JSON) {
        const bytes = new TextEncoder().encode(json).buffer as ArrayBuffer;
        const h = await sha256(bytes);
        p.blobs.set(h, bytes);
        json = JSON.stringify({ $body: h });
      }
      try {
        await upload(p.blobs);
      } catch (e) {
        if (!(e instanceof SyncError) || (e.code !== 507 && e.code !== 400)) throw e;
        firstError ??= e;
        unsaved++; // 置き場がいっぱい・大きすぎる。ほかの記録は続けて保存する
        dirty.add(key);
        continue;
      }
      batch.push({ key, base: base?.rev ?? 0, json, blobs: [...p.blobs.keys()], fp, full: p.json });
      chars += json.length;
    }
    if (batch.length >= PUSH_ROWS || chars > PUSH_CHARS) await flush();
  }
  await flush();
  if (unsaved) set({ error: `${firstError!.message}（${unsaved}件は、まだこの端末の中だけにあります）` });
  return { conflict, unsaved };
}

// ---------------- 1回分 ----------------
async function loadState(): Promise<State> {
  const l = await local();
  const d = await db();
  let st = (await l.get('state', 'state')) as State | undefined;
  const mark = ((await d.get('meta', 'syncMark')) as { value: string } | undefined)?.value;
  // 端末の作品の保存場所が作り直されていたら（iPhone の自動整理など）、控えも捨てて、全部受け取り直す。
  // これをしないと「この端末で全部消した」と間違えて、サーバーの作品まで消してしまう
  if (!st || !mark || st.mark !== mark) {
    await l.clear('base');
    const m = newId('mark');
    st = { k: 'state', cursor: 0, epoch: '', mark: m, lastAt: st?.lastAt ?? null, cleanedAt: 0 };
    await l.put('state', st);
    await d.put('meta', { key: 'syncMark', value: m });
    dirtyAll = true;
  }
  return st;
}

async function once(): Promise<void> {
  const l = await local();
  let st = await loadState();
  const save = async (p: Partial<State>) => {
    st = { ...st, ...p };
    await l.put('state', st);
  };
  uploaded.clear();
  let applied = 0;
  let unsaved = 0;
  try {
    for (let turn = 0; turn < 6; turn++) {
      const remote: RemoteRow[] = [];
      let cursor = st.cursor;
      for (;;) {
        const r = await call<{ epoch: string; fmt: number; cursor: number; more: boolean; rows: RemoteRow[] }>(`/api/sync/changes?since=${cursor}`);
        if (r.fmt > DATA_FORMAT_VERSION) throw new SyncError('ほかの端末のほうが新しい版です。アプリを開き直して、最新にしてください。', 426);
        if (st.epoch !== r.epoch) {
          // はじめて・サーバーの置き場が作り直された：控えを捨てて、最初から合わせる
          const again = cursor !== 0;
          await l.clear('base');
          uploaded.clear();
          dirtyAll = true;
          await save({ epoch: r.epoch, cursor: 0 });
          if (again) {
            cursor = 0;
            remote.length = 0;
            continue;
          }
        }
        remote.push(...r.rows);
        cursor = r.cursor;
        if (!r.more) break;
      }
      // 同じ記録が2回入っていたら、新しい方だけ使う
      const latest = [...new Map(remote.map((r) => [r.key, r])).values()];
      const a = latest.length ? await applyRemote(latest) : { stale: false, changed: 0 };
      applied += a.changed;
      if (a.stale) continue;
      await save({ cursor });

      const full = dirtyAll;
      const keys = new Set(dirty);
      dirtyAll = false;
      dirty.clear();
      try {
        const prints = await localPrints(full, keys, await sampleTest());
        const send: string[] = [];
        for (const [key, fp] of prints) {
          const base = (await l.get('base', key)) as BaseRow | undefined;
          if (fp === null ? !!base : base?.fp !== fp) send.push(key);
        }
        const p = send.length ? await push(send, st.epoch) : { conflict: false, unsaved: 0 };
        unsaved = p.unsaved;
        if (!p.conflict) break;
      } catch (e) {
        // 途中で止まったら、次の回でもう一度送る
        if (full) dirtyAll = true;
        for (const k of keys) dirty.add(k);
        throw e;
      }
    }
    await save({ lastAt: now() });
    if (Date.now() - st.cleanedAt > 86400_000) {
      await call('/api/sync/clean', {});
      await save({ cleanedAt: Date.now() });
    }
  } finally {
    set({ unsaved, lastAt: st.lastAt, applied: status.applied + (applied ? 1 : 0) });
  }
}

let running: Promise<void> | null = null;
let again = false;
/** 合わせる（動いている間に呼ばれたら、終わってからもう1回） */
export function syncNow(): Promise<void> {
  if (!syncEnabled()) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  const job = async () => {
    set({ phase: 'running', progress: '', error: null });
    try {
      await (locks ? locks.request('mmb-sync', once) : once());
      set({ phase: status.unsaved ? 'error' : 'idle', progress: '' });
    } catch (e) {
      set({ phase: 'error', progress: '', error: e instanceof SyncError ? e.message : `保存できませんでした（${(e as Error).message}）` });
    }
  };
  running = job().finally(() => {
    running = null;
    if (again) {
      again = false;
      schedule(500);
    }
  });
  return running;
}

let timer: ReturnType<typeof setTimeout> | undefined;
function schedule(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}

/** アプリを開いている間、自動で合わせ続ける */
export function startSync(): void {
  watchWrites();
  onDirty = () => {
    if (!running) schedule(2500);
    else again = true;
  };
  if (!syncEnabled()) set({ phase: 'off' });
  void syncNow();
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (Date.now() - last > 5000) void syncNow();
    } else if (dirty.size) void syncNow(); // 閉じられる前に、いまの分を送る
    last = Date.now();
  });
  window.addEventListener('online', () => void syncNow());
  setInterval(() => document.visibilityState === 'visible' && navigator.onLine && void syncNow(), 45_000);
}

export function setSyncEnabled(on: boolean): void {
  try {
    if (on) localStorage.removeItem(OFF_KEY);
    else localStorage.setItem(OFF_KEY, '1');
  } catch {
    /* 覚えられないときは、開き直すとオンに戻る */
  }
  set({ phase: on ? 'idle' : 'off', error: null });
  if (on) {
    dirtyAll = true;
    void syncNow();
  }
}
/** 止めている間の変更も見つけられるよう、全部を見直して合わせる */
export function syncAll(): Promise<void> {
  dirtyAll = true;
  return syncNow();
}
