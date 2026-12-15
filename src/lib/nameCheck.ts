// 整合性チェック①（テキストネーム）：AIに頼む項目と返事の形、返事の読み取り、修正の当てはめ（画面に依らない）
// AIは「直す場所だけ」を返す（修正前は本文からそのまま写す）。アプリは修正前の文を探して修正案に置き換える。

/** 段階：① テキストネーム／② 画像ネーム／③ 完成原稿 */
export interface CheckItem {
  name: string;
  look: string; // 見ること
  stages: string; // 例：'①②③'
}
export interface CheckCategory {
  name: string;
  items: CheckItem[];
}

const it = (name: string, look: string, stages: string): CheckItem => ({ name, look, stages });

/** 12分類・67項目（漫画の編集者・プロの漫画家が原稿を見る目でまとめたもの）。作品によって変えない */
export const CHECK_CATEGORIES: CheckCategory[] = [
  {
    name: '話の組み立て',
    items: [
      it('目的と困りごと', '主人公が何をしたいか、何がじゃまをするかが早めに伝わるか', '①'),
      it('山場', '一番盛り上がる所が後半にあり、そこへ向けて高まっていくか', '①'),
      it('オチと結末', '最初の困りごとや問いに答えて終わるか。オチに前ふりがあるか', '①'),
      it('伏線と回収', '張った伏線を回収しているか。回収する物事が前に出ているか', '①'),
      it('都合のよすぎる解決', '困りごとが偶然や説明なしで片づいていないか', '①'),
      it('いらない場面', '話を前に進めない場面やセリフが長く続いていないか', '①'),
      it('ページの配分', '導入が長すぎて、山場やオチが窮屈になっていないか', '①'),
    ],
  },
  {
    name: 'キャラクター',
    items: [
      it('見た目の設定', '髪型・体格・目印が設定と合うか', '①②③'),
      it('性格と行動', '設定の性格ならしない行動をしていないか', '①'),
      it('口調・一人称・語尾', '話し方が設定と合うか', '①'),
      it('呼び方', 'キャラどうしの呼び方がそろっているか', '①'),
      it('知っていること', 'そのキャラが知らないはずのことを話していないか', '①'),
      it('気持ちのつながり', '前のコマの気持ちから、次のコマへ自然につながるか', '①'),
      it('行動の理由', '行動やセリフに、読者が納得できる理由があるか', '①'),
      it('出入り', 'いるはずの人が消えたり、いないはずの人がいたりしないか', '①②'),
      it('描き分け', '大人と子どもの大きさの差や、似たキャラの見分けがつくか', '②③'),
    ],
  },
  {
    name: '服・持ち物・状態のつながり',
    items: [
      it('衣装', '場所・時間・行動に合う服か。服の指定がなく、基本の服で描かれそうな所', '①②③'),
      it('着替え', '着替える場面なしに服が変わっていないか', '①②③'),
      it('小道具', '持ち物が急に消えたり入れ替わったりしないか', '①②③'),
      it('状態の引き継ぎ', '汚れ・ケガ・ぬれ・髪の乱れなどが続いているか', '①②③'),
      it('左右と向き', '腕時計の腕、髪の分け目、ボタンの合わせなどがそろっているか', '②③'),
    ],
  },
  {
    name: '場所と時間',
    items: [
      it('時系列', '出来事の順番がつながっているか', '①'),
      it('時刻と明るさ', '時刻に合う明るさか。時計の時刻が話と合うか', '①③'),
      it('季節と天気', '季節や天気が場面の間でそろっているか', '①③'),
      it('間取り', '部屋の家具やドアの位置が、コマの間で変わらないか', '①②'),
      it('人物配置', '位置・向き・前後の重なりに無理がないか', '①②'),
      it('左右の立ち位置', '会話している2人の左右が、場面の途中で入れ替わらないか（イマジナリーライン）', '①②'),
      it('移動', '移動にかかる時間に無理がないか', '①'),
    ],
  },
  {
    name: '演出とコマの見せ方',
    items: [
      it('視線', '話している相手・反応する相手を見ているか', '①②'),
      it('身体動作', '人の体として自然な動きか', '①②③'),
      it('表情', 'セリフや気持ちと、表情の指定が合うか', '①②③'),
      it('場所を見せるコマ', '場面が変わった最初に、どこかがわかる引きのコマがあるか', '①②'),
      it('カメラの距離', '遠い・中くらい・近いが単調になっていないか', '①②'),
      it('見せ場の大きさ', '一番見せたいコマが大きく取ってあるか', '①②'),
      it('1コマの中身', '1コマに動作を詰め込みすぎていないか（AIの作画で崩れやすい）', '①'),
      it('因果関係', '前のコマの出来事が次につながり、間の動きが抜けていないか', '①'),
      it('擬音', '擬音や効果が、動作や場面に合うか', '①③'),
    ],
  },
  {
    name: '読む順と吹き出し',
    items: [
      it('コマを読む順', '右上から左下へ、迷わず読める並びか', '②'),
      it('吹き出しの順', '同じコマの中で、先に話す人の吹き出しが右・上にあるか', '①②'),
      it('話者', 'だれのセリフかわかるか。吹き出しのしっぽが正しい人を指すか', '①②③'),
      it('セリフの量', '1コマ・1吹き出しのセリフが多すぎないか', '①'),
      it('隠れる所', '吹き出しが顔や大事な物を隠していないか', '②③'),
      it('目の流れ', '絵の動きの向きが、読む向き（右から左）と合っているか', '②'),
    ],
  },
  {
    name: 'セリフと言葉',
    items: [
      it('誤字・表記ゆれ', '字のまちがいや、同じ言葉の書き方のゆれがないか', '①'),
      it('説明しすぎ', '絵で見せられることを、セリフで全部言っていないか', '①'),
      it('長さとリズム', '声に出して読んで、長すぎ・言いにくい所がないか', '①'),
      it('年齢と時代に合う言葉', 'キャラの年齢や時代に合わない言葉がないか', '①'),
      it('語り・心の声・セリフ', '3つの区別がつくか', '①②'),
    ],
  },
  {
    name: '読者のわかりやすさ',
    items: [
      it('だれ・どこ・いつ', '初めての読者が、最初の数コマで状況をつかめるか', '①'),
      it('誤解されそうな所', '読者が別の意味に取りそうな所がないか', '①'),
      it('情報を出す順', 'オチの前に答えを見せてしまっていないか', '①②'),
      it('内輪の言葉', '説明なしの専門用語や内輪の話がないか', '①'),
    ],
  },
  {
    name: 'めくりとテンポ',
    items: [
      it('めくり', '驚きやオチを、ページをめくった最初のコマで見せているか（SNSに1枚ずつ載せるときは、次の画像に送った最初）', '①②'),
      it('間', '間を取るコマ、ためのコマがあるか。同じ大きさのコマが続きすぎないか', '①②'),
      it('引き', 'ページや話の終わりが、次を読みたくなる終わり方か', '①'),
    ],
  },
  {
    name: '作品の雰囲気',
    items: [
      it('ギャグとシリアスの温度', '作品の雰囲気からずれた場面やセリフがないか', '①'),
      it('読者の年齢', '想定する読者の年齢に合う内容と言葉か', '①'),
      it('世界の決まり', '作品で決めたルールに反していないか', '①'),
    ],
  },
  {
    name: '表現の配慮',
    items: [
      it('偏見・決めつけ', '性別・国・職業などの決めつけや、人を傷つける描き方がないか', '①③'),
      it('子どもの安全', 'まねすると危ない行動が、そのまま良いことに見えていないか', '①③'),
      it('実在のものとの近さ', '実在の人・商品名・ほかの作品に似すぎていないか', '①③'),
      it('暴力・性的な表現', '載せる場所の決まりに合う程度か', '①③'),
      it('事実のまちがい', '調べればわかる事実がまちがっていないか', '①'),
    ],
  },
  {
    name: '資料どうしの食い違い',
    items: [
      it('ストーリーとの食い違い', 'テキストネームが正式版のストーリーと食い違っていないか', '①'),
      it('設定・決定事項との食い違い', 'キャラ設定や決定事項と食い違っていないか', '①'),
      it('前の話との食い違い', 'シリーズもので、前の話と食い違っていないか', '①'),
      it('絵との食い違い', '画像ネームや完成原稿が、テキストネームと食い違っていないか', '②③'),
    ],
  },
];

/** 作り手の好みで決まる分類（要修正にしない） */
export const TASTE_CATEGORIES = ['話の組み立て', 'めくりとテンポ', '作品の雰囲気'];

/** チェック①で見る項目（分類つき） */
export function check1Items(): { category: string; item: CheckItem }[] {
  return CHECK_CATEGORIES.flatMap((c) => c.items.filter((x) => x.stages.includes('①')).map((item) => ({ category: c.name, item })));
}

export type Severity = '要修正' | '注意' | '確認';
export const SEVERITIES: Severity[] = ['要修正', '注意', '確認'];

export const NO_PROBLEM_TEXT = '食い違いは見つかりませんでした';

/** 前回のチェックの指摘と、本人の判断（再チェックの依頼文に入れる） */
export interface RecheckLine {
  place: string;
  label: string; // 分類／項目
  problem: string;
  result: string; // 採用して直した／見送り（わざと）など
}

/** 依頼文に入れる、チェックのやり方と返し方 */
export function checkGuide(o: { intentional?: string; recheck?: RecheckLine[] } = {}): string {
  const items = check1Items();
  const lines: string[] = [
    '## 整合性チェックのやり方',
    'あなたは漫画の編集者・プロの漫画家として、上の「正式版」にある、この話の全ページのテキストネームを見ます。下の項目で、このまま描くと漫画としておかしくなる所、AIの作画でまちがえやすい所を見つけてください。作者の意図は変えません。',
    '',
    `### 見る項目（${CHECK_CATEGORIES.length}分類・${items.length}項目）`,
    '「（指定）」の付いた項目は、絵はまだないので「テキストネームに、その指定が書いてあるか・書いてある指定に無理がないか」を見ます。',
  ];
  for (const c of CHECK_CATEGORIES) {
    const own = c.items.filter((x) => x.stages.includes('①'));
    if (!own.length) continue;
    lines.push(`- ${c.name}${TASTE_CATEGORIES.includes(c.name) ? '（好みで決まる分類）' : ''}`);
    for (const x of own) lines.push(`  - ${x.name}${x.stages.length > 1 ? '（指定）' : ''}：${x.look}`);
  }
  lines.push(
    '',
    '### 指摘の重さ（3段階）',
    '- 要修正：このまま描くと絵や話が明らかにおかしくなる所。',
    '- 注意：指定が足りず、AIの作画でまちがえやすい所（例：服の指定がなく、いつもの服で描かれそうなコマ）。',
    '- 確認：わざとかもしれない所。修正案は書かず、問題の欄で「わざとですか？」と聞くだけにする。',
    `- 好みで決まる分類（${TASTE_CATEGORIES.join('・')}）は、要修正にしない（注意か確認）。`,
    '- 判断がつかないときは、要修正ではなく確認にする。',
    '- 要修正と注意はすべて出す。確認は話全体で5件まで。',
    '',
    '### 直さないもの',
    '- ギャグ、わざとの矛盾、わざと不自然な動き、伏線は直さない（指摘しない）。',
    '- 上の資料の「伏線」と「決定事項」に登録済みのものは直さない。',
  );
  const intentional = o.intentional?.trim();
  if (intentional) lines.push('- 作者が「わざと」と書いた所（指摘しない）：', ...intentional.split('\n').filter((l) => l.trim()).map((l) => `  - ${l.trim().replace(/^[-・*]\s*/, '')}`));
  if (o.recheck?.length) {
    lines.push(
      '',
      '### 再チェック（前回の指摘と、作者の判断）',
      '- まず、直した所が新しい矛盾を生んでいないかを見てください。',
      '- 見送った指摘は、もう一度出さないでください。',
      ...o.recheck.map((x) => `- ${x.place}・${x.label}：${x.problem} → ${x.result}`),
    );
  }
  lines.push(
    '',
    '### 返事の本文の形（この形のとおりに書く）',
    '指摘ごとに「## 指摘1」「## 指摘2」…の見出しを付け、ページ順に並べる。各指摘は次の6行：',
    '',
    '## 指摘1',
    '- 場所: 1ページ ■右上コマ',
    '- 項目: 服・持ち物・状態のつながり／衣装',
    '- 重さ: 要修正',
    '- 問題: 寝起きの場面なのに、パパの服の指定がなく、いつものエプロン姿で描かれてしまう。',
    '- 修正前: 表情・しぐさ：パパがベッドで目を覚ます。',
    '- 修正案: 表情・しぐさ：パパがベッドで目を覚ます。パジャマ（水色のしましま上下）。',
    '',
    '書き方の決まり：',
    '- 場所は「◯ページ」から書く（コマはテキストネームの書き方で）。',
    '- 項目は「分類／項目」の形で、上の項目名をそのまま使う。',
    '- 修正前は、テキストネームの本文から1文字も変えずにそのまま写す（アプリがその文を探して置き換えます）。1行か数行の短い所だけにする。',
    '- 修正案は、修正前の部分を直したものだけ。行を足すときは、すぐ前の行を修正前に写し、修正案にその行と足す行を書く。',
    '- 直したテキストネームの全文は書かない。',
    '- 確認の指摘は、修正前だけ書いて、修正案の行は書かない。',
    '- 最後に、作者に聞きたいことがあれば「## 確認したいこと」の見出しで箇条書きにする（なければ書かない）。',
    `- 直す所が1つもなければ、本文に「${NO_PROBLEM_TEXT}」とだけ書く。`,
  );
  return lines.join('\n');
}

// ---------- 返事の読み取り ----------

export interface Finding {
  key: string; // 指摘の番号（文字）。判断の記録に使う
  no: number;
  place: string;
  page: number | null;
  category: string;
  item: string;
  severity: Severity;
  problem: string;
  before: string;
  after: string;
}

export interface CheckResult {
  findings: Finding[];
  questions: string[]; // 確認したいこと
  clean: boolean; // 「食い違いは見つかりませんでした」
}

const zen = (s: string) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

const FIELD: [RegExp, keyof Pick<Finding, 'place' | 'category' | 'severity' | 'problem' | 'before' | 'after'>][] = [
  [/^(場所|位置|ページ)$/, 'place'],
  [/^(項目|分類|分類[／/]項目)$/, 'category'],
  [/^(重さ|重要度|レベル)$/, 'severity'],
  [/^(問題|内容|指摘)$/, 'problem'],
  [/^(修正前|元の文|元|before)$/i, 'before'],
  [/^(修正案|修正後|直した文|after)$/i, 'after'],
];

function fieldOf(k: string) {
  const t = k.trim().replace(/^\*\*|\*\*$/g, '');
  for (const [re, f] of FIELD) if (re.test(t)) return f;
  return null;
}

/** 「1ページ ■右上コマ」「p3」→ ページ番号 */
export function pageFromPlace(place: string): number | null {
  const s = zen(place);
  const m = s.match(/(\d+)\s*(?:ページ|頁|[pP](?![a-zA-Z]))/) ?? s.match(/[pP]\.?\s*(\d+)/);
  return m ? Number(m[1]) : null;
}

function severityOf(v: string): Severity {
  if (/要修正|必須|修正/.test(v)) return '要修正';
  if (/確認|わざと/.test(v)) return '確認';
  return '注意';
}

/** 返事の本文から指摘を取り出す */
export function parseFindings(body: string): CheckResult {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const findings: Finding[] = [];
  const questions: string[] = [];
  let cur: Record<string, string> | null = null;
  let curNo = 0;
  let curField: string | null = null;
  let inQuestions = false;
  let fence = false;
  const flush = () => {
    if (!cur) return;
    const label = (cur.category ?? '').trim();
    const [category, item] = label.includes('／') || label.includes('/') ? label.split(/[／/]/, 2).map((x) => x.trim()) : ['', label];
    const place = (cur.place ?? '').trim();
    const sev = severityOf(cur.severity ?? '');
    findings.push({
      key: String(curNo),
      no: curNo,
      place,
      page: pageFromPlace(place),
      category,
      item,
      severity: sev,
      problem: (cur.problem ?? '').trim(),
      before: trimBlock(cur.before ?? ''),
      after: sev === '確認' && !cur.after ? '' : trimBlock(cur.after ?? ''),
    });
    cur = null;
    curField = null;
    fence = false;
  };
  for (const raw of lines) {
    const h = raw.match(/^#{1,4}\s*(.+?)\s*$/);
    if (h) {
      const m = zen(h[1]).match(/^指摘\s*(\d+)/);
      flush();
      inQuestions = false;
      if (m) {
        cur = {};
        curNo = Number(m[1]);
      } else if (/確認したいこと|聞きたいこと|質問/.test(h[1])) inQuestions = true;
      continue;
    }
    if (inQuestions) {
      const li = raw.match(/^\s*(?:[-*・]|\d+[.)])\s+(.+)$/);
      if (li) questions.push(li[1].trim());
      continue;
    }
    if (!cur) continue;
    const kv = raw.match(/^\s*(?:[-*・]\s*)?([^:：\n]{1,12})\s*[:：]\s?(.*)$/);
    const f = kv ? fieldOf(kv[1]) : null;
    if (kv && f && /^\s*[-*・]/.test(raw) && !fence) {
      curField = f;
      cur[f] = kv[2];
    } else if (curField && (curField === 'before' || curField === 'after' || curField === 'problem')) {
      // 2行目以降（字下げ・引用・コードの囲みを外して続ける）。囲みの外の空行で、その欄は終わり（後ろの説明文を本文に混ぜない）
      if (/^\s*```/.test(raw)) {
        fence = !fence;
        continue;
      }
      if (!raw.trim() && !fence) {
        if (cur[curField].trim()) curField = null;
        continue;
      }
      cur[curField] = `${cur[curField]}\n${raw.replace(/^\s{2,4}/, '').replace(/^>\s?/, '')}`;
    }
  }
  flush();
  findings.sort((a, b) => (a.page ?? 9999) - (b.page ?? 9999) || a.no - b.no);
  const clean = findings.length === 0 && body.includes(NO_PROBLEM_TEXT);
  return { findings, questions, clean };
}

/** 前後の空行・囲みの記号を外す */
function trimBlock(s: string): string {
  let t = s.replace(/^\s*```[^\n]*\n?/, '').replace(/\n?```\s*$/, '');
  t = t.replace(/^\n+|\n+$/g, '');
  if (/^\s*(なし|ー|―|-|（なし）)\s*$/.test(t)) return '';
  return t.replace(/\s+$/, '');
}

const QUOTES: [string, string][] = [
  ['「', '」'],
  ['『', '』'],
  ['"', '"'],
  ['“', '”'],
  ['`', '`'],
];
function unquote(s: string): string {
  const t = s.trim();
  for (const [a, b] of QUOTES) if (t.length > 2 && t.startsWith(a) && t.endsWith(b) && !t.slice(1, -1).includes(b)) return t.slice(1, -1);
  return t;
}

/** 1か所を置き換える。本文にそのまま無ければ、囲みの記号を外した形でも探す */
export function replaceOnce(content: string, before: string, after: string): string | null {
  if (!before.trim()) return null;
  const tries: [string, string][] = [[before, after]];
  const ub = unquote(before);
  if (ub !== before) tries.push([ub, unquote(after)]);
  const tb = before.trim();
  if (tb !== before) tries.push([tb, after.trim()]);
  for (const [b, a] of tries) {
    const i = content.indexOf(b);
    if (i >= 0) return content.slice(0, i) + a + content.slice(i + b.length);
  }
  // 行ごとの前後の空白だけ違う場合
  const norm = (x: string) => x.split('\n').map((l) => l.trim()).join('\n');
  const nb = norm(ub);
  if (nb.includes('\n') || nb) {
    const lines = content.split('\n');
    const want = nb.split('\n');
    for (let i = 0; i + want.length <= lines.length; i++) {
      if (want.every((w, j) => lines[i + j].trim() === w)) {
        return [...lines.slice(0, i), unquote(after), ...lines.slice(i + want.length)].join('\n');
      }
    }
  }
  return null;
}

/** 1ページ分の修正をまとめて当てる。置き換えられなかった指摘は missing に入る */
export function applyFixes(content: string, fixes: { key: string; before: string; after: string }[]): { content: string; applied: string[]; missing: string[] } {
  let cur = content;
  const applied: string[] = [];
  const missing: string[] = [];
  for (const f of fixes) {
    const next = replaceOnce(cur, f.before, f.after);
    if (next === null) missing.push(f.key);
    else {
      cur = next;
      applied.push(f.key);
    }
  }
  return { content: cur, applied, missing };
}

export function countBySeverity(findings: Finding[]): Record<Severity, number> {
  const out: Record<Severity, number> = { 要修正: 0, 注意: 0, 確認: 0 };
  for (const f of findings) out[f.severity]++;
  return out;
}

/** 「指摘 3件（要修正 2・注意 1）」 */
export function summaryLine(findings: Finding[]): string {
  const c = countBySeverity(findings);
  const parts = SEVERITIES.filter((s) => c[s]).map((s) => `${s} ${c[s]}`);
  return `指摘 ${findings.length}件${parts.length ? `（${parts.join('・')}）` : ''}`;
}
