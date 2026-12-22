// クラウド保存（端末どうしの同期）の置き場。本人のログインが必要（/api/sync/ 以下）。
// ・記録（作品・話・案など）は1件ずつ、通し番号（rev）を付けて置く。端末は「前に見た番号より後」だけを受け取る
// ・書き込みは「自分が最後に見た番号のままなら」受け付ける。ほかの端末が先に直していたら断り、端末側でまとめ直す。
//   消した記録は、一時保管から戻したとき・別の端末で直していたときに、いつでも書き戻せる
// ・画像は中身の指紋（sha256）で1回だけ置く。同じ画像は二重に置かない
// ・消した記録は印だけを付け、中身は30日残す
//
// 置き場は2つある（同じデータベースの、別々の表）。中身のしくみは同じ
//   mmb      … MANGA MASTER BASE の作品（表は sync_*。/api/sync/、ログインが必要）
//   blocking … MANGA BLOCKING の作品（表は bsync_*。/link/v1/sync/、連携コードが必要。0.63.0〜）
import type { D1Like } from './ai';

export const SYNC_PART_CHARS = 1_500_000; // 画像の1かけら（D1 の1行の上限 約2MB より小さく）
/** 画像と受け渡し箱の合計の上限。D1 の無料枠は1つ500MBなので、文章の分の余裕を残す */
export const SYNC_MAX_TOTAL = 420_000_000;
export const SYNC_MAX_ROWS = 20; // 1回に書き込める件数（無料枠の1回あたりの問い合わせ数の上限より小さく）
export type SyncSpace = 'mmb' | 'blocking';
const PREFIX: Record<SyncSpace, string> = { mmb: 'sync_', blocking: 'bsync_' };
/** 1件の文章の長さ。MANGA BLOCKING は作品1つが1件なので長い（D1 の1行の上限 約2MB より小さく） */
const MAX_JSON: Record<SyncSpace, number> = { mmb: 400_000, blocking: 1_700_000 };
const KEEP_DELETED_DAYS = 30;

const schema = (t: string) => [
  `CREATE TABLE IF NOT EXISTS ${t}rows (key TEXT PRIMARY KEY, rev INTEGER NOT NULL, json TEXT NOT NULL, blobs TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, device TEXT, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ${t}rows_by_rev ON ${t}rows (rev)`,
  `CREATE TABLE IF NOT EXISTS ${t}blobs (hash TEXT NOT NULL, part INTEGER NOT NULL, parts INTEGER NOT NULL, data TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (hash, part))`,
  `CREATE TABLE IF NOT EXISTS ${t}meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
];
const ready = new WeakSet<object>();
async function ensureSchema(db: D1Like) {
  if (ready.has(db)) return;
  await db.batch(
    Object.values(PREFIX).flatMap((t) => [
      ...schema(t).map((s) => db.prepare(s)),
      // 置き場の目印。データベースを作り直すと変わるので、端末は「全部送り直す」と分かる
      db.prepare(`INSERT OR IGNORE INTO ${t}meta (k, v) VALUES ('epoch', ?)`).bind(crypto.randomUUID()),
      db.prepare(`INSERT OR IGNORE INTO ${t}meta (k, v) VALUES ('fmt', '0')`),
    ]),
  );
  ready.add(db);
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const bad = (error: string, status = 400) => json({ ok: false, error }, status);
const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString();
const isHash = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const isKey = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z]{1,30}\/.{1,200}$/.test(v);

async function meta(db: D1Like, t: string): Promise<{ epoch: string; fmt: number }> {
  const m = Object.fromEntries((await db.prepare(`SELECT k, v FROM ${t}meta`).all<{ k: string; v: string }>()).results.map((r) => [r.k, r.v]));
  return { epoch: m.epoch, fmt: Number(m.fmt) || 0 };
}
/** 両方の置き場の画像と、受け渡し箱（同じデータベース）の合計 */
async function used(db: D1Like): Promise<number> {
  const a = (await db.prepare('SELECT (SELECT COALESCE(SUM(size), 0) FROM sync_blobs) + (SELECT COALESCE(SUM(size), 0) FROM bsync_blobs) AS n').first<{ n: number }>())?.n ?? 0;
  const b = await db
    .prepare('SELECT COALESCE(SUM(size), 0) AS n FROM link_box')
    .first<{ n: number }>()
    .catch(() => null); // 受け渡し箱をまだ使っていないと、表が無い
  return a + (b?.n ?? 0);
}

interface PushRow {
  key: string;
  base: number;
  json?: string;
  blobs?: string[];
  deleted?: boolean;
}

export async function handleSync(req: Request, db: D1Like | undefined, url: URL, space: SyncSpace = 'mmb'): Promise<Response> {
  if (!db) return json({ ok: false, ready: false, error: 'データベース（D1）がまだつながっていません。' });
  // ログインの印（Cookie）で確かめる置き場は、アプリの画面からの呼び出しだけを受け付ける（連携コードの方は、呼び出すたびにコードで確かめている）
  if (space === 'mmb' && req.headers.get('X-MMB-Req') !== '1') return bad('bad request');
  await ensureSchema(db);
  const t = PREFIX[space];
  const path = url.pathname.slice(url.pathname.indexOf('/sync/'));

  // 前に見た番号より後の記録
  if (path === '/sync/changes' && req.method === 'GET') {
    const since = Number(url.searchParams.get('since')) || 0;
    const heads = (await db.prepare(`SELECT rev, CASE WHEN deleted = 1 THEN 0 ELSE length(json) END AS n FROM ${t}rows WHERE rev > ? ORDER BY rev LIMIT 300`).bind(since).all<{ rev: number; n: number }>()).results;
    let last = since;
    let total = 0;
    let count = 0;
    for (const h of heads) {
      if (count && total + h.n > 1_000_000) break;
      total += h.n;
      last = h.rev;
      count++;
    }
    const rows = count
      ? (await db.prepare(`SELECT key, rev, deleted, CASE WHEN deleted = 1 THEN '' ELSE json END AS json FROM ${t}rows WHERE rev > ? AND rev <= ? ORDER BY rev`).bind(since, last).all<{ key: string; rev: number; deleted: number; json: string }>()).results
      : [];
    return json({ ok: true, ...(await meta(db, t)), cursor: last, more: count < heads.length || heads.length === 300, rows: rows.map((r) => ({ ...r, deleted: !!r.deleted })) });
  }

  if (path === '/sync/info' && req.method === 'GET') {
    const n = (await db.prepare(`SELECT COUNT(*) AS n FROM ${t}rows WHERE deleted = 0 AND key LIKE '${space === 'mmb' ? 'works' : 'projects'}/%'`).first<{ n: number }>())?.n ?? 0;
    return json({ ok: true, works: n, used: await used(db), max: SYNC_MAX_TOTAL });
  }

  // もう置いてある画像（置き直さなくてよいもの）。片づけられないように日時を新しくする
  if (path === '/sync/have' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as { hashes?: unknown[] } | null;
    const hashes = (b?.hashes ?? []).filter(isHash).slice(0, 200);
    const list = JSON.stringify(hashes);
    const have = (await db.prepare(`SELECT hash FROM ${t}blobs WHERE hash IN (SELECT value FROM json_each(?)) GROUP BY hash HAVING COUNT(*) = MAX(parts)`).bind(list).all<{ hash: string }>()).results.map((r) => r.hash);
    if (have.length) await db.prepare(`UPDATE ${t}blobs SET created_at = ? WHERE hash IN (SELECT value FROM json_each(?))`).bind(new Date().toISOString(), JSON.stringify(have)).run();
    return json({ ok: true, have });
  }

  if (path === '/sync/blob') {
    const hash = url.searchParams.get('hash');
    const part = Number(url.searchParams.get('part'));
    if (!isHash(hash) || !Number.isInteger(part) || part < 1) return bad('画像の指定が正しくありません。');
    if (req.method === 'GET') {
      const r = await db.prepare(`SELECT data, parts FROM ${t}blobs WHERE hash = ? AND part = ?`).bind(hash, part).first<{ data: string; parts: number }>();
      if (!r) return bad('画像が見つかりません。', 404);
      return new Response(r.data, { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', 'X-Parts': String(r.parts) } });
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      const parts = Number(url.searchParams.get('parts'));
      const data = await req.text();
      if (!Number.isInteger(parts) || parts < part || parts > 100 || !data || data.length > SYNC_PART_CHARS) return bad('画像の形が正しくありません。');
      if ((await used(db)) + data.length > SYNC_MAX_TOTAL) return bad('クラウドの置き場がいっぱいです。', 507);
      await db.prepare(`INSERT OR REPLACE INTO ${t}blobs (hash, part, parts, data, size, created_at) VALUES (?, ?, ?, ?, ?, ?)`).bind(hash, part, parts, data, data.length, new Date().toISOString()).run();
      return json({ ok: true });
    }
  }

  if (path === '/sync/push' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as { device?: string; fmt?: number; epoch?: string; rows?: PushRow[] } | null;
    const rows = b?.rows ?? [];
    if (!b || !rows.length || rows.length > SYNC_MAX_ROWS) return bad('送るものの形が正しくありません。');
    for (const r of rows)
      if (!isKey(r.key) || !Number.isInteger(r.base) || (!r.deleted && (typeof r.json !== 'string' || !r.json || r.json.length > MAX_JSON[space] || !(r.blobs ?? []).every(isHash)))) return bad('送るものの形が正しくありません。');
    const m = await meta(db, t);
    if (b.epoch !== m.epoch) return bad('置き場が新しくなりました。もう一度合わせます。', 409);
    const fmt = Number(b.fmt) || 0;
    if (fmt < m.fmt) return bad('アプリを最新にしてから使ってください。', 426);
    const device = String(b.device ?? '').slice(0, 40);
    const at = new Date().toISOString();
    const next = `(SELECT COALESCE(MAX(rev), 0) + 1 FROM ${t}rows)`;
    const res = (await db.batch([
      ...rows.map((r) =>
        r.deleted
          ? db.prepare(`UPDATE ${t}rows SET deleted = 1, rev = ${next}, device = ?1, updated_at = ?2 WHERE key = ?3 AND rev = ?4 RETURNING rev`).bind(device, at, r.key, r.base)
          : db
              .prepare(
                `INSERT INTO ${t}rows (key, rev, json, blobs, deleted, device, updated_at) VALUES (?1, ${next}, ?2, ?3, 0, ?4, ?5)
                 ON CONFLICT(key) DO UPDATE SET rev = excluded.rev, json = excluded.json, blobs = excluded.blobs, deleted = 0, device = excluded.device, updated_at = excluded.updated_at
                 WHERE ${t}rows.rev = ?6 OR ${t}rows.deleted = 1 RETURNING rev`,
              )
              .bind(r.key, r.json, JSON.stringify(r.blobs ?? []), device, at, r.base),
      ),
      ...(fmt > m.fmt ? [db.prepare(`UPDATE ${t}meta SET v = ? WHERE k = 'fmt'`).bind(String(fmt))] : []),
    ])) as { results?: { rev: number }[] }[];
    return json({ ok: true, results: rows.map((r, i) => ({ key: r.key, rev: res[i]?.results?.[0]?.rev ?? null })) });
  }

  // 片づけ：消して30日たった記録の中身と、どの記録からも使われていない画像（置いて2日以内のものは、送っている途中かもしれないので残す）
  if (path === '/sync/clean' && req.method === 'POST') {
    await db.batch([
      db.prepare(`UPDATE ${t}rows SET json = '', blobs = '[]' WHERE deleted = 1 AND json <> '' AND updated_at < ?`).bind(daysAgo(KEEP_DELETED_DAYS)),
      db.prepare(`DELETE FROM ${t}blobs WHERE created_at < ? AND hash NOT IN (SELECT j.value FROM ${t}rows, json_each(${t}rows.blobs) AS j)`).bind(daysAgo(2)),
    ]);
    return json({ ok: true });
  }
  return bad('not found', 404);
}
