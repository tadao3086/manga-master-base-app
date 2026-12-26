// 引き継ぎ資料の組み立て（画面に依らない）。何を入れるかは頼む内容ごとの決まり＋本人の入れる／外す。
import { REQUEST_PURPOSE_LABEL, type RequestPurpose, type Rule } from '../db/types';
import { komaRulesText, komaUse } from './komaRules';

export interface HandoffOfficial {
  label: string;
  slot: string;
  id: string;
  no: number;
  content: string;
  group?: OfficialGroup; // 別々に外せるまとまり（無ければ「正式版」のレ点1つでまとめて外す）
}
export type OfficialGroup = 'prevStory' | 'story' | 'prev' | 'current';
export const OFFICIAL_GROUP_LABEL: Record<OfficialGroup, string> = { prevStory: '前の話のストーリー', story: 'ストーリー', prev: '前のページ', current: 'いまのページ' };
export interface HandoffCast {
  key: string; // キャラID|派生|世界線
  name: string;
  role: string;
  note: string;
  variantName: string | null;
  worldName: string | null;
  settings: { label: string; value: string; draft: boolean }[];
}
export interface HandoffData {
  requestId: string;
  workId: string;
  workTitle: string;
  episodeId: string | null;
  episodeNumber: number | null;
  episodeTitle: string;
  page: number | null;
  purpose: RequestPurpose;
  instruction: string;
  design: { theme: string; direction: string; longPlan: string };
  officials: HandoffOfficial[];
  baseVersionId: string | null;
  cast: HandoffCast[];
  castSnapshotAt: string | null;
  rules: Rule[];
  conflicts: { key: string; title: string; rules: Rule[] }[];
  foreshadows: { title: string; detail: string; status: string; where: string }[];
  timeline: { when: string; title: string; detail: string }[];
  memories: { title: string; text: string }[];
  decisions: { decided: { text: string; reason: string }[]; open: { text: string; reason: string }[]; rejected: { text: string; reason: string }[] };
  replyTemplate: string;
  extra?: string; // 頼む内容ごとの追加の説明（画像ネームの下書きの書き方など）
  extraNoCast?: string; // 登場キャラを1人も入れないときの説明（「登場キャラ」の欄を指す案内のない形）
}

export type SectionKey = 'design' | 'official' | 'cast' | 'rules' | 'koma' | 'foreshadow' | 'timeline' | 'memory' | 'decisions';
export const SECTION_LABEL: Record<SectionKey, string> = {
  design: '作品の設計',
  official: '正式版（参照版）',
  cast: '登場キャラ',
  rules: '制作ルール',
  koma: 'コマ割りの決まり',
  foreshadow: '伏線',
  timeline: '時系列',
  memory: '制作記憶（承認済み）',
  decisions: '決定事項',
};
export const SECTION_KEYS = Object.keys(SECTION_LABEL) as SectionKey[];

/** 頼む内容ごとに、最初から入れる項目 */
export function defaultOn(purpose: RequestPurpose, key: SectionKey): boolean {
  if (key === 'koma') return komaUse(purpose) !== null;
  if (purpose === 'imagename' || purpose === 'namedraft') return key === 'official' || key === 'cast' || key === 'rules';
  // ②画像ネーム・③完成原稿のチェック：画像も送るので、絵と見比べるのに要る資料だけ（トークンの節約。外した項目は画面で足せる）
  if (purpose === 'imagecheck' || purpose === 'artcheck') return key === 'official' || key === 'cast' || key === 'rules' || key === 'foreshadow' || key === 'decisions';
  return true;
}

export function isOn(purpose: RequestPurpose, sections: Record<string, boolean>, key: SectionKey): boolean {
  return sections[key] ?? defaultOn(purpose, key);
}

/** 新しい依頼のレ点の始まり。見比べる依頼（整合性）だけは登録したキャラを入れ、ほかは1人も入れない */
export function startSections(purpose: RequestPurpose): Record<string, boolean> {
  const compare = purpose === 'check' || purpose === 'namecheck' || purpose === 'imagecheck' || purpose === 'artcheck';
  return compare ? {} : { cast: false };
}

// レ点の記録：1つずつの記録（cast:… / official:…）→ 前の版のまとめたレ点（cast / official）→ 頼む内容ごとの決まり、の順に見る
export const castKey = (c: Pick<HandoffCast, 'key'>) => `cast:${c.key}`;
export const officialKey = (o: Pick<HandoffOfficial, 'group'>) => (o.group ? `official:${o.group}` : 'official');
export const isCastOn = (d: HandoffData, sections: Record<string, boolean>, c: HandoffCast) => sections[castKey(c)] ?? isOn(d.purpose, sections, 'cast');
export const isOfficialOn = (d: HandoffData, sections: Record<string, boolean>, o: HandoffOfficial) => sections[officialKey(o)] ?? isOn(d.purpose, sections, 'official');

/** レ点で選んだキャラ・正式版だけにした材料 */
function pickData(d: HandoffData, sections: Record<string, boolean>): HandoffData {
  return { ...d, cast: d.cast.filter((c) => isCastOn(d, sections, c)), officials: d.officials.filter((o) => isOfficialOn(d, sections, o)) };
}

/** 資料に入る項目と、その文 */
function sectionsIn(picked: HandoffData, sections: Record<string, boolean>): { key: SectionKey; text: string }[] {
  return SECTION_KEYS.flatMap((key) => {
    // 登場キャラと正式版は、もう選んだものだけになっている
    if (key !== 'cast' && key !== 'official' && !isOn(picked.purpose, sections, key)) return [];
    const text = sectionText(picked, key);
    return text ? [{ key, text }] : [];
  });
}

export function targetLabel(d: Pick<HandoffData, 'workTitle' | 'episodeNumber' | 'episodeTitle' | 'page'>): string {
  return [d.workTitle, d.episodeNumber !== null ? `第${d.episodeNumber}話${d.episodeTitle ? `「${d.episodeTitle}」` : ''}` : '', d.page ? `${d.page}ページ` : ''].filter(Boolean).join(' ');
}

const reasonOf = (r: string) => (r ? `（理由：${r}）` : '');

/** 各項目の文（空の項目は null） */
export function sectionText(d: HandoffData, key: SectionKey): string | null {
  switch (key) {
    case 'design': {
      const lines = [d.design.theme && `- テーマ：${d.design.theme}`, d.design.direction && `- 方向性：${d.design.direction}`, d.design.longPlan && `- 長期構成：\n${d.design.longPlan}`].filter(Boolean);
      return lines.length ? lines.join('\n') : null;
    }
    case 'official':
      return d.officials.length ? d.officials.map((o) => `### ${o.label}（正式版 第${o.no}版）\n${o.content.trim() || '（本文なし）'}`).join('\n\n') : null;
    case 'cast':
      return d.cast.length
        ? [
            d.castSnapshotAt ? `（CHARACTER BASE の写し：${d.castSnapshotAt.slice(0, 10)} 時点。（仮）は仮の設定）` : '',
            ...d.cast.map((c) =>
              [
                `### ${c.name}${c.role ? `（${c.role}）` : ''}`,
                c.variantName && `- 派生デザイン：${c.variantName}`,
                c.worldName && `- 世界線：${c.worldName}`,
                ...c.settings.map((s) => `- ${s.label}：${s.value.replace(/\n+/g, ' ')}${s.draft ? '（仮）' : ''}`),
                c.note && `- メモ：${c.note}`,
              ]
                .filter(Boolean)
                .join('\n'),
            ),
          ]
            .filter(Boolean)
            .join('\n\n')
        : null;
    case 'rules':
      return d.rules.length ? d.rules.map((r) => `- ${r.title}：${r.text.replace(/\n+/g, ' ')}`).join('\n') : null;
    case 'koma':
      return komaRulesText(d.purpose);
    case 'foreshadow':
      return d.foreshadows.length ? d.foreshadows.map((f) => `- ${f.title}（${f.status}${f.where ? `・${f.where}` : ''}）${f.detail ? `：${f.detail.replace(/\n+/g, ' ')}` : ''}`).join('\n') : null;
    case 'timeline':
      return d.timeline.length ? d.timeline.map((t) => `- ${t.when ? `${t.when}：` : ''}${t.title}${t.detail ? ` — ${t.detail.replace(/\n+/g, ' ')}` : ''}`).join('\n') : null;
    case 'memory':
      return d.memories.length ? d.memories.map((m) => `### ${m.title}\n${m.text}`).join('\n\n') : null;
    case 'decisions': {
      const parts: string[] = [];
      if (d.decisions.decided.length) parts.push('### 決まったこと\n' + d.decisions.decided.map((x) => `- ${x.text}${reasonOf(x.reason)}`).join('\n'));
      if (d.decisions.open.length) parts.push('### まだ決まっていないこと\n' + d.decisions.open.map((x) => `- ${x.text}`).join('\n'));
      if (d.decisions.rejected.length) parts.push('### やめた案（使わない）\n' + d.decisions.rejected.map((x) => `- ${x.text}${reasonOf(x.reason)}`).join('\n'));
      return parts.length ? parts.join('\n\n') : null;
    }
  }
}

/** 全文を組み立てる */
export function buildHandoff(all: HandoffData, sections: Record<string, boolean>): string {
  const d = pickData(all, sections);
  const out: string[] = [
    `# 制作依頼：${targetLabel(d)}（${REQUEST_PURPOSE_LABEL[d.purpose]}）`,
    'これは漫画制作の引き継ぎ資料です。下の正式版・設定・決定事項を前提にして作業してください。正式版を書き換えるのではなく、案として返してください。',
    '',
    '## 頼みたいこと',
    d.instruction.trim() || '（ここに頼みたいことを書いてください）',
  ];
  for (const s of sectionsIn(d, sections)) out.push('', `## ${SECTION_LABEL[s.key]}`, s.text);
  const extra = d.cast.length ? d.extra : (d.extraNoCast ?? d.extra);
  if (extra) out.push('', extra);
  out.push('', '## 返し方', d.replyTemplate);
  return out.join('\n');
}

// ---------- 選んでいないキャラの名前が残っていないか ----------
const plain = (s: string) => s.normalize('NFKC').toLowerCase();
const isLatin = (c: string | undefined) => !!c && /[\p{Script=Latin}0-9]/u.test(c);

/** 文の中の名前の場所。英字の名前は、別の単語の一部（Al と also など）を数えない */
function nameSpots(text: string, name: string): number[] {
  const out: number[] = [];
  for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + 1)) {
    const end = i + name.length;
    if ((isLatin(name[0]) && isLatin(text[i - 1])) || (isLatin(name[name.length - 1]) && isLatin(text[end]))) continue;
    out.push(i);
  }
  return out;
}

export interface LeftName {
  name: string;
  places: string[];
}

/** 選んでいない登録キャラの名前が、依頼文に入る本文のどこに残っているか（知らせるだけで、本文は変えない） */
export function findLeftNames(d: HandoffData, sections: Record<string, boolean>, o: { editedText?: string | null; more?: { place: string; text: string }[] } = {}): LeftName[] {
  const picked = pickData(d, sections);
  const on = new Set(picked.cast.map((c) => plain(c.name.trim())));
  const all = [...new Set(d.cast.map((c) => c.name.trim()).filter(Boolean))];
  const off = all.filter((n) => !on.has(plain(n)));
  if (!off.length) return [];
  const texts: { place: string; text: string }[] = [];
  if (typeof o.editedText === 'string') texts.push({ place: '手で直した全文', text: o.editedText });
  else {
    texts.push({ place: '作品名・話のタイトル', text: `${d.workTitle}\n${d.episodeTitle}` }, { place: '頼みたいこと', text: d.instruction });
    for (const x of picked.officials) texts.push({ place: x.label.replace(/^\d+ページ（前のページ）/, '前のページ').replace('（いまの正式版）', ''), text: x.content });
    for (const c of picked.cast) texts.push({ place: `登場キャラ「${c.name}」の設定`, text: sectionText({ ...picked, cast: [c] }, 'cast') ?? '' });
    for (const s of sectionsIn(picked, sections)) if (s.key !== 'official' && s.key !== 'cast' && s.key !== 'koma') texts.push({ place: SECTION_LABEL[s.key], text: s.text });
    texts.push(...(o.more ?? []));
  }
  const ready = texts.map((t) => ({ place: t.place, text: plain(t.text) }));
  return off.flatMap((name) => {
    const n = plain(name);
    // 「花」を探すとき、登録してある「花子」の中の「花」は数えない
    const longer = all.map(plain).filter((x) => x !== n && x.includes(n));
    const places = ready
      .filter((t) => {
        const covered = longer.flatMap((l) => nameSpots(t.text, l).map((i) => [i, i + l.length]));
        return nameSpots(t.text, n).some((i) => !covered.some(([a, b]) => a <= i && i + n.length <= b));
      })
      .map((t) => t.place);
    return places.length ? [{ name, places: [...new Set(places)] }] : [];
  });
}

/** 秘密の値らしきもの（パスワード・APIキーなど）。見つかったら送る前に止める */
export function findSecrets(text: string): string[] {
  const pats: [RegExp, string][] = [
    [/sk-[A-Za-z0-9_-]{16,}/, 'APIキーらしき文字（sk-…）'],
    [/AKIA[0-9A-Z]{16}/, 'クラウドの鍵らしき文字（AKIA…）'],
    [/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, 'ログインのトークンらしき文字（eyJ…）'],
    [/-----BEGIN [A-Z ]*PRIVATE KEY/, '秘密鍵'],
    [/APP_PASSWORD|service_role/i, 'アプリの秘密の設定名'],
    [/(パスワード|password|passwd|暗証番号)\s*[:：=]\s*\S+/i, 'パスワードらしき行'],
  ];
  return pats.filter(([re]) => re.test(text)).map(([, label]) => label);
}
