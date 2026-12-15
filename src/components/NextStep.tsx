// 「次の一歩」：話の進み具合（ストーリー → テキストネーム → 画像ネーム → 完成原稿）と、次にやることへの近道
// ・話の画面、作品の画面、ホームで同じ形を使う
// ・「次にやること」は、まだ正式版（採用）がない最初の所
import { markWriteNow } from '../lib/writeNow';
import { useState } from 'react';
import { aiFreshness, shareWork } from '../db/aiLink';
import { LITE } from '../lib/mode';
import { listInbox } from '../db/inbox';
import { createRequest } from '../db/requests';
import type { RequestPurpose } from '../db/types';
import { summarize } from '../db/manga';
import type { Episode, Proposal } from '../db/types';
import { navigate } from '../lib/router';
import { toast, useAsync } from './ui';

const CHATGPT_URL = 'https://chatgpt.com/';

export type StepKey = 'story' | 'textname' | 'imagename' | 'finalart';

export interface Progress {
  story: boolean;
  textname: number;
  imagename: number;
  finalart: number;
  pages: number;
  /** 次にやること（全部終わっていれば null） */
  next: { kind: StepKey; page: number | null } | null;
}

export function progressOf(ep: Episode, proposals: Proposal[]): Progress {
  const ps = proposals.filter((p) => p.episodeId === ep.id);
  const pages = Array.from({ length: ep.pageCount }, (_, i) => i + 1);
  const done = (k: StepKey, pg: number | null) => summarize(ps, k, pg, ep).official;
  const story = done('story', null);
  const count = (k: StepKey) => pages.filter((pg) => done(k, pg)).length;
  let next: Progress['next'] = null;
  if (!story) next = { kind: 'story', page: null };
  else
    for (const k of ['textname', 'imagename', 'finalart'] as const) {
      const pg = pages.find((p) => !done(k, p));
      if (pg) {
        next = { kind: k, page: pg };
        break;
      }
    }
  return { story, textname: count('textname'), imagename: count('imagename'), finalart: count('finalart'), pages: ep.pageCount, next };
}

const NAME: Record<StepKey, string> = { story: 'ストーリー', textname: 'テキストネーム', imagename: '画像ネーム', finalart: '完成原稿' };

export function stepPath(ep: Episode, n: { kind: StepKey; page: number | null }): string {
  return n.kind === 'story' ? `/episodes/${ep.id}/story` : `/episodes/${ep.id}/p/${n.page}/${n.kind}`;
}

/** 次にやることの1行（例：次は テキストネーム（2/6ページ済み）） */
export function nextLine(p: Progress): string {
  if (!p.next) return 'ぜんぶ採用済み。おつかれさまでした';
  if (p.next.kind === 'story') return '次は ストーリー';
  return `次は ${NAME[p.next.kind]}（${p[p.next.kind]}/${p.pages}ページ済み）`;
}

/** Claude に頼む文（作画はアプリから書き出すので無し） */
export function askText(workTitle: string, ep: Episode, n: { kind: StepKey; page: number | null }): string | null {
  const who = `「${workTitle}」第${ep.number}話`;
  if (n.kind === 'story') return `${who}のストーリーを考えて、振り分け窓口に出して`;
  if (n.kind === 'textname') return n.page && n.page > 1 ? `${who}のテキストネームを${n.page}ページ目から最後まで作って、振り分け窓口に出して` : `${who}のテキストネームを全ページ作って、振り分け窓口に出して`;
  if (n.kind === 'imagename') return `${who}の画像ネームの下書きを作って、振り分け窓口に出して`;
  return null;
}


/** 4つの工程の線（緑＝済み、オレンジ＝いまここ、灰色＝まだ） */
export function StepBars({ p }: { p: Progress }) {
  const cur = p.next?.kind;
  const items: { k: StepKey; label: string; done: boolean }[] = [
    { k: 'story', label: 'ストーリー', done: p.story },
    { k: 'textname', label: `テキスト ${p.textname}/${p.pages}`, done: p.textname === p.pages },
    { k: 'imagename', label: `画像 ${p.imagename}/${p.pages}`, done: p.imagename === p.pages },
    { k: 'finalart', label: `完成 ${p.finalart}/${p.pages}`, done: p.finalart === p.pages },
  ];
  return (
    <div className="step-bars" aria-hidden="true">
      {items.map((it) => (
        <span key={it.k} className={`step-bar ${it.done ? 'done' : cur === it.k ? 'now' : ''}`}>
          <span className="step-line" />
          <span className="step-label">{it.label}</span>
        </span>
      ))}
    </div>
  );
}

/** 次の一歩の帯。openEpisode を渡すと、話を開くボタンだけ（作品の画面・ホーム用）。話の画面では工程ごとの手順ガイドを出す */
export function NextStepCard({
  ep,
  p,
  workTitle,
  proposals = [],
  openEpisode = false,
  eyebrow,
  onImport,
  onAiUpdated,
  tick = 0,
  link,
}: {
  ep: Episode;
  p: Progress;
  workTitle: string;
  proposals?: Proposal[];
  openEpisode?: boolean;
  eyebrow?: string;
  /** 「MANGA BLOCKINGから取り込む」を開く（話の画面） */
  onImport?: () => void;
  /** 作品情報を更新したあと（ほかの帯の表示を合わせる） */
  onAiUpdated?: () => void;
  tick?: number;
  /** MANGA BLOCKING とつないでいるか・この話あてに届いたものがあるか（つないでいれば、画像ネームの手順を短くする） */
  link?: { linked: boolean; arrived: boolean };
}) {
  const where = openEpisode ? `第${ep.number}話：` : '';
  return (
    <section className="next-step-bar" aria-label="次の一歩">
      {eyebrow && <span className="next-eyebrow">{eyebrow}</span>}
      <StepBars p={p} />
      <p className="next-line">
        {where}
        {nextLine(p)}
      </p>
      {openEpisode ? (
        <button className="btn primary wide" onClick={() => navigate(`/episodes/${ep.id}`)}>
          第{ep.number}話を開く ›
        </button>
      ) : (
        p.next && <Guide ep={ep} next={p.next} workTitle={workTitle} proposals={proposals} onImport={onImport} onAiUpdated={onAiUpdated} tick={tick} link={link} />
      )}
    </section>
  );
}

interface GStep {
  title: string;
  desc?: string;
  /** true=済み、false=まだ、null=アプリでは分からない（ツールやChatGPTでの作業） */
  done: boolean | null;
  /** 出さない（必要なときだけ出す手順） */
  hide?: boolean;
  btn?: { label: string; run: () => void; primary?: boolean };
  /** 2つ目のボタン（ストーリーの「自由に入力する」） */
  btn2?: { label: string; run: () => void };
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('頼む文をコピーしました。Claude に貼って送ってください');
  } catch {
    toast(`コピーできませんでした。この文を Claude に送ってください：${text}`, 'error');
  }
}

/** 手軽コース：この話・このページの「AIへの制作依頼」（引き継ぎ資料つき）を作って開く */
async function openRequest(ep: Episode, purpose: RequestPurpose, page: number | null) {
  try {
    const r = await createRequest({ workId: ep.workId, episodeId: ep.id, page, purpose });
    navigate(`/requests/${r.id}`);
  } catch (e) {
    toast(String((e as Error).message), 'error');
  }
}

/** 工程ごとの手順ガイド。✓ と「いまここ」は、アプリで分かる範囲で自動でつける */
function Guide({ ep, next, workTitle, proposals, onImport, onAiUpdated, tick, link }: { ep: Episode; next: { kind: StepKey; page: number | null }; workTitle: string; proposals: Proposal[]; onImport?: () => void; onAiUpdated?: () => void; tick: number; link?: { linked: boolean; arrived: boolean } }) {
  const [busy, setBusy] = useState(false);
  const info = useAsync(async () => {
    const [inbox, fresh] = await Promise.all([listInbox().catch(() => []), aiFreshness(ep.workId).catch(() => ({ state: 'unknown' as const }))]);
    return { inbox: inbox.filter((x) => x.episodeId === ep.id), fresh: fresh.state };
  }, [ep.id, tick, proposals.length]);
  const d = info.data;
  if (!d) return null;

  const ps = proposals.filter((x) => x.episodeId === ep.id);
  const inSlot = (k: StepKey, pg: number | null) => ps.filter((x) => x.kind === k && (k === 'story' ? true : x.page === pg));
  const hasProps = (k: StepKey) => ps.some((x) => x.kind === k);
  const inboxOf = (k: string) => d.inbox.filter((x) => x.kind === k);
  const pendingOf = (k: string) => inboxOf(k).filter((x) => x.status === 'pending');
  const ask = askText(workTitle, ep, next);
  const openSlot = () => navigate(stepPath(ep, next));
  // ストーリーを自分で書く：ストーリーの画面を、書ける状態で開く
  const writeSelf = { label: '✏️ 自由に入力する', run: () => (markWriteNow(ep.id, 'story', null), navigate(stepPath(ep, next))) };

  const update = async () => {
    setBusy(true);
    try {
      await shareWork(ep.workId);
      toast('Claudeの作品情報を更新しました');
      info.reload();
      onAiUpdated?.();
    } catch (e) {
      toast(String((e as Error).message), 'error');
    } finally {
      setBusy(false);
    }
  };
  // Claude に頼む前の準備（つないでいない作品・古い作品情報のときだけ出す）
  const prep: GStep[] = [
    { title: 'この作品をClaudeに見せる', desc: '作品の画面の「AIに見せる」で「Claudeに見せる」にチェックを入れます。', done: false, hide: d.fresh !== 'unshared', btn: { label: '作品の画面を開く ›', run: () => navigate(`/works/${ep.workId}`), primary: true } },
    { title: 'Claudeの作品情報を更新', desc: '採用した内容を Claude に見せるため、頼む前に更新します。', done: false, hide: d.fresh !== 'stale', btn: { label: busy ? '更新しています…' : '作品情報を更新', run: update, primary: true } },
  ];

  let steps: GStep[] = [];
  if (next.kind === 'story' || next.kind === 'textname') {
    const k = next.kind;
    const considering = inSlot(k, next.page).some((x) => x.status === 'considering');
    const arrived = inboxOf(k).length > 0 || hasProps(k);
    const what = k === 'story' ? 'この話のストーリー' : `${next.page}ページ目のテキストネーム`;
    steps = LITE
      ? [
          // 手軽コース：AIは振り分け窓口へ直接出せないので、依頼文を作ってAIに貼り、答えをコピーして振り分け窓口で取り込む
          { title: 'AIへの依頼文を作る', desc: `${what}の依頼文（引き継ぎ資料つき）ができます。開いた画面の下の「プロンプトをコピー」を押します。${k === 'story' ? '自分で書くときは「自由に入力する」を押します。' : ''}`, done: arrived, btn: { label: '依頼文を作る ›', run: () => openRequest(ep, k, k === 'story' ? null : next.page), primary: true }, btn2: k === 'story' ? writeSelf : undefined },
          { title: 'AIに貼って送る', desc: 'Claude や ChatGPT など、ふだん使っているAIに貼って送ります。', done: arrived ? true : null },
          { title: '答えをコピーして、振り分け窓口で取り込む', desc: 'AIの答えをコピーしてから、下のメニューの振り分け窓口で「生成したテキストを取り込む」を押し、案として登録します。', done: pendingOf(k).length === 0 && arrived, btn: { label: '振り分け窓口を開く ›', run: () => navigate('/inbox') } },
        ]
      : [
      ...prep,
      { title: 'Claudeに頼む', desc: `頼む文：${ask}${k === 'story' ? '（自分で書くときは「自由に入力する」）' : ''}`, done: arrived, btn: ask ? { label: '頼む文をコピー', run: () => copy(ask) } : undefined, btn2: k === 'story' ? writeSelf : undefined },
      { title: '振り分け窓口で読んで、案として登録', desc: '届くと、下のメニューの振り分け窓口に数字が出ます。', done: pendingOf(k).length === 0 && arrived, btn: { label: '振り分け窓口を開く ›', run: () => navigate('/inbox') } },
        ];
    steps = [
      ...steps,
      { title: k === 'story' ? 'ストーリーを採用' : `${next.page}ページ目を採用`, desc: k === 'textname' ? `全${ep.pageCount}ページそろったら、次は画像ネームです。` : undefined, done: false, btn: considering ? { label: k === 'story' ? 'ストーリーを開く ›' : `${next.page}ページ目を開く ›`, run: openSlot, primary: true } : undefined },
    ];
  } else if (next.kind === 'imagename') {
    const drafts = inboxOf('namedraft');
    // 「取り込んだか」は、いま進めるページに画像ネームの案が入っているかで見る（ほかのページに入っていても済みにしない）
    const imported = inSlot('imagename', next.page).length > 0;
    const considering = inSlot('imagename', next.page).some((x) => x.status === 'considering');
    const sentOn = (drafts.length > 0 && drafts.every((x) => x.status !== 'pending')) || imported;
    steps = link?.linked
      ? [
          // MANGA BLOCKING とつないでいるとき：ファイルの保存・読み込みなしの4手順
          ...prep,
          { title: 'Claudeに下書きを頼む', desc: `頼む文：${ask}`, done: drafts.length > 0 || imported || link.arrived, btn: ask ? { label: '頼む文をコピー', run: () => copy(ask) } : undefined },
          { title: '振り分け窓口で「MANGA BLOCKINGへ送る」', desc: '届いた「画像ネームの下書き」で押します。', done: sentOn || link.arrived, btn: { label: '振り分け窓口の下書きを開く ›', run: () => navigate('/inbox') } },
          { title: 'MANGA BLOCKINGで仕上げて送り返す', desc: 'ホーム画面の「M.BLOCKING」を開き、ホームの「届いた下書き」から、コマ・人型・吹き出しを動かしたら、「書き出し」→「MANGA MASTER BASE へ送る」。', done: link.arrived || imported ? true : null },
          { title: '届いたら、見て取り込む', desc: link.arrived ? 'この話に届いています。各ページに「検討中」として入ります。' : `届くと、この画面の上に「届きました」と出ます。${next.page}ページ目の画像ネームは、まだ入っていません。`, done: imported, btn: onImport && (link.arrived || !imported) ? { label: link.arrived ? '⇩ 見て取り込む' : '📥 ファイルから取り込む', run: onImport, primary: link.arrived } : undefined },
          { title: `${next.page}ページ目を採用`, done: false, btn: considering ? { label: `${next.page}ページ目を開く ›`, run: openSlot, primary: true } : undefined },
        ]
      : [
          ...(LITE
            ? [
                // 手軽コース：下書きの依頼文を作ってAIに貼り、答えをコピーして振り分け窓口で取り込む
                { title: '画像ネームの下書きの依頼文を作る', desc: 'この話の全ページ分の下書き（MANGA BLOCKINGで読み込める設計メモ）の依頼文ができます。開いた画面の下の「プロンプトをコピー」を押します。', done: drafts.length > 0 || imported, btn: { label: '依頼文を作る ›', run: () => openRequest(ep, 'namedraft', null), primary: true } },
                { title: 'AIに貼って送る', desc: 'Claude や ChatGPT など、ふだん使っているAIに貼って送ります。', done: drafts.length > 0 || imported ? true : null },
                { title: '答えを振り分け窓口で取り込み、ファイルに保存', desc: 'AIの答えをコピーしてから、振り分け窓口で「生成したテキストを取り込む」を押します。届いた「画像ネームの下書き」で「ファイルで保存」を押します。', done: sentOn, btn: { label: '振り分け窓口を開く ›', run: () => navigate('/inbox') } },
              ]
            : [
                ...prep,
                { title: 'Claudeに下書きを頼む', desc: `頼む文：${ask}`, done: drafts.length > 0 || imported, btn: ask ? { label: '頼む文をコピー', run: () => copy(ask) } : undefined },
                { title: '届いた下書きをファイルに保存', desc: '振り分け窓口の「画像ネームの下書き」で「ファイルで保存」を押します（設定でMANGA BLOCKINGとつなぐと、保存なしで送れます）。', done: sentOn, btn: { label: '振り分け窓口の下書きを開く ›', run: () => navigate('/inbox') } },
              ]),
          { title: 'MANGA BLOCKINGで読み込んで仕上げる', desc: 'ホーム画面の「M.BLOCKING」を開き、「読み込み」で保存したファイルを選んで、コマ・人型・吹き出しを動かします。', done: imported ? true : null },
          { title: 'MANGA BLOCKINGで書き出す', desc: '「書き出し」→「MANGA MASTER BASE へ送るファイルを作る」で保存します。', done: imported ? true : null },
          { title: 'ここで取り込む', desc: `各ページに「検討中」として入ります。${next.page}ページ目の画像ネームは、まだ入っていません。`, done: imported, btn: onImport ? { label: '📥 画像ネームを取り込む', run: onImport } : undefined },
          { title: `${next.page}ページ目を採用`, done: false, btn: considering ? { label: `${next.page}ページ目を開く ›`, run: openSlot, primary: true } : undefined },
        ];
  } else {
    const mine = inSlot('finalart', next.page);
    steps = [
      { title: '作画用に書き出す', desc: `${next.page}ページの「完成原稿」で「作画用に書き出す」を押すと、画像ネームの画像と作画の指示文がそろいます。`, done: mine.length > 0 ? true : null, btn: { label: `${next.page}ページの完成原稿を開く ›`, run: openSlot, primary: true } },
      { title: 'ChatGPTに貼って描いてもらう', desc: '画像を送り、指示文を貼ります。④の参考画像（図解・資料）があれば一緒に送り、キャラの設定画も添えると絵が安定します。', done: mine.length > 0 ? true : null, btn: { label: 'ChatGPTを開く ↗', run: () => window.open(CHATGPT_URL, '_blank', 'noopener') } },
      { title: '描けた絵を登録', desc: '1ページ3枚まで登録できます。', done: mine.length > 0 },
      { title: 'いちばん良い絵を採用', done: false },
    ];
  }
  steps = steps.filter((s) => !s.hide);
  // 分からない手順（null）：前が済んでいれば「いまここ」候補、後ろが済んでいれば済み
  const nowIdx = steps.findIndex((s) => s.done !== true);
  return (
    <ol className="guide" aria-label="手順">
      {steps.map((s, i) => {
        const state = s.done === true ? 'done' : i === nowIdx ? 'now' : 'todo';
        return (
          <li key={s.title} className={`guide-step ${state}`} aria-current={state === 'now' ? 'step' : undefined}>
            <span className="guide-mark" aria-hidden="true">
              {state === 'done' ? '✓' : i + 1}
            </span>
            <span className="guide-body">
              <span className="guide-title">
                {s.title}
                {state === 'done' && <span className="visually-hidden">（済み）</span>}
                {state === 'now' && <span className="visually-hidden">（いまここ）</span>}
              </span>
              {s.desc && state !== 'done' && <span className="guide-desc">{s.desc}</span>}
              {(s.btn || s.btn2) && state !== 'done' && (
                <span className="guide-btns">
                  {s.btn && (
                    <button className={state === 'now' && s.btn.primary ? 'btn primary guide-btn' : 'btn small guide-btn'} disabled={busy} onClick={s.btn.run}>
                      {s.btn.label}
                    </button>
                  )}
                  {s.btn2 && (
                    <button className={state === 'now' ? 'btn guide-btn' : 'btn small guide-btn'} disabled={busy} onClick={s.btn2.run}>
                      {s.btn2.label}
                    </button>
                  )}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
