// ============================================================
// 補助情報シートと共通作画指示文（第3段階 3-B）
// 画像だけでは分からないこと（誰がどの人物か、どの吹き出しが誰の発言か、枠またぎ、カメラ等）を
// 言葉で補う。座標・百分率・大きさの数値は書かない（仕様8-2・37）。
// 吹き出しに入れたセリフは最後の【セリフ一覧】にまとめる（1.18.0〜。ChatGPT が完成原稿に書き込む）。
// ============================================================
import { cameraName, isSfx, PANEL_BGS, SFX_STYLES, speakerLabel, VOICES } from './ops';
import { BODY_TYPES, figureCorners, figureGeometry, figJoints } from './figureModel';
import { bbox } from './geometry';
import { panelLabels, readingOrder } from './labels';
import { partCorners, partName } from './partModel';
import type { Bubble, Character, Figure, FigureView, Page, ProjectDoc, Rect } from './types';

const SHAPE_NAMES: Record<string, string> = {
  ellipse: '楕円', round: '角丸', jagged: 'ギザギザ（叫び）', rect: '四角（ナレーション）', cloud: '雲形（心の声）',
  dotted: '点線（小声）', wavy: '波線（動揺）', flash: 'フラッシュ', uni: 'ウニフラッシュ',
  double: '二重線（特別な声・強調）', electric: '稲妻（電話・機械の声）',
};

export const COMMON_INSTRUCTIONS = [
  '添付資料を使い、日本の漫画の読み順（右上から左下、各段は右から左）に沿って作画してください。',
  'コマ割り、人物・吹き出しの配置、構図は「画像ネーム」を優先してください。',
  '【画風】絵柄・線のタッチ・顔立ち・頭身は、添付の「キャラクター参照画像」のイラストの画風に合わせてください。写実的な絵柄や、別の画風にしないでください。',
  '【仕上げ】白黒の漫画原稿として仕上げてください（墨のペン線、ベタ、スクリーントーン）。参照画像がカラーでも、仕上がりは白黒にしてください。',
  '【キャラの見た目】髪の色と形、耳、しっぽなどは参照画像と補助情報シートの【キャラID】の目印のとおりに描いてください。名前から見た目・年齢・性別を想像しないでください。',
  '【服装】服は、補助情報シートのコマに「服装」の行があればそのとおりに、なければ参照画像の服で描いてください。目印にも服装の行にもない服（エプロンなど）を、全部のコマに描かないでください。',
  'キャラクターの容姿・髪型・基本衣装は「キャラクター参照画像」を優先し、明示された衣装変更、セリフ、感情、表情、行動の詳細、集中線などの演出は「テキストネーム」に従ってください。',
  'どの棒人間がどの人物か、各空吹き出しがどの人物の発言かは「補助情報シート」に従ってください。',
  '吹き出しに入れるセリフは、補助情報シートに【セリフ一覧】があればそのとおりに、なければテキストネームから選んでください。【セリフ一覧】とテキストネームが食い違うときは【セリフ一覧】を優先してください。',
  '【セリフ一覧】の「／」は、吹き出しの中で改行する位置です。セリフは「」の中身だけを書き、「」や話者の名前・IDは書き込まないでください。',
  '「話者：なし（ナレーション）」の吹き出しには、テキストネームのナレーション（語り）を入れてください。',
  'キャラクター参照画像は、ファイル名の頭（ref-A など）または絵に書いた記号で、補助情報シートの【参照画像】のキャラに対応します。',
  '補助情報シートの「キャラID」「話者ID」はセリフではありません。吹き出しの中や画面に、名前やIDを書き込まないでください。',
  '対象コマは「右上コマ」「中段左コマ」「最下段の横長大ゴマ」などの位置で特定してください。',
  '補助情報シートの「顔の向き」は、画像ネームの十字線と同じ意味です（左右は画面から見た向き）。表情はテキストネームに従ってください。',
  '【視線】補助情報シートのコマに「視線」の行があれば、その人物の顔と目を、見る相手の方へ向けてください（「→読者」は読者の方を見る）。行がなければテキストネームに従ってください。会話のコマで、話している相手から目をそらして正面を向かせないでください。',
  '【背景の演出】画像ネームのコマの中のベタ・グラデーション・集中線・点の模様・黒く塗った人物は、演出の指定です。補助情報シートのコマに「背景」の行があれば、そのとおりに仕上げてください（「白場」は背景を描かず、人物と吹き出しだけにする）。「枠：なし」のコマは枠線を描かないでください。',
  '【描き文字（擬音）】画像ネームの薄い点線の四角は、擬音（描き文字）を描く場所と大きさです。補助情報シートの「擬音」の行の言葉を、その書き方で、四角の大きさいっぱいに描いてください。点線の四角そのものは描かないでください。',
  '画像ネームの人物の頭にある十字線は顔の向きを示す目印です。画像ネームに記載のない編集ガイド、人物ID、補助記号とあわせて、漫画に描き込まないでください。',
].join('\n');

// ============================================================
// 作画AIのプリセット（1.20.0）：ChatGPT Image 2.6（これまでの形）／Nano Banana 3（Gemini）
//  どちらも中身の決まり（画風・白黒・セリフ一覧…）は COMMON_INSTRUCTIONS を使い、Nano Banana 3 には前置きを足す
// ============================================================
export type DrawAI = 'chatgpt' | 'nb3';
export const DRAW_AIS: { id: DrawAI; name: string; sub: string; paste: string }[] = [
  { id: 'chatgpt', name: 'ChatGPT Image 2.6', sub: 'ChatGPT', paste: 'ChatGPT' },
  { id: 'nb3', name: 'Nano Banana 3', sub: 'Gemini', paste: 'Gemini（Nano Banana 3）' },
];

/** Nano Banana 3 用の前置き：添付画像の見分け方・キャラの一貫性・1枚で出すこと */
export const NB3_PREFACE = [
  '【Gemini（Nano Banana 3）への作画依頼】',
  '添付画像のうち、ファイル名が「ref-」で始まるものはキャラクター参照画像、「page-」で始まるものは画像ネーム（設計図）です。',
  'キャラクターは、どのコマでも参照画像と同じ顔・髪型・服・画風で、同じ人物だと分かるように描いてください。',
  '完成したマンガ1ページを、1枚の画像で出力してください（レイヤーに分けたり、背景を透明にしたりしないでください）。',
].join('\n');

/** 作画AIごとの指示文（貼る文章の先頭） */
export function instructionsFor(ai: DrawAI): string {
  return ai === 'nb3' ? `${NB3_PREFACE}\n\n${COMMON_INSTRUCTIONS}` : COMMON_INSTRUCTIONS;
}

/** Nano Banana 3 で一部だけ直したいときの頼み方（コピー用。〇〇は自分で書き換える） */
export const NB3_FIX_TEMPLATE = '〇コマ目の〇〇だけを直してください。ほかのコマ・人物・吹き出し・セリフは変えないでください。';

/** セリフ一覧の話者の書き方：A＝ハナ／なし（ナレーション）／話者未設定 */
function speakerWho(doc: ProjectDoc, b: Bubble): string {
  if (b.narration) return 'なし（ナレーション）';
  const c = b.speakerId ? doc.characters.find((x) => x.id === b.speakerId) : null;
  return c ? `${c.label}＝${c.name}` : '話者未設定';
}

/** セリフを1行に（改行は「／」）。空なら null */
export function dialogueLine(b: Bubble): string | null {
  const t = b.dialogue?.trim();
  return t ? t.split(/\n+/).map((s) => s.trim()).filter(Boolean).join('／') : null;
}

/** 「話者ID：A」／「話者：なし（ナレーション）」／「話者ID：未設定」 */
function speakerPart(doc: ProjectDoc, b: Bubble): string {
  const s = speakerLabel(doc, b);
  return s.kind === 'narration' ? '話者：なし（ナレーション）' : `話者ID：${s.text}`;
}

/** 顔の向き（画像ネームの十字線と同じ意味）。左右は画面から見た向き。体と顔の向きが違えば両方書く */
const VIEW_WORDS: Record<FigureView, string> = { front: '正面', front3q: '斜め前', side: '横向き', back3q: '斜め後ろ', back: '後ろ向き' };
export function facingText(f: Figure): string {
  const head = figureGeometry(f.view, figJoints(f)).headView;
  const lr = (v: FigureView) => (v === 'front' || v === 'back' ? '' : f.flipX ? '（画面の左を向く）' : '（画面の右を向く）');
  if (head === f.view) return `顔の向き：${VIEW_WORDS[head]}${lr(head)}`;
  return `体：${VIEW_WORDS[f.view]}${lr(f.view)}・顔の向き：${VIEW_WORDS[head]}${lr(head)}`;
}

/**
 * そのページたちに出てくるキャラ（人物・アップ・吹き出しの話者）。並びは登録順のまま。
 * 参照画像と補助情報シートの【キャラID】【参照画像】は、このキャラだけにする（出てこないキャラで添付の枠を使わない）。
 */
export function charactersOnPages(doc: ProjectDoc, pageIds: string[]): Character[] {
  const used = new Set<string>();
  for (const pid of pageIds) {
    const page = doc.pages[pid];
    if (!page) continue;
    for (const id of page.layerOrder) {
      const cid = doc.figures[id]?.characterId ?? doc.parts[id]?.characterId ?? doc.bubbles[id]?.speakerId ?? null;
      if (cid) used.add(cid);
    }
  }
  return doc.characters.filter((c) => used.has(c.id));
}

/** 参照画像のファイル名の頭（例：ref-A） */
export const refPrefix = (label: string) => `ref-${label}`;

type Item = { id: string; kind: 'figure' | 'bubble' | 'part'; box: Rect; layer: number };

function boxOf(doc: ProjectDoc, id: string): Rect | null {
  const f = doc.figures[id];
  if (f) return bbox(figureCorners(f));
  const b = doc.bubbles[id];
  if (b) return { x: b.x, y: b.y, w: b.w, h: b.h };
  const p = doc.parts[id];
  if (p) return bbox(partCorners(p));
  return null;
}

/** コマの中での位置を言葉に（右側・中央・左側／上・下） */
function placeWord(box: Rect, area: Rect, withVertical: boolean): string {
  const cx = (box.x + box.w / 2 - area.x) / area.w;
  const cy = (box.y + box.h / 2 - area.y) / area.h;
  const h = cx > 0.62 ? '右' : cx < 0.38 ? '左' : '中央';
  const v = !withVertical ? '' : cy < 0.38 ? '上' : cy > 0.62 ? '下' : '';
  if (h === '中央') return v ? (v === '上' ? '上' : '下') : '中央';
  return v ? `${h}${v}` : `${h}側`;
}

/** 同じ言葉になったものに「右から○つ目」を足す */
function disambiguate<T extends { word: string; box: Rect }>(list: T[]): (T & { label: string })[] {
  const groups = new Map<string, T[]>();
  for (const it of list) groups.set(it.word, [...(groups.get(it.word) ?? []), it]);
  return list.map((it) => {
    const g = groups.get(it.word)!;
    if (g.length < 2) return { ...it, label: it.word };
    const sorted = [...g].sort((a, b) => b.box.x + b.box.w / 2 - (a.box.x + a.box.w / 2));
    return { ...it, label: `${it.word}（右から${sorted.indexOf(it) + 1}つ目）` };
  });
}

function overlapRatio(a: Rect, b: Rect) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.max(1, a.w * a.h);
}

/** コマの吹き出しを、補助情報シートと同じ位置の言葉で右から左の順に（ひな形と共通） */
export function panelBubbles(doc: ProjectDoc, pid: string): { id: string; label: string }[] {
  const p = doc.panels[pid];
  const area = bbox(p.points);
  const list = p.memberIds
    .filter((id) => doc.bubbles[id] && !isSfx(doc.bubbles[id]))
    .map((id) => ({ id, box: boxOf(doc, id)!, word: '' }))
    .map((i) => ({ ...i, word: placeWord(i.box, area, true) }));
  return disambiguate(list)
    .sort((a, b) => b.box.x + b.box.w / 2 - (a.box.x + a.box.w / 2) || a.box.y - b.box.y)
    .map((b) => ({ id: b.id, label: b.label }));
}

/** コマの擬音の置き場所（右から左、上から下） */
function panelSfx(doc: ProjectDoc, pid: string): string[] {
  return doc.panels[pid].memberIds
    .filter((id) => isSfx(doc.bubbles[id]))
    .sort((a, b) => {
      const x = doc.bubbles[a], y = doc.bubbles[b];
      return y.x + y.w / 2 - (x.x + x.w / 2) || x.y - y.y;
    });
}

/** 吹き出しの書き添え（声の大きさ・画面外の声・はみ出し・つなげた吹き出し） */
function bubbleExtras(doc: ProjectDoc, b: Bubble): string {
  const ex: string[] = [];
  const v = VOICES.find((x) => x.id === b.voice);
  if (v?.sheet) ex.push(`声：${v.sheet}`);
  if (b.offscreen) ex.push('画面外の声（話している人はこのコマに描かない。しっぽは枠の外へ）');
  else if (b.overflow) ex.push('枠から少しはみ出して置く');
  const to = b.linkTo ? doc.bubbles[b.linkTo] : null;
  if (to) ex.push('となりの吹き出しとつなげた形（同じ人の続けたセリフ）');
  return ex.length ? `／${ex.join('／')}` : '';
}

export interface NotesFileNames {
  page: string;
  panels: Map<string, string>;
}

/** 1ページ分の補助情報シート（テキスト） */
export function pageNotes(doc: ProjectDoc, pageId: string, files?: NotesFileNames): string {
  const page: Page = doc.pages[pageId];
  const pageNo = doc.pageOrder.indexOf(pageId) + 1;
  const chars = new Map(doc.characters.map((c) => [c.id, c]));
  const panels = page.panelIds.map((id) => doc.panels[id]);
  const labels = panelLabels(panels);
  const order = readingOrder(panels);
  const L: string[] = [];

  L.push(`【補助情報シート】${doc.name}　${pageNo}ページ目${files ? `（画像ネーム：${files.page}）` : ''}`);
  L.push('※画像ネームだけでは分からないことを補う資料です。配置・大きさ・構図は画像ネームを見てください。');
  const hasDialogue = page.layerOrder.some((id) => doc.bubbles[id] && !isSfx(doc.bubbles[id]) && dialogueLine(doc.bubbles[id]));
  // 擬音の番号（S1・S2…）：コマの読む順、コマの中は右から左
  const sfxNo = new Map<string, string>();
  for (const pid of order) for (const id of panelSfx(doc, pid)) sfxNo.set(id, `S${sfxNo.size + 1}`);
  for (const id of page.layerOrder) if (isSfx(doc.bubbles[id]) && !sfxNo.has(id)) sfxNo.set(id, `S${sfxNo.size + 1}`);
  const sfxLine = (id: string, where: string) => {
    const b = doc.bubbles[id];
    const st = SFX_STYLES.find((x) => x.id === (b.sfxStyle ?? 'bold'));
    const word = b.dialogue?.trim().replace(/\n+/g, '') || '（言葉は未入力。テキストネームの効果音に従う）';
    return `・擬音 ${sfxNo.get(id)}：${where}の点線の四角に「${word}」（${st?.sheet ?? '描き文字'}。四角の大きさで描く）`;
  };
  L.push(
    hasDialogue
      ? '※「キャラID」「話者ID」はセリフではありません。セリフは最後の【セリフ一覧】に従ってください（一覧にない吹き出しはテキストネーム）。'
      : '※「キャラID」「話者ID」はセリフではありません。セリフはテキストネームに従ってください。',
  );
  L.push('');
  const onPage = charactersOnPages(doc, [pageId]);
  if (onPage.length) {
    L.push(`【キャラID】${onPage.map((c) => `${c.label}＝${c.name}${c.look?.trim() ? `（目印：${c.look.trim()}）` : ''}`).join('／')}`);
    L.push(`【参照画像】${onPage.map((c) => `${refPrefix(c.label)}＝${c.name}`).join('／')}（キャラ表にまとめた場合は、絵に書いた記号で対応）`);
    L.push('');
  }
  L.push(`【コマの読み順】${order.map((id) => labels.get(id) ?? 'コマ').join(' → ')}`);
  L.push('');

  const layerIndex = new Map(page.layerOrder.map((id, i) => [id, i]));
  const charName = (id: string | null) => {
    const c = id ? chars.get(id) : null;
    return c ? `${c.label}（${c.name}）` : 'キャラ未設定';
  };

  const describePanel = (pid: string) => {
    const p = doc.panels[pid];
    const area = bbox(p.points);
    const name = labels.get(pid) ?? 'コマ';
    L.push(`■${name}${files?.panels.get(pid) ? `（${files.panels.get(pid)}）` : ''}`);
    const cam = cameraName(p.camera);
    if (cam) L.push(`・カメラ：${cam}`);
    const bg = PANEL_BGS.find((b) => b.id === p.bg);
    if (bg) L.push(`・背景：${bg.sheet}`);
    if (p.frame === 'none') L.push('・枠：なし（このコマは枠線を描かない）');

    const items: Item[] = p.memberIds
      .map((id) => {
        const box = boxOf(doc, id);
        const kind = doc.figures[id] ? 'figure' : doc.bubbles[id] && !isSfx(doc.bubbles[id]) ? 'bubble' : doc.parts[id] ? 'part' : null;
        return box && kind ? { id, kind, box, layer: layerIndex.get(id) ?? 0 } : null;
      })
      .filter((x): x is Item => !!x);

    // 人物：左右の位置＋（重なっていれば）手前・奥
    const figs = disambiguate(items.filter((i) => i.kind === 'figure').map((i) => ({ ...i, word: placeWord(i.box, area, false) })));
    if (figs.length) {
      const parts = figs
        .sort((a, b) => b.box.x + b.box.w / 2 - (a.box.x + a.box.w / 2))
        .map((f) => {
          const others = figs.filter((o) => o !== f && overlapRatio(f.box, o.box) > 0.15);
          const depth = others.length ? (others.every((o) => o.layer < f.layer) ? '・手前' : others.every((o) => o.layer > f.layer) ? '・奥' : '') : '';
          const bt = BODY_TYPES.find((x) => x.id === doc.figures[f.id].body)?.sheet;
          return `${f.label}${depth}の人物＝${charName(doc.figures[f.id].characterId)}${bt ? `の${bt}` : ''}、${facingText(doc.figures[f.id])}`;
        });
      L.push(`・人物：${parts.join('／')}`);
    }

    // 服装（1.31.0）：このコマで服装が決まっている人物だけ（同じキャラは1回）
    const worn = new Map<string, string>();
    for (const f of figs) {
      const fig = doc.figures[f.id];
      const o = fig.outfit?.trim();
      if (o && !worn.has(fig.characterId ?? f.id)) worn.set(fig.characterId ?? f.id, `${charName(fig.characterId)}＝${o}`);
    }
    if (worn.size) L.push(`・服装：${[...worn.values()].join('／')}`);

    // 視線（1.32.0）：だれを見ているかが決まっている人物だけ
    const looks: string[] = [];
    for (const f of figs) {
      const fig = doc.figures[f.id];
      const to = fig.lookAt?.trim();
      if (!to || !fig.characterId || to === fig.characterId) continue;
      looks.push(`${charName(fig.characterId)}→${to === 'reader' ? '読者' : charName(to)}`);
    }
    if (looks.length) L.push(`・視線：${[...new Set(looks)].join('／')}（顔と目をこの相手に向ける）`);

    // パーツ（アップ用）
    const parts = disambiguate(items.filter((i) => i.kind === 'part').map((i) => ({ ...i, word: placeWord(i.box, area, true) })));
    for (const pt of parts) {
      const part = doc.parts[pt.id];
      const c = part.characterId ? chars.get(part.characterId) : null;
      L.push(
        part.kind === 'icon-face'
          ? `・顔アイコン：${pt.label}に、丸い枠の中の${c ? `${c.label}（${c.name}）` : 'キャラ'}の顔（ミニキャラの顔。画面外の話し手・リアクション）`
          : `・アップ：${pt.label}の${partName(part.kind)}${c ? `＝${c.label}（${c.name}）のもの` : ''}`,
      );
    }

    // 吹き出し：位置／形／話者ID（右から左の順）
    const bubbles = panelBubbles(doc, pid);
    bubbles.forEach((bb) => {
      const b = doc.bubbles[bb.id];
      L.push(`・［吹き出し］位置：${bb.label}／形：${SHAPE_NAMES[b.shape] ?? b.shape}／${speakerPart(doc, b)}${bubbleExtras(doc, b)}`);
    });
    for (const id of panelSfx(doc, pid)) {
      const b = doc.bubbles[id];
      L.push(sfxLine(id, placeWord({ x: b.x, y: b.y, w: b.w, h: b.h }, area, true)));
    }
    if (!figs.length && !parts.length && !bubbles.length) L.push('・人物・吹き出しなし（背景・情景のコマ）');

    // 枠またぎ（ほかのコマにもかかっているもの）
    for (const it of items) {
      const over = page.panelIds.filter((o) => o !== pid && overlapRatio(it.box, bbox(doc.panels[o].points)) > 0.08);
      if (!over.length || !p.allowOverflow) continue; // はみ出し許可がないコマは枠で切り取られるので、またがない
      const what =
        it.kind === 'figure' ? `${charName(doc.figures[it.id].characterId)}の人物`
        : it.kind === 'bubble' ? `${speakerPart(doc, doc.bubbles[it.id])}の吹き出し`
        : partName(doc.parts[it.id].kind);
      L.push(`・枠またぎ：${what}は、このコマに属し、${over.map((o) => labels.get(o) ?? 'コマ').join('・')}にもかかっています`);
    }

    if (p.textName.trim()) L.push(`・テキストネーム：${p.textName.trim().replace(/\n+/g, ' ／ ')}`);
    L.push('');
  };

  order.forEach(describePanel);

  // どのコマにも属さないもの
  const loose = page.layerOrder.filter((id) => {
    const el = doc.figures[id] ?? doc.bubbles[id] ?? doc.parts[id];
    return el && !el.panelId;
  });
  if (loose.length) {
    L.push('■どのコマにも属さないもの');
    for (const id of loose) {
      if (doc.figures[id]) L.push(`・人物＝${charName(doc.figures[id].characterId)}`);
      else if (doc.bubbles[id]) {
        const b = doc.bubbles[id];
        const box = { x: b.x, y: b.y, w: b.w, h: b.h };
        const over = order.filter((o) => overlapRatio(box, bbox(doc.panels[o].points)) > 0.05).map((o) => labels.get(o) ?? 'コマ');
        const at = over.length >= 2 ? `${over.join('と')}をまたぐ位置` : over.length === 1 ? `${over[0]}のあたり` : 'コマの外';
        if (isSfx(b)) L.push(sfxLine(id, at));
        else L.push(`・［吹き出し］位置：${at}／形：${SHAPE_NAMES[b.shape] ?? b.shape}／${speakerPart(doc, b)}${bubbleExtras(doc, b)}`);
      } else if (doc.parts[id]) L.push(`・アップ：${partName(doc.parts[id].kind)}`);
    }
    L.push('');
  }

  // セリフ一覧（吹き出しに入れたセリフ。読む順・各コマは右から左）。1つも無ければ出さない
  if (hasDialogue) {
    L.push('【セリフ一覧】（吹き出しに書き込むセリフ。読む順。「／」は吹き出しの中での改行）');
    order.forEach((pid, i) => {
      for (const bb of panelBubbles(doc, pid)) {
        const b = doc.bubbles[bb.id];
        const line = dialogueLine(b);
        if (line) L.push(`・${i + 1}コマ目（${labels.get(pid) ?? 'コマ'}）　${bb.label}の吹き出し（${speakerWho(doc, b)}）：「${line}」`);
      }
    });
    for (const id of loose) {
      const b = doc.bubbles[id];
      const line = b && !isSfx(b) ? dialogueLine(b) : null;
      if (b && line) L.push(`・どのコマにも属さない吹き出し（${speakerWho(doc, b)}）：「${line}」`);
    }
    L.push('');
  }
  return L.join('\n');
}

export const notesFileName = (pageIndex: number) => `page-${String(pageIndex + 1).padStart(3, '0')}-notes.txt`;
export const INSTRUCTIONS_FILE = 'common-instructions.txt';

// ============================================================
// テキストネームのひな形（穴埋め用の下書き）
// コマ名・吹き出しの位置・話者は補助情報シートと同じ言葉で入れる。
// 書くのは「表情・しぐさ」と「セリフ」が中心。空欄はそのままでよい。
// 吹き出しにセリフを入れてあれば「」の中に入れておく（改行は「／」。1.18.0〜）
// ============================================================
const SHAPE_SHORT: Record<string, string> = {
  ellipse: '吹き出し', round: '吹き出し', jagged: 'ギザギザ', rect: '四角', cloud: '雲形',
  dotted: '点線', wavy: '波線', flash: 'フラッシュ', uni: 'ウニフラッシュ', double: '二重線', electric: '稲妻',
};

export function textNameTemplate(doc: ProjectDoc, pageId: string): string {
  const page: Page = doc.pages[pageId];
  const pageNo = doc.pageOrder.indexOf(pageId) + 1;
  const panels = page.panelIds.map((id) => doc.panels[id]);
  const labels = panelLabels(panels);
  const order = readingOrder(panels);
  const L: string[] = [];
  L.push(`【テキストネーム】${doc.name}　${pageNo}ページ目`);
  L.push('※コマの名前・吹き出しの位置・話者は、補助情報シートと同じ呼び方です。書かない欄は空のままで大丈夫です。');
  L.push('');
  L.push('場所・時間帯：');
  L.push('');
  for (const pid of order) {
    L.push(...panelTemplateLines(doc, pid, labels.get(pid) ?? 'コマ', true));
    L.push('');
  }
  return L.join('\n').trimEnd() + '\n';
}

/** 1コマ分のひな形（ページのひな形と同じ書き方）。withMemo=false ならコマのメモ行を入れない */
function panelTemplateLines(doc: ProjectDoc, pid: string, label: string, withMemo: boolean): string[] {
  const p = doc.panels[pid];
  const L: string[] = [`■${label}`];
  if (withMemo && p.textName.trim()) L.push(`メモ：${p.textName.trim().replace(/\n+/g, ' ／ ')}`);
  L.push('表情・しぐさ：');
  for (const bb of panelBubbles(doc, pid)) {
    const b = doc.bubbles[bb.id];
    const sp = speakerLabel(doc, b);
    const who = sp.kind === 'unset' ? '話者未設定' : sp.text;
    L.push(`・${bb.label}の${SHAPE_SHORT[b.shape] ?? '吹き出し'}（${who}）「${dialogueLine(b) ?? ''}」`);
  }
  const words = p.memberIds.filter((id) => isSfx(doc.bubbles[id])).map((id) => doc.bubbles[id].dialogue?.trim()).filter(Boolean);
  L.push(`演出・効果音：${words.length ? words.map((w) => `擬音「${w}」`).join('／') : ''}`);
  return L;
}

/** このコマのひな形（コマのメモ画面で見るだけの表示用。今の吹き出しの位置・話者から毎回作る） */
export function panelTemplate(doc: ProjectDoc, pid: string): string {
  const page = doc.pages[doc.panels[pid].pageId];
  const labels = panelLabels(page.panelIds.map((id) => doc.panels[id]));
  return panelTemplateLines(doc, pid, labels.get(pid) ?? 'コマ', false).join('\n') + '\n';
}

export const templateFileName = (pageIndex: number) => `page-${String(pageIndex + 1).padStart(3, '0')}-textname.txt`;

/** ChatGPTに貼る文章：共通作画指示文＋補助情報シート（ページ順）。テキストネームはこの後ろに貼り足す */
export function pasteText(instructions: string, notes: string[]): string {
  return [instructions.trimEnd(), ...notes.map((n) => n.trimEnd())].join('\n\n') + '\n';
}
