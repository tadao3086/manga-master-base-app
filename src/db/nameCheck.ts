// 整合性チェック（①テキストネーム・②画像ネーム・③完成原稿）：振り分け窓口に届いた結果の、指摘ごとの判断・反映・再チェックの材料
// 反映すると、直した資料（テキストネーム／画像ネームのプロンプト）のページごとに新しい版（理由＝整合性チェックを反映）が1つ増えて正式版になる。
// 前の版は残る（戻せる）。MANGA BLOCKINGの配置や絵そのものを直す指摘は、本人が手で直す（記録だけ残す）。
import { db, now } from './db';
import { addVersionInTx, slot } from './official';
import { isDraftText } from '../lib/nameDraft';
import type { CheckReview, Episode, InboxItem, Manuscript, ProductionRequest, Proposal, Work } from './types';
import type { StoredImage } from '../lib/storedImage';
import { FIX_TARGET_LABEL, applyFixes, isCheckKind, parseFindings, type CheckKind, type CheckResult, type Finding, type RecheckLine } from '../lib/nameCheck';

const isCheck = (x: { origin?: string; kind?: string | null }, kind?: CheckKind) => x.origin === 'inbox' && isCheckKind(x.kind) && (!kind || x.kind === kind);

/** この話の整合性チェックの結果（新しい順。片付けたものは除く） */
export async function checkItemsOf(episodeId: string, kind: CheckKind = 'namecheck'): Promise<InboxItem[]> {
  const all = (await (await db()).getAll('sources')) as InboxItem[];
  return all.filter((x) => isCheck(x, kind) && x.episodeId === episodeId && x.status !== 'dismissed').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function checkRequestsOf(episodeId: string, kind: CheckKind = 'namecheck'): Promise<ProductionRequest[]> {
  const all = (await (await db()).getAll('requests')) as ProductionRequest[];
  return all.filter((r) => r.purpose === kind && r.episodeId === episodeId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** チェックで見る資料（①はテキストネーム、②③はテキストネームと画像ネームのプロンプト） */
const watchKinds = (kind: CheckKind): ('textname' | 'imagename')[] => (kind === 'namecheck' ? ['textname'] : ['textname', 'imagename']);

/** いまの各ページの正式版ID（チェックで見る資料だけ） */
function textnameVersions(ep: Episode, kind: CheckKind = 'namecheck'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of watchKinds(kind))
    for (let p = 1; p <= ep.pageCount; p++) {
      const id = ep.official?.[slot(k, p)];
      if (id) out[slot(k, p)] = id;
    }
  return out;
}

/** 指摘を直す資料（①はいつもテキストネーム。②③で書いていなければ、テキストネーム→画像ネームの順に探す） */
export function fixKindOf(f: Finding, kind: CheckKind): 'textname' | 'imagename' | 'manual' | 'auto' {
  if (kind === 'namecheck') return 'textname';
  if (f.target === 'textname' || f.target === 'imagename') return f.target;
  if (f.target) return 'manual';
  return 'auto';
}

/** 「テキストネーム」「画像ネーム」「MANGA BLOCKING」など、指摘の直し先の名前（無ければ空） */
export function fixTargetLabel(f: Finding, kind: CheckKind): string {
  if (kind === 'namecheck') return '';
  return f.target ? FIX_TARGET_LABEL[f.target] : '';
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
      checkVersions: ep ? textnameVersions(ep, isCheckKind(item.kind) ? item.kind : 'namecheck') : item.checkVersions,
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
export async function nameCheckState(ep: Episode, kind: CheckKind = 'namecheck'): Promise<CheckState> {
  const [items, reqs] = await Promise.all([checkItemsOf(ep.id, kind), checkRequestsOf(ep.id, kind)]);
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
    const watch = watchKinds(kind);
    if (!base && r?.refVersions.length) base = Object.fromEntries(r.refVersions.filter((v) => watch.some((k) => v.slot.startsWith(`${k}|`))).map((v) => [v.slot, v.id]));
    const since = item.checkVersions ? item.checkDoneAt : (r?.sentAt ?? item.createdAt);
    const cur = textnameVersions(ep, kind);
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
  kind: CheckKind;
  /** ページ → 一番新しい版の番号（正式版が無ければ null）。テキストネーム */
  lastNo: Record<number, number | null>;
  /** 同じく画像ネームのプロンプト（②③） */
  lastImageNo: Record<number, number | null>;
  /** 新しい依頼を作れるか（このあと新しい依頼が作られていれば、その依頼） */
  newerRequestId: string | null;
}

/** チェック結果の画面の材料（itemId が無ければ、その話の一番新しい結果） */
export async function loadCheckScreen(episodeId: string, itemId?: string, kind: CheckKind = 'namecheck'): Promise<CheckScreen | null> {
  const d = await db();
  const ep = (await d.get('episodes', episodeId)) as Episode | undefined;
  if (!ep) return null;
  const items = await checkItemsOf(episodeId, kind);
  let item = itemId ? ((await d.get('sources', itemId)) as InboxItem | undefined) : items[0];
  if (!item || !isCheck(item)) return null;
  const itemKind = item.kind as CheckKind;
  const res = parseFindings(item.body);
  // 「食い違いなし」の返事は、開いた時点でチェック済みにする
  if (res.clean && !item.checkDoneAt) {
    item = settle(item, res, ep, now());
    await d.put('sources', item);
  }
  const work = (await d.get('works', ep.workId)) as Work | undefined;
  const mss = (await d.getAllFromIndex('manuscripts', 'episodeId', ep.id)) as Manuscript[];
  // ページごとの一番新しい版の番号（反映すると、その次の番号の版になる）
  const lastOf = (k: 'textname' | 'imagename') => {
    const out: Record<number, number | null> = {};
    for (let p = 1; p <= ep.pageCount; p++) out[p] = ep.official?.[slot(k, p)] ? 0 : null;
    for (const m of mss) if (m.kind === k && m.page && out[m.page] !== null && out[m.page] !== undefined) out[m.page] = Math.max(out[m.page]!, m.no);
    return out;
  };
  const reqs = await checkRequestsOf(episodeId, itemKind);
  const newer = reqs.find((r) => r.createdAt > item!.createdAt);
  return { item, res, ep, work, kind: itemKind, lastNo: lastOf('textname'), lastImageNo: lastOf('imagename'), newerRequestId: newer?.id ?? null };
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
  pages: { page: number; no: number }[]; // テキストネームが新しい版になったページ
  imagePages: { page: number; no: number }[]; // 画像ネームのプロンプトが新しい版になったページ（②③）
  manual: string[]; // 自動では置き換えられなかった指摘（手で直す）
}

/** 採用した指摘を、テキストネーム（②③では画像ネームのプロンプトも）に反映する。資料・ページごとに版は1つだけ増える */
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
  const kind = cur.kind as CheckKind;
  if (!cur.episodeId) return fail('どの話のチェックか分かりません。振り分け窓口の「振り分け先」で話を決めてください。');
  let ep = (await tx.objectStore('episodes').get(cur.episodeId)) as Episode | undefined;
  if (!ep) return fail('話が見つかりません（削除された可能性があります）。');
  const res = parseFindings(cur.body);
  const review = { ...(cur.checkReview ?? {}) };
  const groups = pendingFixes(res, review);
  if (!groups.size) return fail('反映する指摘がありません。指摘の「採用」を押してから反映してください。');
  const t = now();
  const out: ApplyResult = { pages: [], imagePages: [], manual: [] };
  for (const [page, list] of [...groups.entries()].sort((a, b) => (a[0] ?? 9999) - (b[0] ?? 9999))) {
    // そのページのいまの正式版（テキストネーム・画像ネームのプロンプト）
    const docs: Record<'textname' | 'imagename', { ms: Manuscript | undefined; content: string; applied: Finding[] }> = {
      textname: { ms: undefined, content: '', applied: [] },
      imagename: { ms: undefined, content: '', applied: [] },
    };
    if (page && page <= ep.pageCount)
      for (const k of ['textname', 'imagename'] as const) {
        const msId = ep.official?.[slot(k, page)];
        const ms = msId ? ((await tx.objectStore('manuscripts').get(msId)) as Manuscript | undefined) : undefined;
        docs[k] = { ms, content: ms?.content ?? '', applied: [] };
      }
    const applied: string[] = [];
    const manual: string[] = [];
    for (const f of list) {
      const fk = fixKindOf(f, kind);
      const tries = fk === 'auto' ? (['textname', 'imagename'] as const) : fk === 'manual' ? [] : [fk];
      let done = false;
      if (f.before.trim())
        for (const k of tries) {
          const doc = docs[k];
          if (!doc.ms) continue;
          const r = applyFixes(doc.content, [{ key: f.key, before: f.before, after: review[f.key].text ?? f.after }]);
          if (r.applied.length && !isDraftText(r.content)) {
            doc.content = r.content;
            doc.applied.push(f);
            done = true;
            break;
          }
        }
      (done ? applied : manual).push(f.key);
    }
    for (const k of ['textname', 'imagename'] as const) {
      const doc = docs[k];
      if (!doc.applied.length || !doc.ms || !page || doc.content === doc.ms.content) continue;
      const nos = doc.applied.map((f) => f.no);
      const added = await addVersionInTx(tx, ep, k, page, doc.content, 'check', { proposalId: null, ai: `${cur.sourceAi}（指摘${nos.join('・')}）` });
      ep = added.ep;
      (k === 'textname' ? out.pages : out.imagePages).push({ page, no: added.ms.no });
    }
    for (const k of applied) review[k] = { ...review[k], appliedAt: t };
    for (const k of manual) review[k] = { ...review[k], appliedAt: t, manual: true };
    out.manual.push(...manual);
  }
  const pages = [...new Set([...(cur.checkPages ?? []), ...out.pages.map((p) => p.page), ...out.imagePages.map((p) => p.page)])].sort((a, b) => a - b);
  // 終えた時刻は、新しい版を書いたあとで取る（同じ瞬間の書き込みを「チェック後の変更」と見ないため）
  const next = settle({ ...cur, checkReview: review, checkPages: pages }, res, ep, now());
  await tx.objectStore('sources').put(next);
  await tx.done;
  return out;
}

/** 文章では直せない指摘（MANGA BLOCKINGの配置・絵）を、手で直したと記録する */
export async function markHandFixed(itemId: string, key: string): Promise<InboxItem> {
  return saveCheckReview(itemId, key, { status: 'adopt', appliedAt: now(), manual: true });
}

const RESULT_LABEL = (r: CheckReview | undefined): string => {
  if (!r) return '判断なし';
  if (r.status === 'adopt') return r.manual ? '採用（手で直す）' : r.appliedAt ? '採用して直した' : '採用（まだ反映していない）';
  return r.reason === 'intended' ? '見送り（わざと）' : r.reason === 'later' ? '見送り（後で直す）' : '見送り';
};

/** 次の依頼に入れる「わざとの所」と、前回の指摘と判断 */
export async function nameCheckPrefill(episodeId: string, kind: CheckKind = 'namecheck'): Promise<{ intentional: string; recheck: RecheckLine[] }> {
  const [items, reqs] = await Promise.all([checkItemsOf(episodeId, kind), checkRequestsOf(episodeId, kind)]);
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

export interface CheckImage {
  page: number;
  image: StoredImage;
  from: string; // どこの絵か（「正式版の画像ネーム」など、画面の説明用）
}

/**
 * ②③のチェックでClaudeに添える絵（1ページ1枚）。端末の中から集めるだけで、どこにも送らない。
 * ②画像ネーム：正式版の画像ネームの元になった案の絵（無ければ、そのページの新しい順で絵のある画像ネームの案）。
 * ③完成原稿：採用した完成原稿（無ければ、そのページの一番新しい完成原稿。見送った案は使わない）。
 */
export async function checkImagesOf(episodeId: string, kind: 'imagecheck' | 'artcheck'): Promise<{ images: CheckImage[]; missing: number[] }> {
  const d = await db();
  const ep = (await d.get('episodes', episodeId)) as Episode | undefined;
  if (!ep) throw new Error('話が見つかりません。');
  const props = (await d.getAllFromIndex('candidates', 'episodeId', episodeId)) as Proposal[];
  const mss = (await d.getAllFromIndex('manuscripts', 'episodeId', episodeId)) as Manuscript[];
  const withImage = (p: Proposal | undefined): p is Proposal & { image: StoredImage } => !!p && !!p.image && !p.imageLost;
  const newest = (a: Proposal, b: Proposal) => b.createdAt.localeCompare(a.createdAt);
  const images: CheckImage[] = [];
  const missing: number[] = [];
  for (let page = 1; page <= ep.pageCount; page++) {
    let hit: { p: Proposal & { image: StoredImage }; from: string } | null = null;
    if (kind === 'imagecheck') {
      // 正式版から古い版へさかのぼり、絵のある案を探す（チェックの反映で作った版は案を持たない）
      const offId = ep.official?.[slot('imagename', page)];
      const off = offId ? mss.find((m) => m.id === offId) : undefined;
      const versions = mss.filter((m) => m.kind === 'imagename' && m.page === page && (!off || m.no <= off.no)).sort((a, b) => b.no - a.no);
      for (const m of versions) {
        const p = props.find((x) => x.id === m.sourceProposalId);
        if (withImage(p)) {
          hit = { p, from: '正式版の画像ネーム' };
          break;
        }
      }
      if (!hit) {
        const p = props.filter((x) => x.kind === 'imagename' && x.page === page && x.status !== 'rejected').sort(newest).find(withImage);
        if (p && withImage(p)) hit = { p, from: '画像ネームの案（まだ正式版ではない）' };
      }
    } else {
      const arts = props.filter((x) => x.kind === 'finalart' && x.page === page && x.status !== 'rejected').sort(newest);
      const p = arts.find((x) => x.status === 'adopted' && withImage(x)) ?? arts.find(withImage);
      if (p && withImage(p)) hit = { p, from: p.status === 'adopted' ? '採用した完成原稿' : '完成原稿（まだ採用していない）' };
    }
    if (hit) images.push({ page, image: hit.p.image, from: hit.from });
    else missing.push(page);
  }
  return { images, missing };
}
