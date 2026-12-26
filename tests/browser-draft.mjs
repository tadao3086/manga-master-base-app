// 画面の自動テスト：コマ割りの下書きを、どの入り口に貼っても振り分け窓口へ回り、正式版にならないか（0.65.3）
// 使い方：npm run build のあと npm run test:draft（Chrome が必要）
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const PORT = Number(process.env.PORT) || 4320;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'silent' });
const BASE = `http://localhost:${PORT}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fail = 0;
const ok = (c, msg) => {
  console.log(c ? '  ✓' : '  ✗', msg);
  if (!c) fail++;
};
const draftOf = (no) => JSON.stringify({ format: 'mmb-name-draft', version: 1, characters: [{ id: 'A', name: '人物A' }], pages: [{ page: no, rows: [{ panels: [{ figures: [{ who: 'A', x: 0.5, y: 0.6, pose: 'stand' }], bubbles: [{ who: 'A', x: 0.3, y: 0.2, line: 'やあ' }] }] }] }] }, null, 2);
const TEXT = '1コマ目：朝の道\n人物A「おはよう」';
const at = new Date().toISOString();

async function scene(width, linked) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  const sent = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/api/link/**', (route) => {
    if (route.request().url().endsWith('/send')) {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { ok: true, ready: linked, keepDays: 7, codes: linked ? [{ id: 'c', name: '架空', createdAt: '', revokedAt: null, lastUsedAt: null, uses: 0 }] : [], waiting: [], arrived: [] } });
  });
  await page.goto(BASE + '/');
  await page.getByText('作品の進捗').waitFor();
  const ms = (id, no, pg, content) => ['manuscripts', { id, workId: 'work_x', episodeId: 'ep_x', kind: 'textname', page: pg, no, content, reason: 'adopt', sourceProposalId: null, sourceAi: 'ChatGPT', createdAt: at, updatedAt: at }];
  await page.evaluate(
    async (list) => {
      const req = indexedDB.open('manga-master-base');
      const d = await new Promise((r) => (req.onsuccess = () => r(req.result)));
      for (const [store, v] of list) {
        const tx = d.transaction(store, 'readwrite');
        tx.objectStore(store).put(v);
        await new Promise((r, x) => ((tx.oncomplete = r), (tx.onerror = () => x(tx.error))));
      }
      d.close();
    },
    [
      ['works', { id: 'work_x', title: '架空の作品', status: 'active', nextAction: '', createdAt: at, updatedAt: at }],
      ['episodes', { id: 'ep_x', workId: 'work_x', number: 1, title: '', pageCount: 3, official: { 'textname|1': 'ms_bad', 'textname|3': 'ms_3' }, createdAt: at, updatedAt: at }],
      ms('ms_good', 1, 1, TEXT),
      ms('ms_bad', 2, 1, draftOf(1)),
      ms('ms_3', 1, 3, TEXT),
      ...['案その1', '案その2'].map((c, i) => ['candidates', { id: `prop_${i}`, workId: 'work_x', episodeId: 'ep_x', kind: 'textname', page: 3, ai: 'Claude', content: c, memo: '', status: 'considering', createdAt: at, updatedAt: at }]),
      ['candidates', { id: 'prop_bad', workId: 'work_x', episodeId: 'ep_x', kind: 'textname', page: 3, ai: 'ChatGPT', content: draftOf(3), memo: '', status: 'considering', createdAt: at, updatedAt: at }],
    ],
  );
  const rows = (store) =>
    page.evaluate(async (s) => {
      const req = indexedDB.open('manga-master-base');
      const d = await new Promise((r) => (req.onsuccess = () => r(req.result)));
      const q = d.transaction(s).objectStore(s).getAll();
      const out = await new Promise((r) => (q.onsuccess = () => r(q.result)));
      d.close();
      return out;
    }, store);
  const open = async (path) => {
    await page.goto(BASE + path);
    await page.getByRole('heading', { name: '正式版', exact: true }).waitFor();
  };
  const paste = async (path, text) => {
    await open(path);
    await page.getByRole('button', { name: '② 返ってきた答えを貼る' }).click();
    const m = page.locator('.modal').first();
    await m.getByRole('radio', { name: 'ChatGPT', exact: true }).click();
    await m.locator('textarea').first().fill(text);
    await m.getByRole('button', { name: '追加する' }).click();
  };
  const notice = page.getByRole('dialog', { name: 'コマ割りの下書きです' });
  const shot = async (n) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}-${width}-${n}.png` });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  return { ctx, page, errors, sent, rows, open, paste, notice, shot, fits };
}

async function run(width, linked) {
  console.log(`\n${width}px・${linked ? 'MANGA BLOCKINGとつないである' : 'つないでいない'}`);
  const { ctx, page, errors, sent, rows, open, paste, notice, shot, fits } = await scene(width, linked);

  // テキストネームの画面に貼る → 振り分け窓口に出る → 送る・保存する
  await paste('/episodes/ep_x/p/2/textname', `作りました。\n\`\`\`json\n${draftOf(2)}\n\`\`\``);
  await notice.getByText('これはコマ割りの下書きなので、振り分け窓口に入れました。').waitFor();
  ok(await notice.getByText('入れた場所：架空の作品 第1話 2ページ').isVisible(), 'テキストネームに貼る：知らせと、入れた場所が出る');
  ok(await fits(), '知らせが画面からはみ出さない');
  await shot('notice');
  ok(!(await rows('candidates')).some((p) => p.page === 2), 'テキストネームに貼る：案として登録されない');
  await notice.getByRole('button', { name: '振り分け窓口を開く' }).click();
  const item = page.locator('.inbox-item').first();
  await item.getByText('送れます', { exact: true }).waitFor();
  ok((await item.locator('.inbox-target').innerText()).includes('架空の作品 / 第1話 / コマ割りの下書き'), '振り分け窓口に「コマ割りの下書き」として出る');
  let project;
  if (linked) {
    await item.getByRole('button', { name: 'MANGA BLOCKINGへ送る' }).click();
    await page.getByText('MANGA BLOCKINGへ送りました').first().waitFor();
    const x = sent.pop();
    ok(x.meta.page === 2 && x.meta.episodeId === 'ep_x', '「MANGA BLOCKINGへ送る」で、第1話の2ページ目として送れる');
    project = JSON.parse(x.body).project;
  } else {
    const [dl] = await Promise.all([page.waitForEvent('download'), item.getByRole('button', { name: 'ファイルで保存' }).click()]);
    project = JSON.parse(readFileSync(await dl.path(), 'utf8')).project;
  }
  ok(project.pages[project.pageOrder[0]].no === 2 && Object.values(project.bubbles)[0].dialogue === 'やあ', `${linked ? '送った' : '「ファイルで保存」した'}中身が、2ページ目でセリフもそのまま`);

  // ストーリー・画像ネームに貼る。見出しが画面とちがえば、見出しの場所に入れて知らせる
  await paste('/episodes/ep_x/story', `⸻\n\nschemaVersion: 1\nworkId: work_x\nepisodeId: ep_x\npage: 1\nkind: textname\n\n⸻\n\n${draftOf(1)}`);
  await notice.getByText('入れた場所：架空の作品 第1話 1ページ').waitFor();
  ok(true, 'ストーリーに貼る：見出しのページで振り分け窓口に入る');
  await paste('/episodes/ep_x/p/2/imagename', `---\nschemaVersion: 1\nworkId: work_x\nepisodeId: ep_x\npage: 3\nkind: imagename\n---\n${draftOf(3)}`);
  await notice.getByText('入れた場所：架空の作品 第1話 3ページ').waitFor();
  ok(await notice.getByText('いまの画面（第1話 2ページ）とはちがう場所です').isVisible(), '画像ネームに貼る：見出しを優先し、画面とちがう場所だと知らせる');
  ok((await rows('candidates')).length === 3, 'ストーリー・画像ネーム：案は増えない');

  // ふつうの文は今までどおり
  for (const [path, kind] of [['/episodes/ep_x/story', 'story'], ['/episodes/ep_x/p/2/textname', 'textname'], ['/episodes/ep_x/p/2/imagename', 'imagename']]) {
    await paste(path, TEXT);
    await page.getByText('案を追加しました（検討中）').first().waitFor();
    ok((await rows('candidates')).some((p) => p.kind === kind && p.content === TEXT && p.status === 'considering'), `ふつうの文は、今までどおり案になる（${kind}）`);
  }

  // 正式版を手で直す
  await open('/episodes/ep_x/p/3/textname');
  await page.getByRole('button', { name: '✏️ 手直し' }).click();
  await page.getByLabel('正式版の本文').fill(draftOf(3));
  await page.getByText('これはコマ割りの下書きなので、正式版には保存していません。').waitFor();
  await shot('edit');
  await page.getByRole('button', { name: '完了' }).click();
  await notice.waitFor();
  await notice.getByRole('button', { name: '閉じる' }).last().click();
  ok(await page.locator('.official').getByText('人物A「おはよう」').isVisible(), '手で直す：正式版はそのままで、下書きは振り分け窓口へ');
  // 前に登録してしまった案を採用しようとする
  await page.locator('#prop-prop_bad').getByRole('button', { name: '✓ 採用する' }).click();
  await notice.getByText('もう入っています').waitFor();
  await notice.getByRole('button', { name: '閉じる' }).last().click();
  ok(true, '案の採用：正式版にせず知らせる。同じ下書きは増やさない');
  // 比べる・まとめ直す
  await page.getByRole('button', { name: '⇄ 比べる・部分採用' }).click();
  ok((await page.getByLabel('比べる相手').locator('option').count()) === 3, '比べる・部分採用：下書きは選べない（正式版と案2つだけ）');
  await page.getByRole('button', { name: /まとめ直す$/ }).last().click();
  await page.getByLabel('まとめ直す本文').fill(draftOf(3));
  await page.getByRole('button', { name: '保存して正式版にする' }).click();
  await notice.waitFor();
  let eps = await rows('episodes');
  ok(eps[0].official['textname|3'] === 'ms_3' && (await rows('manuscripts')).length === 3, 'まとめ直す：正式版も版の数も変わらない');

  // もう下書きになっている正式版
  const n = (await rows('sources')).length;
  await open('/episodes/ep_x/p/1/textname');
  await page.getByText('下の「版の履歴」から、前の版に戻せます。').waitFor();
  eps = await rows('episodes');
  ok(eps[0].official['textname|1'] === 'ms_bad' && (await rows('sources')).length === n, '下書きになった正式版：知らせが出て、データは自動で変わらない');
  ok(await fits(), '知らせが画面からはみ出さない');
  await shot('official');
  await page.getByRole('button', { name: 'この下書きを振り分け窓口に写す' }).click();
  await notice.getByText(/振り分け窓口に/).first().waitFor();
  await notice.getByRole('button', { name: '閉じる' }).last().click();
  await page.getByRole('button', { name: /版の履歴/ }).click();
  await page.getByRole('button', { name: 'この版に戻す' }).click();
  await page.getByRole('button', { name: '戻す', exact: true }).click();
  await page.locator('.official').getByText('人物A「おはよう」').waitFor();
  ok((await page.locator('.draft-official').count()) === 0, '前の版に戻すと、知らせが消える');

  // 振り分け窓口でちがう種類を選ぶ
  await page.goto(BASE + '/inbox');
  await page.locator('.inbox-item').first().getByRole('button', { name: '振り分け先' }).click();
  await page.getByLabel('種類', { exact: true }).selectOption('textname');
  await page.locator('.modal').getByRole('radio', { name: '2ページ' }).click();
  await page.locator('.modal').getByRole('button', { name: '決める' }).click();
  await page.getByText('中身がコマ割りの下書きなので').waitFor();
  ok((await page.locator('.inbox-item').first().getByText('送れます', { exact: true }).count()) === 1, '「振り分け先」でテキストネームを選んでも、知らせて下書きのままにする');
  ok(errors.length === 0, `画面のエラーなし ${errors.join(' ')}`);
  await ctx.close();
}
try {
  await run(320, false);
  await run(1280, true);
} catch (e) {
  fail++;
  console.log('  ✗', e);
}
await browser.close();
await new Promise((r) => server.httpServer.close(r));
console.log(fail ? `\n${fail} 件失敗` : '\nすべて成功');
process.exit(fail ? 1 : 0);
