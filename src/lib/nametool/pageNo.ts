// ============================================================
// 話のページ番号（1.42.0〜）
// MANGA MASTER BASE から1ページずつ届くと、作品に「1・3ページだけある」ことがある。
// 並び順とは別に page.no（話の中の番号）を持ち、画面・ファイル名・送り返しは、すべてここで決めた番号を使う。
// page.no が無い作品（このアプリで作った作品・古い作品）は、今までどおり 1・2・3… になる。
// ============================================================
import type { ProjectDoc } from './types';

const valid = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;

/** 並び順のとおりのページ番号。いつも小さい順で、同じ番号は出ない（古い版で並べ替えられていても崩れない） */
export function pageNos(doc: Pick<ProjectDoc, 'pageOrder' | 'pages'>): number[] {
  const seen = new Set<number>();
  const own = doc.pageOrder.map((id) => {
    const n = doc.pages[id]?.no;
    if (!valid(n) || seen.has(n)) return null;
    seen.add(n);
    return n;
  });
  const sorted = [...seen].sort((a, b) => a - b);
  let k = 0;
  let last = 0;
  return own.map((n) => {
    const v = n === null ? null : sorted[k++];
    last = v !== null && v > last ? v : last + 1;
    return last;
  });
}

/** このページの、話の中での番号（1から） */
export function pageNo(doc: Pick<ProjectDoc, 'pageOrder' | 'pages'>, pageId: string): number {
  return pageNos(doc)[doc.pageOrder.indexOf(pageId)] ?? 0;
}

/** 話のページ番号を持っている作品か */
export const hasPageNos = (doc: Pick<ProjectDoc, 'pageOrder' | 'pages'>) => doc.pageOrder.some((id) => valid(doc.pages[id]?.no));

/** 番号がとびとびか（1・3ページだけある など） */
export const isGappy = (doc: Pick<ProjectDoc, 'pageOrder' | 'pages'>) => pageNos(doc).some((n, i) => n !== i + 1);

/** いま見えている番号を、ページに書き込む（ページを足す・消す前に、ほかのページの番号がずれないようにする） */
export function freezePageNos(doc: ProjectDoc) {
  pageNos(doc).forEach((n, i) => {
    doc.pages[doc.pageOrder[i]].no = n;
  });
}

/** ページを番号順に並べ直す（番号は書き込んであること） */
export function sortByPageNo(doc: ProjectDoc) {
  doc.pageOrder = [...doc.pageOrder].sort((a, b) => (doc.pages[a].no ?? 0) - (doc.pages[b].no ?? 0));
}

/** ページ番号を変える。ほかのページがもう使っている番号なら変えない（false） */
export function setPageNo(doc: ProjectDoc, pageId: string, no: number): boolean {
  if (!valid(no) || !doc.pages[pageId]) return false;
  const now = pageNos(doc);
  if (doc.pageOrder.some((id, i) => id !== pageId && now[i] === no)) return false;
  freezePageNos(doc);
  doc.pages[pageId].no = no;
  sortByPageNo(doc);
  return true;
}
