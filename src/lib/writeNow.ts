/** 「自由に入力する」：開いた画面で、すぐ自分で書き始められるようにする合図（この画面を開く1回だけ） */
const KEY = 'mmb:writeNow';

export function markWriteNow(episodeId: string, kind: string, page: number | null): void {
  try {
    sessionStorage.setItem(KEY, `${episodeId}:${kind}:${page ?? ''}`);
  } catch {
    /* 覚えられなくても画面は開く */
  }
}

export function takeWriteNow(episodeId: string, kind: string, page: number | null): boolean {
  try {
    const v = sessionStorage.getItem(KEY);
    if (v !== `${episodeId}:${kind}:${page ?? ''}`) return false;
    sessionStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
