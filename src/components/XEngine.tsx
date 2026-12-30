import React, { useState, useEffect, useRef, useMemo } from 'react';
import Hls from 'hls.js';
import {
  Search,
  ArrowLeft,
  Heart,
  Repeat2,
  MessageCircle,
  Star,
  CheckSquare,
  Check,
  Loader2,
  Play,
  Pause,
  Film,
  Globe,
  RefreshCw,
  X,
  User,
  Home,
  Compass,
  Radio,
  Mail,
  List,
  Users,
  BookOpen,
  Sparkles,
  Pin,
  ShieldCheck,
  Volume2,
  VolumeX,
  PictureInPicture2,
  Send,
  Share2,
  TrendingUp,
  BadgeCheck,
  Plus,
  Bookmark,
  Video,
  SlidersHorizontal,
  MapPin,
  Link2,
  Calendar,
  Eye,
  Copy,
  History,
  Trash2,
  Ban,
  ExternalLink,
  EyeOff,
  Bell,
  UserCheck
} from 'lucide-react';
import { VideoBookmark } from '../types';
import { VideoMetadata } from '../services/videoService';
import { trackBehavior } from '../lib/behaviorClient';
import { MediaLightbox } from './MediaLightbox';
import { InlineThreadView } from './x/InlineThreadView';
import {
  XPersonalProfileView,
  DEFAULT_X_USER_PROFILE,
  type XUserProfileData
} from './x/XPersonalProfileView';
import {
  X_COMMUNITIES_CATALOG,
  type XCommunityDef,
  getCachedXFeed,
  setCachedXFeed,
  getCachedXThread,
  setCachedXThread,
  fetchXThreadCached,
  prefetchXThread,
  CLIENT_FEED_TTL_MS
} from '../lib/xClientCache';
import {
  fetchHubState,
  saveHubScopePatch,
  mergeUniqueArray,
  mergeRecordLists
} from '../lib/hubStateClient';

export interface XQuoteTweet {
  fullname?: string;
  username?: string;
  text: string;
  url?: string;
  image?: string;
}

export interface XTweetItem {
  id: string;
  fullname: string;
  username: string;
  avatar?: string;
  date?: string;
  text: string;
  images?: string[];
  videoUrl?: string;
  isHls?: boolean;
  videoThumb?: string;
  replies?: string;
  retweets?: string;
  likes?: string;
  url: string;
  isPinned?: boolean;
  retweetedBy?: string;
  quote?: XQuoteTweet | null;
  hasBrokenOrNitterVideo?: boolean;
  verified?: boolean;
  likesNum?: number;
  retweetsNum?: number;
  repliesNum?: number;
  views?: number | string;
  createdAtMs?: number;
  isReply?: boolean;
}

export interface XProfileInfo {
  name: string;
  handle: string;
  bio?: string;
  avatar?: string;
  banner?: string;
  followers?: string;
  following?: string;
  tweetsCount?: string;
  location?: string;
  website?: string;
  joinedDate?: string;
  verified?: boolean;
}

export interface XTrendItem {
  name: string;
  query: string;
  tweetVolume: number | null;
}

interface XEngineProps {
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

type NavSection =
  | 'home'
  | 'explore'
  | 'notifications'
  | 'spaces'
  | 'messages'
  | 'lists'
  | 'communities'
  | 'liked'
  | 'reposts'
  | 'following'
  | 'history'
  | 'notebook'
  | 'profile';
type SpacesTab = 'videos' | 'audio' | 'live';
type SearchTab = 'top' | 'latest' | 'people' | 'media' | 'videos';
type ProfileTab = 'tweets' | 'replies' | 'highlights' | 'media';

const EXPLORE_TOPICS = [
  { id: 'for_you', label: 'Para você' },
  { id: 'explore', label: 'Destaques' },
  { id: 'brasil', label: 'Brasil' },
  { id: 'tech', label: 'Tecnologia' },
  { id: 'sports', label: 'Esportes' },
  { id: 'videos', label: 'Vídeos' }
];

const CURATED_COMMUNITIES = [
  { id: 'tech-br', name: 'Dev & IA Brasil', members: '148k', query: 'OpenAI IA tecnologia', badge: 'IA' },
  { id: 'futebol', name: 'Futebol & Brasileirão', members: '412k', query: 'futebol brasileirao', badge: 'ESPORTES' },
  { id: 'ciencia', name: 'Ciência & Espaço', members: '295k', query: 'NASA astronomia ciencia', badge: 'CIÊNCIA' },
  { id: 'cinema', name: 'Cinema & Séries', members: '184k', query: 'filmes series lancamentos', badge: 'CULTURA' }
];

const LIVE_SPACES_ROOMS = [
  {
    id: 'room-tech',
    title: 'IA Generativa & Futuro do Código em 2026',
    host: 'Tech Radar Brasil',
    handle: '@techradarbr',
    listeners: 1420,
    topic: 'Tecnologia',
    query: 'inteligencia artificial'
  },
  {
    id: 'room-sports',
    title: 'Resenha Pós-Rodada: Melhores Lances & Polêmicas',
    host: 'Arena Futebol',
    handle: '@arenafutebol',
    listeners: 3890,
    topic: 'Esportes',
    query: 'futebol'
  },
  {
    id: 'room-news',
    title: 'Plantão Notícias: Economia, Política e Mundo Agora',
    host: 'Pulso Diário',
    handle: '@pulsodiario',
    listeners: 2150,
    topic: 'Notícias',
    query: 'noticias hoje'
  }
];

function parseXUrl(rawUrl: string): {
  mode: 'feed' | 'search' | 'profile' | 'status' | 'spaces';
  query?: string;
  handle?: string;
  category?: string;
  statusUrl?: string;
} {
  try {
    const u = new URL(rawUrl);
    const path = u.pathname.replace(/\/+$/, '');
    if (/\/status\/\d+/.test(path)) {
      return { mode: 'status', statusUrl: rawUrl };
    }
    if (path === '/i/spaces' || path === '/spaces') {
      return { mode: 'spaces' };
    }
    if (path === '/search' || u.searchParams.has('q')) {
      return { mode: 'search', query: u.searchParams.get('q') || '' };
    }
    if (path === '/explore') {
      return { mode: 'feed', category: 'explore' };
    }
    const segs = path.split('/').filter(Boolean);
    if (segs.length >= 1 && !['home', 'i', 'explore', 'notifications', 'messages', 'compose'].includes(segs[0].toLowerCase())) {
      return { mode: 'profile', handle: segs[0].replace(/^@/, '') };
    }
  } catch {}
  return { mode: 'feed', category: 'explore' };
}

function getFallbackAvatar(seed: string): string {
  const s = seed || 'xuser';
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
  const hue = Math.abs(hash) % 360;
  const initial = s.replace(/^@/, '').charAt(0).toUpperCase() || 'X';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="hsl(${hue},68%,38%)"/><text x="40" y="50" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif" font-weight="700" font-size="32">${initial}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function formatCompactCount(val?: number | string): string {
  if (val === undefined || val === null || val === '') return '';
  if (typeof val === 'string' && /[kmb]/i.test(val)) return val;
  const n = typeof val === 'number' ? val : Number(String(val).replace(/[^\d.]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return String(Math.round(n));
}

const InlineXVideo: React.FC<{
  src: string;
  isHls?: boolean;
  poster?: string;
  statusUrl?: string;
  eager?: boolean;
}> = React.memo(({ src, isHls, poster, statusUrl, eager = false }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState(src);
  const [resolvedIsHls, setResolvedIsHls] = useState(!!isHls);
  const [shouldLoad, setShouldLoad] = useState(eager);
  const [muted, setMuted] = useState(true);
  const [videoError, setVideoError] = useState(false);
  const triedFxRef = useRef(false);

  useEffect(() => {
    setResolvedSrc(src);
    setResolvedIsHls(!!isHls);
    setVideoError(false);
    triedFxRef.current = false;
  }, [src, isHls]);

  useEffect(() => {
    if (eager) {
      setShouldLoad(true);
      return;
    }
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
          // Pause off-screen videos cleanly so GPU/decoder stays idle during scroll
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
  }, [eager]);

  const tryUpgradeWithFx = async () => {
    if (triedFxRef.current || !statusUrl) {
      setVideoError(true);
      return;
    }
    triedFxRef.current = true;
    try {
      const res = await fetch(`/api/x/status?url=${encodeURIComponent(statusUrl)}`);
      const data = await res.json();
      if (data?.success && data?.tweet?.videoUrl) {
        setResolvedSrc(data.tweet.videoUrl);
        setResolvedIsHls(/\.m3u8/i.test(data.tweet.videoUrl));
        setVideoError(false);
        return;
      }
    } catch {}
    setVideoError(true);
  };

  useEffect(() => {
    if (!shouldLoad) return;
    const vid = videoRef.current;
    if (!vid || !resolvedSrc) return;
    if (hlsRef.current) {
      try { hlsRef.current.destroy(); } catch {}
      hlsRef.current = null;
    }

    const useHls = resolvedIsHls || /\.m3u8/i.test(resolvedSrc);
    if (useHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        autoStartLoad: eager,
        maxBufferLength: 10,
        maxMaxBufferLength: 20
      });
      hlsRef.current = hls;
      hls.loadSource(resolvedSrc);
      hls.attachMedia(vid);
      const startOnPlay = () => {
        try { hls.startLoad(); } catch {}
      };
      if (!eager) {
        vid.addEventListener('play', startOnPlay, { once: true });
      }
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) void tryUpgradeWithFx();
      });
      return () => {
        if (!eager) vid.removeEventListener('play', startOnPlay);
        try { hls.destroy(); } catch {}
        hlsRef.current = null;
      };
    } else {
      vid.src = resolvedSrc;
    }
  }, [shouldLoad, resolvedSrc, resolvedIsHls, eager]);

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
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await vid.requestPictureInPicture();
      }
    } catch {}
  };

  return (
    <div
      ref={containerRef}
      className="relative mt-2.5 rounded-2xl overflow-hidden bg-black border border-white/10 group"
      onClick={(e) => e.stopPropagation()}
    >
      <video
        ref={videoRef}
        poster={poster || undefined}
        controls
        muted={muted}
        playsInline
        preload={eager ? 'metadata' : 'none'}
        onError={() => { if (shouldLoad) void tryUpgradeWithFx(); }}
        className="w-full max-h-[420px] min-h-[160px] object-contain bg-black"
      />
      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
        <button
          type="button"
          onClick={toggleMute}
          title={muted ? 'Ativar áudio' : 'Silenciar'}
          className="p-1.5 rounded-lg bg-black/85 hover:bg-black text-white border border-white/15"
        >
          {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={togglePiP}
          title="Picture-in-Picture"
          className="p-1.5 rounded-lg bg-black/85 hover:bg-black text-white border border-white/15"
        >
          <PictureInPicture2 className="w-3.5 h-3.5" />
        </button>
      </div>
      {videoError && poster && (
        <div className="absolute inset-x-0 bottom-10 flex justify-center pointer-events-none">
          <span className="px-2.5 py-1 rounded-md bg-black/85 text-[11px] text-zinc-200 border border-white/10">
            Stream em carregamento alternativo — clique no play ou abra no player
          </span>
        </div>
      )}
    </div>
  );
});
InlineXVideo.displayName = 'InlineXVideo';

export const XEngine: React.FC<XEngineProps> = ({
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
  const parsed = useMemo(() => parseXUrl(url), [url]);

  const [navSection, setNavSection] = useState<NavSection>(() => {
    if (parsed.mode === 'spaces') return 'spaces';
    if (parsed.mode === 'profile') return 'profile';
    if (parsed.mode === 'search') return 'explore';
    return 'home';
  });
  const [activeCategory, setActiveCategory] = useState<string>(parsed.category === 'explore' ? 'for_you' : (parsed.category || 'for_you'));
  const [searchInput, setSearchInput] = useState<string>(parsed.query || '');
  const [submittedSearch, setSubmittedSearch] = useState<string>(parsed.query || '');
  const [searchTab, setSearchTab] = useState<SearchTab>('top');
  const [profileHandle, setProfileHandle] = useState<string>(parsed.handle || '');
  const [profileMode, setProfileMode] = useState<'me' | 'other'>(parsed.handle ? 'other' : 'me');
  const [profileTab, setProfileTab] = useState<ProfileTab>('tweets');
  const [spacesTab, setSpacesTab] = useState<SpacesTab>('videos');
  const mainScrollRef = useRef<HTMLElement>(null);
  const savedScrollTopRef = useRef<number>(0);

  const [tweets, setTweets] = useState<XTweetItem[]>([]);
  const [spacesVideos, setSpacesVideos] = useState<XTweetItem[]>([]);
  const [matchedAccounts, setMatchedAccounts] = useState<XProfileInfo[]>([]);
  const [searchTotalCount, setSearchTotalCount] = useState<number>(0);
  const [searchHasMore, setSearchHasMore] = useState<boolean>(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState<boolean>(false);
  const [feedNextCursor, setFeedNextCursor] = useState<string>('');
  const [feedLoadingMore, setFeedLoadingMore] = useState<boolean>(false);
  const [profileInfo, setProfileInfo] = useState<XProfileInfo | null>(null);
  const [profileNextCursor, setProfileNextCursor] = useState<string>('');
  const [profileLoadingMore, setProfileLoadingMore] = useState<boolean>(false);
  const infiniteSentinelRef = useRef<HTMLDivElement>(null);
  const [profileSearch, setProfileSearch] = useState<string>('');
  const [trends, setTrends] = useState<XTrendItem[]>([]);
  const [trendRegion, setTrendRegion] = useState<'br' | 'global'>('br');
  const [loading, setLoading] = useState<boolean>(true);
  const [spacesLoading, setSpacesLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Advanced X Search filters
  const [showAdvancedSearch, setShowAdvancedSearch] = useState<boolean>(false);
  const [advExact, setAdvExact] = useState<string>('');
  const [advExclude, setAdvExclude] = useState<string>('');
  const [advFrom, setAdvFrom] = useState<string>('');
  const [advMedia, setAdvMedia] = useState<'all' | 'video' | 'image' | 'media'>('all');
  const [advVerified, setAdvVerified] = useState<boolean>(false);
  const [advMinLikes, setAdvMinLikes] = useState<string>('');
  const [advExcludeRt, setAdvExcludeRt] = useState<boolean>(false);
  const [advSort, setAdvSort] = useState<'top' | 'latest' | 'likes' | 'retweets' | 'replies'>('top');
  const [advApplyTick, setAdvApplyTick] = useState<number>(0);

  // Recent searches & Muted handles
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('x_recent_searches') || '[]');
      return Array.isArray(saved) ? saved.slice(0, 12) : [];
    } catch {
      return [];
    }
  });
  const [mutedHandles, setMutedHandles] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('x_muted_handles') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  // Thread / Status modal
  const [activeThreadUrl, setActiveThreadUrl] = useState<string>(parsed.statusUrl || '');
  const [threadStack, setThreadStack] = useState<string[]>([]);
  const [threadMain, setThreadMain] = useState<XTweetItem | null>(null);
  const [threadItems, setThreadItems] = useState<XTweetItem[]>([]);
  const [threadReplies, setThreadReplies] = useState<XTweetItem[]>([]);
  const [threadLoading, setThreadLoading] = useState<boolean>(false);
  const [threadLoadingMore, setThreadLoadingMore] = useState<boolean>(false);
  const [threadError, setThreadError] = useState<string>('');
  const [threadSort, setThreadSort] = useState<'relevant' | 'recent'>('relevant');
  const [threadNextCursor, setThreadNextCursor] = useState<string>('');
  const [threadHasMore, setThreadHasMore] = useState<boolean>(false);
  const [threadReloadTick, setThreadReloadTick] = useState<number>(0);
  const [replyDraft, setReplyDraft] = useState<string>('');
  const [localReplies, setLocalReplies] = useState<Record<string, XTweetItem[]>>(() => {
    try {
      return JSON.parse(localStorage.getItem('x_local_replies') || '{}');
    } catch {
      return {};
    }
  });
  const [lightboxState, setLightboxState] = useState<{ images: string[]; index: number; caption?: string } | null>(null);
  const hubHydratedRef = useRef<boolean>(false);

  // Personal Editable Profile (never falls back to @g1!)
  const [userProfile, setUserProfile] = useState<XUserProfileData>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('x_user_profile') || 'null');
      if (saved && typeof saved === 'object' && saved.name) {
        return { ...DEFAULT_X_USER_PROFILE, ...saved };
      }
    } catch {}
    return DEFAULT_X_USER_PROFILE;
  });

  // Full snapshots for permanent Curtidos, Reposts & Histórico tabs
  const [likedTweets, setLikedTweets] = useState<XTweetItem[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('x_liked_tweets') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  });
  const [retweetedTweets, setRetweetedTweets] = useState<XTweetItem[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('x_retweeted_tweets') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  });
  const [viewedHistory, setViewedHistory] = useState<XTweetItem[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('x_viewed_history') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  });

  // Communities state (expanded real catalog + join + custom create)
  const [joinedCommunityIds, setJoinedCommunityIds] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('x_joined_communities') || '[]');
      return Array.isArray(saved) ? saved : ['tech-br', 'brasil-news'];
    } catch { return ['tech-br', 'brasil-news']; }
  });
  const [customCommunities, setCustomCommunities] = useState<XCommunityDef[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('x_custom_communities') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  });
  const [communitySearch, setCommunitySearch] = useState('');
  const [communityCategory, setCommunityCategory] = useState('Todas');
  const [activeCommunity, setActiveCommunity] = useState<XCommunityDef | null>(null);
  const [showCreateCommunity, setShowCreateCommunity] = useState(false);
  const [newCommName, setNewCommName] = useState('');
  const [newCommDesc, setNewCommDesc] = useState('');
  const [newCommCategory, setNewCommCategory] = useState('Geral');
  const [newCommQuery, setNewCommQuery] = useState('');

  // Curtidos tab filters
  const [likedSearch, setLikedSearch] = useState('');
  const [likedFilter, setLikedFilter] = useState<'all' | 'media'>('all');

  // Interactive state persisted locally + permanently on server
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('x_liked_ids') || '{}');
    } catch {
      return {};
    }
  });
  const [retweetedIds, setRetweetedIds] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('x_retweeted_ids') || '{}');
    } catch {
      return {};
    }
  });
  const [followedHandles, setFollowedHandles] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('x_followed_handles') || '{}');
    } catch {
      return {};
    }
  });
  const [notebookIds, setNotebookIds] = useState<XTweetItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('x_notebook_tweets') || '[]');
    } catch {
      return [];
    }
  });
  const [userPosts, setUserPosts] = useState<XTweetItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('x_user_posts') || '[]');
    } catch {
      return [];
    }
  });
  const [customLists, setCustomLists] = useState<Array<{ id: string; name: string; handles: string[] }>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('x_custom_lists') || 'null');
      return Array.isArray(saved) ? saved : [
        { id: 'list-tech', name: 'IA & Engenharia', handles: ['OpenAI', 'verge', 'github', 'NASA'] },
        { id: 'list-news', name: 'Notícias Tempo Real', handles: ['g1', 'UOLNoticias', 'CNNBrasil', 'folha'] },
        { id: 'list-sports', name: 'Esportes & Gols', handles: ['geglobo', 'espn', 'CazeTV', 'F1'] }
      ];
    } catch {
      return [];
    }
  });
  const [activeListId, setActiveListId] = useState<string>('list-tech');
  const [newListName, setNewListName] = useState<string>('');
  const [newListHandle, setNewListHandle] = useState<string>('');

  // Composer & Messages
  const [composeText, setComposeText] = useState<string>('');
  const [composeImage, setComposeImage] = useState<string>('');
  const [dmThreads, setDmThreads] = useState<Array<{ id: string; name: string; handle: string; messages: Array<{ fromMe: boolean; text: string; time: string }> }>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('x_dm_threads') || 'null');
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch {}
    return [
      {
        id: 'dm-1',
        name: 'Curadoria Esportes',
        handle: '@geglobo',
        messages: [
          { fromMe: false, text: 'Veja os melhores lances em HD na aba Spaces > Vídeos.', time: '10:15' }
        ]
      },
      {
        id: 'dm-2',
        name: 'Alertas de Ciência',
        handle: '@NASA',
        messages: [
          { fromMe: false, text: 'Novas imagens do telescópio espacial disponíveis no feed.', time: '09:40' }
        ]
      }
    ];
  });
  const [activeDmId, setActiveDmId] = useState<string>('dm-1');
  const [dmInput, setDmInput] = useState<string>('');

  // Batch Select & Context notes & Audio Briefing
  const [selectMode, setSelectMode] = useState<boolean>(false);
  const [selectedTweetIds, setSelectedTweetIds] = useState<Record<string, boolean>>({});
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [audioPlayingId, setAudioPlayingId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string>('');
  const [joinedLiveRoomId, setJoinedLiveRoomId] = useState<string | null>(null);
  const [hiddenTweetIds, setHiddenTweetIds] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('x_hidden_tweets') || '{}');
    } catch {
      return {};
    }
  });
  const [showMastodon, setShowMastodon] = useState<boolean>(false);
  const [mastodonResults, setMastodonResults] = useState<Array<{ id: string; username: string; displayName: string; avatar?: string; text: string; url: string; published?: string }>>([]);
  const [mastodonLoading, setMastodonLoading] = useState<boolean>(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? '' : prev)), 2600);
  };

  // Hydrate durable server state once and merge with existing localStorage (migration safe)
  useEffect(() => {
    let active = true;
    (async () => {
      const remote = await fetchHubState<Record<string, any>>('x');
      if (!active) return;

      if (remote && Object.keys(remote).length > 0) {
        if (Array.isArray(remote.notebookIds)) {
          setNotebookIds(prev => mergeUniqueArray(remote.notebookIds, prev, x => String(x?.id || x?.url)));
        }
        if (Array.isArray(remote.userPosts)) {
          setUserPosts(prev => mergeUniqueArray(remote.userPosts, prev, x => String(x?.id || x?.url)));
        }
        if (Array.isArray(remote.customLists) && remote.customLists.length > 0) {
          setCustomLists(prev => mergeUniqueArray(remote.customLists, prev, x => String(x?.id || x?.name)));
        }
        if (Array.isArray(remote.recentSearches)) {
          setRecentSearches(prev => mergeUniqueArray(remote.recentSearches, prev, x => String(x).toLowerCase()).slice(0, 12));
        }
        if (Array.isArray(remote.mutedHandles)) {
          setMutedHandles(prev => mergeUniqueArray(remote.mutedHandles, prev, x => String(x).toLowerCase()));
        }
        if (remote.followedHandles && typeof remote.followedHandles === 'object') {
          setFollowedHandles(prev => ({ ...prev, ...remote.followedHandles }));
        }
        if (remote.likedIds && typeof remote.likedIds === 'object') {
          setLikedIds(prev => ({ ...prev, ...remote.likedIds }));
        }
        if (remote.retweetedIds && typeof remote.retweetedIds === 'object') {
          setRetweetedIds(prev => ({ ...prev, ...remote.retweetedIds }));
        }
        if (remote.hiddenTweetIds && typeof remote.hiddenTweetIds === 'object') {
          setHiddenTweetIds(prev => ({ ...prev, ...remote.hiddenTweetIds }));
        }
        if (remote.localReplies && typeof remote.localReplies === 'object') {
          setLocalReplies(prev => mergeRecordLists(remote.localReplies, prev));
        }
        if (Array.isArray(remote.dmThreads) && remote.dmThreads.length > 0) {
          setDmThreads(remote.dmThreads);
        }
        if (remote.userProfile && typeof remote.userProfile === 'object' && remote.userProfile.name) {
          setUserProfile(prev => ({ ...prev, ...remote.userProfile }));
        }
        if (Array.isArray(remote.likedTweets)) {
          setLikedTweets(prev => mergeUniqueArray(remote.likedTweets, prev, x => String(x?.id || x?.url)));
        }
        if (Array.isArray(remote.retweetedTweets)) {
          setRetweetedTweets(prev => mergeUniqueArray(remote.retweetedTweets, prev, x => String(x?.id || x?.url)));
        }
        if (Array.isArray(remote.viewedHistory)) {
          setViewedHistory(prev => mergeUniqueArray(remote.viewedHistory, prev, x => String(x?.id || x?.url)).slice(0, 60));
        }
        if (Array.isArray(remote.joinedCommunityIds)) {
          setJoinedCommunityIds(prev => mergeUniqueArray(remote.joinedCommunityIds, prev, x => String(x)));
        }
        if (Array.isArray(remote.customCommunities)) {
          setCustomCommunities(prev => mergeUniqueArray(remote.customCommunities, prev, x => String(x?.id || x?.name)));
        }
      }

      hubHydratedRef.current = true;

      // Immediately push any pre-existing localStorage items so nothing is lost on migration
      try {
        const readJson = (k: string, fb: any) => {
          const raw = localStorage.getItem(k);
          return raw ? JSON.parse(raw) : fb;
        };
        const patch: Record<string, any> = {};
        const nb = readJson('x_notebook_tweets', []);
        if (Array.isArray(nb) && nb.length > 0) {
          patch.notebookIds = mergeUniqueArray(Array.isArray(remote?.notebookIds) ? remote!.notebookIds : [], nb, (x: any) => String(x?.id || x?.url));
        }
        const up = readJson('x_user_posts', []);
        if (Array.isArray(up) && up.length > 0) {
          patch.userPosts = mergeUniqueArray(Array.isArray(remote?.userPosts) ? remote!.userPosts : [], up, (x: any) => String(x?.id || x?.url));
        }
        const fh = readJson('x_followed_handles', {});
        if (fh && typeof fh === 'object' && Object.keys(fh).length > 0) {
          patch.followedHandles = { ...fh, ...(remote?.followedHandles || {}) };
        }
        const ht = readJson('x_hidden_tweets', {});
        if (ht && typeof ht === 'object' && Object.keys(ht).length > 0) {
          patch.hiddenTweetIds = { ...ht, ...(remote?.hiddenTweetIds || {}) };
        }
        const mh = readJson('x_muted_handles', []);
        if (Array.isArray(mh) && mh.length > 0) {
          patch.mutedHandles = mergeUniqueArray(Array.isArray(remote?.mutedHandles) ? remote!.mutedHandles : [], mh, (x: any) => String(x).toLowerCase());
        }
        const rs = readJson('x_recent_searches', []);
        if (Array.isArray(rs) && rs.length > 0) {
          patch.recentSearches = mergeUniqueArray(Array.isArray(remote?.recentSearches) ? remote!.recentSearches : [], rs, (x: any) => String(x).toLowerCase()).slice(0, 12);
        }
        const lr = readJson('x_local_replies', {});
        if (lr && typeof lr === 'object' && Object.keys(lr).length > 0) {
          patch.localReplies = mergeRecordLists(remote?.localReplies || {}, lr);
        }
        const lt = readJson('x_liked_tweets', []);
        if (Array.isArray(lt) && lt.length > 0) {
          patch.likedTweets = mergeUniqueArray(Array.isArray(remote?.likedTweets) ? remote!.likedTweets : [], lt, (x: any) => String(x?.id || x?.url)).slice(0, 200);
        }
        const rt = readJson('x_retweeted_tweets', []);
        if (Array.isArray(rt) && rt.length > 0) {
          patch.retweetedTweets = mergeUniqueArray(Array.isArray(remote?.retweetedTweets) ? remote!.retweetedTweets : [], rt, (x: any) => String(x?.id || x?.url)).slice(0, 200);
        }
        const vh = readJson('x_viewed_history', []);
        if (Array.isArray(vh) && vh.length > 0) {
          patch.viewedHistory = mergeUniqueArray(Array.isArray(remote?.viewedHistory) ? remote!.viewedHistory : [], vh, (x: any) => String(x?.id || x?.url)).slice(0, 60);
        }
        const jc = readJson('x_joined_communities', []);
        if (Array.isArray(jc) && jc.length > 0) {
          patch.joinedCommunityIds = mergeUniqueArray(Array.isArray(remote?.joinedCommunityIds) ? remote!.joinedCommunityIds : [], jc, (x: any) => String(x));
        }
        const cc = readJson('x_custom_communities', []);
        if (Array.isArray(cc) && cc.length > 0) {
          patch.customCommunities = mergeUniqueArray(Array.isArray(remote?.customCommunities) ? remote!.customCommunities : [], cc, (x: any) => String(x?.id || x?.name));
        }
        const cl = readJson('x_custom_lists', []);
        if (Array.isArray(cl) && cl.length > 0 && !(Array.isArray(remote?.customLists) && remote!.customLists.length > 0)) {
          patch.customLists = cl;
        }
        const li = readJson('x_liked_ids', {});
        if (li && typeof li === 'object' && Object.keys(li).length > 0) {
          patch.likedIds = { ...li, ...(remote?.likedIds || {}) };
        }
        const ri = readJson('x_retweeted_ids', {});
        if (ri && typeof ri === 'object' && Object.keys(ri).length > 0) {
          patch.retweetedIds = { ...ri, ...(remote?.retweetedIds || {}) };
        }
        const lp = readJson('x_user_profile', null);
        if (lp && typeof lp === 'object' && lp.name && !remote?.userProfile?.name) {
          patch.userProfile = lp;
        }
        if (Object.keys(patch).length > 0) {
          saveHubScopePatch('x', patch, { immediate: true });
        }
      } catch {}
    })();
    return () => { active = false; };
  }, []);

  // Persist local collections + durable server store
  useEffect(() => {
    try { localStorage.setItem('x_followed_handles', JSON.stringify(followedHandles)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('x', { followedHandles });
  }, [followedHandles]);
  useEffect(() => {
    try { localStorage.setItem('x_hidden_tweets', JSON.stringify(hiddenTweetIds)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('x', { hiddenTweetIds });
  }, [hiddenTweetIds]);
  useEffect(() => {
    try { localStorage.setItem('x_notebook_tweets', JSON.stringify(notebookIds)); } catch {}
    if (hubHydratedRef.current && notebookIds.length > 0) saveHubScopePatch('x', { notebookIds });
  }, [notebookIds]);
  useEffect(() => {
    try { localStorage.setItem('x_user_posts', JSON.stringify(userPosts)); } catch {}
    if (hubHydratedRef.current && userPosts.length > 0) saveHubScopePatch('x', { userPosts });
  }, [userPosts]);
  useEffect(() => {
    try { localStorage.setItem('x_custom_lists', JSON.stringify(customLists)); } catch {}
    if (hubHydratedRef.current && customLists.length > 0) saveHubScopePatch('x', { customLists });
  }, [customLists]);
  useEffect(() => {
    try { localStorage.setItem('x_recent_searches', JSON.stringify(recentSearches)); } catch {}
    if (hubHydratedRef.current && recentSearches.length > 0) saveHubScopePatch('x', { recentSearches });
  }, [recentSearches]);
  useEffect(() => {
    try { localStorage.setItem('x_muted_handles', JSON.stringify(mutedHandles)); } catch {}
    if (hubHydratedRef.current && mutedHandles.length > 0) saveHubScopePatch('x', { mutedHandles });
  }, [mutedHandles]);
  useEffect(() => {
    try { localStorage.setItem('x_liked_ids', JSON.stringify(likedIds)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('x', { likedIds });
  }, [likedIds]);
  useEffect(() => {
    try { localStorage.setItem('x_retweeted_ids', JSON.stringify(retweetedIds)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('x', { retweetedIds });
  }, [retweetedIds]);
  useEffect(() => {
    try { localStorage.setItem('x_local_replies', JSON.stringify(localReplies)); } catch {}
    if (hubHydratedRef.current && Object.keys(localReplies).length > 0) saveHubScopePatch('x', { localReplies });
  }, [localReplies]);
  useEffect(() => {
    try { localStorage.setItem('x_dm_threads', JSON.stringify(dmThreads)); } catch {}
    if (hubHydratedRef.current && dmThreads.length > 0) saveHubScopePatch('x', { dmThreads });
  }, [dmThreads]);
  useEffect(() => {
    try { localStorage.setItem('x_user_profile', JSON.stringify(userProfile)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('x', { userProfile });
  }, [userProfile]);
  useEffect(() => {
    try { localStorage.setItem('x_liked_tweets', JSON.stringify(likedTweets.slice(0, 200))); } catch {}
    if (hubHydratedRef.current && likedTweets.length > 0) saveHubScopePatch('x', { likedTweets: likedTweets.slice(0, 200) });
  }, [likedTweets]);
  useEffect(() => {
    try { localStorage.setItem('x_retweeted_tweets', JSON.stringify(retweetedTweets.slice(0, 200))); } catch {}
    if (hubHydratedRef.current && retweetedTweets.length > 0) saveHubScopePatch('x', { retweetedTweets: retweetedTweets.slice(0, 200) });
  }, [retweetedTweets]);
  useEffect(() => {
    try { localStorage.setItem('x_viewed_history', JSON.stringify(viewedHistory.slice(0, 60))); } catch {}
    if (hubHydratedRef.current && viewedHistory.length > 0) saveHubScopePatch('x', { viewedHistory: viewedHistory.slice(0, 60) });
  }, [viewedHistory]);
  useEffect(() => {
    try { localStorage.setItem('x_joined_communities', JSON.stringify(joinedCommunityIds)); } catch {}
    if (hubHydratedRef.current && joinedCommunityIds.length > 0) saveHubScopePatch('x', { joinedCommunityIds });
  }, [joinedCommunityIds]);
  useEffect(() => {
    try { localStorage.setItem('x_custom_communities', JSON.stringify(customCommunities)); } catch {}
    if (hubHydratedRef.current && customCommunities.length > 0) saveHubScopePatch('x', { customCommunities });
  }, [customCommunities]);

  // Sync external URL prop changes
  useEffect(() => {
    if (parsed.mode === 'status' && parsed.statusUrl) {
      setActiveThreadUrl(parsed.statusUrl);
    } else if (parsed.mode === 'spaces') {
      setActiveThreadUrl('');
      setNavSection('spaces');
    } else if (parsed.mode === 'search' && parsed.query) {
      setActiveThreadUrl('');
      setProfileInfo(null);
      setNavSection('explore');
      setSearchInput(parsed.query);
      setSubmittedSearch(parsed.query);
    } else if (parsed.mode === 'profile' && parsed.handle) {
      setActiveThreadUrl('');
      setSubmittedSearch('');
      setProfileInfo(null);
      setTweets([]);
      setErrorMsg('');
      setProfileNextCursor('');
      setProfileSearch('');
      setNavSection('profile');
      setProfileMode('other');
      setProfileHandle(parsed.handle);
      setProfileTab('tweets');
    } else if (parsed.mode === 'feed') {
      setActiveCategory(parsed.category || 'explore');
    }
  }, [parsed]);

  // Escape key closes inline thread back to feed (when lightbox is not open)
  useEffect(() => {
    if (!activeThreadUrl || lightboxState) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleCloseOrBackThread();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeThreadUrl, threadStack, lightboxState]);

  // Load Trends
  useEffect(() => {
    const woeid = trendRegion === 'br' ? '23424768' : '1';
    fetch(`/api/x/trends?woeid=${woeid}`)
      .then(r => r.json())
      .then(data => {
        if (data?.success && Array.isArray(data.trends)) {
          setTrends(data.trends);
        }
      })
      .catch(() => {});
  }, [trendRegion]);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (advExact.trim()) n++;
    if (advExclude.trim()) n++;
    if (advFrom.trim()) n++;
    if (advMedia !== 'all') n++;
    if (advVerified) n++;
    if (advMinLikes.trim() && Number(advMinLikes) > 0) n++;
    if (advExcludeRt) n++;
    if (advSort !== 'top') n++;
    return n;
  }, [advExact, advExclude, advFrom, advMedia, advVerified, advMinLikes, advExcludeRt, advSort]);

  const hasActiveSearchQuery = Boolean(submittedSearch.trim() || advFrom.trim() || advExact.trim());

  const buildSearchApiUrl = (qVal: string, tabVal: SearchTab, offset = 0, loadMore = false) => {
    const params = new URLSearchParams();
    params.set('q', qVal);
    params.set('type', tabVal);
    params.set('limit', '100');
    if (offset > 0) params.set('offset', String(offset));
    if (loadMore) params.set('loadMore', '1');
    if (advExact.trim()) params.set('exact', advExact.trim());
    if (advExclude.trim()) params.set('exclude', advExclude.trim());
    if (advFrom.trim()) params.set('from', advFrom.trim().replace(/^@/, ''));
    const effectiveMedia = tabVal === 'videos' ? 'video' : tabVal === 'media' && advMedia === 'all' ? 'media' : advMedia;
    if (effectiveMedia !== 'all') params.set('media', effectiveMedia);
    if (advVerified) params.set('verified', '1');
    if (advMinLikes.trim() && Number(advMinLikes) > 0) params.set('minLikes', String(Math.floor(Number(advMinLikes))));
    if (advExcludeRt) params.set('excludeRt', '1');
    const effectiveSort = tabVal === 'latest' && advSort === 'top' ? 'latest' : advSort;
    params.set('sort', effectiveSort);
    return `/api/x/search?${params.toString()}`;
  };

  // Load Main Feed / Search / Profile / Community with instant SWR client cache
  const getCurrentFeedCacheKey = () => {
    if (navSection === 'communities' && activeCommunity) {
      return `comm:${activeCommunity.id}:${activeCommunity.query}`;
    }
    if (hasActiveSearchQuery && (navSection === 'explore' || navSection === 'home')) {
      return `search:${buildSearchApiUrl(submittedSearch, searchTab, 0)}`;
    }
    if (navSection === 'profile' && profileMode === 'other' && profileHandle) {
      return `profile:${profileHandle.toLowerCase()}:${profileTab}`;
    }
    const cat = navSection === 'home' ? 'for_you' : activeCategory;
    return `feed:${cat}`;
  };

  const fetchMainContent = async (options?: { force?: boolean }) => {
    if (navSection === 'profile' && profileMode === 'me') return;
    if (navSection === 'communities' && !activeCommunity) return;

    const cacheKey = getCurrentFeedCacheKey();
    const cached = getCachedXFeed(cacheKey);
    const hasFreshCache = cached && Date.now() - cached.ts < CLIENT_FEED_TTL_MS;

    if (cached && !options?.force) {
      setTweets(cached.tweets);
      setMatchedAccounts(cached.matchedAccounts || []);
      setProfileInfo(cached.profileInfo || null);
      setSearchTotalCount(cached.searchTotalCount ?? cached.tweets.length);
      setSearchHasMore(Boolean(cached.searchHasMore));
      setFeedNextCursor(cached.nextCursor || '');
      setProfileNextCursor(cached.nextCursor || '');
      setErrorMsg('');
      setLoading(false);
      if (hasFreshCache) return;
    } else {
      setLoading(true);
    }

    setErrorMsg('');
    const signal = AbortSignal.timeout(15000);
    try {
      if (navSection === 'communities' && activeCommunity) {
        const apiUrl = `/api/x/search?q=${encodeURIComponent(activeCommunity.query)}&sort=top&limit=40`;
        const res = await fetch(apiUrl, { signal });
        const data = await res.json();
        const nextTweets = Array.isArray(data.tweets) ? data.tweets : [];
        setTweets(nextTweets);
        setMatchedAccounts(Array.isArray(data.matchedAccounts) ? data.matchedAccounts : []);
        setSearchTotalCount(typeof data.totalCount === 'number' ? data.totalCount : nextTweets.length);
        setSearchHasMore(Boolean(data.hasMore));
        setCachedXFeed(cacheKey, {
          tweets: nextTweets,
          matchedAccounts: Array.isArray(data.matchedAccounts) ? data.matchedAccounts : [],
          searchTotalCount: typeof data.totalCount === 'number' ? data.totalCount : nextTweets.length,
          searchHasMore: Boolean(data.hasMore)
        });
      } else if (hasActiveSearchQuery && (navSection === 'explore' || navSection === 'home')) {
        const res = await fetch(buildSearchApiUrl(submittedSearch, searchTab, 0), { signal });
        const data = await res.json();
        const nextTweets = Array.isArray(data.tweets) ? data.tweets : [];
        const matched = Array.isArray(data.matchedAccounts) ? data.matchedAccounts : [];
        const total = typeof data.totalCount === 'number' ? data.totalCount : nextTweets.length;
        setTweets(nextTweets);
        setMatchedAccounts(matched);
        setSearchTotalCount(total);
        setSearchHasMore(Boolean(data.hasMore));
        setFeedNextCursor('');
        setProfileInfo(data.profile || null);
        setCachedXFeed(cacheKey, {
          tweets: nextTweets,
          matchedAccounts: matched,
          profileInfo: data.profile || null,
          searchTotalCount: total,
          searchHasMore: Boolean(data.hasMore)
        });
        onUpdateTabTitle?.(`${submittedSearch || advFrom || advExact} - Busca no X`);
      } else if (navSection === 'profile' && profileMode === 'other' && profileHandle) {
        const target = profileHandle;
        const res = await fetch(`/api/x/feed?handle=${encodeURIComponent(target)}&tab=${encodeURIComponent(profileTab)}`, { signal });
        const data = await res.json();
        const prof = data.profile || { name: `@${target}`, handle: `@${target}` };
        const list = Array.isArray(data.tweets) ? data.tweets : [];
        const nextCur = typeof data.nextCursor === 'string' ? data.nextCursor : '';
        setProfileInfo(prof);
        setTweets(list);
        setProfileNextCursor(nextCur);
        setFeedNextCursor('');
        setCachedXFeed(cacheKey, {
          tweets: list,
          profileInfo: prof,
          nextCursor: nextCur
        });
        if (data.blocked && list.length === 0) {
          setErrorMsg('Este perfil não retornou posts públicos sem login agora. Tente novamente ou abra o X Real Integrado.');
        }
        onUpdateTabTitle?.(`${prof.name || '@' + target} (@${target}) / X`);
      } else {
        const cat = navSection === 'home' ? 'for_you' : activeCategory;
        const res = await fetch(`/api/x/feed?category=${encodeURIComponent(cat)}`, { signal });
        const data = await res.json();
        const list = Array.isArray(data.tweets) ? data.tweets : [];
        const nextCur = typeof data.nextCursor === 'string' ? data.nextCursor : '';
        setProfileInfo(null);
        setMatchedAccounts([]);
        setSearchHasMore(false);
        setProfileNextCursor('');
        setTweets(list);
        setFeedNextCursor(nextCur);
        setCachedXFeed(cacheKey, { tweets: list, nextCursor: nextCur });
        // Gently prefetch top 3 visible posts' comments for instant click-open
        list.slice(0, 3).forEach((tw: XTweetItem) => {
          if (tw?.url && tw.url.includes('/status/')) prefetchXThread(tw.url, 'relevant');
        });
        if (data.blocked && list.length === 0) {
          setErrorMsg('Não foi possível carregar o feed do X agora. Tente novamente ou abra o X Real Integrado.');
        }
        onUpdateTabTitle?.('X - Town Square');
      }
    } catch {
      if (!cached) {
        setErrorMsg('Tempo esgotado ao carregar o feed do X. Clique em tentar novamente ou abra o X Real Integrado.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLoadMoreSearch = async () => {
    if (searchLoadingMore || !hasActiveSearchQuery) return;
    setSearchLoadingMore(true);
    try {
      const res = await fetch(buildSearchApiUrl(submittedSearch, searchTab, tweets.length, true), { signal: AbortSignal.timeout(18000) });
      const data = await res.json();
      const nextTweets: XTweetItem[] = Array.isArray(data.tweets) ? data.tweets : [];
      setTweets(prev => {
        const seen = new Set(prev.map(t => t.id));
        const merged = [...prev];
        for (const t of nextTweets) {
          if (!seen.has(t.id)) {
            seen.add(t.id);
            merged.push(t);
          }
        }
        return merged;
      });
      if (Array.isArray(data.matchedAccounts) && data.matchedAccounts.length > 0) {
        setMatchedAccounts(data.matchedAccounts);
      }
      setSearchTotalCount(typeof data.totalCount === 'number' ? data.totalCount : tweets.length + nextTweets.length);
      setSearchHasMore(Boolean(data.hasMore));
    } catch {
      showToast('Falha ao carregar mais resultados.');
    } finally {
      setSearchLoadingMore(false);
    }
  };

  const handleLoadMoreFeed = async () => {
    if (feedLoadingMore || !feedNextCursor || hasActiveSearchQuery || navSection === 'profile') return;
    setFeedLoadingMore(true);
    try {
      const cat = navSection === 'home' ? 'for_you' : activeCategory;
      const res = await fetch(`/api/x/feed?category=${encodeURIComponent(cat)}&cursor=${encodeURIComponent(feedNextCursor)}`, { signal: AbortSignal.timeout(18000) });
      const data = await res.json();
      const nextTweets: XTweetItem[] = Array.isArray(data.tweets) ? data.tweets : [];
      setTweets(prev => {
        const seen = new Set(prev.map(t => t.id));
        const merged = [...prev];
        for (const t of nextTweets) {
          if (!seen.has(t.id)) {
            seen.add(t.id);
            merged.push(t);
          }
        }
        return merged;
      });
      setFeedNextCursor(typeof data.nextCursor === 'string' && data.nextCursor !== feedNextCursor ? data.nextCursor : '');
    } catch {
      showToast('Falha ao carregar mais posts do feed.');
    } finally {
      setFeedLoadingMore(false);
    }
  };

  const handleLoadMoreProfile = async () => {
    if (profileLoadingMore || !profileNextCursor || profileMode !== 'other' || !profileHandle) return;
    setProfileLoadingMore(true);
    try {
      const target = profileHandle;
      const res = await fetch(
        `/api/x/feed?handle=${encodeURIComponent(target)}&tab=${encodeURIComponent(profileTab)}&cursor=${encodeURIComponent(profileNextCursor)}`,
        { signal: AbortSignal.timeout(15000) }
      );
      const data = await res.json();
      const nextTweets: XTweetItem[] = Array.isArray(data.tweets) ? data.tweets : [];
      setTweets(prev => {
        const seen = new Set(prev.map(t => t.id));
        const merged = [...prev];
        for (const t of nextTweets) {
          if (!seen.has(t.id)) {
            seen.add(t.id);
            merged.push(t);
          }
        }
        return merged;
      });
      setProfileNextCursor(typeof data.nextCursor === 'string' && data.nextCursor !== profileNextCursor ? data.nextCursor : '');
      if (nextTweets.length === 0) showToast('Sem mais posts disponíveis neste perfil.');
    } catch {
      showToast('Falha ao carregar mais posts do perfil.');
    } finally {
      setProfileLoadingMore(false);
    }
  };

  useEffect(() => {
    if (navSection === 'home' || navSection === 'explore' || (navSection === 'profile' && profileMode === 'other' && Boolean(profileHandle)) || (navSection === 'communities' && Boolean(activeCommunity))) {
      void fetchMainContent();
    }
  }, [navSection, activeCategory, submittedSearch, searchTab, profileHandle, profileMode, profileTab, activeCommunity?.id, advApplyTick]);

  // Automatic infinite scroll via IntersectionObserver across Search, Home/Explore Feed, and Profile
  useEffect(() => {
    const el = infiniteSentinelRef.current;
    if (!el) return;
    const canLoad =
      (navSection === 'profile' && Boolean(profileNextCursor) && !profileLoadingMore) ||
      (navSection !== 'profile' && hasActiveSearchQuery && searchHasMore && !searchLoadingMore) ||
      (navSection !== 'profile' && !hasActiveSearchQuery && Boolean(feedNextCursor) && !feedLoadingMore);
    if (!canLoad || loading) return;

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some(en => en.isIntersecting)) {
          if (navSection === 'profile') void handleLoadMoreProfile();
          else if (hasActiveSearchQuery) void handleLoadMoreSearch();
          else void handleLoadMoreFeed();
        }
      },
      { rootMargin: '800px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [
    navSection,
    hasActiveSearchQuery,
    searchHasMore,
    searchLoadingMore,
    feedNextCursor,
    feedLoadingMore,
    profileNextCursor,
    profileLoadingMore,
    loading,
    tweets.length
  ]);

  // Load Spaces -> Videos specifically from /api/x/feed?category=videos & strict video filtering
  const fetchSpacesVideos = async () => {
    setSpacesLoading(true);
    try {
      const res = await fetch('/api/x/feed?category=videos', { signal: AbortSignal.timeout(12000) });
      const data = await res.json();
      const raw: XTweetItem[] = Array.isArray(data?.tweets) ? data.tweets : [];
      const strictVideos = raw.filter(t => Boolean(t.videoUrl));
      setSpacesVideos(strictVideos);
    } catch {
      setSpacesVideos([]);
    } finally {
      setSpacesLoading(false);
    }
  };

  useEffect(() => {
    if (navSection === 'spaces' && spacesTab === 'videos') {
      void fetchSpacesVideos();
    }
  }, [navSection, spacesTab]);

  // Helper to navigate cleanly between sections (always closes inline thread & restores top scroll)
  const switchNavSection = (next: NavSection) => {
    setActiveThreadUrl('');
    setThreadStack([]);
    setNavSection(next);
    if (next === 'home') {
      setSubmittedSearch('');
      setActiveCommunity(null);
    }
    if (next === 'communities') {
      setActiveCommunity(null);
    }
    if (next === 'profile') {
      setProfileMode('me');
      setProfileHandle('');
      setProfileInfo(null);
      setErrorMsg('');
      onUpdateTabTitle?.(`${userProfile.name} (${userProfile.handle}) / X`);
    }
  };

  const handleCloseOrBackThread = () => {
    if (threadStack.length > 0) {
      const prevUrl = threadStack[threadStack.length - 1];
      setThreadStack(prev => prev.slice(0, -1));
      setActiveThreadUrl(prevUrl);
      return;
    }
    setActiveThreadUrl('');
    const restoreTop = savedScrollTopRef.current;
    requestAnimationFrame(() => {
      if (mainScrollRef.current) {
        mainScrollRef.current.scrollTop = restoreTop;
      }
    });
  };

  // Helper to open a thread inline (saves scroll, hydrates cache instantly, logs to Histórico)
  const openThread = (url: string, tweetHint?: XTweetItem) => {
    if (!url) return;
    if (!activeThreadUrl && mainScrollRef.current) {
      savedScrollTopRef.current = mainScrollRef.current.scrollTop;
    }
    if (activeThreadUrl && activeThreadUrl !== url) {
      setThreadStack(prev => [...prev, activeThreadUrl]);
    }
    const cached = getCachedXThread(url, threadSort);
    if (cached) {
      setThreadMain(cached.tweet || tweetHint || null);
      setThreadItems(cached.thread || []);
      setThreadReplies(cached.replies || []);
      setThreadNextCursor(cached.nextCursor || '');
      setThreadHasMore(Boolean(cached.hasMore));
      setThreadError('');
    } else if (tweetHint) {
      setThreadMain(tweetHint);
    }
    if (tweetHint) {
      setViewedHistory(prev => [tweetHint, ...prev.filter(x => x.id !== tweetHint.id)].slice(0, 60));
      trackBehavior({
        platform: 'x',
        action: 'open',
        itemId: tweetHint.id,
        creator: String(tweetHint.username || '').replace(/^@/, ''),
        text: tweetHint.text?.slice(0, 200)
      });
    }
    setActiveThreadUrl(url);
    requestAnimationFrame(() => {
      if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
    });
  };

  // Load Thread & real replies using instant SWR client cache + dedup
  useEffect(() => {
    if (!activeThreadUrl) {
      setThreadMain(null);
      setThreadItems([]);
      setThreadReplies([]);
      setThreadNextCursor('');
      setThreadHasMore(false);
      setThreadError('');
      setThreadStack([]);
      return;
    }
    let cancelled = false;
    const cached = threadReloadTick === 0 ? getCachedXThread(activeThreadUrl, threadSort) : null;
    if (cached) {
      setThreadMain(prev => cached.tweet || prev);
      setThreadItems(cached.thread);
      setThreadReplies(cached.replies);
      setThreadNextCursor(cached.nextCursor);
      setThreadHasMore(cached.hasMore);
      setThreadError('');
      setThreadLoading(false);
      if (Date.now() - cached.ts < CLIENT_FEED_TTL_MS) return;
    } else {
      setThreadLoading(true);
      setThreadError('');
      setThreadNextCursor('');
      setThreadHasMore(false);
      setThreadReplies([]);
      setThreadItems([]);
    }

    fetchXThreadCached(activeThreadUrl, threadSort, { force: threadReloadTick > 0 })
      .then(entry => {
        if (cancelled) return;
        if (entry) {
          if (entry.tweet) setThreadMain(entry.tweet);
          setThreadItems(entry.thread);
          setThreadReplies(entry.replies);
          setThreadNextCursor(entry.nextCursor);
          setThreadHasMore(entry.hasMore);
          setThreadError('');
        } else if (!cached) {
          setThreadError('Não foi possível carregar as respostas deste post agora.');
        }
      })
      .catch(() => {
        if (!cancelled && !cached) {
          setThreadError('Falha de rede ao carregar conversa. Tente novamente.');
        }
      })
      .finally(() => {
        if (!cancelled) setThreadLoading(false);
      });

    return () => { cancelled = true; };
  }, [activeThreadUrl, threadSort, threadReloadTick]);

  const loadMoreThreadReplies = () => {
    if (!activeThreadUrl || !threadNextCursor || threadLoadingMore) return;
    setThreadLoadingMore(true);
    const url = `/api/x/status?url=${encodeURIComponent(activeThreadUrl)}&sort=${threadSort}&cursor=${encodeURIComponent(threadNextCursor)}`;
    fetch(url)
      .then(r => r.json())
      .then(data => {
        if (data?.success && Array.isArray(data.replies)) {
          setThreadReplies(prev => {
            const seen = new Set(prev.map(x => x.id));
            const extra = data.replies.filter((x: XTweetItem) => x && !seen.has(x.id));
            return [...prev, ...extra];
          });
          setThreadNextCursor(String(data.nextCursor || ''));
          setThreadHasMore(Boolean(data.hasMore && data.nextCursor && data.replies.length > 0));
        } else {
          showToast('Não foi possível carregar mais respostas.');
        }
      })
      .catch(() => showToast('Erro ao buscar mais respostas.'))
      .finally(() => setThreadLoadingMore(false));
  };

  // Stop speech synthesis on unmount
  useEffect(() => {
    return () => {
      try { window.speechSynthesis?.cancel(); } catch {}
    };
  }, []);

  const handleSearchSubmit = (e?: React.FormEvent, overrideQ?: string) => {
    if (e) e.preventDefault();
    const q = (overrideQ ?? searchInput).trim();
    if (!q && !advFrom.trim() && !advExact.trim()) {
      setSubmittedSearch('');
      setSearchHasMore(false);
      return;
    }
    setActiveThreadUrl('');
    setProfileInfo(null);
    setErrorMsg('');
    setSearchHasMore(false);
    setProfileNextCursor('');
    setSearchInput(q);
    if (q.startsWith('@') && !q.includes(' ') && !advExact.trim() && !advExclude.trim() && !advFrom.trim()) {
      openProfile(q.slice(1));
      return;
    }
    if (q) {
      setRecentSearches(prev => [q, ...prev.filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 10));
      trackBehavior({ platform: 'x', action: 'search', query: q });
      setMastodonResults([]);
      if (showMastodon) {
        setMastodonLoading(true);
        fetch(`/api/fediverse/search?q=${encodeURIComponent(q)}`)
          .then(r => r.json())
          .then(d => setMastodonResults(Array.isArray(d.mastodonPosts) ? d.mastodonPosts : []))
          .catch(() => setMastodonResults([]))
          .finally(() => setMastodonLoading(false));
      }
    }
    if (q !== submittedSearch) {
      setTweets([]);
      setMatchedAccounts([]);
      setSearchTotalCount(0);
    }
    setSearchTab(advMedia === 'video' ? 'videos' : 'top');
    setSubmittedSearch(q);
    setNavSection('explore');
    setAdvApplyTick(t => t + 1);
  };

  const resetAdvancedFilters = () => {
    setAdvExact('');
    setAdvExclude('');
    setAdvFrom('');
    setAdvMedia('all');
    setAdvVerified(false);
    setAdvMinLikes('');
    setAdvExcludeRt(false);
    setAdvSort('top');
    setAdvApplyTick(t => t + 1);
  };

  const toggleMuteHandle = (handle: string) => {
    const clean = handle.replace(/^@/, '').toLowerCase();
    if (!clean) return;
    setMutedHandles(prev => {
      const exists = prev.includes(clean);
      const next = exists ? prev.filter(h => h !== clean) : [...prev, clean];
      if (hubHydratedRef.current) {
        saveHubScopePatch('x', { mutedHandles: next }, { explicitDelete: exists, immediate: true });
      }
      showToast(exists ? `@${clean} reativado no feed.` : `@${clean} silenciado.`);
      return next;
    });
  };

  const openProfile = (handle: string) => {
    const clean = handle.replace(/^@/, '').trim();
    if (!clean) return;
    if (clean.toLowerCase() === userProfile.handle.replace(/^@/, '').toLowerCase()) {
      switchNavSection('profile');
      return;
    }
    setActiveThreadUrl('');
    setProfileInfo(null);
    setTweets([]);
    setErrorMsg('');
    setProfileNextCursor('');
    setProfileSearch('');
    setSubmittedSearch('');
    setSearchHasMore(false);
    setProfileMode('other');
    setProfileHandle(clean);
    setProfileTab('tweets');
    setNavSection('profile');
    trackBehavior({ platform: 'x', action: 'open', creator: clean, title: `@${clean}` });
  };

  const handleHideTweet = (tw: XTweetItem) => {
    setHiddenTweetIds(prev => ({ ...prev, [tw.id]: true }));
    trackBehavior({
      platform: 'x',
      action: 'not_interested',
      itemId: tw.id,
      creator: String(tw.username || '').replace(/^@/, ''),
      text: tw.text?.slice(0, 200)
    });
    showToast('Post ocultado. O algoritmo vai evitar parecidos.');
  };

  const toggleMastodonSearch = () => {
    const next = !showMastodon;
    setShowMastodon(next);
    if (next && submittedSearch.trim() && mastodonResults.length === 0) {
      setMastodonLoading(true);
      fetch(`/api/fediverse/search?q=${encodeURIComponent(submittedSearch.trim())}`)
        .then(r => r.json())
        .then(d => setMastodonResults(Array.isArray(d.mastodonPosts) ? d.mastodonPosts : []))
        .catch(() => setMastodonResults([]))
        .finally(() => setMastodonLoading(false));
    }
  };

  const handleBookmarkTweet = (tw: XTweetItem) => {
    const targetUrl = tw.videoUrl || tw.url;
    onBookmarkVideo({
      isVideo: true,
      type: 'x',
      title: `${tw.fullname} (${tw.username}): ${tw.text.slice(0, 80) || 'Vídeo no X'}`,
      url: targetUrl,
      thumbnailUrl: tw.videoThumb || tw.images?.[0] || tw.avatar || '',
      duration: tw.videoUrl ? 'VÍDEO' : 'POST',
      resolution: '1080p',
      channelOrAuthor: tw.fullname || tw.username
    });
    trackBehavior({
      platform: 'x',
      action: 'save',
      itemId: tw.id,
      creator: String(tw.username || '').replace(/^@/, ''),
      text: tw.text?.slice(0, 200)
    });
    showToast('Salvo em Vídeos Favoritos!');
  };

  const handlePlayTweetModal = (tw: XTweetItem) => {
    if (!tw.videoUrl) {
      setActiveThreadUrl(tw.url);
      return;
    }
    onPlayVideoModal({
      id: tw.id,
      title: `${tw.fullname}: ${tw.text.slice(0, 72) || 'Vídeo X'}`,
      url: tw.videoUrl,
      thumbnailUrl: tw.videoThumb || tw.images?.[0] || tw.avatar || '',
      duration: '1080p',
      resolution: 'HD',
      channelOrAuthor: tw.fullname || tw.username,
      type: 'x',
      bookmarkedAt: Date.now()
    } as any);
  };

  const handleBatchSaveSelected = () => {
    const allPool = [...tweets, ...spacesVideos, ...userPosts];
    const picked = allPool.filter((t, idx, arr) => selectedTweetIds[t.id] && arr.findIndex(x => x.id === t.id) === idx);
    if (picked.length === 0) return;
    if (onBookmarkVideosBatch) {
      onBookmarkVideosBatch(picked.map(tw => ({
        url: tw.videoUrl || tw.url,
        title: `${tw.fullname}: ${tw.text.slice(0, 80) || 'Post no X'}`,
        thumbnailUrl: tw.videoThumb || tw.images?.[0] || tw.avatar || '',
        duration: tw.videoUrl ? 'VÍDEO' : 'POST',
        channelOrAuthor: tw.fullname || tw.username
      })));
    } else {
      picked.forEach(handleBookmarkTweet);
    }
    showToast(`${picked.length} item(ns) salvos nos favoritos!`);
    setSelectedTweetIds({});
    setSelectMode(false);
  };

  const handlePublishCompose = (e: React.FormEvent) => {
    e.preventDefault();
    if (!composeText.trim()) return;
    const cleanHandle = userProfile.handle.replace(/^@/, '') || 'omnibrowse';
    const newTw: XTweetItem = {
      id: `local-${Date.now()}`,
      fullname: userProfile.name || 'Meu Perfil',
      username: `@${cleanHandle}`,
      avatar: userProfile.avatar || getFallbackAvatar(cleanHandle),
      date: 'Agora',
      text: composeText.trim(),
      images: composeImage.trim() ? [composeImage.trim()] : [],
      replies: '0',
      retweets: '0',
      likes: '0',
      url: `https://x.com/${cleanHandle}/status/${Date.now()}`,
      verified: true
    };
    setUserPosts(prev => [newTw, ...prev]);
    setComposeText('');
    setComposeImage('');
    showToast('Publicado no seu perfil e timeline!');
  };

  const toggleLikeTweet = (tw: XTweetItem) => {
    const next = !likedIds[tw.id];
    setLikedIds(prev => ({ ...prev, [tw.id]: next }));
    setLikedTweets(prev => {
      const updated = next
        ? [tw, ...prev.filter(x => x.id !== tw.id)].slice(0, 200)
        : prev.filter(x => x.id !== tw.id);
      if (hubHydratedRef.current) {
        saveHubScopePatch('x', { likedTweets: updated }, { explicitDelete: !next, immediate: true });
      }
      return updated;
    });
    if (next) {
      trackBehavior({
        platform: 'x',
        action: 'like',
        itemId: tw.id,
        creator: String(tw.username || '').replace(/^@/, ''),
        text: tw.text?.slice(0, 200)
      });
    }
  };

  const toggleRetweetTweet = (tw: XTweetItem) => {
    const next = !retweetedIds[tw.id];
    setRetweetedIds(prev => ({ ...prev, [tw.id]: next }));
    setRetweetedTweets(prev => {
      const updated = next
        ? [tw, ...prev.filter(x => x.id !== tw.id)].slice(0, 200)
        : prev.filter(x => x.id !== tw.id);
      if (hubHydratedRef.current) {
        saveHubScopePatch('x', { retweetedTweets: updated }, { explicitDelete: !next, immediate: true });
      }
      return updated;
    });
    showToast(next ? 'Repostado e salvo na aba Reposts!' : 'Repost removido.');
  };

  const toggleJoinCommunity = (comm: XCommunityDef) => {
    setJoinedCommunityIds(prev => {
      const exists = prev.includes(comm.id);
      const next = exists ? prev.filter(id => id !== comm.id) : [...prev, comm.id];
      if (hubHydratedRef.current) {
        saveHubScopePatch('x', { joinedCommunityIds: next }, { explicitDelete: exists, immediate: true });
      }
      showToast(exists ? `Você saiu de ${comm.name}.` : `Agora você participa de ${comm.name}!`);
      return next;
    });
  };

  const speakBriefing = (id: string, text: string) => {
    try {
      const synth = window.speechSynthesis;
      if (!synth) {
        showToast('Leitor de áudio indisponível neste navegador.');
        return;
      }
      if (audioPlayingId === id) {
        synth.cancel();
        setAudioPlayingId(null);
        return;
      }
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'pt-BR';
      utter.rate = 1.05;
      utter.onend = () => setAudioPlayingId(null);
      utter.onerror = () => setAudioPlayingId(null);
      setAudioPlayingId(id);
      synth.speak(utter);
    } catch {
      setAudioPlayingId(null);
    }
  };

  const toggleNotebook = (tw: XTweetItem) => {
    setNotebookIds(prev => {
      const exists = prev.some(x => x.id === tw.id);
      const next = exists ? prev.filter(x => x.id !== tw.id) : [tw, ...prev];
      saveHubScopePatch('x', { notebookIds: next }, { explicitDelete: exists, immediate: true });
      if (!exists) {
        trackBehavior({
          platform: 'x',
          action: 'save',
          itemId: tw.id,
          creator: String(tw.username || '').replace(/^@/, ''),
          text: tw.text?.slice(0, 200)
        });
      }
      showToast(exists ? 'Removido do Caderno.' : 'Salvo no Caderno permanentemente!');
      return next;
    });
  };

  // Render interactive tweet text (@mention, #hashtag, URL) using React nodes
  const renderRichText = (text: string) => {
    if (!text) return null;
    const parts = text.split(/(\s+)/);
    return parts.map((part, idx) => {
      if (/^@[a-zA-Z0-9_]{1,30}/.test(part)) {
        const clean = part.replace(/[^a-zA-Z0-9_@].*$/, '').slice(1);
        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => { e.stopPropagation(); openProfile(clean); }}
            className="text-sky-400 hover:underline font-medium inline"
          >
            {part}
          </button>
        );
      }
      if (/^#[a-zA-Z0-9_\u00C0-\u017F]+/.test(part)) {
        const cleanTag = part.replace(/[.,!?;:]+$/, '');
        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => { e.stopPropagation(); handleSearchSubmit(undefined, cleanTag); }}
            className="text-sky-400 hover:underline font-medium inline"
          >
            {part}
          </button>
        );
      }
      if (/^https?:\/\/\S+/.test(part)) {
        const cleanUrl = part.replace(/[.,!?;)]+$/, '');
        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => { e.stopPropagation(); onNavigate(cleanUrl); }}
            className="text-sky-400 hover:underline break-all inline"
          >
            {part}
          </button>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const renderTweetCard = (tw: XTweetItem) => {
    const isLiked = !!likedIds[tw.id];
    const isRetweeted = !!retweetedIds[tw.id];
    const isSavedNotebook = notebookIds.some(x => x.id === tw.id);
    const isSelected = !!selectedTweetIds[tw.id];
    const showContextNote = tw.text.length > 140 || /URGENTE|OFICIAL|NASA|G1|OPENAI/i.test(tw.text + tw.fullname);

    return (
      <article
        key={tw.id}
        onMouseEnter={() => prefetchXThread(tw.url, 'relevant')}
        onClick={() => {
          if (selectMode) {
            setSelectedTweetIds(prev => ({ ...prev, [tw.id]: !prev[tw.id] }));
          } else {
            openThread(tw.url, tw);
          }
        }}
        className={`omni-feed-card px-4 py-3.5 border-b border-white/[0.08] hover:bg-white/[0.025] transition-colors cursor-pointer ${
          isSelected ? 'bg-sky-500/10 ring-1 ring-inset ring-sky-500/40' : ''
        }`}
      >
        {(tw.isPinned || tw.retweetedBy) && (
          <div className="flex items-center gap-1.5 text-xs text-zinc-400 mb-1.5 pl-9 font-medium">
            {tw.isPinned ? <Pin className="w-3.5 h-3.5 text-zinc-400" /> : <Repeat2 className="w-3.5 h-3.5 text-emerald-400" />}
            <span>{tw.isPinned ? 'Post fixado' : `Repostado por ${tw.retweetedBy}`}</span>
          </div>
        )}

        <div className="flex gap-3">
          {selectMode && (
            <div className="pt-1 shrink-0" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setSelectedTweetIds(prev => ({ ...prev, [tw.id]: !prev[tw.id] }))}
                className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${
                  isSelected ? 'bg-sky-500 border-sky-400 text-white' : 'border-zinc-600 bg-zinc-900'
                }`}
              >
                {isSelected && <Check className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); openProfile(tw.username); }}
            className="shrink-0 self-start"
          >
            <img
              src={tw.avatar || getFallbackAvatar(tw.username || tw.fullname)}
              alt={tw.fullname}
              onError={(e) => { (e.currentTarget as HTMLImageElement).src = getFallbackAvatar(tw.username); }}
              className="w-10 h-10 rounded-full object-cover bg-zinc-800 border border-white/10"
            />
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); openProfile(tw.username); }}
                  className="font-semibold text-[15px] text-zinc-100 hover:underline truncate flex items-center gap-1"
                >
                  <span className="truncate">{tw.fullname}</span>
                  {tw.verified && (
                    <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />
                  )}
                </button>
                <span className="text-sm text-zinc-500 truncate">{tw.username}</span>
                {tw.date && <span className="text-sm text-zinc-500">· {tw.date}</span>}
              </div>

              <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => handleBookmarkTweet(tw)}
                  title="Salvar em Vídeos Favoritos"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-amber-400 hover:bg-white/5 transition-colors"
                >
                  <Star className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleHideTweet(tw)}
                  title="Não tenho interesse"
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-white/5 transition-colors"
                >
                  <EyeOff className="w-4 h-4" />
                </button>
              </div>
            </div>

            {tw.text && (
              <div className="mt-1 text-[15px] leading-relaxed text-zinc-100 whitespace-pre-wrap break-words">
                {renderRichText(tw.text)}
              </div>
            )}

            {/* Video Attachment */}
            {tw.videoUrl && (
              <InlineXVideo
                src={tw.videoUrl}
                isHls={tw.isHls}
                poster={tw.videoThumb}
                statusUrl={tw.url}
              />
            )}

            {/* Image Grid */}
            {!tw.videoUrl && tw.images && tw.images.length > 0 && (
              <div
                className={`mt-2.5 grid gap-1.5 rounded-2xl overflow-hidden border border-white/10 ${
                  tw.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                }`}
                onClick={(e) => e.stopPropagation()}
              >
                {tw.images.slice(0, 4).map((img, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxState({
                        images: tw.images!,
                        index: i,
                        caption: `${tw.fullname} (${tw.username}) — ${tw.text.slice(0, 120)}`
                      });
                    }}
                    title="Abrir foto em tela cheia com zoom"
                    className="relative group overflow-hidden bg-zinc-900 cursor-zoom-in block w-full text-left"
                  >
                    <img
                      src={img}
                      alt="Mídia do post"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className={`w-full object-cover bg-zinc-900 transition-transform duration-200 group-hover:scale-[1.02] ${
                        tw.images!.length === 1 ? 'max-h-[420px]' : 'h-48'
                      }`}
                    />
                  </button>
                ))}
              </div>
            )}

            {/* Quote Tweet */}
            {tw.quote && (tw.quote.text || tw.quote.image) && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  if (tw.quote?.url) openThread(tw.quote.url);
                }}
                className="mt-2.5 p-3 rounded-xl bg-white/[0.03] border border-white/10 hover:border-white/20 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-xs text-zinc-400 mb-1">
                  <span className="font-semibold text-zinc-200">{tw.quote.fullname || 'Post citado'}</span>
                  {tw.quote.username && <span>{tw.quote.username}</span>}
                </div>
                {tw.quote.text && <p className="text-sm text-zinc-300 line-clamp-3">{tw.quote.text}</p>}
                {tw.quote.image && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxState({
                        images: [tw.quote!.image!],
                        index: 0,
                        caption: `${tw.quote?.fullname || 'Post citado'} ${tw.quote?.username || ''}`
                      });
                    }}
                    className="mt-2 w-full rounded-lg overflow-hidden border border-white/10 cursor-zoom-in block"
                  >
                    <img
                      src={tw.quote.image}
                      alt="Imagem citada"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full max-h-56 object-cover bg-zinc-900"
                    />
                  </button>
                )}
              </div>
            )}

            {/* Context & Notes Verification Box */}
            {showContextNote && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedNotes(prev => ({ ...prev, [tw.id]: !prev[tw.id] }));
                }}
                className="mt-2.5 rounded-xl bg-sky-500/[0.06] border border-sky-500/20 px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between text-sky-300 font-medium">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Context & Notes — Verificação rápida
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    {expandedNotes[tw.id] ? 'Ocultar' : 'Ver fonte'}
                  </span>
                </div>
                {expandedNotes[tw.id] && (
                  <p className="mt-1.5 text-zinc-300 leading-relaxed">
                    Publicação indexada diretamente de {tw.username}. Clique no link original para inspecionar o fio completo ou verifique fontes oficiais no Explorar.
                  </p>
                )}
              </div>
            )}

            {/* Action Bar */}
            <div
              className="mt-3 flex items-center justify-between max-w-md text-zinc-400 text-xs"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => openThread(tw.url, tw)}
                className="flex items-center gap-1.5 hover:text-sky-400 transition-colors py-1 px-1.5 rounded-lg hover:bg-sky-500/10 tabular-nums"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{tw.replies || '0'}</span>
              </button>

              <button
                type="button"
                onClick={() => toggleRetweetTweet(tw)}
                className={`flex items-center gap-1.5 transition-colors py-1 px-1.5 rounded-lg hover:bg-emerald-500/10 tabular-nums ${
                  isRetweeted ? 'text-emerald-400 font-semibold' : 'hover:text-emerald-400'
                }`}
              >
                <Repeat2 className="w-4 h-4" />
                <span>{tw.retweets || '0'}</span>
              </button>

              <button
                type="button"
                onClick={() => toggleLikeTweet(tw)}
                className={`flex items-center gap-1.5 transition-colors py-1 px-1.5 rounded-lg hover:bg-rose-500/10 tabular-nums ${
                  isLiked ? 'text-rose-400 font-semibold' : 'hover:text-rose-400'
                }`}
              >
                <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                <span>{tw.likes || '0'}</span>
              </button>

              <button
                type="button"
                onClick={() => toggleNotebook(tw)}
                title="Salvar no Caderno"
                className={`flex items-center gap-1 transition-colors py-1 px-1.5 rounded-lg hover:bg-sky-500/10 ${
                  isSavedNotebook ? 'text-sky-400' : 'hover:text-sky-400'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${isSavedNotebook ? 'fill-current' : ''}`} />
              </button>

              {formatCompactCount(tw.views) && (
                <span className="hidden sm:flex items-center gap-1 py-1 px-1 text-zinc-500" title="Visualizações">
                  <Eye className="w-3.5 h-3.5" />
                  <span>{formatCompactCount(tw.views)}</span>
                </span>
              )}

              <button
                type="button"
                onClick={() => {
                  try { navigator.clipboard?.writeText(tw.url); } catch {}
                  onBookmarkLink?.(tw.url, `${tw.fullname}: ${tw.text.slice(0, 50)}`);
                  showToast('Link copiado e adicionado aos favoritos!');
                }}
                title="Copiar e favoritar link"
                className="flex items-center gap-1 hover:text-sky-400 transition-colors py-1 px-1.5 rounded-lg hover:bg-sky-500/10"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  };

  const displayedTimeline = useMemo(() => {
    let merged = navSection === 'home' && !hasActiveSearchQuery ? [...userPosts, ...tweets] : tweets;
    merged = merged.filter(t => !hiddenTweetIds[t.id]);
    if (navSection !== 'profile' && mutedHandles.length > 0) {
      const mutedSet = new Set(mutedHandles);
      merged = merged.filter(t => !mutedSet.has(String(t.username || '').replace(/^@/, '').toLowerCase()));
    }
    if (navSection === 'profile' && profileSearch.trim()) {
      const needle = profileSearch.trim().toLowerCase();
      merged = merged.filter(t =>
        (t.text || '').toLowerCase().includes(needle) ||
        (t.date || '').toLowerCase().includes(needle) ||
        (t.fullname || '').toLowerCase().includes(needle)
      );
    }
    if (navSection === 'explore' && hasActiveSearchQuery) {
      if (searchTab === 'videos') {
        return merged.filter(t => Boolean(t.videoUrl));
      }
      if (searchTab === 'media') {
        return merged.filter(t => Boolean(t.videoUrl) || (t.images && t.images.length > 0));
      }
    }
    return merged;
  }, [tweets, userPosts, navSection, hasActiveSearchQuery, searchTab, mutedHandles, profileSearch, hiddenTweetIds]);

  const selectedCount = Object.values(selectedTweetIds).filter(Boolean).length;
  const activeDm = dmThreads.find(d => d.id === activeDmId) || dmThreads[0];
  const activeCustomList = customLists.find(l => l.id === activeListId) || customLists[0];

  return (
    <div className="w-full h-full bg-[#0F1117] text-zinc-100 flex flex-col overflow-hidden select-text">
      {/* Top Global Sticky Bar */}
      <header className="shrink-0 h-14 px-3 sm:px-5 border-b border-white/[0.08] bg-[#0F1117] flex items-center justify-between gap-3 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => { setNavSection('home'); setSubmittedSearch(''); setSearchInput(''); }}
            className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center font-black text-lg text-white shrink-0"
            title="X Town Square Início"
          >
            𝕏
          </button>
          <div className="hidden sm:flex flex-col leading-tight">
            <span className="text-sm font-bold tracking-tight text-white">X · Town Square</span>
            <span className="text-[11px] text-zinc-400">Tempo real · Sem login</span>
          </div>
        </div>

        {/* Central Pill Search */}
        <form onSubmit={(e) => handleSearchSubmit(e)} className="flex-1 max-w-xl relative flex items-center">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder='Buscar assuntos, @perfis, #tags, from:@user, "exato", has:videos...'
            className="w-full h-9 pl-10 pr-20 rounded-full bg-[#161922] border border-white/10 focus:border-sky-500/60 focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-500"
          />
          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
            {searchInput && (
              <button
                type="button"
                onClick={() => { setSearchInput(''); setSubmittedSearch(''); setSearchHasMore(false); }}
                title="Limpar busca"
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAdvancedSearch(v => !v)}
              title="Busca Avançada do X"
              className={`h-6 px-2 rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                showAdvancedSearch || activeFilterCount > 0
                  ? 'bg-sky-500/25 text-sky-300 border border-sky-400/40'
                  : 'text-zinc-400 hover:text-white hover:bg-white/10 border border-transparent'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {activeFilterCount > 0 && <span>{activeFilterCount}</span>}
            </button>
          </div>
        </form>

        {/* Right Header Utilities */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSelectMode(v => !v)}
            className={`h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors ${
              selectMode
                ? 'bg-sky-500 text-white border-sky-400'
                : 'bg-white/[0.05] hover:bg-white/[0.1] text-zinc-200 border-white/10'
            }`}
            title="Selecionar vários vídeos ou posts"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Selecionar</span>
          </button>

          <button
            type="button"
            onClick={() => (navSection === 'spaces' && spacesTab === 'videos' ? fetchSpacesVideos() : fetchMainContent())}
            className="h-8 w-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center justify-center text-zinc-300"
            title="Atualizar feed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${(loading || spacesLoading) ? 'animate-spin text-sky-400' : ''}`} />
          </button>

          {onOpenRawWeb && (
            <button
              type="button"
              onClick={onOpenRawWeb}
              className="hidden sm:flex h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 items-center gap-1.5 text-xs text-zinc-300"
              title="Modo Web Direto"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Web</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenRealBrowser}
            className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center gap-1.5 text-xs text-zinc-300"
            title="Abrir modo navegador interativo"
          >
            <Film className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden lg:inline">Real</span>
          </button>
        </div>
      </header>

      {/* Collapsible X Advanced Search Drawer */}
      {showAdvancedSearch && (
        <div className="shrink-0 bg-[#121620] border-b border-white/10 px-4 py-3 z-20 shadow-xl">
          <div className="max-w-4xl mx-auto space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-white uppercase tracking-wide">
                <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
                <span>Busca Avançada do X</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAdvancedSearch(false)}
                className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <input
                type="text"
                value={advExact}
                onChange={(e) => setAdvExact(e.target.value)}
                placeholder='Frase exata (ex: "copa do mundo")'
                className="h-8 px-3 rounded-lg bg-[#0F1117] border border-white/10 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
              />
              <input
                type="text"
                value={advExclude}
                onChange={(e) => setAdvExclude(e.target.value)}
                placeholder="Excluir palavras (ex: bet, promo)"
                className="h-8 px-3 rounded-lg bg-[#0F1117] border border-white/10 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
              />
              <input
                type="text"
                value={advFrom}
                onChange={(e) => setAdvFrom(e.target.value)}
                placeholder="Da conta @usuario (ex: NASA)"
                className="h-8 px-3 rounded-lg bg-[#0F1117] border border-white/10 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
              />
              <input
                type="number"
                min={0}
                value={advMinLikes}
                onChange={(e) => setAdvMinLikes(e.target.value)}
                placeholder="Mínimo de curtidas (ex: 100)"
                className="h-8 px-3 rounded-lg bg-[#0F1117] border border-white/10 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={advMedia}
                  onChange={(e) => setAdvMedia(e.target.value as any)}
                  className="h-8 px-2.5 rounded-lg bg-[#0F1117] border border-white/10 text-zinc-200 focus:outline-none focus:border-sky-500"
                >
                  <option value="all">Qualquer mídia</option>
                  <option value="video">Somente vídeos</option>
                  <option value="image">Somente imagens</option>
                  <option value="media">Vídeos ou imagens</option>
                </select>
                <select
                  value={advSort}
                  onChange={(e) => setAdvSort(e.target.value as any)}
                  className="h-8 px-2.5 rounded-lg bg-[#0F1117] border border-white/10 text-zinc-200 focus:outline-none focus:border-sky-500"
                >
                  <option value="top">Ordenar: Relevância</option>
                  <option value="latest">Ordenar: Mais recentes</option>
                  <option value="likes">Ordenar: Mais curtidos</option>
                  <option value="retweets">Ordenar: Mais repostados</option>
                  <option value="replies">Ordenar: Mais respondidos</option>
                </select>
                <label className="flex items-center gap-1.5 text-zinc-300 cursor-pointer px-2 py-1 rounded-lg bg-[#0F1117] border border-white/10">
                  <input
                    type="checkbox"
                    checked={advVerified}
                    onChange={(e) => setAdvVerified(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>Só verificados</span>
                </label>
                <label className="flex items-center gap-1.5 text-zinc-300 cursor-pointer px-2 py-1 rounded-lg bg-[#0F1117] border border-white/10">
                  <input
                    type="checkbox"
                    checked={advExcludeRt}
                    onChange={(e) => setAdvExcludeRt(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>Sem reposts (RT)</span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetAdvancedFilters}
                  className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-300"
                >
                  Limpar filtros
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleSearchSubmit();
                    setShowAdvancedSearch(false);
                  }}
                  className="h-8 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-bold text-white"
                >
                  Aplicar busca
                </button>
              </div>
            </div>

            {recentSearches.length > 0 && (
              <div className="pt-2 border-t border-white/[0.06] flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-zinc-500 flex items-center gap-1">
                  <History className="w-3 h-3" /> Recentes:
                </span>
                {recentSearches.slice(0, 8).map(term => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => { handleSearchSubmit(undefined, term); setShowAdvancedSearch(false); }}
                    className="px-2.5 py-0.5 rounded-full bg-white/[0.06] hover:bg-sky-500/20 text-[11px] text-zinc-300 hover:text-sky-200 border border-white/10"
                  >
                    {term}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setRecentSearches([]);
                    saveHubScopePatch('x', { recentSearches: [] }, { explicitDelete: true, immediate: true });
                  }}
                  className="ml-auto text-[11px] text-zinc-500 hover:text-rose-400 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" /> Limpar
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Section Strip */}
      <nav className="lg:hidden shrink-0 flex items-center gap-1.5 px-3 py-2 border-b border-white/[0.08] bg-[#12151D] overflow-x-auto no-scrollbar">
        {[
          { id: 'home', label: 'Início', icon: Home },
          { id: 'explore', label: 'Explorar', icon: Compass },
          { id: 'notifications', label: 'Notificações', icon: Bell },
          { id: 'spaces', label: 'Spaces', icon: Radio },
          { id: 'communities', label: 'Comunidades', icon: Users },
          { id: 'liked', label: 'Curtidos', icon: Heart },
          { id: 'reposts', label: 'Reposts', icon: Repeat2 },
          { id: 'following', label: 'Seguindo', icon: UserCheck },
          { id: 'notebook', label: 'Caderno', icon: BookOpen },
          { id: 'history', label: 'Histórico', icon: History },
          { id: 'lists', label: 'Listas', icon: List },
          { id: 'messages', label: 'Mensagens', icon: Mail },
          { id: 'profile', label: 'Perfil', icon: User }
        ].map(item => {
          const Icon = item.icon;
          const active = !activeThreadUrl && navSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchNavSection(item.id as NavSection)}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                active ? 'bg-sky-500 text-white' : 'bg-white/[0.05] text-zinc-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* 3-Column Desktop Workspace */}
      <div className="flex-1 min-h-0 flex justify-center overflow-hidden">
        <div className="w-full max-w-[1360px] flex min-h-0">
          {/* LEFT RAIL */}
          <aside className="hidden lg:flex flex-col justify-between w-[236px] shrink-0 border-r border-white/[0.08] px-3 py-3 overflow-y-auto">
            <div className="space-y-0.5">
              {[
                { id: 'home', label: 'Início', icon: Home },
                { id: 'explore', label: 'Explorar', icon: Compass },
                { id: 'notifications', label: 'Notificações', icon: Bell },
                { id: 'messages', label: 'Mensagens', icon: Mail },
                { id: 'spaces', label: 'Spaces', icon: Radio, badge: 'Vídeos' },
                { id: 'lists', label: 'Listas', icon: List },
                { id: 'communities', label: 'Comunidades', icon: Users, badge: String(X_COMMUNITIES_CATALOG.length + customCommunities.length) },
                { id: 'liked', label: 'Curtidos', icon: Heart, badge: likedTweets.length > 0 ? String(likedTweets.length) : undefined },
                { id: 'reposts', label: 'Reposts', icon: Repeat2, badge: retweetedTweets.length > 0 ? String(retweetedTweets.length) : undefined },
                { id: 'following', label: 'Seguindo', icon: UserCheck },
                { id: 'notebook', label: 'Caderno', icon: BookOpen, badge: notebookIds.length > 0 ? String(notebookIds.length) : undefined },
                { id: 'history', label: 'Histórico', icon: History },
                { id: 'profile', label: 'Perfil', icon: User }
              ].map(item => {
                const Icon = item.icon;
                const active = !activeThreadUrl && navSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => switchNavSection(item.id as NavSection)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[14px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-sky-500/15 text-sky-400 font-semibold border border-sky-500/25'
                        : 'text-zinc-300 hover:bg-white/[0.05] hover:text-white border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-[18px] h-[18px] shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  switchNavSection('spaces');
                  setSpacesTab('videos');
                }}
                className="w-full mt-3 h-10 rounded-xl bg-sky-500 hover:bg-sky-400 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Video className="w-4 h-4" />
                <span>Explorar Vídeos</span>
              </button>
            </div>

            {/* Bottom Personal Profile Card (ALWAYS opens YOUR profile, never @g1!) */}
            <button
              type="button"
              onClick={() => switchNavSection('profile')}
              className="mt-3 p-2.5 rounded-xl bg-[#161922] hover:bg-[#1E222D] border border-white/[0.08] flex items-center gap-2.5 text-left transition-colors"
            >
              <img
                src={userProfile.avatar || getFallbackAvatar(userProfile.handle || userProfile.name)}
                alt={userProfile.name}
                referrerPolicy="no-referrer"
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = getFallbackAvatar(userProfile.handle); }}
                className="w-9 h-9 rounded-full shrink-0 object-cover bg-zinc-800"
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white truncate flex items-center gap-1">
                  <span className="truncate">{userProfile.name}</span>
                  <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                </div>
                <div className="text-xs text-zinc-400 truncate">{userProfile.handle}</div>
              </div>
            </button>
          </aside>

          {/* CENTER TIMELINE / WORKSPACE */}
          <main ref={mainScrollRef} className="omni-scroll flex-1 min-w-0 border-r border-white/[0.08] overflow-y-auto bg-[#0F1117]">
            {/* 0. INLINE POST + REAL COMMENTS VIEW (Same column, never a small popup modal) */}
            {activeThreadUrl ? (
              <InlineThreadView
                threadMain={threadMain}
                threadItems={threadItems}
                threadReplies={threadReplies}
                localReplies={localReplies[activeThreadUrl] || []}
                threadLoading={threadLoading}
                threadLoadingMore={threadLoadingMore}
                threadError={threadError}
                threadSort={threadSort}
                threadHasMore={threadHasMore}
                replyDraft={replyDraft}
                canGoBackStack={threadStack.length > 0}
                isLiked={Boolean(threadMain && likedIds[threadMain.id])}
                isRetweeted={Boolean(threadMain && retweetedIds[threadMain.id])}
                isSavedNotebook={Boolean(threadMain && notebookIds.some(x => x.id === threadMain.id))}
                userAvatar={userProfile.avatar || getFallbackAvatar(userProfile.handle || userProfile.name)}
                userName={userProfile.name}
                userHandle={userProfile.handle}
                onBack={handleCloseOrBackThread}
                onSortChange={(s) => setThreadSort(s)}
                onRetry={() => setThreadReloadTick(t => t + 1)}
                onLoadMore={loadMoreThreadReplies}
                onReplyDraftChange={setReplyDraft}
                onSubmitReply={(e) => {
                  e.preventDefault();
                  if (!replyDraft.trim()) return;
                  const key = activeThreadUrl;
                  const cleanH = userProfile.handle.replace(/^@/, '') || 'omnibrowse';
                  const newReply: XTweetItem = {
                    id: `reply-${Date.now()}`,
                    fullname: userProfile.name,
                    username: `@${cleanH}`,
                    avatar: userProfile.avatar || getFallbackAvatar(cleanH),
                    date: 'Agora',
                    text: replyDraft.trim(),
                    replies: '0',
                    retweets: '0',
                    likes: '0',
                    url: key
                  };
                  setLocalReplies(prev => {
                    const next = { ...prev, [key]: [newReply, ...(prev[key] || [])] };
                    if (hubHydratedRef.current) {
                      saveHubScopePatch('x', { localReplies: next }, { immediate: true });
                    }
                    return next;
                  });
                  setReplyDraft('');
                  showToast('Resposta salva permanentemente!');
                }}
                onToggleLike={toggleLikeTweet}
                onToggleRetweet={toggleRetweetTweet}
                onToggleNotebook={toggleNotebook}
                onShare={(tw) => {
                  try { navigator.clipboard?.writeText(tw.url); } catch {}
                  onBookmarkLink?.(tw.url, `${tw.fullname}: ${tw.text.slice(0, 50)}`);
                  showToast('Link copiado e adicionado aos favoritos!');
                }}
                onOpenProfile={openProfile}
                onOpenThread={openThread}
                onOpenLightbox={(images, index, caption) => setLightboxState({ images, index, caption })}
                renderRichText={renderRichText}
                renderInlineVideo={(tw) => (
                  <InlineXVideo
                    src={tw.videoUrl!}
                    isHls={tw.isHls}
                    poster={tw.videoThumb}
                    statusUrl={tw.url}
                    eager
                  />
                )}
                renderTweetCard={renderTweetCard}
                getFallbackAvatar={getFallbackAvatar}
                formatCompactCount={formatCompactCount}
              />
            ) : navSection === 'spaces' ? (
              <div>
                <div className="sticky top-0 z-10 bg-[#0F1117] border-b border-white/[0.08] px-4 pt-3.5">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div>
                      <h2 className="text-lg font-bold text-white flex items-center gap-2">
                        <Radio className="w-5 h-5 text-sky-400" />
                        <span>X Spaces & Vídeo Feed</span>
                      </h2>
                      <p className="text-xs text-zinc-400">
                        Vídeos reais de múltiplos criadores, briefings em áudio e salas ao vivo
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={fetchSpacesVideos}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200 flex items-center gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${spacesLoading ? 'animate-spin' : ''}`} />
                      <span>Atualizar</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-6 text-sm font-medium">
                    {[
                      { id: 'videos', label: 'Vídeos', count: spacesVideos.length },
                      { id: 'audio', label: 'Áudio & Briefings' },
                      { id: 'live', label: 'Salas Ao Vivo', count: LIVE_SPACES_ROOMS.length }
                    ].map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setSpacesTab(tab.id as SpacesTab)}
                        className={`pb-2.5 border-b-2 transition-colors flex items-center gap-1.5 ${
                          spacesTab === tab.id
                            ? 'border-sky-400 text-white'
                            : 'border-transparent text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <span>{tab.label}</span>
                        {typeof tab.count === 'number' && tab.count > 0 && (
                          <span className="text-[11px] px-1.5 py-0.2 rounded bg-white/10 text-zinc-300">
                            {tab.count}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                {spacesTab === 'videos' && (
                  <div>
                    {spacesLoading && spacesVideos.length === 0 ? (
                      <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
                        <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
                        <span className="text-sm">Carregando vídeos HD de vários criadores...</span>
                      </div>
                    ) : spacesVideos.length === 0 ? (
                      <div className="py-14 px-6 text-center text-zinc-400 space-y-3">
                        <Video className="w-10 h-10 mx-auto text-zinc-600" />
                        <p className="text-sm">Nenhum vídeo em buffer ainda. Clique para recarregar o feed de vídeos.</p>
                        <button
                          type="button"
                          onClick={fetchSpacesVideos}
                          className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-sm font-medium"
                        >
                          Carregar Vídeos Agora
                        </button>
                      </div>
                    ) : (
                      spacesVideos.map(renderTweetCard)
                    )}
                  </div>
                )}

                {spacesTab === 'audio' && (
                  <div className="p-4 space-y-3">
                    <div className="p-4 rounded-2xl bg-gradient-to-br from-sky-500/15 to-indigo-500/10 border border-sky-500/25">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold uppercase tracking-wider text-sky-300">Daily Audio Digest</div>
                          <h3 className="text-base font-bold text-white mt-0.5">Ouvir resumo falado dos tópicos em alta</h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const headlineText = (tweets.slice(0, 4).map(t => `${t.fullname} publicou: ${t.text}`).join('. ')) ||
                              'Destaques do dia no X Town Square em tecnologia, esportes e notícias do Brasil.';
                            speakBriefing('spaces-digest', headlineText);
                          }}
                          className="h-10 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-sm font-semibold flex items-center gap-2 shrink-0"
                        >
                          {audioPlayingId === 'spaces-digest' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                          <span>{audioPlayingId === 'spaces-digest' ? 'Pausar' : 'Reproduzir'}</span>
                        </button>
                      </div>
                    </div>

                    {(tweets.slice(0, 8)).map(tw => (
                      <div key={tw.id} className="p-3.5 rounded-xl bg-[#161922] border border-white/[0.08] flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-sky-400">{tw.fullname} · {tw.username}</div>
                          <p className="text-sm text-zinc-200 mt-1 line-clamp-2">{tw.text}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => speakBriefing(`audio-${tw.id}`, `${tw.fullname} diz: ${tw.text}`)}
                          className="shrink-0 p-2 rounded-lg bg-white/[0.06] hover:bg-sky-500/20 text-zinc-200 hover:text-sky-300"
                          title="Ouvir briefing"
                        >
                          {audioPlayingId === `audio-${tw.id}` ? <Pause className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {spacesTab === 'live' && (
                  <div className="p-4 space-y-3">
                    {LIVE_SPACES_ROOMS.map(room => {
                      const joined = joinedLiveRoomId === room.id;
                      return (
                        <div key={room.id} className="p-4 rounded-2xl bg-[#161922] border border-white/[0.08] space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-400 uppercase tracking-wide">
                                <Radio className="w-3.5 h-3.5 animate-pulse" />
                                <span>Ao Vivo · {room.topic}</span>
                              </span>
                              <h3 className="text-base font-bold text-white mt-1">{room.title}</h3>
                              <p className="text-xs text-zinc-400 mt-0.5">
                                Host: {room.host} ({room.handle}) · {room.listeners.toLocaleString('pt-BR')} ouvindo agora
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setJoinedLiveRoomId(joined ? null : room.id)}
                              className={`px-3.5 py-2 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                                joined
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-sky-500 hover:bg-sky-400 text-white'
                              }`}
                            >
                              {joined ? 'Ouvindo Sala' : 'Entrar no Space'}
                            </button>
                          </div>
                          {joined && (
                            <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between gap-2 text-xs text-zinc-300">
                              <span>Transmitindo áudio da discussão sobre {room.topic}.</span>
                              <button
                                type="button"
                                onClick={() => handleSearchSubmit(undefined, room.query)}
                                className="text-sky-400 hover:underline font-medium"
                              >
                                Ver posts do tema →
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : navSection === 'messages' ? (
              /* 2. MESSAGES WORKSPACE */
              <div className="flex flex-col sm:flex-row h-full min-h-[420px]">
                <div className="sm:w-64 border-b sm:border-b-0 sm:border-r border-white/[0.08] divide-y divide-white/[0.06]">
                  <div className="p-3.5 font-bold text-white text-sm">Mensagens Diretas</div>
                  {dmThreads.map(dm => (
                    <button
                      key={dm.id}
                      type="button"
                      onClick={() => setActiveDmId(dm.id)}
                      className={`w-full p-3.5 text-left transition-colors ${
                        activeDmId === dm.id ? 'bg-sky-500/10' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="text-sm font-semibold text-white">{dm.name}</div>
                      <div className="text-xs text-zinc-400 truncate">{dm.handle}</div>
                      <div className="text-xs text-zinc-500 truncate mt-1">
                        {dm.messages[dm.messages.length - 1]?.text}
                      </div>
                    </button>
                  ))}
                </div>
                <div className="flex-1 flex flex-col min-h-[320px]">
                  <div className="p-3.5 border-b border-white/[0.08] flex items-center justify-between">
                    <div>
                      <div className="text-sm font-bold text-white">{activeDm.name}</div>
                      <div className="text-xs text-zinc-400">{activeDm.handle}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openProfile(activeDm.handle)}
                      className="text-xs text-sky-400 hover:underline"
                    >
                      Ver perfil
                    </button>
                  </div>
                  <div className="flex-1 p-4 space-y-2.5 overflow-y-auto">
                    {activeDm.messages.map((m, idx) => (
                      <div key={idx} className={`flex ${m.fromMe ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[80%] px-3.5 py-2 rounded-2xl text-sm ${
                          m.fromMe ? 'bg-sky-500 text-white' : 'bg-[#1A1E29] text-zinc-100 border border-white/10'
                        }`}>
                          <div>{m.text}</div>
                          <div className="text-[10px] opacity-70 mt-1 text-right">{m.time}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!dmInput.trim()) return;
                      const txt = dmInput.trim();
                      setDmThreads(prev => prev.map(t => t.id === activeDm.id ? {
                        ...t,
                        messages: [...t.messages, { fromMe: true, text: txt, time: 'Agora' }]
                      } : t));
                      setDmInput('');
                    }}
                    className="p-3 border-t border-white/[0.08] flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={dmInput}
                      onChange={(e) => setDmInput(e.target.value)}
                      placeholder="Escreva uma mensagem..."
                      className="flex-1 h-9 px-3.5 rounded-xl bg-[#161922] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="submit"
                      className="h-9 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-sm font-medium flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Enviar</span>
                    </button>
                  </form>
                </div>
              </div>
            ) : navSection === 'lists' ? (
              /* 3. LISTS WORKSPACE */
              <div className="p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-white flex items-center gap-2">
                    <List className="w-5 h-5 text-sky-400" />
                    <span>Suas Listas Personalizadas</span>
                  </h2>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newListName.trim()) return;
                    const created = { id: `list-${Date.now()}`, name: newListName.trim(), handles: ['g1', 'NASA'] };
                    setCustomLists(prev => [created, ...prev]);
                    setActiveListId(created.id);
                    setNewListName('');
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={newListName}
                    onChange={(e) => setNewListName(e.target.value)}
                    placeholder="Nova lista (ex: Mercado Financeiro)..."
                    className="flex-1 h-9 px-3.5 rounded-xl bg-[#161922] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="submit"
                    className="h-9 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-sm font-medium flex items-center gap-1"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Criar</span>
                  </button>
                </form>

                <div className="flex flex-wrap gap-2">
                  {customLists.map(l => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setActiveListId(l.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        activeCustomList?.id === l.id
                          ? 'bg-sky-500 text-white border-sky-400'
                          : 'bg-[#161922] text-zinc-300 border-white/10 hover:border-white/25'
                      }`}
                    >
                      {l.name} ({l.handles.length})
                    </button>
                  ))}
                </div>

                {activeCustomList && (
                  <div className="p-4 rounded-2xl bg-[#161922] border border-white/[0.08] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-white">{activeCustomList.name}</h3>
                      <button
                        type="button"
                        onClick={() => handleSearchSubmit(undefined, activeCustomList.handles.slice(0, 2).join(' '))}
                        className="text-xs text-sky-400 hover:underline font-medium"
                      >
                        Buscar posts desta lista →
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {activeCustomList.handles.map(h => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => openProfile(h)}
                          className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-sky-500/15 border border-white/10 text-xs text-zinc-200 hover:text-sky-300"
                        >
                          @{h}
                        </button>
                      ))}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = newListHandle.trim().replace(/^@/, '');
                        if (!clean) return;
                        setCustomLists(prev => prev.map(l => l.id === activeCustomList.id ? {
                          ...l,
                          handles: l.handles.includes(clean) ? l.handles : [...l.handles, clean]
                        } : l));
                        setNewListHandle('');
                      }}
                      className="flex gap-2 pt-2 border-t border-white/[0.06]"
                    >
                      <input
                        type="text"
                        value={newListHandle}
                        onChange={(e) => setNewListHandle(e.target.value)}
                        placeholder="Adicionar @arroba à lista..."
                        className="flex-1 h-8 px-3 rounded-lg bg-[#0F1117] border border-white/10 text-xs text-white"
                      />
                      <button
                        type="submit"
                        className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white"
                      >
                        Adicionar
                      </button>
                    </form>
                  </div>
                )}
              </div>
            ) : navSection === 'communities' ? (
              /* 4. EXPANDED COMMUNITIES WORKSPACE (22+ real communities, search, join, custom create, inline feed) */
              activeCommunity ? (
                <div>
                  <div className="sticky top-0 z-10 px-4 py-3 bg-[#0F1117] border-b border-white/[0.08] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => setActiveCommunity(null)}
                        className="w-9 h-9 rounded-full hover:bg-white/10 text-zinc-200 flex items-center justify-center shrink-0"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <div className="min-w-0">
                        <h2 className="text-base font-bold text-white truncate">{activeCommunity.name}</h2>
                        <p className="text-xs text-zinc-400 truncate">{activeCommunity.category} · {activeCommunity.members} membros</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleJoinCommunity(activeCommunity)}
                      className={`px-4 py-1.5 rounded-full text-xs font-bold shrink-0 transition-colors ${
                        joinedCommunityIds.includes(activeCommunity.id)
                          ? 'bg-white/10 text-white border border-white/20'
                          : 'bg-sky-500 hover:bg-sky-400 text-white'
                      }`}
                    >
                      {joinedCommunityIds.includes(activeCommunity.id) ? 'Membro' : 'Participar'}
                    </button>
                  </div>
                  <p className="px-4 py-2.5 text-xs text-zinc-400 border-b border-white/[0.06] bg-white/[0.015]">
                    {activeCommunity.description}
                  </p>
                  {loading && tweets.length === 0 ? (
                    <div className="py-16 flex flex-col items-center gap-2 text-zinc-400 text-xs">
                      <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
                      <span>Carregando publicações reais de {activeCommunity.name}...</span>
                    </div>
                  ) : tweets.length === 0 ? (
                    <div className="py-16 text-center text-sm text-zinc-400 px-6 space-y-2">
                      <p>Nenhum post encontrado agora nesta comunidade.</p>
                      <button
                        type="button"
                        onClick={() => void fetchMainContent({ force: true })}
                        className="px-3.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/15 text-xs text-white"
                      >
                        Tentar novamente
                      </button>
                    </div>
                  ) : (
                    tweets.map(renderTweetCard)
                  )}
                </div>
              ) : (() => {
                const allComms = [...customCommunities, ...X_COMMUNITIES_CATALOG];
                const cats = ['Todas', ...Array.from(new Set(allComms.map(c => c.category)))];
                const q = communitySearch.trim().toLowerCase();
                const filtered = allComms.filter(c => {
                  const matchCat = communityCategory === 'Todas' || c.category === communityCategory;
                  const matchQ = !q || c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q) || c.category.toLowerCase().includes(q) || c.query.toLowerCase().includes(q);
                  return matchCat && matchQ;
                });
                return (
                  <div className="p-4 space-y-4">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div>
                        <h2 className="text-lg font-bold text-white flex items-center gap-2">
                          <Users className="w-5 h-5 text-sky-400" />
                          <span>Comunidades ({allComms.length})</span>
                        </h2>
                        <p className="text-xs text-zinc-400">
                          {joinedCommunityIds.length} participando · Escolha, busque ou crie suas comunidades
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowCreateCommunity(v => !v)}
                        className="px-3.5 py-2 rounded-full bg-sky-500 hover:bg-sky-400 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{showCreateCommunity ? 'Cancelar' : 'Criar comunidade'}</span>
                      </button>
                    </div>

                    {showCreateCommunity && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!newCommName.trim()) return;
                          const created: XCommunityDef = {
                            id: `comm-custom-${Date.now()}`,
                            name: newCommName.trim(),
                            description: newCommDesc.trim() || 'Comunidade personalizada criada por você.',
                            category: newCommCategory.trim() || 'Geral',
                            members: '1',
                            query: newCommQuery.trim() || newCommName.trim(),
                            isCustom: true
                          };
                          setCustomCommunities(prev => {
                            const next = [created, ...prev];
                            if (hubHydratedRef.current) saveHubScopePatch('x', { customCommunities: next }, { immediate: true });
                            return next;
                          });
                          setJoinedCommunityIds(prev => {
                            const next = [created.id, ...prev];
                            if (hubHydratedRef.current) saveHubScopePatch('x', { joinedCommunityIds: next }, { immediate: true });
                            return next;
                          });
                          setNewCommName('');
                          setNewCommDesc('');
                          setNewCommQuery('');
                          setShowCreateCommunity(false);
                          showToast(`Comunidade "${created.name}" criada e salva para sempre!`);
                        }}
                        className="p-4 rounded-2xl bg-[#161922] border border-sky-500/30 space-y-2.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            value={newCommName}
                            onChange={(e) => setNewCommName(e.target.value)}
                            placeholder="Nome da comunidade"
                            className="h-9 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-500"
                          />
                          <input
                            type="text"
                            value={newCommCategory}
                            onChange={(e) => setNewCommCategory(e.target.value)}
                            placeholder="Categoria (ex: Tecnologia, Games)"
                            className="h-9 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-500"
                          />
                        </div>
                        <input
                          type="text"
                          value={newCommDesc}
                          onChange={(e) => setNewCommDesc(e.target.value)}
                          placeholder="Descrição curta..."
                          className="w-full h-9 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-500"
                        />
                        <input
                          type="text"
                          value={newCommQuery}
                          onChange={(e) => setNewCommQuery(e.target.value)}
                          placeholder="Palavras-chave do feed real (ex: Star Wars, séries, teorias)"
                          className="w-full h-9 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-500"
                        />
                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={!newCommName.trim()}
                            className="px-4 py-1.5 rounded-full bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-white text-xs font-bold"
                          >
                            Salvar comunidade
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="relative">
                      <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={communitySearch}
                        onChange={(e) => setCommunitySearch(e.target.value)}
                        placeholder="Buscar comunidades (futebol, IA, anime, games, finanças...)"
                        className="w-full h-9 pl-9 pr-3 rounded-full bg-[#161922] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-500"
                      />
                    </div>

                    <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                      {cats.map(cat => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCommunityCategory(cat)}
                          className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                            communityCategory === cat ? 'bg-sky-500 text-white' : 'bg-white/[0.05] text-zinc-300 hover:bg-white/10'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {filtered.map(c => {
                        const joined = joinedCommunityIds.includes(c.id);
                        return (
                          <div key={c.id} className="p-4 rounded-2xl bg-[#161922] border border-white/[0.08] flex flex-col justify-between gap-3">
                            <div>
                              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                                <span className="text-sky-400 font-semibold">{c.category}</span>
                                <span className="tabular-nums">{c.members} membros</span>
                              </div>
                              <h3 className="text-base font-bold text-white mt-1">{c.name}</h3>
                              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{c.description}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setActiveCommunity(c)}
                                className="flex-1 h-9 rounded-xl bg-white/[0.07] hover:bg-sky-500 hover:text-white text-xs font-semibold text-zinc-100 transition-colors"
                              >
                                Abrir Feed
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleJoinCommunity(c)}
                                className={`h-9 px-3.5 rounded-xl text-xs font-semibold border transition-colors shrink-0 ${
                                  joined
                                    ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                                    : 'bg-transparent border-white/15 text-zinc-300 hover:bg-white/10'
                                }`}
                              >
                                {joined ? 'Membro' : 'Participar'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()
            ) : navSection === 'liked' ? (
              /* CURTIDOS TAB (permanent snapshot storage) */
              <div>
                <div className="p-4 border-b border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-bold text-white flex items-center gap-2">
                        <Heart className="w-5 h-5 text-rose-400" />
                        <span>Curtidos ({likedTweets.length})</span>
                      </h2>
                      <p className="text-xs text-zinc-400">Todos os posts que você curtiu ficam salvos aqui para sempre</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={likedSearch}
                        onChange={(e) => setLikedSearch(e.target.value)}
                        placeholder="Filtrar curtidos..."
                        className="w-full h-8 pl-8 pr-3 rounded-full bg-[#161922] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-500"
                      />
                    </div>
                    <div className="flex rounded-lg bg-[#161922] p-0.5 border border-white/10 text-xs">
                      <button
                        type="button"
                        onClick={() => setLikedFilter('all')}
                        className={`px-3 py-1 rounded-md ${likedFilter === 'all' ? 'bg-sky-500 text-white font-semibold' : 'text-zinc-400'}`}
                      >
                        Todos
                      </button>
                      <button
                        type="button"
                        onClick={() => setLikedFilter('media')}
                        className={`px-3 py-1 rounded-md ${likedFilter === 'media' ? 'bg-sky-500 text-white font-semibold' : 'text-zinc-400'}`}
                      >
                        Com mídia
                      </button>
                    </div>
                  </div>
                </div>
                {(() => {
                  const q = likedSearch.trim().toLowerCase();
                  const list = likedTweets.filter(t => {
                    if (likedFilter === 'media' && !t.videoUrl && !(t.images && t.images.length > 0)) return false;
                    if (!q) return true;
                    return (t.text || '').toLowerCase().includes(q) || (t.fullname || '').toLowerCase().includes(q) || (t.username || '').toLowerCase().includes(q);
                  });
                  return list.length === 0 ? (
                    <div className="py-16 text-center text-zinc-400 text-sm px-6">
                      {likedTweets.length === 0
                        ? 'Aperte o coração em qualquer post do feed para guardá-lo na sua aba Curtidos.'
                        : 'Nenhum post curtido corresponde ao filtro.'}
                    </div>
                  ) : list.map(renderTweetCard);
                })()}
              </div>
            ) : navSection === 'reposts' ? (
              /* REPOSTS TAB */
              <div>
                <div className="p-4 border-b border-white/[0.08]">
                  <h2 className="text-lg font-bold text-white flex items-center gap-2">
                    <Repeat2 className="w-5 h-5 text-emerald-400" />
                    <span>Reposts ({retweetedTweets.length})</span>
                  </h2>
                  <p className="text-xs text-zinc-400">Posts republicados por você</p>
                </div>
                {retweetedTweets.length === 0 ? (
                  <div className="py-16 text-center text-zinc-400 text-sm px-6">
                    Clique em Repostar em qualquer post para reuni-lo aqui.
                  </div>
                ) : (
                  retweetedTweets.map(renderTweetCard)
                )}
              </div>
            ) : navSection === 'following' ? (
              /* SEGUINDO TAB */
              <div className="p-4 space-y-3">
                <div>
                  <h2 className="text-lg font-bold text-white flex items-center gap-2">
                    <UserCheck className="w-5 h-5 text-sky-400" />
                    <span>Seguindo</span>
                  </h2>
                  <p className="text-xs text-zinc-400">Contas que você segue permanentemente</p>
                </div>
                {(() => {
                  const handles = Object.entries(followedHandles).filter(([, val]) => Boolean(val)).map(([k]) => k);
                  if (handles.length === 0) {
                    return (
                      <div className="py-16 text-center text-zinc-400 text-sm">
                        Você ainda não segue nenhuma conta. Clique em Seguir em qualquer perfil.
                      </div>
                    );
                  }
                  return (
                    <div className="divide-y divide-white/[0.08] border border-white/[0.08] rounded-2xl overflow-hidden bg-[#161922]">
                      {handles.map(h => (
                        <div key={h} className="px-4 py-3 flex items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => openProfile(h)}
                            className="flex items-center gap-3 min-w-0 text-left hover:opacity-90"
                          >
                            <img src={getFallbackAvatar(h)} alt={h} className="w-10 h-10 rounded-full shrink-0" />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-white truncate">{h}</div>
                              <div className="text-xs text-zinc-400">Ver perfil e posts</div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setFollowedHandles(prev => {
                                const next = { ...prev, [h]: false };
                                if (hubHydratedRef.current) saveHubScopePatch('x', { followedHandles: next }, { immediate: true });
                                return next;
                              });
                              showToast(`Você deixou de seguir ${h}.`);
                            }}
                            className="px-3.5 py-1.5 rounded-full border border-white/20 hover:border-rose-500/50 hover:text-rose-300 text-xs font-medium text-zinc-200 shrink-0"
                          >
                            Deixar de seguir
                          </button>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            ) : navSection === 'notifications' ? (
              /* NOTIFICAÇÕES TAB (real activity from replies, communities, following & saved items) */
              <div className="p-4 space-y-3">
                <div>
                  <h2 className="text-lg font-bold text-white flex items-center gap-2">
                    <Bell className="w-5 h-5 text-sky-400" />
                    <span>Notificações</span>
                  </h2>
                  <p className="text-xs text-zinc-400">Suas respostas recentes, contas seguidas e comunidades ativas</p>
                </div>
                <div className="divide-y divide-white/[0.08] border border-white/[0.08] rounded-2xl overflow-hidden bg-[#161922]">
                  {Object.entries(localReplies).flatMap(([postUrl, list]) =>
                    list.map(r => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => openThread(postUrl)}
                        className="w-full px-4 py-3 text-left hover:bg-white/[0.04] flex items-start gap-3 transition-colors"
                      >
                        <MessageCircle className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm text-zinc-100">Você respondeu em um fio</p>
                          <p className="text-xs text-zinc-400 truncate mt-0.5">{r.text}</p>
                        </div>
                      </button>
                    ))
                  )}
                  {joinedCommunityIds.slice(0, 6).map(cid => {
                    const comm = [...customCommunities, ...X_COMMUNITIES_CATALOG].find(c => c.id === cid);
                    if (!comm) return null;
                    return (
                      <button
                        key={`notif-c-${cid}`}
                        type="button"
                        onClick={() => { switchNavSection('communities'); setActiveCommunity(comm); }}
                        className="w-full px-4 py-3 text-left hover:bg-white/[0.04] flex items-start gap-3 transition-colors"
                      >
                        <Users className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm text-zinc-100">Novas discussões em {comm.name}</p>
                          <p className="text-xs text-zinc-400 truncate mt-0.5">{comm.description}</p>
                        </div>
                      </button>
                    );
                  })}
                  {Object.entries(followedHandles).filter(([, v]) => Boolean(v)).slice(0, 6).map(([h]) => (
                    <button
                      key={`notif-f-${h}`}
                      type="button"
                      onClick={() => openProfile(h)}
                      className="w-full px-4 py-3 text-left hover:bg-white/[0.04] flex items-center gap-3 transition-colors"
                    >
                      <UserCheck className="w-4 h-4 text-sky-400 shrink-0" />
                      <span className="text-sm text-zinc-200">Você segue <strong className="text-white">{h}</strong> — toque para ver posts novos</span>
                    </button>
                  ))}
                  {Object.keys(localReplies).length === 0 && joinedCommunityIds.length === 0 && Object.values(followedHandles).filter(Boolean).length === 0 && (
                    <div className="py-12 text-center text-sm text-zinc-400">
                      Sem notificações ainda. Participe de comunidades, siga contas ou responda posts.
                    </div>
                  )}
                </div>
              </div>
            ) : navSection === 'history' ? (
              /* HISTÓRICO TAB */
              <div>
                <div className="p-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-bold text-white flex items-center gap-2">
                      <History className="w-5 h-5 text-sky-400" />
                      <span>Histórico ({viewedHistory.length})</span>
                    </h2>
                    <p className="text-xs text-zinc-400">Posts e vídeos que você abriu recentemente</p>
                  </div>
                  {viewedHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setViewedHistory([]);
                        saveHubScopePatch('x', { viewedHistory: [] }, { explicitDelete: true, immediate: true });
                        showToast('Histórico limpo.');
                      }}
                      className="text-xs text-zinc-400 hover:text-rose-400"
                    >
                      Limpar tudo
                    </button>
                  )}
                </div>
                {viewedHistory.length === 0 ? (
                  <div className="py-16 text-center text-zinc-400 text-sm px-6">
                    Os posts e conversas que você abrir aparecerão aqui automaticamente.
                  </div>
                ) : (
                  viewedHistory.map(renderTweetCard)
                )}
              </div>
            ) : navSection === 'notebook' ? (
              /* 5. NOTEBOOK / CADERNO WORKSPACE */
              <div>
                <div className="p-4 border-b border-white/[0.08] flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-white flex items-center gap-2">
                      <BookOpen className="w-5 h-5 text-sky-400" />
                      <span>Caderno Salvo</span>
                    </h2>
                    <p className="text-xs text-zinc-400">Posts e vídeos guardados para ler ou assistir depois</p>
                  </div>
                  {notebookIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setNotebookIds([]);
                        saveHubScopePatch('x', { notebookIds: [] }, { explicitDelete: true, immediate: true });
                        showToast('Caderno limpo.');
                      }}
                      className="text-xs text-zinc-400 hover:text-rose-400"
                    >
                      Limpar tudo
                    </button>
                  )}
                </div>
                {notebookIds.length === 0 ? (
                  <div className="py-16 text-center text-zinc-400 text-sm px-6">
                    Clique no ícone de marcador em qualquer post para guardar no seu Caderno.
                  </div>
                ) : (
                  notebookIds.map(renderTweetCard)
                )}
              </div>
            ) : navSection === 'profile' && profileMode === 'me' ? (
              /* PERSONAL EDITABLE PROFILE (100% yours, never @g1!) */
              <XPersonalProfileView
                profile={userProfile}
                userPosts={userPosts}
                allLocalReplies={Object.values(localReplies).flat()}
                likedTweets={likedTweets}
                retweetedTweets={retweetedTweets}
                notebookTweets={notebookIds}
                followingCount={Object.values(followedHandles).filter(Boolean).length}
                onBack={() => switchNavSection('home')}
                onSaveProfile={(next) => {
                  setUserProfile(next);
                  if (hubHydratedRef.current) saveHubScopePatch('x', { userProfile: next }, { immediate: true });
                  showToast('Perfil atualizado e salvo para sempre!');
                }}
                onOpenFollowing={() => switchNavSection('following')}
                onOpenLightbox={(images, index, caption) => setLightboxState({ images, index, caption })}
                renderTweetCard={renderTweetCard}
                getFallbackAvatar={getFallbackAvatar}
              />
            ) : (
              /* 6. HOME / EXPLORE / SEARCH / OTHER USER PROFILE FEED */
              <div>
                {/* Sticky Sub-Header for Feed / Search / Profile */}
                {navSection === 'profile' ? (
                  <div className="border-b border-white/[0.08]">
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3 sticky top-0 z-10 bg-[#0F1117] border-b border-white/[0.06]">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => { setNavSection('home'); setProfileInfo(null); setProfileNextCursor(''); }}
                          className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-200"
                        >
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                        <div className="min-w-0">
                          <div className="font-bold text-white text-sm flex items-center gap-1 truncate">
                            <span className="truncate">{profileInfo?.name || `@${profileHandle}`}</span>
                            {profileInfo?.verified && <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />}
                          </div>
                          <div className="text-xs text-zinc-400">
                            {profileInfo?.tweetsCount || (loading && !profileInfo ? 'Carregando perfil...' : `${tweets.length} posts carregados`)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const targetUrl = `https://x.com/${profileHandle}`;
                          try { navigator.clipboard?.writeText(targetUrl); } catch {}
                          showToast('Link do perfil copiado!');
                        }}
                        title="Copiar link do perfil"
                        className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white shrink-0"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                    </div>

                    {!profileInfo && loading ? (
                      <div className="p-4 space-y-3 animate-pulse">
                        <div className="h-28 rounded-xl bg-white/[0.06]" />
                        <div className="flex items-end justify-between -mt-10 px-2">
                          <div className="w-20 h-20 rounded-full bg-zinc-800 border-4 border-[#0F1117]" />
                          <div className="h-8 w-24 rounded-full bg-white/[0.08]" />
                        </div>
                        <div className="h-4 w-44 rounded bg-white/[0.08]" />
                        <div className="h-3 w-72 rounded bg-white/[0.05]" />
                      </div>
                    ) : (
                      <>
                        <div className="h-32 bg-gradient-to-r from-sky-900/40 via-slate-900 to-indigo-900/40 relative overflow-hidden">
                          {profileInfo?.banner && (
                            <button
                              type="button"
                              onClick={() => setLightboxState({ images: [profileInfo.banner!], index: 0, caption: `Capa de ${profileInfo.name || profileHandle}` })}
                              className="w-full h-full block cursor-zoom-in"
                              title="Ver capa em tela cheia"
                            >
                              <img src={profileInfo.banner} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover opacity-85 hover:opacity-100 transition-opacity" />
                            </button>
                          )}
                        </div>
                        <div className="px-4 pb-3">
                          <div className="flex items-end justify-between -mt-10 mb-2 gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                const avatarUrl = profileInfo?.avatar || getFallbackAvatar(profileInfo?.handle || profileHandle);
                                setLightboxState({ images: [avatarUrl], index: 0, caption: `${profileInfo?.name || profileHandle}` });
                              }}
                              className="rounded-full cursor-zoom-in relative z-10"
                              title="Ver foto de perfil em tela cheia"
                            >
                              <img
                                src={profileInfo?.avatar || getFallbackAvatar(profileInfo?.handle || profileHandle)}
                                alt={profileInfo?.name || profileHandle}
                                referrerPolicy="no-referrer"
                                onError={(e) => { (e.currentTarget as HTMLImageElement).src = getFallbackAvatar(profileHandle); }}
                                className="w-20 h-20 rounded-full border-4 border-[#0F1117] object-cover bg-zinc-800 hover:brightness-110 transition"
                              />
                            </button>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => toggleMuteHandle(profileInfo?.handle || profileHandle)}
                                title={mutedHandles.includes((profileInfo?.handle || profileHandle).replace(/^@/, '').toLowerCase()) ? 'Reativar conta' : 'Silenciar conta'}
                                className={`px-2.5 py-1.5 rounded-full text-xs font-medium border flex items-center gap-1 transition-colors ${
                                  mutedHandles.includes((profileInfo?.handle || profileHandle).replace(/^@/, '').toLowerCase())
                                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                    : 'bg-white/[0.05] text-zinc-300 border-white/15 hover:bg-white/10'
                                }`}
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">
                                  {mutedHandles.includes((profileInfo?.handle || profileHandle).replace(/^@/, '').toLowerCase()) ? 'Silenciado' : 'Silenciar'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenRealBrowser()}
                                title="Abrir perfil no X Real Integrado"
                                className="px-2.5 py-1.5 rounded-full text-xs font-medium bg-white/[0.05] hover:bg-white/10 text-zinc-300 border border-white/15 flex items-center gap-1"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">X Real</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const key = profileInfo?.handle || `@${profileHandle}`;
                                  const willFollow = !followedHandles[key];
                                  setFollowedHandles(prev => ({ ...prev, [key]: willFollow }));
                                  if (willFollow) {
                                    trackBehavior({ platform: 'x', action: 'follow', creator: key.replace(/^@/, ''), title: profileInfo?.name || key });
                                  }
                                }}
                                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors ${
                                  followedHandles[profileInfo?.handle || `@${profileHandle}`]
                                    ? 'bg-white/10 text-white border border-white/20'
                                    : 'bg-white text-black hover:bg-zinc-200'
                                }`}
                              >
                                {followedHandles[profileInfo?.handle || `@${profileHandle}`] ? 'Seguindo' : 'Seguir'}
                              </button>
                            </div>
                          </div>

                          <div className="font-bold text-lg text-white flex items-center gap-1.5">
                            <span>{profileInfo?.name || `@${profileHandle}`}</span>
                            {profileInfo?.verified && <BadgeCheck className="w-4 h-4 text-sky-400" />}
                          </div>
                          <div className="text-sm text-zinc-400">{profileInfo?.handle || `@${profileHandle}`}</div>
                          {profileInfo?.bio && <p className="text-sm text-zinc-200 mt-2 whitespace-pre-wrap">{profileInfo.bio}</p>}

                          {(profileInfo?.location || profileInfo?.website || profileInfo?.joinedDate) && (
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-zinc-400">
                              {profileInfo?.location && (
                                <span className="flex items-center gap-1">
                                  <MapPin className="w-3.5 h-3.5 text-zinc-500" />
                                  {profileInfo.location}
                                </span>
                              )}
                              {profileInfo?.website && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate(profileInfo.website!.startsWith('http') ? profileInfo.website! : `https://${profileInfo.website}`)}
                                  className="flex items-center gap-1 text-sky-400 hover:underline"
                                >
                                  <Link2 className="w-3.5 h-3.5" />
                                  <span className="truncate max-w-[200px]">{profileInfo.website.replace(/^https?:\/\//, '')}</span>
                                </button>
                              )}
                              {profileInfo?.joinedDate && (
                                <span className="flex items-center gap-1">
                                  <Calendar className="w-3.5 h-3.5 text-zinc-500" />
                                  {profileInfo.joinedDate}
                                </span>
                              )}
                            </div>
                          )}

                          {(profileInfo?.following || profileInfo?.followers) && (
                            <div className="flex gap-4 mt-2.5 text-xs text-zinc-400">
                              {profileInfo.following && <span><strong className="text-white">{profileInfo.following}</strong> seguindo</span>}
                              {profileInfo.followers && <span><strong className="text-white">{profileInfo.followers}</strong> seguidores</span>}
                            </div>
                          )}

                          {/* Search inside profile */}
                          <div className="mt-3 relative">
                            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={profileSearch}
                              onChange={(e) => setProfileSearch(e.target.value)}
                              placeholder={`Filtrar posts carregados de @${profileHandle}...`}
                              className="w-full h-8 pl-8 pr-8 rounded-full bg-[#161922] border border-white/10 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-sky-500/60"
                            />
                            {profileSearch && (
                              <button
                                type="button"
                                onClick={() => setProfileSearch('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </>
                    )}

                    <div className="flex px-4 gap-5 text-sm font-medium overflow-x-auto no-scrollbar">
                      {[
                        { id: 'tweets', label: 'Posts' },
                        { id: 'replies', label: 'Respostas' },
                        { id: 'highlights', label: 'Destaques' },
                        { id: 'media', label: 'Mídia & Vídeos' }
                      ].map(t => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setProfileTab(t.id as ProfileTab)}
                          className={`pb-2.5 border-b-2 shrink-0 transition-colors ${
                            profileTab === t.id ? 'border-sky-400 text-white' : 'border-transparent text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : hasActiveSearchQuery ? (
                  <div className="sticky top-0 z-10 bg-[#0F1117] border-b border-white/[0.08] px-4 pt-3">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => { setSubmittedSearch(''); setSearchInput(''); resetAdvancedFilters(); setNavSection('home'); }}
                          className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300"
                        >
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                        <div className="truncate">
                          <span className="text-sm font-bold text-white">
                            Resultados para "{submittedSearch || advExact || `from:@${advFrom}`}"
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />}
                        <span className="text-xs text-zinc-400">
                          {searchTab === 'people'
                            ? `${matchedAccounts.length} contas`
                            : `${displayedTimeline.length}${searchTotalCount > displayedTimeline.length ? ` de ${searchTotalCount}` : ''}${searchHasMore ? '+' : ''} posts`}
                        </span>
                      </div>
                    </div>
                    {activeFilterCount > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap mb-2 text-[11px]">
                        {advFrom && <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">de: @{advFrom.replace(/^@/, '')}</span>}
                        {advExact && <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">"{advExact}"</span>}
                        {advExclude && <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">-{advExclude}</span>}
                        {advMedia !== 'all' && <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">mídia: {advMedia}</span>}
                        {advMinLikes && <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">≥ {advMinLikes} curtidas</span>}
                        {advVerified && <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">verificados</span>}
                        {advExcludeRt && <span className="px-2 py-0.5 rounded bg-zinc-500/20 text-zinc-300 border border-white/10">sem RT</span>}
                        <button type="button" onClick={resetAdvancedFilters} className="text-zinc-400 hover:text-white underline ml-1">
                          limpar
                        </button>
                      </div>
                    )}
                    <div className="flex items-center gap-5 text-sm font-medium overflow-x-auto no-scrollbar">
                      {[
                        { id: 'top', label: 'Principais' },
                        { id: 'latest', label: 'Recentes' },
                        { id: 'people', label: 'Pessoas', count: matchedAccounts.length },
                        { id: 'videos', label: 'Vídeos' },
                        { id: 'media', label: 'Mídia' }
                      ].map(st => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setSearchTab(st.id as SearchTab)}
                          className={`pb-2.5 border-b-2 shrink-0 flex items-center gap-1.5 ${
                            searchTab === st.id ? 'border-sky-400 text-white' : 'border-transparent text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          <span>{st.label}</span>
                          {typeof st.count === 'number' && st.count > 0 && (
                            <span className="text-[11px] px-1.5 rounded bg-white/10 text-zinc-300">{st.count}</span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="sticky top-0 z-10 bg-[#0F1117] border-b border-white/[0.08]">
                    <div className="flex items-center gap-1 px-4 pt-2 overflow-x-auto no-scrollbar">
                      {EXPLORE_TOPICS.map(topic => (
                        <button
                          key={topic.id}
                          type="button"
                          onClick={() => {
                            if (topic.id === 'videos') {
                              setNavSection('spaces');
                              setSpacesTab('videos');
                            } else {
                              setActiveCategory(topic.id);
                            }
                          }}
                          className={`px-3.5 py-2.5 text-sm font-semibold border-b-2 shrink-0 transition-colors ${
                            activeCategory === topic.id
                              ? 'border-sky-400 text-white'
                              : 'border-transparent text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {topic.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Composer on Home */}
                {navSection === 'home' && !hasActiveSearchQuery && (
                  <form onSubmit={handlePublishCompose} className="p-4 border-b border-white/[0.08] flex gap-3">
                    <img src={getFallbackAvatar('omnibrowse')} alt="Você" className="w-10 h-10 rounded-full shrink-0" />
                    <div className="flex-1 min-w-0 space-y-2">
                      <textarea
                        rows={2}
                        value={composeText}
                        onChange={(e) => setComposeText(e.target.value)}
                        placeholder="O que está acontecendo agora?"
                        className="w-full bg-transparent text-[15px] text-white placeholder:text-zinc-500 resize-none focus:outline-none"
                      />
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                        <input
                          type="url"
                          value={composeImage}
                          onChange={(e) => setComposeImage(e.target.value)}
                          placeholder="URL de imagem opcional..."
                          className="flex-1 h-8 px-2.5 rounded-lg bg-[#161922] border border-white/10 text-xs text-zinc-200 focus:outline-none focus:border-sky-500/60"
                        />
                        <button
                          type="submit"
                          disabled={!composeText.trim()}
                          className="px-4 h-8 rounded-full bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-white text-xs font-bold transition-colors"
                        >
                          Postar
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {/* Pessoas / Matched Accounts Results */}
                {hasActiveSearchQuery && (searchTab === 'people' || (searchTab === 'top' && matchedAccounts.length > 0)) && (
                  <div className="border-b border-white/[0.08] divide-y divide-white/[0.06]">
                    {searchTab === 'people' && matchedAccounts.length === 0 && !loading && (
                      <div className="py-10 text-center text-sm text-zinc-400">
                        Nenhuma conta encontrada para "{submittedSearch || advExact || `from:@${advFrom}`}". Tente buscar por @nome.
                      </div>
                    )}
                    {matchedAccounts.slice(0, searchTab === 'people' ? 30 : 3).map(acc => (
                      <div
                        key={acc.handle}
                        onClick={() => openProfile(acc.handle)}
                        className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.03] cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={acc.avatar || getFallbackAvatar(acc.handle)}
                            alt={acc.name}
                            onError={(e) => { (e.currentTarget as HTMLImageElement).src = getFallbackAvatar(acc.handle); }}
                            className="w-10 h-10 rounded-full object-cover bg-zinc-800 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-white truncate flex items-center gap-1">
                              <span>{acc.name}</span>
                              {acc.verified && <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />}
                            </div>
                            <div className="text-xs text-zinc-400 truncate">
                              {acc.handle}{acc.followers ? ` · ${acc.followers} seguidores` : ''}
                            </div>
                            {acc.bio && (
                              <p className={`text-xs text-zinc-300 mt-0.5 ${searchTab === 'people' ? 'line-clamp-2' : 'truncate'}`}>
                                {acc.bio}
                              </p>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const willFollow = !followedHandles[acc.handle];
                            setFollowedHandles(prev => ({ ...prev, [acc.handle]: willFollow }));
                            if (willFollow) {
                              trackBehavior({ platform: 'x', action: 'follow', creator: acc.handle.replace(/^@/, ''), title: acc.name });
                            }
                          }}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 ${
                            followedHandles[acc.handle] ? 'bg-white/10 text-white' : 'bg-white text-black'
                          }`}
                        >
                          {followedHandles[acc.handle] ? 'Seguindo' : 'Seguir'}
                        </button>
                      </div>
                    ))}
                    {searchTab === 'top' && matchedAccounts.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setSearchTab('people')}
                        className="w-full py-2.5 px-4 text-left text-xs font-semibold text-sky-400 hover:bg-white/[0.03] transition-colors"
                      >
                        Ver todas as {matchedAccounts.length} contas encontradas →
                      </button>
                    )}
                  </div>
                )}

                {/* Tweets Timeline */}
                {!(hasActiveSearchQuery && searchTab === 'people') && (
                  <div>
                    {loading && displayedTimeline.length === 0 ? (
                      <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
                        <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
                        <span className="text-sm">Carregando posts em tempo real...</span>
                      </div>
                    ) : errorMsg ? (
                      <div className="py-12 px-6 text-center space-y-3">
                        <p className="text-sm text-zinc-400">{errorMsg}</p>
                        <div className="flex items-center justify-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => void fetchMainContent({ force: true })}
                            className="px-4 py-2 rounded-xl bg-sky-500 text-white text-sm font-medium"
                          >
                            Tentar novamente
                          </button>
                          <button
                            type="button"
                            onClick={onOpenRealBrowser}
                            className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium"
                          >
                            Abrir X Real Integrado
                          </button>
                        </div>
                      </div>
                    ) : displayedTimeline.length === 0 ? (
                      <div className="py-14 text-center px-6 space-y-3">
                        <p className="text-sm text-zinc-400">
                          {navSection === 'profile' && profileSearch.trim()
                            ? `Nenhum post carregado de @${profileHandle} contém "${profileSearch}".`
                            : hasActiveSearchQuery
                              ? `Nenhum post encontrado para "${submittedSearch || advExact || `from:@${advFrom}`}".`
                              : 'Sem posts disponíveis nesta aba no momento.'}
                        </p>
                        <div className="flex items-center justify-center gap-2 flex-wrap">
                          {navSection === 'profile' && profileSearch.trim() && (
                            <button
                              type="button"
                              onClick={() => handleSearchSubmit(undefined, `from:@${profileHandle} ${profileSearch.trim()}`)}
                              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-medium"
                            >
                              Buscar globalmente em @{profileHandle}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => { setSubmittedSearch(''); setNavSection('spaces'); setSpacesTab('videos'); }}
                            className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-zinc-200 text-xs font-medium"
                          >
                            Ir para Spaces · Vídeos
                          </button>
                          <button
                            type="button"
                            onClick={onOpenRealBrowser}
                            className="px-4 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-sky-200 text-xs font-medium"
                          >
                            Abrir X Real Integrado
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {displayedTimeline.map(renderTweetCard)}
                        <div ref={infiniteSentinelRef} className="h-2" />
                        {navSection === 'profile' && profileNextCursor && !loading && (
                          <div className="p-4 flex justify-center border-b border-white/[0.06]">
                            <button
                              type="button"
                              onClick={handleLoadMoreProfile}
                              disabled={profileLoadingMore}
                              className="px-5 py-2.5 rounded-full bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-300 text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                            >
                              {profileLoadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <span>{profileLoadingMore ? 'Carregando mais posts...' : 'Carregar mais posts do perfil'}</span>
                            </button>
                          </div>
                        )}
                        {navSection !== 'profile' && hasActiveSearchQuery && searchHasMore && !loading && (
                          <div className="p-4 flex justify-center border-b border-white/[0.06]">
                            <button
                              type="button"
                              onClick={handleLoadMoreSearch}
                              disabled={searchLoadingMore}
                              className="px-5 py-2.5 rounded-full bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-300 text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                            >
                              {searchLoadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <span>{searchLoadingMore ? 'Buscando mais posts reais...' : 'Carregar mais resultados'}</span>
                            </button>
                          </div>
                        )}
                        {navSection !== 'profile' && !hasActiveSearchQuery && feedNextCursor && !loading && (
                          <div className="p-4 flex justify-center border-b border-white/[0.06]">
                            <button
                              type="button"
                              onClick={handleLoadMoreFeed}
                              disabled={feedLoadingMore}
                              className="px-5 py-2.5 rounded-full bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-300 text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                            >
                              {feedLoadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <span>{feedLoadingMore ? 'Carregando mais posts...' : 'Carregar mais posts do feed'}</span>
                            </button>
                          </div>
                        )}
                        {navSection !== 'profile' && hasActiveSearchQuery && submittedSearch.trim() && (
                          <div className="p-4 border-b border-white/[0.08] space-y-3">
                            <button
                              type="button"
                              onClick={toggleMastodonSearch}
                              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors flex items-center gap-2 ${
                                showMastodon
                                  ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
                                  : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-zinc-300'
                              }`}
                            >
                              <Globe className="w-3.5 h-3.5" />
                              <span>{showMastodon ? 'Ocultar Rede Aberta (Mastodon)' : 'Buscar também na Rede Aberta (Mastodon)'}</span>
                            </button>

                            {showMastodon && (
                              <div className="space-y-2">
                                {mastodonLoading ? (
                                  <div className="py-4 flex items-center gap-2 text-xs text-zinc-400">
                                    <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                                    <span>Consultando Mastodon (Fediverso)...</span>
                                  </div>
                                ) : mastodonResults.length === 0 ? (
                                  <p className="text-xs text-zinc-500">Nenhum post público no Mastodon para "{submittedSearch}".</p>
                                ) : (
                                  mastodonResults.map(mp => (
                                    <a
                                      key={mp.id}
                                      href={mp.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="block p-3 rounded-2xl bg-[#161922] border border-indigo-500/20 hover:border-indigo-400/40 transition-colors"
                                    >
                                      <div className="flex items-center justify-between gap-2 text-xs mb-1">
                                        <span className="font-bold text-zinc-100 truncate">
                                          {mp.displayName || mp.username} <span className="text-zinc-500 font-normal">{mp.username}</span>
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[10px] font-bold shrink-0">
                                          Mastodon
                                        </span>
                                      </div>
                                      <p className="text-xs text-zinc-300 line-clamp-3 whitespace-pre-wrap">{mp.text}</p>
                                    </a>
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </main>

          {/* RIGHT RAIL: Daily Pulse + Trends + Quem Seguir */}
          <aside className="hidden xl:flex flex-col gap-4 w-[330px] shrink-0 p-4 overflow-y-auto">
            {/* Daily Pulse Audio Card */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-[#181D29] to-[#12151E] border border-white/[0.08] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-400">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Daily Pulse</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const summary = (tweets.slice(0, 3).map(t => `${t.fullname}: ${t.text}`).join('. ')) ||
                      'Assuntos em destaque no Brasil e no mundo em tempo real.';
                    speakBriefing('right-pulse', summary);
                  }}
                  className="h-8 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  {audioPlayingId === 'right-pulse' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                  <span>{audioPlayingId === 'right-pulse' ? 'Pausar' : 'Ouvir'}</span>
                </button>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Resumo instantâneo em voz dos principais posts e vídeos em alta agora.
              </p>
              <div className="flex items-end gap-1 h-6">
                {[35, 70, 50, 90, 60, 80, 40, 75, 95, 55, 70, 45].map((h, i) => (
                  <span
                    key={i}
                    style={{ height: `${h}%` }}
                    className={`flex-1 rounded-full transition-all ${
                      audioPlayingId === 'right-pulse' ? 'bg-sky-400 animate-pulse' : 'bg-sky-500/35'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Daily Briefs & Trends */}
            <div className="rounded-2xl bg-[#161922] border border-white/[0.08] overflow-hidden">
              <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-sky-400" />
                  <span>Assuntos do Momento</span>
                </h3>
                <div className="flex items-center gap-1 bg-[#0F1117] p-0.5 rounded-lg border border-white/10 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setTrendRegion('br')}
                    className={`px-2 py-0.5 rounded font-semibold ${trendRegion === 'br' ? 'bg-sky-500 text-white' : 'text-zinc-400'}`}
                  >
                    BR
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrendRegion('global')}
                    className={`px-2 py-0.5 rounded font-semibold ${trendRegion === 'global' ? 'bg-sky-500 text-white' : 'text-zinc-400'}`}
                  >
                    Global
                  </button>
                </div>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {trends.slice(0, 8).map((tr, i) => (
                  <button
                    key={`${tr.name}-${i}`}
                    type="button"
                    onClick={() => handleSearchSubmit(undefined, tr.query || tr.name)}
                    className="w-full px-4 py-2.5 text-left hover:bg-white/[0.04] transition-colors flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] text-zinc-500">{i + 1} · Tendência {trendRegion === 'br' ? 'Brasil' : 'Global'}</div>
                      <div className="text-sm font-semibold text-zinc-100 truncate">{tr.name}</div>
                    </div>
                    {tr.tweetVolume && (
                      <span className="text-[11px] text-zinc-400 shrink-0">
                        {(tr.tweetVolume / 1000).toFixed(0)}k posts
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Active Communities Quick Links */}
            <div className="p-4 rounded-2xl bg-[#161922] border border-white/[0.08] space-y-2.5">
              <h3 className="text-sm font-bold text-white">Contas em Alta</h3>
              {[
                { name: 'NASA', handle: 'NASA', tag: 'Ciência' },
                { name: 'g1', handle: 'g1', tag: 'Notícias' },
                { name: 'CazéTV', handle: 'CazeTV', tag: 'Esportes' }
              ].map(acc => (
                <div key={acc.handle} className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openProfile(acc.handle)}
                    className="flex items-center gap-2.5 min-w-0 text-left group"
                  >
                    <img src={getFallbackAvatar(acc.handle)} alt={acc.name} className="w-8 h-8 rounded-full shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white group-hover:underline truncate flex items-center gap-1">
                        <span>{acc.name}</span>
                        <BadgeCheck className="w-3.5 h-3.5 text-sky-400" />
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">@{acc.handle} · {acc.tag}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const k = `@${acc.handle}`;
                      const willFollow = !followedHandles[k];
                      setFollowedHandles(prev => ({ ...prev, [k]: willFollow }));
                      if (willFollow) {
                        trackBehavior({ platform: 'x', action: 'follow', creator: acc.handle, title: acc.name });
                      }
                    }}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                      followedHandles[`@${acc.handle}`] ? 'bg-white/10 text-white' : 'bg-white text-black'
                    }`}
                  >
                    {followedHandles[`@${acc.handle}`] ? 'Seguindo' : 'Seguir'}
                  </button>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </div>

      {/* Batch Select Floating Bar */}
      {selectMode && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-2xl bg-[#181C26] border border-sky-500/40 shadow-2xl flex items-center gap-3">
          <span className="text-xs font-semibold text-white">
            {selectedCount} selecionado(s)
          </span>
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={handleBatchSaveSelected}
            className="px-3.5 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <Star className="w-3.5 h-3.5 fill-current" />
            <span>Salvar Favoritos</span>
          </button>
          <button
            type="button"
            onClick={() => { setSelectMode(false); setSelectedTweetIds({}); }}
            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs text-zinc-200"
          >
            Cancelar
          </button>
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

      {/* Non-blocking Toast */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#181D28] border border-sky-500/40 text-xs font-medium text-white shadow-xl">
          {toastMsg}
        </div>
      )}
    </div>
  );
};
