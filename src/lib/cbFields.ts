// CHARACTER BASE の設定項目の名前（CHARACTER BASE v1.2.0 の src/fields.ts と同じ並び・名前。読むだけ）
// 本人が追加した独自項目（custom:〜）の名前は、バックアップの customFields から読む
export const CB_FIELD_LABEL: Record<string, string> = {
  reading: '読み方',
  nickname: 'ニックネーム',
  catchcopy: 'キャッチコピー',
  intro: 'キャラクター紹介文',
  age: '年齢',
  birthday: '誕生日',
  gender: '性別',
  species: '種族',
  height: '身長',
  weight: '体重',
  job: '職業',
  affiliation: '所属',
  residence: '居住地',
  family: '家族構成',
  hobby: '趣味',
  skill: '特技',
  ability: '能力',
  likes: '好きなもの',
  dislikes: '苦手なもの',
  free: '自由記述',
  hairStyle: '髪型',
  hairColor: '髪色',
  bangs: '前髪',
  eyeShape: '目の形',
  eyeColor: '瞳の色',
  face: '顔立ち',
  skin: '肌の色',
  bodyType: '体型',
  headRatio: '頭身',
  outfit: '基本衣装',
  outfitVariations: '服装のバリエーション',
  accessory: 'アクセサリー',
  extra: '動物耳・尻尾・角など',
  silhouette: 'シルエットの特徴',
  mustKeep: '作画時に必ず維持する特徴',
  mustNot: '描いてはいけない特徴',
  imageColors: 'イメージカラー',
  voice: '声',
  motion: '動作の癖',
  personality: '性格',
  strengths: '長所',
  weaknessTrait: '短所',
  weakPoint: '弱点',
  complex: 'コンプレックス',
  values: '価値観',
  belief: '信念',
  desire: '欲求',
  fear: '恐れ',
  dream: '夢',
  lifeGoal: '人生の目標',
  principle: '行動原理',
  emotion: '感情表現の傾向',
  stress: 'ストレスへの反応',
  treatOthers: '他者との接し方',
  past: '過去の経験',
  trauma: 'トラウマ',
  contradiction: '内面的な矛盾',
  growth: '成長や変化',
  firstPerson: '一人称',
  secondPerson: '二人称',
  speechStyle: '基本的な話し方',
  catchphrase: '口癖',
  ending: '特徴的な語尾',
  oftenWords: 'よく使う言葉',
  neverWords: '使わない言葉',
  lineHappy: '喜んだときのセリフ',
  lineAngry: '怒ったときのセリフ',
  lineSad: '悲しんだときのセリフ',
  callOthers: '他のキャラクターに対する呼び方',
  lineSamples: 'セリフのサンプル集',
};
export const CB_FIELD_ORDER = Object.keys(CB_FIELD_LABEL);
export const CB_STATUS_LABEL: Record<string, string> = { confirmed: '確定', draft: '仮', unset: '未設定', old: '古い' };

/**
 * AIへの資料で、目印と服の使い分けを見出しに添える（0.57.0・整合性チェック第2段階）。
 * いつもの目印＝どのページでも描くもの。服は場面で着替えるので、テキストネームの「服装：」の行で決める。
 */
export const OUTFIT_NOTE: Record<string, string> = {
  mustKeep: '（いつもの目印：どのコマでも描く）',
  outfit: '（基本の服装：服装の指定がないコマ）',
  outfitVariations: '（着替え：テキストネームの「服装：」で指定したコマだけ）',
};

/** テキストネームの「服装」の行の決まり（テキストネーム・整合性チェック・画像ネームの下書きの依頼に入れる） */
export function outfitGuide(hasCast = true): string {
  return [
    '## 服装の書き方（テキストネーム）',
    hasCast
      ? '- キャラの「作画時に必ず維持する特徴」は、いつもの目印です。どのコマでも描きます。服は目印に入れません。'
      : '- 髪型や体つきなど、人物を見分ける特徴は、どのコマでも同じに描きます。服はその特徴に入れません。',
    `- 服は場面で変わります。着替えがない話では、「服装：」の行は書かなくてかまいません。着替えがある話だけ、各ページの最初のコマと、服が変わるコマに「服装：〔キャラの名前〕＝〔服の名前〕」の行を1つ書きます（何人もいるときは／で区切る）。${hasCast ? '〔 〕には「登場キャラ」の名前とその服を入れます。服の名前は「服装のバリエーション」の名前を使い、無いときは見た目を短く書きます。' : '〔 〕には、話に出てくる人物の名前とその服を入れます。服の名前は、見た目を短く書きます。'}`,
    '- 服装の行がないコマは、前のコマの服装が続きます。「基本衣装」のときは「服装：〔キャラの名前〕＝基本」と書きます。',
    '- その場面だけの服を、ほかの場面のコマやページに書かないでください。',
  ].join('\n');
}
