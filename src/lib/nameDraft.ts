// ============================================================
// 画像ネームの「設計メモ」（Claude などが書くかんたんな JSON）を、
// MANGA BLOCKINGで「読み込み」できる作品ファイルに変換する。
// 変換にはMANGA BLOCKING自身の編集部品（./nametool、写し）を使うので、
// できたファイルはアプリで作ったものと同じ形になり、タップで自由に直せる。
// 1つの設計メモ＝1話（MANGA BLOCKINGの1作品）。座標はすべてコマの中の割合（0〜1）。
// ============================================================
import {
  addBubble, addCharacter, addFigure, addPage, addPart, addSfx, applyShot, composeFigure, makeTallBubble, moveElement,
  setBodyType, setBubbleOverflow, setBubbleShape, setCamera, setOffscreen, setPanelBg, setPanelFrame, setPanelPoints,
  setPose, setSpeaker, setView, setVoice, updateBubble, updateCharacter, updateFigure, updatePart, CAMERAS, PANEL_BGS,
  SFX_STYLES,
} from './nametool/ops';
import { APP_VERSION as NAMETOOL_VERSION, ASPECTS, GUTTER_X, GUTTER_Y, PAGE_MARGIN_X, PAGE_MARGIN_Y, SCHEMA_VERSION } from './nametool/constants';
import { figureVisibleCenter } from './nametool/figureModel';
import { migrateProject } from './nametool/migrate';
import { pageNotes } from './nametool/notes';
import { PART_KINDS } from './nametool/partModel';
import { POSES } from './nametool/poses';
import { newId } from './nametool/ids';
import type { BodyType, BubbleShape, FigureView, MmbOrigin, PanelBg, PartKind, ProjectDoc, SfxStyle, Vec, Voice } from './nametool/types';

export const DRAFT_FORMAT = 'mmb-name-draft';

export interface DraftFigure {
  who: string | null; // キャラID（A・B…）。モブは null
  x: number;
  y: number;
  pose: string; // ポーズのID（POSES）
  view?: FigureView; // 体の向き（既定 front）
  facing?: 'left' | 'right'; // 斜め・横・斜め後ろのとき、画面のどちらを向くか（既定 right）
  shot?: DraftShot; // 写す範囲（既定 full）。0.60.0〜 long・knee・bust・eyes・part も
  body?: BodyType; // 0.60.0〜 ミニキャラ：sd3（3頭身）／sd2（2頭身）。ふつうなら省く
  size?: number; // 大きさの倍率（既定 1。全身のときだけ使う。0.3〜2）
  lookAt?: string; // このコマでだれを見るか（0.58.0〜）。キャラID（A・B…）か "reader"（読者を見る）。同じコマにいる相手なら、顔と体をその人の方へ自動で向ける
  outfit?: string; // このコマでの服装（0.57.0〜。テキストネームの「服装：」の行から。基本衣装なら省く）。MANGA BLOCKINGの補助情報シートに出る
}
export type DraftShot = 'long' | 'full' | 'knee' | 'bust' | 'upper' | 'face' | 'extreme' | 'eyes' | 'part';
export interface DraftPart {
  who?: string | null;
  kind: PartKind;
  x: number;
  y: number;
  size?: number;
}
export interface DraftBubble {
  who: string; // 話者のキャラID、またはナレーションは 'narration'
  shape?: BubbleShape;
  x: number;
  y: number;
  size?: 's' | 'm' | 'l';
  tailTo?: string | { x: number; y: number }; // しっぽの先：同じコマのキャラID、またはコマの中の位置
  line?: string; // セリフ（0.43.0〜。テキストネームのとおり。MANGA BLOCKINGの吹き出しに入る。画像ネームには描かれない。改行は \n）
  voice?: Voice; // 0.60.0〜 声の大きさ：small（小声）／loud（大声）。ふつうなら省く
  tall?: boolean; // 0.60.0〜 縦長の吹き出し（長いセリフ）
  offscreen?: boolean; // 0.60.0〜 画面の外からの声（しっぽをコマの外へ）
  overflow?: boolean; // 0.60.0〜 コマの枠からはみ出してよい
}
/** 擬音（描き文字）。画像ネームには点線の枠だけが描かれ、言葉は補助情報シートに入る（0.60.0〜） */
export interface DraftSfx {
  word: string;
  x: number;
  y: number;
  style?: SfxStyle;
}
export interface DraftPanel {
  width?: number; // 同じ段の中での幅の比（既定 1）
  camera?: string | null; // 俯瞰など（CAMERAS のID）。絵は変わらず補助情報シートに書かれる
  note?: string; // コマのメモ（何を描くか。アプリのコマのメモ欄に入る）
  figures?: DraftFigure[];
  parts?: DraftPart[];
  bubbles?: DraftBubble[];
  sfx?: DraftSfx[]; // 0.60.0〜
  bg?: PanelBg; // 0.60.0〜 コマの背景（白場・グラデ・ベタ・集中線・柄トーン・シルエット）
  frame?: 'none'; // 0.60.0〜 枠なしのコマ
  overflow?: boolean; // 0.60.0〜 ぶち抜き（人物がコマの枠からはみ出してよい）
}
export interface DraftPage {
  page: number;
  rows: { height?: number; panels: DraftPanel[] }[]; // 段は上から、コマは読む順（右から左）
}
export interface NameDraft {
  format: typeof DRAFT_FORMAT;
  version: 1;
  aspect?: string; // 9:16（既定）／manuscript／1:1
  characters: { id: string; name: string; look?: string }[];
  pages: DraftPage[];
}

export interface ConvertResult {
  file: string; // MANGA BLOCKINGの読み込み用ファイル（JSON 文字列）
  doc: ProjectDoc;
  notes: string[]; // ページごとの補助情報シート（確認用）
  warnings: string[];
}

export class DraftError extends Error {
  constructor(public problems: string[]) {
    super(`設計メモに直すところがあります：\n${problems.map((p) => `・${p}`).join('\n')}`);
  }
}

const VIEWS: FigureView[] = ['front', 'front3q', 'side', 'back3q', 'back'];
const SHAPES: BubbleShape[] = ['ellipse', 'round', 'jagged', 'rect', 'cloud', 'dotted', 'wavy', 'flash', 'uni', 'double', 'electric'];
const DRAFT_SHOTS: DraftShot[] = ['long', 'full', 'knee', 'bust', 'upper', 'face', 'extreme', 'eyes', 'part'];
const BODIES: BodyType[] = ['sd3', 'sd2'];
const VOICE_IDS: Voice[] = ['small', 'loud'];
const SIZES = { s: { w: 110, h: 145 }, m: { w: 150, h: 195 }, l: { w: 200, h: 250 } } as const;
const clamp01 = (n: unknown) => Math.max(0, Math.min(1, typeof n === 'number' && isFinite(n) ? n : 0.5));

/** 設計メモの中身を確かめる（足りない・知らない値は日本語で全部まとめて返す） */
export function checkDraft(raw: unknown): { draft: NameDraft; problems: string[] } {
  const problems: string[] = [];
  const d = (typeof raw === 'string' ? safeParse(raw, problems) : raw) as NameDraft;
  if (!d || typeof d !== 'object') return { draft: d, problems: problems.length ? problems : ['設計メモが空です。'] };
  if (d.format !== DRAFT_FORMAT) problems.push(`format は "${DRAFT_FORMAT}" にしてください。`);
  if (d.aspect && !ASPECTS.some((a) => a.id === d.aspect)) problems.push(`aspect「${d.aspect}」は使えません（${ASPECTS.map((a) => a.id).join('／')}）。`);
  const chars = new Set<string>();
  if (!Array.isArray(d.characters)) problems.push('characters（登場キャラの一覧）がありません。');
  else
    for (const c of d.characters) {
      if (!c?.id || !c?.name) problems.push('characters の各キャラには id と name が必要です。');
      else if (chars.has(c.id)) problems.push(`キャラID「${c.id}」が重なっています。`);
      else chars.add(c.id);
    }
  if (!Array.isArray(d.pages) || d.pages.length === 0) problems.push('pages（ページ）がありません。');
  else {
    const seen = new Set<number>();
    for (const pg of d.pages) {
      const where = `${pg?.page ?? '?'}ページ目`;
      if (!Number.isInteger(pg?.page) || pg.page < 1) problems.push(`${where}：page は1以上の整数にしてください。`);
      else if (seen.has(pg.page)) problems.push(`${where}が2回あります。`);
      else seen.add(pg.page);
      if (!Array.isArray(pg?.rows) || pg.rows.length === 0) {
        problems.push(`${where}：rows（段）がありません。`);
        continue;
      }
      let n = 0;
      for (const row of pg.rows) {
        if (!Array.isArray(row?.panels) || row.panels.length === 0) {
          problems.push(`${where}：コマのない段があります。`);
          continue;
        }
        for (const p of row.panels) {
          n++;
          const at = `${where} ${n}コマ目`;
          if (p.camera && !CAMERAS.some((c) => c.id === p.camera)) problems.push(`${at}：camera「${p.camera}」は使えません（${CAMERAS.map((c) => c.id).join('／')}）。`);
          if (p.bg && !PANEL_BGS.some((b) => b.id === p.bg)) problems.push(`${at}：bg「${p.bg}」は使えません（${PANEL_BGS.map((b) => b.id).join('／')}）。`);
          if (p.frame !== undefined && p.frame !== null && p.frame !== 'none') problems.push(`${at}：frame は "none"（枠なし）だけ使えます。`);
          for (const x of p.sfx ?? []) {
            if (typeof x?.word !== 'string' || !x.word.trim()) problems.push(`${at}：擬音の word（言葉）がありません。`);
            if (x?.style && !SFX_STYLES.some((st) => st.id === x.style)) problems.push(`${at}：擬音の style「${x.style}」は使えません（${SFX_STYLES.map((st) => st.id).join('／')}）。`);
          }
          for (const f of p.figures ?? []) {
            if (!POSES.some((x) => x.id === f.pose)) problems.push(`${at}：ポーズ「${f.pose}」はありません。`);
            if (f.shot && !DRAFT_SHOTS.includes(f.shot)) problems.push(`${at}：shot「${f.shot}」は使えません（${DRAFT_SHOTS.join('／')}）。`);
            if (f.body && !BODIES.includes(f.body)) problems.push(`${at}：body「${f.body}」は使えません（sd3／sd2）。`);
            if (f.view && !VIEWS.includes(f.view)) problems.push(`${at}：view「${f.view}」は使えません（${VIEWS.join('／')}）。`);
            if (f.who !== null && f.who !== undefined && !chars.has(f.who)) problems.push(`${at}：人物のキャラID「${f.who}」が characters にありません。`);
            if (f.outfit !== undefined && f.outfit !== null && typeof f.outfit !== 'string') problems.push(`${at}：人物の outfit は文字で書いてください。`);
            if (f.lookAt !== undefined && f.lookAt !== null) {
              if (typeof f.lookAt !== 'string' || (f.lookAt !== 'reader' && !chars.has(f.lookAt))) problems.push(`${at}：人物の lookAt「${String(f.lookAt)}」は、characters のキャラIDか "reader" にしてください。`);
              else if (f.lookAt === f.who) problems.push(`${at}：人物の lookAt が自分自身になっています。`);
            }
          }
          for (const pt of p.parts ?? []) {
            if (!PART_KINDS.some((k) => k.id === pt.kind)) problems.push(`${at}：パーツ「${pt.kind}」はありません。`);
            if (pt.who && !chars.has(pt.who)) problems.push(`${at}：パーツのキャラID「${pt.who}」が characters にありません。`);
          }
          for (const b of p.bubbles ?? []) {
            if (b.who !== 'narration' && !chars.has(b.who)) problems.push(`${at}：吹き出しの話者「${b.who}」が characters にありません（ナレーションは "narration"）。`);
            if (b.shape && !SHAPES.includes(b.shape)) problems.push(`${at}：吹き出しの形「${b.shape}」は使えません。`);
            if (b.voice && !VOICE_IDS.includes(b.voice)) problems.push(`${at}：吹き出しの voice「${b.voice}」は使えません（small／loud）。`);
            if (typeof b.tailTo === 'string' && !chars.has(b.tailTo)) problems.push(`${at}：tailTo「${b.tailTo}」が characters にありません。`);
            if (b.line !== undefined && typeof b.line !== 'string') problems.push(`${at}：吹き出しの line（セリフ）は文字で書いてください。`);
          }
        }
      }
    }
  }
  return { draft: d, problems };
}

const QUOTES = '["“”„‟＂]';
const QUOTE = new RegExp(QUOTES);

const DRAFT_MARK = new RegExp(`${QUOTES}format\\\\?${QUOTES}\\s*[:：]\\s*\\\\?${QUOTES}${DRAFT_FORMAT}\\\\?${QUOTES}`);
const DRAFT_LISTS = new RegExp(`${QUOTES}(?:pages|characters)\\\\?${QUOTES}\\s*[:：]\\s*\\[`);

/**
 * 文の中身がコマ割りの下書き（設計メモの JSON）か（0.65.3）。format が mmb-name-draft で、pages か characters の一覧があるもの。
 * 前後の説明文・``` ・見出し・“ ” に変わった引用符があっても、途中で切れて JSON として読めなくても見分ける
 */
export function isDraftText(text: string): boolean {
  return text.includes('{') && DRAFT_MARK.test(text) && DRAFT_LISTS.test(text);
}

/** 同じ下書きかを比べるための形（見出し・空白のちがいは無視する） */
export function draftKey(text: string): string {
  const d = safeParse(text, []);
  return d ? JSON.stringify(d) : text.trim();
}

/**
 * from の「{」から、対になる「}」までを切り出す（文字列の中のかっこは数えない）。
 * smart のときは、“ ” に変わった引用符を " に直しながら切り出す。直すのは項目名・値を囲む引用符だけで、
 * 囲みの中（セリフなど）の “ ” はそのまま残す。形が決めきれないものは直さない（あとの JSON.parse で落ちる）
 */
function cutObject(s: string, from: number, smart: boolean): { text: string; end: number } | null {
  let out = '';
  let depth = 0;
  let i = from;
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || (smart && QUOTE.test(c))) {
      out += '"';
      for (i++; ; i++) {
        if (i >= s.length) return null;
        const d = s[i];
        if (d === '\\') {
          const e = s[++i] ?? '';
          out += c !== '"' && QUOTE.test(e) ? '\\"' : d + e;
        } else if (c === '"' ? d === '"' : QUOTE.test(d) && /^\s*(?:[,:}\]]|$)/.test(s.slice(i + 1, i + 200))) break;
        else out += d === '"' ? '\\"' : d;
      }
      out += '"';
    } else {
      if (c === '{') depth++;
      if (c === '}') depth--;
      out += smart && /\s/.test(c) ? ' ' : c;
      if (depth === 0) return { text: out, end: i + 1 };
    }
    i++;
  }
  return null;
}

/** 説明文の中から、設計メモの JSON を探す */
function findDrafts(s: string, smart: boolean): unknown[] {
  const found: unknown[] = [];
  let tries = 0;
  for (let i = s.indexOf('{'); i >= 0 && tries < 50; ) {
    const cut = cutObject(s, i, smart);
    let end = i + 1;
    if (cut) {
      try {
        const v = JSON.parse(cut.text) as { format?: unknown; pages?: unknown };
        if (v.format === DRAFT_FORMAT || Array.isArray(v.pages)) {
          found.push(v);
          end = cut.end;
        }
      } catch {
        /* 設計メモではない。次の「{」へ */
      }
    }
    if (end === i + 1) tries++;
    i = s.indexOf('{', end);
  }
  return found;
}

function safeParse(s: string, problems: string[]): unknown {
  // ```json … ``` で囲まれていても読めるようにする
  const body = s.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(body);
  } catch {
    // 前後に説明文が付いたもの → 引用符が “ ” に変わったもの、の順に試す
    for (const smart of [false, true]) {
      const found = findDrafts(s, smart);
      if (new Set(found.map((x) => JSON.stringify(x))).size > 1) {
        problems.push('設計メモの JSON が2つ以上あります。1つにまとめてください。');
        return null;
      }
      if (found.length) return found[0];
    }
    problems.push('設計メモが JSON の形になっていません。');
    return null;
  }
}

/** 設計メモに入っているページ番号（小さい順）。読めない下書きは null */
export function draftPages(body: string): number[] | null {
  const d = safeParse(body, []) as { pages?: { page?: unknown }[] } | null;
  if (!Array.isArray(d?.pages)) return null;
  const nos = d.pages.map((p) => p?.page).filter((n): n is number => Number.isInteger(n) && (n as number) > 0);
  return nos.length ? nos.sort((a, b) => a - b) : null;
}

/**
 * 「3ページ目だけ」と頼んだ返事を、そのページだけの設計メモにそろえる。
 * 1ページだけなら番号を頼んだページに直し（AIが page:1 と書きがちなため）、ほかのページもあれば頼んだページだけを残す
 */
export function draftForPage(body: string, page: number): { body: string; problem?: string } {
  const d = safeParse(body, []) as { pages?: { page?: unknown }[] } | null;
  if (!Array.isArray(d?.pages) || d.pages.length === 0) return { body }; // 形の間違いは checkDraft が知らせる
  if (d.pages.length === 1) {
    if (d.pages[0]?.page === page || !d.pages[0]) return { body };
    return { body: JSON.stringify({ ...d, pages: [{ ...d.pages[0], page }] }, null, 2) };
  }
  const mine = d.pages.filter((p) => p?.page === page);
  if (mine.length !== 1) return { body, problem: `${page}ページ目の設計が${mine.length ? '2回以上あります' : 'ありません'}（${page}ページ目だけの下書きを頼みました）。` };
  return { body: JSON.stringify({ ...d, pages: mine }, null, 2) };
}

/** 送る・保存するときの名前。話の全ページそろっていなければ、どのページか分かるようにする（例：テスト 第1話 P3） */
export function draftTitle(name: string, pages: number[], pageCount: number): string {
  if (!pages.length || pages.length >= pageCount) return name;
  return `${name} ${pages.length <= 4 ? pages.map((n) => `P${n}`).join('・') : `P${pages[0]}ほか${pages.length}ページ`}`;
}

/**
 * 設計メモ → MANGA BLOCKINGの作品ファイル。name は作品一覧に出る名前（例：テスト 第1話）。
 * ページ番号は詰めずに page.no へ入れ、origin（どの話か）を付ける。MANGA BLOCKING 1.35.0（配布版 1.42.0）からは、
 * これを見て同じ話の作品に足す。前の版では、今までどおり別の作品として開ける
 */
export function draftToNameToolFile(raw: unknown, name: string, origin?: MmbOrigin): ConvertResult {
  const { draft, problems } = checkDraft(raw);
  if (problems.length) throw new DraftError(problems);
  const warnings: string[] = [];
  const now = Date.now();
  const doc: ProjectDoc = {
    schemaVersion: SCHEMA_VERSION,
    id: newId('prj'),
    name,
    createdAt: now,
    updatedAt: now,
    characters: [],
    pageOrder: [],
    pages: {},
    panels: {},
    figures: {},
    bubbles: {},
    parts: {},
    ...(origin?.episodeId ? { mmb: { workId: origin.workId, workTitle: origin.workTitle, episodeId: origin.episodeId, episodeNumber: origin.episodeNumber } } : {}),
  };
  const charId = new Map<string, string>();
  for (const c of draft.characters) {
    const id = addCharacter(doc, c.name);
    updateCharacter(doc, id, { label: c.id, ...(c.look ? { look: c.look } : {}) });
    charId.set(c.id, id);
  }
  const aspect = draft.aspect ?? '9:16';
  const pages = [...draft.pages].sort((a, b) => a.page - b.page);
  pages.forEach((pg) => {
    const pageId = addPage(doc, aspect, 't1');
    const page = doc.pages[pageId];
    page.no = pg.page;
    for (const id of [...page.panelIds]) delete doc.panels[id];
    page.panelIds = [];
    const W = page.width, H = page.height;
    const innerW = W - PAGE_MARGIN_X * 2;
    const rowH = pg.rows.map((r) => (r.height && r.height > 0 ? r.height : 1));
    const usable = H - PAGE_MARGIN_Y * 2 - GUTTER_Y * (pg.rows.length - 1);
    const sumH = rowH.reduce((a, b) => a + b, 0);
    let y = PAGE_MARGIN_Y;
    pg.rows.forEach((row, ri) => {
      const h = Math.round((usable * rowH[ri]) / sumH);
      const ws = row.panels.map((p) => (p.width && p.width > 0 ? p.width : 1));
      const usableW = innerW - GUTTER_X * (row.panels.length - 1);
      const sumW = ws.reduce((a, b) => a + b, 0);
      // 読む順（右から左）に並んでいるので、右端から置いていく
      let right = W - PAGE_MARGIN_X;
      row.panels.forEach((p, ci) => {
        const w = Math.round((usableW * ws[ci]) / sumW);
        const x = Math.max(PAGE_MARGIN_X, right - w);
        const box = { x, y, w: right - x, h };
        const panelId = addPanelAt(doc, pageId, box);
        if (p.camera) setCamera(doc, panelId, p.camera);
        if (p.note?.trim()) doc.panels[panelId].textName = p.note.trim();
        if (p.bg) setPanelBg(doc, panelId, p.bg);
        if (p.frame === 'none') setPanelFrame(doc, panelId, true);
        if (p.overflow) doc.panels[panelId].allowOverflow = true;
        placeMembers(doc, pageId, panelId, box, p, charId);
        right = x - GUTTER_X;
      });
      y += h + GUTTER_Y;
    });
  });
  const payload = { app: 'manga-name-tool', appVersion: NAMETOOL_VERSION, exportedAt: new Date().toISOString(), from: 'manga-master-base', project: doc };
  const file = JSON.stringify(payload, null, 2);
  migrateProject(JSON.parse(file)); // MANGA BLOCKINGの読み込みと同じ確認を通す（壊れていればここで止まる）
  return { file, doc, notes: doc.pageOrder.map((id) => pageNotes(doc, id)), warnings };
}

function addPanelAt(doc: ProjectDoc, pageId: string, b: { x: number; y: number; w: number; h: number }): string {
  const id = newId('pnl');
  doc.panels[id] = {
    id,
    pageId,
    points: [
      { x: b.x, y: b.y },
      { x: b.x + b.w, y: b.y },
      { x: b.x + b.w, y: b.y + b.h },
      { x: b.x, y: b.y + b.h },
    ],
    memberIds: [],
    allowOverflow: false,
    locked: false,
    textName: '',
  };
  doc.pages[pageId].panelIds.push(id);
  setPanelPoints(doc, id, doc.panels[id].points);
  return id;
}

function placeMembers(doc: ProjectDoc, pageId: string, _panelId: string, box: { x: number; y: number; w: number; h: number }, p: DraftPanel, charId: Map<string, string>) {
  const at = (fx: number, fy: number): Vec => ({ x: box.x + box.w * clamp01(fx), y: box.y + box.h * clamp01(fy) });
  const figByWho = new Map<string, string>();
  const placed: [DraftFigure, string][] = [];
  for (const f of p.figures ?? []) {
    const id = addFigure(doc, pageId, at(f.x, f.y), f.who ? charId.get(f.who)! : null);
    setView(doc, id, f.view ?? 'front');
    setPose(doc, id, f.pose);
    const fig = doc.figures[id];
    if (f.facing === 'left' && fig.view !== 'front' && fig.view !== 'back') updateFigure(doc, id, { flipX: true });
    if (typeof f.outfit === 'string' && f.outfit.trim()) updateFigure(doc, id, { outfit: f.outfit.trim().slice(0, 80) });
    if (f.body) setBodyType(doc, id, f.body);
    if (f.shot === 'eyes' || f.shot === 'part') {
      // 目だけ・部分：人物の代わりに目元・手のパーツを置く（MANGA BLOCKINGのショットの帯と同じ）
      applyShot(doc, id, f.shot);
      continue;
    }
    if (f.shot && f.shot !== 'full') {
      const s = f.shot;
      if (s === 'long' || s === 'knee' || s === 'bust' || s === 'face') applyShot(doc, id, s);
      else composeFigure(doc, id, s);
      const target = at(f.x, f.y);
      moveElement(doc, id, target.x - doc.figures[id].x, 0);
    } else if (f.size && f.size > 0) {
      updateFigure(doc, id, { scale: fig.scale * Math.max(0.3, Math.min(2, f.size)) });
    }
    if (f.who && !figByWho.has(f.who)) figByWho.set(f.who, id);
    placed.push([f, id]);
  }
  // 視線（0.58.0）：見る相手が同じコマにいれば、顔と体をその人の方へ向ける。正面・後ろ向きのままだと相手を見られないので、斜めにする
  for (const [f, id] of placed) {
    if (!f.lookAt || f.lookAt === f.who) continue;
    updateFigure(doc, id, { lookAt: f.lookAt === 'reader' ? 'reader' : charId.get(f.lookAt)! });
    const tid = f.lookAt === 'reader' ? undefined : figByWho.get(f.lookAt);
    if (!tid) continue;
    const fig = doc.figures[id];
    if (fig.view === 'front') setView(doc, id, 'front3q');
    else if (fig.view === 'back') setView(doc, id, 'back3q');
    const me = figureVisibleCenter(doc.figures[id]).x;
    const them = figureVisibleCenter(doc.figures[tid]).x;
    if (Math.abs(me - them) > 1) updateFigure(doc, id, { flipX: them < me });
  }
  for (const pt of p.parts ?? []) {
    const id = addPart(doc, pageId, at(pt.x, pt.y), pt.kind, pt.who ? charId.get(pt.who)! : null);
    if (pt.size && pt.size > 0) updatePart(doc, id, { scale: doc.parts[id].scale * Math.max(0.3, Math.min(2, pt.size)) });
  }
  for (const b of p.bubbles ?? []) {
    const id = addBubble(doc, pageId, at(b.x, b.y));
    const shape = b.shape ?? (b.who === 'narration' ? 'rect' : 'ellipse');
    setBubbleShape(doc, id, shape, shape === 'cloud' ? 'bubbles' : shape === 'rect' ? 'none' : 'normal');
    setSpeaker(doc, id, b.who === 'narration' ? 'narration' : charId.get(b.who)!);
    // セリフ（あれば）。MANGA BLOCKING 1.17.0〜の吹き出しのセリフ欄に入る
    const line = typeof b.line === 'string' ? b.line.replace(/\r\n?/g, '\n').trim() : '';
    if (line) doc.bubbles[id].dialogue = line;
    const base = SIZES[b.size ?? 'm'];
    const sz = shape === 'rect' ? { w: base.w * 1.6, h: base.h * 0.6 } : base;
    const w = Math.min(sz.w, box.w * 0.9), h = Math.min(sz.h, box.h * 0.85);
    const c = at(b.x, b.y);
    const bx = Math.max(box.x + 4, Math.min(box.x + box.w - w - 4, c.x - w / 2));
    const by = Math.max(box.y + 4, Math.min(box.y + box.h - h - 4, c.y - h / 2));
    updateBubble(doc, id, { x: bx, y: by, w, h });
    if (b.tall) makeTallBubble(doc, id);
    if (b.voice) setVoice(doc, id, b.voice);
    if (b.overflow) setBubbleOverflow(doc, id, true);
    if (b.offscreen) {
      setOffscreen(doc, id, true);
      continue;
    }
    // しっぽの先：指定 → 同じコマの話者の顔のあたり → そのまま
    let tail: Vec | null = null;
    if (typeof b.tailTo === 'object' && b.tailTo) tail = at(b.tailTo.x, b.tailTo.y);
    else {
      const who = typeof b.tailTo === 'string' ? b.tailTo : b.who;
      const fid = figByWho.get(who);
      if (fid) {
        const center = figureVisibleCenter(doc.figures[fid]);
        tail = shortTail({ x: bx, y: by, w, h }, { x: center.x, y: Math.max(box.y + 8, center.y - box.h * 0.15) });
      }
    }
    if (tail) updateBubble(doc, id, { tail });
  }
  // 擬音（0.60.0）：点線の枠だけ。言葉は補助情報シートへ
  for (const x of p.sfx ?? []) {
    const id = addSfx(doc, pageId, at(x.x, x.y), x.word.trim().slice(0, 40));
    const b = doc.bubbles[id];
    const c = at(x.x, x.y);
    const bx = Math.max(box.x + 4, Math.min(box.x + box.w - b.w - 4, c.x - b.w / 2));
    const by = Math.max(box.y + 4, Math.min(box.y + box.h - b.h - 4, c.y - b.h / 2));
    updateBubble(doc, id, { x: bx, y: by, tail: { x: bx + b.w / 2, y: by + b.h / 2 } });
    if (x.style) b.sfxStyle = x.style;
  }
}

/**
 * 自動で話す人へ向けるしっぽを短くする（2026-12 本人の依頼）。
 * 向きは話す人の顔のまま、吹き出しの縁から「吹き出しの大きさの約半分」で止める。もともと短いときはそのまま。
 */
export function shortTail(b: { x: number; y: number; w: number; h: number }, target: Vec): Vec {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2, ry = b.h / 2;
  const a = Math.atan2((target.y - cy) / ry, (target.x - cx) / rx);
  const ex = cx + rx * Math.cos(a), ey = cy + ry * Math.sin(a);
  const dx = target.x - ex, dy = target.y - ey;
  const dist = Math.hypot(dx, dy), cap = Math.max(b.w, b.h) * 0.55;
  if (dist <= cap) return target;
  return { x: ex + (dx * cap) / dist, y: ey + (dy * cap) / dist };
}

/** 設計メモの書き方（Claude への説明に使う。使えるポーズ・向き・パーツ・吹き出し・カメラの一覧つき） */
export function draftGuide(page: number | null = null): string {
  return [
    '## 画像ネームの設計メモの書き方（MANGA BLOCKINGで読み込めるファイルに変換されます）',
    page
      ? `- 今回は${page}ページ目だけ。JSON の pages には${page}ページ目の1つだけを入れ、page は ${page} にする（1 から数え直さない）。ほかのページは入れない。`
      : '- 1つの設計メモに、作るページを全部まとめる。JSON で書く。',
    `- 形：{"format":"${DRAFT_FORMAT}","version":1,"aspect":"9:16","characters":[{"id":"A","name":"キャラの名前","look":"見た目の目印"}],"pages":[{"page":${page ?? 1},"rows":[{"height":1.2,"panels":[{…コマ…}]}]}]}`,
    '- rows は上の段から順に。height は段の高さの比。panels は読む順（右から左）に並べ、width は幅の比。',
    '- コマ：{"note":"何を描くコマか","camera":"high など（任意）","bg":"speed（任意）","frame":"none（任意）","overflow":true（任意）,"figures":[…],"parts":[…],"bubbles":[…],"sfx":[…]}',
    `  - bg：コマの背景（任意）。${PANEL_BGS.map((b) => `${b.id}（${b.name}）`).join('、')}。frame:"none" は枠なしのコマ、overflow:true はぶち抜き（人物が枠からはみ出す）。`,
    '  - 大ゴマにしたいコマは、段の height やコマの width を大きくする。',
    '- 座標 x・y はコマの中の割合（左上0・右下1）。人物の x・y は体の中心あたり。',
    '- 人物：{"who":"A"（モブは null）,"x":0.5,"y":0.6,"pose":"stand","view":"side","facing":"left","shot":"full","size":1,"lookAt":"B","outfit":"服の名前（色・形）"}',
    '  - lookAt：このコマでだれを見ているか（任意）。キャラID か "reader"（読者を見る）。同じコマの相手なら、変換のときに顔と体がその人の方へ自動で向く（facing より優先）。補助情報シートの「視線」の行にもなる。',
    '  - outfit：このコマでの服（任意）。MANGA BLOCKINGの補助情報シートの「服装」の行になる。基本衣装なら省く。',
    '  - shot：long（ロング。場所を見せ人物は小さく）／full（全身）／knee（膝上）／bust（バストアップ）／upper（上半身）／face（顔アップ）／extreme（超アップ）／eyes（目だけ。目元のパーツになる）／part（部分。手のパーツになる）。size は全身のときの大きさの倍率（0.3〜2）。',
    '  - body：ミニキャラにするとき（任意）。sd3（3頭身）／sd2（2頭身）。顔アイコンは parts の kind "icon-face" を使う。',
    '  - facing：斜め・横・斜め後ろのとき、画面の left／right のどちらを向くか。',
    '- パーツ（体の一部のアップ）：{"who":"A","kind":"hand-grab","x":0.5,"y":0.6}',
    '- 吹き出し：{"who":"A"（ナレーションは "narration"）,"shape":"ellipse","x":0.8,"y":0.25,"size":"m","tailTo":"A","line":"セリフ"}',
    '  - voice：small（小声＝小さめの吹き出し）／loud（大声＝大きめ）。tall:true は縦長の楕円（shape より優先）、offscreen:true は画面の外からの声、overflow:true はコマの枠からはみ出してよい吹き出し（どれも任意）。',
    '  - line にはテキストネームのセリフをそのまま書く（吹き出しの中で改行したい所は \\n）。画像ネームには描かれず、MANGA BLOCKINGの吹き出しと補助情報シートの【セリフ一覧】に入る。しっぽは省くと同じコマの話者の方へ短く向く。だれのセリフか分かるよう、吹き出しは話す人の近く（頭の上や横）に置き、ほかの人をはさまない。',
    `- view：${VIEWS.join('／')}（front3q＝斜め前、back3q＝斜め後ろ）`,
    `- pose：${POSES.map((p) => `${p.id}（${p.name}）`).join('、')}`,
    `- parts の kind：${PART_KINDS.map((k) => `${k.id}（${k.name}）`).join('、')}`,
    '- 擬音（描き文字）：{"word":"バタン","x":0.8,"y":0.2,"style":"bold"}。画像ネームには点線の枠だけが描かれ、言葉は補助情報シートに入る。',
    `  - style（任意）：${SFX_STYLES.map((st) => `${st.id}（${st.name}）`).join('、')}`,
    `- 吹き出しの shape：ellipse（楕円）、round（角丸）、jagged（ギザギザ・叫び）、rect（ナレーション）、cloud（雲・心の声）、dotted（点線・小声）、wavy（波線・動揺）、flash、uni、double（二重線・反響や機械の声）、electric（稲妻・電話や通信）`,
    `- camera：${CAMERAS.map((c) => `${c.id}（${c.name}）`).join('、')}（絵は変わらず、補助情報シートに書かれる）`,
    '- note では、キャラの記号（A・B…）ではなく名前を書く（MANGA BLOCKINGで話の作品に足すときに、記号が変わることがあるため）。',
    '- 俯瞰・あおりなどの構図は人型で無理に表さず、camera と note で伝える。',
    '- テキストネームの「演出：」の行は、ここにある項目（shot・camera・bg・frame・overflow・body・吹き出しの shape と voice）に当てはめる。当てはまらない言葉（例：スローモーション）は note に書く。「擬音：」の行は sfx にする（言葉は word に。（S1）などの番号は入れない）。',
  ].join('\n');
}
