// 振り分け窓口：届いたAIの出力を原文のまま保存し、振り分け先を決めて「検討中の案」として登録する。
// 自動で採用することはない（正式版は変わらない）。分からないもの・食い違うものは「確認待ち」のまま。
import { db, newId, now } from './db';
import type { Episode, InboxItem, InboxKind, ProductionRequest, Proposal, TrashItem, Work } from './types';
import { looksLikeRequestText, normKind, parseIncoming, resolveTarget, stripReplyHeaders, type Target } from '../lib/intake';
import { checkDraft, draftForPage, draftKey, draftPages, isDraftText } from '../lib/nameDraft';
import { STAGE_NAME, STAGE_OF, isCheckKind, parseFindings, type CheckKind } from '../lib/nameCheck';

/** コマ割りの下書き（設計メモ）は、中身の形もここで確かめておく */
function draftProblems(kind: InboxKind | null, body: string): string[] {
  if (kind !== 'namedraft' || !body.trim()) return [];
  return checkDraft(body).problems.map((x) => `設計メモ：${x}`);
}

async function targets() {
  const d = await db();
  const [works, episodes] = await Promise.all([d.getAll('works') as Promise<Work[]>, d.getAll('episodes') as Promise<Episode[]>]);
  return { works, episodes };
}

/** 整合性チェックの結果の題：「整合性チェック 第1話 指摘3件」 */
export function nameCheckTitle(epNo: number | null, body: string, kind: CheckKind = 'namecheck'): string {
  const r = parseFindings(body);
  const stage = kind === 'namecheck' ? '' : `（${STAGE_NAME[STAGE_OF[kind]]}）`;
  return `整合性チェック${stage}${epNo ? ` 第${epNo}話` : ''} ${r.clean ? '食い違いなし' : `指摘${r.findings.length}件`}`;
}

/** 制作依頼から、振り分け先の見出しの形（workId・episodeId・page・kind）を作る */
function requestTarget(r: ProductionRequest): Record<string, string> {
  const kind = r.purpose === 'free' || r.purpose === 'check' ? 'other' : r.purpose;
  const out: Record<string, string> = { workId: r.workId, kind, work: '', episode: '' };
  if (r.episodeId) out.episodeId = r.episodeId;
  out.page = kind === 'textname' || kind === 'imagename' || kind === 'namedraft' ? String(r.page ?? '') : '';
  return out;
}

/** 「3ページ目だけ」と頼んだ下書きは、返事の番号がちがっていても頼んだページにそろえる（原文は raw に残る） */
function fitDraft(kind: InboxKind | null, body: string, req: ProductionRequest | undefined): { body: string; problem?: string } {
  return kind === 'namedraft' && req?.purpose === 'namedraft' && req.page ? draftForPage(body, req.page) : { body };
}

/** 種類が「なし・ストーリー・テキストネーム・画像ネーム」でも、中身はコマ割りの下書きか（0.65.3） */
const hiddenDraft = (kind: InboxKind | null, body: string) => (kind === null || kind === 'story' || kind === 'textname' || kind === 'imagename') && isDraftText(body);

/** 振り分け先を決めて、本文と確認の点をそろえる。align なら、1ページだけの下書きの番号を、振り分け先のページにそろえる（原文は raw に残る） */
function place(declared: Record<string, string>, body: string, req: ProductionRequest | undefined, works: Work[], episodes: Episode[], align: boolean) {
  const target = resolveTarget(declared, works, episodes);
  let one = fitDraft(target.kind, body, req && req.episodeId === target.episodeId ? req : undefined);
  if (align && !one.problem && target.kind === 'namedraft' && target.page && draftPages(one.body)?.length === 1) one = draftForPage(one.body, target.page);
  return {
    target,
    body: one.body,
    problems: [...target.problems, ...(one.body.trim() ? [] : ['本文がありません']), ...(one.problem ? [`設計メモ：${one.problem}`] : []), ...draftProblems(target.kind, one.body)],
  };
}

/** 貼った画面の場所 */
export interface ScreenPlace {
  workId: string;
  episodeId: string;
  page: number | null;
}

/** 見出しに書かれていないところだけ、貼った画面のもので補う（見出しと食い違うときは見出しのまま） */
function fillFromScreen(declared: Record<string, string>, at: ScreenPlace, usePage: boolean, works: Work[], episodes: Episode[]): Record<string, string> {
  const out = { ...declared };
  if (!out.workId && !out.work && !out.episodeId) out.workId = at.workId;
  if (!out.episodeId && !out.episode && resolveTarget(out, works, episodes).workId === at.workId) out.episodeId = at.episodeId;
  if (usePage && at.page && !out.page && resolveTarget(out, works, episodes).episodeId === at.episodeId) out.page = String(at.page);
  return out;
}

/** AIの名前。書かれていない・見本のままなら undefined */
const writtenAi = (declared: Record<string, string>) => (declared.ai && !/^（/.test(declared.ai) ? declared.ai : undefined);

/** 題が書かれていないときの題：本文の最初の行 */
const autoTitle = (body: string) => (body.split('\n').find((l) => l.trim())?.trim().replace(/^#+\s*/, '') ?? '').slice(0, 40) || '（本文なし）';

/** 取り込む（何件でも）。原文はそのまま残す。at は、作品の画面に貼られた下書きの、いま開いている場所。single は、1件だと分かっている文（本文の中の見出しで分けない） */
export async function ingest(text: string, opts: { fileName?: string | null; ai?: string; single?: boolean; at?: ScreenPlace } = {}): Promise<InboxItem[]> {
  if (looksLikeRequestText(text))
    throw new Error('これはAIに送る「依頼文」です（「AIへの制作依頼」の「プロンプトをコピー」でコピーしたもの）。AIに貼って送り、返ってきた答えをコピーしてから取り込んでください。');
  const parsed = parseIncoming(text, opts.fileName, { single: opts.single });
  if (parsed.length === 0) throw new Error('中身が空でした。AIの答えをもう一度コピーしてから取り込んでください。');
  const { works, episodes } = await targets();
  const requests = (await (await db()).getAll('requests')) as ProductionRequest[];
  const { at } = opts;
  const drafts = parsed.filter((p) => isDraftText(p.body)).length;
  const items: InboxItem[] = parsed.map((p) => {
    // 制作依頼への返事（依頼IDつき）は、AIが書いた種類・話・ページより「依頼したときの中身」を正しいものとして振り分ける
    const req = p.declared.requestId ? requests.find((r) => r.id === p.declared.requestId) : undefined;
    const fromReq = req ? requestTarget(req) : null;
    let declared: Record<string, string> = fromReq ? { ...p.declared, ...fromReq } : p.declared;
    // 種類がちがっていても、中身がコマ割りの下書きなら、下書きとして振り分ける
    const kind = normKind(declared.kind);
    const hidden = at ? kind !== 'namedraft' && isDraftText(p.body) : hiddenDraft(kind, p.body);
    if (hidden) declared = { ...declared, kind: 'namedraft' };
    const fromScreen = !!at && normKind(declared.kind) === 'namedraft';
    // 画面のページを使うのは、1ページだけの下書きが1件のとき。話の全ページで頼んだ返事には使わない
    if (fromScreen) declared = fillFromScreen(declared, at, drafts === 1 && draftPages(p.body)?.length === 1 && req?.purpose !== 'namedraft', works, episodes);
    const { target: t, body, problems } = place(declared, p.body, req, works, episodes, hidden || fromScreen);
    const checkTitle = isCheckKind(t.kind) ? nameCheckTitle(episodes.find((e) => e.id === t.episodeId)?.number ?? null, p.body, t.kind) : '';
    return {
      id: newId('inbox'),
      origin: 'inbox',
      raw: p.raw,
      body,
      fileName: opts.fileName ?? null,
      sourceAi: writtenAi(p.declared) ?? (opts.ai?.trim() || '不明'),
      title: checkTitle || p.declared.title || autoTitle(p.body),
      ...(t.workId ? { workId: t.workId } : {}),
      ...(t.episodeId ? { episodeId: t.episodeId } : {}),
      page: t.page,
      kind: t.kind,
      how: t.how,
      problems,
      declared: p.declared,
      decisions: p.decisions,
      openQuestions: p.openQuestions,
      nextActions: p.nextActions,
      rejectedList: p.rejected,
      status: 'pending',
      filedProposalId: null,
      createdAt: now(),
      updatedAt: now(),
    };
  });
  const d = await db();
  const tx = d.transaction('sources', 'readwrite');
  for (const it of items) await tx.store.add(it);
  await tx.done;
  return items;
}

/** 自分の操作が必要な確認待ちか（決定事項まで登録し終えたメモは数えない） */
export function needsAction(x: { origin?: string; status?: string; kind?: string | null; decisionsFiledAt?: string | null }): boolean {
  return x.origin === 'inbox' && x.status === 'pending' && !(x.kind === 'other' && x.decisionsFiledAt);
}

/** 登録前のもので、中身がコマ割りの下書きなら、下書きとして見せる。保存してあるデータは変えない */
function showAsDraft(cur: InboxItem, works: Work[], episodes: Episode[], requests: ProductionRequest[]): InboxItem {
  const left = leftoverHeader(cur);
  const req = left.declared.requestId ? requests.find((r) => r.id === left.declared.requestId) : undefined;
  const written: Record<string, string> = { ...left.declared, ...(req ? requestTarget(req) : {}) };
  const chosen: Record<string, string> = { ...(cur.workId ? { workId: cur.workId } : {}), ...(cur.episodeId ? { episodeId: cur.episodeId } : {}), ...(cur.page ? { page: String(cur.page) } : {}) };
  const { target, body, problems } = place({ ...(cur.how === 'manual' ? chosen : written), kind: 'namedraft' }, left.body, req, works, episodes, true);
  return { ...cur, body, kind: 'namedraft', page: target.page, problems, workId: target.workId, episodeId: target.episodeId };
}

export async function listInbox(): Promise<InboxItem[]> {
  const d = await db();
  let all = ((await d.getAll('sources')) as InboxItem[]).filter((s) => s.origin === 'inbox');
  const hidden = (s: InboxItem) => s.status !== 'filed' && hiddenDraft(s.kind, s.body);
  if (all.some(hidden)) {
    const [{ works, episodes }, requests] = await Promise.all([targets(), d.getAll('requests') as Promise<ProductionRequest[]>]);
    all = all.map((s) => (hidden(s) ? showAsDraft(s, works, episodes, requests) : s));
  }
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** 作品の画面に貼られた文が、コマ割りの下書きか。中身で見分け、見出しに下書きと書いてあって設計メモとして読めるものも含める */
export function isDraftReply(text: string): boolean {
  return isDraftText(text) || parseIncoming(text).some((p) => normKind(p.declared.kind) === 'namedraft' && !!draftPages(p.body));
}

/** 下書きを振り分け窓口のどこに入れたか（画面の知らせ用） */
export interface DraftLanding {
  /** 「作品名 第1話 2ページ」。決まらなければ空 */
  where: string;
  /** 返事の見出しに合わせて、開いている画面とはちがう場所に入れた */
  moved: boolean;
  /** 下書きの中のページ番号を、このページにそろえた */
  renumbered: number | null;
  /** 確認が必要な点（なければ空） */
  problem: string;
  /** 同じ下書きがもう入っていた */
  already: boolean;
  /** いっしょに入れた、下書きではない返事の数 */
  others: number;
}

/** 作品の画面に貼られた・残っているコマ割りの下書きを、振り分け窓口に入れる。reuse なら、同じ下書きが確認待ちにあるときは増やさない */
export async function sendDraftToInbox(text: string, at: ScreenPlace, opts: { ai?: string; reuse?: boolean } = {}): Promise<DraftLanding> {
  const key = opts.reuse ? draftKey(text) : '';
  const same = opts.reuse
    ? (await listInbox()).find((x) => x.status === 'pending' && x.kind === 'namedraft' && x.episodeId === at.episodeId && (x.page === null || x.page === at.page) && draftKey(x.raw) === key)
    : undefined;
  const items = same ? [same] : await ingest(text, { ai: opts.ai, at });
  const drafts = items.filter((x) => x.kind === 'namedraft');
  const { works, episodes } = await targets();
  const pagesOf = (x: InboxItem) => draftPages(x.body) ?? (x.page ? [x.page] : []);
  const places = drafts.map((x) => {
    const w = works.find((v) => v.id === x.workId);
    const e = episodes.find((v) => v.id === x.episodeId);
    const pages = pagesOf(x);
    return w && e ? `${w.title} 第${e.number}話${pages.length ? ` ${pages.join('・')}ページ` : ''}` : '';
  });
  const first = drafts[0];
  const before = first ? draftPages(first.raw) : null;
  const after = first ? draftPages(first.body) : null;
  return {
    where: places.every(Boolean) ? [...new Set(places)].join('、') : '',
    moved: drafts.some((x) => x.episodeId !== at.episodeId || (at.page !== null && pagesOf(x).length > 0 && !pagesOf(x).includes(at.page))),
    renumbered: drafts.length === 1 && before?.length === 1 && after?.length === 1 && before[0] !== after[0] ? after[0] : null,
    problem: items.find((x) => x.problems.length && x.kind === 'namedraft')?.problems[0] ?? '',
    already: !!same,
    others: items.length - drafts.length,
  };
}

export async function pendingInboxCount(): Promise<number> {
  return (await listInbox()).filter((s) => s.status === 'pending').length;
}

/** 前の版で見出しを読めずに届いたもの：本文に残った見出しを除き、見出しが1つならその中身（依頼IDなど）も使う。原文（raw）は変えない */
function leftoverHeader(cur: InboxItem): { body: string; declared: Record<string, string> } {
  // 設計メモの JSON だけが届いて、本文が空のまま残っているもの
  if (!cur.body.trim() && draftPages(cur.raw)) return { body: cur.raw, declared: cur.declared };
  const body = stripReplyHeaders(cur.body);
  if (body === cur.body) return { body, declared: cur.declared };
  const heads = parseIncoming(cur.body).filter((p) => Object.keys(p.declared).length);
  return { body: body.trim(), declared: !Object.keys(cur.declared).length && heads.length === 1 ? heads[0].declared : cur.declared };
}

/** 振り分け先を手で決める。決めた内容でもう一度確かめ直す */
export async function setInboxTarget(id: string, t: { workId?: string; episodeId?: string; page: number | null; kind: InboxKind | null; ai?: string }): Promise<InboxItem> {
  const { works, episodes } = await targets();
  const declared: Record<string, string> = {};
  if (t.workId) declared.workId = t.workId;
  if (t.episodeId) declared.episodeId = t.episodeId;
  if (t.page) declared.page = String(t.page);
  if (t.kind) declared.kind = t.kind;
  const d = await db();
  const cur = (await d.get('sources', id)) as InboxItem | undefined;
  if (!cur) throw new Error('振り分け窓口にこの案が見つかりません（消したか、別の画面で動かしました）。振り分け窓口を開き直してください。');
  const left = leftoverHeader(cur);
  const req = left.declared.requestId ? ((await d.get('requests', left.declared.requestId)) as ProductionRequest | undefined) : undefined;
  // ちがう種類を選んでも、中身がコマ割りの下書きなら下書きのまま（画面で知らせる）
  const hidden = hiddenDraft(t.kind, left.body);
  if (hidden) declared.kind = 'namedraft';
  const placed = place(declared, left.body, req, works, episodes, hidden);
  const { body } = placed;
  const r: Target = placed.target;
  const title = isCheckKind(r.kind) ? nameCheckTitle(episodes.find((e) => e.id === r.episodeId)?.number ?? null, body, r.kind) : left.declared.title || autoTitle(left.body);
  const next: InboxItem = {
    ...cur,
    body,
    declared: left.declared,
    // 題が、読めなかった見出しの「⸻」などのままなら付け直す
    title: left.body !== cur.body && cur.title === autoTitle(cur.body) ? title : cur.title,
    workId: r.workId,
    episodeId: r.episodeId,
    page: r.page,
    kind: r.kind,
    how: 'manual',
    problems: placed.problems,
    sourceAi: t.ai?.trim() || (cur.sourceAi === '不明' && writtenAi(left.declared)) || cur.sourceAi,
    updatedAt: now(),
  };
  if (!next.workId) delete next.workId;
  if (!next.episodeId) delete next.episodeId;
  await d.put('sources', next);
  return next;
}

/** 案として登録（検討中）。確認待ちの点が残っていれば登録しない */
export async function fileInboxItem(id: string): Promise<InboxItem> {
  const d = await db();
  const pre = (await d.get('sources', id)) as InboxItem | undefined;
  if (!pre) throw new Error('振り分け窓口にこの案が見つかりません（消したか、別の画面で登録済みです）。振り分け窓口を開き直してください。');
  if (hiddenDraft(pre.kind, pre.body)) throw new Error('中身がコマ割りの下書きなので、案にはしません。振り分け窓口の「MANGA BLOCKINGへ送る」（または「ファイルで保存」）から使ってください。');
  if (pre.problems.length) throw new Error('確認が必要な点が残っています。この案の「振り分け先」を押して、作品・話・ページ・種類を選んでから登録してください。');
  if (!pre.episodeId || !pre.kind || pre.kind === 'other') throw new Error('振り分け先が決まっていません。この案の「振り分け先」を押して、作品・話・種類を選んでください。');
  if (isCheckKind(pre.kind)) throw new Error('整合性チェックの結果は案にはしません。「結果を見る」から、指摘ごとに採用・見送りを決めてください。');
  if (pre.kind === 'namedraft') throw new Error('コマ割りの下書きは案にはしません。振り分け窓口の「MANGA BLOCKINGへ送る」（または「ファイルで保存」）から使ってください。');
  const kind = pre.kind;
  const page = kind === 'story' ? null : pre.page;
  if (kind !== 'story' && page === null) throw new Error('ページが決まっていません。この案の「振り分け先」を押して、ページを選んでください。');
  if (kind !== 'imagename' && !pre.body.trim()) throw new Error('本文がありません。「全文を読む」で中身を確かめ、空なら🗑で消して、AIの答えをもう一度取り込んでください。');
  // 案の追加と「登録済み」の印は1回の処理で書く（途中で失敗したら両方とも残らない＝二重登録しない）
  const tx = d.transaction(['sources', 'works', 'episodes', 'candidates', 'requests', 'manuscripts'], 'readwrite');
  const cur = (await tx.objectStore('sources').get(id)) as InboxItem | undefined;
  const fail = async (msg: string): Promise<never> => {
    tx.abort();
    await tx.done.catch(() => {});
    throw new Error(msg);
  };
  if (!cur || cur.status !== 'pending') return fail('すでに片付いています。');
  const ep = (await tx.objectStore('episodes').get(pre.episodeId)) as Episode | undefined;
  if (!ep) return fail('振り分け先の話が見つかりません（削除された可能性があります）。振り分け先を決め直してください。');
  if (pre.workId && ep.workId !== pre.workId) return fail('振り分け先の作品と話が食い違っています。振り分け先を決め直してください。');
  if (!(await tx.objectStore('works').get(ep.workId))) return fail('振り分け先の作品が見つかりません（削除された可能性があります）。');
  if (page !== null && (page < 1 || page > ep.pageCount)) return fail(`${page}ページは、この話（全${ep.pageCount}ページ）にありません。`);
  // どの依頼への返事か・どの版を見て書いたか（このアプリにある正しいものだけ記録する）
  const reqId = cur.declared.requestId;
  const req = reqId ? ((await tx.objectStore('requests').get(reqId)) as { workId: string } | undefined) : undefined;
  const baseId = cur.declared.baseVersionId;
  const base = baseId ? ((await tx.objectStore('manuscripts').get(baseId)) as { episodeId: string } | undefined) : undefined;
  const t = now();
  const p: Proposal = {
    ...(req && req.workId === ep.workId ? { requestId: reqId } : {}),
    ...(base && base.episodeId === ep.id ? { baseVersionId: baseId } : {}),
    id: newId('prop'),
    workId: ep.workId,
    episodeId: ep.id,
    kind,
    page,
    ai: cur.sourceAi.trim() || '不明',
    content: cur.body,
    memo: `振り分け窓口から登録（${cur.fileName ?? '貼り付け'}）`,
    status: 'considering',
    createdAt: t,
    updatedAt: t,
  };
  await tx.objectStore('candidates').add(p);
  const next: InboxItem = { ...cur, status: 'filed', filedProposalId: p.id, updatedAt: t };
  await tx.objectStore('sources').put(next);
  await tx.done;
  return next;
}

/** 確認待ちの点がないものを、まとめて登録 */
export async function fileAllReady(): Promise<{ filed: number; left: number }> {
  const items = (await listInbox()).filter((s) => s.status === 'pending');
  let filed = 0;
  for (const it of items) {
    if (it.problems.length || !it.episodeId || !it.kind || it.kind === 'other' || it.kind === 'namedraft' || isCheckKind(it.kind)) continue;
    try {
      await fileInboxItem(it.id);
      filed++;
    } catch {
      // 登録できなかったもの（話が削除された等）は確認待ちのまま残す
    }
  }
  return { filed, left: items.length - filed };
}

export async function setInboxStatus(id: string, status: 'pending' | 'archived' | 'dismissed'): Promise<void> {
  const d = await db();
  const cur = (await d.get('sources', id)) as InboxItem | undefined;
  if (!cur) throw new Error('振り分け窓口にこの案が見つかりません（消したか、別の画面で動かしました）。振り分け窓口を開き直してください。');
  if (cur.status === 'filed') throw new Error('案として登録済みです。');
  await d.put('sources', { ...cur, status, updatedAt: now() });
}

export async function trashInboxItem(id: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(['sources', 'trash'], 'readwrite');
  const cur = (await tx.objectStore('sources').get(id)) as InboxItem | undefined;
  if (!cur) throw new Error('振り分け窓口にこの案が見つかりません（消したか、別の画面で動かしました）。振り分け窓口を開き直してください。');
  const item: TrashItem = { id, store: 'sources', label: `振り分け窓口「${cur.title}」`, deletedAt: now(), record: cur };
  await tx.objectStore('trash').put(item);
  await tx.objectStore('sources').delete(id);
  await tx.done;
}
