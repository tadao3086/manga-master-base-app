// 整合性チェック（②画像ネーム・③完成原稿）：Claudeのチャットに添える絵を用意して、共有メニューから渡す。
// 絵は端末の中から集めるだけで、アプリがどこかに送ることはない（送るのは本人が共有メニューで選んだアプリだけ）。
import { checkImagesOf } from '../db/nameCheck';
import { imageBlob } from '../lib/storedImage';
import { shrinkImage } from '../lib/shrink';
import { Card, toast, useAsync } from './ui';

/** Claudeは長い辺がおよそ1568pxを超える絵を縮めて読むので、先に縮めて軽くする（読める細かさは変わらない） */
const SEND_MAX_SIDE = 1568;

const two = (n: number) => String(n).padStart(2, '0');

async function prepare(episodeId: string, kind: 'imagecheck' | 'artcheck', epNo: number) {
  const { images, missing } = await checkImagesOf(episodeId, kind);
  const label = kind === 'imagecheck' ? '画像ネーム' : '完成原稿';
  const files: File[] = [];
  for (const im of images) {
    const r = await shrinkImage(imageBlob(im.image), SEND_MAX_SIDE, 0.9);
    const ext = r.blob.type === 'image/jpeg' ? 'jpg' : r.blob.type === 'image/webp' ? 'webp' : 'png';
    files.push(new File([r.blob], `第${epNo}話_p${two(im.page)}_${label}.${ext}`, { type: r.blob.type || 'image/png' }));
  }
  return { files, images, missing };
}

function download(f: File) {
  const url = URL.createObjectURL(f);
  const a = document.createElement('a');
  a.href = url;
  a.download = f.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function CheckImages({ episodeId, epNo, kind, step }: { episodeId: string; epNo: number; kind: 'imagecheck' | 'artcheck'; step: string }) {
  const { data, error } = useAsync(() => prepare(episodeId, kind, epNo), [episodeId, kind]);
  const label = kind === 'imagecheck' ? '画像ネーム' : '完成原稿';

  // 共有メニューは、押した直後に開かないと iPhone で止められるので、絵は先に用意しておく
  const share = async () => {
    if (!data?.files.length) return;
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.canShare?.({ files: data.files })) {
      try {
        await navigator.share({ files: data.files });
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    for (const f of data.files) download(f);
    toast(`${data.files.length}枚を保存しました`);
  };

  return (
    <Card title={`${step}. ${label}の絵をClaudeに渡す`}>
      {error ? (
        <p className="error">{error}</p>
      ) : !data ? (
        <p className="muted small">絵を用意しています…</p>
      ) : (
        <>
          <p className="small">
            {data.images.length ? `${data.images.map((x) => x.page).join('・')}ページの絵（${data.images.length}枚）を用意しました。` : `この話には、まだ${label}の絵がありません。`}
          </p>
          {data.missing.length > 0 && data.images.length > 0 && (
            <p className="warn-text small">
              {data.missing.join('・')}ページは{label}の絵がないので、そのページは文章だけで見てもらいます。
            </p>
          )}
          {data.images.some((x) => !x.from.startsWith('正式版') && !x.from.startsWith('採用')) && (
            <p className="muted small">
              {data.images
                .filter((x) => !x.from.startsWith('正式版') && !x.from.startsWith('採用'))
                .map((x) => x.page)
                .join('・')}
              ページは、まだ採用していない案の絵を使います。
            </p>
          )}
          <button className="btn primary wide" disabled={!data.files.length} onClick={share}>
            絵を共有（{data.files.length}枚）
          </button>
          <p className="muted small">共有メニューで「Claude」を選ぶと、Claudeのチャットに絵が入ります。まだ送らずにこの画面へ戻り、下の「📋 プロンプトをコピー」を押して、同じチャットに貼ってから一緒に送ってください。</p>
        </>
      )}
    </Card>
  );
}
