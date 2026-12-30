import React, { useState, useEffect, useRef, useMemo } from 'react';
import Hls from 'hls.js';
import {
  Menu,
  Search,
  Play,
  Pause,
  Star,
  Maximize,
  Minimize,
  Share2,
  Check,
  Loader2,
  CheckSquare,
  Film,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ArrowLeft,
  Settings,
  MessageSquare,
  Users,
  Home,
  Flame,
  Zap,
  Music,
  FolderHeart,
  ListVideo,
  Sparkles,
  Bell,
  Radio,
  ThumbsUp,
  ThumbsDown,
  Clock,
  SlidersHorizontal,
  X,
  Subtitles,
  Send,
  Volume2,
  SkipForward,
  Compass,
  Plus,
  EyeOff,
  Brain,
  RotateCcw,
  ShieldCheck
} from 'lucide-react';
import { extractYouTubeId, VideoMetadata } from '../services/videoService';
import { VideoBookmark } from '../types';
import {
  trackBehavior,
  fetchBehaviorProfile,
  resetBehaviorProfile,
  BehaviorSummaryResponse
} from '../lib/behaviorClient';
import {
  fetchHubState,
  saveHubScopePatch,
  mergeUniqueArray,
  mergeRecordLists
} from '../lib/hubStateClient';

export interface YouTubeVideoItem {
  id: string;
  title: string;
  author: string;
  authorId?: string;
  authorAvatar?: string;
  duration: string;
  views?: string;
  published?: string;
  thumbnailUrl: string;
  isLive?: boolean;
  isShort?: boolean;
  url: string;
  whyRecommended?: string;
}

interface YouTubeChannelResult {
  id: string;
  title: string;
  handle?: string;
  avatar?: string;
  url: string;
}

interface YouTubePlaylistResult {
  id: string;
  title: string;
  videoCount?: string;
  thumbnailUrl?: string;
  url: string;
}

interface YouTubeComment {
  author: string;
  text: string;
  likes: string;
  published: string;
  avatar?: string;
}

interface YouTubeChapter {
  title: string;
  seconds: number;
  label: string;
}

interface YouTubeCaption {
  lang: string;
  name: string;
  vttUrl: string;
}

interface YouTubeChannelInfo {
  id: string;
  title: string;
  avatar?: string;
  banner?: string;
  subscribers?: string;
  description?: string;
  url: string;
}

interface SponsorSegment {
  category: string;
  start: number;
  end: number;
}

interface YouTubeWatchDetails {
  id: string;
  title: string;
  author: string;
  channelId?: string;
  channelAvatar?: string;
  subscriberCount?: string;
  channelUrl?: string;
  views?: string;
  likes?: number;
  dislikes?: number;
  rating?: number | null;
  sponsorSegments?: SponsorSegment[];
  durationSeconds?: number;
  duration: string;
  description?: string;
  chapters?: YouTubeChapter[];
  captions?: YouTubeCaption[];
  isLive?: boolean;
  thumbnailUrl: string;
  hasDirectStream: boolean;
  directStreamProxyUrl: string;
  hlsProxyUrl?: string;
  embedUrl: string;
  nocookieEmbedUrl: string;
}

interface YouTubeEngineProps {
  url: string;
  title?: string;
  isAppFullscreen?: boolean;
  isVideoBookmarked?: boolean;
  onSetAppFullscreen?: (active: boolean) => void;
  onNavigate: (url: string) => void;
  onBookmarkVideo: (videoMeta: VideoMetadata, timestampSeconds?: number) => void;
  onBookmarkVideosBatch?: (videos: Array<{ url: string; title?: string; thumbnailUrl?: string; duration?: string; channelOrAuthor?: string }>) => void;
  onPlayVideoModal: (video: VideoBookmark) => void;
  onOpenRealBrowser: () => void;
  onUpdateTabTitle?: (title: string) => void;
}

type RailSection = 'home' | 'shorts' | 'subscriptions' | 'ai' | 'music' | 'library' | 'playlists';
type ViewMode = 'grid' | 'watch' | 'channel' | 'playlist';
type PlayerEngineMode = 'auto' | 'hls' | 'native' | 'nocookie';

const FILTER_CHIPS = [
  { id: 'recommended', label: 'Para você' },
  { id: 'all', label: 'Tudo' },
  { id: 'trending', label: 'Em Alta' },
  { id: 'shorts', label: 'Shorts' },
  { id: 'music', label: 'Música' },
  { id: 'gaming', label: 'Jogos' },
  { id: 'live', label: 'Ao Vivo' },
  { id: 'news', label: 'Notícias' },
  { id: 'sports', label: 'Esportes' },
  { id: 'podcasts', label: 'Podcasts' },
  { id: 'tech', label: 'Tecnologia' }
];

function getChannelInitialAvatar(name: string): string {
  const clean = (name || 'Y').trim();
  let hash = 0;
  for (let i = 0; i < clean.length; i++) hash = ((hash << 5) - hash + clean.charCodeAt(i)) | 0;
  const hue = Math.abs(hash) % 360;
  const ch = clean.charAt(0).toUpperCase() || 'Y';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="hsl(${hue},68%,42%)"/><text x="32" y="40" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif" font-weight="700" font-size="24">${ch}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function parseYouTubeUrlState(rawUrl: string): {
  view: ViewMode;
  videoId?: string;
  channelRef?: string;
  playlistId?: string;
  query?: string;
  category?: string;
} {
  try {
    const vidId = extractYouTubeId(rawUrl);
    const u = new URL(rawUrl);
    const path = u.pathname;
    if (vidId && (path.includes('/watch') || path.includes('/shorts/') || path.includes('/live/') || u.hostname === 'youtu.be')) {
      return { view: 'watch', videoId: vidId };
    }
    if (path.includes('/playlist') && u.searchParams.get('list')) {
      return { view: 'playlist', playlistId: u.searchParams.get('list') || '' };
    }
    if (/^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)/i.test(path)) {
      return { view: 'channel', channelRef: rawUrl };
    }
    if (path === '/results' && u.searchParams.get('search_query')) {
      return { view: 'grid', query: u.searchParams.get('search_query') || '' };
    }
    if (path.includes('/shorts')) {
      return { view: 'grid', category: 'shorts' };
    }
  } catch {}
  return { view: 'grid', category: 'all' };
}

export const YouTubeEngine: React.FC<YouTubeEngineProps> = ({
  url,
  isAppFullscreen,
  onSetAppFullscreen,
  onBookmarkVideo,
  onBookmarkVideosBatch,
  onPlayVideoModal,
  onOpenRealBrowser,
  onUpdateTabTitle
}) => {
  const initial = useMemo(() => parseYouTubeUrlState(url), [url]);

  const [railExpanded, setRailExpanded] = useState<boolean>(false);
  const [railSection, setRailSection] = useState<RailSection>('home');
  const [viewMode, setViewMode] = useState<ViewMode>(initial.view);
  const [activeCategory, setActiveCategory] = useState<string>(initial.category || 'recommended');

  // Search state & filters
  const [searchInput, setSearchInput] = useState<string>(initial.query || '');
  const [submittedSearch, setSubmittedSearch] = useState<string>(initial.query || '');
  const [searchSuggestions, setSearchSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);
  const [showFilters, setShowFilters] = useState<boolean>(false);
  const [searchType, setSearchType] = useState<'all' | 'video' | 'channel' | 'playlist'>('all');
  const [searchDuration, setSearchDuration] = useState<'any' | 'short' | 'medium' | 'long'>('any');
  const [searchDate, setSearchDate] = useState<'any' | 'today' | 'week' | 'month'>('any');
  const [searchSort, setSearchSort] = useState<'relevance' | 'view_count' | 'upload_date' | 'rating'>('relevance');

  // Feed / Search collections
  const [videos, setVideos] = useState<YouTubeVideoItem[]>([]);
  const [searchChannels, setSearchChannels] = useState<YouTubeChannelResult[]>([]);
  const [searchPlaylists, setSearchPlaylists] = useState<YouTubePlaylistResult[]>([]);
  const [searchNextCursor, setSearchNextCursor] = useState<string>('');
  const [searchHasMore, setSearchHasMore] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [feedLoading, setFeedLoading] = useState<boolean>(true);
  const [feedError, setFeedError] = useState<string>('');

  // Watch state
  const [watchId, setWatchId] = useState<string>(initial.videoId || '');
  const [watchDetails, setWatchDetails] = useState<YouTubeWatchDetails | null>(null);
  const [relatedVideos, setRelatedVideos] = useState<YouTubeVideoItem[]>([]);
  const [comments, setComments] = useState<YouTubeComment[]>([]);
  const [watchLoading, setWatchLoading] = useState<boolean>(false);
  const [engineMode, setEngineMode] = useState<PlayerEngineMode>('auto');
  const [activeEngine, setActiveEngine] = useState<'hls' | 'native' | 'nocookie'>('nocookie');
  const [embedStartSec, setEmbedStartSec] = useState<number>(0);
  const [selectedCaptionUrl, setSelectedCaptionUrl] = useState<string>('');
  const [descExpanded, setDescExpanded] = useState<boolean>(false);
  const [autoplay, setAutoplay] = useState<boolean>(() => {
    try { return localStorage.getItem('yt_autoplay') !== '0'; } catch { return true; }
  });
  const [likedWatch, setLikedWatch] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('yt_liked_watch') || '{}'); } catch { return {}; }
  });
  const [dislikedWatch, setDislikedWatch] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('yt_disliked_watch') || '{}'); } catch { return {}; }
  });
  const [localCommentsByVideo, setLocalCommentsByVideo] = useState<Record<string, Array<{ id?: string; author: string; avatar?: string; text: string; likes: string; published: string }>>>(() => {
    try { return JSON.parse(localStorage.getItem('yt_local_comments') || '{}'); } catch { return {}; }
  });
  const [newWatchComment, setNewWatchComment] = useState<string>('');
  const [watchError, setWatchError] = useState<string>('');
  const [watchReloadTick, setWatchReloadTick] = useState<number>(0);
  const hubHydratedRef = useRef<boolean>(false);

  // Channel & Playlist View state
  const [channelRef, setChannelRef] = useState<string>(initial.channelRef || '');
  const [channelInfo, setChannelInfo] = useState<YouTubeChannelInfo | null>(null);
  const [channelTab, setChannelTab] = useState<'videos' | 'shorts' | 'lives' | 'playlists'>('videos');
  const [channelData, setChannelData] = useState<{
    videos: YouTubeVideoItem[];
    shorts: YouTubeVideoItem[];
    lives: YouTubeVideoItem[];
    playlists: YouTubePlaylistResult[];
  }>({ videos: [], shorts: [], lives: [], playlists: [] });
  const [channelLoading, setChannelLoading] = useState<boolean>(false);

  const [playlistId, setPlaylistId] = useState<string>(initial.playlistId || '');
  const [playlistInfo, setPlaylistInfo] = useState<{ title: string; author: string; description: string; totalItems: string } | null>(null);
  const [playlistVideos, setPlaylistVideos] = useState<YouTubeVideoItem[]>([]);
  const [playlistLoading, setPlaylistLoading] = useState<boolean>(false);

  // Local Persistent State: Subscriptions, Watch Progress, Library, Mini-Player, AI Digest, Watch Party, Settings
  const [subscribedChannels, setSubscribedChannels] = useState<Array<{ id: string; title: string; avatar?: string; url: string }>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('yt_subscribed_channels') || 'null');
      return Array.isArray(saved) ? saved : [
        { id: 'CazeTV', title: 'CazéTV', url: 'https://www.youtube.com/@CazeTV' },
        { id: 'UC_x5XG1OV2P6uZZ5FSM9Ttw', title: 'Google for Developers', url: 'https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw' }
      ];
    } catch {
      return [];
    }
  });
  const [watchHistory, setWatchHistory] = useState<YouTubeVideoItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('yt_watch_history') || '[]');
    } catch {
      return [];
    }
  });
  const [watchProgressMap, setWatchProgressMap] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem('yt_watch_progress') || '{}');
    } catch {
      return {};
    }
  });

  // UI Overlays & Tools
  const [digestVideoId, setDigestVideoId] = useState<string | null>(null);
  const [showBell, setShowBell] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [defaultEnginePref, setDefaultEnginePref] = useState<PlayerEngineMode>(() => {
    try {
      const saved = localStorage.getItem('yt_engine_pref');
      if (saved === 'auto' || saved === 'hls' || saved === 'native' || saved === 'nocookie') return saved;
    } catch {}
    return 'auto';
  });
  const [theaterMode, setTheaterMode] = useState<boolean>(() => {
    try { return localStorage.getItem('yt_theater_mode') === '1'; } catch { return false; }
  });
  const [selectMode, setSelectMode] = useState<boolean>(false);
  const [selectedVideoIds, setSelectedVideoIds] = useState<Record<string, boolean>>({});
  const [miniPlayerVideo, setMiniPlayerVideo] = useState<YouTubeVideoItem | null>(null);
  const [miniPaused, setMiniPaused] = useState<boolean>(false);
  const [watchPartyOpen, setWatchPartyOpen] = useState<boolean>(false);
  const [partyChat, setPartyChat] = useState<Array<{ user: string; text: string }>>([
    { user: 'Host', text: 'Watch Party pronta! Sincronize o playback com seus amigos.' }
  ]);
  const [partyInput, setPartyInput] = useState<string>('');
  const [toastMsg, setToastMsg] = useState<string>('');
  const [hiddenVideoIds, setHiddenVideoIds] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('yt_hidden_videos') || '{}');
    } catch {
      return {};
    }
  });
  const [autoSkipSponsors, setAutoSkipSponsors] = useState<boolean>(() => {
    try {
      return localStorage.getItem('yt_autoskip_sponsors') !== '0';
    } catch {
      return true;
    }
  });
  const [showAlgoModal, setShowAlgoModal] = useState<boolean>(false);
  const [algoProfile, setAlgoProfile] = useState<BehaviorSummaryResponse | null>(null);
  const [algoLoading, setAlgoLoading] = useState<boolean>(false);

  const videoElemRef = useRef<HTMLVideoElement>(null);
  const hlsInstanceRef = useRef<Hls | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const searchFormRef = useRef<HTMLFormElement>(null);
  const lastSkippedSegRef = useRef<string>('');
  const watchStartTsRef = useRef<number>(0);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? '' : prev)), 2600);
  };

  // Hydrate durable server state once & merge pre-existing localStorage
  useEffect(() => {
    let active = true;
    (async () => {
      const remote = await fetchHubState<Record<string, any>>('youtube');
      if (!active) return;

      if (remote && Object.keys(remote).length > 0) {
        if (Array.isArray(remote.subscribedChannels) && remote.subscribedChannels.length > 0) {
          setSubscribedChannels(prev => mergeUniqueArray(remote.subscribedChannels, prev, c => String(c?.id || c?.title).toLowerCase()));
        }
        if (Array.isArray(remote.watchHistory)) {
          setWatchHistory(prev => mergeUniqueArray(remote.watchHistory, prev, v => String(v?.id || v?.url)).slice(0, 50));
        }
        if (remote.watchProgressMap && typeof remote.watchProgressMap === 'object') {
          setWatchProgressMap(prev => ({ ...prev, ...remote.watchProgressMap }));
        }
        if (remote.likedWatch && typeof remote.likedWatch === 'object') {
          setLikedWatch(prev => ({ ...prev, ...remote.likedWatch }));
        }
        if (remote.dislikedWatch && typeof remote.dislikedWatch === 'object') {
          setDislikedWatch(prev => ({ ...prev, ...remote.dislikedWatch }));
        }
        if (remote.localCommentsByVideo && typeof remote.localCommentsByVideo === 'object') {
          setLocalCommentsByVideo(prev => mergeRecordLists(remote.localCommentsByVideo, prev));
        }
        if (remote.hiddenVideoIds && typeof remote.hiddenVideoIds === 'object') {
          setHiddenVideoIds(prev => ({ ...prev, ...remote.hiddenVideoIds }));
        }
        if (typeof remote.autoSkipSponsors === 'boolean') setAutoSkipSponsors(remote.autoSkipSponsors);
        if (typeof remote.theaterMode === 'boolean') setTheaterMode(remote.theaterMode);
        if (typeof remote.autoplay === 'boolean') setAutoplay(remote.autoplay);
        if (remote.defaultEnginePref === 'auto' || remote.defaultEnginePref === 'hls' || remote.defaultEnginePref === 'native' || remote.defaultEnginePref === 'nocookie') {
          setDefaultEnginePref(remote.defaultEnginePref);
        }
      }

      hubHydratedRef.current = true;

      try {
        const readJson = (k: string, fb: any) => {
          const raw = localStorage.getItem(k);
          return raw ? JSON.parse(raw) : fb;
        };
        const patch: Record<string, any> = {};
        const subs = readJson('yt_subscribed_channels', []);
        if (Array.isArray(subs) && subs.length > 0) {
          patch.subscribedChannels = mergeUniqueArray(Array.isArray(remote?.subscribedChannels) ? remote!.subscribedChannels : [], subs, (c: any) => String(c?.id || c?.title).toLowerCase());
        }
        const hist = readJson('yt_watch_history', []);
        if (Array.isArray(hist) && hist.length > 0) {
          patch.watchHistory = mergeUniqueArray(Array.isArray(remote?.watchHistory) ? remote!.watchHistory : [], hist, (v: any) => String(v?.id || v?.url)).slice(0, 50);
        }
        const prog = readJson('yt_watch_progress', {});
        if (prog && typeof prog === 'object' && Object.keys(prog).length > 0) {
          patch.watchProgressMap = { ...prog, ...(remote?.watchProgressMap || {}) };
        }
        const hv = readJson('yt_hidden_videos', {});
        if (hv && typeof hv === 'object' && Object.keys(hv).length > 0) {
          patch.hiddenVideoIds = { ...hv, ...(remote?.hiddenVideoIds || {}) };
        }
        const lc = readJson('yt_local_comments', {});
        if (lc && typeof lc === 'object' && Object.keys(lc).length > 0) {
          patch.localCommentsByVideo = mergeRecordLists(remote?.localCommentsByVideo || {}, lc);
        }
        if (Object.keys(patch).length > 0) {
          saveHubScopePatch('youtube', patch);
        }
      } catch {}
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    try { localStorage.setItem('yt_subscribed_channels', JSON.stringify(subscribedChannels)); } catch {}
    if (hubHydratedRef.current && subscribedChannels.length > 0) saveHubScopePatch('youtube', { subscribedChannels });
  }, [subscribedChannels]);
  useEffect(() => {
    try { localStorage.setItem('yt_watch_history', JSON.stringify(watchHistory.slice(0, 50))); } catch {}
    if (hubHydratedRef.current && watchHistory.length > 0) saveHubScopePatch('youtube', { watchHistory: watchHistory.slice(0, 50) });
  }, [watchHistory]);
  useEffect(() => {
    try { localStorage.setItem('yt_watch_progress', JSON.stringify(watchProgressMap)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('youtube', { watchProgressMap });
  }, [watchProgressMap]);
  useEffect(() => {
    try { localStorage.setItem('yt_hidden_videos', JSON.stringify(hiddenVideoIds)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('youtube', { hiddenVideoIds });
  }, [hiddenVideoIds]);
  useEffect(() => {
    try { localStorage.setItem('yt_liked_watch', JSON.stringify(likedWatch)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('youtube', { likedWatch });
  }, [likedWatch]);
  useEffect(() => {
    try { localStorage.setItem('yt_disliked_watch', JSON.stringify(dislikedWatch)); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('youtube', { dislikedWatch });
  }, [dislikedWatch]);
  useEffect(() => {
    try { localStorage.setItem('yt_local_comments', JSON.stringify(localCommentsByVideo)); } catch {}
    if (hubHydratedRef.current && Object.keys(localCommentsByVideo).length > 0) saveHubScopePatch('youtube', { localCommentsByVideo });
  }, [localCommentsByVideo]);
  useEffect(() => {
    try { localStorage.setItem('yt_autoskip_sponsors', autoSkipSponsors ? '1' : '0'); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('youtube', { autoSkipSponsors });
  }, [autoSkipSponsors]);
  useEffect(() => {
    try { localStorage.setItem('yt_engine_pref', defaultEnginePref); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('youtube', { defaultEnginePref });
  }, [defaultEnginePref]);
  useEffect(() => {
    try { localStorage.setItem('yt_theater_mode', theaterMode ? '1' : '0'); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('youtube', { theaterMode });
  }, [theaterMode]);
  useEffect(() => {
    try { localStorage.setItem('yt_autoplay', autoplay ? '1' : '0'); } catch {}
    if (hubHydratedRef.current) saveHubScopePatch('youtube', { autoplay });
  }, [autoplay]);

  // Live YouTube autocomplete suggestions
  useEffect(() => {
    const q = searchInput.trim();
    if (!q || q.length < 2 || !showSuggestions) {
      setSearchSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`/api/youtube/suggest?q=${encodeURIComponent(q)}`);
        const d = await r.json();
        setSearchSuggestions(Array.isArray(d.suggestions) ? d.suggestions.slice(0, 8) : []);
      } catch {
        setSearchSuggestions([]);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [searchInput, showSuggestions]);

  // Close suggestions dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchFormRef.current && !searchFormRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const openAlgoModal = async () => {
    setShowAlgoModal(true);
    setAlgoLoading(true);
    const prof = await fetchBehaviorProfile();
    setAlgoProfile(prof);
    setAlgoLoading(false);
  };

  const handleResetAlgo = async () => {
    const ok = await resetBehaviorProfile();
    if (ok) {
      const prof = await fetchBehaviorProfile();
      setAlgoProfile(prof);
      setHiddenVideoIds({});
      showToast('Algoritmo resetado! Feed atualizado.');
      if (viewMode === 'grid' && !submittedSearch) {
        void loadFeedOrSearch();
      }
    }
  };

  // Sync URL prop updates from parent Tab bar
  useEffect(() => {
    const st = parseYouTubeUrlState(url);
    if (st.view === 'watch' && st.videoId) {
      setWatchId(st.videoId);
      setViewMode('watch');
    } else if (st.view === 'channel' && st.channelRef) {
      setChannelRef(st.channelRef);
      setViewMode('channel');
    } else if (st.view === 'playlist' && st.playlistId) {
      setPlaylistId(st.playlistId);
      setViewMode('playlist');
    } else if (st.query) {
      setSearchInput(st.query);
      setSubmittedSearch(st.query);
      setViewMode('grid');
    }
  }, [url]);

  // Fetch Feed or Search
  const loadFeedOrSearch = async () => {
    setFeedLoading(true);
    setFeedError('');
    setSearchNextCursor('');
    setSearchHasMore(false);
    try {
      if (submittedSearch) {
        const params = new URLSearchParams({
          q: submittedSearch,
          type: searchType,
          duration: searchDuration,
          uploadDate: searchDate,
          sort: searchSort
        });
        const res = await fetch(`/api/youtube/search?${params.toString()}`);
        const data = await res.json();
        setVideos(Array.isArray(data.videos) ? data.videos : []);
        setSearchChannels(Array.isArray(data.channels) ? data.channels : []);
        setSearchPlaylists(Array.isArray(data.playlists) ? data.playlists : []);
        setSearchNextCursor(typeof data.nextCursor === 'string' ? data.nextCursor : '');
        setSearchHasMore(Boolean(data.hasMore && data.nextCursor));
        onUpdateTabTitle?.(`${submittedSearch} - YouTube`);
      } else {
        let cat = activeCategory;
        if (railSection === 'shorts') cat = 'shorts';
        else if (railSection === 'music') cat = 'music';
        else if (railSection === 'ai') cat = 'tech';
        else if (railSection === 'subscriptions' && subscribedChannels.length > 0) {
          const query = subscribedChannels.slice(0, 2).map(s => s.title).join(' ');
          const srRes = await fetch(`/api/youtube/search?q=${encodeURIComponent(query)}&type=video`);
          const srData = await srRes.json();
          setVideos(Array.isArray(srData.videos) ? srData.videos : []);
          setSearchChannels([]);
          setSearchPlaylists([]);
          setSearchNextCursor(typeof srData.nextCursor === 'string' ? srData.nextCursor : '');
          setSearchHasMore(Boolean(srData.hasMore && srData.nextCursor));
          onUpdateTabTitle?.('Inscrições - YouTube');
          setFeedLoading(false);
          return;
        }
        const res = await fetch(`/api/youtube/feed?category=${encodeURIComponent(cat)}`);
        const data = await res.json();
        setVideos(Array.isArray(data.videos) ? data.videos : []);
        setSearchChannels([]);
        setSearchPlaylists([]);
        onUpdateTabTitle?.('YouTube Smart Hub');
      }
    } catch {
      setFeedError('Erro ao carregar vídeos do YouTube. Tente novamente.');
    } finally {
      setFeedLoading(false);
    }
  };

  const loadMoreSearch = async () => {
    if (loadingMore || !searchHasMore || !searchNextCursor) return;
    const query = submittedSearch || (railSection === 'subscriptions' ? subscribedChannels.slice(0, 2).map(s => s.title).join(' ') : '');
    if (!query) return;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({
        q: query,
        cursor: searchNextCursor,
        type: searchType,
        duration: searchDuration,
        uploadDate: searchDate,
        sort: searchSort
      });
      const res = await fetch(`/api/youtube/search?${params.toString()}`);
      const data = await res.json();
      const incoming: YouTubeVideoItem[] = Array.isArray(data.videos) ? data.videos : [];
      if (incoming.length > 0) {
        setVideos(prev => {
          const seen = new Set(prev.map(v => v.id));
          return [...prev, ...incoming.filter(v => !seen.has(v.id))];
        });
      }
      const next = typeof data.nextCursor === 'string' ? data.nextCursor : '';
      const hasMore = Boolean(data.hasMore && next && incoming.length > 0);
      setSearchNextCursor(hasMore ? next : '');
      setSearchHasMore(hasMore);
    } catch {
      setSearchHasMore(false);
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (viewMode === 'grid') {
      void loadFeedOrSearch();
    }
  }, [viewMode, activeCategory, submittedSearch, searchType, searchDuration, searchDate, searchSort, railSection]);

  // Infinite scroll IntersectionObserver for YouTube search & subscriptions
  useEffect(() => {
    if (viewMode !== 'grid' || !searchHasMore || feedLoading) return;
    const el = loadMoreRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some(e => e.isIntersecting)) {
          void loadMoreSearch();
        }
      },
      { rootMargin: '800px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [viewMode, searchHasMore, searchNextCursor, feedLoading, loadingMore]);

  // Fetch Watch Details
  useEffect(() => {
    if (viewMode !== 'watch' || !watchId) return;
    let cancelled = false;
    setWatchLoading(true);
    setWatchError('');
    setEmbedStartSec(0);
    setSelectedCaptionUrl('');
    setEngineMode(defaultEnginePref);

    fetch(`/api/youtube/video?id=${encodeURIComponent(watchId)}`)
      .then(r => r.json())
      .then(data => {
        if (cancelled) return;
        if (data?.success && data.video) {
          const v: YouTubeWatchDetails = data.video;
          setWatchDetails(v);
          setRelatedVideos(Array.isArray(data.related) ? data.related : []);
          setComments(Array.isArray(data.comments) ? data.comments : []);
          onUpdateTabTitle?.(`${v.title} - YouTube`);
          watchStartTsRef.current = Date.now();
          lastSkippedSegRef.current = '';
          trackBehavior({
            platform: 'youtube',
            action: 'watch',
            itemId: v.id,
            title: v.title,
            creator: v.author,
            text: v.description?.slice(0, 240)
          });

          // Pick initial engine safely: try HLS/Native if direct stream exists, else nocookie embed immediately
          if (defaultEnginePref === 'nocookie' || !v.hasDirectStream) {
            setActiveEngine('nocookie');
          } else if (v.hlsProxyUrl && (defaultEnginePref === 'auto' || defaultEnginePref === 'hls')) {
            setActiveEngine('hls');
          } else if (v.directStreamProxyUrl) {
            setActiveEngine('native');
          } else {
            setActiveEngine('nocookie');
          }

          // Save to watch history & progress
          setWatchHistory(prev => {
            const entry: YouTubeVideoItem = {
              id: v.id,
              title: v.title,
              author: v.author,
              authorId: v.channelId,
              duration: v.duration,
              views: v.views,
              thumbnailUrl: v.thumbnailUrl,
              isLive: v.isLive,
              url: `https://www.youtube.com/watch?v=${v.id}`
            };
            return [entry, ...prev.filter(x => x.id !== v.id)].slice(0, 50);
          });
        } else {
          setWatchError(data?.error || 'Não foi possível carregar detalhes e comentários deste vídeo (player incorporado ativo).');
          setActiveEngine('nocookie');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWatchError('Falha ao carregar detalhes do vídeo. Player alternativo ativo.');
          setActiveEngine('nocookie');
        }
      })
      .finally(() => {
        if (!cancelled) setWatchLoading(false);
      });

    return () => {
      cancelled = true;
      const started = watchStartTsRef.current;
      if (started > 0) {
        const secs = Math.round((Date.now() - started) / 1000);
        if (secs >= 8) {
          trackBehavior({
            platform: 'youtube',
            action: 'dwell',
            itemId: watchId,
            dwellSeconds: Math.min(secs, 600)
          });
        }
        watchStartTsRef.current = 0;
      }
    };
  }, [viewMode, watchId, watchReloadTick]);

  // Attach HLS or Native Video when activeEngine is 'hls' or 'native'
  useEffect(() => {
    if (viewMode !== 'watch' || !watchDetails) return;
    const vid = videoElemRef.current;
    if (hlsInstanceRef.current) {
      try { hlsInstanceRef.current.destroy(); } catch {}
      hlsInstanceRef.current = null;
    }
    if (!vid || activeEngine === 'nocookie') return;

    if (activeEngine === 'hls' && watchDetails.hlsProxyUrl) {
      if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true });
        hlsInstanceRef.current = hls;
        hls.loadSource(watchDetails.hlsProxyUrl);
        hls.attachMedia(vid);
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal) {
            if (watchDetails.directStreamProxyUrl) setActiveEngine('native');
            else setActiveEngine('nocookie');
          }
        });
        return () => {
          try { hls.destroy(); } catch {}
          hlsInstanceRef.current = null;
        };
      } else {
        vid.src = watchDetails.hlsProxyUrl;
      }
    } else if (activeEngine === 'native' && watchDetails.directStreamProxyUrl) {
      vid.src = watchDetails.directStreamProxyUrl;
    } else {
      setActiveEngine('nocookie');
    }
  }, [viewMode, watchDetails, activeEngine]);

  // Fetch Channel Details
  useEffect(() => {
    if (viewMode !== 'channel' || !channelRef) return;
    setChannelLoading(true);
    setChannelTab('videos');
    fetch(`/api/youtube/channel?url=${encodeURIComponent(channelRef)}`)
      .then(r => r.json())
      .then(data => {
        if (data?.success) {
          setChannelInfo(data.channel || null);
          setChannelData({
            videos: Array.isArray(data.videos) ? data.videos : [],
            shorts: Array.isArray(data.shorts) ? data.shorts : [],
            lives: Array.isArray(data.lives) ? data.lives : [],
            playlists: Array.isArray(data.playlists) ? data.playlists : []
          });
          onUpdateTabTitle?.(`${data.channel?.title || 'Canal'} - YouTube`);
        }
      })
      .catch(() => {})
      .finally(() => setChannelLoading(false));
  }, [viewMode, channelRef]);

  // Fetch Playlist Details
  useEffect(() => {
    if (viewMode !== 'playlist' || !playlistId) return;
    setPlaylistLoading(true);
    fetch(`/api/youtube/playlist?list=${encodeURIComponent(playlistId)}`)
      .then(r => r.json())
      .then(data => {
        if (data?.success) {
          setPlaylistInfo(data.playlist || null);
          setPlaylistVideos(Array.isArray(data.videos) ? data.videos : []);
          onUpdateTabTitle?.(`${data.playlist?.title || 'Playlist'} - YouTube`);
        }
      })
      .catch(() => {})
      .finally(() => setPlaylistLoading(false));
  }, [viewMode, playlistId]);

  const openVideo = (v: YouTubeVideoItem) => {
    setWatchId(v.id);
    setViewMode('watch');
    if (railSection === 'music' || /música|music|podcast|lofi/i.test(v.title)) {
      setMiniPlayerVideo(v);
    }
  };

  const openChannel = (ref: string) => {
    if (!ref) return;
    setChannelRef(ref);
    setViewMode('channel');
  };

  const openPlaylist = (pid: string) => {
    if (!pid) return;
    setPlaylistId(pid);
    setViewMode('playlist');
  };

  const isChannelSubscribed = (idOrName: string) =>
    subscribedChannels.some(c => c.id === idOrName || c.title.toLowerCase() === idOrName.toLowerCase());

  const toggleSubscribe = (ch: { id: string; title: string; avatar?: string; url: string }) => {
    setSubscribedChannels(prev => {
      const exists = prev.some(c => c.id === ch.id || c.title.toLowerCase() === ch.title.toLowerCase());
      const next = exists
        ? prev.filter(c => c.id !== ch.id && c.title.toLowerCase() !== ch.title.toLowerCase())
        : [ch, ...prev];
      if (hubHydratedRef.current) {
        saveHubScopePatch('youtube', { subscribedChannels: next }, { explicitDelete: exists, immediate: true });
      }
      if (!exists) {
        trackBehavior({ platform: 'youtube', action: 'subscribe', creator: ch.title, title: ch.title });
      }
      showToast(exists ? `Inscrição removida de ${ch.title}` : `Inscrito permanentemente em ${ch.title}!`);
      return next;
    });
  };

  const handleHideVideo = (v: YouTubeVideoItem) => {
    setHiddenVideoIds(prev => ({ ...prev, [v.id]: true }));
    trackBehavior({
      platform: 'youtube',
      action: 'not_interested',
      itemId: v.id,
      title: v.title,
      creator: v.author
    });
    showToast('Vídeo ocultado. O algoritmo vai evitar parecidos.');
  };

  const handleBookmarkYT = (v: YouTubeVideoItem) => {
    onBookmarkVideo({
      isVideo: true,
      type: v.isShort ? 'shorts' : 'youtube',
      title: v.title,
      url: v.url || `https://www.youtube.com/watch?v=${v.id}`,
      thumbnailUrl: v.thumbnailUrl || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
      duration: v.isLive ? 'AO VIVO' : (v.duration || 'HD'),
      resolution: '1080p',
      channelOrAuthor: v.author
    });
    trackBehavior({
      platform: 'youtube',
      action: 'save',
      itemId: v.id,
      title: v.title,
      creator: v.author
    });
    showToast('Vídeo salvo em Favoritos!');
  };

  const handleBatchSave = () => {
    const picked = videos.filter(v => selectedVideoIds[v.id]);
    if (picked.length === 0) return;
    if (onBookmarkVideosBatch) {
      onBookmarkVideosBatch(picked.map(v => ({
        url: v.url || `https://www.youtube.com/watch?v=${v.id}`,
        title: v.title,
        thumbnailUrl: v.thumbnailUrl,
        duration: v.duration,
        channelOrAuthor: v.author
      })));
    } else {
      picked.forEach(handleBookmarkYT);
    }
    showToast(`${picked.length} vídeo(s) salvos nos favoritos!`);
    setSelectedVideoIds({});
    setSelectMode(false);
  };

  const seekChapter = (sec: number) => {
    const vid = videoElemRef.current;
    if (activeEngine !== 'nocookie' && vid) {
      try {
        vid.currentTime = sec;
        void vid.play();
      } catch {}
    } else {
      setEmbedStartSec(sec);
    }
    showToast(`Pulando para ${Math.floor(sec / 60)}:${Math.floor(sec % 60).toString().padStart(2, '0')}`);
  };

  const renderVideoCard = (v: YouTubeVideoItem) => {
    const isSelected = !!selectedVideoIds[v.id];
    const progressPct = watchProgressMap[v.id] || 0;
    const digestOpen = digestVideoId === v.id;

    return (
      <div
        key={v.id}
        onClick={() => {
          if (selectMode) {
            setSelectedVideoIds(prev => ({ ...prev, [v.id]: !prev[v.id] }));
          } else {
            openVideo(v);
          }
        }}
        className={`omni-feed-card-compact group flex flex-col rounded-2xl bg-[#151821] border transition-colors cursor-pointer overflow-hidden ${
          isSelected ? 'border-red-500 ring-1 ring-red-500/50' : 'border-white/[0.07] hover:border-white/20'
        }`}
      >
        {/* Thumbnail */}
        <div className="relative aspect-video bg-zinc-950 overflow-hidden">
          <img
            src={v.thumbnailUrl || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`}
            alt={v.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />

          {/* Selection Checkbox */}
          {selectMode && (
            <div className="absolute top-2 left-2 z-10">
              <div className={`w-5 h-5 rounded border flex items-center justify-center ${
                isSelected ? 'bg-red-600 border-red-400 text-white' : 'bg-black/70 border-white/40'
              }`}>
                {isSelected && <Check className="w-3.5 h-3.5" />}
              </div>
            </div>
          )}

          {/* Top Left HD / AI Digest Spark */}
          <div className="absolute top-2 right-2 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setDigestVideoId(digestOpen ? null : v.id)}
              title="AI Timeline Digest"
              className={`p-1.5 rounded-lg backdrop-blur-sm border transition-colors ${
                digestOpen
                  ? 'bg-amber-500 text-black border-amber-300'
                  : 'bg-black/70 hover:bg-black text-amber-300 border-white/15 opacity-90 sm:opacity-0 sm:group-hover:opacity-100'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleBookmarkYT(v)}
              title="Favoritar vídeo"
              className="p-1.5 rounded-lg bg-black/70 hover:bg-black text-zinc-200 hover:text-amber-400 border border-white/15 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
            >
              <Star className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleHideVideo(v)}
              title="Não tenho interesse"
              className="p-1.5 rounded-lg bg-black/70 hover:bg-red-600/80 text-zinc-200 hover:text-white border border-white/15 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
            >
              <EyeOff className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Bottom Right Duration / Live / Shorts Badge */}
          <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md text-[11px] font-bold tracking-tight flex items-center gap-1">
            {v.isLive ? (
              <span className="px-1.5 py-0.5 rounded bg-red-600 text-white flex items-center gap-1">
                <Radio className="w-3 h-3 animate-pulse" />
                <span>AO VIVO</span>
              </span>
            ) : v.isShort || v.duration === 'SHORTS' ? (
              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white">SHORTS</span>
            ) : (
              <span className="px-1.5 py-0.5 rounded bg-black/80 text-white border border-white/10">
                {v.duration || 'HD'}
              </span>
            )}
          </div>

          {/* Watched Progress Red Bar */}
          {progressPct > 0 && (
            <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20">
              <div style={{ width: `${Math.min(100, progressPct)}%` }} className="h-full bg-red-600" />
            </div>
          )}
        </div>

        {/* AI Timeline Digest Popover */}
        {digestOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="mx-3 mt-2.5 p-2.5 rounded-xl bg-[#0F1117] border border-amber-500/30 text-xs text-zinc-300 space-y-1"
          >
            <div className="font-bold text-amber-300 flex items-center gap-1 text-[11px]">
              <Sparkles className="w-3 h-3" />
              <span>AI Timeline Digest</span>
            </div>
            <p className="leading-snug line-clamp-3">
              Resumo: {v.title} por {v.author}. {v.views ? `(${v.views})` : ''} Clique para abrir os capítulos e assistir em HD.
            </p>
          </div>
        )}

        {/* Card Metadata */}
        <div className="p-3 flex gap-2.5 flex-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openChannel(v.authorId ? `https://www.youtube.com/channel/${v.authorId}` : `@${v.author.replace(/\s+/g, '')}`);
            }}
            className="shrink-0 self-start"
            title={`Abrir canal ${v.author}`}
          >
            <img
              src={v.authorAvatar || getChannelInitialAvatar(v.author)}
              alt={v.author}
              className="w-8 h-8 rounded-full object-cover border border-white/10 bg-zinc-800"
            />
          </button>

          <div className="min-w-0 flex-1 flex flex-col justify-between">
            <h3 className="text-[13.5px] font-semibold text-zinc-100 leading-snug line-clamp-2 group-hover:text-white">
              {v.title}
            </h3>
            <div className="mt-1.5 text-xs text-zinc-400 space-y-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openChannel(v.authorId ? `https://www.youtube.com/channel/${v.authorId}` : `@${v.author.replace(/\s+/g, '')}`);
                }}
                className="block truncate hover:text-white hover:underline text-left w-full"
              >
                {v.author}
              </button>
              <div className="truncate text-[11px] text-zinc-500">
                {[v.views, v.published].filter(Boolean).join(' · ') || 'YouTube HD'}
              </div>
              {v.whyRecommended && (
                <div className="truncate text-[10px] text-red-400/90 font-medium pt-0.5">
                  {v.whyRecommended}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const selectedCount = Object.values(selectedVideoIds).filter(Boolean).length;
  const gridDisplayVideos = (railSection === 'library' ? watchHistory : videos).filter(v => !hiddenVideoIds[v.id]);

  return (
    <div className="w-full h-full bg-[#0F1117] text-zinc-100 flex flex-col overflow-hidden select-text">
      {/* Top Smart Hub Header */}
      <header className="shrink-0 h-14 px-3 sm:px-4 border-b border-white/[0.08] bg-[#0F1117] flex items-center justify-between gap-2.5 z-30">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setRailExpanded(e => !e)}
            className="hidden md:flex w-9 h-9 rounded-xl hover:bg-white/[0.08] items-center justify-center text-zinc-300"
            title="Expandir ou recolher menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setViewMode('grid');
              setRailSection('home');
              setSubmittedSearch('');
              setSearchInput('');
              setActiveCategory('all');
            }}
            className="flex items-center gap-2 group"
          >
            <div className="w-8 h-6 rounded-lg bg-red-600 group-hover:bg-red-500 flex items-center justify-center shadow-lg shadow-red-600/25">
              <Play className="w-3.5 h-3.5 text-white fill-current ml-0.5" />
            </div>
            <span className="font-bold text-sm sm:text-base tracking-tight text-white">YouTube</span>
            <span className="hidden lg:inline text-[11px] px-1.5 py-0.5 rounded bg-white/[0.07] text-zinc-300 font-medium">
              Smart Hub
            </span>
          </button>
        </div>

        {/* Center Search + Live Filter + Search Filters Button */}
        <div className="flex-1 max-w-2xl flex items-center gap-2">
          <form
            ref={searchFormRef}
            onSubmit={(e) => {
              e.preventDefault();
              const q = searchInput.trim();
              setShowSuggestions(false);
              setSubmittedSearch(q);
              setViewMode('grid');
              if (q) {
                trackBehavior({ platform: 'youtube', action: 'search', query: q });
              }
            }}
            className="flex-1 relative"
          >
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onFocus={() => setShowSuggestions(true)}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setShowSuggestions(true);
              }}
              placeholder="Pesquisar vídeos, canais, músicas ou @arroba..."
              className="w-full h-9 pl-10 pr-16 rounded-full bg-[#161922] border border-white/10 focus:border-red-500/60 focus:outline-none text-sm text-white placeholder:text-zinc-500"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => { setSearchInput(''); setSubmittedSearch(''); setSearchSuggestions([]); }}
                className="absolute right-9 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowFilters(f => !f)}
              title="Filtros de busca"
              className={`absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full transition-colors ${
                showFilters ? 'text-red-400 bg-red-500/15' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>

            {showSuggestions && searchSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-11 rounded-2xl bg-[#161922] border border-white/15 shadow-2xl overflow-hidden z-50">
                {searchSuggestions.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setSearchInput(sug);
                      setSubmittedSearch(sug);
                      setShowSuggestions(false);
                      setViewMode('grid');
                      trackBehavior({ platform: 'youtube', action: 'search', query: sug });
                    }}
                    className="w-full px-4 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.08] flex items-center gap-2.5"
                  >
                    <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span className="truncate">{sug}</span>
                  </button>
                ))}
              </div>
            )}
          </form>

          <button
            type="button"
            onClick={() => {
              setViewMode('grid');
              setSubmittedSearch('');
              setRailSection('home');
              setActiveCategory('live');
            }}
            className={`hidden sm:flex h-9 px-3 rounded-full text-xs font-bold items-center gap-1.5 shrink-0 transition-colors ${
              activeCategory === 'live' && viewMode === 'grid' && !submittedSearch
                ? 'bg-red-600 text-white shadow-lg shadow-red-600/30'
                : 'bg-red-600/15 hover:bg-red-600/25 text-red-400 border border-red-500/30'
            }`}
          >
            <Radio className="w-3.5 h-3.5 animate-pulse" />
            <span>Ao Vivo</span>
          </button>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 shrink-0 relative">
          <button
            type="button"
            onClick={() => setShowBell(b => !b)}
            className="h-8 w-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center justify-center text-zinc-300 relative"
            title="Notificações de inscrições"
          >
            <Bell className="w-4 h-4" />
            {subscribedChannels.length > 0 && (
              <span className="w-2 h-2 rounded-full bg-red-500 absolute top-1.5 right-1.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSelectMode(v => !v)}
            className={`h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors ${
              selectMode ? 'bg-red-600 text-white border-red-400' : 'bg-white/[0.05] hover:bg-white/[0.1] text-zinc-200 border-white/10'
            }`}
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Selecionar</span>
          </button>

          <button
            type="button"
            onClick={openAlgoModal}
            className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center gap-1.5 text-xs text-zinc-200"
            title="Ver o que o algoritmo aprendeu"
          >
            <Brain className="w-3.5 h-3.5 text-red-400" />
            <span className="hidden lg:inline">Algoritmo</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="h-8 w-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center justify-center text-zinc-300"
            title="Configurações de Reprodução"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenRealBrowser}
            className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center gap-1.5 text-xs text-zinc-300"
            title="Abrir modo navegador interativo"
          >
            <Film className="w-3.5 h-3.5 text-red-400" />
            <span className="hidden lg:inline">Real</span>
          </button>

          {/* Bell Notifications Popover */}
          {showBell && (
            <div className="absolute right-0 top-11 w-72 rounded-2xl bg-[#161922] border border-white/15 shadow-2xl p-3 z-50 space-y-2">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                <span className="text-xs font-bold text-white">Seus Canais Inscritos</span>
                <button type="button" onClick={() => setShowBell(false)} className="text-zinc-400 hover:text-white">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {subscribedChannels.length === 0 ? (
                <p className="text-xs text-zinc-400 py-2">Inscreva-se em canais para acompanhar novos vídeos aqui.</p>
              ) : (
                <div className="space-y-1.5 max-h-52 overflow-y-auto">
                  {subscribedChannels.map(ch => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => { setShowBell(false); openChannel(ch.url); }}
                      className="w-full p-2 rounded-xl hover:bg-white/[0.06] flex items-center gap-2 text-left"
                    >
                      <img src={ch.avatar || getChannelInitialAvatar(ch.title)} alt="" className="w-7 h-7 rounded-full" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{ch.title}</div>
                        <div className="text-[10px] text-zinc-400">Abrir canal →</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Expandable Search Filters Bar */}
      {showFilters && (
        <div className="shrink-0 px-4 py-2.5 border-b border-white/[0.08] bg-[#141720] flex flex-wrap items-center gap-3 text-xs z-20">
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-400">Tipo:</span>
            <select value={searchType} onChange={(e) => setSearchType(e.target.value as any)} className="h-7 px-2 rounded-lg bg-[#0F1117] border border-white/10 text-zinc-200">
              <option value="all">Todos</option>
              <option value="video">Vídeos</option>
              <option value="channel">Canais</option>
              <option value="playlist">Playlists</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-400">Duração:</span>
            <select value={searchDuration} onChange={(e) => setSearchDuration(e.target.value as any)} className="h-7 px-2 rounded-lg bg-[#0F1117] border border-white/10 text-zinc-200">
              <option value="any">Qualquer</option>
              <option value="short">Curta (&lt; 4 min)</option>
              <option value="medium">Média (4–20 min)</option>
              <option value="long">Longa (&gt; 20 min)</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-400">Data:</span>
            <select value={searchDate} onChange={(e) => setSearchDate(e.target.value as any)} className="h-7 px-2 rounded-lg bg-[#0F1117] border border-white/10 text-zinc-200">
              <option value="any">Qualquer data</option>
              <option value="today">Hoje</option>
              <option value="week">Esta semana</option>
              <option value="month">Este mês</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-400">Ordenar:</span>
            <select value={searchSort} onChange={(e) => setSearchSort(e.target.value as any)} className="h-7 px-2 rounded-lg bg-[#0F1117] border border-white/10 text-zinc-200">
              <option value="relevance">Relevância</option>
              <option value="view_count">Mais vistos</option>
              <option value="upload_date">Mais recentes</option>
              <option value="rating">Avaliação</option>
            </select>
          </div>
        </div>
      )}

      {/* Main Layout: Left Nav Rail + Content Area */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Navigation Rail (w-[88px] collapsed / w-[228px] expanded) */}
        <aside
          className={`hidden md:flex flex-col shrink-0 border-r border-white/[0.08] bg-[#0F1117] py-3 px-2 gap-1 overflow-y-auto transition-all duration-200 ${
            railExpanded ? 'w-[228px]' : 'w-[88px]'
          }`}
        >
          {[
            { id: 'home', label: 'Início', icon: Home },
            { id: 'shorts', label: 'Shorts', icon: Zap },
            { id: 'subscriptions', label: 'Inscrições', icon: Users },
            { id: 'ai', label: 'AI Assist', icon: Sparkles },
            { id: 'music', label: 'Música', icon: Music },
            { id: 'library', label: 'Biblioteca', icon: FolderHeart },
            { id: 'playlists', label: 'Playlists', icon: ListVideo }
          ].map(item => {
            const Icon = item.icon;
            const active = railSection === item.id && viewMode === 'grid';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setViewMode('grid');
                  setRailSection(item.id as RailSection);
                  setSubmittedSearch('');
                  if (item.id === 'home') setActiveCategory('all');
                  if (item.id === 'shorts') setActiveCategory('shorts');
                  if (item.id === 'music') setActiveCategory('music');
                  if (item.id === 'playlists') {
                    setSubmittedSearch('playlist mix music');
                    setSearchType('playlist');
                  } else if (searchType === 'playlist') {
                    setSearchType('all');
                  }
                }}
                className={`rounded-xl transition-colors flex ${
                  railExpanded
                    ? 'flex-row items-center gap-3 px-3 py-2.5 text-sm font-medium'
                    : 'flex-col items-center justify-center gap-1 py-2.5 px-1 text-[11px] font-medium'
                } ${
                  active
                    ? 'bg-red-600/15 text-red-400 border border-red-500/25 font-semibold'
                    : 'text-zinc-300 hover:bg-white/[0.06] border border-transparent'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}

          {railExpanded && subscribedChannels.length > 0 && (
            <div className="mt-4 pt-3 border-t border-white/[0.08] px-2 space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Inscrições</div>
              {subscribedChannels.slice(0, 8).map(ch => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => openChannel(ch.url)}
                  className="w-full py-1.5 px-2 rounded-lg hover:bg-white/[0.06] flex items-center gap-2 text-left text-xs text-zinc-300"
                >
                  <img src={ch.avatar || getChannelInitialAvatar(ch.title)} alt="" className="w-5 h-5 rounded-full shrink-0" />
                  <span className="truncate">{ch.title}</span>
                </button>
              ))}
            </div>
          )}
        </aside>

        {/* Right Primary Content Area */}
        <main className="omni-scroll flex-1 min-w-0 overflow-y-auto bg-[#0F1117] pb-20">
          {/* VIEW 1: WATCH VIDEO VIEW */}
          {viewMode === 'watch' && (
            <div className="p-3 sm:p-5 max-w-[1440px] mx-auto">
              <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('grid');
                    onUpdateTabTitle?.('YouTube Smart Hub');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#161922] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Voltar ao Início</span>
                </button>

                {/* Playback Engine Selector + Theater + Player Modal */}
                <div className="flex items-center gap-1.5 flex-wrap text-xs">
                  <div className="flex items-center bg-[#161922] p-0.5 rounded-xl border border-white/10">
                    {[
                      { id: 'hls', label: 'HLS', disabled: !watchDetails?.hlsProxyUrl },
                      { id: 'native', label: 'MP4', disabled: !watchDetails?.directStreamProxyUrl },
                      { id: 'nocookie', label: 'Embed HD', disabled: false }
                    ].map(eng => (
                      <button
                        key={eng.id}
                        type="button"
                        disabled={eng.disabled}
                        onClick={() => setActiveEngine(eng.id as any)}
                        className={`px-2.5 py-1 rounded-lg font-semibold disabled:opacity-35 transition-colors ${
                          activeEngine === eng.id ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {eng.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setTheaterMode(t => !t)}
                    className="px-2.5 py-1.5 rounded-xl bg-[#161922] hover:bg-white/10 border border-white/10 text-zinc-200"
                  >
                    {theaterMode ? 'Modo Padrão' : 'Modo Teatro'}
                  </button>

                  {onSetAppFullscreen && (
                    <button
                      type="button"
                      onClick={() => onSetAppFullscreen(!isAppFullscreen)}
                      className="p-1.5 rounded-xl bg-[#161922] hover:bg-white/10 border border-white/10 text-zinc-200"
                      title="Tela cheia"
                    >
                      {isAppFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                    </button>
                  )}
                </div>
              </div>

              {watchError && (
                <div className="mb-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3">
                  <span className="text-xs text-amber-200">{watchError}</span>
                  <button
                    type="button"
                    onClick={() => setWatchReloadTick(t => t + 1)}
                    className="px-3 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-xs font-semibold text-amber-100 shrink-0"
                  >
                    Tentar novamente
                  </button>
                </div>
              )}

              <div className={`grid gap-5 ${theaterMode ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-12'}`}>
                {/* Video Theater + Metadata + Chapters + Comments */}
                <div className={theaterMode ? '' : 'lg:col-span-8'}>
                  {/* Video Container */}
                  <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-black border border-white/10 shadow-2xl">
                    {activeEngine === 'nocookie' ? (
                      <iframe
                        key={`${watchId}-${embedStartSec}`}
                        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(watchId)}?autoplay=1&rel=0&playsinline=1${embedStartSec > 0 ? `&start=${embedStartSec}` : ''}`}
                        title={watchDetails?.title || 'YouTube Player'}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                        className="w-full h-full border-0"
                      />
                    ) : (
                      <video
                        ref={videoElemRef}
                        controls
                        autoPlay
                        playsInline
                        poster={watchDetails?.thumbnailUrl}
                        onTimeUpdate={(e) => {
                          const vid = e.currentTarget;
                          if (vid.duration > 0) {
                            const pct = Math.round((vid.currentTime / vid.duration) * 100);
                            setWatchProgressMap(prev => ({ ...prev, [watchId]: pct }));
                          }
                          if (autoSkipSponsors && watchDetails?.sponsorSegments?.length) {
                            const t = vid.currentTime;
                            const hit = watchDetails.sponsorSegments.find(s => t >= s.start && t < s.end - 0.5);
                            if (hit) {
                              const key = `${watchId}:${Math.round(hit.start)}-${Math.round(hit.end)}`;
                              if (lastSkippedSegRef.current !== key) {
                                lastSkippedSegRef.current = key;
                                try {
                                  vid.currentTime = hit.end;
                                  showToast(`SponsorBlock pulou ${hit.category}`);
                                } catch {}
                              }
                            }
                          }
                        }}
                        onEnded={() => {
                          if (autoplay && relatedVideos.length > 0) {
                            openVideo(relatedVideos[0]);
                          }
                        }}
                        onError={() => setActiveEngine('nocookie')}
                        className="w-full h-full object-contain bg-black"
                      >
                        {selectedCaptionUrl && (
                          <track kind="subtitles" src={selectedCaptionUrl} default label="Legendas" />
                        )}
                      </video>
                    )}

                    {watchLoading && !watchDetails && (
                      <div className="absolute inset-0 bg-black/70 flex items-center justify-center pointer-events-none">
                        <Loader2 className="w-8 h-8 animate-spin text-red-500" />
                      </div>
                    )}
                  </div>

                  {/* Video Title + Channel Row + Actions */}
                  <div className="mt-4 space-y-3">
                    <h1 className="text-lg sm:text-xl font-bold text-white leading-snug">
                      {watchDetails?.title || 'Carregando vídeo...'}
                    </h1>

                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => openChannel(watchDetails?.channelUrl || `@${watchDetails?.author?.replace(/\s+/g, '') || 'youtube'}`)}
                          className="shrink-0"
                        >
                          <img
                            src={watchDetails?.channelAvatar || getChannelInitialAvatar(watchDetails?.author || 'Y')}
                            alt={watchDetails?.author || ''}
                            className="w-10 h-10 rounded-full object-cover border border-white/15"
                          />
                        </button>
                        <div>
                          <button
                            type="button"
                            onClick={() => openChannel(watchDetails?.channelUrl || `@${watchDetails?.author?.replace(/\s+/g, '') || 'youtube'}`)}
                            className="font-bold text-sm text-white hover:underline block text-left"
                          >
                            {watchDetails?.author || 'Canal YouTube'}
                          </button>
                          <div className="text-xs text-zinc-400">
                            {watchDetails?.subscriberCount || watchDetails?.views || 'YouTube'}
                          </div>
                        </div>

                        {watchDetails && (
                          <button
                            type="button"
                            onClick={() => toggleSubscribe({
                              id: watchDetails.channelId || watchDetails.author,
                              title: watchDetails.author,
                              avatar: watchDetails.channelAvatar,
                              url: watchDetails.channelUrl || `@${watchDetails.author.replace(/\s+/g, '')}`
                            })}
                            className={`ml-2 px-4 h-9 rounded-full text-xs font-bold transition-colors ${
                              isChannelSubscribed(watchDetails.channelId || watchDetails.author)
                                ? 'bg-white/10 text-white border border-white/15'
                                : 'bg-white text-black hover:bg-zinc-200'
                            }`}
                          >
                            {isChannelSubscribed(watchDetails.channelId || watchDetails.author) ? 'Inscrito' : 'Inscrever-se'}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap text-xs">
                        <div className="flex items-center h-9 rounded-full bg-white/[0.06] border border-white/10 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => {
                              const next = !likedWatch[watchId];
                              setLikedWatch(prev => ({ ...prev, [watchId]: next }));
                              if (next) {
                                setDislikedWatch(prev => ({ ...prev, [watchId]: false }));
                                if (watchDetails) {
                                  trackBehavior({
                                    platform: 'youtube',
                                    action: 'like',
                                    itemId: watchDetails.id,
                                    title: watchDetails.title,
                                    creator: watchDetails.author
                                  });
                                }
                              }
                            }}
                            className={`h-full px-3 flex items-center gap-1.5 font-semibold transition-colors ${
                              likedWatch[watchId] ? 'bg-red-600/25 text-red-400' : 'hover:bg-white/[0.08] text-zinc-200'
                            }`}
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                            <span>{(Number(watchDetails?.likes || 0) + (likedWatch[watchId] ? 1 : 0)).toLocaleString('pt-BR')}</span>
                          </button>
                          <div className="w-px h-5 bg-white/10" />
                          <button
                            type="button"
                            title={watchDetails?.rating ? `Avaliação: ${Math.round((watchDetails.rating / 5) * 100)}%` : 'Return YouTube Dislike'}
                            onClick={() => {
                              const next = !dislikedWatch[watchId];
                              setDislikedWatch(prev => ({ ...prev, [watchId]: next }));
                              if (next) {
                                setLikedWatch(prev => ({ ...prev, [watchId]: false }));
                                if (watchDetails) {
                                  trackBehavior({
                                    platform: 'youtube',
                                    action: 'dislike',
                                    itemId: watchDetails.id,
                                    title: watchDetails.title,
                                    creator: watchDetails.author
                                  });
                                }
                              }
                            }}
                            className={`h-full px-3 flex items-center gap-1.5 font-semibold transition-colors ${
                              dislikedWatch[watchId] ? 'bg-zinc-700 text-white' : 'hover:bg-white/[0.08] text-zinc-300'
                            }`}
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                            <span>
                              {watchDetails?.dislikes || dislikedWatch[watchId]
                                ? (Number(watchDetails?.dislikes || 0) + (dislikedWatch[watchId] ? 1 : 0)).toLocaleString('pt-BR')
                                : '—'}
                            </span>
                          </button>
                        </div>
                        {typeof watchDetails?.rating === 'number' && watchDetails.rating > 0 && (
                          <span className="text-[11px] font-semibold text-zinc-400 px-1">
                            {Math.round((watchDetails.rating / 5) * 100)}% aprovação
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            if (!watchDetails) return;
                            handleBookmarkYT({
                              id: watchDetails.id,
                              title: watchDetails.title,
                              author: watchDetails.author,
                              duration: watchDetails.duration,
                              thumbnailUrl: watchDetails.thumbnailUrl,
                              url: `https://www.youtube.com/watch?v=${watchDetails.id}`
                            });
                          }}
                          className="h-9 px-3.5 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-zinc-200 font-semibold flex items-center gap-1.5"
                        >
                          <Star className="w-3.5 h-3.5 text-amber-400" />
                          <span>Favoritar</span>
                        </button>

                        {watchDetails && (
                          <button
                            type="button"
                            onClick={() => {
                              setMiniPlayerVideo({
                                id: watchDetails.id,
                                title: watchDetails.title,
                                author: watchDetails.author,
                                duration: watchDetails.duration,
                                thumbnailUrl: watchDetails.thumbnailUrl,
                                url: `https://www.youtube.com/watch?v=${watchDetails.id}`
                              });
                              showToast('Fixado no Mini-Player!');
                            }}
                            className="h-9 px-3.5 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-zinc-200 font-semibold flex items-center gap-1.5"
                          >
                            <Music className="w-3.5 h-3.5 text-red-400" />
                            <span>Mini-Player</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            const watchUrl = `https://www.youtube.com/watch?v=${watchId}`;
                            try { navigator.clipboard?.writeText(watchUrl); } catch {}
                            showToast('Link copiado!');
                          }}
                          className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-zinc-200 flex items-center gap-1.5"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>

                        {watchDetails?.captions && watchDetails.captions.length > 0 && (
                          <div className="flex items-center gap-1.5 h-9 px-2.5 rounded-full bg-white/[0.06] border border-white/10">
                            <Subtitles className="w-3.5 h-3.5 text-zinc-300" />
                            <select
                              value={selectedCaptionUrl}
                              onChange={(e) => setSelectedCaptionUrl(e.target.value)}
                              className="bg-transparent text-xs text-zinc-200 focus:outline-none"
                            >
                              <option value="" className="bg-[#161922]">Sem legendas</option>
                              {watchDetails.captions.map((cap, idx) => (
                                <option key={`${cap.lang}-${idx}`} value={cap.vttUrl} className="bg-[#161922]">
                                  {cap.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* SponsorBlock Skip Segments Strip */}
                    {watchDetails?.sponsorSegments && watchDetails.sponsorSegments.length > 0 && (
                      <div className="p-3 rounded-2xl bg-[#161922] border border-emerald-500/25 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="font-bold text-emerald-400 flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>SponsorBlock ({watchDetails.sponsorSegments.length} trecho{watchDetails.sponsorSegments.length > 1 ? 's' : ''})</span>
                          </div>
                          <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={autoSkipSponsors}
                              onChange={(e) => setAutoSkipSponsors(e.target.checked)}
                              className="accent-emerald-500"
                            />
                            <span>Pulo automático (HLS/MP4)</span>
                          </label>
                        </div>
                        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
                          {watchDetails.sponsorSegments.map((seg, idx) => {
                            const fmt = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
                            return (
                              <button
                                key={`${seg.category}-${seg.start}-${idx}`}
                                type="button"
                                onClick={() => seekChapter(Math.ceil(seg.end))}
                                className="shrink-0 px-2.5 py-1 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] text-emerald-200 flex items-center gap-1.5"
                              >
                                <SkipForward className="w-3 h-3" />
                                <span className="capitalize font-semibold">{seg.category}</span>
                                <span className="text-emerald-300/80">{fmt(seg.start)}–{fmt(seg.end)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Chapters Strip */}
                    {watchDetails?.chapters && watchDetails.chapters.length > 0 && (
                      <div className="p-3 rounded-2xl bg-[#161922] border border-white/[0.08] space-y-2">
                        <div className="text-xs font-bold text-white flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-red-400" />
                          <span>Capítulos do Vídeo</span>
                        </div>
                        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                          {watchDetails.chapters.map((ch, idx) => (
                            <button
                              key={`${ch.seconds}-${idx}`}
                              type="button"
                              onClick={() => seekChapter(ch.seconds)}
                              className="shrink-0 px-3 py-1.5 rounded-xl bg-[#0F1117] hover:bg-red-600/20 border border-white/10 hover:border-red-500/40 text-left transition-colors"
                            >
                              <span className="text-[11px] font-bold text-red-400 mr-1.5">{ch.label}</span>
                              <span className="text-xs text-zinc-200">{ch.title}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Description Box */}
                    {watchDetails?.description && (
                      <div
                        onClick={() => setDescExpanded(e => !e)}
                        className="p-3.5 rounded-2xl bg-[#161922] border border-white/[0.08] cursor-pointer space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-xs font-bold text-zinc-300">
                          <span>{watchDetails.views || 'Descrição do vídeo'}</span>
                          <span className="flex items-center gap-1 text-red-400">
                            {descExpanded ? 'Mostrar menos' : 'Mostrar mais'}
                            {descExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </span>
                        </div>
                        <p className={`text-xs text-zinc-300 leading-relaxed whitespace-pre-line ${descExpanded ? '' : 'line-clamp-3'}`}>
                          {watchDetails.description}
                        </p>
                      </div>
                    )}

                    {/* Comments Section */}
                    <div className="pt-3 space-y-4">
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-red-400" />
                        <span>Comentários ({(localCommentsByVideo[watchId]?.length || 0) + comments.length})</span>
                      </h3>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!newWatchComment.trim() || !watchId) return;
                          const created = {
                            id: `ytc-${Date.now()}`,
                            author: '@você',
                            text: newWatchComment.trim(),
                            likes: '1',
                            published: 'agora',
                            avatar: getChannelInitialAvatar('Você')
                          };
                          setLocalCommentsByVideo(prev => {
                            const next = { ...prev, [watchId]: [created, ...(prev[watchId] || [])] };
                            if (hubHydratedRef.current) {
                              saveHubScopePatch('youtube', { localCommentsByVideo: next }, { immediate: true });
                            }
                            return next;
                          });
                          setNewWatchComment('');
                          showToast('Comentário salvo permanentemente!');
                        }}
                        className="flex gap-2.5"
                      >
                        <input
                          type="text"
                          value={newWatchComment}
                          onChange={(e) => setNewWatchComment(e.target.value)}
                          placeholder="Adicione um comentário (fica salvo pra sempre)..."
                          className="flex-1 h-9 px-3.5 rounded-xl bg-[#161922] border border-white/10 text-xs text-white focus:outline-none focus:border-red-500"
                        />
                        <button
                          type="submit"
                          disabled={!newWatchComment.trim()}
                          className="h-9 px-4 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white text-xs font-bold"
                        >
                          Comentar
                        </button>
                      </form>

                      <div className="space-y-3">
                        {[...(localCommentsByVideo[watchId] || []), ...comments].map((cm, idx) => (
                          <div key={(cm as any).id || idx} className="flex gap-3 p-3 rounded-xl bg-[#161922]/70 border border-white/[0.05]">
                            <img
                              src={cm.avatar || getChannelInitialAvatar(cm.author)}
                              alt={cm.author}
                              className="w-8 h-8 rounded-full object-cover shrink-0 border border-white/10"
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-bold text-zinc-100">{cm.author}</span>
                                <span className="text-zinc-500">{cm.published}</span>
                              </div>
                              <p className="text-xs text-zinc-200 leading-relaxed whitespace-pre-wrap">{cm.text}</p>
                              <div className="flex items-center gap-3 text-[11px] text-zinc-400 pt-0.5">
                                <span className="flex items-center gap-1"><ThumbsUp className="w-3 h-3" /> {cm.likes}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Related Videos Column */}
                <div className={theaterMode ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-white/[0.08]' : 'lg:col-span-4 space-y-2.5'}>
                  {!theaterMode && (
                    <div className="flex items-center justify-between px-1 pb-1">
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">A Seguir</span>
                      <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoplay}
                          onChange={(e) => setAutoplay(e.target.checked)}
                          className="accent-red-600"
                        />
                        <span>Autoplay</span>
                      </label>
                    </div>
                  )}
                  {relatedVideos.map(rv => (
                    <div
                      key={rv.id}
                      onClick={() => openVideo(rv)}
                      className="flex gap-2.5 p-2 rounded-xl bg-[#161922] hover:bg-[#1C202B] border border-white/[0.07] cursor-pointer transition-colors"
                    >
                      <div className="relative w-36 aspect-video rounded-lg overflow-hidden bg-black shrink-0">
                        <img src={rv.thumbnailUrl} alt={rv.title} className="w-full h-full object-cover" />
                        <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-[10px] font-bold text-white">
                          {rv.duration}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs font-semibold text-zinc-100 line-clamp-2 leading-snug">{rv.title}</h4>
                        <div className="text-[11px] text-zinc-400 mt-1 truncate">{rv.author}</div>
                        <div className="text-[10px] text-zinc-500 truncate">{rv.views}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* VIEW 2: CHANNEL PAGE */}
          {viewMode === 'channel' && (
            <div className="max-w-[1320px] mx-auto p-3 sm:p-5 space-y-4">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className="px-3 py-1.5 rounded-xl bg-[#161922] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>

              {channelLoading && !channelInfo ? (
                <div className="py-20 flex flex-col items-center justify-center gap-3 text-zinc-400">
                  <Loader2 className="w-8 h-8 animate-spin text-red-500" />
                  <span className="text-sm">Carregando canal completo...</span>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl overflow-hidden bg-[#161922] border border-white/[0.08]">
                    <div className="h-32 sm:h-44 bg-gradient-to-r from-red-950/60 via-zinc-900 to-zinc-950 relative">
                      {channelInfo?.banner && (
                        <img src={channelInfo.banner} alt="" className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-4">
                        <img
                          src={channelInfo?.avatar || getChannelInitialAvatar(channelInfo?.title || 'C')}
                          alt={channelInfo?.title || ''}
                          className="w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover border-2 border-white/15 bg-zinc-800"
                        />
                        <div>
                          <h1 className="text-lg sm:text-xl font-bold text-white">{channelInfo?.title || 'Canal YouTube'}</h1>
                          <p className="text-xs text-zinc-400">{channelInfo?.subscribers || 'Criador no YouTube'}</p>
                          {channelInfo?.description && (
                            <p className="text-xs text-zinc-300 mt-1 line-clamp-2 max-w-2xl">{channelInfo.description}</p>
                          )}
                        </div>
                      </div>
                      {channelInfo && (
                        <button
                          type="button"
                          onClick={() => toggleSubscribe({
                            id: channelInfo.id,
                            title: channelInfo.title,
                            avatar: channelInfo.avatar,
                            url: channelInfo.url
                          })}
                          className={`px-5 h-9 rounded-full text-xs font-bold transition-colors ${
                            isChannelSubscribed(channelInfo.id || channelInfo.title)
                              ? 'bg-white/10 text-white border border-white/15'
                              : 'bg-white text-black hover:bg-zinc-200'
                          }`}
                        >
                          {isChannelSubscribed(channelInfo.id || channelInfo.title) ? 'Inscrito' : 'Inscrever-se'}
                        </button>
                      )}
                    </div>

                    <div className="flex gap-6 px-5 border-t border-white/[0.08] text-sm font-medium">
                      {[
                        { id: 'videos', label: `Vídeos (${channelData.videos.length})` },
                        { id: 'shorts', label: `Shorts (${channelData.shorts.length})` },
                        { id: 'lives', label: `Ao Vivo (${channelData.lives.length})` },
                        { id: 'playlists', label: `Playlists (${channelData.playlists.length})` }
                      ].map(t => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setChannelTab(t.id as any)}
                          className={`py-3 border-b-2 transition-colors ${
                            channelTab === t.id ? 'border-red-500 text-white' : 'border-transparent text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {channelTab === 'playlists' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                      {channelData.playlists.map(pl => (
                        <div
                          key={pl.id}
                          onClick={() => openPlaylist(pl.id)}
                          className="rounded-2xl bg-[#161922] border border-white/[0.08] hover:border-white/25 overflow-hidden cursor-pointer"
                        >
                          <div className="relative aspect-video bg-black">
                            <img src={pl.thumbnailUrl} alt={pl.title} className="w-full h-full object-cover" />
                            <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/80 text-xs font-bold text-white flex items-center gap-1">
                              <ListVideo className="w-3.5 h-3.5" />
                              <span>{pl.videoCount}</span>
                            </div>
                          </div>
                          <div className="p-3 font-semibold text-sm text-white line-clamp-2">{pl.title}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
                      {(channelTab === 'videos' ? channelData.videos : channelTab === 'shorts' ? channelData.shorts : channelData.lives).map(renderVideoCard)}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* VIEW 3: PLAYLIST VIEW */}
          {viewMode === 'playlist' && (
            <div className="max-w-[1320px] mx-auto p-3 sm:p-5 space-y-4">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className="px-3 py-1.5 rounded-xl bg-[#161922] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>

              {playlistLoading ? (
                <div className="py-20 flex flex-col items-center justify-center gap-3 text-zinc-400">
                  <Loader2 className="w-8 h-8 animate-spin text-red-500" />
                  <span className="text-sm">Carregando playlist...</span>
                </div>
              ) : (
                <>
                  {playlistInfo && (
                    <div className="p-5 rounded-2xl bg-gradient-to-r from-red-950/30 to-[#161922] border border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <span className="text-xs font-bold uppercase text-red-400">Playlist · {playlistInfo.totalItems}</span>
                        <h1 className="text-xl font-bold text-white mt-1">{playlistInfo.title}</h1>
                        <p className="text-xs text-zinc-400 mt-0.5">{playlistInfo.author}</p>
                      </div>
                      {playlistVideos.length > 0 && (
                        <button
                          type="button"
                          onClick={() => openVideo(playlistVideos[0])}
                          className="px-5 h-10 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-2"
                        >
                          <Play className="w-4 h-4 fill-current" />
                          <span>Reproduzir Tudo</span>
                        </button>
                      )}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
                    {playlistVideos.map(renderVideoCard)}
                  </div>
                </>
              )}
            </div>
          )}

          {/* VIEW 4: MAIN GRID & SOUNDSTAGE & CO-WATCH */}
          {viewMode === 'grid' && (
            <div className="p-3 sm:p-5 space-y-5">
              {/* Filter Chips */}
              {!submittedSearch && railSection === 'home' && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  {FILTER_CHIPS.map(chip => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setActiveCategory(chip.id)}
                      className={`shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                        activeCategory === chip.id
                          ? 'bg-white text-black'
                          : 'bg-[#161922] hover:bg-white/[0.1] text-zinc-200 border border-white/[0.08]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Search Results Header + Matched Channels & Playlists */}
              {submittedSearch && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => { setSubmittedSearch(''); setSearchInput(''); }}
                        className="p-1.5 rounded-lg bg-[#161922] hover:bg-white/10 text-zinc-300"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <h2 className="text-sm font-bold text-white">
                        Resultados para "{submittedSearch}"
                      </h2>
                    </div>
                    <span className="text-xs text-zinc-400">{videos.length} vídeos</span>
                  </div>

                  {searchChannels.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {searchChannels.map(ch => (
                        <div
                          key={ch.id}
                          onClick={() => openChannel(ch.url)}
                          className="p-3 rounded-2xl bg-[#161922] hover:bg-[#1C212E] border border-white/[0.08] flex items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <img src={ch.avatar || getChannelInitialAvatar(ch.title)} alt={ch.title} className="w-11 h-11 rounded-full object-cover shrink-0" />
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-white truncate">{ch.title}</div>
                              <div className="text-xs text-zinc-400 truncate">{ch.handle || 'Canal Oficial'}</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSubscribe({ id: ch.id, title: ch.title, avatar: ch.avatar, url: ch.url });
                            }}
                            className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 ${
                              isChannelSubscribed(ch.id || ch.title) ? 'bg-white/10 text-white' : 'bg-white text-black'
                            }`}
                          >
                            {isChannelSubscribed(ch.id || ch.title) ? 'Inscrito' : 'Inscrever'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {searchPlaylists.length > 0 && (
                    <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
                      {searchPlaylists.map(pl => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => openPlaylist(pl.id)}
                          className="shrink-0 w-56 rounded-2xl bg-[#161922] hover:bg-[#1C212E] border border-white/[0.08] overflow-hidden text-left"
                        >
                          <div className="relative aspect-video bg-black">
                            <img src={pl.thumbnailUrl} alt={pl.title} className="w-full h-full object-cover" />
                            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-bold text-white">
                              {pl.videoCount || 'Playlist'}
                            </span>
                          </div>
                          <div className="p-2.5 text-xs font-semibold text-white line-clamp-2">{pl.title}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Creators Soundstage + Co-Watch Party Banner (Home) */}
              {!submittedSearch && railSection === 'home' && activeCategory === 'all' && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  <div className="lg:col-span-2 p-4 rounded-2xl bg-gradient-to-r from-red-950/35 via-[#171A24] to-[#151821] border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-red-400 flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5" />
                        <span>Creators Soundstage</span>
                      </div>
                      <h2 className="text-base font-bold text-white mt-0.5">
                        Assista canais completos, Shorts e Ao Vivo sem sair do app
                      </h2>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveCategory('shorts')}
                        className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white"
                      >
                        Ver Shorts
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveCategory('live')}
                        className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-bold text-white"
                      >
                        Salas Ao Vivo
                      </button>
                    </div>
                  </div>

                  {/* Interactive Co-Watch / Watch Party Card */}
                  <div className="p-4 rounded-2xl bg-[#161922] border border-white/[0.08] flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400">Co-Watch</div>
                      <div className="text-sm font-bold text-white mt-0.5">Watch Party em Grupo</div>
                      <div className="text-xs text-zinc-400">Chat sincronizado + fila</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setWatchPartyOpen(true)}
                      className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold shrink-0"
                    >
                      Abrir Sala
                    </button>
                  </div>
                </div>
              )}

              {/* Library Banner */}
              {railSection === 'library' && (
                <div className="p-4 rounded-2xl bg-[#161922] border border-white/[0.08] flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-white">Histórico & Biblioteca</h2>
                    <p className="text-xs text-zinc-400">Vídeos assistidos recentemente nesta sessão</p>
                  </div>
                  {watchHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setWatchHistory([]);
                        saveHubScopePatch('youtube', { watchHistory: [] }, { explicitDelete: true, immediate: true });
                        showToast('Histórico limpo.');
                      }}
                      className="text-xs text-zinc-400 hover:text-red-400"
                    >
                      Limpar histórico
                    </button>
                  )}
                </div>
              )}

              {/* Main 5-Column Video Grid */}
              {feedLoading && gridDisplayVideos.length === 0 ? (
                <div className="py-20 flex flex-col items-center justify-center gap-3 text-zinc-400">
                  <Loader2 className="w-8 h-8 animate-spin text-red-500" />
                  <span className="text-sm">Carregando vídeos em HD...</span>
                </div>
              ) : feedError ? (
                <div className="py-14 text-center space-y-3 rounded-2xl bg-[#161922] border border-white/[0.08]">
                  <p className="text-sm text-zinc-400">{feedError}</p>
                  <button
                    type="button"
                    onClick={loadFeedOrSearch}
                    className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold"
                  >
                    Tentar novamente
                  </button>
                </div>
              ) : gridDisplayVideos.length === 0 ? (
                <div className="py-16 text-center text-sm text-zinc-400 rounded-2xl bg-[#161922] border border-white/[0.08]">
                  {railSection === 'library'
                    ? 'Seu histórico está vazio. Clique em qualquer vídeo para começar a assistir.'
                    : 'Nenhum vídeo encontrado. Tente outro termo ou filtro.'}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
                    {gridDisplayVideos.map(renderVideoCard)}
                  </div>
                  {(submittedSearch || railSection === 'subscriptions') && searchHasMore && (
                    <div ref={loadMoreRef} className="py-6 flex items-center justify-center">
                      <button
                        type="button"
                        disabled={loadingMore}
                        onClick={() => void loadMoreSearch()}
                        className="px-5 py-2.5 rounded-xl bg-[#161922] hover:bg-white/[0.1] border border-white/10 text-xs font-bold text-zinc-200 flex items-center gap-2"
                      >
                        {loadingMore ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin text-red-500" />
                            <span>Carregando mais vídeos...</span>
                          </>
                        ) : (
                          <span>Carregar mais resultados</span>
                        )}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Persistent Música & Podcasts Mini-Player Dock */}
      {miniPlayerVideo && (
        <div className="fixed bottom-3 right-3 sm:right-5 z-40 w-[310px] rounded-2xl bg-[#181B25] border border-white/15 shadow-2xl p-2.5 flex items-center gap-3">
          <img
            src={miniPlayerVideo.thumbnailUrl}
            alt={miniPlayerVideo.title}
            onClick={() => openVideo(miniPlayerVideo)}
            className="w-16 h-10 rounded-lg object-cover cursor-pointer shrink-0"
          />
          <div className="min-w-0 flex-1 cursor-pointer" onClick={() => openVideo(miniPlayerVideo)}>
            <div className="text-xs font-bold text-white truncate">{miniPlayerVideo.title}</div>
            <div className="text-[11px] text-zinc-400 truncate">{miniPlayerVideo.author}</div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setMiniPaused(p => !p)}
              className="p-1.5 rounded-lg bg-red-600 text-white hover:bg-red-500"
            >
              {miniPaused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                if (videos.length > 0) setMiniPlayerVideo(videos[Math.floor(Math.random() * Math.min(videos.length, 6))]);
              }}
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300"
              title="Próximo"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMiniPlayerVideo(null)}
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Batch Select Floating Action Bar */}
      {selectMode && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-2xl bg-[#181C26] border border-red-500/40 shadow-2xl flex items-center gap-3">
          <span className="text-xs font-semibold text-white">{selectedCount} selecionado(s)</span>
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={handleBatchSave}
            className="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <Star className="w-3.5 h-3.5 fill-current" />
            <span>Salvar Favoritos</span>
          </button>
          <button
            type="button"
            onClick={() => { setSelectMode(false); setSelectedVideoIds({}); }}
            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs text-zinc-200"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Co-Watch / Watch Party Modal */}
      {watchPartyOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setWatchPartyOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#141720] border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase text-amber-400">Watch Party Sincronizada</div>
                <h3 className="text-sm font-bold text-white">{watchDetails?.title || 'Sala de Exibição'}</h3>
              </div>
              <button type="button" onClick={() => setWatchPartyOpen(false)} className="text-zinc-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 p-4 space-y-2.5 overflow-y-auto">
              {partyChat.map((m, idx) => (
                <div key={idx} className="p-2.5 rounded-xl bg-[#1B1F2B] text-xs">
                  <span className="font-bold text-amber-400 mr-1.5">{m.user}:</span>
                  <span className="text-zinc-200">{m.text}</span>
                </div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!partyInput.trim()) return;
                setPartyChat(prev => [...prev, { user: 'Você', text: partyInput.trim() }]);
                setPartyInput('');
              }}
              className="p-3 border-t border-white/[0.08] flex gap-2"
            >
              <input
                type="text"
                value={partyInput}
                onChange={(e) => setPartyInput(e.target.value)}
                placeholder="Enviar mensagem na Watch Party..."
                className="flex-1 h-9 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-xs text-white"
              />
              <button type="submit" className="h-9 px-3.5 rounded-xl bg-amber-500 text-black text-xs font-bold flex items-center gap-1">
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Native In-App YouTube Settings Modal (No external redirect!) */}
      {showSettings && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#141720] border border-white/15 shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Settings className="w-4 h-4 text-red-400" />
                <span>Configurações do YouTube Smart Hub</span>
              </h3>
              <button type="button" onClick={() => setShowSettings(false)} className="text-zinc-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-200 font-medium">Motor de reprodução padrão</span>
                <select
                  value={defaultEnginePref}
                  onChange={(e) => {
                    const val = e.target.value as PlayerEngineMode;
                    setDefaultEnginePref(val);
                    setEngineMode(val);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-[#0F1117] border border-white/10 text-zinc-200"
                >
                  <option value="auto">Automático (Stream + Embed HD)</option>
                  <option value="hls">Preferir HLS Direto</option>
                  <option value="native">Preferir MP4 Direto</option>
                  <option value="nocookie">Sempre Embed Privacy HD</option>
                </select>
              </div>

              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-zinc-200 font-medium">Autoplay próximo vídeo</span>
                <input
                  type="checkbox"
                  checked={autoplay}
                  onChange={(e) => setAutoplay(e.target.checked)}
                  className="accent-red-600"
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-zinc-200 font-medium">Modo Teatro padrão</span>
                <input
                  type="checkbox"
                  checked={theaterMode}
                  onChange={(e) => setTheaterMode(e.target.checked)}
                  className="accent-red-600"
                />
              </label>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => { setShowSettings(false); showToast('Configurações aplicadas!'); }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Behavioral Algorithm Panel Modal */}
      {showAlgoModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowAlgoModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#141720] border border-white/15 shadow-2xl p-5 space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Brain className="w-4 h-4 text-red-400" />
                <span>Seu Algoritmo Local (Sem Login)</span>
              </h3>
              <button type="button" onClick={() => setShowAlgoModal(false)} className="text-zinc-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            {algoLoading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
                <Loader2 className="w-4 h-4 animate-spin text-red-500" />
                <span>Carregando perfil de recomendações...</span>
              </div>
            ) : !algoProfile ? (
              <div className="py-6 text-xs text-zinc-400">Não foi possível ler o perfil comportamental.</div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="flex items-center justify-between p-3 rounded-xl bg-[#0F1117] border border-white/[0.08]">
                  <span className="text-zinc-300">Sinais aprendidos (YouTube, X e Reddit)</span>
                  <span className="font-bold text-white">{algoProfile.eventCount}</span>
                </div>

                {algoProfile.topTopics.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-bold text-zinc-200">Tópicos favoritos</div>
                    <div className="flex flex-wrap gap-1.5">
                      {algoProfile.topTopics.slice(0, 14).map(t => (
                        <span key={t.name} className="px-2 py-1 rounded-lg bg-red-600/15 border border-red-500/25 text-red-200">
                          {t.name} ({t.score.toFixed(1)})
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {algoProfile.topYtChannels.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-bold text-zinc-200">Canais YouTube preferidos</div>
                    <div className="flex flex-wrap gap-1.5">
                      {algoProfile.topYtChannels.slice(0, 10).map(c => (
                        <span key={c.name} className="px-2 py-1 rounded-lg bg-white/[0.06] border border-white/10 text-zinc-200">
                          {c.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {algoProfile.negativeTopics.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-bold text-zinc-400">Assuntos reduzidos</div>
                    <div className="flex flex-wrap gap-1.5">
                      {algoProfile.negativeTopics.slice(0, 10).map(t => (
                        <span key={t.name} className="px-2 py-1 rounded-lg bg-zinc-800 text-zinc-400 line-through">
                          {t.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {algoProfile.recentSearches.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-bold text-zinc-200">Pesquisas recentes</div>
                    <div className="flex flex-wrap gap-1.5">
                      {algoProfile.recentSearches.slice(0, 8).map((s, i) => (
                        <span key={`${s.q}-${i}`} className="px-2 py-1 rounded-lg bg-white/[0.05] text-zinc-300">
                          [{s.platform}] {s.q}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between">
              <button
                type="button"
                onClick={handleResetAlgo}
                className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-red-600/25 border border-white/10 text-xs font-semibold text-zinc-200 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Resetar algoritmo</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAlgoModal(false)}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#181D28] border border-red-500/40 text-xs font-medium text-white shadow-xl">
          {toastMsg}
        </div>
      )}
    </div>
  );
};
