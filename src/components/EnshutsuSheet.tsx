// 「＋演出を入れる」のシート（0.60.0）。カーソルのあるコマの「演出：」「擬音：」の行を作る・直す
import { useState } from 'react';
import { Modal } from './ui';
import { ENSHUTSU_GROUPS, chipName, enshutsuLines, parseEnshutsu, toggleWord, type PanelSpot } from '../lib/enshutsu';

export function EnshutsuSheet({ spot, onClose, onPut }: { spot: PanelSpot; onClose: () => void; onPut: (en: string | null, sfx: string | null) => void }) {
  const [pick, setPick] = useState(() => parseEnshutsu(spot.en, spot.sfx));
  const lines = enshutsuLines(pick);
  const had = !!(spot.en || spot.sfx);
  const empty = !lines.en && !lines.sfx;
  return (
    <Modal title={`演出をえらぶ（${spot.label}）`} onClose={onClose}>
      <p className="muted small">選んだ言葉が、このコマに「演出：」の行で入ります。BLOCKINGへ渡すと、その形で最初から置かれます。</p>
      <div className="en-groups">
        {ENSHUTSU_GROUPS.map((g) => (
          <div key={g.key} className="en-group">
            <div className="en-label">
              {g.label}
              {g.multi && <span className="muted small">（いくつでも）</span>}
            </div>
            <div className="en-chips">
              {g.options.map((o) => {
                const on = pick.words.includes(o.word);
                return (
                  <button key={o.word} type="button" className={on ? 'en-chip on' : 'en-chip'} aria-pressed={on} onClick={() => setPick({ ...pick, words: toggleWord(pick.words, o.word) })}>
                    {chipName(o)}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <label className="en-group">
          <span className="en-label">擬音</span>
          <input className="input" value={pick.sfx} placeholder="例：バタン（いくつかあれば ／ で区切る）" onChange={(e) => setPick({ ...pick, sfx: e.target.value })} />
        </label>
        <label className="en-group">
          <span className="en-label">そのほか</span>
          <input className="input" value={pick.free} placeholder="例：スローモーション（自由に書けます）" onChange={(e) => setPick({ ...pick, free: e.target.value })} />
        </label>
      </div>
      <div className="en-preview" aria-label="入る行">
        {empty ? <span className="muted small">{had ? '行を消します' : 'まだ何も選んでいません'}</span> : [lines.en, lines.sfx].filter(Boolean).map((l) => <div key={l}>{l}</div>)}
      </div>
      <button className="btn primary wide" disabled={empty && !had} onClick={() => onPut(lines.en, lines.sfx)}>
        {empty ? 'この行を消す' : had ? 'この行に書きかえる' : 'この行を入れる'}
      </button>
    </Modal>
  );
}
