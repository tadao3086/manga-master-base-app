// 整合性チェック（テキストネーム）：振り分け窓口に届いた結果の、指摘ごとの判断・テキストネームへの反映・再チェックの材料
// 反映すると、ページごとに新しい版（理由＝整合性チェックを反映）が1つ増えて正式版になる。前の版は残る（戻せる）。
import { db, now } from './db';
import { addVersionInTx, slot } from './official';
import type { CheckReview, Episode, InboxItem, Manuscript, ProductionRequest, Work } from './types';
import { applyFixes, parseFindings, type CheckResult, type Finding, type RecheckLine } from '../lib/nameCheck';

const isCheck = (x: { origin?: string; kind?: string | null }) => x.origin === 'inbox' && x.kind === 'namecheck';

/** この話の整合性チェックの結果（新しい順。片付けたものは除く） */
export async function checkItemsOf(episodeId: string): Promise<InboxItem[]> {
  const all = (await (await db()).getAll('sources')) as InboxItem[];
  return all.filter((x) => isCheck(x) && x.episodeId === episodeId && x.status !== 'dismissed').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function checkRequestsOf(episodeId: string): Promise<ProductionRequest[]> {
  const all = (await (await db()).getAll('requests')) as ProductionRequest[];
  return all.filter((r) => r.purpose === 'namecheck' && r.episodeId === episodeId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** いまの各ページのテキストネームの正式版ID */
function textnameVersions(ep: Episode): Record<string, string> {
  const out: Record<string, string> = {};
  for (let p = 1; p <= ep.pageCount; p++) {
    const id = ep.official?.[slot('textname', p)];
    if (id) out[slot('textname', p)] = id;
  }
  return out;
}

/** 指摘がすべて判断済みで、採用したものが反映済みなら「終わり」 */
function isFinished(res: CheckResult, review: Record<string, CheckReview>): boolean {
  if (res.clean) return true;
  if (!res.findings.length) return false;
  return res.findings.every((f) => {
    const r = review[f.key];
    return !!r && (r.status === 'skip' || !!r.appliedAt);
  });
}

/** 終わったかを見直し、終わっていれば「チェック済み」にして振り分け窓口からも片付ける（資料として残す） */
function settle(item: InboxItem, res: CheckResult, ep: Episode | undefined, t: string): InboxItem {
  const review = item.checkReview ?? {};
  if (isFinished(res, review)) {
    return {
      ...item,
      checkDoneAt: item.checkDoneAt ?? t,
      checkVersions: ep ? textnameVersions(ep) : item.checkVersions,
      status: item.status === 'pending' ? 'archived' : item.status,
      updatedAt: t,
    };
  }
  return { ...item, checkDoneAt: null, status: item.status === 'archived' && item.checkDoneAt ? 'pending' : item.status, updatedAt: t };
}

export type CheckState =
  | { kind: 'none' }
  | { kind: 'requested'; requestId: string; sent: boolean }
  | { kind: 'result'; item: InboxItem; res: CheckResult; left: number }
  | { kind: 'done'; item: InboxItem; res: CheckResult; pages: number[]; changed: boolean };

/** 話の画面のカードに出す状態 */
export async function nameCheckState(ep: Episode): Promise<CheckState> {
  const [items, reqs] = await Promise.all([checkItemsOf(ep.id), checkRequestsOf(ep.id)]);
  const item = items[0];
  const req = reqs[0];
  if (req && (!item || req.createdAt > item.createdAt)) return { kind: 'requested', requestId: req.id, sent: req.status === 'sent' };
  if (!item) return { kind: 'none' };
  const res = parseFindings(item.body);
  const review = item.checkReview ?? {};
  if (item.checkDoneAt || res.clean) {
    // 終えたあとにテキストネームが変わったか（終えたときの版、無ければ依頼で見せた版と比べる）
    // （同じ版のまま手直しが続いた場合もあるので、版の更新日時も見る）
    let base = item.checkVersions;
    const r = reqs.find((x) => x.id === item.declared.requestId);
    if (!base && r?.refVersions.length) base = Object.fromEntries(r.refVersions.filter((v) => v.slot.startsWith('textname|')).map((v) => [v.slot, v.id]));
    const since = item.checkVersions ? item.checkDoneAt : (r?.sentAt ?? item.createdAt);
    const cur = textnameVersions(ep);
    let changed = !!base && Object.keys({ ...base, ...cur }).some((k) => base![k] !== cur[k]);
    if (!changed && base && since) {
      const mss = (await (await db()).getAllFromIndex('manuscripts', 'episodeId', ep.id)) as Manuscript[];
      const ids = new Set(Object.values(cur));
      changed = mss.some((m) => ids.has(m.id) && m.updatedAt > since);
    }
    return { kind: 'done', item, res, pages: item.checkPages ?? [], changed };
  }
  const left = res.findings.filter((f) => !review[f.key] || (review[f.key].status === 'adopt' && !review[f.key].appliedAt)).length;
  return { kind: 'result', item, res, left };
}

export interface CheckScreen {
  item: InboxItem;
  res: CheckResult;
  ep: Episode;
  work: Work | undefined;
  /** ページ → 一番新しい版の番号（正式版が無ければ null） */
  lastNo: Record<number, number | null>;
  /** 新しい依頼を作れるか（このあと新しい依頼が作られていれば、その依頼） */
  newerRequestId: string | null;
}

/** チェック結果の画面の材料（itemId が無ければ、その話の一番新しい結果） */
export async function loadCheckScreen(episodeId: string, itemId?: string): Promise<CheckScreen | null> {
  const d = await db();
  const ep = (await d.get('episodes', episodeId)) as Episode | undefined;
  if (!ep) return null;
  const items = await checkItemsOf(episodeId);
  let item = itemId ? ((await d.get('sources', itemId)) as InboxItem | undefined) : items[0];
  if (!item || !isCheck(item)) return null;
  const res = parseFindings(item.body);
  // 「食い違いなし」の返事は、開いた時点でチェック済みにする
  if (res.clean && !item.checkDoneAt) {
    item = settle(item, res, ep, now());
    await d.put('sources', item);
  }
  const work = (await d.get('works', ep.workId)) as Work | undefined;
  const mss = (await d.getAllFromIndex('manuscripts', 'episodeId', ep.id)) as Manuscript[];
  // ページごとの一番新しい版の番号（反映すると、その次の番号の版になる）
  const lastNo: Record<number, number | null> = {};
  for (let p = 1; p <= ep.pageCount; p++) lastNo[p] = ep.official?.[slot('textname', p)] ? 0 : null;
  for (const m of mss) if (m.kind === 'textname' && m.page && lastNo[m.page] !== null && lastNo[m.page] !== undefined) lastNo[m.page] = Math.max(lastNo[m.page]!, m.no);
  const reqs = await checkRequestsOf(episodeId);
  const newer = reqs.find((r) => r.createdAt > item!.createdAt);
  return { item, res, ep, work, lastNo, newerRequestId: newer?.id ?? null };
}

/** 指摘1件の判断を記録する（null で取り消し。反映済みのものは変えない） */
export async function saveCheckReview(itemId: string, key: string, review: CheckReview | null): Promise<InboxItem> {
  const d = await db();
  const tx = d.transaction(['sources', 'episodes'], 'readwrite');
  const cur = (await tx.objectStore('sources').get(itemId)) as InboxItem | undefined;
  if (!cur || !isCheck(cur)) {
    tx.abort();
    await tx.done.catch(() => {});
    throw new Error('チェック結果が見つかりません。');
  }
  const prev = cur.checkReview?.[key];
  if (prev?.appliedAt && prev.status === 'adopt') {
    tx.abort();
    await tx.done.catch(() => {});
    throw new Error('この指摘はもうテキストネームに反映しています。戻すときは、そのページの「前の版に戻す」を使ってください。');
  }
  const nextReview = { ...(cur.checkReview ?? {}) };
  if (review) nextReview[key] = review;
  else delete nextReview[key];
  const ep = cur.episodeId ? ((await tx.objectStore('episodes').get(cur.episodeId)) as Episode | undefined) : undefined;
  const next = settle({ ...cur, checkReview: nextReview }, parseFindings(cur.body), ep, now());
  await tx.objectStore('sources').put(next);
  await tx.done;
  return next;
}

/** 採用してまだ反映していない指摘（ページごと） */
export function pendingFixes(res: CheckResult, review: Record<string, CheckReview>): Map<number | null, Finding[]> {
  const out = new Map<number | null, Finding[]>();
  for (const f of res.findings) {
    const r = review[f.key];
    if (!r || r.status !== 'adopt' || r.appliedAt) continue;
    out.set(f.page, [...(out.get(f.page) ?? []), f]);
  }
  return out;
}

export interface ApplyResult {
  pages: { page: number; no: number }[]; // 新しい版になったページ
  manual: string[]; // 自動では置き換えられなかった指摘（手で直す）
}

/** 採用した指摘をテキストネームに反映する。ページごとに版は1つだけ増える */
export async function applyCheckFixes(itemId: string): Promise<ApplyResult> {
  const d = await db();
  const tx = d.transaction(['sources', 'episodes', 'manuscripts'], 'readwrite');
  const fail = async (msg: string): Promise<never> => {
    tx.abort();
    await tx.done.catch(() => {});
    throw new Error(msg);
  };
  const cur = (await tx.objectStore('sources').get(itemId)) as InboxItem | undefined;
  if (!cur || !isCheck(cur)) return fail('チェック結果が見つかりません。');
  if (!cur.episodeId) return fail('どの話のチェックか分かりません。振り分け窓口の「振り分け先」で話を決めてください。');
  let ep = (await tx.objectStore('episodes').get(cur.episodeId)) as Episode | undefined;
  if (!ep) return fail('話が見つかりません（削除された可能性があります）。');
  const res = parseFindings(cur.body);
  const review = { ...(cur.checkReview ?? {}) };
  const groups = pendingFixes(res, review);
  if (!groups.size) return fail('反映する指摘がありません。指摘の「採用」を押してから反映してください。');
  const t = now();
  const out: ApplyResult = { pages: [], manual: [] };
  for (const [page, list] of [...groups.entries()].sort((a, b) => (a[0] ?? 9999) - (b[0] ?? 9999))) {
    const msId = page ? ep.official?.[slot('textname', page)] : undefined;
    const ms = msId ? ((await tx.objectStore('manuscripts').get(msId)) as Manuscript | undefined) : undefined;
    const fixes = list.filter((f) => f.before.trim()).map((f) => ({ key: f.key, before: f.before, after: review[f.key].text ?? f.after }));
    const r = ms && page && page <= ep.pageCount ? applyFixes(ms.content, fixes) : { content: '', applied: [] as string[], missing: fixes.map((f) => f.key) };
    const manual = [...r.missing, ...list.filter((f) => !f.before.trim()).map((f) => f.key)];
    if (r.applied.length && page && r.content !== ms!.content) {
      const nos = list.filter((f) => r.applied.includes(f.key)).map((f) => f.no);
      const added = await addVersionInTx(tx, ep, 'textname', page, r.content, 'check', { proposalId: null, ai: `${cur.sourceAi}（指摘${nos.join('・')}）` });
      ep = added.ep;
      out.pages.push({ page, no: added.ms.no });
    }
    for (const k of r.applied) review[k] = { ...review[k], appliedAt: t };
    for (const k of manual) review[k] = { ...review[k], appliedAt: t, manual: true };
    out.manual.push(...manual);
  }
  const pages = [...new Set([...(cur.checkPages ?? []), ...out.pages.map((p) => p.page)])].sort((a, b) => a - b);
  // 終えた時刻は、新しい版を書いたあとで取る（同じ瞬間の書き込みを「チェック後の変更」と見ないため）
  const next = settle({ ...cur, checkReview: review, checkPages: pages }, res, ep, now());
  await tx.objectStore('sources').put(next);
  await tx.done;
  return out;
}

const RESULT_LABEL = (r: CheckReview | undefined): string => {
  if (!r) return '判断なし';
  if (r.status === 'adopt') return r.manual ? '採用（手で直す）' : r.appliedAt ? '採用して直した' : '採用（まだ反映していない）';
  return r.reason === 'intended' ? '見送り（わざと）' : r.reason === 'later' ? '見送り（後で直す）' : '見送り';
};

/** 次の依頼に入れる「わざとの所」と、前回の指摘と判断 */
export async function nameCheckPrefill(episodeId: string): Promise<{ intentional: string; recheck: RecheckLine[] }> {
  const [items, reqs] = await Promise.all([checkItemsOf(episodeId), checkRequestsOf(episodeId)]);
  const lines: string[] = [];
  const prevText = reqs[0]?.intentional?.trim();
  if (prevText) lines.push(...prevText.split('\n').map((l) => l.trim()).filter(Boolean));
  const item = items[0];
  const recheck: RecheckLine[] = [];
  if (item) {
    const res = parseFindings(item.body);
    const review = item.checkReview ?? {};
    for (const f of res.findings) {
      const label = [f.category, f.item].filter(Boolean).join('／');
      recheck.push({ place: f.place || '場所不明', label: label || '項目不明', problem: f.problem, result: RESULT_LABEL(review[f.key]) });
      if (review[f.key]?.status === 'skip' && review[f.key].reason === 'intended') {
        const l = `${f.place ? `${f.place}：` : ''}${f.problem}`;
        if (!lines.includes(l)) lines.push(l);
      }
    }
  }
  return { intentional: lines.join('\n'), recheck };
}
