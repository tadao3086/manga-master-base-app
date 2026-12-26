// 画面の自動テスト：ChatGPTの画面からコピーした返事（--- が「⸻」に変わる）を、振り分け窓口に取り込んで使えるか（0.65.2）
// 使い方：npm run build のあと npm run test:inbox（Chrome が必要）
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4319, strictPort: true }, logLevel: 'silent' });
const BASE = 'http://localhost:4319';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fail = 0;
const ok = (c, msg) => {
  console.log(c ? '  ✓' : '  ✗', msg);
  if (!c) fail++;
};
const draft = JSON.stringify({ format: 'mmb-name-draft', version: 1, characters: [{ id: 'A', name: '人物A' }], pages: [{ page: 1, rows: [{ panels: [{ figures: [{ who: 'A', x: 0.5, y: 0.6, pose: 'stand' }], bubbles: [{ who: 'A', x: 0.3, y: 0.2, line: 'やあ' }] }] }] }] }, null, 2);
const put = (page, rows) =>
  page.evaluate(async (list) => {
    const req = indexedDB.open('manga-master-base');
    const d = await new Promise((r) => (req.onsuccess = () => r(req.result)));
    for (const [store, v] of list) {
      const tx = d.transaction(store, 'readwrite');
      tx.objectStore(store).put(v);
      await new Promise((r, x) => ((tx.oncomplete = r), (tx.onerror = () => x(tx.error))));
    }
    d.close();
  }, rows);

for (const [label, width, linked] of [
  ['iPhone 390px・つないでいない', 390, false],
  ['Mac 1280px・MANGA BLOCKINGとつないである', 1280, true],
]) {
  console.log(`\n${label}`);
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const sent = [];
  await page.route('**/api/link/**', (route) => {
    if (route.request().url().endsWith('/send')) {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { ok: true, ready: linked, keepDays: 7, codes: linked ? [{ id: 'c', name: '架空', createdAt: '', revokedAt: null, lastUsedAt: null, uses: 0 }] : [], waiting: [], arrived: [] } });
  });
  await page.goto(BASE + '/');
  await page.getByText('作品の進捗').waitFor();
  const at = new Date().toISOString();
  await put(page, [
    ['works', { id: 'work_x', title: '架空の作品', status: 'active', nextAction: '', createdAt: at, updatedAt: at }],
    ['episodes', { id: 'ep_x', workId: 'work_x', number: 1, title: '', pageCount: 3, official: {}, createdAt: at, updatedAt: at }],
    ['requests', { id: 'req_x', workId: 'work_x', episodeId: 'ep_x', page: 2, purpose: 'namedraft', ai: 'ChatGPT', instruction: '', ruleChoice: {}, refVersions: [], status: 'sent', createdAt: at, updatedAt: at }],
  ]);
  const head = '⸻\n\nschemaVersion: 1\nrequestId: req_x\nworkId: work_x\n作品: 架空の作品\nepisodeId: ep_x\n話: 1\npage: 2\nkind: namedraft\nsourceAI: ChatGPT\n\n⸻\n\n';
  const old = (id, raw) => ['sources', { id, origin: 'inbox', raw, body: raw, fileName: null, sourceAi: '不明', title: '⸻', page: null, kind: null, how: 'none', problems: ['振り分け先（作品・話・ページ・種類）が書かれていません'], declared: {}, decisions: [], openQuestions: [], nextActions: [], rejectedList: [], status: 'pending', filedProposalId: null, createdAt: at, updatedAt: at }];

  // 使う：つないであれば送る、なければファイルで保存。どちらも2ページ目として出る
  const use = async (item, what) => {
    const send = item.getByRole('button', { name: 'MANGA BLOCKINGへ送る' });
    ok(await send.isEnabled(), `${what}：「MANGA BLOCKINGへ送る」が押せる`);
    let project;
    if (linked) {
      await send.click();
      await page.getByText('MANGA BLOCKINGへ送りました').first().waitFor();
      const x = sent.pop();
      ok(x.meta.page === 2 && x.meta.episodeId === 'ep_x', `${what}：第1話の2ページ目として送られる`);
      project = JSON.parse(x.body).project;
    } else {
      const [dl] = await Promise.all([page.waitForEvent('download'), item.getByRole('button', { name: 'ファイルで保存' }).click()]);
      project = JSON.parse(readFileSync(await dl.path(), 'utf8')).project;
      ok(true, `${what}：つないでいなくても「ファイルで保存」できる`);
    }
    ok(project.pageOrder.length === 1 && project.pages[project.pageOrder[0]].no === 2 && Object.values(project.bubbles)[0].dialogue === 'やあ', `${what}：頼んだページで、セリフもそのまま`);
  };

  await page.goto(BASE + '/inbox');
  await page.evaluate((t) => navigator.clipboard.writeText(t), head + draft);
  await page.getByRole('button', { name: /生成したテキストを取り込む/ }).click();
  await page.getByText('1件を受け取りました').waitFor();
  const item = page.locator('.inbox-item').first();
  ok((await item.locator('.inbox-target').innerText()).includes('架空の作品 / 第1話 / コマ割りの下書き'), '「⸻」の返事：作品・話・「コマ割りの下書き」が自動で決まる');
  ok((await item.locator('.warn-text').count()) === 0 && (await item.getByText('送れます', { exact: true }).count()) === 1, '「⸻」の返事：警告が出ず「送れます」になる');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${width}.png` });
  await use(item, '「⸻」の返事');

  // 前の版で見出しを読めずに届いたもの
  await put(page, [old('inbox_old', head + draft)]);
  await page.reload();
  await page.locator('.inbox-item').getByRole('button', { name: '振り分け先' }).click();
  await page.getByLabel('種類', { exact: true }).selectOption('namedraft');
  await page.getByLabel('作品', { exact: true }).selectOption('work_x');
  await page.getByLabel('話', { exact: true }).selectOption('ep_x');
  await page.locator('.modal').getByRole('button', { name: '決める' }).click();
  const revived = page.locator('.inbox-item').first();
  await revived.getByText('送れます', { exact: true }).waitFor();
  await use(revived, '前に届いて読めなかった返事');
  ok(errors.length === 0, `画面のエラーなし ${errors.join(' ')}`);
  await ctx.close();
}
await browser.close();
await new Promise((r) => server.httpServer.close(r));
console.log(fail ? `\n${fail} 件失敗` : '\nすべて成功');
process.exit(fail ? 1 : 0);
