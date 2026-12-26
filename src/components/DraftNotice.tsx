// コマ割りの下書きを、案・正式版にせず振り分け窓口に入れたときの知らせ（0.65.3）
import type { DraftLanding } from '../db/inbox';
import { navigate } from '../lib/router';
import { Modal } from './ui';

export interface DraftNoticeInfo extends DraftLanding {
  /** いま開いている画面（「第1話 2ページ」） */
  here: string;
  /** 画像・メモが元の欄に残っている */
  kept?: boolean;
}

export function DraftNotice({ info, onClose }: { info: DraftNoticeInfo; onClose: () => void }) {
  return (
    <Modal title="コマ割りの下書きです" onClose={onClose}>
      <p>{info.already ? 'これはコマ割りの下書きです。振り分け窓口に、もう入っています。' : 'これはコマ割りの下書きなので、振り分け窓口に入れました。'}</p>
      {info.where && <p className="small">入れた場所：{info.where}</p>}
      {info.where && info.moved && <p className="warn-text small">返事の見出しに合わせたので、いまの画面（{info.here}）とはちがう場所です。</p>}
      {info.renumbered !== null && <p className="muted small">下書きの中のページ番号は、{info.renumbered}ページにそろえました。</p>}
      {info.problem && <p className="warn-text small">⚠ 確認が必要です：{info.problem}</p>}
      {info.others > 0 && <p className="muted small">いっしょに貼った、ほかの{info.others}件も入れました。</p>}
      {info.kept && <p className="muted small">画像とメモは、元の欄に残しています。</p>}
      <div className="row-btns">
        <button className="btn" onClick={onClose}>
          閉じる
        </button>
        <button className="btn primary" onClick={() => navigate('/inbox')}>
          振り分け窓口を開く
        </button>
      </div>
    </Modal>
  );
}
