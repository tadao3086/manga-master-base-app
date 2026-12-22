// 本物の Worker（wrangler dev）で、クラウド保存を2つの端末（別々のブラウザ）から確かめる。
// 使い方：wrangler dev --port 8799 --var APP_PASSWORD:e2e-test-pass で起動してから実行。架空のデータのみ
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const B = process.env.BASE || 'http://127.0.0.1:8799';
mkdirSync('tests/screens', { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server'] });
let fail = 0;
const ok = (c, m) => (console.log(c ? '  ✓' : '  ✗', m), c || fail++);
const errs = [];
async function device(width) {
  const c = await b.newContext({ viewport: { width, height: 800 }, serviceWorkers: 'block' });
  const p = await c.newPage();
  p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(B + '/');
  await p.fill('#pw', process.env.PW || 'e2e-test-pass');
  await p.click('button[type=submit]');
  await p.locator('.bottomnav').waitFor();
  return p;
}
const saved = async (p) => {
  await p.goto(B + '/settings');
  await p.getByText(/保存済み（/).first().waitFor();
};
const T = `架空の作品${Date.now() % 100000}`;
const phone = await device(390);
await phone.goto(B + '/works');
await phone.getByLabel('作品名').fill(T);
await phone.locator('form button[type=submit]').click();
await phone.waitForURL(/\/works\/work_/);
await phone.waitForTimeout(4000);
await saved(phone);
ok(true, 'iPhone：作品を作ると、自動で「保存済み」になる');
await phone.getByRole('heading', { name: /クラウド保存/ }).scrollIntoViewIfNeeded();
await phone.screenshot({ path: 'tests/screens/sync-390.png' });
const pc = await device(1280);
await pc.goto(B + '/works');
await pc.getByText(T).first().waitFor();
ok(true, 'PC：ログインするだけで、同じ作品が出る');
// PC を開いたままで、iPhone の変更が届く（PC に戻ってきたとき・45秒ごとに見る）
await pc.goto(B + '/');
await pc.getByText(T).first().waitFor();
await phone.goto(B + '/works');
await phone.getByText(T).first().click();
await phone.waitForURL(/\/works\/work_/);
const url = phone.url();
await phone.evaluate(async (id) => {
  const d = await new Promise((r) => (indexedDB.open('manga-master-base').onsuccess = (e) => r(e.target.result)));
  const st = d.transaction('works', 'readwrite').objectStore('works');
  st.get(id).onsuccess = (e) => st.put({ ...e.target.result, title: e.target.result.title + '・改', updatedAt: new Date().toISOString() });
}, url.split('/').pop());
await phone.waitForTimeout(4500);
await pc.getByText(T + '・改').first().waitFor({ timeout: 60000 });
ok(true, 'PC：開いたままでも、iPhoneの変更が自動で出る');
// アイコンを消して入れ直す＝保存場所が空の、新しいブラウザ
await phone.context().close();
const again = await device(320);
await again.getByText(T + '・改').first().waitFor();
ok(true, 'iPhone：アイコンを消して入れ直しても、ログインすると作品が戻る');
await saved(again);
await again.getByRole('heading', { name: /クラウド保存/ }).scrollIntoViewIfNeeded();
ok(await again.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '320px：横にはみ出さない');
await again.screenshot({ path: 'tests/screens/sync-320.png' });
// 止める・戻す
await again.getByRole('button', { name: 'この端末では止める' }).click();
await again.getByText('止めています').first().waitFor();
await again.getByRole('button', { name: 'この端末で使う' }).click();
await again.getByText(/保存済み（/).first().waitFor();
ok(true, 'この端末だけ止める・また使う');
// 電波が無いとき
await again.context().setOffline(true);
await again.getByRole('button', { name: 'いま合わせる' }).click();
await again.getByText(/通信できません/).first().waitFor();
await again.context().setOffline(false);
await again.getByText(/保存済み（/).first().waitFor({ timeout: 15000 });
ok(true, '電波が切れると知らせ、つながると自動で保存済みに戻る');
ok(!errs.length, `画面のエラーなし ${errs.join(' / ')}`);
await b.close();
console.log(fail ? `失敗 ${fail}` : 'すべて成功');
process.exit(fail ? 1 : 0);
