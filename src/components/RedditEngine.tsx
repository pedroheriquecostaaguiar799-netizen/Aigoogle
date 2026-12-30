import React, { useState, useEffect, useRef, useMemo } from 'react';
import Hls from 'hls.js';
import {
  Search,
  ArrowLeft,
  MessageSquare,
  ArrowUp,
  ArrowDown,
  Star,
  CheckSquare,
  Check,
  Loader2,
  Play,
  Film,
  Globe,
  RefreshCw,
  X,
  Flame,
  Sparkles,
  Award,
  Radio,
  Plus,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Share2,
  Bookmark,
  Volume2,
  VolumeX,
  PictureInPicture2,
  Send,
  Users,
  Shield,
  Layers,
  EyeOff
} from 'lucide-react';
import { VideoBookmark } from '../types';
import { VideoMetadata } from '../services/videoService';
import { trackBehavior } from '../lib/behaviorClient';
import { MediaLightbox } from './MediaLightbox';
import {
  fetchHubState,
  saveHubScopePatch,
  mergeUniqueArray,
  mergeRecordLists
} from '../lib/hubStateClient';

export interface RedditPostItem {
  id: string;
  title: string;
  subreddit: string;
  author: string;
  authorAvatar?: string;
  score: string;
  commentsCount: string;
  age?: string;
  permalink: string;
  url: string;
  isVideo: boolean;
  videoUrl?: string;
  fallbackVideoUrl?: string;
  isHls?: boolean;
  imageUrl?: string;
  gallery?: string[];
  thumbnailUrl?: string;
  selfText?: string;
}

export interface RedditCommentItem {
  id: string;
  author: string;
  authorAvatar?: string;
  authorFlair?: string;
  distinguished?: string;
  awardsCount?: number;
  commentImages?: string[];
  score: string;
  scoreNum?: number;
  age: string;
  createdUtc?: number;
  body: string;
  depth: number;
}

interface MatchedSubreddit {
  name: string;
  title: string;
  subscribers: string;
  iconUrl?: string;
}

interface SubredditInfo {
  title: string;
  description?: string;
  subscribers?: string;
  iconUrl?: string;
}

interface RedditEngineProps {
  url: string;
  onNavigate: (url: string) => void;
  onBookmarkVideo: (videoMeta: VideoMetadata, timestampSeconds?: number) => void;
  onBookmarkVideosBatch?: (videos: Array<{ url: string; title?: string; thumbnailUrl?: string; duration?: string; channelOrAuthor?: string }>) => void;
  onBookmarkLink?: (url: string, title: string) => void;
  onPlayVideoModal: (video: VideoBookmark) => void;
  onOpenRealBrowser: () => void;
  onOpenRawWeb?: () => void;
  onUpdateTabTitle?: (title: string) => void;
}

const SUBREDDIT_CHIPS = [
  { id: '/r/foryou', label: 'Para você' },
  { id: '/r/popular', label: 'Popular' },
  { id: '/r/brasil', label: 'Brasil' },
  { id: '/r/videos', label: 'Vídeos' },
  { id: '/r/technology', label: 'Tech' },
  { id: '/r/gaming', label: 'Games' },
  { id: '/r/worldnews', label: 'Notícias' },
  { id: '/r/interestingasfuck', label: 'Curiosidades' }
];

const SORT_TABS: Array<{ id: 'hot' | 'new' | 'top' | 'rising'; label: string }> = [
  { id: 'hot', label: 'Em Alta' },
  { id: 'new', label: 'Novos' },
  { id: 'top', label: 'Top' },
  { id: 'rising', label: 'Subindo' }
];

const TIMEFRAMES: Array<{ id: 'day' | 'week' | 'month' | 'year' | 'all'; label: string }> = [
  { id: 'day', label: 'Hoje' },
  { id: 'week', label: 'Semana' },
  { id: 'month', label: 'Mês' },
  { id: 'year', label: 'Ano' },
  { id: 'all', label: 'Sempre' }
];

const LIVE_DISCUSSIONS = [
  { id: 'live-br', sub: '/r/brasil', title: 'Roda de Conversa · Brasil Hoje', online: '4.2k online' },
  { id: 'live-tech', sub: '/r/technology', title: 'IA, Código & Hardware ao Vivo', online: '2.9k online' },
  { id: 'live-games', sub: '/r/gaming', title: 'Lançamentos & Reviews da Comunidade', online: '5.1k online' }
];

function getFallbackAvatar(seed: string): string {
  const s = (seed || 'redditor').replace(/^u\//, '');
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
  const hue = Math.abs(hash) % 360;
  const initial = s.charAt(0).toUpperCase() || 'R';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="hsl(${hue},68%,42%)"/><circle cx="40" cy="40" r="36" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2"/><text x="40" y="50" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif" font-weight="700" font-size="30">${initial}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function parseRedditUrl(rawUrl: string): {
  mode: 'feed' | 'post' | 'search' | 'user';
  path: string;
  query?: string;
  permalink?: string;
  username?: string;
} {
  try {
    const u = new URL(rawUrl);
    const p = u.pathname.replace(/\/+$/, '') || '/r/popular';
    if (p.includes('/comments/')) {
      return { mode: 'post', path: p, permalink: p };
    }
    if (p === '/search' || u.searchParams.has('q')) {
      return { mode: 'search', path: p, query: u.searchParams.get('q') || '' };
    }
    if (/^\/u(ser)?\/[^/]+/i.test(p)) {
      const m = p.match(/^\/u(?:ser)?\/([^/]+)/i);
      return { mode: 'user', path: p, username: m?.[1] || '' };
    }
    if (/^\/r\/[^/]+/i.test(p)) {
      const subMatch = p.match(/^(\/r\/[^/]+)/i);
      return { mode: 'feed', path: subMatch?.[1] || '/r/popular' };
    }
  } catch {}
  return { mode: 'feed', path: '/r/popular' };
}

function parseScoreNum(scoreStr: string): number {
  const clean = String(scoreStr || '0').trim().toLowerCase();
  if (clean.endsWith('k')) return Math.round(parseFloat(clean) * 1000) || 0;
  return parseInt(clean.replace(/[^\d-]/g, ''), 10) || 0;
}

const InlineRedditVideo: React.FC<{
  src: string;
  fallbackSrc?: string;
  isHls?: boolean;
  poster?: string;
}> = React.memo(({ src, fallbackSrc, isHls, poster }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [activeSrc, setActiveSrc] = useState(src);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [muted, setMuted] = useState(true);
  const [videoError, setVideoError] = useState<string>('');
  const triedFallbackRef = useRef(false);

  useEffect(() => {
    setActiveSrc(src);
    setVideoError('');
    triedFallbackRef.current = false;
  }, [src]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting) {
          setShouldLoad(true);
        } else {
          const vid = videoRef.current;
          if (vid && !vid.paused && document.pictureInPictureElement !== vid) {
            try { vid.pause(); } catch {}
          }
        }
      },
      { rootMargin: '180px 0px', threshold: 0.01 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!shouldLoad) return;
    const vid = videoRef.current;
    if (!vid || !activeSrc) return;
    setVideoError('');
    if (hlsRef.current) {
      try { hlsRef.current.destroy(); } catch {}
      hlsRef.current = null;
    }

    const useHls = (isHls && activeSrc === src) || /\.m3u8/i.test(activeSrc) || /%2F[^&]*\.m3u8/i.test(activeSrc);
    if (useHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        autoStartLoad: false,
        maxBufferLength: 10,
        maxMaxBufferLength: 20,
        manifestLoadingMaxRetry: 3,
        levelLoadingMaxRetry: 3,
        fragLoadingMaxRetry: 3,
        startLevel: -1
      });
      hlsRef.current = hls;
      hls.loadSource(activeSrc);
      hls.attachMedia(vid);
      const startOnPlay = () => {
        try { hls.startLoad(); } catch {}
      };
      vid.addEventListener('play', startOnPlay, { once: true });
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && fallbackSrc && !triedFallbackRef.current) {
          triedFallbackRef.current = true;
          try { hls.destroy(); } catch {}
          setActiveSrc(fallbackSrc);
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          try { hls.recoverMediaError(); } catch {}
        } else if (fallbackSrc && !triedFallbackRef.current) {
          triedFallbackRef.current = true;
          try { hls.destroy(); } catch {}
          setActiveSrc(fallbackSrc);
        } else {
          setVideoError('Vídeo indisponível ou removido pela origem.');
        }
      });
      return () => {
        vid.removeEventListener('play', startOnPlay);
        try { hls.destroy(); } catch {}
        hlsRef.current = null;
      };
    } else {
      vid.src = activeSrc;
    }
  }, [shouldLoad, activeSrc, isHls, src, fallbackSrc]);

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const vid = videoRef.current;
    if (!vid) return;
    vid.muted = !vid.muted;
    setMuted(vid.muted);
  };

  const togglePiP = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const vid = videoRef.current;
    if (!vid) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (document.pictureInPictureEnabled) await vid.requestPictureInPicture();
    } catch {}
  };

  return (
    <div
      ref={containerRef}
      className="relative mt-2.5 rounded-xl overflow-hidden bg-black border border-white/10 group"
      onClick={(e) => e.stopPropagation()}
    >
      {videoError ? (
        <div className="py-10 px-4 text-center text-xs text-zinc-400 space-y-2 bg-zinc-950">
          <p>{videoError}</p>
          <button
            type="button"
            onClick={() => {
              triedFallbackRef.current = false;
              setVideoError('');
              setActiveSrc(src);
            }}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium"
          >
            Tentar novamente
          </button>
        </div>
      ) : (
        <video
          ref={videoRef}
          poster={poster || undefined}
          controls
          muted={muted}
          playsInline
          preload="none"
          onError={() => {
            if (!shouldLoad) return;
            if (fallbackSrc && !triedFallbackRef.current) {
              triedFallbackRef.current = true;
              setActiveSrc(fallbackSrc);
            } else {
              setVideoError('Vídeo indisponível ou removido pela origem.');
            }
          }}
          className="w-full max-h-[440px] min-h-[160px] object-contain bg-black"
        />
      )}
      {!videoError && (
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-95 transition-opacity">
          <button
            type="button"
            onClick={toggleMute}
            title={muted ? 'Ativar áudio' : 'Silenciar'}
            className="p-1.5 rounded-lg bg-black/75 hover:bg-black text-white border border-white/15"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={togglePiP}
            title="Picture-in-Picture"
            className="p-1.5 rounded-lg bg-black/75 hover:bg-black text-white border border-white/15"
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
});
InlineRedditVideo.displayName = 'InlineRedditVideo';

const GalleryCarousel: React.FC<{ images: string[]; onOpenLightbox?: (images: string[], index: number) => void }> = ({ images, onOpenLightbox }) => {
  const [idx, setIdx] = useState(0);
  const current = images[idx] || images[0];
  if (!current) return null;

  return (
    <div
      className="relative mt-2.5 rounded-xl overflow-hidden bg-zinc-950 border border-white/10"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenLightbox?.(images, idx);
        }}
        title="Abrir galeria em tela cheia com zoom"
        className="block w-full cursor-zoom-in"
      >
        <img
          src={current}
          alt={`Imagem ${idx + 1} de ${images.length}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="w-full max-h-[440px] object-contain mx-auto hover:brightness-105 transition"
        />
      </button>
      {images.length > 1 && (
        <>
          <div className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/75 text-xs font-semibold text-white border border-white/15">
            {idx + 1} / {images.length}
          </div>
          {idx > 0 && (
            <button
              type="button"
              onClick={() => setIdx(i => Math.max(0, i - 1))}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center border border-white/15"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          {idx < images.length - 1 && (
            <button
              type="button"
              onClick={() => setIdx(i => Math.min(images.length - 1, i + 1))}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center border border-white/15"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </>
      )}
    </div>
  );
};

export const RedditEngine: React.FC<RedditEngineProps> = ({
  url,
  onNavigate,
  onBookmarkVideo,
  onBookmarkVideosBatch,
  onBookmarkLink,
  onPlayVideoModal,
  onOpenRealBrowser,
  onOpenRawWeb,
  onUpdateTabTitle
}) => {
  const parsed = useMemo(() => parseRedditUrl(url), [url]);

  const [currentPath, setCurrentPath] = useState<string>(parsed.path || '/r/popular');
  const [sort, setSort] = useState<'hot' | 'new' | 'top' | 'rising'>('hot');
  const [timeframe, setTimeframe] = useState<'day' | 'week' | 'month' | 'year' | 'all'>('day');
  const [mediaFilter, setMediaFilter] = useState<'all' | 'video' | 'image' | 'text'>('all');

  const [searchInput, setSearchInput] = useState<string>(parsed.query || '');
  const [submittedSearch, setSubmittedSearch] = useState<string>(parsed.query || '');
  const [searchSort, setSearchSort] = useState<'relevance' | 'new' | 'top' | 'comments'>('relevance');
  const [searchTimeframe, setSearchTimeframe] = useState<'all' | 'year' | 'month' | 'week' | 'day'>('all');
  const [scopeToSubreddit, setScopeToSubreddit] = useState<boolean>(false);
  const [matchedSubreddits, setMatchedSubreddits] = useState<MatchedSubreddit[]>([]);

  const [activeUser, setActiveUser] = useState<string>(parsed.username || '');
  const [userAvatar, setUserAvatar] = useState<string>('');

  const [posts, setPosts] = useState<RedditPostItem[]>([]);
  const [subredditInfo, setSubredditInfo] = useState<SubredditInfo | null>(null);
  const [nextAfter, setNextAfter] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Custom Subreddits in Left Rail
  const [customSubs, setCustomSubs] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('reddit_custom_subs') || 'null');
      return Array.isArray(saved) ? saved : ['/r/memes', '/r/futebol', '/r/ProgramacaoBrasil'];
    } catch {
      return ['/r/memes', '/r/futebol'];
    }
  });
  const [newSubInput, setNewSubInput] = useState<string>('');

  // Thread Canvas / Saved Posts in Right Rail
  const [canvasPosts, setCanvasPosts] = useState<RedditPostItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('reddit_thread_canvas') || '[]');
    } catch {
      return [];
    }
  });
  const [hiddenPostIds, setHiddenPostIds] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('reddit_hidden_posts') || '{}');
    } catch {
      return {};
    }
  });
  const [showLemmy, setShowLemmy] = useState<boolean>(false);
  const [lemmyPosts, setLemmyPosts] = useState<Array<{ id: string; title: string; body: string; url: string; community: string; author: string; score: number; commentsCount: number }>>([]);
  const [lemmyLoading, setLemmyLoading] = useState<boolean>(false);

  const hubHydratedRef = useRef<boolean>(false);
  const [lightboxState, setLightboxState] = useState<{ images: string[]; index: number; caption?: string } | null>(null);

  // Post + Rich Comments Drawer/View
  const [activePermalink, setActivePermalink] = useState<string>(parsed.permalink || '');
  const [activePostDetail, setActivePostDetail] = useState<RedditPostItem | null>(null);
  const [comments, setComments] = useState<RedditCommentItem[]>([]);
  const [commentSort, setCommentSort] = useState<'confidence' | 'top' | 'new' | 'controversial'>('confidence');
  const [commentsLoading, setCommentsLoading] = useState<boolean>(false);
  const [commentsError, setCommentsError] = useState<string>('');
  const [commentsReloadTick, setCommentsReloadTick] = useState<number>(0);
  const [collapsedComments, setCollapsedComments] = useState<Record<string, boolean>>({});
  const [newCommentDraft, setNewCommentDraft] = useState<string>('');
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState<string>('');
  const [localCommentsByPost, setLocalCommentsByPost] = useState<Record<string, RedditCommentItem[]>>(() => {
    try {
      return JSON.parse(localStorage.getItem('reddit_local_comments') || '{}');
    } catch {
      return {};
    }
  });

  // Votes, TLDR, Batch Select & Live Room Modal
  const [votes, setVotes] = useState<Record<string, 1 | -1 | 0>>(() => {
    try {
      return JSON.parse(localStorage.getItem('reddit_votes') || '{}');
    } catch {
      return {};
    }
  });
  const [commentVotes, setCommentVotes] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('reddit_comment_votes') || '{}');
    } catch {
      return {};
    }
  });
  const [tldrOpen, setTldrOpen] = useState<Record<string, boolean>>({});
  const [selectMode, setSelectMode] = useState<boolean>(false);
  const [selectedPostIds, setSelectedPostIds] = useState<Record<string, boolean>>({});
  const [liveRoom, setLiveRoom] = useState<{ id: string; sub: string; title: string; online: string } | null>(null);
  const [liveChatMessages, setLiveChatMessages] = useState<Array<{ author: string; text: string; time: string }>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('reddit_live_chat') || 'null');
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch {}
    return [
      { author: 'u/mod_brasil', text: 'Sala aberta! Compartilhe links e opiniões com respeito.', time: 'Agora' }
    ];
  });
  const [liveChatInput, setLiveChatInput] = useState<string>('');
  const [toastMsg, setToastMsg] = useState<string>('');
  const redditSentinelRef = useRef<HTMLDivElement>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? '' : prev)), 2600);
  };

  // Hydrate durable server state once & merge pre-existing localStorage
  useEffect(() => {
    let active = true;
    (async () => {
      const remote = await fetchHubState<Record<string, any>>('reddit');
      if (!active) return;

      if (remote && Object.keys(remote).length > 0) {
        if (Array.isArray(remote.customSubs) && remote.customSubs.length > 0) {
          setCustomSubs(prev => mergeUniqueArray(remote.customSubs, prev, s => String(s).toLowerCase()));
        }
        if (Array.isArray(remote.canvasPosts)) {
          setCanvasPosts(prev => mergeUniqueArray(remote.canvasPosts, prev, p => String(p?.id || p?.permalink)));
        }
        if (remote.hiddenPostIds && typeof remote.hiddenPostIds === 'object') {
          setHiddenPostIds(prev => ({ ...prev, ...remote.hiddenPostIds }));
        }
        if (remote.localCommentsByPost && typeof remote.localCommentsByPost === 'object') {
          setLocalCommentsByPost(prev => mergeRecordLists(remote.localCommentsByPost, prev));
        }
        if (remote.votes && typeof remote.votes === 'object') {
          setVotes(prev => ({ ...prev, ...remote.votes }));
        }
        if (remote.commentVotes && typeof remote.commentVotes === 'object') {
          setCommentVotes(prev => ({ ...prev, ...remote.commentVotes }));
        }
        if (Array.isArray(remote.liveChatMessages) && remote.liveChatMessages.length > 0) {
          setLiveChatMessages(remote.liveChatMessages);
        }
      }

      hubHydratedRef.current = true;

      try {
        const readJson = (k: string, fb: any) => {
          const raw = localStorage.getItem(k);
          return raw ? JSON.parse(raw) : fb;
        };
        const patch: Record<string, any> = {};
        const cp = readJson('reddit_thread_canvas', []);
        if (Array.isArray(cp) && cp.length > 0) {
          patch.canvasPosts = mergeUniqueArray(Array.isArray(remote?.canvasPosts) ? remote!.canvasPosts : [], cp, (p: any) => String(p?.id || p?.permalink));
        }
        const cs = readJson('reddit_custom_subs', []);
        if (Array.isArray(cs) && cs.length > 0) {
          patch.customSubs = mergeUniqueArray(Array.isArray(remote?.customSubs) ? remote!.customSubs : [], cs, (s: any) => String(s).toLowerCase());
        }
        const hp = readJson('reddit_hidden_posts', {});
        if (hp && typeof hp === 'object' && Object.keys(hp).length > 0) {
          patch.hiddenPostIds = { ...hp, ...(remote?.hiddenPostIds || {}) };
        }
        const lc = readJson('reddit_local_comments', {});
        if (lc && typeof lc === 'object' && Object.keys(lc).length > 0) {
          patch.localCommentsByPost = mergeRecordLists(remote?.localCommentsByPost || {}, lc);
        }
        if (Object.keys(patch).length > 0) {
          saveHubScopePatch('reddit', patch);
        }
      } catch {}
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    try { localStorage.setItem('reddit_hidden_posts', JSON.stringify(hiddenPostIds)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('reddit', { hiddenPostIds });
  }, [hiddenPostIds]);
  useEffect(() => {
    try { localStorage.setItem('reddit_custom_subs', JSON.stringify(customSubs)); } catch {}
    if (hubHydratedRef.current && customSubs.length > 0) saveHubScopePatch('reddit', { customSubs });
  }, [customSubs]);
  useEffect(() => {
    try { localStorage.setItem('reddit_thread_canvas', JSON.stringify(canvasPosts)); } catch {}
    if (hubHydratedRef.current && canvasPosts.length > 0) saveHubScopePatch('reddit', { canvasPosts });
  }, [canvasPosts]);
  useEffect(() => {
    try { localStorage.setItem('reddit_local_comments', JSON.stringify(localCommentsByPost)); } catch {}
    if (hubHydratedRef.current && Object.keys(localCommentsByPost).length > 0) saveHubScopePatch('reddit', { localCommentsByPost });
  }, [localCommentsByPost]);
  useEffect(() => {
    try { localStorage.setItem('reddit_votes', JSON.stringify(votes)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('reddit', { votes });
  }, [votes]);
  useEffect(() => {
    try { localStorage.setItem('reddit_comment_votes', JSON.stringify(commentVotes)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('reddit', { commentVotes });
  }, [commentVotes]);
  useEffect(() => {
    try { localStorage.setItem('reddit_live_chat', JSON.stringify(liveChatMessages.slice(-80))); } catch {}
    if (hubHydratedRef.current && liveChatMessages.length > 0) saveHubScopePatch('reddit', { liveChatMessages: liveChatMessages.slice(-80) });
  }, [liveChatMessages]);

  // Sync URL prop changes
  useEffect(() => {
    if (parsed.mode === 'post' && parsed.permalink) {
      setActivePermalink(parsed.permalink);
    } else if (parsed.mode === 'search' && parsed.query) {
      setSearchInput(parsed.query);
      setSubmittedSearch(parsed.query);
      setActiveUser('');
      setActivePermalink('');
    } else if (parsed.mode === 'user' && parsed.username) {
      setActiveUser(parsed.username);
      setSubmittedSearch('');
      setActivePermalink('');
    } else {
      setCurrentPath(parsed.path || '/r/popular');
    }
  }, [parsed]);

  const fetchFeedOrSearch = async (appendAfter?: string) => {
    if (appendAfter) setLoadingMore(true);
    else {
      setLoading(true);
      setErrorMsg('');
    }

    try {
      if (activeUser) {
        const res = await fetch(`/api/reddit/user?username=${encodeURIComponent(activeUser)}`);
        const data = await res.json();
        setPosts(Array.isArray(data.posts) ? data.posts : []);
        setUserAvatar(data.avatar || getFallbackAvatar(activeUser));
        setSubredditInfo(null);
        setMatchedSubreddits([]);
        onUpdateTabTitle?.(`u/${activeUser} · Reddit`);
      } else if (submittedSearch) {
        const subScope = scopeToSubreddit && currentPath.startsWith('/r/') && currentPath !== '/r/popular'
          ? currentPath.replace(/^\/r\//i, '')
          : '';
        const params = new URLSearchParams({
          q: submittedSearch,
          subreddit: subScope,
          sort: searchSort,
          t: searchTimeframe
        });
        if (appendAfter) params.set('after', appendAfter);
        const res = await fetch(`/api/reddit/search?${params.toString()}`);
        const data = await res.json();
        const incoming: RedditPostItem[] = Array.isArray(data.posts) ? data.posts : [];
        if (appendAfter) {
          setPosts(prev => {
            const seen = new Set(prev.map(p => p.id || p.permalink));
            const merged = [...prev];
            for (const p of incoming) {
              const k = p.id || p.permalink;
              if (!seen.has(k)) {
                seen.add(k);
                merged.push(p);
              }
            }
            return merged;
          });
        } else {
          setPosts(incoming);
          setMatchedSubreddits(Array.isArray(data.matchedSubreddits) ? data.matchedSubreddits : []);
        }
        setSubredditInfo(null);
        setNextAfter(typeof data.nextAfter === 'string' && data.nextAfter !== appendAfter ? data.nextAfter : '');
        onUpdateTabTitle?.(`${submittedSearch} · Busca Reddit`);
      } else {
        const params = new URLSearchParams({ path: currentPath, sort });
        if (sort === 'top') params.set('t', timeframe);
        if (appendAfter) params.set('after', appendAfter);
        const res = await fetch(`/api/reddit/feed?${params.toString()}`);
        const data = await res.json();
        if (!data?.success && !appendAfter) {
          setErrorMsg(data?.error || 'Não foi possível carregar este subreddit.');
        } else {
          const incoming: RedditPostItem[] = Array.isArray(data.posts) ? data.posts : [];
          setPosts(prev => {
            if (!appendAfter) return incoming;
            const seen = new Set(prev.map(p => p.id || p.permalink));
            return [...prev, ...incoming.filter(p => !seen.has(p.id || p.permalink))];
          });
          setSubredditInfo(data.subredditInfo || null);
          setNextAfter(data.nextAfter && data.nextAfter !== appendAfter ? data.nextAfter : '');
          setMatchedSubreddits([]);
          onUpdateTabTitle?.(`${currentPath.replace(/^\//, '')} · Reddit`);
        }
      }
    } catch {
      if (!appendAfter) setErrorMsg('Erro ao carregar o Reddit. Tente atualizar.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void fetchFeedOrSearch();
  }, [currentPath, sort, timeframe, submittedSearch, activeUser, searchSort, searchTimeframe, scopeToSubreddit]);

  useEffect(() => {
    const el = redditSentinelRef.current;
    if (!el || !nextAfter || activeUser || loading || loadingMore) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some(en => en.isIntersecting)) {
          void fetchFeedOrSearch(nextAfter);
        }
      },
      { rootMargin: '800px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [nextAfter, activeUser, loading, loadingMore, posts.length, submittedSearch, currentPath]);

  // Load Post + Rich Comments when activePermalink or commentSort changes
  useEffect(() => {
    if (!activePermalink) {
      setComments([]);
      setCommentsError('');
      return;
    }
    let cancelled = false;
    setCommentsLoading(true);
    setCommentsError('');
    setCollapsedComments({});
    fetch(`/api/reddit/post?permalink=${encodeURIComponent(activePermalink)}&sort=${encodeURIComponent(commentSort)}`)
      .then(r => r.json())
      .then(data => {
        if (cancelled) return;
        if (data?.success) {
          if (data.post) {
            setActivePostDetail(prev => ({
              ...(prev || ({} as RedditPostItem)),
              ...data.post,
              permalink: activePermalink
            }));
          }
          setComments(Array.isArray(data.comments) ? data.comments : []);
        } else {
          setCommentsError(data?.error || 'Não foi possível carregar os comentários deste post.');
        }
      })
      .catch(() => {
        if (!cancelled) setCommentsError('Falha de conexão ao buscar comentários. Tente novamente.');
      })
      .finally(() => {
        if (!cancelled) setCommentsLoading(false);
      });
    return () => { cancelled = true; };
  }, [activePermalink, commentSort, commentsReloadTick]);

  const openSubreddit = (subPath: string) => {
    const clean = subPath.startsWith('/r/') ? subPath : `/r/${subPath.replace(/^\/?r\//i, '')}`;
    setSubmittedSearch('');
    setSearchInput('');
    setActiveUser('');
    setActivePermalink('');
    setCurrentPath(clean);
    if (clean !== '/r/popular' && clean !== '/r/foryou') {
      trackBehavior({ platform: 'reddit', action: 'open', community: clean.replace(/^\/r\//i, ''), title: clean });
    }
  };

  const openUser = (username: string) => {
    const clean = username.replace(/^u\//i, '').trim();
    if (!clean || clean === '[deleted]') return;
    setActivePermalink('');
    setSubmittedSearch('');
    setActiveUser(clean);
  };

  const openPostThread = (post: RedditPostItem) => {
    setActivePostDetail(post);
    setActivePermalink(post.permalink || post.url);
    trackBehavior({
      platform: 'reddit',
      action: 'open',
      itemId: post.id,
      title: post.title,
      community: post.subreddit.replace(/^\/?r\//i, ''),
      creator: post.author
    });
  };

  const handleHidePost = (post: RedditPostItem) => {
    setHiddenPostIds(prev => ({ ...prev, [post.id]: true }));
    trackBehavior({
      platform: 'reddit',
      action: 'not_interested',
      itemId: post.id,
      title: post.title,
      community: post.subreddit.replace(/^\/?r\//i, '')
    });
    showToast('Post ocultado. O algoritmo vai evitar parecidos.');
  };

  const toggleLemmySearch = () => {
    const next = !showLemmy;
    setShowLemmy(next);
    if (next && submittedSearch.trim() && lemmyPosts.length === 0) {
      setLemmyLoading(true);
      fetch(`/api/fediverse/search?q=${encodeURIComponent(submittedSearch.trim())}`)
        .then(r => r.json())
        .then(d => setLemmyPosts(Array.isArray(d.lemmyPosts) ? d.lemmyPosts : []))
        .catch(() => setLemmyPosts([]))
        .finally(() => setLemmyLoading(false));
    }
  };

  const handleBookmarkPost = (p: RedditPostItem) => {
    const targetUrl = p.videoUrl || `https://www.reddit.com${p.permalink}`;
    onBookmarkVideo({
      isVideo: true,
      type: 'generic_video',
      title: `${p.subreddit ? p.subreddit + ': ' : ''}${p.title}`,
      url: targetUrl,
      thumbnailUrl: p.thumbnailUrl || p.imageUrl || p.gallery?.[0] || '',
      duration: p.isVideo ? 'VÍDEO' : 'POST',
      resolution: '1080p',
      channelOrAuthor: p.author || p.subreddit
    });
    trackBehavior({
      platform: 'reddit',
      action: 'save',
      itemId: p.id,
      title: p.title,
      community: p.subreddit.replace(/^\/?r\//i, '')
    });
    showToast('Salvo em Vídeos Favoritos!');
  };

  const handlePlayPostModal = (p: RedditPostItem) => {
    if (!p.videoUrl) {
      openPostThread(p);
      return;
    }
    onPlayVideoModal({
      id: p.id,
      title: p.title,
      url: p.videoUrl,
      thumbnailUrl: p.thumbnailUrl || p.imageUrl || '',
      duration: '1080p',
      resolution: 'HD',
      channelOrAuthor: p.subreddit || p.author,
      type: 'generic_video',
      bookmarkedAt: Date.now()
    } as any);
  };

  const handleBatchSave = () => {
    const picked = filteredPosts.filter(p => selectedPostIds[p.id]);
    if (picked.length === 0) return;
    if (onBookmarkVideosBatch) {
      onBookmarkVideosBatch(picked.map(p => ({
        url: p.videoUrl || `https://www.reddit.com${p.permalink}`,
        title: `${p.subreddit ? p.subreddit + ': ' : ''}${p.title}`,
        thumbnailUrl: p.thumbnailUrl || p.imageUrl || p.gallery?.[0] || '',
        duration: p.isVideo ? 'VÍDEO' : 'POST',
        channelOrAuthor: p.author || p.subreddit
      })));
    } else {
      picked.forEach(handleBookmarkPost);
    }
    showToast(`${picked.length} item(ns) salvos!`);
    setSelectedPostIds({});
    setSelectMode(false);
  };

  const toggleCanvasPost = (p: RedditPostItem) => {
    setCanvasPosts(prev => {
      const exists = prev.some(x => x.id === p.id);
      const next = exists ? prev.filter(x => x.id !== p.id) : [p, ...prev];
      if (hubHydratedRef.current) {
        saveHubScopePatch('reddit', { canvasPosts: next }, { explicitDelete: exists, immediate: true });
      }
      if (!exists) {
        trackBehavior({
          platform: 'reddit',
          action: 'save',
          itemId: p.id,
          title: p.title,
          community: p.subreddit.replace(/^\/?r\//i, '')
        });
      }
      showToast(exists ? 'Removido do Thread Canvas' : 'Salvo permanentemente no Thread Canvas!');
      return next;
    });
  };

  const filteredPosts = useMemo(() => {
    const visible = posts.filter(p => !hiddenPostIds[p.id]);
    if (mediaFilter === 'video') return visible.filter(p => p.isVideo || !!p.videoUrl);
    if (mediaFilter === 'image') return visible.filter(p => !p.isVideo && (!!p.imageUrl || (p.gallery && p.gallery.length > 0)));
    if (mediaFilter === 'text') return visible.filter(p => !p.isVideo && !p.imageUrl && (!p.gallery || p.gallery.length === 0));
    return visible;
  }, [posts, mediaFilter, hiddenPostIds]);

  const buildSmartTldr = (p: RedditPostItem) => {
    const base = p.selfText?.trim();
    if (base && base.length > 60) {
      const sentences = base.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');
      return sentences;
    }
    return `Discussão em ${p.subreddit || 'Reddit'} iniciada por ${p.author} com ${p.commentsCount || 'vários'} comentários e ${p.score} pontos de karma.`;
  };

  // Determine which nested comments should stay hidden because an ancestor was collapsed
  const visibleComments = useMemo(() => {
    const all = [...(localCommentsByPost[activePermalink] || []), ...comments];
    const out: Array<{ item: RedditCommentItem; hiddenChildrenCount: number }> = [];
    let collapsedDepth: number | null = null;
    for (let i = 0; i < all.length; i++) {
      const c = all[i];
      if (collapsedDepth !== null) {
        if (c.depth > collapsedDepth) continue;
        collapsedDepth = null;
      }
      let hiddenCount = 0;
      if (collapsedComments[c.id]) {
        collapsedDepth = c.depth;
        for (let j = i + 1; j < all.length && all[j].depth > c.depth; j++) hiddenCount++;
      }
      out.push({ item: c, hiddenChildrenCount: hiddenCount });
    }
    return out;
  }, [comments, localCommentsByPost, activePermalink, collapsedComments]);

  const renderPostCard = (post: RedditPostItem) => {
    const userVote = votes[post.id] || 0;
    const baseScore = parseScoreNum(post.score);
    const displayScore = baseScore + userVote;
    const isSelected = !!selectedPostIds[post.id];
    const inCanvas = canvasPosts.some(x => x.id === post.id);

    return (
      <article
        key={post.id}
        onClick={() => {
          if (selectMode) {
            setSelectedPostIds(prev => ({ ...prev, [post.id]: !prev[post.id] }));
          } else {
            openPostThread(post);
          }
        }}
        className={`omni-feed-card rounded-2xl bg-[#161922] border transition-colors cursor-pointer overflow-hidden ${
          isSelected ? 'border-[#FF4500] ring-1 ring-[#FF4500]/40 bg-[#FF4500]/[0.04]' : 'border-white/[0.08] hover:border-white/20'
        }`}
      >
        <div className="p-4">
          {/* Meta Header with Subreddit + Author Avatar ("fotinha") */}
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 min-w-0 flex-wrap text-xs">
              {selectMode && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedPostIds(prev => ({ ...prev, [post.id]: !prev[post.id] }));
                  }}
                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                    isSelected ? 'bg-[#FF4500] border-[#FF4500] text-white' : 'border-zinc-600 bg-zinc-900'
                  }`}
                >
                  {isSelected && <Check className="w-3 h-3" />}
                </button>
              )}

              <img
                src={post.authorAvatar || getFallbackAvatar(post.author)}
                alt={post.author}
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = getFallbackAvatar(post.author); }}
                className="w-6 h-6 rounded-full object-cover border border-white/15 shrink-0"
              />

              {post.subreddit && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); openSubreddit(post.subreddit); }}
                  className="font-bold text-zinc-100 hover:text-[#FF6533] hover:underline"
                >
                  {post.subreddit}
                </button>
              )}
              <span className="text-zinc-500">·</span>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); openUser(post.author); }}
                className="text-zinc-400 hover:text-zinc-200 hover:underline truncate"
              >
                {post.author}
              </button>
              {post.age && <span className="text-zinc-500">· {post.age}</span>}
            </div>

            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
              {post.videoUrl && (
                <button
                  type="button"
                  onClick={() => handlePlayPostModal(post)}
                  className="px-2 py-1 rounded-lg bg-[#FF4500]/15 hover:bg-[#FF4500]/25 text-[#FF7847] text-xs font-semibold flex items-center gap-1"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Player</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleBookmarkPost(post)}
                title="Salvar em Vídeos Favoritos"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-amber-400 hover:bg-white/5"
              >
                <Star className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Post Title */}
          <h3 className="text-base sm:text-[17px] font-bold text-white leading-snug">
            {post.title}
          </h3>

          {/* Smart TL;DR Drawer */}
          {(post.selfText && post.selfText.length > 60) && (
            <div className="mt-2" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setTldrOpen(prev => ({ ...prev, [post.id]: !prev[post.id] }))}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/20 text-[11px] font-semibold text-amber-300"
              >
                <Sparkles className="w-3 h-3" />
                <span>Smart TL;DR</span>
              </button>
              {tldrOpen[post.id] && (
                <div className="mt-2 p-2.5 rounded-xl bg-[#0F1117] border border-amber-500/25 text-xs text-zinc-300 leading-relaxed">
                  {buildSmartTldr(post)}
                </div>
              )}
            </div>
          )}

          {/* Media: Video, Gallery Carousel, or Single Image */}
          {post.videoUrl ? (
            <InlineRedditVideo
              src={post.videoUrl}
              fallbackSrc={post.fallbackVideoUrl}
              isHls={post.isHls}
              poster={post.thumbnailUrl}
            />
          ) : post.gallery && post.gallery.length > 1 ? (
            <GalleryCarousel
              images={post.gallery}
              onOpenLightbox={(imgs, i) => setLightboxState({ images: imgs, index: i, caption: `${post.subreddit} — ${post.title}` })}
            />
          ) : post.imageUrl ? (
            <div className="mt-2.5 rounded-xl overflow-hidden bg-zinc-950 border border-white/10" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxState({ images: [post.imageUrl!], index: 0, caption: `${post.subreddit} — ${post.title}` });
                }}
                title="Abrir foto em tela cheia com zoom"
                className="block w-full cursor-zoom-in"
              >
                <img
                  src={post.imageUrl}
                  alt={post.title}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[420px] object-contain mx-auto hover:brightness-105 transition"
                />
              </button>
            </div>
          ) : null}

          {/* Self Text Preview */}
          {post.selfText && (
            <p className="mt-2.5 text-sm text-zinc-300 leading-relaxed line-clamp-3 whitespace-pre-line">
              {post.selfText}
            </p>
          )}

          {/* Bottom Interactive Action Bar */}
          <div
            className="mt-3 pt-2.5 border-t border-white/[0.06] flex items-center justify-between gap-2 text-xs text-zinc-400 flex-wrap"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-xl bg-white/[0.05] border border-white/[0.08] overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    const next = votes[post.id] === 1 ? 0 : 1;
                    setVotes(prev => ({ ...prev, [post.id]: next }));
                    if (next === 1) {
                      trackBehavior({
                        platform: 'reddit',
                        action: 'upvote',
                        itemId: post.id,
                        title: post.title,
                        community: post.subreddit.replace(/^\/?r\//i, '')
                      });
                    }
                  }}
                  className={`p-1.5 transition-colors ${userVote === 1 ? 'text-[#FF4500] bg-[#FF4500]/15' : 'hover:text-[#FF4500]'}`}
                  title="Upvote"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <span className={`px-1.5 font-bold ${userVote === 1 ? 'text-[#FF4500]' : userVote === -1 ? 'text-indigo-400' : 'text-zinc-200'}`}>
                  {displayScore.toLocaleString('pt-BR')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const next = votes[post.id] === -1 ? 0 : -1;
                    setVotes(prev => ({ ...prev, [post.id]: next }));
                    if (next === -1) {
                      trackBehavior({
                        platform: 'reddit',
                        action: 'downvote',
                        itemId: post.id,
                        title: post.title,
                        community: post.subreddit.replace(/^\/?r\//i, '')
                      });
                    }
                  }}
                  className={`p-1.5 transition-colors ${userVote === -1 ? 'text-indigo-400 bg-indigo-500/15' : 'hover:text-indigo-400'}`}
                  title="Downvote"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => openPostThread(post)}
                className="px-2.5 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-200 font-medium flex items-center gap-1.5"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>{post.commentsCount || '0'} comentários</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => toggleCanvasPost(post)}
                className={`px-2.5 py-1.5 rounded-xl border font-medium flex items-center gap-1 transition-colors ${
                  inCanvas
                    ? 'bg-[#FF4500]/15 border-[#FF4500]/40 text-[#FF7847]'
                    : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-zinc-300'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Canvas</span>
              </button>

              <button
                type="button"
                onClick={() => handleHidePost(post)}
                className="p-1.5 rounded-xl bg-white/[0.04] hover:bg-rose-500/20 border border-white/[0.08] text-zinc-400 hover:text-rose-300"
                title="Ocultar / Menos disso"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const full = `https://www.reddit.com${post.permalink}`;
                  try { navigator.clipboard?.writeText(full); } catch {}
                  onBookmarkLink?.(full, post.title);
                  showToast('Link copiado e salvo!');
                }}
                className="p-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-300"
                title="Compartilhar e favoritar link"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  };

  const selectedCount = Object.values(selectedPostIds).filter(Boolean).length;

  return (
    <div className="w-full h-full bg-[#0F1117] text-zinc-100 flex flex-col overflow-hidden select-text">
      {/* Top Sticky Header */}
      <header className="shrink-0 h-14 px-3 sm:px-5 border-b border-white/[0.08] bg-[#0F1117] flex items-center justify-between gap-3 z-20">
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => openSubreddit('/r/popular')}
            className="w-9 h-9 rounded-xl bg-[#FF4500] hover:bg-[#FF571A] text-white flex items-center justify-center shadow-lg shadow-[#FF4500]/25"
            title="Reddit Conversations Início"
          >
            <Flame className="w-5 h-5" />
          </button>
          <div className="hidden sm:flex flex-col leading-tight">
            <span className="text-sm font-bold text-white">Reddit · Conversations</span>
            <span className="text-[11px] text-zinc-400">Comunidades & Threads HD</span>
          </div>
        </div>

        {/* Search Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = searchInput.trim();
            if (!q) {
              setSubmittedSearch('');
              return;
            }
            if (/^r\/[a-zA-Z0-9_]+$/i.test(q)) {
              openSubreddit(`/${q}`);
              return;
            }
            if (/^u\/[a-zA-Z0-9_-]+$/i.test(q)) {
              openUser(q.slice(2));
              return;
            }
            setActiveUser('');
            setActivePermalink('');
            setMediaFilter('all');
            setScopeToSubreddit(false);
            setSubmittedSearch(q);
            setLemmyPosts([]);
            trackBehavior({ platform: 'reddit', action: 'search', query: q });
            if (showLemmy) {
              setLemmyLoading(true);
              fetch(`/api/fediverse/search?q=${encodeURIComponent(q)}`)
                .then(r => r.json())
                .then(d => setLemmyPosts(Array.isArray(d.lemmyPosts) ? d.lemmyPosts : []))
                .catch(() => setLemmyPosts([]))
                .finally(() => setLemmyLoading(false));
            }
          }}
          className="flex-1 max-w-xl relative"
        >
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Buscar discussões, r/comunidades ou u/usuários..."
            className="w-full h-9 pl-10 pr-9 rounded-full bg-[#161922] border border-white/10 focus:border-[#FF4500]/70 focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-500"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => { setSearchInput(''); setSubmittedSearch(''); }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </form>

        {/* Right Toolbar */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSelectMode(v => !v)}
            className={`h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors ${
              selectMode
                ? 'bg-[#FF4500] text-white border-[#FF4500]'
                : 'bg-white/[0.05] hover:bg-white/[0.1] text-zinc-200 border-white/10'
            }`}
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Selecionar</span>
          </button>

          <button
            type="button"
            onClick={() => fetchFeedOrSearch()}
            className="h-8 w-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center justify-center text-zinc-300"
            title="Atualizar"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#FF4500]' : ''}`} />
          </button>

          {onOpenRawWeb && (
            <button
              type="button"
              onClick={onOpenRawWeb}
              className="hidden sm:flex h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 items-center gap-1.5 text-xs text-zinc-300"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Web</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenRealBrowser}
            className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center gap-1.5 text-xs text-zinc-300"
          >
            <Film className="w-3.5 h-3.5 text-[#FF6533]" />
            <span className="hidden lg:inline">Real</span>
          </button>
        </div>
      </header>

      {/* Mobile Subreddit Strip */}
      <div className="lg:hidden shrink-0 flex items-center gap-1.5 px-3 py-2 border-b border-white/[0.08] bg-[#12151D] overflow-x-auto no-scrollbar">
        {SUBREDDIT_CHIPS.map(sub => (
          <button
            key={sub.id}
            type="button"
            onClick={() => openSubreddit(sub.id)}
            className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium ${
              currentPath.toLowerCase() === sub.id && !submittedSearch && !activeUser
                ? 'bg-[#FF4500] text-white'
                : 'bg-white/[0.05] text-zinc-300'
            }`}
          >
            {sub.label}
          </button>
        ))}
      </div>

      {/* 3-Column Body */}
      <div className="flex-1 min-h-0 flex justify-center overflow-hidden">
        <div className="w-full max-w-[1400px] flex min-h-0">
          {/* LEFT RAIL: Spaces & Comunidades */}
          <aside className="hidden lg:flex flex-col w-[240px] shrink-0 border-r border-white/[0.08] p-3.5 overflow-y-auto gap-5">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 px-2 mb-2">
                Spaces & Comunidades
              </div>
              <div className="space-y-1">
                {SUBREDDIT_CHIPS.map(sub => {
                  const active = currentPath.toLowerCase() === sub.id && !submittedSearch && !activeUser && !activePermalink;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => openSubreddit(sub.id)}
                      className={`w-full px-3 py-2 rounded-xl text-left text-sm font-medium flex items-center justify-between transition-colors ${
                        active ? 'bg-[#FF4500]/15 text-[#FF7847] font-semibold border border-[#FF4500]/30' : 'text-zinc-300 hover:bg-white/[0.05]'
                      }`}
                    >
                      <span>{sub.label}</span>
                      <span className="text-[11px] text-zinc-500">{sub.id.replace('/', '')}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Subreddits */}
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 px-2 mb-2">
                Suas Comunidades
              </div>
              <div className="space-y-1 mb-2">
                {customSubs.map(sub => (
                  <div key={sub} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openSubreddit(sub)}
                      className={`flex-1 px-3 py-1.5 rounded-xl text-left text-xs font-medium truncate ${
                        currentPath.toLowerCase() === sub.toLowerCase()
                          ? 'bg-[#FF4500]/15 text-[#FF7847]'
                          : 'text-zinc-300 hover:bg-white/[0.05]'
                      }`}
                    >
                      {sub.replace(/^\//, '')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomSubs(prev => {
                          const next = prev.filter(s => s !== sub);
                          saveHubScopePatch('reddit', { customSubs: next }, { explicitDelete: true, immediate: true });
                          return next;
                        });
                      }}
                      className="p-1 text-zinc-500 hover:text-rose-400"
                      title="Remover"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newSubInput.trim().replace(/^\/?r\//i, '').replace(/[^a-zA-Z0-9_]/g, '');
                  if (!clean) return;
                  const path = `/r/${clean}`;
                  if (!customSubs.includes(path)) setCustomSubs(prev => [...prev, path]);
                  setNewSubInput('');
                  openSubreddit(path);
                }}
                className="flex gap-1.5"
              >
                <input
                  type="text"
                  value={newSubInput}
                  onChange={(e) => setNewSubInput(e.target.value)}
                  placeholder="Adicionar r/..."
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#161922] border border-white/10 text-xs text-white focus:outline-none focus:border-[#FF4500]"
                />
                <button
                  type="submit"
                  className="h-8 w-8 rounded-lg bg-white/10 hover:bg-[#FF4500] text-white flex items-center justify-center shrink-0"
                  title="Adicionar subreddit"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>

            {/* Live Rooms */}
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 px-2 mb-2 flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-emerald-400" />
                <span>Salas Ao Vivo</span>
              </div>
              <div className="space-y-1.5">
                {LIVE_DISCUSSIONS.map(room => (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => setLiveRoom(room)}
                    className="w-full p-2.5 rounded-xl bg-[#161922] hover:bg-[#1C202B] border border-white/[0.08] text-left transition-colors"
                  >
                    <div className="text-xs font-semibold text-white truncate">{room.title}</div>
                    <div className="text-[11px] text-emerald-400 mt-0.5">{room.online}</div>
                  </button>
                ))}
              </div>
            </div>
          </aside>

          {/* CENTER COLUMN: POST DETAIL VIEW OR MAIN FEED */}
          <main className="omni-scroll flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 space-y-4">
            {activePermalink && activePostDetail ? (
              /* RICH POST + COMMENTS VIEW WITH AVATARS ("FOTINHA"), FLAIRS, AWARDS & COLLAPSIBLE THREADS */
              <div className="max-w-3xl mx-auto space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => { setActivePermalink(''); setActivePostDetail(null); }}
                    className="px-3 py-1.5 rounded-xl bg-[#161922] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Voltar para {currentPath.replace(/^\//, '')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBookmarkPost(activePostDetail)}
                    className="px-3 py-1.5 rounded-xl bg-[#FF4500]/15 hover:bg-[#FF4500]/25 border border-[#FF4500]/30 text-xs font-semibold text-[#FF7847] flex items-center gap-1.5"
                  >
                    <Star className="w-3.5 h-3.5" />
                    <span>Favoritar</span>
                  </button>
                </div>

                {/* Full Post Content Card */}
                <div className="rounded-2xl bg-[#161922] border border-white/[0.1] p-4 sm:p-5 space-y-3">
                  <div className="flex items-center gap-2.5 text-xs">
                    <img
                      src={activePostDetail.authorAvatar || getFallbackAvatar(activePostDetail.author)}
                      alt={activePostDetail.author}
                      onError={(e) => { (e.currentTarget as HTMLImageElement).src = getFallbackAvatar(activePostDetail.author); }}
                      className="w-7 h-7 rounded-full object-cover border border-white/15"
                    />
                    <button
                      type="button"
                      onClick={() => openSubreddit(activePostDetail.subreddit || '/r/popular')}
                      className="font-bold text-zinc-100 hover:text-[#FF6533]"
                    >
                      {activePostDetail.subreddit}
                    </button>
                    <span className="text-zinc-500">·</span>
                    <button
                      type="button"
                      onClick={() => openUser(activePostDetail.author)}
                      className="text-zinc-400 hover:underline"
                    >
                      {activePostDetail.author}
                    </button>
                    {activePostDetail.age && <span className="text-zinc-500">· {activePostDetail.age}</span>}
                  </div>

                  <h1 className="text-lg sm:text-xl font-bold text-white leading-snug">
                    {activePostDetail.title}
                  </h1>

                  {activePostDetail.videoUrl ? (
                    <InlineRedditVideo
                      src={activePostDetail.videoUrl}
                      fallbackSrc={activePostDetail.fallbackVideoUrl}
                      isHls={activePostDetail.isHls}
                      poster={activePostDetail.thumbnailUrl}
                    />
                  ) : activePostDetail.gallery && activePostDetail.gallery.length > 1 ? (
                    <GalleryCarousel
                      images={activePostDetail.gallery}
                      onOpenLightbox={(imgs, i) => setLightboxState({ images: imgs, index: i, caption: activePostDetail.title })}
                    />
                  ) : activePostDetail.imageUrl ? (
                    <button
                      type="button"
                      onClick={() => setLightboxState({ images: [activePostDetail.imageUrl!], index: 0, caption: activePostDetail.title })}
                      title="Abrir imagem em tela cheia com zoom"
                      className="block w-full cursor-zoom-in rounded-xl overflow-hidden bg-black border border-white/10"
                    >
                      <img
                        src={activePostDetail.imageUrl}
                        alt={activePostDetail.title}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-[480px] object-contain mx-auto hover:brightness-105 transition"
                      />
                    </button>
                  ) : null}

                  {activePostDetail.selfText && (
                    <div className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap pt-1">
                      {activePostDetail.selfText}
                    </div>
                  )}
                </div>

                {/* New Comment Composer */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newCommentDraft.trim()) return;
                    const created: RedditCommentItem = {
                      id: `local-c-${Date.now()}`,
                      author: 'u/você',
                      authorAvatar: getFallbackAvatar('você'),
                      authorFlair: 'Comunidade',
                      score: '1',
                      scoreNum: 1,
                      age: 'agora',
                      body: newCommentDraft.trim(),
                      depth: 0
                    };
                    setLocalCommentsByPost(prev => ({
                      ...prev,
                      [activePermalink]: [created, ...(prev[activePermalink] || [])]
                    }));
                    setNewCommentDraft('');
                    showToast('Comentário publicado na thread!');
                  }}
                  className="rounded-2xl bg-[#161922] border border-white/[0.08] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    <img src={getFallbackAvatar('você')} alt="Você" className="w-6 h-6 rounded-full" />
                    <span>Comentar como <strong className="text-zinc-200">u/você</strong></span>
                  </div>
                  <textarea
                    rows={2}
                    value={newCommentDraft}
                    onChange={(e) => setNewCommentDraft(e.target.value)}
                    placeholder="Participe da conversa..."
                    className="w-full rounded-xl bg-[#0F1117] border border-white/10 p-3 text-sm text-white placeholder:text-zinc-500 resize-none focus:outline-none focus:border-[#FF4500]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={!newCommentDraft.trim()}
                      className="px-4 py-1.5 rounded-xl bg-[#FF4500] hover:bg-[#FF571A] disabled:opacity-40 text-white text-xs font-bold"
                    >
                      Comentar
                    </button>
                  </div>
                </form>

                {/* Comment Sort Toolbar */}
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Comentários ({visibleComments.length})
                  </div>
                  <div className="flex items-center gap-1 bg-[#161922] p-1 rounded-xl border border-white/[0.08] text-xs">
                    {[
                      { id: 'confidence', label: 'Melhores' },
                      { id: 'top', label: 'Top' },
                      { id: 'new', label: 'Novos' },
                      { id: 'controversial', label: 'Polêmicos' }
                    ].map(cs => (
                      <button
                        key={cs.id}
                        type="button"
                        onClick={() => setCommentSort(cs.id as any)}
                        className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                          commentSort === cs.id ? 'bg-[#FF4500] text-white' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {cs.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Rich Comments List */}
                <div className="rounded-2xl bg-[#161922] border border-white/[0.08] p-3 sm:p-4 space-y-3">
                  {commentsError && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3">
                      <span className="text-xs text-rose-200">{commentsError}</span>
                      <button
                        type="button"
                        onClick={() => setCommentsReloadTick(t => t + 1)}
                        className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-rose-100 shrink-0"
                      >
                        Tentar novamente
                      </button>
                    </div>
                  )}
                  {commentsLoading && visibleComments.length === 0 ? (
                    <div className="py-12 flex flex-col items-center justify-center gap-2 text-zinc-400">
                      <Loader2 className="w-6 h-6 animate-spin text-[#FF4500]" />
                      <span className="text-xs">Carregando comentários e avatares...</span>
                    </div>
                  ) : visibleComments.length === 0 ? (
                    <div className="py-10 text-center text-xs text-zinc-400 space-y-2">
                      <p>Nenhum comentário encontrado para este post ainda.</p>
                      <button
                        type="button"
                        onClick={() => setCommentsReloadTick(t => t + 1)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-zinc-200 text-xs"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Tentar carregar novamente
                      </button>
                    </div>
                  ) : (
                    visibleComments.map(({ item: c, hiddenChildrenCount }) => {
                      const isCollapsed = !!collapsedComments[c.id];
                      const upvoted = !!commentVotes[c.id];
                      const cScore = (c.scoreNum ?? parseScoreNum(c.score)) + (upvoted ? 1 : 0);
                      const indentPx = Math.min(5, c.depth) * 18;

                      return (
                        <div
                          key={c.id}
                          style={{ marginLeft: `${indentPx}px` }}
                          className={`relative pl-3.5 border-l-2 transition-colors ${
                            c.depth === 0
                              ? 'border-white/15'
                              : c.depth === 1
                                ? 'border-sky-500/35'
                                : c.depth === 2
                                  ? 'border-emerald-500/35'
                                  : 'border-amber-500/35'
                          }`}
                        >
                          {/* Clickable Thread Bar for Collapse */}
                          <button
                            type="button"
                            onClick={() => setCollapsedComments(prev => ({ ...prev, [c.id]: !prev[c.id] }))}
                            title={isCollapsed ? 'Expandir ramo' : 'Recolher ramo'}
                            className="absolute -left-[6px] top-0 bottom-0 w-3 cursor-pointer hover:bg-[#FF4500]/30 rounded"
                          />

                          {/* Comment Header with Fotinha / Avatar + Badges + Flair + Awards */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap text-xs">
                              <img
                                src={c.authorAvatar || getFallbackAvatar(c.author)}
                                alt={c.author}
                                onError={(e) => { (e.currentTarget as HTMLImageElement).src = getFallbackAvatar(c.author); }}
                                className="w-6 h-6 rounded-full object-cover border border-white/15 shrink-0"
                              />
                              <button
                                type="button"
                                onClick={() => openUser(c.author)}
                                className="font-bold text-zinc-100 hover:text-[#FF7847] hover:underline"
                              >
                                {c.author}
                              </button>

                              {c.distinguished && (
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  c.distinguished.toLowerCase() === 'moderator'
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                    : 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                                }`}>
                                  {c.distinguished.toLowerCase() === 'moderator' ? 'MOD' : 'OP'}
                                </span>
                              )}

                              {c.authorFlair && (
                                <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 text-[10px] text-zinc-300 max-w-[160px] truncate">
                                  {c.authorFlair}
                                </span>
                              )}

                              {c.awardsCount && c.awardsCount > 0 ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                                  <Award className="w-3 h-3" />
                                  <span>{c.awardsCount}</span>
                                </span>
                              ) : null}

                              <span className="text-zinc-500">· {c.age}</span>
                            </div>

                            <button
                              type="button"
                              onClick={() => setCollapsedComments(prev => ({ ...prev, [c.id]: !prev[c.id] }))}
                              className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10 text-[11px] flex items-center gap-1"
                            >
                              {isCollapsed ? (
                                <>
                                  <ChevronDown className="w-3.5 h-3.5" />
                                  <span>+{hiddenChildrenCount + 1}</span>
                                </>
                              ) : (
                                <ChevronUp className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>

                          {/* Comment Body + Embedded Comment Images/GIFs */}
                          {!isCollapsed && (
                            <div className="mt-1.5 pl-8 space-y-2">
                              <p className="text-[13.5px] text-zinc-200 leading-relaxed whitespace-pre-wrap break-words">
                                {c.body}
                              </p>

                              {c.commentImages && c.commentImages.length > 0 && (
                                <div className="flex flex-wrap gap-2">
                                  {c.commentImages.map((imgUrl, idx) => (
                                    <button
                                      key={idx}
                                      type="button"
                                      onClick={() => setLightboxState({ images: c.commentImages!, index: idx, caption: `Comentário de ${c.author}` })}
                                      title="Abrir imagem em tela cheia com zoom"
                                      className="cursor-zoom-in rounded-xl overflow-hidden border border-white/10 bg-black"
                                    >
                                      <img
                                        src={imgUrl}
                                        alt="Mídia do comentário"
                                        loading="lazy"
                                        referrerPolicy="no-referrer"
                                        className="max-h-52 object-contain hover:brightness-105 transition"
                                      />
                                    </button>
                                  ))}
                                </div>
                              )}

                              <div className="flex items-center gap-3 text-xs text-zinc-400">
                                <button
                                  type="button"
                                  onClick={() => setCommentVotes(prev => ({ ...prev, [c.id]: !prev[c.id] }))}
                                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-white/5 ${
                                    upvoted ? 'text-[#FF4500] font-semibold' : 'hover:text-[#FF4500]'
                                  }`}
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                  <span>{cScore}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setReplyingToId(replyingToId === c.id ? null : c.id)}
                                  className="hover:text-white flex items-center gap-1"
                                >
                                  <MessageSquare className="w-3 h-3" />
                                  <span>Responder</span>
                                </button>
                              </div>

                              {replyingToId === c.id && (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    if (!replyDraft.trim()) return;
                                    const newR: RedditCommentItem = {
                                      id: `local-r-${Date.now()}`,
                                      author: 'u/você',
                                      authorAvatar: getFallbackAvatar('você'),
                                      score: '1',
                                      scoreNum: 1,
                                      age: 'agora',
                                      body: replyDraft.trim(),
                                      depth: Math.min(5, c.depth + 1)
                                    };
                                    setComments(prev => {
                                      const i = prev.findIndex(x => x.id === c.id);
                                      if (i === -1) return [newR, ...prev];
                                      return [...prev.slice(0, i + 1), newR, ...prev.slice(i + 1)];
                                    });
                                    setReplyDraft('');
                                    setReplyingToId(null);
                                  }}
                                  className="flex items-center gap-2 pt-1"
                                >
                                  <input
                                    type="text"
                                    value={replyDraft}
                                    onChange={(e) => setReplyDraft(e.target.value)}
                                    placeholder={`Responder a ${c.author}...`}
                                    className="flex-1 h-8 px-3 rounded-lg bg-[#0F1117] border border-white/10 text-xs text-white focus:outline-none focus:border-[#FF4500]"
                                  />
                                  <button
                                    type="submit"
                                    className="h-8 px-3 rounded-lg bg-[#FF4500] text-white text-xs font-bold"
                                  >
                                    Enviar
                                  </button>
                                </form>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              /* FEED / SEARCH / USER PROFILE VIEW */
              <div className="max-w-3xl mx-auto space-y-3.5">
                {/* Subreddit or User or Search Banner */}
                {activeUser ? (
                  <div className="p-4 rounded-2xl bg-[#161922] border border-white/[0.08] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <img src={userAvatar || getFallbackAvatar(activeUser)} alt={activeUser} className="w-12 h-12 rounded-full border border-white/15" />
                      <div>
                        <h2 className="text-base font-bold text-white">u/{activeUser}</h2>
                        <p className="text-xs text-zinc-400">Histórico público de publicações</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveUser('')}
                      className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-white"
                    >
                      Voltar ao Feed
                    </button>
                  </div>
                ) : submittedSearch ? (
                  <div className="space-y-3">
                    <div className="p-3.5 rounded-2xl bg-[#161922] border border-white/[0.08] space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => { setSubmittedSearch(''); setSearchInput(''); setScopeToSubreddit(false); }}
                            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300"
                          >
                            <ArrowLeft className="w-4 h-4" />
                          </button>
                          <div className="truncate">
                            <span className="text-sm font-bold text-white">
                              Resultados para "{submittedSearch}"
                              {scopeToSubreddit && currentPath !== '/r/popular' ? ` em ${currentPath.replace(/^\//, '')}` : ''}
                            </span>
                          </div>
                        </div>
                        <span className="text-xs text-zinc-400 shrink-0">{filteredPosts.length} posts</span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {(
                          [
                            ['relevance', 'Relevância'],
                            ['new', 'Recentes'],
                            ['top', 'Top'],
                            ['comments', 'Comentados']
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setSearchSort(id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                              searchSort === id
                                ? 'bg-[#FF4500] text-white border-[#FF4500]'
                                : 'bg-white/[0.04] hover:bg-white/[0.1] text-zinc-300 border-white/10'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                        <select
                          value={searchTimeframe}
                          onChange={(e) => setSearchTimeframe(e.target.value as any)}
                          className="h-6 px-2 rounded-lg bg-[#0F1219] border border-white/10 text-[11px] text-zinc-200 focus:outline-none"
                        >
                          <option value="all">Todo tempo</option>
                          <option value="day">Hoje</option>
                          <option value="week">Semana</option>
                          <option value="month">Mês</option>
                          <option value="year">Ano</option>
                        </select>
                        {(
                          [
                            ['all', 'Tudo'],
                            ['video', 'Vídeos'],
                            ['image', 'Fotos'],
                            ['text', 'Texto']
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={`mf-${id}`}
                            type="button"
                            onClick={() => setMediaFilter(id)}
                            className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                              mediaFilter === id
                                ? 'bg-white/20 text-white border-white/30'
                                : 'bg-transparent hover:bg-white/[0.06] text-zinc-400 border-white/10'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                        {currentPath.startsWith('/r/') && currentPath !== '/r/popular' && (
                          <button
                            type="button"
                            onClick={() => setScopeToSubreddit(v => !v)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                              scopeToSubreddit
                                ? 'bg-sky-500/25 text-sky-200 border-sky-400/40'
                                : 'bg-white/[0.04] hover:bg-white/[0.1] text-zinc-300 border-white/10'
                            }`}
                          >
                            Só em {currentPath.replace(/^\//, '')}
                          </button>
                        )}
                      </div>
                    </div>

                    {matchedSubreddits.length > 0 && (
                      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                        {matchedSubreddits.map(ms => (
                          <button
                            key={ms.name}
                            type="button"
                            onClick={() => openSubreddit(`/${ms.name}`)}
                            className="shrink-0 px-3 py-2 rounded-xl bg-[#161922] hover:bg-[#1E2330] border border-white/[0.08] flex items-center gap-2 text-left"
                          >
                            {ms.iconUrl ? (
                              <img src={ms.iconUrl} alt={ms.name} className="w-6 h-6 rounded-full object-cover" />
                            ) : (
                              <div className="w-6 h-6 rounded-full bg-[#FF4500] text-white text-xs font-bold flex items-center justify-center">r/</div>
                            )}
                            <div>
                              <div className="text-xs font-bold text-white">{ms.name}</div>
                              {ms.subscribers && <div className="text-[10px] text-zinc-400">{ms.subscribers}</div>}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-gradient-to-r from-[#1A1D28] to-[#161922] border border-white/[0.08] flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      {subredditInfo?.iconUrl ? (
                        <img src={subredditInfo.iconUrl} alt="" className="w-11 h-11 rounded-xl object-cover border border-white/10 shrink-0" />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-[#FF4500]/20 border border-[#FF4500]/30 text-[#FF6533] font-black text-lg flex items-center justify-center shrink-0">
                          r/
                        </div>
                      )}
                      <div className="min-w-0">
                        <h2 className="text-base font-bold text-white truncate">
                          {subredditInfo?.title || currentPath.replace(/^\//, '')}
                        </h2>
                        <p className="text-xs text-zinc-400 truncate">
                          {subredditInfo?.subscribers || subredditInfo?.description || 'Feed em tempo real sem necessidade de conta'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Sort + Media Filter Bar */}
                {!activeUser && (
                  <div className="flex items-center justify-between gap-2 flex-wrap bg-[#161922] p-2 rounded-2xl border border-white/[0.08]">
                    {!submittedSearch && (
                      <div className="flex items-center gap-1">
                        {SORT_TABS.map(s => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setSort(s.id)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                              sort === s.id ? 'bg-[#FF4500] text-white' : 'text-zinc-400 hover:text-white hover:bg-white/5'
                            }`}
                          >
                            {s.label}
                          </button>
                        ))}
                        {sort === 'top' && (
                          <select
                            value={timeframe}
                            onChange={(e) => setTimeframe(e.target.value as any)}
                            className="ml-1 h-7 px-2 rounded-lg bg-[#0F1117] border border-white/10 text-xs text-zinc-200 focus:outline-none"
                          >
                            {TIMEFRAMES.map(tf => (
                              <option key={tf.id} value={tf.id}>{tf.label}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1 text-xs">
                      {[
                        { id: 'all', label: 'Tudo' },
                        { id: 'video', label: 'Vídeos' },
                        { id: 'image', label: 'Imagens' },
                        { id: 'text', label: 'Texto' }
                      ].map(mf => (
                        <button
                          key={mf.id}
                          type="button"
                          onClick={() => setMediaFilter(mf.id as any)}
                          className={`px-2.5 py-1.5 rounded-xl font-medium transition-colors ${
                            mediaFilter === mf.id ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {mf.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Posts Feed */}
                {loading && filteredPosts.length === 0 ? (
                  <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
                    <Loader2 className="w-7 h-7 animate-spin text-[#FF4500]" />
                    <span className="text-sm">Carregando discussões e mídias...</span>
                  </div>
                ) : errorMsg ? (
                  <div className="py-12 px-6 text-center space-y-3 rounded-2xl bg-[#161922] border border-white/[0.08]">
                    <p className="text-sm text-zinc-400">{errorMsg}</p>
                    <button
                      type="button"
                      onClick={() => fetchFeedOrSearch()}
                      className="px-4 py-2 rounded-xl bg-[#FF4500] text-white text-xs font-bold"
                    >
                      Tentar novamente
                    </button>
                  </div>
                ) : filteredPosts.length === 0 ? (
                  <div className="py-14 text-center text-sm text-zinc-400 rounded-2xl bg-[#161922] border border-white/[0.08]">
                    Nenhuma publicação encontrada neste filtro.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredPosts.map(renderPostCard)}
                    <div ref={redditSentinelRef} className="h-2" />
                    {nextAfter && !activeUser && (
                      <button
                        type="button"
                        disabled={loadingMore}
                        onClick={() => fetchFeedOrSearch(nextAfter)}
                        className="w-full py-3 rounded-2xl bg-[#161922] hover:bg-[#1D212D] border border-white/10 text-xs font-bold text-zinc-200 flex items-center justify-center gap-2"
                      >
                        {loadingMore ? <Loader2 className="w-4 h-4 animate-spin text-[#FF4500]" /> : null}
                        <span>{loadingMore ? 'Carregando mais posts...' : 'Carregar mais publicações'}</span>
                      </button>
                    )}

                    {submittedSearch.trim() && (
                      <div className="pt-2 space-y-3">
                        <button
                          type="button"
                          onClick={toggleLemmySearch}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-2 ${
                            showLemmy
                              ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                              : 'bg-[#161922] hover:bg-[#1D212D] border-white/10 text-zinc-300'
                          }`}
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>{showLemmy ? 'Ocultar Comunidades Abertas (Lemmy)' : 'Buscar também em Comunidades Abertas (Lemmy)'}</span>
                        </button>

                        {showLemmy && (
                          <div className="space-y-2">
                            {lemmyLoading ? (
                              <div className="py-4 flex items-center gap-2 text-xs text-zinc-400">
                                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                                <span>Consultando Lemmy (Fediverso)...</span>
                              </div>
                            ) : lemmyPosts.length === 0 ? (
                              <p className="text-xs text-zinc-500">Nenhum tópico público no Lemmy para "{submittedSearch}".</p>
                            ) : (
                              lemmyPosts.map(lp => (
                                <a
                                  key={lp.id}
                                  href={lp.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="block p-3.5 rounded-2xl bg-[#161922] border border-emerald-500/20 hover:border-emerald-400/40 transition-colors space-y-1"
                                >
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-semibold text-emerald-300 truncate">{lp.community} · u/{lp.author}</span>
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 text-[10px] font-bold shrink-0">
                                      Lemmy
                                    </span>
                                  </div>
                                  <div className="text-sm font-bold text-white line-clamp-2">{lp.title}</div>
                                  {lp.body && <p className="text-xs text-zinc-400 line-clamp-2">{lp.body}</p>}
                                  <div className="text-[11px] text-zinc-500">
                                    {lp.score} pts · {lp.commentsCount} comentários
                                  </div>
                                </a>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </main>

          {/* RIGHT RAIL: Thread Canvas + Trending Dialogues */}
          <aside className="hidden xl:flex flex-col w-[320px] shrink-0 border-l border-white/[0.08] p-4 overflow-y-auto gap-4">
            {/* Thread Canvas Saved Discussions */}
            <div className="p-3.5 rounded-2xl bg-[#161922] border border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#FF4500]" />
                  <span>Thread Canvas ({canvasPosts.length})</span>
                </h3>
                {canvasPosts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCanvasPosts([]);
                      saveHubScopePatch('reddit', { canvasPosts: [] }, { explicitDelete: true, immediate: true });
                      showToast('Thread Canvas limpo.');
                    }}
                    className="text-[11px] text-zinc-500 hover:text-rose-400"
                  >
                    Limpar
                  </button>
                )}
              </div>
              {canvasPosts.length === 0 ? (
                <p className="text-xs text-zinc-500 leading-relaxed">
                  Fixe posts interessantes com o botão Canvas para compará-los ou ler mais tarde.
                </p>
              ) : (
                <div className="space-y-2">
                  {canvasPosts.slice(0, 6).map(cp => (
                    <button
                      key={cp.id}
                      type="button"
                      onClick={() => openPostThread(cp)}
                      className="w-full p-2.5 rounded-xl bg-[#0F1117] hover:bg-white/[0.04] border border-white/[0.06] text-left transition-colors"
                    >
                      <div className="text-[10px] font-bold text-[#FF7847]">{cp.subreddit}</div>
                      <div className="text-xs font-medium text-zinc-200 line-clamp-2 mt-0.5">{cp.title}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Trending Dialogues */}
            <div className="p-3.5 rounded-2xl bg-[#161922] border border-white/[0.08] space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#FF4500]" />
                <span>Discussões em Destaque</span>
              </h3>
              <div className="space-y-2">
                {posts.slice(0, 5).map(tp => (
                  <button
                    key={tp.id}
                    type="button"
                    onClick={() => openPostThread(tp)}
                    className="w-full p-2 rounded-xl hover:bg-white/[0.04] text-left transition-colors"
                  >
                    <div className="text-xs font-semibold text-zinc-100 line-clamp-2">{tp.title}</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      {tp.subreddit} · {tp.commentsCount || '0'} comentários
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#161922] border border-white/[0.08] text-xs text-zinc-400 flex items-start gap-2">
              <Shield className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>Avatares, flairs e threads completos carregados sem pop-ups ou necessidade de login.</span>
            </div>
          </aside>
        </div>
      </div>

      {/* Batch Select Floating Bar */}
      {selectMode && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-2xl bg-[#181C26] border border-[#FF4500]/40 shadow-2xl flex items-center gap-3">
          <span className="text-xs font-semibold text-white">{selectedCount} selecionado(s)</span>
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={handleBatchSave}
            className="px-3.5 py-1.5 rounded-xl bg-[#FF4500] hover:bg-[#FF571A] disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <Star className="w-3.5 h-3.5 fill-current" />
            <span>Salvar Favoritos</span>
          </button>
          <button
            type="button"
            onClick={() => { setSelectMode(false); setSelectedPostIds({}); }}
            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs text-zinc-200"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Interactive Live Room Modal */}
      {liveRoom && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLiveRoom(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#141720] border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 animate-pulse" />
                  <span>{liveRoom.online}</span>
                </div>
                <h3 className="text-sm font-bold text-white">{liveRoom.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setLiveRoom(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 p-4 space-y-2.5 overflow-y-auto">
              {liveChatMessages.map((m, i) => (
                <div key={i} className="p-2.5 rounded-xl bg-[#1B1F2B] border border-white/[0.06] text-xs">
                  <div className="flex items-center justify-between text-zinc-400 mb-1">
                    <span className="font-bold text-[#FF7847]">{m.author}</span>
                    <span>{m.time}</span>
                  </div>
                  <p className="text-zinc-200">{m.text}</p>
                </div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!liveChatInput.trim()) return;
                setLiveChatMessages(prev => [...prev, { author: 'u/você', text: liveChatInput.trim(), time: 'Agora' }]);
                setLiveChatInput('');
              }}
              className="p-3 border-t border-white/[0.08] flex gap-2"
            >
              <input
                type="text"
                value={liveChatInput}
                onChange={(e) => setLiveChatInput(e.target.value)}
                placeholder="Enviar mensagem na sala ao vivo..."
                className="flex-1 h-9 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-xs text-white focus:outline-none focus:border-[#FF4500]"
              />
              <button
                type="submit"
                className="h-9 px-3.5 rounded-xl bg-[#FF4500] text-white text-xs font-bold flex items-center gap-1"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Enviar</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox with Zoom & Pan */}
      {lightboxState && (
        <MediaLightbox
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          caption={lightboxState.caption}
          onClose={() => setLightboxState(null)}
        />
      )}

      {/* Toast */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#181D28] border border-[#FF4500]/40 text-xs font-medium text-white shadow-xl">
          {toastMsg}
        </div>
      )}
    </div>
  );
};
