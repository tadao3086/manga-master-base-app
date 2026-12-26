// ============================================================
// 編集データを変更する操作（純粋関数）。
// immer の draft に対して呼ぶ前提。UIから直接データを書き換えず、必ずここを通す。
// ============================================================
import { aspectById, PAGE_WIDTH, SCHEMA_VERSION } from './constants';
import { bbox, centroid, pointInPolygon, rectPoints } from './geometry';
import { newId } from './ids';
import { freezePageNos, hasPageNos } from './pageNo';
import { layoutTemplate, templateById } from './templates';
import { cropOf, figureCorners, figureVisibleCenter, localToPage, visibleBounds, type Crop, figJoints } from './figureModel';
import { partBounds } from './partModel';
import { jointsFor, poseById } from './poses';
import type { BodyType, Bubble, BubbleShape, Character, SfxStyle, Voice, Figure, FigureView, Framing, Page, Panel, PanelBg, PartCloseup, PartKind, PoseJoints, ProjectDoc, Rect, TailType, Vec } from './types';

/** immer の draft でも使える深いコピー */
function deepCopy<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function createProject(name: string): ProjectDoc {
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
  };
  addPage(doc, '9:16', 't4-v');
  return doc;
}

// ---------- ページ ----------

export function addPage(doc: ProjectDoc, aspectId: string, templateId: string, index?: number): string {
  const aspect = aspectById(aspectId);
  const page: Page = {
    id: newId('pg'),
    aspectId: aspect.id,
    width: PAGE_WIDTH,
    height: Math.round(PAGE_WIDTH * aspect.ratio),
    panelIds: [],
    layerOrder: [],
  };
  doc.pages[page.id] = page;
  const at = index === undefined ? doc.pageOrder.length : index;
  doc.pageOrder.splice(at, 0, page.id);
  applyTemplate(doc, page.id, templateId);
  return page.id;
}

/** ページを丸ごと複製（新しいIDを振り直し、複製後は独立して編集できる） */
export function duplicatePage(doc: ProjectDoc, pageId: string): string | null {
  const src = doc.pages[pageId];
  if (!src) return null;
  const newPageId = newId('pg');
  const idMap = new Map<string, string>();
  const page: Page = {
    ...deepCopy(src),
    id: newPageId,
    no: undefined, // 番号は複製しない（すぐ後ろの番号になる）
    panelIds: [],
    layerOrder: [],
  };
  // 要素（人物・吹き出し・部位）
  const copyEl = <T extends { id: string; pageId: string; panelId: string | null }>(
    coll: Record<string, T>,
    prefix: string,
  ) => {
    for (const el of Object.values(coll)) {
      if (el.pageId !== pageId) continue;
      const nid = newId(prefix);
      idMap.set(el.id, nid);
      coll[nid] = { ...deepCopy(el), id: nid, pageId: newPageId };
    }
  };
  copyEl(doc.figures, 'fig');
  copyEl(doc.bubbles, 'bub');
  copyEl(doc.parts, 'prt');
  // コマ
  for (const pid of src.panelIds) {
    const p = doc.panels[pid];
    const nid = newId('pnl');
    idMap.set(pid, nid);
    doc.panels[nid] = {
      ...deepCopy(p),
      id: nid,
      pageId: newPageId,
      memberIds: p.memberIds.map((m) => idMap.get(m) ?? m),
    };
    page.panelIds.push(nid);
  }
  // つなげた吹き出しの相手を付け替え（1.36.0）
  for (const nid of idMap.values()) {
    const b = doc.bubbles[nid];
    if (b?.linkTo) b.linkTo = idMap.get(b.linkTo) ?? b.linkTo;
  }
  // 所属コマIDの付け替え
  for (const coll of [doc.figures, doc.bubbles, doc.parts] as Record<string, { pageId: string; panelId: string | null }>[]) {
    for (const el of Object.values(coll)) {
      if (el.pageId === newPageId && el.panelId) el.panelId = idMap.get(el.panelId) ?? null;
    }
  }
  page.layerOrder = src.layerOrder.map((id) => idMap.get(id) ?? id);
  doc.pages[newPageId] = page;
  doc.pageOrder.splice(doc.pageOrder.indexOf(pageId) + 1, 0, newPageId);
  return newPageId;
}

export function deletePage(doc: ProjectDoc, pageId: string) {
  const page = doc.pages[pageId];
  if (!page) return;
  if (hasPageNos(doc)) freezePageNos(doc); // ほかのページの番号を変えない（消した所は空く）
  for (const pid of page.panelIds) delete doc.panels[pid];
  for (const coll of [doc.figures, doc.bubbles, doc.parts] as Record<string, { pageId: string }>[]) {
    for (const [id, el] of Object.entries(coll)) if (el.pageId === pageId) delete coll[id];
  }
  delete doc.pages[pageId];
  doc.pageOrder = doc.pageOrder.filter((id) => id !== pageId);
}

export function movePage(doc: ProjectDoc, pageId: string, delta: number) {
  const i = doc.pageOrder.indexOf(pageId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= doc.pageOrder.length) return;
  const numbered = hasPageNos(doc);
  if (numbered) freezePageNos(doc);
  doc.pageOrder.splice(i, 1);
  doc.pageOrder.splice(j, 0, pageId);
  if (numbered) freezePageNos(doc); // 番号は場所のほうに残る（1つ前へ動かすと、前のページの番号になる）
}

/** 比率変更：ページ寸法だけ変える。中身の位置・大きさは変えない（仕様4-1） */
export function changeAspect(doc: ProjectDoc, pageId: string, aspectId: string) {
  const page = doc.pages[pageId];
  const a = aspectById(aspectId);
  page.aspectId = a.id;
  page.height = Math.round(page.width * a.ratio);
}

// ---------- コマ ----------

function pageElements(doc: ProjectDoc, pageId: string) {
  const list: { id: string; panelId: string | null; pos: Vec }[] = [];
  for (const f of Object.values(doc.figures)) if (f.pageId === pageId) list.push({ id: f.id, panelId: f.panelId, pos: { x: f.x, y: f.y } });
  for (const b of Object.values(doc.bubbles)) if (b.pageId === pageId) list.push({ id: b.id, panelId: b.panelId, pos: { x: b.x + b.w / 2, y: b.y + b.h / 2 } });
  for (const p of Object.values(doc.parts)) if (p.pageId === pageId) list.push({ id: p.id, panelId: p.panelId, pos: { x: p.x, y: p.y } });
  return list;
}

function setElementPanel(doc: ProjectDoc, elId: string, panelId: string | null) {
  const el = doc.figures[elId] ?? doc.bubbles[elId] ?? doc.parts[elId];
  if (el) {
    el.panelId = panelId;
    el.panelFixed = false; // コマ割りが変わったら自動に戻す
  }
}

/** 位置から所属コマを判定（中心点が入っているコマ。重なる場合は手前のコマ） */
export function findPanelAt(doc: ProjectDoc, pageId: string, pos: Vec): string | null {
  const page = doc.pages[pageId];
  for (let i = page.panelIds.length - 1; i >= 0; i--) {
    const p = doc.panels[page.panelIds[i]];
    if (pointInPolygon(pos, p.points)) return p.id;
  }
  return null;
}

/** ページ内の要素の所属を位置から自動で付け直す */
function reassignMembers(doc: ProjectDoc, pageId: string) {
  const page = doc.pages[pageId];
  for (const pid of page.panelIds) doc.panels[pid].memberIds = [];
  for (const el of pageElements(doc, pageId)) {
    const pid = findPanelAt(doc, pageId, el.pos);
    setElementPanel(doc, el.id, pid);
    if (pid) doc.panels[pid].memberIds.push(el.id);
  }
}

export function applyTemplate(doc: ProjectDoc, pageId: string, templateId: string) {
  const page = doc.pages[pageId];
  for (const pid of page.panelIds) delete doc.panels[pid];
  page.panelIds = [];
  for (const t of layoutTemplate(templateById(templateId), page.width, page.height)) {
    const id = createPanel(doc, pageId, t.points);
    const p = doc.panels[id];
    if (t.mod?.frame) p.frame = t.mod.frame;
    if (t.mod?.bg) p.bg = t.mod.bg;
    if (t.mod?.overflow) p.allowOverflow = true;
  }
  reassignMembers(doc, pageId);
}

function createPanel(doc: ProjectDoc, pageId: string, r: Rect | Vec[]): string {
  const panel: Panel = {
    id: newId('pnl'),
    pageId,
    points: Array.isArray(r) ? r.map((v) => ({ x: v.x, y: v.y })) : rectPoints(r),
    memberIds: [],
    allowOverflow: false,
    locked: false,
    textName: '',
  };
  doc.panels[panel.id] = panel;
  doc.pages[pageId].panelIds.push(panel.id);
  return panel.id;
}

export function addPanel(doc: ProjectDoc, pageId: string, center: Vec): string {
  const page = doc.pages[pageId];
  const w = page.width * 0.35;
  const h = w * 0.75;
  return createPanel(doc, pageId, { x: center.x - w / 2, y: center.y - h / 2, w, h });
}

/** コマ移動：所属する人物・吹き出しも一緒に移動（仕様4-2） */
export function movePanel(doc: ProjectDoc, panelId: string, dx: number, dy: number) {
  const p = doc.panels[panelId];
  if (!p || p.locked) return;
  p.points = p.points.map((v) => ({ x: v.x + dx, y: v.y + dy }));
  for (const mid of p.memberIds) {
    const f = doc.figures[mid];
    if (f) { f.x += dx; f.y += dy; continue; }
    const b = doc.bubbles[mid];
    if (b) {
      b.x += dx; b.y += dy;
      b.tail = { x: b.tail.x + dx, y: b.tail.y + dy };
      continue;
    }
    const pt = doc.parts[mid];
    if (pt) { pt.x += dx; pt.y += dy; }
  }
}

/** コマの形を変える。所属要素の大きさは変えない（仕様4-2） */
export function setPanelPoints(doc: ProjectDoc, panelId: string, points: Vec[]) {
  const p = doc.panels[panelId];
  if (!p || p.locked) return;
  p.points = points;
}

export function deletePanel(doc: ProjectDoc, panelId: string) {
  const p = doc.panels[panelId];
  if (!p) return;
  const page = doc.pages[p.pageId];
  page.panelIds = page.panelIds.filter((id) => id !== panelId);
  delete doc.panels[panelId];
  reassignMembers(doc, page.id);
}

export function panelCenter(p: Panel): Vec {
  return centroid(p.points);
}

export function panelBBox(p: Panel): Rect {
  return bbox(p.points);
}

// ---------- 人物・吹き出し ----------

/** 所属判定に使う位置（人物は骨盤、吹き出しは中心） */
export function anchorOf(doc: ProjectDoc, id: string): Vec | null {
  const f = doc.figures[id];
  if (f) return figureVisibleCenter(f);
  const b = doc.bubbles[id];
  if (b) return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const p = doc.parts[id];
  if (p) return { x: p.x, y: p.y };
  return null;
}

function elementOf(doc: ProjectDoc, id: string) {
  return doc.figures[id] ?? doc.bubbles[id] ?? doc.parts[id] ?? null;
}

/** 置いた位置から所属コマを自動で決め直す（仕様6-2） */
export function autoAssign(doc: ProjectDoc, id: string) {
  const el = elementOf(doc, id);
  const pos = anchorOf(doc, id);
  if (!el || !pos) return;
  if (el.panelFixed && (!el.panelId || doc.panels[el.panelId])) return; // 手動で決めた所属は保つ
  const next = findPanelAt(doc, el.pageId, pos);
  if (next === el.panelId) return;
  if (el.panelId && doc.panels[el.panelId]) {
    const old = doc.panels[el.panelId];
    old.memberIds = old.memberIds.filter((m) => m !== id);
  }
  el.panelId = next;
  if (next) doc.panels[next].memberIds.push(id);
}

/** 新しい人物・パーツ・吹き出しが入るコマ（placeIn と同じ決め方）。コマが無ければ null */
export function placeTarget(doc: ProjectDoc, pageId: string, pos: Vec): string | null {
  const pid = findPanelAt(doc, pageId, pos);
  if (pid) return pid;
  let best: string | null = null, bestD = Infinity;
  for (const id of doc.pages[pageId].panelIds) {
    const b = bbox(doc.panels[id].points);
    const d = Math.hypot(b.x + b.w / 2 - pos.x, b.y + b.h / 2 - pos.y);
    if (d < bestD) { bestD = d; best = id; }
  }
  return best;
}

/**
 * 新しく置く素材の基準点。
 * コマ拡大編集中（focusPanelId あり）は、いま開いているコマに必ず入れる：
 * 画面のまん中がそのコマの中ならその位置、外ならそのコマの中央。
 * ページ全体の編集では、今までどおり画面のまん中の位置。
 */
export function placePoint(doc: ProjectDoc, pageId: string, center: Vec, focusPanelId?: string | null): Vec {
  const focus = focusPanelId ? doc.panels[focusPanelId] : undefined;
  if (!focus || !doc.pages[pageId]?.panelIds.includes(focus.id)) return center;
  if (findPanelAt(doc, pageId, center) === focus.id) return center;
  const b = bbox(focus.points);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

/** 置き場所：指定位置がコマの中ならそこ、コマの外なら一番近いコマの中央 */
function placeIn(doc: ProjectDoc, pageId: string, pos: Vec): { pos: Vec; box: Rect | null } {
  const pid = findPanelAt(doc, pageId, pos);
  if (pid) return { pos, box: bbox(doc.panels[pid].points) };
  let best: Rect | null = null, bestD = Infinity;
  for (const id of doc.pages[pageId].panelIds) {
    const b = bbox(doc.panels[id].points);
    const d = Math.hypot(b.x + b.w / 2 - pos.x, b.y + b.h / 2 - pos.y);
    if (d < bestD) { bestD = d; best = b; }
  }
  return best ? { pos: { x: best.x + best.w / 2, y: best.y + best.h / 2 }, box: best } : { pos, box: null };
}

export function addFigure(doc: ProjectDoc, pageId: string, at: Vec, characterId: string | null): string {
  const { pos, box } = placeIn(doc, pageId, at);
  const scale = box ? Math.max(0.2, Math.min(2, (box.h * 0.7) / 300)) : 0.6;
  const view: FigureView = 'front';
  const fig: Figure = {
    id: newId('fig'),
    pageId,
    characterId,
    panelId: null,
    x: pos.x,
    y: pos.y + 40 * scale,
    scale,
    rotation: 0,
    flipX: false,
    view,
    framing: 'full',
    pose: { preset: 'stand', joints: jointsFor('stand', view) },
    locked: false,
  };
  doc.figures[fig.id] = fig;
  insertBelowBubbles(doc, pageId, fig.id);
  autoAssign(doc, fig.id);
  return fig.id;
}

/** 基本の重なり順：人物・パーツは吹き出しより奥 */
function insertBelowBubbles(doc: ProjectDoc, pageId: string, id: string) {
  const page = doc.pages[pageId];
  const firstBubble = page.layerOrder.findIndex((x) => !!doc.bubbles[x]);
  if (firstBubble < 0) page.layerOrder.push(id);
  else page.layerOrder.splice(firstBubble, 0, id);
}

/** 写す範囲を変える。見えている部分の大きさと中心は保つ（バストアップにすると自動で大きく見える） */
export function setFraming(doc: ProjectDoc, id: string, framing: Framing) {
  const f = doc.figures[id];
  if (!f || (f.framing ?? 'full') === framing) return;
  const before = visibleBounds(f.view, figJoints(f), cropOf(f));
  const center = figureVisibleCenter(f);
  const after = visibleBounds(f.view, figJoints(f), framing);
  const ratio = Math.max(before.w, before.h) / Math.max(1, Math.max(after.w, after.h));
  f.framing = framing;
  delete f.crop;
  f.scale = Math.max(0.12, Math.min(4, f.scale * ratio));
  const newCenter = localToPage(f, { x: after.x + after.w / 2, y: after.y + after.h / 2 });
  f.x += center.x - newCenter.x;
  f.y += center.y - newCenter.y;
}

// ---------- パーツ ----------

export function addPart(doc: ProjectDoc, pageId: string, at: Vec, kind: PartKind, characterId: string | null): string {
  const { pos, box } = placeIn(doc, pageId, at);
  const b = partBounds(kind);
  const scale = box ? Math.max(0.2, Math.min(4, Math.min((box.h * 0.6) / b.h, (box.w * 0.6) / b.w))) : 1;
  const p: PartCloseup = { id: newId('prt'), pageId, panelId: null, characterId, kind, x: pos.x, y: pos.y, scale, rotation: 0, flipX: false, locked: false };
  doc.parts[p.id] = p;
  insertBelowBubbles(doc, pageId, p.id);
  autoAssign(doc, p.id);
  return p.id;
}

export function updatePart(doc: ProjectDoc, id: string, patch: Partial<PartCloseup>) {
  const p = doc.parts[id];
  if (p) Object.assign(p, patch);
}

/** 吹き出しの左右反転：しっぽを反対側へ移し、形も鏡写しにする */
export function flipBubble(doc: ProjectDoc, id: string) {
  const b = doc.bubbles[id];
  if (!b) return;
  const cx = b.x + b.w / 2;
  b.tail = { x: 2 * cx - b.tail.x, y: b.tail.y };
  b.flipX = !b.flipX;
}

export function addBubble(doc: ProjectDoc, pageId: string, at: Vec): string {
  const placed = placeIn(doc, pageId, at);
  const box = placed.box;
  let w = box ? Math.max(90, Math.min(240, box.w * 0.3)) : 150;
  let h = w * 1.4;
  if (box && h > box.h * 0.8) {
    h = Math.max(80, box.h * 0.8);
    w = Math.max(70, h / 1.4);
  }
  // 日本の漫画は右上から読むので、コマの右上寄りに置く（人物を隠さないように）
  const pos = box
    ? { x: Math.min(box.x + box.w - w / 2 - box.w * 0.05, Math.max(box.x + w / 2, box.x + box.w * 0.78)), y: box.y + Math.max(h / 2 + box.h * 0.06, box.h * 0.38) }
    : placed.pos;
  const tailTarget = box ? { x: box.x + box.w * 0.5, y: box.y + box.h * 0.55 } : { x: pos.x - w * 0.35, y: pos.y + h };
  const b: Bubble = {
    id: newId('bub'),
    pageId,
    panelId: null,
    shape: 'ellipse',
    x: pos.x - w / 2,
    y: pos.y - h / 2,
    w,
    h,
    tail: tailTarget,
    tailType: 'normal',
    flipX: false,
    speakerId: null,
    text: '',
    locked: false,
  };
  doc.bubbles[b.id] = b;
  doc.pages[pageId].layerOrder.push(b.id);
  autoAssign(doc, b.id);
  return b.id;
}

// ---------- 1.36.0：擬音の置き場所・声の大きさ・吹き出しの置き方 ----------

/** 擬音の置き場所かどうか（吹き出しの仕組みを使うが、話者・セリフ一覧には入れない） */
export const isSfx = (b: Bubble | undefined | null) => !!b && b.shape === 'sfx';

export const SFX_STYLES: { id: SfxStyle; name: string; sheet: string }[] = [
  { id: 'bold', name: '太く角ばる', sheet: '太く角ばった描き文字（衝撃・迫力）' },
  { id: 'thin', name: '細く丸い', sheet: '細く丸い描き文字（静か・かわいい）' },
  { id: 'slant', name: '傾ける', sheet: '傾けた描き文字（勢い・スピード）' },
  { id: 'faded', name: 'かすれ', sheet: 'かすれた描き文字（消えていく音・遠さ）' },
  { id: 'outline', name: '白抜き', sheet: '白抜きの描き文字（ベタの上でも読める）' },
];

export const SFX_WORDS: { word: string; use: string }[] = [
  { word: 'ドン！', use: '衝撃・登場' },
  { word: 'ゴゴゴ', use: '圧・迫る気配' },
  { word: 'ザワザワ', use: '人の多さ・ざわめき' },
  { word: 'バタン', use: '扉・倒れる' },
  { word: 'キラキラ', use: '光・ときめき' },
  { word: 'シーン', use: '静けさ' },
  { word: 'ドクン', use: '心臓・緊張' },
  { word: 'ガーン', use: 'ショック' },
];

export function addSfx(doc: ProjectDoc, pageId: string, at: Vec, word = ''): string {
  const placed = placeIn(doc, pageId, at);
  const box = placed.box;
  const w = box ? Math.max(90, Math.min(320, box.w * 0.36)) : 180;
  const h = w * 0.55;
  const pos = box ? { x: box.x + box.w * 0.7, y: box.y + Math.max(h / 2 + box.h * 0.06, box.h * 0.2) } : placed.pos;
  const b: Bubble = {
    id: newId('sfx'),
    pageId,
    panelId: null,
    shape: 'sfx',
    x: pos.x - w / 2,
    y: pos.y - h / 2,
    w,
    h,
    tail: { x: pos.x, y: pos.y },
    tailType: 'none',
    flipX: false,
    speakerId: null,
    text: '',
    dialogue: word,
    sfxStyle: 'bold',
    locked: false,
  };
  doc.bubbles[b.id] = b;
  doc.pages[pageId].layerOrder.push(b.id);
  autoAssign(doc, b.id);
  return b.id;
}

export const VOICES: { id: Voice | 'normal'; name: string; scale: number; sheet: string }[] = [
  { id: 'small', name: '小声', scale: 0.75, sheet: '小声（小さく細い文字）' },
  { id: 'normal', name: 'ふつう', scale: 1, sheet: '' },
  { id: 'loud', name: '大声', scale: 1.35, sheet: '大声（太く大きな文字）' },
];

/** 声の大きさ：吹き出しの大きさを3段で切り替える（中心はそのまま）。あとで手でも変えられる */
export function setVoice(doc: ProjectDoc, id: string, voice: Voice | null) {
  const b = doc.bubbles[id];
  if (!b || b.locked || isSfx(b)) return;
  const sc = (v: Voice | undefined | null) => VOICES.find((x) => x.id === (v ?? 'normal'))!.scale;
  const k = sc(voice) / sc(b.voice);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  b.w *= k;
  b.h *= k;
  b.x = cx - b.w / 2;
  b.y = cy - b.h / 2;
  if (voice) b.voice = voice;
  else delete b.voice;
}

/** 縦長の楕円にする（縦書きの長いセリフ向け） */
export function makeTallBubble(doc: ProjectDoc, id: string) {
  const b = doc.bubbles[id];
  if (!b || b.locked) return;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const area = b.w * b.h;
  b.shape = 'ellipse';
  b.h = Math.sqrt(area * 1.9);
  b.w = area / b.h;
  b.x = cx - b.w / 2;
  b.y = cy - b.h / 2;
}

export function setBubbleOverflow(doc: ProjectDoc, id: string, on: boolean) {
  const b = doc.bubbles[id];
  if (!b) return;
  if (on) b.overflow = true;
  else delete b.overflow;
}

/** コマをまたぐ：どのコマにも属さない吹き出しにする（どのコマの枠でも切られない） */
export function bridgeBubble(doc: ProjectDoc, id: string) {
  setOwnerPanel(doc, id, null);
}

/** 画面外の声：しっぽを、いちばん近いコマの辺の外へ向ける */
export function setOffscreen(doc: ProjectDoc, id: string, on: boolean) {
  const b = doc.bubbles[id];
  if (!b) return;
  if (!on) {
    delete b.offscreen;
    return;
  }
  b.offscreen = true;
  if (b.tailType === 'none') b.tailType = 'normal';
  const p = b.panelId ? doc.panels[b.panelId] : null;
  if (!p) return;
  const r = bbox(p.points);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const out = Math.max(30, Math.min(b.w, b.h) * 0.45);
  const d = [
    { k: 'left', v: cx - r.x }, { k: 'right', v: r.x + r.w - cx }, { k: 'top', v: cy - r.y }, { k: 'bottom', v: r.y + r.h - cy },
  ].sort((a, c) => a.v - c.v)[0].k;
  b.tail =
    d === 'left' ? { x: r.x - out, y: cy }
    : d === 'right' ? { x: r.x + r.w + out, y: cy }
    : d === 'top' ? { x: cx, y: r.y - out }
    : { x: cx, y: r.y + r.h + out };
}

/** 2つの吹き出しをつなげる（連結）。null で外す */
export function linkBubble(doc: ProjectDoc, id: string, to: string | null) {
  const b = doc.bubbles[id];
  if (!b) return;
  if (!to || to === id || !doc.bubbles[to] || doc.bubbles[to].pageId !== b.pageId) {
    delete b.linkTo;
    return;
  }
  // 相手から自分へのつなぎがあれば外す（向きは1つだけ）
  if (doc.bubbles[to].linkTo === id) delete doc.bubbles[to].linkTo;
  b.linkTo = to;
}

export function moveElement(doc: ProjectDoc, id: string, dx: number, dy: number) {
  const f = doc.figures[id];
  if (f) {
    if (f.locked) return;
    f.x += dx; f.y += dy;
    return;
  }
  const b = doc.bubbles[id];
  if (b) {
    if (b.locked) return;
    b.x += dx; b.y += dy;
    b.tail = { x: b.tail.x + dx, y: b.tail.y + dy };
    return;
  }
  const p = doc.parts[id];
  if (p && !p.locked) {
    p.x += dx; p.y += dy;
  }
}

export function updateFigure(doc: ProjectDoc, id: string, patch: Partial<Figure>) {
  const f = doc.figures[id];
  if (f) Object.assign(f, patch);
}

export function updateBubble(doc: ProjectDoc, id: string, patch: Partial<Bubble>) {
  const b = doc.bubbles[id];
  if (b) Object.assign(b, patch);
}

/** 吹き出しの話者を決める：キャラID／'narration'（話者なし）／null（未設定） */
export function setSpeaker(doc: ProjectDoc, id: string, v: string | 'narration' | null) {
  const b = doc.bubbles[id];
  if (!b) return;
  if (v === 'narration') {
    b.speakerId = null;
    b.narration = true;
  } else {
    b.speakerId = v;
    delete b.narration;
  }
}

/** 吹き出しのセリフを決める。空白だけなら消す（未入力に戻す） */
export function setDialogue(doc: ProjectDoc, id: string, text: string) {
  const b = doc.bubbles[id];
  if (!b) return;
  const t = text.replace(/\r\n?/g, '\n').replace(/^\s+|\s+$/g, '');
  if (t) b.dialogue = t;
  else delete b.dialogue;
}

/** 話者の書き方：キャラID（A など）／ナレーション／未設定 */
export function speakerLabel(doc: ProjectDoc, b: Bubble): { text: string; kind: 'char' | 'narration' | 'unset' } {
  if (b.speakerId) {
    const c = doc.characters.find((x) => x.id === b.speakerId);
    if (c) return { text: c.label, kind: 'char' };
  }
  if (b.narration) return { text: 'ナレーション', kind: 'narration' };
  return { text: '未設定', kind: 'unset' };
}

/** ポーズを選ぶ（向きに合わせて正面用／横用の角度を使う） */
export function setPose(doc: ProjectDoc, id: string, presetId: string) {
  const f = doc.figures[id];
  if (!f) return;
  const p = poseById(presetId);
  if (p.view) f.view = p.view;
  f.pose = { preset: p.id, joints: jointsFor(p.id, f.view) };
}

/** 向きを変える（ポーズはそのまま、向きに合う角度に切り替える） */
export function setView(doc: ProjectDoc, id: string, view: FigureView) {
  const f = doc.figures[id];
  if (!f) return;
  f.view = view;
  // 手で調整したポーズは角度をそのまま残す
  if (!f.pose.custom) f.pose = { preset: f.pose.preset, joints: jointsFor(f.pose.preset, view) };
}

export function setBubbleShape(doc: ProjectDoc, id: string, shape: BubbleShape, tailType?: TailType) {
  const b = doc.bubbles[id];
  if (!b) return;
  b.shape = shape;
  if (tailType) b.tailType = tailType;
}

export function deleteElement(doc: ProjectDoc, id: string) {
  const el = elementOf(doc, id);
  if (!el) return;
  if (el.panelId && doc.panels[el.panelId]) {
    const p = doc.panels[el.panelId];
    p.memberIds = p.memberIds.filter((m) => m !== id);
  }
  const page = doc.pages[el.pageId];
  if (page) page.layerOrder = page.layerOrder.filter((x) => x !== id);
  delete doc.figures[id];
  delete doc.bubbles[id];
  delete doc.parts[id];
  // つなげていた相手から、つなぎを外す
  for (const b of Object.values(doc.bubbles)) if (b.linkTo === id) delete b.linkTo;
}

// ---------- キャラクター（作品ごと） ----------

export function nextLabel(doc: ProjectDoc): string {
  const used = new Set(doc.characters.map((c) => c.label));
  for (let i = 0; i < 26 * 27; i++) {
    const l = i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26));
    if (!used.has(l)) return l;
  }
  return newId('c');
}

export function addCharacter(doc: ProjectDoc, name: string): string {
  const c: Character = { id: newId('chr'), label: nextLabel(doc), name };
  doc.characters.push(c);
  return c.id;
}

export function updateCharacter(doc: ProjectDoc, id: string, patch: Partial<Pick<Character, 'label' | 'name' | 'look'>>) {
  const c = doc.characters.find((x) => x.id === id);
  if (c) Object.assign(c, patch);
}

/** キャラ削除：その人物・吹き出しは「未設定」に戻す（人物や吹き出し自体は消さない） */
export function deleteCharacter(doc: ProjectDoc, id: string) {
  doc.characters = doc.characters.filter((c) => c.id !== id);
  for (const f of Object.values(doc.figures)) if (f.characterId === id) f.characterId = null;
  for (const b of Object.values(doc.bubbles)) if (b.speakerId === id) b.speakerId = null;
  for (const p of Object.values(doc.parts)) if (p.characterId === id) p.characterId = null;
}

/** 関節を1か所動かす（手で調整したポーズとして記録） */
export function setJoint(doc: ProjectDoc, id: string, patch: Partial<PoseJoints>) {
  const f = doc.figures[id];
  if (!f) return;
  f.pose = { preset: f.pose.preset, joints: { ...f.pose.joints, ...patch }, custom: true };
}

// ---------- 第2段階 2-B：重なり順・ロック・所属コマ ----------

export type LayerMove = 'front' | 'forward' | 'backward' | 'back';

/** 人物・パーツ・吹き出しの重なり順を変える（ページ内） */
export function reorderElement(doc: ProjectDoc, id: string, move: LayerMove) {
  const el = elementOf(doc, id);
  if (!el) return;
  const order = doc.pages[el.pageId].layerOrder;
  const i = order.indexOf(id);
  if (i < 0) return;
  order.splice(i, 1);
  const j = move === 'front' ? order.length : move === 'back' ? 0 : move === 'forward' ? Math.min(order.length, i + 1) : Math.max(0, i - 1);
  order.splice(j, 0, id);
}

/** コマどうしの重なり順を変える（コマの描く順番） */
export function reorderPanel(doc: ProjectDoc, id: string, move: LayerMove) {
  const p = doc.panels[id];
  if (!p) return;
  const order = doc.pages[p.pageId].panelIds;
  const i = order.indexOf(id);
  order.splice(i, 1);
  const j = move === 'front' ? order.length : move === 'back' ? 0 : move === 'forward' ? Math.min(order.length, i + 1) : Math.max(0, i - 1);
  order.splice(j, 0, id);
}

export function setLocked(doc: ProjectDoc, id: string, locked: boolean) {
  const t = doc.panels[id] ?? elementOf(doc, id);
  if (t) t.locked = locked;
}

/** 所属コマを手動で決める（panelId=null で「どのコマにも属さない」） */
export function setOwnerPanel(doc: ProjectDoc, id: string, panelId: string | null) {
  const el = elementOf(doc, id);
  if (!el) return;
  if (el.panelId && doc.panels[el.panelId]) {
    const old = doc.panels[el.panelId];
    old.memberIds = old.memberIds.filter((m) => m !== id);
  }
  el.panelId = panelId;
  el.panelFixed = true;
  if (panelId) doc.panels[panelId].memberIds.push(id);
}

/** 所属コマを自動に戻す（位置から決め直す） */
export function setOwnerAuto(doc: ProjectDoc, id: string) {
  const el = elementOf(doc, id);
  if (!el) return;
  el.panelFixed = false;
  autoAssign(doc, id);
}

export function setAllowOverflow(doc: ProjectDoc, panelId: string, allow: boolean) {
  const p = doc.panels[panelId];
  if (p) p.allowOverflow = allow;
}

/** 切れ目を手で調整する（大きさ・位置はそのまま） */
export function setCrop(doc: ProjectDoc, id: string, crop: Crop) {
  const f = doc.figures[id];
  if (!f) return;
  if (crop.top === null && crop.bottom === null) {
    f.framing = 'full';
    delete f.crop;
    return;
  }
  f.framing = 'custom';
  f.crop = crop;
}

// ---------- 第2段階 2-C：構図プリセット ----------

export type Composition = 'long' | 'full' | 'knee' | 'bust' | 'upper' | 'face' | 'closeup' | 'extreme';

export const COMPOSITIONS: { id: Composition; name: string; note: string }[] = [
  { id: 'full', name: '全身', note: 'コマの中に全身が入る大きさ' },
  { id: 'upper', name: '上半身', note: '腰から上。切れ目はコマの下の枠に隠す' },
  { id: 'face', name: '顔のアップ', note: '頭と肩。切れ目はコマの下の枠に隠す' },
  { id: 'extreme', name: '超アップ', note: '顔がコマからはみ出すくらいの大きさ' },
];

/**
 * ショット7段階（1.37.0）：引き（ロング）→ 寄り（目だけ・部分）。人物を選んだときの帯で1回押すと切り替わる。
 * 目だけ・部分は、その人のパーツ（目元・手）に置き換える。
 */
export type Shot = 'long' | 'full' | 'knee' | 'bust' | 'face' | 'eyes' | 'part';
export const SHOTS: { id: Shot; name: string; short: string; note: string }[] = [
  { id: 'long', name: 'ロング', short: 'ロング', note: '場所と人物。人物は小さく' },
  { id: 'full', name: '全身', short: '全身', note: '頭から足まで' },
  { id: 'knee', name: '膝上', short: '膝上', note: '膝から上' },
  { id: 'bust', name: 'バストアップ', short: 'バスト', note: '胸から上。会話の基本' },
  { id: 'face', name: '顔アップ', short: '顔', note: '頭と肩。感情' },
  { id: 'eyes', name: '目だけ', short: '目だけ', note: '目元のパーツに置き換え。決意・緊張' },
  { id: 'part', name: '部分', short: '部分', note: '手のパーツに置き換え。小物・伏線' },
];

/** 人物の今のショット（帯でどれを光らせるか）。手で変えたときは近いものか null */
export function shotOf(f: Figure): Shot | null {
  const c = f.crop ?? (f.framing === 'bust' ? { top: null, bottom: 0.52 } : f.framing === 'upper' ? { top: null, bottom: 0.02 } : null);
  if (!c || (c.top === null && c.bottom === null)) return f.shot === 'long' ? 'long' : 'full';
  if (c.top !== null) return null;
  const b = c.bottom ?? 0;
  if (b < -0.3) return 'knee';
  if (b < 0.3) return null;
  if (b < 0.65) return 'bust';
  return 'face';
}

/** ショットを当てる。目だけ・部分は、人物を消してパーツを置き、そのIDを返す */
export function applyShot(doc: ProjectDoc, id: string, shot: Shot): string {
  const f = doc.figures[id];
  if (!f || f.locked) return id;
  if (shot === 'eyes' || shot === 'part') {
    const page = doc.pages[f.pageId];
    const owner = f.panelId && doc.panels[f.panelId] ? doc.panels[f.panelId] : null;
    const P: Rect = owner ? bbox(owner.points) : { x: 0, y: 0, w: page.width, h: page.height };
    const kind: PartKind = shot === 'eyes' ? 'eyes' : 'hand-open';
    const b = partBounds(kind);
    const scale = shot === 'eyes' ? Math.min((P.w * 0.86) / b.w, (P.h * 0.8) / b.h) : Math.min((P.h * 0.75) / b.h, (P.w * 0.75) / b.w);
    const center = { x: P.x + P.w / 2, y: P.y + P.h / 2 };
    const pid = addPart(doc, f.pageId, center, kind, f.characterId);
    const pt = doc.parts[pid];
    pt.scale = Math.max(0.2, Math.min(8, scale));
    pt.x = center.x - (b.x + b.w / 2) * pt.scale;
    pt.y = center.y - (b.y + b.h / 2) * pt.scale;
    pt.flipX = shot === 'part' ? f.flipX : false;
    if (owner && pt.panelId !== owner.id) setOwnerPanel(doc, pid, owner.id);
    deleteElement(doc, id);
    return pid;
  }
  composeFigure(doc, id, shot === 'face' ? 'closeup' : shot);
  return id;
}

/**
 * 人物をコマに合わせて配置する（切れ目・大きさ・位置をまとめて決める）。
 * 置いたあとは自由に動かしたり、切れ目モードで調整したりできる。
 */
export function composeFigure(doc: ProjectDoc, id: string, comp: Composition) {
  const f = doc.figures[id];
  if (!f || f.locked) return;
  const page = doc.pages[f.pageId];
  const owner = f.panelId && doc.panels[f.panelId] ? doc.panels[f.panelId] : null;
  const P: Rect = owner ? bbox(owner.points) : { x: 0, y: 0, w: page.width, h: page.height };

  const crop: Crop =
    comp === 'full' || comp === 'long' ? { top: null, bottom: null }
    : comp === 'knee' ? { top: null, bottom: -0.62 }
    : comp === 'upper' ? { top: null, bottom: 0.02 }
    : comp === 'bust' ? { top: null, bottom: 0.52 }
    : comp === 'face' || comp === 'closeup' ? { top: null, bottom: 0.78 }
    : { top: null, bottom: 0.94 };
  if (crop.bottom === null) {
    f.framing = 'full';
    delete f.crop;
  } else {
    f.framing = 'custom';
    f.crop = crop;
  }
  if (comp === 'long') f.shot = 'long';
  else delete f.shot;
  f.rotation = 0;

  const vb = visibleBounds(f.view, figJoints(f), crop);
  let scale: number;
  if (comp === 'extreme') scale = (P.h * 1.35) / vb.h;
  else if (comp === 'long') scale = Math.min((P.h * 0.36) / vb.h, (P.w * 0.3) / vb.w);
  // 顔アップ（ショットの帯）：顔の大きさを優先し、肩はコマの左右で切れてよい
  else if (comp === 'closeup') scale = Math.min((P.h * 0.95) / vb.h, (P.w * 1.5) / vb.w);
  else if (comp === 'bust') scale = Math.min((P.h * 0.92) / vb.h, (P.w * 1.15) / vb.w);
  else {
    const k = comp === 'full' ? 0.85 : 0.95;
    scale = Math.min((P.h * k) / vb.h, (P.w * 0.9) / vb.w);
  }
  f.scale = Math.max(0.12, Math.min(8, scale));

  // 見えている部分の中心・下端をコマに合わせる
  const center = localToPage(f, { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 });
  const target = { x: P.x + P.w / 2, y: P.y + P.h / 2 };
  if (comp === 'long') {
    // 足元をコマの下の方に（上に空間＝場所を見せる）
    const bottom = localToPage(f, { x: vb.x + vb.w / 2, y: vb.y + vb.h });
    target.y = P.y + P.h * 0.88 - (bottom.y - center.y);
  }
  if (comp === 'upper' || comp === 'face' || comp === 'closeup' || comp === 'knee' || comp === 'bust') {
    // 切れ目（見えている部分の下端）がコマの下の枠より少し下に来るように
    const bottom = localToPage(f, { x: vb.x + vb.w / 2, y: vb.y + vb.h });
    target.y = P.y + P.h + P.h * 0.02 - (bottom.y - center.y);
  }
  f.x += target.x - center.x;
  f.y += target.y - center.y;
  // 所属コマはそのまま（中心がコマの外に出ても変えない）
}

/** 体型（ふつう・3頭身・2頭身）を変える。足元（見えている部分の下端）の位置はそのまま */
export function setBodyType(doc: ProjectDoc, id: string, body: BodyType | null) {
  const f = doc.figures[id];
  if (!f || f.locked) return;
  const before = visibleBounds(f.view, figJoints(f), cropOf(f));
  const b0 = localToPage(f, { x: before.x + before.w / 2, y: before.y + before.h });
  if (body) f.body = body;
  else delete f.body;
  const after = visibleBounds(f.view, figJoints(f), cropOf(f));
  const b1 = localToPage(f, { x: after.x + after.w / 2, y: after.y + after.h });
  f.x += b0.x - b1.x;
  f.y += b0.y - b1.y;
}

// ---------- 第2段階 2-C：コマのカメラ指定（絵は変えず、補助情報シートに書く） ----------

export const CAMERAS: { id: string; name: string; note: string }[] = [
  { id: 'high', name: '俯瞰', note: '上から見下ろす' },
  { id: 'low', name: 'あおり', note: '下から見上げる' },
  { id: 'dutch', name: '斜め視点', note: '画面を傾けた構図' },
  { id: 'side', name: '横から', note: '真横から見る' },
  { id: 'back', name: '背後から', note: '人物の後ろから見る' },
  { id: 'over-shoulder', name: '肩越し', note: '手前の人物の肩越しに見る' },
];

export function cameraName(id: string | undefined | null) {
  return CAMERAS.find((c) => c.id === id)?.name ?? null;
}

// ---------- 1.35.0：コマの背景と枠 ----------

export const PANEL_BGS: { id: PanelBg; name: string; use: string; sheet: string }[] = [
  { id: 'blank', name: '白場', use: '会話・余韻', sheet: '白場（背景を描かない。人物と吹き出しだけ。会話・余韻）' },
  { id: 'gradient', name: 'グラデ', use: '夕方・回想', sheet: 'グラデーション（上から暗くなる。夕方・回想の空気）' },
  { id: 'beta', name: 'ベタ', use: '夜・心象', sheet: 'ベタ（黒く塗りつぶす。夜・心象。人物と吹き出しは白く抜く）' },
  { id: 'speed', name: '集中線', use: '注目・驚き', sheet: '集中線（人物に向かう放射状の線。注目・驚きの一瞬）' },
  { id: 'tone', name: '柄トーン', use: '気分・場所', sheet: '柄トーン（点の模様。気分・場所の記号）' },
  { id: 'silhouette', name: 'シルエット', use: '正体を隠す', sheet: 'シルエット（人物を黒く塗りつぶす。正体を隠す・距離感）' },
];

export function panelBgName(id: PanelBg | undefined | null) {
  return PANEL_BGS.find((b) => b.id === id)?.name ?? null;
}

export function setPanelBg(doc: ProjectDoc, panelId: string, bg: PanelBg | null) {
  const p = doc.panels[panelId];
  if (!p) return;
  if (bg) p.bg = bg;
  else delete p.bg;
}

export function setPanelFrame(doc: ProjectDoc, panelId: string, frameless: boolean) {
  const p = doc.panels[panelId];
  if (!p) return;
  if (frameless) p.frame = 'none';
  else delete p.frame;
}

export function setCamera(doc: ProjectDoc, panelId: string, camera: string | null) {
  const p = doc.panels[panelId];
  if (!p) return;
  if (camera) p.camera = camera;
  else delete p.camera;
}


/**
 * 置いたばかりの人物が、同じコマの人物とほぼ重なっていたら、横へずらす（1.11.0）。
 * まん中 → 右 → 左 → もっと右 → もっと左 の順に、空いている所を探す。コマの外には出さない。
 */
export function nudgeNewFigure(doc: ProjectDoc, id: string) {
  const f = doc.figures[id];
  if (!f) return;
  const box = (g: Figure) => bbox(figureCorners(g));
  const mine = box(f);
  const others = Object.values(doc.figures)
    .filter((g) => g.id !== id && g.pageId === f.pageId && g.panelId === f.panelId)
    .map(box);
  if (others.length === 0) return;
  const overlap = (x: number) => {
    const l = mine.x + (x - f.x), r = l + mine.w;
    return others.some((o) => Math.min(r, o.x + o.w) - Math.max(l, o.x) > mine.w * 0.5 && Math.min(mine.y + mine.h, o.y + o.h) - Math.max(mine.y, o.y) > mine.h * 0.3);
  };
  if (!overlap(f.x)) return;
  const area = f.panelId && doc.panels[f.panelId] ? bbox(doc.panels[f.panelId].points) : { x: 0, y: 0, w: doc.pages[f.pageId].width, h: doc.pages[f.pageId].height };
  const step = mine.w * 0.95;
  const inside = (x: number) => mine.x + (x - f.x) >= area.x - mine.w * 0.15 && mine.x + (x - f.x) + mine.w <= area.x + area.w + mine.w * 0.15;
  for (const k of [1, -1, 2, -2, 3, -3]) {
    const x = f.x + step * k;
    if (inside(x) && !overlap(x)) {
      f.x = x;
      autoAssign(doc, id);
      return;
    }
  }
}
