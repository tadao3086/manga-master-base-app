// 動き方：「しっかりコース」（パスワードあり・サーバー機能あり）か「手軽コース」（パスワードなし・作品は端末の中だけ）か。
// サーバー（/api/mode）が決める。画面をすぐ出せるよう、前回の答えを端末に覚えておき、ちがっていたら開き直す
const KEY = 'mmb-mode';

function stored(): 'lite' | 'full' | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'lite' || v === 'full' ? v : null;
  } catch {
    return null;
  }
}

/** 手軽コースか（受け渡し箱・AIとの直接連携・ログインの画面を出さない） */
export const LITE: boolean = stored() === 'lite';

/** 「しっかりコース」だと確かめられているか（はじめて開いた直後は、サーバーに聞くまで分からない） */
export const isFull = () => stored() === 'full';

/** サーバーに動き方を聞く。前回とちがっていたら、1回だけ開き直す */
export async function refreshMode(): Promise<void> {
  if (!navigator.onLine) return;
  try {
    const r = await fetch('/api/mode', { cache: 'no-store', credentials: 'same-origin' });
    const b = (await r.json().catch(() => null)) as { mode?: string } | null;
    const mode = b?.mode === 'lite' ? 'lite' : b?.mode === 'full' ? 'full' : null;
    if (!mode) return;
    const before = stored();
    try {
      localStorage.setItem(KEY, mode);
    } catch {
      return;
    }
    if (before !== mode && (mode === 'lite') !== LITE) location.reload();
  } catch {
    /* 通信できないときは前回のまま */
  }
}
