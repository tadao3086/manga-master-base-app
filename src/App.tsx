import { goBack, navigate, useRoute, type Route } from './lib/router';
import Home from './pages/Home';
import Works from './pages/Works';
import WorkDetail from './pages/WorkDetail';
import Settings from './pages/Settings';
import Library from './pages/Library';
import EpisodeView from './pages/EpisodeView';
import NameCheckView from './pages/NameCheck';
import type { CheckKind } from './lib/nameCheck';
import SlotView from './pages/SlotView';
import FinalArtView from './pages/FinalArtView';
import CharactersPage from './pages/CharacterBase';
import { ForeshadowPage, TimelinePage } from './pages/StoryPages';
import Inbox from './pages/Inbox';
import Decisions from './pages/Decisions';
import { MemoryPage, RulesPage } from './pages/RulesMemory';
import RequestsPage, { RequestEditor } from './pages/Requests';
import CheckPage from './pages/Check';
import AiLinkPage from './pages/AiLink';
import BlockingLinkPage from './pages/BlockingLink';
import DeviceTransferPage from './pages/DeviceTransfer';
import { StoryFlowPage } from './pages/StoryFlow';
import { useEffect, useState } from 'react';
import { listInbox, needsAction } from './db/inbox';
import { aiStatus } from './db/aiLink';
import { LITE } from './lib/mode';
import { useSyncRefresh } from './components/CloudSave';

const NAV: { path: string; label: string; icon: string; match: Route['name'][] }[] = [
  { path: '/', label: 'ホーム', icon: '⌂', match: ['home'] },
  { path: '/works', label: '作品', icon: '▤', match: ['works', 'work', 'episode', 'slot', 'namecheck', 'foreshadows', 'flow', 'timeline', 'decisions', 'memory', 'rules', 'check'] },
  { path: '/inbox', label: '振り分け窓口', icon: '⇩', match: ['inbox'] },
  { path: '/library', label: '資料庫', icon: '⌕', match: ['library'] },
  { path: '/requests', label: 'AIへの制作依頼', icon: '➚', match: ['requests', 'request'] },
];

const TITLE: Record<Route['name'], string> = {
  home: 'MANGA MASTER BASE',
  works: '作品',
  work: '作品',
  episode: '話',
  slot: '正式版と案',
  inbox: '振り分け窓口',
  library: '資料庫',
  requests: 'AIへの制作依頼',
  request: 'AIへの制作依頼',
  ai: 'AIとの直接連携',
  blocking: 'MANGA BLOCKINGとの連携',
  devices: '他の端末との送り・受け取り',
  settings: '設定',
  characters: 'キャラクター',
  foreshadows: '伏線',
  flow: 'あらすじ',
  timeline: '時系列',
  decisions: '決定事項',
  rules: '制作ルール',
  memory: '制作記憶',
  check: '整合性チェック',
  namecheck: '整合性チェックの結果',
  notfound: 'ページが見つかりません',
};

export default function App() {
  const route = useRoute();
  const isRoot = route.name === 'home';
  const inboxCount = useInboxCount(route.name);
  const sync = useSyncRefresh(JSON.stringify(route));
  return (
    <div className="app">
      <header className={isRoot ? 'topbar root' : 'topbar'}>
        {!isRoot && (
          <div className="topbar-left">
            <button className="back-btn" onClick={() => goBack(route)} aria-label="戻る">
              ← 戻る
            </button>
          </div>
        )}
        <h1 className={isRoot ? 'brand' : ''}>{TITLE[route.name]}</h1>
        <div className="topbar-right">
          {route.name !== 'settings' && (
            <button className="icon-btn" aria-label="設定" onClick={() => navigate('/settings')}>
              ⚙
            </button>
          )}
        </div>
      </header>

      <main className="main">
        {sync.pending && (
          <button className="notice sync-refresh" onClick={sync.refresh}>
            ☁ ほかの端末の変更が届きました。書きかけがあれば保存してから、押して表示を新しくしてください ›
          </button>
        )}
        <Page key={sync.key} route={route} />
      </main>

      <nav className="bottomnav" aria-label="メインメニュー">
        {NAV.map((n) => {
          const active = n.match.includes(route.name);
          return (
            <button
              key={n.path}
              className={active ? 'nav-item active' : 'nav-item'}
              aria-current={active ? 'page' : undefined}
              aria-describedby={n.path === '/inbox' && inboxCount > 0 ? 'nav-inbox-count' : undefined}
              onClick={() => navigate(n.path)}
            >
              <span className="nav-icon" aria-hidden>
                {n.icon}
              </span>
              <span className="nav-label">
                {/* 長い名前は「AIへの／制作依頼」の2行に（iPhone の 320px 幅でも切れない） */}
                {n.label === 'AIへの制作依頼' ? (
                  <>
                    AIへの
                    <br />
                    制作依頼
                  </>
                ) : (
                  n.label
                )}
              </span>
              {n.path === '/inbox' && inboxCount > 0 && (
                <span className="nav-badge" aria-hidden="true">
                  {inboxCount > 99 ? '99+' : inboxCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      {inboxCount > 0 && (
        <span id="nav-inbox-count" className="visually-hidden">
          確認待ち {inboxCount}件
        </span>
      )}
    </div>
  );
}

function Page({ route }: { route: Route }) {
  switch (route.name) {
    case 'home':
      return <Home />;
    case 'works':
      return <Works />;
    case 'work':
      return <WorkDetail id={route.params.id} />;
    case 'episode':
      return <EpisodeView id={route.params.id} />;
    case 'namecheck':
      return (
        <NameCheckView
          key={`${route.params.id}/${route.params.kind}/${route.params.item}`}
          episodeId={route.params.id}
          kind={route.params.kind as CheckKind}
          itemId={route.params.item || undefined}
        />
      );
    case 'slot':
      if (route.params.kind === 'finalart') return <FinalArtView key={`${route.params.id}-${route.params.page}`} episodeId={route.params.id} page={Number(route.params.page)} />;
      // ページや種類が変わったら作り直す（前のページの編集中の文を次のページへ持ち越さないため）
      return <SlotView key={`${route.params.id}-${route.params.kind}-${route.params.page ?? ''}`} episodeId={route.params.id} kind={route.params.kind as 'story' | 'textname' | 'imagename'} page={route.params.page ? Number(route.params.page) : null} />;
    case 'settings':
      return <Settings />;
    case 'ai':
      return LITE ? <Settings /> : <AiLinkPage />;
    case 'blocking':
      return LITE ? <Settings /> : <BlockingLinkPage />;
    case 'devices':
      return LITE ? <Settings /> : <DeviceTransferPage />;
    case 'characters':
      return <CharactersPage />;
    case 'foreshadows':
      return <ForeshadowPage workId={route.params.id} />;
    case 'flow':
      return <StoryFlowPage workId={route.params.id} />;
    case 'timeline':
      return <TimelinePage workId={route.params.id} />;
    case 'decisions':
      return <Decisions workId={route.params.id} />;
    case 'rules':
      return <RulesPage key={route.params.id ?? 'common'} workId={route.params.id ?? null} />;
    case 'memory':
      return <MemoryPage workId={route.params.id} />;
    case 'check':
      return <CheckPage workId={route.params.id} />;
    case 'inbox':
      return <Inbox />;
    case 'library':
      return <Library />;
    case 'requests':
      return <RequestsPage />;
    case 'request':
      return <RequestEditor key={route.params.id} id={route.params.id} />;
    default:
      return (
        <div className="empty">
          <p>このページはありません。</p>
          <button className="btn primary" onClick={() => navigate('/', { replace: true })}>
            ホームへ
          </button>
        </div>
      );
  }
}

/** 下のメニューの振り分け窓口の数字：確認待ち＋AIから届いてまだ受け取っていないもの。画面を移るたび・振り分け窓口が変わったときに数え直す */
function useInboxCount(routeName: string): number {
  const [n, setN] = useState(0);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((x) => x + 1);
    window.addEventListener('mmb-inbox-changed', on);
    window.addEventListener('focus', on);
    return () => (window.removeEventListener('mmb-inbox-changed', on), window.removeEventListener('focus', on));
  }, []);
  useEffect(() => {
    let alive = true;
    (async () => {
      let local = 0;
      try {
        local = (await listInbox()).filter(needsAction).length;
      } catch {
        local = 0;
      }
      let remote = 0;
      try {
        const st = await aiStatus();
        remote = st.ready ? st.inbox : 0;
      } catch {
        remote = 0;
      }
      if (alive) setN(local + remote);
    })();
    return () => {
      alive = false;
    };
  }, [routeName, tick]);
  return n;
}
