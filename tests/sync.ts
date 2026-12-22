// クラウド保存（端末どうしの同期）の自動テスト。2つの端末と、サーバー（Worker＋SQLite）を手元で動かす。架空のデータのみ使用
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import worker, { makeToken } from '../src/worker';
import { fakeD1 } from './fakeD1';
import { createWork, getWork, listWorks, purgeTrash, restoreTrash, trashWork, updateWork } from '../src/db/repo';
import { db } from '../src/db/db';
import { addProposal, createEpisode, listProposals, setProposalStatus } from '../src/db/manga';
import { addRule, listRules } from '../src/db/rules';
import { applyRestore, buildBackupZip, inspectBackup } from '../src/db/backup';
import { addSampleWorks } from '../src/lib/sampleWorks';
import { cloudInfo, resetSyncConnection, syncAll, syncNow, syncStatus, watchWrites } from '../src/db/sync';
import { merge3 } from '../src/lib/syncData';
import { SYNC_MAX_TOTAL } from '../src/server/sync';

let passed = 0;
async function t(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log('  ✓', name);
  } catch (e) {
    console.error('  ✗', name, '\n   ', e);
    process.exitCode = 1;
  }
}
const PW = 'test-password-for-ci';
const B = 'https://mmb.example.workers.dev';
const ASSETS = { fetch: async () => new Response('asset') };
let d1 = fakeD1();
let cookie = `mmb_session=${await makeToken(PW)}`;
let online = true;
let failAfter = Infinity; // 何回目の通信のあとで切れるか
let hook: ((path: string) => Promise<void>) | null = null;
globalThis.fetch = (async (path: string, init: RequestInit = {}) => {
  if (!online || failAfter-- <= 0) throw new TypeError('offline');
  if (hook) await hook(path);
  return worker.fetch(new Request(`${B}${path}`, { method: init.method, body: init.body, headers: { ...(init.headers as Record<string, string>), Cookie: cookie } }), { ASSETS, APP_PASSWORD: PW, AI_DB: d1 });
}) as typeof fetch;

const devices: Record<string, IDBFactory> = { iphone: new IDBFactory(), mac: new IDBFactory() };
async function use(name: string) {
  await resetSyncConnection();
  globalThis.indexedDB = devices[name] ??= new IDBFactory();
}
async function sync() {
  await syncNow();
  assert.equal(syncStatus().phase, 'idle', syncStatus().error ?? '');
}
const img = (n: number, size = 5000) => new Blob([new Uint8Array(size).map((_, i) => (i * n + n) % 251)], { type: 'image/png' });
/** 端末の中身（ＩＤごとの文字）。2つの端末で同じか比べる */
async function dump() {
  const d = await db();
  const out: string[] = [];
  for (const s of d.objectStoreNames) if (s !== 'meta') for (const r of await d.getAll(s)) out.push(`${s} ${JSON.stringify(r, (_k, v) => (v instanceof ArrayBuffer ? [...new Uint8Array(v)].join() : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v))}`);
  return out.sort();
}
async function same(...names: string[]) {
  const all: string[][] = [];
  for (const n of names) {
    await use(n);
    await sync();
  }
  for (const n of names) {
    await use(n);
    await sync();
    all.push(await dump());
  }
  for (const x of all.slice(1)) assert.deepEqual(x, all[0]);
}
watchWrites();
console.log('クラウド保存 テスト');

await t('ログインしていないと、読むことも書くこともできない', async () => {
  const keep = cookie;
  cookie = '';
  for (const [p, m] of [['changes?since=0', 'GET'], ['push', 'POST'], ['info', 'GET'], ['blob?hash=a&part=1', 'GET'], ['clean', 'POST']]) assert.equal((await fetch(`/api/sync/${p}`, { method: m, headers: { 'X-MMB-Req': '1' } })).status, 401, p);
  cookie = keep;
  assert.equal((await fetch('/api/sync/info')).status, 400, 'アプリからの印が無い呼び出しは断る');
});

let w = '';
let ep = '';
await t('iPhoneで作った作品が、Macにも画像ごと出る', async () => {
  await use('iphone');
  const x = await createWork('架空の作品');
  w = x.id;
  const e = await createEpisode(w, { pageCount: 3 });
  ep = e.id;
  const p = await addProposal(ep, { kind: 'imagename', page: 1, ai: 'ChatGPT', content: '架空', image: img(3) });
  await setProposalStatus(p.id, 'adopted');
  await addProposal(ep, { kind: 'textname', page: 1, ai: 'Claude', content: '長い文'.repeat(100_000) });
  await addRule(null, { purpose: 'all', title: '共通', text: '架空の決まり' });
  await sync();
  await same('iphone', 'mac');
  assert.equal((await listWorks()).length, 1);
  assert.equal((await listProposals(ep)).length, 2);
});
await t('変わっていなければ、何も送らない', async () => {
  await use('mac');
  await sync();
  let pushes = 0;
  hook = async (p) => void (p.includes('/push') && pushes++);
  await syncAll();
  hook = null;
  assert.equal(pushes, 0);
});
await t('1.5MBより大きい画像も、分けて置いて元どおりになる', async () => {
  await use('mac');
  await addProposal(ep, { kind: 'finalart', page: 1, ai: 'ChatGPT', content: '', image: img(7, 2_600_000) });
  await same('mac', 'iphone');
});
await t('アイコンを消しても（端末の中身が全部消えても）、開き直すと戻る。サーバーの作品は消えない', async () => {
  devices.iphone = new IDBFactory();
  await same('iphone', 'mac');
  assert.equal((await getWork(w))!.title, '架空の作品');
});
await t('作品の保存場所だけが作り直されても、「全部消した」とまちがえない', async () => {
  await use('iphone');
  const d = await db();
  for (const s of d.objectStoreNames) await d.clear(s);
  await use('iphone');
  await same('iphone', 'mac');
  assert.equal((await listWorks()).length, 1);
});
await t('電波が無い間に直した分も、つながったら合わさる（別々の記録）', async () => {
  online = false;
  await use('iphone');
  await addProposal(ep, { kind: 'textname', page: 2, ai: 'Claude', content: 'iPhoneの案' });
  await syncNow();
  assert.equal(syncStatus().phase, 'error');
  await use('mac');
  await addProposal(ep, { kind: 'textname', page: 3, ai: 'Gemini', content: 'Macの案' });
  online = true;
  await same('iphone', 'mac');
  assert.equal((await listProposals(ep)).length, 5);
});
await t('同じ作品の、ちがう項目を直したら、両方の直しが残る（別の作品は増えない）', async () => {
  await use('iphone');
  await updateWork(w, { theme: 'iPhoneで書いたテーマ' });
  await use('mac');
  await updateWork(w, { direction: 'Macで書いた方向性' });
  await same('mac', 'iphone');
  const x = (await getWork(w))!;
  assert.deepEqual([x.theme, x.direction], ['iPhoneで書いたテーマ', 'Macで書いた方向性']);
  assert.equal((await listWorks()).length, 1);
});
await t('同じ話の、ちがうページを別々に採用しても、両方の採用が残る', async () => {
  const ps = await listProposals(ep);
  await use('iphone');
  await setProposalStatus(ps.find((p) => p.page === 2)!.id, 'adopted');
  await use('mac');
  await setProposalStatus(ps.find((p) => p.page === 3)!.id, 'adopted');
  await same('iphone', 'mac');
  assert.equal((await listWorks()).length, 1);
  assert.equal(Object.keys(((await (await db()).get('episodes', ep)) as { official: object }).official).length, 3);
});
await t('同じ項目を違う内容に直したら、後から合わせた端末の作品を別の作品として残す（どちらも消えない）', async () => {
  await use('iphone');
  await updateWork(w, { title: 'iPhoneの題名' });
  await use('mac');
  await updateWork(w, { title: 'Macの題名' });
  await use('iphone');
  await sync();
  await use('mac');
  await sync();
  assert.equal(syncStatus().copies.length, 1);
  await same('mac', 'iphone');
  const titles = (await listWorks()).map((x) => x.title).sort();
  assert.equal(titles.length, 2);
  assert.ok(titles.includes('iPhoneの題名'));
  const copy = (await listWorks()).find((x) => x.id !== w)!;
  assert.match(copy.title, /^Macの題名（.+の分 /);
  const eps = (await (await db()).getAllFromIndex('episodes', 'workId', copy.id)) as { id: string }[];
  assert.equal((await listProposals(eps[0].id)).length, 5, '案も画像も入っている');
  await trashWork(copy.id);
  await purgeTrash(copy.id);
});
await t('削除すると、もう片方でも消えて一時保管に入り、そこから戻せる', async () => {
  await use('iphone');
  await trashWork(w);
  await same('iphone', 'mac');
  assert.equal((await listWorks()).filter((x) => x.id === w).length, 0);
  await restoreTrash(w);
  await same('mac', 'iphone');
  assert.ok(await getWork(w));
});
await t('片方で消し、もう片方で直していたら、直した方を残す', async () => {
  const p = (await listProposals(ep)).find((x) => x.page === 2)!;
  await use('iphone');
  await (await db()).delete('candidates', p.id);
  await sync();
  await use('mac');
  await (await db()).put('candidates', { ...p, memo: 'Macで直した', updatedAt: new Date().toISOString() });
  await same('mac', 'iphone');
  assert.equal((await listProposals(ep)).find((x) => x.id === p.id)?.memo, 'Macで直した');
});
await t('途中で通信が切れても、次でそろう（二重にならない）', async () => {
  await use('iphone');
  for (let i = 0; i < 45; i++) await addRule(w, { purpose: 'all', title: `決まり${i}`, text: 'あ' });
  for (const n of [1, 2, 3, 4]) {
    failAfter = n;
    await syncNow();
  }
  failAfter = Infinity;
  await use('mac');
  for (const n of [1, 2]) {
    failAfter = n;
    await syncNow();
  }
  failAfter = Infinity;
  await same('iphone', 'mac');
  assert.equal((await listRules(w)).length, 45);
});
await t('合わせている最中に書いた分も、消えずに残る', async () => {
  await use('iphone');
  await updateWork(w, { theme: 'iPhoneの新しいテーマ' });
  await sync();
  await use('mac');
  let once = true;
  hook = async (p) => {
    if (p.includes('/changes') && once) {
      once = false;
      await updateWork(w, { nextAction: '合わせている間に書いた' });
    }
  };
  await updateWork(w, { longPlan: '直前に書いた' });
  await sync();
  hook = null;
  await same('mac', 'iphone');
  const x = (await getWork(w))!;
  assert.deepEqual([x.theme, x.nextAction, x.longPlan], ['iPhoneの新しいテーマ', '合わせている間に書いた', '直前に書いた']);
});
await t('はじめて合わせる2台に、同じ作品の別の内容があっても、両方残る', async () => {
  devices.a = new IDBFactory();
  await use('a');
  const zip = await inspectBackup((await buildBackupZip()).blob);
  const { manifest } = zip;
  await use('mac');
  const now = await inspectBackup((await buildBackupZip()).blob);
  (now.stores.works.find((x) => x.id === w) as { title: string }).title = '前からaにあった題名';
  await use('a');
  await applyRestore({ manifest, stores: now.stores }, 'merge');
  await same('a', 'mac');
  const titles = (await listWorks()).map((x) => x.title);
  assert.ok(titles.includes('iPhoneの題名') && titles.some((x) => x.startsWith('前からaにあった題名（')), titles.join());
});
await t('バックアップの「全部入れ替え」は、ほかの端末にも同じように届く', async () => {
  await use('mac');
  const before = await dump();
  const plan = await inspectBackup((await buildBackupZip()).blob);
  await createWork('あとで作った作品');
  await same('mac', 'iphone');
  await use('mac');
  await applyRestore(plan, 'replace');
  await same('mac', 'iphone');
  assert.deepEqual(await dump(), before);
});
await t('サンプル作品は合わせない', async () => {
  await use('iphone');
  await addSampleWorks(async () => img(9));
  await sync();
  await use('mac');
  await sync();
  assert.equal((await listWorks()).some((x) => x.isSample), false);
});
await t('サーバーの置き場を作り直しても、端末から全部送り直す', async () => {
  await use('mac');
  const before = await dump();
  d1 = fakeD1();
  await syncNow();
  await syncNow();
  await sync();
  assert.deepEqual(await dump(), before, '端末の中身は変わらない');
  devices.c = new IDBFactory();
  await use('c');
  await sync();
  assert.deepEqual(await dump(), before);
});
await t('置き場がいっぱいでも、文章は保存され、画像が残っていることを知らせる。空けば保存される', async () => {
  await use('mac');
  d1.raw.prepare(`INSERT INTO sync_blobs VALUES ('full', 1, 1, '', ?, '2999-01-01')`).run(SYNC_MAX_TOTAL);
  await addProposal(ep, { kind: 'finalart', page: 2, ai: 'ChatGPT', content: '', image: img(11) });
  await updateWork(w, { theme: 'いっぱいでも保存' });
  await syncNow();
  assert.equal(syncStatus().phase, 'error');
  assert.equal(syncStatus().unsaved, 1);
  await use('c');
  await sync();
  assert.equal((await getWork(w))!.theme, 'いっぱいでも保存');
  d1.raw.exec(`DELETE FROM sync_blobs WHERE hash = 'full'`);
  await same('mac', 'c');
});
await t('片づけ：使っていない古い画像だけが消える', async () => {
  const n = () => (d1.raw.prepare('SELECT COUNT(DISTINCT hash) AS n FROM sync_blobs').get() as { n: number }).n;
  const before = n();
  d1.raw.exec(`UPDATE sync_blobs SET created_at = '2020-01-01'`);
  d1.raw.prepare(`INSERT INTO sync_blobs VALUES (?, 1, 1, 'x', 1, '2020-01-01')`).run('0'.repeat(64));
  await fetch('/api/sync/clean', { method: 'POST', body: '{}', headers: { 'X-MMB-Req': '1' } });
  assert.equal(n(), before);
  devices.d = new IDBFactory();
  await same('d', 'mac');
  assert.ok((await cloudInfo()).works >= 2);
});
await t('まとめ直し：片方だけが消した項目は消え、両方が違う内容なら重なり', async () => {
  assert.deepEqual(merge3({ a: 1, b: 2 }, { a: 1 }, { a: 1, b: 2, c: 3 }), { value: { a: 1, c: 3 }, conflict: false });
  assert.equal(merge3({ a: 1 }, { a: 2 }, { a: 3 }).conflict, true);
  assert.equal(merge3(null, { a: 1, updatedAt: '2' }, { a: 1, updatedAt: '1' }).conflict, false);
});
console.log(`  ${passed}件 OK`);
process.exit(process.exitCode ?? 0);
