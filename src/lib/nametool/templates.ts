import { GUTTER_X, GUTTER_Y, PAGE_MARGIN_X, PAGE_MARGIN_Y } from './constants';
import type { PanelBg, Vec } from './types';

/**
 * コマ割りテンプレート。
 * 1.35.0〜：「基本」（これまでの14種）に加え、目的別（導入・会話・動き・見せ場・間と情報）の型を足した。
 * 型は「段（rows）」と「列（cols）」の入れ子で書く。区切りは傾けられる（tilt）ので、斜めのコマも作れる。
 * コマごとに「枠なし」「背景」「はみ出し許可（ぶち抜き）」を最初から付けられる。
 * 適用後はユーザーが自由に手動編集する（仕様4-2）。
 * 型の考え方は、マンガの一般的なコマ割りの型を参考に、このアプリ用に描き直したもの。
 */
export type TemplateGroup = 'basic' | 'intro' | 'talk' | 'action' | 'climax' | 'pause';

export const TEMPLATE_GROUPS: { id: TemplateGroup; name: string; note: string }[] = [
  { id: 'basic', name: '基本', note: 'まっすぐな段と列のコマ割り' },
  { id: 'intro', name: '導入', note: '場面の始まり。大きな引きのコマで「どこ・だれ」を見せる' },
  { id: 'talk', name: '会話', note: '同じくらいの大きさのコマを並べ、テンポよく読ませる' },
  { id: 'action', name: '動き', note: '斜めの区切りで勢いを出す' },
  { id: 'climax', name: '見せ場', note: '大ゴマ・ぶち抜き・集中線で一番見せたいコマを大きく' },
  { id: 'pause', name: '間・情報', note: '枠なし・白場・小ゴマで、間や情報を差し込む' },
];

/** コマに最初から付ける設定 */
export interface PanelMod {
  frame?: 'none';
  bg?: PanelBg;
  overflow?: boolean;
}

/** 葉（1つのコマ） */
export interface TLeaf {
  mod?: PanelMod;
}
/** 区切り：rows＝上から下へ段に分ける、cols＝左から右へ列に分ける */
export interface TSplit {
  dir: 'rows' | 'cols';
  sizes: number[];
  /** 区切りごとの傾き（ページの内側の幅・高さに対する割合）。rows：左を下げる＝正。cols：上を右へ＝正 */
  tilt?: number[];
  children: TNode[];
}
export type TNode = TLeaf | TSplit;

/** あとから重ねる小ゴマ（内側の範囲に対する割合 0〜1） */
export interface TInset {
  x: number;
  y: number;
  w: number;
  h: number;
  mod?: PanelMod;
}

export interface PanelTemplate {
  id: string;
  name: string;
  group: TemplateGroup;
  count: number;
  /** ひとこと（何に向く型か） */
  note?: string;
  root: TNode;
  insets?: TInset[];
}

/** これまでの書き方（段の高さの比率と、段の中の列の幅比率） */
function rowsTpl(rows: { h: number; cols: number[] }[]): TNode {
  return {
    dir: 'rows',
    sizes: rows.map((r) => r.h),
    children: rows.map((r): TNode => (r.cols.length === 1 ? {} : { dir: 'cols', sizes: r.cols, children: r.cols.map((): TNode => ({})) })),
  };
}

const L = (mod?: PanelMod): TLeaf => (mod ? { mod } : {});
const R = (sizes: number[], children: TNode[], tilt?: number[]): TSplit => ({ dir: 'rows', sizes, children, ...(tilt ? { tilt } : {}) });
const C = (sizes: number[], children: TNode[], tilt?: number[]): TSplit => ({ dir: 'cols', sizes, children, ...(tilt ? { tilt } : {}) });

const basic = (id: string, name: string, rows: { h: number; cols: number[] }[]): PanelTemplate => ({
  id,
  name,
  group: 'basic',
  count: rows.reduce((s, r) => s + r.cols.length, 0),
  root: rowsTpl(rows),
});

function countLeaves(n: TNode): number {
  return 'dir' in n ? n.children.reduce((s, c) => s + countLeaves(c), 0) : 1;
}
const tpl = (id: string, name: string, group: TemplateGroup, note: string, root: TNode, insets?: TInset[]): PanelTemplate => ({
  id,
  name,
  group,
  note,
  root,
  count: countLeaves(root) + (insets?.length ?? 0),
  ...(insets ? { insets } : {}),
});

export const TEMPLATES: PanelTemplate[] = [
  basic('t1', '1コマ', [{ h: 1, cols: [1] }]),
  basic('t2-v', '2段', [{ h: 1, cols: [1] }, { h: 1, cols: [1] }]),
  basic('t2-h', '左右2コマ', [{ h: 1, cols: [1, 1] }]),
  basic('t3-v', '3段', [{ h: 1, cols: [1] }, { h: 1, cols: [1] }, { h: 1, cols: [1] }]),
  basic('t3-top', '上大＋下2', [{ h: 1.2, cols: [1] }, { h: 1, cols: [1, 1] }]),
  basic('t3-bottom', '上2＋下大', [{ h: 1, cols: [1, 1] }, { h: 1.2, cols: [1] }]),
  basic('t4-v', '4コマ', [{ h: 1, cols: [1] }, { h: 1, cols: [1] }, { h: 1, cols: [1] }, { h: 1, cols: [1] }]),
  basic('t4-grid', '2×2', [{ h: 1, cols: [1, 1] }, { h: 1, cols: [1, 1] }]),
  basic('t4-mix', '上1＋中2＋下1', [{ h: 1, cols: [1] }, { h: 1, cols: [1, 1] }, { h: 1, cols: [1] }]),
  basic('t5-a', '2＋1＋2', [{ h: 1, cols: [1, 1.2] }, { h: 0.9, cols: [1] }, { h: 1, cols: [1.2, 1] }]),
  basic('t5-b', '1＋2＋2', [{ h: 1, cols: [1] }, { h: 1, cols: [1, 1] }, { h: 1, cols: [1, 1] }]),
  basic('t5-c', '1＋2＋1＋1', [{ h: 1.15, cols: [1] }, { h: 1, cols: [1, 1] }, { h: 1.35, cols: [1] }, { h: 0.95, cols: [1] }]),
  basic('t6-a', '3段×2', [{ h: 1, cols: [1, 1] }, { h: 1, cols: [1, 1] }, { h: 1, cols: [1, 1] }]),
  basic('t6-b', '3＋1＋2', [{ h: 1, cols: [1, 1, 1] }, { h: 1.1, cols: [1] }, { h: 1, cols: [1, 1] }]),

  // ---- 導入 ----
  tpl('i-wide', '大ゴマで場所見せ', 'intro', '最初の大ゴマで場所を見せ、下の2コマで人物へ', R([1.6, 1], [L(), C([1, 1], [L(), L()])])),
  tpl('i-zoom', '引き→寄りの3連', 'intro', '横長の引きのあと、縦長3コマで少しずつ寄る', R([1, 1.5], [L(), C([1, 1, 1], [L(), L(), L()])])),
  tpl('i-inset', '大ゴマ＋差し込み', 'intro', '大ゴマの隅に小ゴマを重ね、場所と人物を同時に見せる', R([2.2, 1], [L(), C([1, 1, 1], [L(), L(), L()])]), [{ x: 0.66, y: 0.03, w: 0.3, h: 0.22 }]),
  tpl('i-tall', '縦長の大ゴマ＋右2段', 'intro', '左の縦長で全身・建物の高さを見せる', C([1.3, 1], [L(), R([1, 1], [L(), L()])])),

  // ---- 会話 ----
  tpl('k-four', '会話4段', 'talk', '横長2段＋2分割2段。会話のテンポを一定に', R([1, 1, 1, 1], [L(), L(), C([1, 1], [L(), L()]), C([1, 1], [L(), L()])])),
  tpl('k-zoom', '会話・引きと寄り', 'talk', '引きで位置関係→寄りで表情', R([0.8, 1, 1.3], [L(), C([1, 1.3], [L(), L()]), L()])),
  tpl('k-side', '左2段＋右縦長', 'talk', '右の縦長に聞き手、左に話し手を並べる', C([1.3, 1], [R([1, 1], [L(), L()]), L()])),
  tpl('k-gap', '会話＋枠なしの間', 'talk', '会話の途中に、枠のない間のコマを1つ', R([1, 0.5, 1], [C([1, 1], [L(), L()]), L({ frame: 'none' }), C([1, 1], [L(), L()])])),

  // ---- 動き ----
  tpl('a-slant', '斜めの大ゴマ', 'action', '下の段を斜めに区切って勢いを出す', R([0.7, 1, 1.4], [L(), L(), C([1, 1], [L(), L()], [0.06])], [0, 0.05])),
  tpl('a-slant2', '斜め2分割＋特大', 'action', '上の斜め2コマで動き、下の特大コマで決める', R([1, 2.2], [C([1, 1], [L(), L()], [0.07]), L()])),
  tpl('a-wide', '横長＋斜めの縦長', 'action', '大きく動くコマと、細い斜めのコマを並べる', R([1, 2], [L(), C([2, 0.6], [L(), L()], [0.05])])),
  tpl('a-tilted', '傾いた大ゴマ', 'action', '大ゴマの上下を傾け、画面ごと揺らす', R([0.6, 1.6, 1], [C([2, 0.6], [L(), L()]), L(), C([1, 1], [L(), L()], [0.05])], [-0.04, 0.04])),

  // ---- 見せ場 ----
  tpl('c-butinuki', 'ぶち抜き', 'climax', '右の縦長コマから人物をはみ出させ、全身を見せる', C([1, 0.8], [R([1, 1, 1], [L(), L(), L()]), L({ overflow: true })])),
  tpl('c-big', '大ゴマ・人物はみ出し', 'climax', '上の大ゴマは枠からはみ出してよい', R([1.6, 1], [L({ overflow: true }), C([1, 1.4], [L(), L()])])),
  tpl('c-speed', '集中線の見せ場', 'climax', '下の大ゴマに集中線。驚き・注目の一瞬に', R([0.8, 2], [L(), L({ bg: 'speed' })])),
  tpl('c-up', 'ドアップの特大コマ', 'climax', '上の2コマでためて、下でドアップ', R([0.7, 2.3], [C([1.3, 1], [L(), L()]), L()])),
  tpl('c-beta', 'ベタで締める', 'climax', '大ゴマのあと、ベタのコマで余韻・不穏さを出す', R([2, 1], [L(), L({ bg: 'beta' })])),

  // ---- 間・情報 ----
  tpl('m-noframe', '枠なしの間', 'pause', '真ん中の枠なしコマで、時間が止まったような間', R([1, 0.8, 1], [L(), L({ frame: 'none' }), L()])),
  tpl('m-blank', '白場の間＋ベタの小ゴマ', 'pause', '背景を描かない白場のコマで間を取り、ベタの小ゴマで締める', R([1, 0.8, 1.2], [C([1.6, 0.6], [L(), L()]), L({ bg: 'blank' }), C([0.5, 1, 1], [L({ bg: 'beta' }), L(), L()])])),
  tpl('m-info', '情報枠＋縦長', 'pause', '左下の大きめのコマに、説明や画面（スマホなど）を', R([0.9, 1, 1.6], [C([1.3, 1], [L(), L()]), L(), C([2.2, 0.7], [L(), L()])])),
  tpl('m-small', '差し込み小ゴマ', 'pause', '小さなコマで、手元・小物のアップを差し込む', R([1, 0.8, 1.4], [L(), L(), C([1, 1], [L(), L()], [0.05])]), [
    { x: 0.04, y: 0.05, w: 0.22, h: 0.18 },
    { x: 0.68, y: 0.34, w: 0.24, h: 0.13 },
  ]),
  tpl('m-empty', '背景つなぎ・無人コマ', 'pause', '人のいない風景のコマで、場面を変える', R([0.8, 0.8, 1.6], [L({ bg: 'blank' }), L(), C([1, 1], [L(), L()])])),
];

export function templateById(id: string) {
  return TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];
}

export function templatesIn(group: TemplateGroup) {
  return TEMPLATES.filter((t) => t.group === group);
}

/** 型を当てはめたときの1コマ分（4頂点：左上→右上→右下→左下） */
export interface TemplatePanel {
  points: Vec[];
  mod?: PanelMod;
}

const lerp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/**
 * 区切りの位置（辺の長さ len に対する割合）。コマの大きさは「すき間を除いた長さ」を比率で分ける（これまでと同じ計算）。
 * 戻り値は区切り（すき間の中心）の位置。
 */
function cuts(sizes: number[], len: number, gap: number): number[] {
  const total = sizes.reduce((s, x) => s + x, 0);
  const usable = len - gap * (sizes.length - 1);
  const out: number[] = [];
  let cum = 0;
  for (let k = 1; k < sizes.length; k++) {
    cum += sizes[k - 1];
    out.push(((cum / total) * usable + (k - 0.5) * gap) / len);
  }
  return out;
}

function layoutNode(n: TNode, q: Vec[], innerW: number, innerH: number, out: TemplatePanel[]) {
  if (!('dir' in n)) {
    out.push({ points: q, ...(n.mod ? { mod: n.mod } : {}) });
    return;
  }
  const [tl, tr, br, bl] = q;
  const last = n.children.length - 1;
  if (n.dir === 'rows') {
    const len = (bl.y - tl.y + (br.y - tr.y)) / 2;
    const cs = cuts(n.sizes, len, GUTTER_Y);
    let top: Vec[] = [tl, tr];
    n.children.forEach((child, i) => {
      if (i === last) {
        layoutNode(child, [top[0], top[1], br, bl], innerW, innerH, out);
        return;
      }
      const t = (n.tilt?.[i] ?? 0) * (innerH / len);
      const l = lerp(tl, bl, cs[i] + t), r = lerp(tr, br, cs[i] - t);
      layoutNode(child, [top[0], top[1], { x: r.x, y: r.y - GUTTER_Y / 2 }, { x: l.x, y: l.y - GUTTER_Y / 2 }], innerW, innerH, out);
      top = [{ x: l.x, y: l.y + GUTTER_Y / 2 }, { x: r.x, y: r.y + GUTTER_Y / 2 }];
    });
  } else {
    const len = (tr.x - tl.x + (br.x - bl.x)) / 2;
    const cs = cuts(n.sizes, len, GUTTER_X);
    let left: Vec[] = [tl, bl];
    n.children.forEach((child, i) => {
      if (i === last) {
        layoutNode(child, [left[0], tr, br, left[1]], innerW, innerH, out);
        return;
      }
      const t = (n.tilt?.[i] ?? 0) * (innerW / len);
      const top = lerp(tl, tr, cs[i] + t), bot = lerp(bl, br, cs[i] - t);
      layoutNode(child, [left[0], { x: top.x - GUTTER_X / 2, y: top.y }, { x: bot.x - GUTTER_X / 2, y: bot.y }, left[1]], innerW, innerH, out);
      left = [{ x: top.x + GUTTER_X / 2, y: top.y }, { x: bot.x + GUTTER_X / 2, y: bot.y }];
    });
  }
}

/** テンプレートをページ寸法に当てはめ、各コマの4頂点（と最初から付ける設定）を返す */
export function layoutTemplate(t: PanelTemplate, pageW: number, pageH: number): TemplatePanel[] {
  const x = PAGE_MARGIN_X, y = PAGE_MARGIN_Y;
  const w = pageW - PAGE_MARGIN_X * 2;
  const h = pageH - PAGE_MARGIN_Y * 2;
  const out: TemplatePanel[] = [];
  layoutNode(t.root, [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], w, h, out);
  for (const s of t.insets ?? []) {
    const r = { x: x + s.x * w, y: y + s.y * h, w: s.w * w, h: s.h * h };
    out.push({ points: [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }], ...(s.mod ? { mod: s.mod } : {}) });
  }
  return out;
}
