// ============================================================
// 3アプリ共通のサンプル作品（0.48.0〜。CHARACTER BASE 1.8.0・MANGA BLOCKING 1.25.0 と同じ作品・キャラ）
//  「作る側へ（サンプル）」第1話「作る側へ」1ページ・4コマ：わたし（特徴のないパペット）
// ストーリー・テキストネーム・画像ネーム（MANGA BLOCKING で作った画像）・完成原稿を、正式版（採用済み）として入れる。
// 作品に isSample を付け、「サンプルを消す」で作品ごと（話・案・正式版・採用の記録も）まとめて消す。
// ============================================================
import { db, now } from '../db/db';
import { createEpisode, setProposalStatus, addProposal } from '../db/manga';
import { createWork, updateWork } from '../db/repo';
import type { Work } from '../db/types';

const AI = 'サンプル';

interface SampleWork {
  title: string;
  theme: string;
  episode: { title: string; pages: string[]; story: string; imageName: { src: string; prompt: string }; finalArt: string };
}

export const SAMPLE_WORKS: SampleWork[] = [
  {
    title: '作る側へ（サンプル）',
    theme: '見ているだけだった人が、怖さを越えて作る側へ一歩ふみ出す',
    episode: {
      title: '作る側へ',
      story:
        'ほかの人が楽しそうにマンガを作る投稿を、スマホで見ているだけの「わたし」。作るのは怖い。でも、見ているだけのままでいる方が、もっと怖いと気づく。わたしはスマホを掲げて宣言する。「私は、作る側に行く。」（架空のサンプルです）',
      pages: ["【テキストネーム】作る側へ　1ページ目（4コマ）\n※読む順は、右上 → 左上 → 中段 → 下段。セリフはふきだしではなく、コマの中に置く文字（モノローグ）です。\n\n■右上コマ\n表情・しぐさ：わたし（特徴のないパペット）の顔のアップ。正面。こわばった無表情で、こめかみに汗が1つ。\n・右上の四角（わたし・心の声）「怖い。」\n\n■左上コマ\n表情・しぐさ：わたしの両手のアップ。スマホをぎゅっと握る。画面には、ほかの人が楽しそうにマンガを作っている投稿。\n・左側の四角（わたし・心の声）「でも、見てるだけの方が。」\n演出・効果音：描き文字「ギュッ…」\n\n■中段の横長コマ\n表情・しぐさ：わたしの顔のアップ（正面）。目の前がはっきりして、決心した顔。\n・左側の四角（わたし・心の声）「もっと怖い。」\n演出・効果音：集中線、キラッ。\n\n■下段の大ゴマ\n表情・しぐさ：作業部屋。わたしがスマホを持った手を高く掲げ、もう片方の手は握りこぶし。全身・正面で、力強く一歩ふみ出す。机の上にタブレットとネームの紙、壁にコマ割りのメモ。\n・右側のギザギザの吹き出し（わたし）「私は、作る側に行く。」\n演出・効果音：描き文字「ドンッ」、キラッ。\n"],
      imageName: {
        src: '/samples/sample-tsukuru-name.png',
        prompt: 'MANGA BLOCKING で作った画像ネーム（1ページ・4コマ）。読む順は右上→左上→中段→下段。人物は関節で動く白い人型、吹き出しは空のまま（セリフはテキストネームのとおり）。',
      },
      finalArt: '/samples/sample-tsukuru-result.jpg',
    },
  },
];

/** サンプルの画像を読む（読めないときは null。画像なしで入れる） */
export type SampleImageLoader = (src: string) => Promise<Blob | null>;
const fetchImage: SampleImageLoader = async (src) => {
  try {
    const r = await fetch(src);
    return r.ok ? await r.blob() : null;
  } catch {
    return null;
  }
};

/** サンプル作品が入っているか */
export async function hasSampleWorks(): Promise<boolean> {
  return ((await (await db()).getAll('works')) as Work[]).some((w) => w.isSample);
}

/** サンプル作品を入れる（すでにあれば入れない）。入れた作品の数を返す */
export async function addSampleWorks(loadImage: SampleImageLoader = fetchImage): Promise<number> {
  if (await hasSampleWorks()) return 0;
  for (const s of SAMPLE_WORKS) {
    const w = await createWork(s.title);
    await updateWork(w.id, { theme: s.theme, status: 'active' });
    const cur = (await (await db()).get('works', w.id)) as Work;
    await (await db()).put('works', { ...cur, isSample: true, updatedAt: now() });
    const ep = await createEpisode(w.id, { title: s.episode.title, pageCount: s.episode.pages.length, number: 1 });
    const story = await addProposal(ep.id, { kind: 'story', page: null, ai: AI, content: s.episode.story, memo: '架空のサンプルです' });
    await setProposalStatus(story.id, 'adopted');
    for (let i = 0; i < s.episode.pages.length; i++) {
      const tn = await addProposal(ep.id, { kind: 'textname', page: i + 1, ai: AI, content: s.episode.pages[i], memo: '架空のサンプルです' });
      await setProposalStatus(tn.id, 'adopted');
    }
    const nameImg = await loadImage(s.episode.imageName.src);
    const inName = await addProposal(ep.id, { kind: 'imagename', page: 1, ai: 'MANGA BLOCKING', content: s.episode.imageName.prompt, image: nameImg ?? undefined, memo: '架空のサンプルです' });
    await setProposalStatus(inName.id, 'adopted');
    const art = await loadImage(s.episode.finalArt);
    if (art) {
      const fa = await addProposal(ep.id, { kind: 'finalart', page: 1, ai: 'ChatGPT', content: '', image: art, memo: 'ChatGPT Image 2.6 で生成した完成例（架空のサンプルです）' });
      await setProposalStatus(fa.id, 'adopted');
    }
  }
  return SAMPLE_WORKS.length;
}

/** サンプル作品を、話・案・正式版・採用の記録などごとまとめて消す（ごみ箱を通さない）。消した作品の数を返す */
export async function removeSampleWorks(): Promise<number> {
  const d = await db();
  const works = ((await d.getAll('works')) as Work[]).filter((w) => w.isSample);
  if (!works.length) return 0;
  const workIds = new Set(works.map((w) => w.id));
  const stores = ['episodes', 'candidates', 'adoptions', 'chapters', 'manuscripts', 'charRefs', 'pageRefs', 'aiPermissions', 'foreshadows', 'timeline', 'sources', 'decisions', 'rules', 'memories', 'requests'] as const;
  const tx = d.transaction(['works', ...stores], 'readwrite');
  const epIds = new Set(((await tx.objectStore('episodes').getAll()) as { id: string; workId: string }[]).filter((e) => workIds.has(e.workId)).map((e) => e.id));
  for (const name of stores) {
    const st = tx.objectStore(name);
    for (const r of (await st.getAll()) as { id: string; workId?: string; episodeId?: string }[]) {
      if ((r.workId && workIds.has(r.workId)) || (r.episodeId && epIds.has(r.episodeId))) await st.delete(r.id);
    }
  }
  for (const id of workIds) await tx.objectStore('works').delete(id);
  await tx.done;
  return works.length;
}

/** 古い版のサンプル（てんてこ舞い・空とぶ配達便）が残っていたら、サンプルをまとめて消して「作る側へ」に入れ替える。入れ替えたら true */
export async function replaceOldSampleWorks(loadImage: SampleImageLoader = fetchImage): Promise<boolean> {
  const titles = new Set(SAMPLE_WORKS.map((s) => s.title));
  const works = (await (await db()).getAll('works')) as Work[];
  if (!works.some((w) => w.isSample && !titles.has(w.title))) return false;
  await removeSampleWorks();
  await addSampleWorks(loadImage);
  return true;
}
