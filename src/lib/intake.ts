// AIの出力の読み取り（共通形式）。画面やデータベースに依存しない、純粋な処理だけ。
//
// 共通形式（仕様書「AI連携と共通形式」）：先頭に --- で囲んだ見出しを付ける。1つの文に何件でも続けて書ける。
//   ---
//   schemaVersion: 1
//   workId: work_xxx        （または 作品: 作品名）
//   episodeId: ep_xxx       （または 話: 3）
//   page: 5                 （テキストネーム・画像ネームのとき）
//   kind: textname          （story / textname / imagename / other。日本語でも可）
//   sourceAI: Claude
//   ---
//   本文…
// 画面からコピーして --- が「⸻」や長い横線に変わったもの、閉じの線や改行が消えたものも読む（readLooseHeader）。
// JSON の場合は {…} か [{…}, …] で、同じ名前の項目と content（本文）を入れる。
import type { InboxKind } from '../db/types';

export interface ParsedItem {
  raw: string;
  body: string;
  declared: Record<string, string>;
  decisions: string[];
  openQuestions: string[];
  nextActions: string[];
  rejected: string[];
}

/** 見出しの名前をそろえる（日本語・別名も受け付ける） */
const KEY_ALIAS: Record<string, string> = {
  schemaversion: 'schemaVersion',
  workid: 'workId',
  作品id: 'workId',
  work: 'work',
  worktitle: 'work',
  作品: 'work',
  作品名: 'work',
  episodeid: 'episodeId',
  話id: 'episodeId',
  episode: 'episode',
  episodenumber: 'episode',
  話: 'episode',
  話数: 'episode',
  page: 'page',
  ページ: 'page',
  kind: 'kind',
  種類: 'kind',
  sourceai: 'ai',
  ai: 'ai',
  依頼先: 'ai',
  title: 'title',
  タイトル: 'title',
  baseversionid: 'baseVersionId',
  参照版: 'baseVersionId',
  createdat: 'createdAt',
  requestid: 'requestId',
  依頼id: 'requestId',
};

export function normKey(k: string): string | null {
  return KEY_ALIAS[k.trim().toLowerCase().replace(/[\s_-]/g, '')] ?? null;
}

const KIND_ALIAS: [RegExp, InboxKind][] = [
  [/^(story|ストーリー|脚本|プロット|あらすじ)$/i, 'story'],
  [/^(textname|text[\s_-]?name|テキストネーム|ネーム)$/i, 'textname'],
  [/^(imagename|image[\s_-]?name|画像ネーム|画像生成|プロンプト|画像プロンプト)$/i, 'imagename'],
  [/^(other|memo|メモ|議論|資料|その他)$/i, 'other'],
  [/^(namedraft|name[\s_-]?draft|画像ネームの下書き(?:（1話分）)?|コマ割りの下書き(?:（棒人間で編集できます）)?|ネームの下書き|下書き)$/i, 'namedraft'],
  [/^(namecheck|name[\s_-]?check|整合性チェック|整合性チェック[（(]テキストネーム[)）])$/i, 'namecheck'],
  [/^(imagecheck|image[\s_-]?check|整合性チェック[（(]画像ネーム[)）])$/i, 'imagecheck'],
  [/^(artcheck|art[\s_-]?check|整合性チェック[（(]完成原稿[)）])$/i, 'artcheck'],
];

export function normKind(v: string | undefined): InboxKind | null {
  if (!v) return null;
  const t = v.trim();
  for (const [re, k] of KIND_ALIAS) if (re.test(t)) return k;
  return null;
}

/** 「第3話」「3」「３」→ 3。数でなければ null */
export function toNumber(v: string | undefined): number | null {
  if (v === undefined) return null;
  const h = v.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/^第|[話pPページ\s]/g, '');
  return /^\d+$/.test(h) ? Number(h) : null;
}

/** 話の数を読む。「1」「第1話」に加えて、「第1話テスト」「第1話 はじまり」のように話のタイトルが続く書き方も、先頭の「第1話」から読む */
export function episodeNumber(v: string | undefined): number | null {
  const n = toNumber(v);
  if (n !== null || v === undefined) return n;
  const h = v.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).trim();
  const m = h.match(/^第?\s*(\d+)\s*話/);
  return m ? Number(m[1]) : null;
}

/** 本文の中の「## 決定事項」「## 未決」「## 次の作業」の箇条書きを拾う（本文はそのまま残す） */
function pickLists(body: string) {
  const out = { decisions: [] as string[], openQuestions: [] as string[], nextActions: [] as string[], rejected: [] as string[] };
  let cur: keyof typeof out | null = null;
  for (const line of body.split('\n')) {
    const h = line.match(/^#{1,4}\s*(.+?)\s*$/);
    if (h) {
      const t = h[1];
      cur = /不採用|やめた|却下/.test(t) ? 'rejected' : /決定/.test(t) ? 'decisions' : /未決|論点|疑問|確認/.test(t) ? 'openQuestions' : /次の(作業|一手|アクション)|TODO|やること/i.test(t) ? 'nextActions' : null;
      continue;
    }
    const li = line.match(/^\s*(?:[-*・]|\d+[.)])\s+(.+)$/);
    if (cur && li) out[cur].push(li[1].trim());
  }
  return out;
}

const HEADER_LINE = /^\s*([^:：\n]{1,30})\s*[:：]\s*(.*)$/;

// ---------- 見出しを読む（取り込みと、本文に残った見出しの取り除きで、同じものを使う） ----------
// ChatGPT などの画面からコピーすると、--- が「⸻」や長い横線に変わったり、閉じの線や改行が消えたりする。
// 線の種類には頼らず、アプリが付ける番号の項目（schemaVersion・requestId・workId）があるかで見出しを見分ける。
const DASH = '[-‐‑‒–—―−─━－⸺⸻]';
const RULE_LINE = new RegExp(`^\\s*(?:[—―─━⸺⸻]|${DASH}(?:[ \\t]*${DASH})+|[*_]{3,})\\s*$`);
/** 線と最初の項目が同じ行（「⸻ schemaVersion: 1」） */
const RULE_JOINED = new RegExp(`^\\s*${DASH}+\\s*(\\S.*)$`);
/** 最後の項目と閉じの線が同じ行（「sourceAI: ChatGPT ⸻」）。線の後ろに本文が続くこともある */
const RULE_TAIL = new RegExp(`^(.*?)(?:\\s*[⸺⸻]+|\\s+${DASH}+)(?:\\s+(.*))?$`);
const ID_KEYS = ['schemaVersion', 'requestId', 'workId'];
/** アプリの見出しにしか出ない書き方の項目。「話」「タイトル」などは本文にも出るので入れない */
const STRONG_KEY = /^(schemaVersion|requestId|workId|episodeId|page|kind|baseVersionId|createdAt|sourceAI)$/i;
const KEY_TOKEN = /(?:^|\s)(schemaVersion|requestId|依頼ID|workId|作品ID|作品名|作品|episodeId|話ID|話数|話|page|ページ|kind|種類|baseVersionId|参照版|createdAt|sourceAI|依頼先|title|タイトル)\s*[:：]\s*/gi;

interface Pair {
  key: string;
  value: string;
  strong: boolean;
}
interface HeaderLine {
  pairs: Pair[];
  /** 同じ行に続いていた本文 */
  rest: string;
  /** 同じ行に閉じの線があった */
  closed: boolean;
}
interface Header {
  declared: Record<string, string>;
  known: number;
  rest: string;
  /** 見出しの次の行の番号 */
  next: number;
}

const isStrong = (name: string, value: string) => STRONG_KEY.test(name.trim()) && (!/^page$/i.test(name.trim()) || toNumber(value) !== null);

/** 1行につぶれた見出しの、最後の項目の値と、その後ろに続く本文を分ける */
function splitLastValue(key: string, v: string): { value: string; rest: string; closed: boolean } {
  const tail = v.match(RULE_TAIL);
  if (tail) return { value: tail[1].trim(), rest: (tail[2] ?? '').trim(), closed: true };
  let value = v;
  if (key === 'ai') value = v.match(/^(?:[A-Za-z0-9.()_+/-]+(?:\s+[A-Za-z0-9.()_+/-]+)*(?=\s|$)|\S+)/)?.[0] ?? v;
  else if (key === 'kind' && !normKind(v) && normKind(v.split(/\s/)[0])) value = v.split(/\s/)[0];
  return { value, rest: v.slice(value.length).trim(), closed: false };
}

/** 見出しの1行を読む。知っている項目で始まらなければ null。1行に何項目もつぶれていれば、項目ごとに分ける（split が false なら分けない） */
function readHeaderLine(line: string, split = true): HeaderLine | null {
  const s = line.replace(/^\s*#{1,6}\s+/, '').trim();
  const m = s.match(HEADER_LINE);
  const first = m && normKey(m[1]);
  if (!first) return null;
  const used = new Set<string>();
  const tokens = [...s.matchAll(KEY_TOKEN)].filter((t) => {
    const k = normKey(t[1])!;
    return !used.has(k) && !!used.add(k);
  });
  // ふつうの行（1項目）。作品名などに「話：」が入っていても、そこでは分けない
  if (!split || tokens.length < 2 || tokens[0].index !== 0 || !tokens.slice(1).some((t) => STRONG_KEY.test(t[1]))) {
    const value = m![2].trim();
    const strong = isStrong(m![1], value.split(/\s/)[0]);
    const tail = strong ? value.match(RULE_TAIL) : null;
    if (tail) return { pairs: [{ key: first, value: tail[1].trim(), strong }], rest: (tail[2] ?? '').trim(), closed: true };
    return { pairs: [{ key: first, value, strong: isStrong(m![1], value) }], rest: '', closed: false };
  }
  let last = { value: '', rest: '', closed: false };
  const pairs = tokens.map((t, i) => {
    const key = normKey(t[1])!;
    const raw = s.slice(t.index! + t[0].length, tokens[i + 1]?.index).trim();
    if (i === tokens.length - 1) last = splitLastValue(key, raw);
    const value = i === tokens.length - 1 ? last.value : raw;
    return { key, value, strong: isStrong(t[1], value) };
  });
  return { pairs, rest: last.rest, closed: last.closed };
}

/** この線のすぐ下から、次の見出しが始まるか（始まるなら、閉じの線ではない） */
function opensHeader(lines: string[], i: number): boolean {
  let j = i + 1;
  while (j < lines.length && !lines[j].trim()) j++;
  return j < lines.length && ID_KEYS.includes(readHeaderLine(lines[j])?.pairs[0].key ?? '');
}

/** 「---」で囲んだ見出し（もとからの形）。閉じの --- までがすべて「項目: 値」で、分かる項目が min 個以上あるもの */
function readFencedHeader(lines: string[], i: number, min: number): Header | null {
  if (lines[i].trim() !== '---') return null;
  const declared: Record<string, string> = {};
  let known = 0;
  let hasId = false;
  let blankAfterAi = false;
  let j = i + 1;
  // 中身が schemaVersion で始まる1行だけなら、1行につぶれた見出し
  const crushed = /^\s*schemaVersion\s*[:：]/i.test(lines[i + 1] ?? '') && lines[i + 2]?.trim() === '---';
  for (; j < lines.length && lines[j].trim() !== '---'; j++) {
    if (!lines[j].trim()) {
      blankAfterAi ||= !!declared.ai;
      continue;
    }
    if (!HEADER_LINE.test(lines[j])) return null;
    const h = readHeaderLine(lines[j], crushed);
    if (!h) {
      if (hasId && blankAfterAi) return null; // sourceAI と空の行の後の「セリフ：…」は本文。閉じの線が無く、本文の --- だった
      continue;
    }
    if (h.rest || h.closed) return null;
    for (const p of h.pairs) {
      known++;
      if (ID_KEYS.includes(p.key)) hasId = true;
      if (p.value) declared[p.key] = p.value;
    }
  }
  if (j >= lines.length || known < min) return null;
  return { declared, known, rest: '', next: j + 1 };
}

/** 線の形が変わった見出し。閉じの線が無い・線の前後に空の行がある・線と項目が同じ行・1行につぶれた形も読む。
 * 本文の「話：3」「タイトル：…」を巻きこまないよう、取るのは分かる項目だけで、同じ項目が2度目に出たらそこからは本文 */
function readLooseHeader(lines: string[], i: number): Header | null {
  let j = i;
  let firstLine = lines[i];
  let ruled = true;
  if (RULE_LINE.test(lines[i])) {
    j = i + 1;
    while (j < lines.length && !lines[j].trim()) j++;
    if (j >= lines.length) return null;
    firstLine = lines[j];
  } else {
    const joined = lines[i].match(RULE_JOINED);
    if (joined) firstLine = joined[1];
    else {
      // 始まりの線まで消えた形。段落の先頭が schemaVersion のときだけ
      if (!/^\s*(?:#{1,6}\s+)?schemaVersion\s*[:：]/i.test(lines[i]) || (i > 0 && lines[i - 1].trim() && !/^\s*```/.test(lines[i - 1]))) return null;
      ruled = false;
    }
  }
  const taken: HeaderLine[] = [];
  const seen = new Set<string>();
  const read = (k: number): HeaderLine | null => {
    const line = k === j ? firstLine : lines[k];
    for (const split of [true, false]) {
      const h = readHeaderLine(line, split);
      if (h && !h.pairs.some((p) => seen.has(p.key))) return h;
    }
    return null;
  };
  const take = (h: HeaderLine) => {
    taken.push(h);
    for (const p of h.pairs) seen.add(p.key);
  };
  const last = () => taken[taken.length - 1];
  const done = () => !!last() && (last().closed || !!last().rest);
  // まず、続いている行を取る
  let end = j;
  while (end < lines.length && !done()) {
    const h = read(end);
    if (!h) break;
    take(h);
    end++;
  }
  if (!taken.length) return null;
  if (!done()) {
    if (!(end < lines.length && RULE_LINE.test(lines[end]))) {
      // 閉じの線が無いとき：見出しの最後（sourceAI）より後の「タイトル：…」などは本文
      const ai = taken.findIndex((h) => h.pairs.some((p) => p.key === 'ai'));
      while (ai >= 0 && taken.length - 1 > ai && !last().pairs.some((p) => p.strong)) {
        for (const p of taken.pop()!.pairs) seen.delete(p.key);
        end--;
      }
    }
    // 空の行や知らない項目をはさんで見出しが続いているときは、アプリの見出しにしか出ない項目があるところまで
    let wait: HeaderLine[] = [];
    let blank = false;
    for (let k = end; k < lines.length && !done() && !RULE_LINE.test(lines[k]); k++) {
      if (!lines[k].trim()) {
        blank = true;
        continue;
      }
      const h = read(k);
      if (!h) {
        if (blank || seen.has('ai') || readHeaderLine(lines[k]) || !HEADER_LINE.test(lines[k])) break;
        continue;
      }
      if (h.pairs.some((p) => wait.some((w) => w.pairs.some((q) => q.key === p.key)))) break;
      wait.push(h);
      if (h.pairs.some((p) => p.strong)) {
        wait.forEach(take);
        wait = [];
        end = k + 1;
      } else if (seen.has('ai')) break;
    }
  }
  if (seen.size < 2 || !ID_KEYS.some((k) => seen.has(k))) return null;
  if (!ruled && (seen.size < 3 || !(seen.has('requestId') || seen.has('workId')))) return null;
  if (!done()) {
    let k = end;
    while (k < lines.length && !lines[k].trim()) k++;
    if (k < lines.length && RULE_LINE.test(lines[k]) && !opensHeader(lines, k)) end = k + 1; // 閉じの線
  }
  const declared: Record<string, string> = {};
  for (const h of taken) for (const p of h.pairs) if (p.value) declared[p.key] = p.value;
  return { declared, known: seen.size, rest: last().rest, next: end };
}

/** i 行目から始まる見出しを読む（見出しでなければ null） */
function readHeader(lines: string[], i: number, min = 1): Header | null {
  return readFencedHeader(lines, i, min) ?? readLooseHeader(lines, i);
}

/** 文（またはファイル）から、届いたものを1件以上取り出す。single のときは、最初の見出しだけを読み、残りは全部その本文にする */
export function parseIncoming(text: string, fileName?: string | null, opts: { single?: boolean } = {}): ParsedItem[] {
  const src = text.replace(/\r\n?/g, '\n').replace(/^﻿/, '');
  const trimmed = src.trim();
  if (!trimmed) return [];
  if ((fileName && /\.json$/i.test(fileName)) || /^[[{]/.test(trimmed)) {
    const json = tryJson(trimmed);
    if (json) return json;
  }
  // 見出しごとに分ける
  const lines = src.split('\n');
  const heads: (Header & { start: number })[] = [];
  for (let i = 0; i < lines.length; i++) {
    const h = readHeader(lines, i);
    if (!h) continue;
    heads.push({ ...h, start: i });
    if (opts.single) break;
    i = h.next - 1;
  }
  if (heads.length === 0) return [makeItem(trimmed, trimmed, {})];
  const items: ParsedItem[] = [];
  // 最初の見出しより前に文があれば、それも1件（振り分け先なし）として残す
  const before = lines.slice(0, heads[0].start).join('\n').trim();
  const fenced = /^```[\w-]*$/.test(before); // 返事の全体が ``` で囲まれていた
  if (before && !fenced) items.push(makeItem(before, before, {}));
  heads.forEach((h, k) => {
    const end = heads[k + 1]?.start ?? lines.length;
    const raw = lines.slice(k === 0 && fenced ? 0 : h.start, end).join('\n').trim();
    let body = [...(h.rest ? [h.rest] : []), ...lines.slice(h.next, end)].join('\n').trim();
    if (fenced && k === heads.length - 1 && (body.match(/^```/gm)?.length ?? 0) % 2) body = body.replace(/\n?```$/, '').trim();
    items.push(makeItem(raw, body, h.declared));
  });
  return items;
}

function makeItem(raw: string, body: string, declared: Record<string, string>): ParsedItem {
  return { raw, body, declared, ...pickLists(body) };
}

function tryJson(text: string): ParsedItem[] | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  const list = Array.isArray(v) ? v : v && typeof v === 'object' && Array.isArray((v as { items?: unknown }).items) ? (v as { items: unknown[] }).items : [v];
  const out: ParsedItem[] = [];
  for (const o of list) {
    if (!o || typeof o !== 'object') continue;
    const r = o as Record<string, unknown>;
    const declared: Record<string, string> = {};
    for (const [k, val] of Object.entries(r)) {
      const key = normKey(k);
      if (key && (typeof val === 'string' || typeof val === 'number') && String(val).trim()) declared[key] = String(val).trim();
    }
    // コマ割りの下書き（設計メモ）の JSON だけが届いたときは、その JSON が本文
    const draft = r.format === 'mmb-name-draft' && Array.isArray(r.pages) ? JSON.stringify(o, null, 2) : '';
    const content = r.content ?? r.body ?? r.text ?? r.本文 ?? draft;
    const inner = content && typeof content === 'object' && (content as { format?: unknown }).format === 'mmb-name-draft'; // 本文が文字ではなく JSON のまま入っていた
    const body = (inner ? JSON.stringify(content, null, 2) : String(content)).trim();
    const arr = (x: unknown) => (Array.isArray(x) ? x.map((y) => String(y).trim()).filter(Boolean) : []);
    const lists = pickLists(body);
    out.push({
      raw: JSON.stringify(o, null, 2),
      body,
      declared,
      decisions: arr(r.decisions).length ? arr(r.decisions) : lists.decisions,
      openQuestions: arr(r.openQuestions).length ? arr(r.openQuestions) : lists.openQuestions,
      nextActions: arr(r.nextActions).length ? arr(r.nextActions) : lists.nextActions,
      rejected: arr(r.rejected).length ? arr(r.rejected) : lists.rejected,
    });
  }
  return out.length ? out : null;
}

// ---------- 振り分け先を決める ----------
export interface TargetWork {
  id: string;
  title: string;
}
export interface TargetEpisode {
  id: string;
  workId: string;
  number: number;
  pageCount: number;
}
export interface Target {
  workId?: string;
  episodeId?: string;
  page: number | null;
  kind: InboxKind | null;
  how: 'id' | 'name' | 'manual' | 'none';
  problems: string[];
}

/** 書かれていた見出しから振り分け先を決める。分からない・食い違うときは problems に入れ、決めつけない */
export function resolveTarget(declared: Record<string, string>, works: TargetWork[], episodes: TargetEpisode[]): Target {
  const problems: string[] = [];
  const kind = normKind(declared.kind);
  if (declared.kind && !kind) problems.push(`種類「${declared.kind}」が分かりません`);
  const anything = ['workId', 'work', 'episodeId', 'episode', 'page', 'kind'].some((k) => declared[k]);
  if (!anything) return { page: null, kind: null, how: 'none', problems: ['振り分け先（作品・話・ページ・種類）が書かれていません'] };
  if (kind === 'other') {
    // メモ・議論：作品が分かれば結んでおく（決定事項の登録先になる）。分からなくても問題にはしない
    const byId = declared.workId ? works.find((w) => w.id === declared.workId) : undefined;
    const byName = !byId && declared.work ? works.filter((w) => w.title.trim() === declared.work.trim()) : [];
    const w = byId ?? (byName.length === 1 ? byName[0] : undefined);
    return { ...(w ? { workId: w.id } : {}), page: null, kind, how: byId ? 'id' : w ? 'name' : 'none', problems: [] };
  }

  let how: Target['how'] = 'id';
  let work: TargetWork | undefined;
  let ep: TargetEpisode | undefined;
  if (declared.workId) {
    work = works.find((w) => w.id === declared.workId);
    if (!work) problems.push(`作品ID「${declared.workId}」がこのアプリにありません`);
  }
  if (declared.work) {
    const byName = works.filter((w) => w.title.trim() === declared.work.trim());
    if (work && byName.length && !byName.includes(work)) problems.push(`作品IDと作品名「${declared.work}」が食い違っています`);
    else if (!work && !declared.workId) {
      if (byName.length === 1) {
        work = byName[0];
        how = 'name';
      } else if (byName.length > 1) problems.push(`同じ名前の作品「${declared.work}」が複数あります`);
      else problems.push(`作品「${declared.work}」が見つかりません`);
    }
  }
  if (declared.episodeId) {
    ep = episodes.find((e) => e.id === declared.episodeId);
    if (!ep) problems.push(`話ID「${declared.episodeId}」がこのアプリにありません`);
    else if (work && ep.workId !== work.id) {
      problems.push('話IDが、別の作品の話になっています');
      ep = undefined;
    } else if (!work && !declared.workId && !declared.work) work = works.find((w) => w.id === ep!.workId);
  }
  const num = episodeNumber(declared.episode);
  // 話IDで話が決まっているときは、話の書き方が読めなくても振り分けは正しいので、警告しない
  if (declared.episode && num === null && !ep) problems.push(`話「${declared.episode}」が数として読めません`);
  if (num !== null) {
    if (ep && ep.number !== num) problems.push(`話IDと話数（第${num}話）が食い違っています`);
    else if (!ep && !declared.episodeId && work) {
      ep = episodes.find((e) => e.workId === work!.id && e.number === num);
      if (ep) how = how === 'id' && !declared.workId ? 'name' : how;
      else problems.push(`第${num}話がまだありません`);
    }
  }
  if (!work && !problems.length) problems.push('作品が書かれていません');
  if (work && !ep && !problems.some((p) => p.includes('話'))) problems.push('話が書かれていません');
  if (!kind && !declared.kind) problems.push('種類（ストーリー／テキストネーム／画像ネーム）が書かれていません');

  let page: number | null = null;
  if (kind === 'textname' || kind === 'imagename') {
    page = toNumber(declared.page);
    if (page === null) problems.push(declared.page ? `ページ「${declared.page}」が数として読めません` : 'ページが書かれていません');
    else if (ep && (page < 1 || page > ep.pageCount)) problems.push(`${page}ページは、この話（全${ep.pageCount}ページ）にありません`);
  }
  if (kind === 'namedraft') {
    // コマ割りの下書きは、話の全ページ分ならページなし。書かれていれば「どのページだけか」の目印にする（どのページかは中身で決まる）
    const n = toNumber(declared.page);
    if (n !== null && n >= 1 && (!ep || n <= ep.pageCount)) page = n;
  }
  return { workId: work?.id, episodeId: ep?.id, page, kind, how, problems };
}

/** AIに渡すテンプレート（この見出しを付けて返してもらうと、振り分けが自動で決まる） */
export function makeTemplate(t: {
  workId: string;
  workTitle: string;
  episodeId?: string;
  episodeNumber?: number;
  page?: number | null;
  kind: InboxKind;
  requestId?: string;
  baseVersionId?: string | null;
}): string {
  const lines = ['---', 'schemaVersion: 1'];
  if (t.requestId) lines.push(`requestId: ${t.requestId}`);
  lines.push(`workId: ${t.workId}`, `作品: ${t.workTitle}`);
  if (t.episodeId) lines.push(`episodeId: ${t.episodeId}`, `話: ${t.episodeNumber}`);
  if (t.page) lines.push(`page: ${t.page}`);
  lines.push(`kind: ${t.kind}`);
  if (t.baseVersionId) lines.push(`baseVersionId: ${t.baseVersionId}`);
  lines.push('sourceAI: （あなたのAIの名前。例：ChatGPT）', '---', '（ここに本文）');
  return [
    t.kind === 'namedraft'
      ? `【返し方のお願い】回答の先頭に、次の --- から --- までの見出しをそのまま付けてください（sourceAI だけあなたの名前に書き換えてください）。本文には、${t.page ? `${t.page}ページ目だけの` : '作ったページを全部まとめた'}設計メモの JSON だけを入れてください。`
      : t.kind === 'namecheck' || t.kind === 'imagecheck' || t.kind === 'artcheck'
        ? '【返し方のお願い】回答の先頭に、次の --- から --- までの見出しをそのまま付けてください（sourceAI だけあなたの名前に書き換えてください）。本文には、上の「返事の本文の形」のとおりに指摘だけを書いてください（直したテキストネームや画像ネームの全文は書かない）。'
        : '【返し方のお願い】回答の先頭に、次の --- から --- までの見出しをそのまま付けてください（sourceAI だけあなたの名前に書き換えてください）。複数ページ分を返すときは、ページごとに見出しを付けて続けてください。',
    '',
    ...lines,
  ].join('\n');
}

/** 「〜（理由：…）」「〜 理由：…」の形なら、本文と理由に分ける */
export function splitReason(line: string): { text: string; reason: string } {
  const m = line.match(/^(.*?)\s*[（(]\s*理由\s*[:：]\s*(.+?)\s*[)）]\s*$/) ?? line.match(/^(.*?)\s*[／/｜|]?\s*理由\s*[:：]\s*(.+)$/);
  if (m && m[1].trim()) return { text: m[1].trim(), reason: m[2].trim() };
  return { text: line.trim(), reason: '' };
}

/** AIに「決定・未決・不採用・理由・次の作業」を書き出してもらう依頼文 */
export function makeDecisionRequest(t: { workId: string; workTitle: string }): string {
  return [
    '【お願い】この会話で話し合った内容を、次の形式で書き出してください。先頭の --- から --- までの見出しはそのまま付け、sourceAI だけあなたの名前に書き換えてください。各項目は箇条書き（- ）で1行1件、理由がある場合は行の最後に（理由：〜）と付けてください。該当がない見出しは消して構いません。',
    '',
    '---',
    'schemaVersion: 1',
    `workId: ${t.workId}`,
    `作品: ${t.workTitle}`,
    'kind: other',
    'sourceAI: （あなたのAIの名前。例：ChatGPT）',
    '---',
    '## 決定事項',
    '- 決まったこと（理由：なぜそう決めたか）',
    '## 未決',
    '- まだ決まっていないこと・次に話し合う論点',
    '## 不採用',
    '- やめた案（理由：なぜやめたか）',
    '## 次の作業',
    '- 次にやること',
  ].join('\n');
}

/** アプリが作った「制作依頼（AIに送る依頼文）」そのものか。AIの返事ではないので、振り分け窓口には入れない */
export function looksLikeRequestText(text: string): boolean {
  const head = text.replace(/^\uFEFF/, '').trimStart().slice(0, 400);
  return /^#\s*制作依頼[:：]/.test(head) || head.includes('これは漫画制作の引き継ぎ資料です');
}

/** 本文にまぎれた振り分けの見出し（--- schemaVersion / workId / kind … ---）を取り除く。
 * AIの返事を見出しごと貼ったときに、正式版や依頼文に見出しが混ざらないようにする */
export function stripReplyHeaders(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const h = readHeader(lines, i, 2);
    if (!h) {
      out.push(lines[i]);
      continue;
    }
    if (h.rest) out.push(h.rest);
    i = h.next - 1;
  }
  return out.join('\n').replace(/^\n+/, '');
}
