// 話の進み具合と「次にやること」（画面に依らない計算）
import { summarize } from '../db/manga';
import type { Episode, Proposal } from '../db/types';

export type StepKey = 'story' | 'textname' | 'imagename' | 'finalart';

export interface Progress {
  story: boolean;
  textname: number;
  imagename: number;
  finalart: number;
  pages: number;
  /** もうコマ割りに進めるページ：テキストネームを採用済みで、画像ネームの案がまだない */
  ready: number[];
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
  return { story, textname: count('textname'), imagename: count('imagename'), finalart: count('finalart'), pages: ep.pageCount, ready: pages.filter((pg) => hasTextname(ep, pg) && !ps.some((p) => p.kind === 'imagename' && p.page === pg && p.status !== 'rejected') && !done('imagename', pg)), next };
}

/** このページのテキストネームに、正式版があるか（あれば、コマ割りの下書きを頼める） */
export const hasTextname = (ep: Pick<Episode, 'official'>, page: number): boolean => !!ep.official?.[`textname|${page}`];

/**
 * 工程の帯の「今ここ」（1〜5）。テキストネームの途中でも、採用済みのページがあれば「コマ割り」も今ここにする
 * （ほかのページを待たずに進めることを見せる）
 */
export function flowHere(p: Progress, ep: Episode, proposals: Proposal[]): number[] {
  const n = p.next;
  if (!n) return [5];
  if (n.kind === 'imagename') return [3];
  // 作画の答えが届いて採用を待っていれば「検収・採用」、まだなら「作画」
  if (n.kind === 'finalart') return [proposals.some((x) => x.episodeId === ep.id && x.kind === 'finalart' && x.page === n.page && x.status === 'considering') ? 5 : 4];
  return p.ready.length ? [2, 3] : [2];
}

const NAME: Record<StepKey, string> = { story: 'ストーリー', textname: 'テキストネーム', imagename: '画像ネーム', finalart: '完成原稿' };

/** 次にやることの1行（例：次は テキストネーム（2/6ページ済み）） */
export function nextLine(p: Progress): string {
  if (!p.next) return 'ぜんぶ採用済み。おつかれさまでした';
  if (p.next.kind === 'story') return '次は ストーリー';
  if (p.next.kind === 'imagename') return `次は コマ割り（MANGA BLOCKING） ${p.imagename}/${p.pages}ページ済み`;
  return `次は ${NAME[p.next.kind]}（${p[p.next.kind]}/${p.pages}ページ済み）`;
}
