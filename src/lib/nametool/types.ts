// ============================================================
// 画像ネームの編集データ（正本）の型定義
// 画面表示・PNG出力・補助情報シートはすべてこのデータから作る。
// 座標はすべて「ページ座標」（ページ幅=1000の内部単位）。
// ============================================================

export type Vec = { x: number; y: number };

export type Rect = { x: number; y: number; w: number; h: number };

/** ページ縦横比のID（具体的な選択値は暫定。constants.ts 参照） */
export type AspectId = string;

export interface Character {
  id: string;
  /** 表示ID（A / B など） */
  label: string;
  name: string;
  /** 見た目の目印（例：うさ耳、黒と白の髪）。参照画像が効かなかったときの保険として補助情報シートに書く */
  look?: string;
}

export interface Page {
  id: string;
  aspectId: AspectId;
  /** 内部座標系でのページ寸法。幅は常に PAGE_WIDTH、高さは比率から計算 */
  width: number;
  height: number;
  /** コマの描画順（先が奥） */
  panelIds: string[];
  /** 人物・吹き出し・部位素材の重なり順（先が奥）。第2段階で本格利用 */
  layerOrder: string[];
  /**
   * 話の中のページ番号（1.42.0〜、任意）。MANGA MASTER BASE の下書きから入る。
   * 1ページずつ届くと「1・3ページだけある」ことがあるので、並び順とは別に持つ。無ければ並び順（読むときは core/pageNo.ts を使う）
   */
  no?: number;
}

/** MANGA MASTER BASE のどの作品・話から来たか */
export interface MmbOrigin {
  workId?: string;
  workTitle?: string;
  episodeId?: string;
  episodeNumber?: number;
}

export interface Panel {
  id: string;
  pageId: string;
  /** 4頂点（左上→右上→右下→左下の時計回り）。四角・台形・斜めを表す */
  points: Vec[];
  /** 所属する人物・吹き出し・部位素材のID */
  memberIds: string[];
  /** このコマに所属する要素の枠外はみ出しを許可するか（コマ単位の設定。第2段階で描画に反映） */
  allowOverflow: boolean;
  /** 個別ロック（第2段階でUI追加） */
  locked: boolean;
  /** 対応するテキストネーム（任意・第3段階でUI追加） */
  textName: string;
  /** カメラ指定（俯瞰・あおりなど）。絵は変えず、補助情報シートに書き出す */
  camera?: string;
  /** コマの背景の演出（1.35.0〜）。無ければふつう（背景は作画AIに任せる）。画像ネームにも描き、補助情報シートにも書く */
  bg?: PanelBg;
  /** 'none'＝枠なし（1.35.0〜）。画像ネームでは枠線を描かない（編集画面では点線で見せる） */
  frame?: 'none';
}

/** コマの背景の演出：白場・グラデーション・ベタ・集中線・柄トーン・シルエット */
export type PanelBg = 'blank' | 'gradient' | 'beta' | 'speed' | 'tone' | 'silhouette';

/**
 * 簡易ポーズの関節角度（度）。必要最小限のみ。
 * 角度はすべて画面上の向き（真下=0、前（右）=90、真上=180、後ろ（左）=-90）。
 * 肘・膝は上の部位からの相対角度。L=奥側（正面向きでは画面右側）、R=手前側。
 */
export interface PoseJoints {
  torso: number;
  neck: number;
  shoulderL: number;
  elbowL: number;
  shoulderR: number;
  elbowR: number;
  hipL: number;
  kneeL: number;
  hipR: number;
  kneeR: number;
  /** 頭だけ向きを変える段数（-2〜2。振り向きなど） */
  headTurn: number;
  /** 胴の長さの倍率（正面向きのお辞儀など、奥行きの表現用） */
  torsoLen: number;
  /** 太ももの長さの倍率（正面向きで座るなど、手前に向いた脚の表現用） */
  thighLen: number;
  /** 頭の大きさの倍率（1.37.0〜。体型から計算するだけで、保存しない） */
  headK?: number;
  /** 首から下の長さの倍率（1.37.0〜。体型から計算するだけで、保存しない） */
  bodyK?: number;
}

/** 体型（1.37.0〜）。無ければふつう。sd3＝3頭身、sd2＝2頭身のミニキャラ */
export type BodyType = 'sd3' | 'sd2';

/** 体の向き（斜め・横・斜め後ろは右向きが基準。左向きは flipX） */
export type FigureView = 'front' | 'front3q' | 'side' | 'back3q' | 'back';

/** 人物の写す範囲 */
export type Framing = 'full' | 'upper' | 'bust' | 'lower' | 'custom';

/** パーツの種類 */
export type PartKind =
  | 'face-front' | 'face-front3q' | 'face-side' | 'face-back3q' | 'face-back'
  | 'eyes' | 'mouth'
  | 'hand-open' | 'hand-fist' | 'hand-point' | 'hand-grab'
  | 'foot-side' | 'foot-front'
  | 'icon-face';

/** 吹き出しの形 */
export type BubbleShape = 'ellipse' | 'round' | 'jagged' | 'rect' | 'cloud' | 'dotted' | 'wavy' | 'flash' | 'uni' | 'double' | 'electric' | 'sfx';

/** 擬音（描き文字）の書き方（1.36.0〜） */
export type SfxStyle = 'bold' | 'thin' | 'slant' | 'faded' | 'outline';

/** 声の大きさ（1.36.0〜）。無ければふつう */
export type Voice = 'small' | 'loud';

/** しっぽの種類 */
export type TailType = 'normal' | 'bubbles' | 'none';

export interface Figure {
  id: string;
  pageId: string;
  characterId: string | null;
  panelId: string | null;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  flipX: boolean;
  view: FigureView;
  framing: Framing;
  /** 手で調整した切れ目（framing='custom' のとき）。上・下とも胴の軸に対してまっすぐ */
  crop?: { top: number | null; bottom: number | null };
  /** custom=true：関節を手で調整した（向きを変えても角度を保つ） */
  pose: { preset: string; joints: PoseJoints; custom?: boolean };
  locked: boolean;
  /** 所属コマを手動で決めた（動かしても自動で変えない） */
  panelFixed?: boolean;
  /** このコマでの服装（1.31.0〜。例：パジャマ（水色のしましま上下））。MANGA MASTER BASE の下書きから入る。空なら基本の服（参照画像） */
  outfit?: string;
  /** このコマでだれを見ているか（1.32.0〜）。見る相手のキャラID、または 'reader'（読者を見る）。MANGA MASTER BASE の下書きから入る */
  lookAt?: string;
  /** ロング（引き）で置いた印（1.37.0〜）。ショットの帯の表示と補助情報シート用 */
  shot?: 'long';
  /** 体型（1.37.0〜）。ミニキャラ（SD）のときだけ */
  body?: BodyType;
}

export interface Bubble {
  id: string;
  pageId: string;
  panelId: string | null;
  shape: BubbleShape;
  x: number;
  y: number;
  w: number;
  h: number;
  /** しっぽの先（ページ座標） */
  tail: Vec;
  tailType: TailType;
  /** 左右反転（形の鏡写し） */
  flipX: boolean;
  speakerId: string | null;
  /** 話者なし（ナレーション）。true のとき speakerId は null */
  narration?: boolean;
  /** 使わない（1.16 までの名残）。古いデータとの互換のためだけに残す。表示・出力しない（セリフは dialogue） */
  text: string;
  /** この吹き出しのセリフ（1.17.0〜）。無い・空なら「セリフ未入力」。画像ネームのPNGには描かない（吹き出しは常に空） */
  dialogue?: string;
  /** 声の大きさ（1.36.0〜）。補助情報シートに書く。無ければふつう */
  voice?: Voice;
  /** この吹き出しだけ、コマの枠からはみ出してよい（1.36.0〜） */
  overflow?: boolean;
  /** 画面外の声（1.36.0〜）。しっぽをコマの外へ向け、枠で切らない */
  offscreen?: boolean;
  /** つなげる相手の吹き出し（連結、1.36.0〜）。同じページの吹き出しのID */
  linkTo?: string;
  /** shape='sfx'（擬音の置き場所）のときの書き方。言葉は dialogue に入れる（画像ネームには描かない） */
  sfxStyle?: SfxStyle;
  locked: boolean;
  /** 所属コマを手動で決めた（動かしても自動で変えない） */
  panelFixed?: boolean;
}

export interface PartCloseup {
  id: string;
  pageId: string;
  panelId: string | null;
  characterId: string | null;
  kind: PartKind;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  flipX: boolean;
  locked: boolean;
  /** 所属コマを手動で決めた（動かしても自動で変えない） */
  panelFixed?: boolean;
}

export interface ProjectDoc {
  schemaVersion: number;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  characters: Character[];
  pageOrder: string[];
  pages: Record<string, Page>;
  panels: Record<string, Panel>;
  figures: Record<string, Figure>;
  bubbles: Record<string, Bubble>;
  parts: Record<string, PartCloseup>;
  /** アプリに入っているサンプル作品の印（ホームの「サンプルをまとめて消す」で消える） */
  isSample?: boolean;
  /** MANGA MASTER BASE の話から来た作品の印（1.42.0〜、任意）。alt＝同じページの「別の案」として分けた作品（あとから届くページは足さない） */
  mmb?: MmbOrigin & { alt?: true };
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  pageCount: number;
}
