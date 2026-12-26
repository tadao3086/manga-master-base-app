// 作品の「写し（バンドル）」と、そこから引き継ぎ資料の材料を作る処理（画面にもデータベースにも依らない）。
// アプリ（端末の中のデータ）と、AIとの直接連携のサーバー（Cloudflare に置いた写し）の両方で同じものを使う。
import { FORESHADOW_STATUS_LABEL, type ForeshadowStatus, type ProposalKind, type RequestPurpose, type Rule, type DecisionStatus } from '../db/types';
import type { HandoffData, OfficialGroup } from './handoff';
import { makeTemplate, stripReplyHeaders } from './intake';
import { draftGuide } from './nameDraft';
import { STAGE_OF, checkGuide, isCheckKind, type RecheckLine } from './nameCheck';
import { outfitGuide } from './cbFields';
import { enshutsuDraftMap, enshutsuGuide } from './enshutsu';
import { pageAimGuide } from './komaRules';

/** 視線の書き方（0.58.0）。テキストネーム・整合性チェック・コマ割りの下書きの依頼に入る */
export function gazeGuide(hasCast = true): string {
  return [
    '## 視線の書き方（テキストネーム）',
    `- だれかがだれかを見るコマには、「視線：〔見る人〕→〔見る相手〕」の行を書く（何人もいるときは／で区切る）。読者を見るときは「視線：〔見る人〕→読者」。${hasCast ? '〔 〕には「登場キャラ」の名前を入れる。' : '〔 〕には、話に出てくる人物の名前を入れる。'}`,
    '- 話しかけている人は相手を、聞いている人は話す人を見るのが基本。会話しているのに正面を向いたままにしない。',
    '- わざと目をそらす・よそ見をするときは、ト書きにそう書く（視線の行には人か読者だけを書く）。',
  ].join('\n');
}
import { normalize } from './search';

export const BUNDLE_VERSION = 1;
export const slotKey = (kind: ProposalKind, page: number | null) => `${kind}|${page ?? 'story'}`;

export interface BundleEpisode {
  id: string;
  number: number;
  title: string;
  pageCount: number;
  official: Record<string, { id: string; no: number; content: string }>; // 枠 → いまの正式版
}
export interface BundleCast {
  episodeId: string | null;
  key: string; // キャラID|派生|世界線（同じ組み合わせは1つ）
  name: string;
  role: string;
  note: string;
  variantName: string | null;
  worldName: string | null;
  settings: { label: string; value: string; draft: boolean }[];
}
export interface WorkBundle {
  bundleVersion: number;
  exportedAt: string;
  work: { id: string; title: string; theme: string; direction: string; longPlan: string };
  episodes: BundleEpisode[];
  cast: BundleCast[];
  castSnapshotAt: string | null;
  rules: Rule[]; // 使っているルール（共通＋この作品）
  foreshadows: { title: string; detail: string; status: ForeshadowStatus; plantedEpisodeId: string | null; plantedPage: number | null; resolveEpisodeId: string | null; resolvePage: number | null }[];
  timeline: { order: number; when: string; title: string; detail: string; episodeIds: string[] }[];
  memories: { title: string; text: string; episodeId: string | null; createdAt: string }[]; // 承認済みだけ
  decisions: { status: DecisionStatus; text: string; reason: string; episodeId: string | null }[];
}

/**
 * 作品情報の「中身の指紋」。作った日時（exportedAt）は除くので、中身が同じなら同じ値になる。
 * アプリ（いまの端末のデータ）とサーバー（Claude に見せている作品情報）で比べて、古くなったかを知るのに使う。
 */
export async function bundleFingerprint(b: WorkBundle): Promise<string> {
  const text = JSON.stringify({ ...b, exportedAt: '' });
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export interface AppliedRules {
  rules: Rule[];
  conflicts: { key: string; title: string; rules: Rule[] }[];
}

export const ruleKey = (title: string) => normalize(title).replace(/\s+/g, '');

/** 当てはまるルール。同じ項目名が重なったら conflicts に入れ、選ぶまで使わない */
export function applyRules(all: Rule[], workId: string, purpose: ProposalKind | 'all'): AppliedRules {
  const list = all.filter((r) => r.enabled && (r.workId === null || r.workId === workId) && (r.purpose === 'all' || purpose === 'all' || r.purpose === purpose));
  const groups = new Map<string, Rule[]>();
  for (const r of list) {
    const k = ruleKey(r.title);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const rules: Rule[] = [];
  const conflicts: AppliedRules['conflicts'] = [];
  for (const [k, g] of groups) {
    if (g.length === 1) rules.push(g[0]);
    else conflicts.push({ key: k, title: g[0].title, rules: g });
  }
  return { rules, conflicts };
}

export interface HandoffRequest {
  id: string;
  purpose: RequestPurpose;
  episodeId: string | null;
  page: number | null;
  instruction: string;
  ruleChoice: Record<string, string>;
  intentional?: string; // 整合性チェック：わざとの所
  recheck?: RecheckLine[]; // 整合性チェック：前回の指摘と判断
}

/** 写しと依頼から、引き継ぎ資料の材料を作る。reply は返し方（アプリ＝見出しを付けて返す／直接連携＝ツールで返す） */
export function composeHandoff(b: WorkBundle, r: HandoffRequest, reply: 'template' | 'mcp' = 'template'): HandoffData {
  const episodes = [...b.episodes].sort((a, c) => a.number - c.number);
  const ep = r.episodeId ? episodes.find((e) => e.id === r.episodeId) ?? null : null;
  if (r.episodeId && !ep) throw new Error('依頼先の話が見つかりません（削除された可能性があります）。');
  const page = r.page;
  const epById = new Map(episodes.map((e) => [e.id, e]));
  const officialOf = (e: BundleEpisode | null | undefined, kind: ProposalKind, p: number | null) => {
    const o = e?.official[slotKey(kind, p)];
    return o ? { ...o, slot: slotKey(kind, p) } : undefined;
  };
  const officials: HandoffData['officials'] = [];
  // 正式版に返事の見出しがまぎれていたら、依頼文に入れる前に取り除く（貼り戻したときに振り分けを間違えないように）
  const push = (label: string, m: ReturnType<typeof officialOf>, group?: OfficialGroup) =>
    m && officials.push({ label, slot: m.slot, id: m.id, no: m.no, content: stripReplyHeaders(m.content), ...(group ? { group } : {}) });
  const prevEp = ep ? episodes.filter((e) => e.number < ep.number).pop() : undefined;
  if (r.purpose === 'story') {
    if (prevEp) push(`前の話（第${prevEp.number}話）のストーリー`, officialOf(prevEp, 'story', null), 'prevStory');
    push(`第${ep!.number}話のストーリー（いまの正式版）`, officialOf(ep, 'story', null), 'story');
  } else if (r.purpose === 'textname') {
    push(`第${ep!.number}話のストーリー`, officialOf(ep, 'story', null), 'story');
    if (page && page > 1) push(`${page - 1}ページ（前のページ）のテキストネーム`, officialOf(ep, 'textname', page - 1), 'prev');
    push(`${page}ページのテキストネーム（いまの正式版）`, officialOf(ep, 'textname', page), 'current');
  } else if (r.purpose === 'imagename') {
    push(`${page}ページのテキストネーム`, officialOf(ep, 'textname', page), 'current');
    push(`${page}ページの画像ネームのプロンプト（いまの正式版）`, officialOf(ep, 'imagename', page), 'current');
  } else if (r.purpose === 'namedraft') {
    push(`第${ep!.number}話のストーリー`, officialOf(ep, 'story', null));
    if (page) {
      // 1ページだけ：前のページは、服装や場所の続きを合わせるために見せる
      if (page > 1) push(`${page - 1}ページ（前のページ）のテキストネーム`, officialOf(ep, 'textname', page - 1));
      push(`${page}ページのテキストネーム`, officialOf(ep, 'textname', page));
    } else for (let p = 1; p <= ep!.pageCount; p++) push(`${p}ページのテキストネーム`, officialOf(ep, 'textname', p));
  } else if (r.purpose === 'namecheck') {
    if (prevEp) push(`前の話（第${prevEp.number}話）のストーリー`, officialOf(prevEp, 'story', null));
    push(`第${ep!.number}話のストーリー`, officialOf(ep, 'story', null));
    for (let p = 1; p <= ep!.pageCount; p++) push(`${p}ページのテキストネーム`, officialOf(ep, 'textname', p));
  } else if (r.purpose === 'imagecheck' || r.purpose === 'artcheck') {
    // 絵と見比べるのは、各ページのテキストネームと画像ネームのプロンプト（トークンを節約するため、ストーリーは入れない）
    for (let p = 1; p <= ep!.pageCount; p++) {
      push(`${p}ページのテキストネーム`, officialOf(ep, 'textname', p));
      push(`${p}ページの画像ネームのプロンプト`, officialOf(ep, 'imagename', p));
    }
  } else if (r.purpose === 'check') {
    for (const e of episodes) push(`第${e.number}話${e.title ? `「${e.title}」` : ''}のストーリー`, officialOf(e, 'story', null));
    if (ep) for (let p = 1; p <= ep.pageCount; p++) push(`第${ep.number}話 ${p}ページのテキストネーム`, officialOf(ep, 'textname', p));
  } else if (ep) {
    push(`第${ep.number}話のストーリー`, officialOf(ep, 'story', null), 'story');
    if (page) push(`${page}ページのテキストネーム`, officialOf(ep, 'textname', page), 'current');
  }
  const whole = r.purpose === 'check';
  const targetKind: ProposalKind | null = r.purpose === 'free' || r.purpose === 'check' || r.purpose === 'namedraft' || isCheckKind(r.purpose) ? null : r.purpose;
  const base = targetKind ? officialOf(ep, targetKind, targetKind === 'story' ? null : page) : undefined;

  const seen = new Set<string>();
  const cast: HandoffData['cast'] = [];
  for (const c of b.cast) {
    if (!(whole || c.episodeId === null || c.episodeId === r.episodeId) || seen.has(c.key)) continue;
    seen.add(c.key);
    cast.push({ key: c.key, name: c.name, role: c.role, note: c.note, variantName: c.variantName, worldName: c.worldName, settings: c.settings });
  }

  const applied = applyRules(
    b.rules,
    b.work.id,
    r.purpose === 'free' || r.purpose === 'check' ? 'all' : r.purpose === 'namedraft' || r.purpose === 'imagecheck' || r.purpose === 'artcheck' ? 'imagename' : r.purpose === 'namecheck' ? 'textname' : r.purpose,
  );
  const rules = [...applied.rules];
  for (const c of applied.conflicts) {
    const pick = c.rules.find((x) => x.id === r.ruleChoice[c.key]);
    if (pick) rules.push(pick);
  }

  const epLabel = (id: string | null, p: number | null) => {
    const e = id ? epById.get(id) : undefined;
    return e ? `第${e.number}話${p ? `${p}p` : ''}` : '';
  };
  const foreshadows = b.foreshadows
    .filter((f) => whole || (ep && (f.plantedEpisodeId === ep.id || f.resolveEpisodeId === ep.id)) || f.status === 'planned' || f.status === 'planted')
    .map((f) => ({
      title: f.title,
      detail: f.detail,
      status: FORESHADOW_STATUS_LABEL[f.status],
      where: [epLabel(f.plantedEpisodeId, f.plantedPage) && `${epLabel(f.plantedEpisodeId, f.plantedPage)}で張る`, epLabel(f.resolveEpisodeId, f.resolvePage) && `${epLabel(f.resolveEpisodeId, f.resolvePage)}で回収`].filter(Boolean).join('→'),
    }));
  const timeline = [...b.timeline]
    .sort((a, c) => a.order - c.order)
    .filter((t) => whole || !ep || t.episodeIds.includes(ep.id))
    .map((t) => ({ when: t.when, title: t.title, detail: t.detail }));
  const memories = b.memories
    .filter((m) => whole || !m.episodeId || m.episodeId === r.episodeId)
    .sort((a, c) => a.createdAt.localeCompare(c.createdAt))
    .map((m) => ({ title: m.title, text: m.text }));
  const decs = b.decisions.filter((x) => whole || !x.episodeId || x.episodeId === r.episodeId);
  const pick = (s: DecisionStatus) => decs.filter((x) => x.status === s).map((x) => ({ text: x.text, reason: x.reason }));

  const kind = r.purpose === 'free' || r.purpose === 'check' ? 'other' : r.purpose;
  const missing = (r.purpose === 'namedraft' || r.purpose === 'namecheck') && ep ? (r.purpose === 'namedraft' && page ? [page] : Array.from({ length: ep.pageCount }, (_, i) => i + 1)).filter((p) => !officialOf(ep, 'textname', p)) : [];
  // ②③：テキストネームも画像ネームのプロンプトもないページ
  const missingBoth =
    (r.purpose === 'imagecheck' || r.purpose === 'artcheck') && ep ? Array.from({ length: ep.pageCount }, (_, i) => i + 1).filter((p) => !officialOf(ep, 'textname', p) && !officialOf(ep, 'imagename', p)) : [];
  const pg = kind === 'textname' || kind === 'imagename' || kind === 'namedraft' ? page : null;
  const replyTemplate =
    reply === 'template'
      ? makeTemplate({ workId: b.work.id, workTitle: b.work.title, episodeId: ep?.id, episodeNumber: ep?.number, page: pg, kind, requestId: r.id, baseVersionId: base?.id ?? null })
      : [
          '答えは、文章で返すのではなく、ツール submit_proposal で送ってください（本人のアプリの振り分け窓口に届き、採用は本人が決めます）。',
          `- workId: ${b.work.id}`,
          ep ? `- episodeNumber: ${ep.number}` : '- episodeNumber: （ストーリー・ネームのときは話の番号）',
          pg ? `- page: ${pg}` : '',
          `- kind: ${kind}`,
          base ? `- baseVersionId: ${base.id}` : '',
          kind === 'other' ? '- 決まったこと・未決・やめた案・次の作業は、本文に「## 決定事項」「## 未決」「## 不採用」「## 次の作業」の箇条書きで入れてください。' : '',
          kind === 'namedraft' ? '- content には設計メモの JSON だけを入れてください（説明の文は入れない）。形が正しくないと、直すところが返ってくるので、直して出し直してください。' : '',
          kind === 'namecheck' ? '- content には、上の「返事の本文の形」のとおりに指摘を書いてください（直したテキストネームの全文は入れない）。' : '',
          kind === 'imagecheck' || kind === 'artcheck'
            ? '- 絵は、本人がこの会話に添えた画像を見てください（このツールでは画像は読めません。画像が添えられていなければ、本人に添えてもらってください）。content には、上の「返事の本文の形」のとおりに指摘だけを書いてください。'
            : '',
        ]
          .filter(Boolean)
          .join('\n');

  // 頼む内容ごとの説明。登場キャラを1人も入れないときは、「登場キャラ」の欄を指す案内を使わない
  const extraOf = (hasCast: boolean): string | undefined => {
    const join = (...lines: string[]) => lines.filter(Boolean).join('\n');
    if (r.purpose === 'textname') return join(pageAimGuide(), outfitGuide(hasCast), gazeGuide(hasCast), enshutsuGuide());
    if (r.purpose === 'namecheck')
      return join(
        checkGuide({ intentional: r.intentional, recheck: r.recheck }),
        outfitGuide(hasCast),
        gazeGuide(hasCast),
        enshutsuGuide(),
        missing.length ? `\n注意：${missing.join('・')}ページは正式版のテキストネームがありません。そのページは見ずに、見られなかったことを「## 確認したいこと」に書いてください。` : '',
      );
    if (r.purpose === 'imagecheck' || r.purpose === 'artcheck')
      return join(
        checkGuide({ intentional: r.intentional, recheck: r.recheck, stage: STAGE_OF[r.purpose] }),
        missingBoth.length ? `\n注意：${missingBoth.join('・')}ページは正式版のテキストネームも画像ネームのプロンプトもありません。そのページは絵だけを見て、文章で直せないことを「## 確認したいこと」に書いてください。` : '',
      );
    if (r.purpose === 'namedraft')
      return join(
        draftGuide(page),
        enshutsuDraftMap(),
        page
          ? `- ${page}ページの正式版テキストネームに書かれたコマ割り・人物・セリフ（話者）に合わせる。前のページのテキストネームは、服装・場所・時間の続きを合わせるために見るだけで、設計メモには入れない。`
          : '- 各ページの正式版テキストネームに書かれたコマ割り・人物・セリフ（話者）に合わせ、正式版テキストネームがあるページを全部、1つの設計メモにまとめる。page はテキストネームのページ番号（抜けているページがあっても、番号を詰めない）。',
        hasCast
          ? '- characters の id は A・B…（登場キャラごとに1つ）。name は登場キャラの名前、look はいつもの目印（登場キャラの「作画時に必ず維持する特徴」）。服は look に入れない。「登場キャラ」にいない人物がテキストネームに出てくるときは、その人物も同じように1つ足す。'
          : '- characters の id は A・B…（テキストネームに出てくる人物ごとに1つ）。name はその人物の名前、look はテキストネームに書かれた見た目の特徴（書かれていなければ look を省く）。服は look に入れない。',
        '- 人物の lookAt は、テキストネームの「視線：」の行から、見る相手のキャラID（読者なら "reader"）を書く。行がないコマでも、会話している人は相手を、聞いている人は話す人を見るようにする。',
        '- 人物の outfit は、テキストネームの「服装：」の行から、そのコマでの服を見た目つきで書く（形："服の名前（色・形）"）。服装の行がないコマは前のコマの服装が続くので、同じ服を書く。基本衣装のときは outfit を省く。',
        missing.length ? `- 注意：${missing.join('・')}ページは正式版のテキストネームがありません。そのページは作らず、作れなかったことを本人に伝えてください。` : '',
      );
    return undefined;
  };
  const extra = extraOf(true);
  const extraNoCast = extraOf(false);

  return {
    requestId: r.id,
    workId: b.work.id,
    workTitle: b.work.title,
    episodeId: ep?.id ?? null,
    episodeNumber: ep?.number ?? null,
    episodeTitle: ep?.title ?? '',
    page,
    purpose: r.purpose,
    instruction: r.instruction,
    design: { theme: b.work.theme, direction: b.work.direction, longPlan: b.work.longPlan },
    officials,
    baseVersionId: base?.id ?? null,
    cast,
    castSnapshotAt: b.castSnapshotAt,
    rules,
    conflicts: applied.conflicts,
    foreshadows,
    timeline,
    memories,
    decisions: { decided: pick('decided'), open: pick('open'), rejected: pick('rejected') },
    replyTemplate,
    ...(extra ? { extra } : {}),
    ...(extraNoCast !== extra ? { extraNoCast } : {}),
  };
}
