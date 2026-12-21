// ============================================================
// 演出のひとこと（0.60.0）
// テキストネームのコマに「演出：顔アップ／あおり／集中線」「擬音：バタン」の行を入れるための部品。
// 選べる言葉は MANGA BLOCKING の素材の名前と同じ。画像ネームの下書き（設計メモ）を作るときに、
// それぞれの言葉が設計メモのどの項目になるかも、ここにまとめる（draft）。
// 画面にもデータベースにも依らない（テストしやすいように）。
// ============================================================

export interface EnshutsuOption {
  word: string; // テキストネームに書く言葉（MANGA BLOCKINGの名前と同じ）
  draft: string; // 設計メモでの書き方
}
export interface EnshutsuGroup {
  key: 'shot' | 'angle' | 'bg' | 'koma' | 'bubble' | 'voice' | 'mini';
  label: string;
  multi?: boolean; // いくつでも選べる
  options: EnshutsuOption[];
}

export const ENSHUTSU_GROUPS: EnshutsuGroup[] = [
  {
    key: 'shot',
    label: 'ショット',
    options: [
      { word: 'ロング', draft: '人物の shot "long"' },
      { word: '全身', draft: '人物の shot "full"' },
      { word: '膝上', draft: '人物の shot "knee"' },
      { word: 'バストアップ', draft: '人物の shot "bust"' },
      { word: '顔アップ', draft: '人物の shot "face"' },
      { word: '目だけ', draft: '人物の shot "eyes"' },
      { word: '部分', draft: '人物の shot "part"（手など）' },
    ],
  },
  {
    key: 'angle',
    label: 'アングル',
    options: [
      { word: '俯瞰', draft: 'コマの camera "high"' },
      { word: 'あおり', draft: 'コマの camera "low"' },
      { word: '斜め視点', draft: 'コマの camera "dutch"' },
      { word: '横から', draft: 'コマの camera "side"' },
      { word: '背後から', draft: 'コマの camera "back"' },
      { word: '肩越し', draft: 'コマの camera "over-shoulder"' },
      { word: '主観', draft: 'コマの note に「主観（見ている人の目線）」と書く' },
    ],
  },
  {
    key: 'bg',
    label: '背景',
    options: [
      { word: '白場', draft: 'コマの bg "blank"' },
      { word: 'グラデ', draft: 'コマの bg "gradient"' },
      { word: 'ベタ', draft: 'コマの bg "beta"' },
      { word: '集中線', draft: 'コマの bg "speed"' },
      { word: '柄トーン', draft: 'コマの bg "tone"' },
      { word: 'シルエット', draft: 'コマの bg "silhouette"' },
    ],
  },
  {
    key: 'koma',
    label: 'コマ',
    multi: true,
    options: [
      { word: '大ゴマ', draft: '段の height やコマの width を大きくする' },
      { word: 'ぶち抜き', draft: 'コマの overflow true' },
      { word: '枠なし', draft: 'コマの frame "none"' },
    ],
  },
  {
    key: 'bubble',
    label: '吹き出し',
    options: [
      { word: 'ギザギザ吹き出し', draft: '吹き出しの shape "jagged"' },
      { word: '雲吹き出し', draft: '吹き出しの shape "cloud"' },
      { word: '点線吹き出し', draft: '吹き出しの shape "dotted"' },
      { word: '波線吹き出し', draft: '吹き出しの shape "wavy"' },
      { word: '二重線吹き出し', draft: '吹き出しの shape "double"' },
      { word: '稲妻吹き出し', draft: '吹き出しの shape "electric"' },
      { word: '縦長吹き出し', draft: '吹き出しの tall true' },
      { word: '画面外の声', draft: '吹き出しの offscreen true' },
    ],
  },
  {
    key: 'voice',
    label: '声',
    options: [
      { word: '小声', draft: '吹き出しの voice "small"' },
      { word: '大声', draft: '吹き出しの voice "loud"' },
    ],
  },
  {
    key: 'mini',
    label: 'ミニキャラ',
    options: [
      { word: '3頭身', draft: '人物の body "sd3"' },
      { word: '2頭身', draft: '人物の body "sd2"' },
      { word: '顔アイコン', draft: 'parts の kind "icon-face"' },
    ],
  },
];

/** チップに出す短い名前（「ギザギザ吹き出し」→「ギザギザ」） */
export const chipName = (o: EnshutsuOption) => o.word.replace(/吹き出し$/, '');

export interface EnshutsuPick {
  words: string[]; // 選んだ言葉（一覧の言葉）
  free: string; // 一覧にない言葉（スローモーションなど）。／区切りのまま
  sfx: string; // 擬音の言葉（／区切りで複数）
}

const ALL_WORDS = ENSHUTSU_GROUPS.flatMap((g) => g.options.map((o) => o.word));
const EN_RE = /^\s*演出\s*[：:]\s*/;
const SFX_RE = /^\s*擬音\s*[：:]\s*/;

/** 選んだもの → 入れる行（空なら null） */
export function enshutsuLines(p: EnshutsuPick): { en: string | null; sfx: string | null } {
  const order = ENSHUTSU_GROUPS.flatMap((g) => g.options.map((o) => o.word)).filter((w) => p.words.includes(w));
  const free = splitWords(p.free).filter((w) => !order.includes(w));
  const all = [...order, ...free];
  const sfx = splitWords(p.sfx);
  return { en: all.length ? `演出：${all.join('／')}` : null, sfx: sfx.length ? `擬音：${sfx.join('／')}` : null };
}

/** 今ある行 → 選んだもの（シートを開いたときに、すでに書いてある演出を光らせる） */
export function parseEnshutsu(en: string | null, sfx: string | null): EnshutsuPick {
  const ws = en ? splitWords(en.replace(EN_RE, '')) : [];
  return {
    words: ws.filter((w) => ALL_WORDS.includes(w)),
    free: ws.filter((w) => !ALL_WORDS.includes(w)).join('／'),
    sfx: sfx ? splitWords(sfx.replace(SFX_RE, '').replace(/[（(]\s*S\d+\s*[)）]/g, '')).join('／') : '',
  };
}

function splitWords(s: string): string[] {
  return s
    .split(/[／/、,，]/)
    .map((w) => w.trim())
    .filter(Boolean);
}

/** 1つのグループの中で言葉を選ぶ／外す（ひとつだけ選ぶグループは、ほかを外す） */
export function toggleWord(words: string[], word: string): string[] {
  if (words.includes(word)) return words.filter((w) => w !== word);
  const g = ENSHUTSU_GROUPS.find((x) => x.options.some((o) => o.word === word));
  if (!g) return words;
  const keep = g.multi ? words : words.filter((w) => !g.options.some((o) => o.word === w));
  return [...keep, word];
}

/** コマの見出しの行か（■右上コマ、【1コマ目】、2コマ目、## 3 など） */
export function isPanelHeading(line: string): boolean {
  const s = line.trim();
  if (!s) return false;
  if (/^[■□◆◇●○▼▽★☆◎]/.test(s)) return true;
  if (/^[【［\[]/.test(s)) return true;
  if (/^#{1,6}\s/.test(s)) return true;
  if (/^(第?\s*[0-9０-９一二三四五六七八九十]+\s*コマ|コマ\s*[0-9０-９一二三四五六七八九十]+)/.test(s)) return true;
  return false;
}

export interface PanelSpot {
  label: string; // シートの題に出すコマの名前（見出しの行。なければ「カーソルのあるところ」）
  en: string | null; // 今ある「演出：」の行
  sfx: string | null; // 今ある「擬音：」の行
}

interface Block {
  start: number; // 行番号（見出しの行。見出しがなければ段落の最初）
  end: number; // 行番号（含まない）
  heading: boolean;
}

function lineIndexAt(lines: string[], cursor: number): number {
  let pos = 0;
  for (let i = 0; i < lines.length; i++) {
    const next = pos + lines[i].length + 1;
    if (cursor < next) return i;
    pos = next;
  }
  return Math.max(0, lines.length - 1);
}

function blockAt(lines: string[], ci: number): Block {
  let start = -1;
  for (let i = ci; i >= 0; i--)
    if (isPanelHeading(lines[i])) {
      start = i;
      break;
    }
  if (start >= 0) {
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++)
      if (isPanelHeading(lines[i])) {
        end = i;
        break;
      }
    while (end > start + 1 && !lines[end - 1].trim()) end--;
    return { start, end, heading: true };
  }
  // 見出しがない：カーソルのある段落（空行で区切る）
  let s = ci, e = ci + 1;
  while (s > 0 && lines[s - 1].trim()) s--;
  while (e < lines.length && lines[e].trim()) e++;
  return { start: s, end: e, heading: false };
}

/** カーソルのあるコマの、今の演出・擬音の行と名前 */
export function panelAt(text: string, cursor: number): PanelSpot {
  const lines = text.split('\n');
  const b = blockAt(lines, lineIndexAt(lines, cursor));
  const body = lines.slice(b.start, b.end);
  return {
    label: b.heading ? lines[b.start].trim().replace(/^[■□◆◇●○▼▽★☆◎#\s]+/, '').slice(0, 30) : 'カーソルのあるところ',
    en: body.find((l) => EN_RE.test(l))?.trim() ?? null,
    sfx: body.find((l) => SFX_RE.test(l))?.trim() ?? null,
  };
}

/**
 * カーソルのあるコマに「演出：」「擬音：」の行を入れる。
 * すでにあればその行を書きかえる（空にしたら消す）。新しく入れるときは「服装：」「視線：」の行のすぐ後、
 * なければ最初のセリフの前、セリフもなければコマの最後。返す cursor は入れた行の終わり。
 */
export function insertEnshutsu(text: string, cursor: number, en: string | null, sfx: string | null): { text: string; cursor: number } {
  const lines = text.split('\n');
  const b = blockAt(lines, lineIndexAt(lines, cursor));
  let end = b.end;
  let last = -1; // 最後に書いた行
  const put = (re: RegExp, value: string | null, after: () => number) => {
    const i = lines.slice(b.start, end).findIndex((l) => re.test(l));
    if (i >= 0) {
      const at = b.start + i;
      if (value) {
        lines[at] = value;
        last = at;
      } else {
        lines.splice(at, 1);
        end--;
      }
      return;
    }
    if (!value) return;
    const at = after();
    lines.splice(at, 0, value);
    end++;
    last = at;
  };
  const anchor = () => {
    const body = lines.slice(b.start, end);
    let a = -1;
    body.forEach((l, i) => {
      if (/^\s*(服装|視線)\s*[：:]/.test(l)) a = i;
    });
    if (a >= 0) return b.start + a + 1;
    const from = b.heading ? 1 : 0;
    const d = body.findIndex((l, i) => i >= from && /[「『]/.test(l));
    if (d >= 0) return b.start + d;
    return end;
  };
  put(EN_RE, en, anchor);
  put(SFX_RE, sfx, () => {
    const i = lines.slice(b.start, end).findIndex((l) => EN_RE.test(l));
    return i >= 0 ? b.start + i + 1 : anchor();
  });
  const out = lines.join('\n');
  if (last < 0) return { text: out, cursor: Math.min(cursor, out.length) };
  const pos = lines.slice(0, last + 1).reduce((n, l) => n + l.length + 1, 0) - 1;
  return { text: out, cursor: pos };
}

/** テキストネームの依頼などに入れる、演出の行の書き方 */
export function enshutsuGuide(): string {
  return [
    '## 演出の書き方（テキストネーム）',
    '- 見せ方を決めたいコマには「演出：顔アップ／あおり／集中線」のように、言葉を／で区切って1行で書く（「服装：」「視線：」の行の下）。',
    ...ENSHUTSU_GROUPS.map((g) => `  - ${g.label}：${g.options.map((o) => o.word).join('・')}`),
    '  - 一覧にない見せ方（スローモーションなど）も、同じ行に言葉で書いてよい。',
    '- 擬音（描き文字）を入れるコマには「擬音：バタン」の行を書く（いくつかあれば／で区切る）。',
    '- 毎コマには書かない。見せ場・場面の切りかわり・気持ちが大きく動くコマに絞る。',
    '- すでに書いてある「演出：」「擬音：」の行は、直す理由がなければそのまま残す。',
  ].join('\n');
}

/** 画像ネームの下書き（設計メモ）を作るときの、演出の言葉 → 設計メモの項目 */
export function enshutsuDraftMap(): string {
  return [
    '- 「演出：」の言葉は、設計メモでは次のように書く：',
    ...ENSHUTSU_GROUPS.map((g) => `  - ${g.options.map((o) => `${o.word}→${o.draft}`).join('、')}`),
    '  - 吹き出しの言葉と声は、そのコマで話す人の吹き出しに付ける。ショット・ミニキャラは、そのコマの中心になる人物に付ける。',
    '- 「擬音：バタン」は、そのコマの sfx に {"word":"バタン"} として入れる（置く場所は x・y で、音の出どころの近く）。',
  ].join('\n');
}
