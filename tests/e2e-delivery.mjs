// 0.59.0：アプリの部品を Worker を通さずに配る形の確認（本物の Worker＝wrangler dev を使う）
// 使い方：node tests/e2e-delivery.mjs <作業フォルダ>
//   作業フォルダの中に old・new（手軽）、old-full・new-full（しっかり。.dev.vars に APP_PASSWORD="e2e-test-pass"）を置く。
//   それぞれ dist・src・wrangler.jsonc 入りで、src/worker.ts の fetch の先頭に console.log("HIT "+…) を足しておく（回数を数えるため）
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, openSync, rmSync } from 'node:fs';
const dir = process.argv[2];
const B = 'http://127.0.0.1:8799';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fail = 0;
const ok = (c, m) => (console.log(c ? '  ✓' : '  ✗', m), c || fail++);
let log = '';
const hits = () => (readFileSync(log, 'utf8').match(/HIT \S+ \S+/g) ?? []).filter((h) => !h.endsWith('/__ready'));
async function serve(name) {
  log = `${dir}/${name}.log`;
  rmSync(log, { force: true });
  const fd = openSync(log, 'a');
  const p = spawn('npx', ['wrangler', 'dev', '--cwd', `${dir}/${name}`, '--port', '8799', '--ip', '127.0.0.1', '--persist-to', `${dir}/state-${name.includes('full') ? 'full' : 'lite'}`], { stdio: ['ignore', fd, fd], detached: true });
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    try { if ((await fetch(B + '/__ready')).status < 500) return p; } catch { /* まだ */ }
  }
  throw new Error('起動しない：' + readFileSync(log, 'utf8').slice(-800));
}
const stop = async (p) => {
  try { process.kill(-p.pid, 'SIGKILL'); } catch { /* 済み */ }
  for (let i = 0; i < 20; i++) { await sleep(500); try { await fetch(B + '/__ready'); } catch { return; } }
};
const open = (name) => {
  rmSync(`${dir}/prof-${name}`, { recursive: true, force: true });
  return chromium.launchPersistentContext(`${dir}/prof-${name}`, { executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], viewport: { width: 390, height: 800 } });
};
const count = async (fn) => { await sleep(1500); const a = hits().length; await fn(); await sleep(3500); return hits().slice(a); };

// ---- 1. しっかりコース：ログインなしで画面・データが開かない／安全用の設定が付いている ----
console.log('1. ログインの守り');
let srv = await serve('new-full');
const get = (p, h = {}) => fetch(B + p, { redirect: 'manual', headers: h });
for (const p of ['/', '/index.html', '/index', '/works', '/settings', '/sw.js/', '/assets/../works', '/%61ssets/..%2fworks', '//works', '/icon-192.png/x', '/version.json/x', '/samplesx', '/Assets/x'])
  for (const h of [{ Accept: 'text/html', 'Sec-Fetch-Mode': 'navigate' }, { Accept: '*/*' }]) {
    const r = await get(p, h);
    const t = await r.text();
    ok(!t.includes('id="root"') || r.status >= 300, `${p}（${h.Accept}）→ ${r.status}、アプリの画面は出ない`);
  }
for (const p of ['/api/session', '/api/ai/status', '/api/link/status', '/api/link/device/list']) ok((await get(p)).status === 401, `${p} → 401`);
ok([401, 403, 404, 405].includes((await get('/mcp/x')).status), '/mcp は合言葉なしでは使えない');
for (const p of ['/assets/none-000.js', '/samples/none', '/puppets/none']) {
  const r = await get(p, { Accept: 'text/html', 'Sec-Fetch-Mode': 'navigate' });
  console.log(`   （参考）無いファイル ${p} → ${r.status} ${r.headers.get('content-type')} アプリの外枠=${(await r.text()).includes('id="root"')}`);
}
const js = (await (await fetch(B + '/sw.js')).text()).match(/assets\/index-[\w-]+\.js/)[0];
for (const p of ['/' + js, '/sw.js', '/version.json', '/icon-192.png', '/samples/sample-tsukuru-name.png', '/manifest.webmanifest']) {
  const n = hits().length;
  const r = await get(p);
  await sleep(150);
  ok(r.status === 200 && ['x-frame-options', 'x-content-type-options', 'referrer-policy', 'x-robots-tag'].every((k) => r.headers.get(k) && !r.headers.get(k).includes('DENY,')), `${p}：安全用の設定が付いている`);
  ok(hits().length === n, `${p}：サーバーを使わない`);
}
ok((await get('/_headers')).status !== 200 || !(await (await get('/_headers')).text()).includes('X-Frame'), '_headers の中身は見えない');
await stop(srv);

// ---- 2. 手軽・しっかり：古い版が入った端末 → 新しい版（作品が残る・真っ白にならない・オフラインで開ける） ----
for (const kind of ['', '-full']) {
  console.log(`2. 切り替わり（${kind ? 'しっかり' : '手軽'}コース）`);
  const login = async (page) => {
    if (!page.url().includes('/login')) return;
    await page.fill('#pw', 'e2e-test-pass');
    await page.click('button[type=submit]');
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  };
  srv = await serve('old' + kind);
  const c = await open('up' + kind);
  let page = c.pages()[0];
  const errs = [];
  c.on('page', (p) => p.on('pageerror', (e) => errs.push(String(e))));
  const first = await count(async () => { await page.goto(B + '/'); await login(page); await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 20000 }).catch(() => {}); });
  const again = await count(() => page.reload());
  console.log(`   古い版：初回 ${first.length}回・開き直し ${again.length}回`);
  await page.goto(B + '/works');
  await page.getByLabel('作品名').fill('移行テスト作品');
  await page.getByRole('button', { name: '登録' }).click();
  await sleep(1500);
  await page.close().catch(() => {});
  await stop(srv);

  srv = await serve('new' + kind);
  page = await c.newPage();
  await page.goto(B + '/works');
  await sleep(6000);
  const text = await page.innerText('body');
  ok(text.includes('移行テスト作品'), '開いた最初の1回で、作品が残ったまま表示される（真っ白にならない）');
  await page.goto(B + '/settings');
  await page.getByText('アプリの版').waitFor();
  ok((await page.innerText('body')).includes('0.59.0'), '新しい版（0.59.0）になっている');
  const names = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat());
  const asset = await page.evaluate(() => [...document.scripts].find((s) => s.src)?.src);
  ok(names.some((n) => n.startsWith(asset)), '画面の控えも新しい版に入れ替わっている');
  await c.setOffline(true);
  await page.goto(B + '/works').catch(() => {});
  await page.getByText('移行テスト作品').first().waitFor({ timeout: 9000 }).then(() => ok(true, 'オフラインでも開ける'), () => ok(false, 'オフラインでも開ける'));
  await c.setOffline(false);
  ok(errs.length === 0, `画面のエラーなし ${errs.slice(0, 2)}`);
  await c.close();
  const c2 = await open('fresh' + kind);
  page = c2.pages()[0];
  const f2 = await count(async () => { await page.goto(B + '/'); await login(page); await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 20000 }).catch(() => {}); });
  const a2 = await count(() => page.reload());
  console.log(`   新しい版：初回 ${f2.length}回（${f2.join('・')}）・開き直し ${a2.length}回（${a2.join('・')}）`);
  ok(f2.length < first.length / 2, '初回の回数が半分以下');
  await c2.close();
  await stop(srv);
}
console.log(fail ? `失敗 ${fail}` : 'すべて成功');
process.exit(fail ? 1 : 0);
