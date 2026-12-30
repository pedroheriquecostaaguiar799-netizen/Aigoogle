import React, { useState, useEffect, useRef } from 'react';
import Hls from 'hls.js';
import {
  Search,
  ArrowLeft,
  Star,
  CheckSquare,
  Check,
  Loader2,
  Maximize,
  Minimize,
  Film,
  Globe,
  RefreshCw,
  Users,
  Volume2,
  VolumeX,
  Radio,
  X,
  Heart,
  Hash,
  MapPin,
  PictureInPicture2
} from 'lucide-react';
import { VideoBookmark } from '../types';
import { VideoMetadata } from '../services/videoService';

export interface ChaturbateRoomItem {
  username: string;
  title: string;
  age?: number | null;
  gender: string;
  location?: string;
  viewers: number;
  isHd?: boolean;
  isNew?: boolean;
  currentShow?: string;
  tags?: string[];
  img: string;
  url: string;
}

interface ChaturbateRoomStream {
  username: string;
  title: string;
  status: string;
  viewers: number;
  age?: number | null;
  gender?: string;
  location?: string;
  followersCount?: number | null;
  isWidescreen?: boolean;
  isPortrait?: boolean;
  chatRules?: string;
  snapshotUrl?: string;
  hlsUrl?: string;
  proxiedHlsUrl?: string;
  url: string;
}

interface ChaturbateTagItem {
  tag: string;
  rooms: number;
  viewers: number;
}

interface ChaturbateEngineProps {
  url: string;
  isAppFullscreen?: boolean;
  isVideoBookmarked?: boolean;
  onSetAppFullscreen?: (active: boolean) => void;
  onNavigate: (url: string) => void;
  onBookmarkVideo: (videoMeta: VideoMetadata, timestampSeconds?: number) => void;
  onBookmarkVideosBatch?: (videos: Array<{ url: string; title?: string; thumbnailUrl?: string; duration?: string; channelOrAuthor?: string }>) => void;
  onPlayVideoModal: (video: VideoBookmark) => void;
  onOpenRealBrowser: () => void;
  onOpenRawWeb?: () => void;
  onUpdateTabTitle?: (title: string) => void;
}

const GENDER_TABS = [
  { id: '', label: 'Destaques' },
  { id: 'f', label: 'Mulheres' },
  { id: 'm', label: 'Homens' },
  { id: 'c', label: 'Casais' },
  { id: 't', label: 'Trans' },
  { id: 'following', label: 'Seguindo' }
];

const RESERVED_PATHS = new Set([
  '',
  'discover',
  'tags',
  'tag',
  'female-cams',
  'male-cams',
  'couple-cams',
  'trans-cams',
  'teen-cams',
  'private-shows',
  'spy-on-cams',
  'accounts',
  'auth',
  'api',
  'merch'
]);

const CB_FOLLOWING_KEY = 'omnibrowse_cb_following_v1';

function readFollowedModels(): ChaturbateRoomItem[] {
  try {
    const raw = localStorage.getItem(CB_FOLLOWING_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseChaturbateRoute(rawUrl: string) {
  try {
    const u = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    const p = u.pathname.replace(/^\/+|\/+$/g, '');
    const parts = p ? p.split('/') : [];
    const first = (parts[0] || '').toLowerCase();

    if (parts[0] && !RESERVED_PATHS.has(first) && /^[a-zA-Z0-9_-]{2,64}$/.test(parts[0])) {
      return { mode: 'room' as const, username: parts[0], gender: '', tag: '', keywords: '' };
    }

    let gender = '';
    if (first === 'female-cams') gender = 'f';
    else if (first === 'male-cams') gender = 'm';
    else if (first === 'couple-cams') gender = 'c';
    else if (first === 'trans-cams') gender = 't';

    const tag = (first === 'tag' || first === 'tags') && parts[1] ? parts[1] : '';
    const keywords = u.searchParams.get('keywords') || u.searchParams.get('q') || '';
    return { mode: 'directory' as const, username: '', gender, tag, keywords };
  } catch {
    return { mode: 'directory' as const, username: '', gender: '', tag: '', keywords: '' };
  }
}

export const ChaturbateEngine: React.FC<ChaturbateEngineProps> = ({
  url,
  isAppFullscreen = false,
  isVideoBookmarked = false,
  onSetAppFullscreen,
  onNavigate,
  onBookmarkVideo,
  onBookmarkVideosBatch,
  onPlayVideoModal,
  onOpenRealBrowser,
  onOpenRawWeb,
  onUpdateTabTitle
}) => {
  const route = React.useMemo(() => parseChaturbateRoute(url), [url]);

  const [activeGender, setActiveGender] = useState(route.gender || '');
  const [searchInput, setSearchInput] = useState(route.keywords || route.tag || '');
  const [activeQuery, setActiveQuery] = useState(route.keywords || '');
  const [activeTag, setActiveTag] = useState(route.tag || '');
  const [hdOnly, setHdOnly] = useState(false);
  const [newOnly, setNewOnly] = useState(false);

  const [rooms, setRooms] = useState<ChaturbateRoomItem[]>([]);
  const [trendingTags, setTrendingTags] = useState<ChaturbateTagItem[]>([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);

  const [followedModels, setFollowedModels] = useState<ChaturbateRoomItem[]>(() => readFollowedModels());

  const [roomStream, setRoomStream] = useState<ChaturbateRoomStream | null>(null);
  const [isLoadingStream, setIsLoadingStream] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isMutedForAutoplay, setIsMutedForAutoplay] = useState(false);
  const [streamReloadKey, setStreamReloadKey] = useState(0);
  const [hlsLevels, setHlsLevels] = useState<Array<{ index: number; height: number; label: string }>>([]);
  const [selectedLevel, setSelectedLevel] = useState(-1);
  const [showChatRules, setShowChatRules] = useState(false);

  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedMap, setSelectedMap] = useState<Map<string, ChaturbateRoomItem>>(new Map());
  const [batchSavedMsg, setBatchSavedMsg] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);

  useEffect(() => {
    setActiveGender(route.gender || '');
    setActiveTag(route.tag || '');
    setActiveQuery(route.keywords || '');
    setSearchInput(route.keywords || route.tag || '');
    setOffset(0);
    setIsSelectMode(false);
    setSelectedMap(new Map());
  }, [route.mode, route.username, route.gender, route.tag, route.keywords]);

  // Fetch trending live tags
  useEffect(() => {
    let active = true;
    const g = ['f', 'm', 'c', 't'].includes(activeGender) ? activeGender : '';
    fetch(`/api/chaturbate/tags?gender=${encodeURIComponent(g)}`)
      .then(r => r.json())
      .then(data => {
        if (active && data?.success && Array.isArray(data.tags)) {
          setTrendingTags(data.tags);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [activeGender]);

  // Fetch room directory
  useEffect(() => {
    if (activeGender === 'following') {
      setRooms(followedModels);
      setIsLoadingRooms(false);
      setRoomsError(null);
      if (route.mode === 'directory') {
        onUpdateTabTitle?.('Seguindo - Chaturbate');
      }
      return;
    }

    let active = true;
    setIsLoadingRooms(true);
    setRoomsError(null);

    const params = new URLSearchParams();
    params.set('limit', '36');
    params.set('offset', String(offset));
    if (['f', 'm', 'c', 't'].includes(activeGender)) params.set('gender', activeGender);
    if (activeTag) params.set('tag', activeTag.replace(/^#/, ''));
    if (activeQuery) params.set('keywords', activeQuery);
    if (hdOnly) params.set('hd', '1');
    if (newOnly) params.set('new', '1');

    fetch(`/api/chaturbate/rooms?${params.toString()}`)
      .then(r => r.json())
      .then(data => {
        if (!active) return;
        if (data?.success && Array.isArray(data.rooms)) {
          setRooms(prev => {
            if (offset === 0) return data.rooms;
            const seen = new Set(prev.map(rm => rm.username));
            return [...prev, ...data.rooms.filter((rm: ChaturbateRoomItem) => !seen.has(rm.username))];
          });
          if (route.mode === 'directory') {
            onUpdateTabTitle?.('Chaturbate Ao Vivo');
          }
        } else {
          setRoomsError(data?.error || 'Não foi possível carregar as salas.');
        }
      })
      .catch(() => {
        if (active) setRoomsError('Erro ao carregar salas ao vivo.');
      })
      .finally(() => {
        if (active) setIsLoadingRooms(false);
      });

    return () => { active = false; };
  }, [activeGender, activeTag, activeQuery, hdOnly, newOnly, offset, route.mode, followedModels]);

  // Load selected room live HLS stream metadata
  useEffect(() => {
    if (route.mode !== 'room' || !route.username) {
      setRoomStream(null);
      setStreamError(null);
      setHlsLevels([]);
      setSelectedLevel(-1);
      setShowChatRules(false);
      return;
    }
    let active = true;
    setIsLoadingStream(true);
    setStreamError(null);
    setIsMutedForAutoplay(false);
    setHlsLevels([]);
    setSelectedLevel(-1);

    fetch(`/api/chaturbate/room?username=${encodeURIComponent(route.username)}`)
      .then(r => r.json())
      .then(data => {
        if (!active) return;
        if (data?.success && data.room) {
          setRoomStream(data.room);
          onUpdateTabTitle?.(`${data.room.username} Ao Vivo - Chaturbate`);
          if (!data.room.hlsUrl && !data.room.proxiedHlsUrl) {
            setStreamError(`Sala no modo "${data.room.status || 'offline'}" sem transmissão pública no momento.`);
          }
        } else {
          setStreamError(data?.error || 'Sala offline ou indisponível no momento.');
        }
      })
      .catch(() => {
        if (active) setStreamError('Falha ao conectar com a transmissão ao vivo.');
      })
      .finally(() => {
        if (active) setIsLoadingStream(false);
      });

    return () => { active = false; };
  }, [route.mode, route.username, streamReloadKey]);

  // Attach HLS.js immediately
  useEffect(() => {
    if (hlsRef.current) {
      try { hlsRef.current.destroy(); } catch {}
      hlsRef.current = null;
    }

    const vid = videoRef.current;
    const hlsSource = roomStream?.proxiedHlsUrl || roomStream?.hlsUrl || '';
    if (!vid || route.mode !== 'room' || !hlsSource) return;

    const tryAutoplay = () => {
      vid.play().catch(() => {
        vid.muted = true;
        setIsMutedForAutoplay(true);
        vid.play().catch(() => {});
      });
    };

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        liveSyncDurationCount: 3,
        maxBufferLength: 30
      });
      hlsRef.current = hls;
      let netRetries = 0;
      let mediaRetries = 0;

      hls.loadSource(hlsSource);
      hls.attachMedia(vid);
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        const levels = (data?.levels || [])
          .map((l: any, index: number) => ({
            index,
            height: Number(l.height || 0),
            label: l.height ? `${l.height}p` : `Nível ${index + 1}`
          }))
          .sort((a, b) => b.height - a.height);
        setHlsLevels(levels);
        setSelectedLevel(-1);
        tryAutoplay();
      });
      hls.on(Hls.Events.ERROR, (_e, err) => {
        if (!err.fatal) return;
        if (err.type === Hls.ErrorTypes.NETWORK_ERROR && netRetries < 2) {
          netRetries++;
          hls.startLoad();
          return;
        }
        if (err.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
          mediaRetries++;
          hls.recoverMediaError();
          return;
        }
        setStreamError('A transmissão oscilou. Toque em Recarregar Live.');
      });

      return () => {
        try { hls.destroy(); } catch {}
        hlsRef.current = null;
      };
    }

    if (vid.canPlayType('application/vnd.apple.mpegurl')) {
      vid.src = hlsSource;
      tryAutoplay();
    }
  }, [route.mode, roomStream?.proxiedHlsUrl, roomStream?.hlsUrl, streamReloadKey]);

  useEffect(() => {
    if (hlsRef.current) {
      hlsRef.current.currentLevel = selectedLevel;
    }
  }, [selectedLevel]);

  const toggleFollowModel = (rm: ChaturbateRoomItem | ChaturbateRoomStream) => {
    const uname = rm.username.toLowerCase();
    setFollowedModels(prev => {
      const exists = prev.some(m => m.username.toLowerCase() === uname);
      const item: ChaturbateRoomItem = 'img' in rm
        ? rm
        : {
            username: rm.username,
            title: rm.title,
            age: rm.age,
            gender: rm.gender || 'f',
            location: rm.location,
            viewers: rm.viewers,
            img: rm.snapshotUrl || `https://roomimg.stream.highwebmedia.com/riw/${rm.username}.jpg`,
            url: rm.url
          };
      const next = exists ? prev.filter(m => m.username.toLowerCase() !== uname) : [item, ...prev];
      try { localStorage.setItem(CB_FOLLOWING_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const isFollowedModel = (username?: string) => {
    if (!username) return false;
    const u = username.toLowerCase();
    return followedModels.some(m => m.username.toLowerCase() === u);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    setOffset(0);
    if (activeGender === 'following') setActiveGender('');
    if (!q) {
      setActiveTag('');
      setActiveQuery('');
      return;
    }
    if (q.startsWith('#')) {
      setActiveTag(q.slice(1));
      setActiveQuery('');
    } else {
      setActiveTag('');
      setActiveQuery(q);
    }
    if (route.mode === 'room') {
      onNavigate(`https://chaturbate.com/?keywords=${encodeURIComponent(q)}`);
    }
  };

  const handleTogglePiP = async () => {
    const v = videoRef.current as any;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (v.requestPictureInPicture) await v.requestPictureInPicture();
    } catch {}
  };

  const toRoomVideoMeta = (rm: ChaturbateRoomItem | ChaturbateRoomStream): VideoMetadata => ({
    isVideo: true,
    type: 'generic_video',
    id: `cb-${rm.username}`,
    url: rm.url,
    title: `${rm.username} - ${rm.title || 'Ao Vivo'}`,
    channelOrAuthor: rm.username,
    duration: 'AO VIVO',
    resolution: 'HD Live',
    thumbnailUrl: 'img' in rm ? rm.img : (rm.snapshotUrl || '')
  });

  const toggleSelectRoom = (rm: ChaturbateRoomItem) => {
    setSelectedMap(prev => {
      const next = new Map(prev);
      if (next.has(rm.username)) next.delete(rm.username);
      else next.set(rm.username, rm);
      return next;
    });
  };

  const handleSaveBatch = () => {
    if (selectedMap.size === 0) return;
    const items = Array.from(selectedMap.values()).map(rm => ({
      url: rm.url,
      title: `${rm.username} - ${rm.title || 'Ao Vivo'}`,
      thumbnailUrl: rm.img,
      duration: 'AO VIVO',
      channelOrAuthor: rm.username
    }));
    if (onBookmarkVideosBatch) {
      onBookmarkVideosBatch(items);
    } else {
      Array.from(selectedMap.values()).forEach(rm => onBookmarkVideo(toRoomVideoMeta(rm)));
    }
    const count = items.length;
    setSelectedMap(new Map());
    setIsSelectMode(false);
    setBatchSavedMsg(`${count} live${count > 1 ? 's' : ''} salva${count > 1 ? 's' : ''} nos Favoritos`);
    setTimeout(() => setBatchSavedMsg(null), 3500);
  };

  const handleToggleFullscreen = () => {
    const next = !isAppFullscreen;
    onSetAppFullscreen?.(next);
    const el = playerContainerRef.current as any;
    if (next && el) {
      if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
      else if (el.webkitRequestFullscreen) { try { el.webkitRequestFullscreen(); } catch {} }
    } else if (!next && document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  return (
    <div id="chaturbate-native-engine" className="w-full h-full flex flex-col bg-[#0d0e11] text-neutral-100 overflow-hidden">
      {/* Header Bar */}
      {!isAppFullscreen && (
        <header className="px-3 py-2 border-b border-neutral-800 bg-[#14161a] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 shrink-0">
            {route.mode === 'room' && (
              <button
                type="button"
                onClick={() => onNavigate('https://chaturbate.com/')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 transition-colors"
                title="Voltar às salas ao vivo"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveGender('');
                setActiveTag('');
                setActiveQuery('');
                setSearchInput('');
                setHdOnly(false);
                setNewOnly(false);
                setOffset(0);
                onNavigate('https://chaturbate.com/');
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
            >
              <span className="w-6 h-6 rounded-lg bg-[#f47321] flex items-center justify-center text-white">
                <Radio className="w-3.5 h-3.5" />
              </span>
              <span className="font-bold text-sm tracking-tight text-white">Chaturbate Live</span>
            </button>
          </div>

          <form onSubmit={handleSearchSubmit} className="flex-1 min-w-[150px] max-w-md flex items-center">
            <div className="relative w-full flex items-center">
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar salas, nomes ou #tags..."
                className="w-full bg-[#090a0d] border border-neutral-700/80 focus:border-[#f47321] rounded-full pl-3.5 pr-10 py-2 text-xs sm:text-sm text-neutral-100 placeholder-neutral-500 outline-none"
              />
              <button
                type="submit"
                className="absolute right-1 p-1.5 rounded-full bg-neutral-800 hover:bg-[#f47321] text-neutral-200 hover:text-white transition-colors"
                title="Filtrar salas"
              >
                <Search className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              id="btn-cb-select-mode"
              onClick={() => {
                const next = !isSelectMode;
                setIsSelectMode(next);
                if (!next) setSelectedMap(new Map());
              }}
              className={`min-h-[40px] flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                isSelectMode
                  ? 'bg-emerald-600 text-white'
                  : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700/60'
              }`}
              title="Selecionar várias lives sem abrir"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isSelectMode ? 'Selecionando' : 'Selecionar'}</span>
            </button>

            {onOpenRawWeb && (
              <button
                type="button"
                onClick={onOpenRawWeb}
                className="min-h-[40px] flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700/60 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                title="Abrir página original"
              >
                <Globe className="w-3.5 h-3.5 text-sky-400" />
                <span className="hidden md:inline">Web</span>
              </button>
            )}
          </div>
        </header>
      )}

      {/* Main Scroll Area */}
      <div className="flex-1 overflow-y-auto">
        {route.mode === 'room' ? (
          /* ================= LIVE HLS ROOM VIEW ================= */
          <div className={isAppFullscreen ? 'w-full h-full bg-black' : 'max-w-7xl mx-auto p-3 sm:p-5 grid grid-cols-1 lg:grid-cols-3 gap-5 pb-20'}>
            <div className={isAppFullscreen ? 'w-full h-full' : 'lg:col-span-2 space-y-3'}>
              <div
                ref={playerContainerRef}
                className={
                  isAppFullscreen
                    ? 'fixed inset-0 z-[2147483647] w-screen h-[100dvh] bg-black flex items-center justify-center'
                    : 'w-full aspect-video rounded-2xl overflow-hidden bg-black border border-neutral-800 relative shadow-2xl'
                }
              >
                {isAppFullscreen && (
                  <button
                    type="button"
                    onClick={handleToggleFullscreen}
                    className="fixed top-3 right-3 z-[2147483647] flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/75 hover:bg-black text-white border border-white/25 text-xs font-semibold shadow-2xl"
                  >
                    <Minimize className="w-3.5 h-3.5" />
                    <span>Sair Tela Cheia</span>
                  </button>
                )}

                {isLoadingStream ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-neutral-300 bg-black">
                    <Loader2 className="w-9 h-9 text-[#f47321] animate-spin" />
                    <span className="text-xs font-medium">Conectando ao stream HLS ao vivo de {route.username}...</span>
                  </div>
                ) : roomStream && (roomStream.proxiedHlsUrl || roomStream.hlsUrl) ? (
                  <>
                    <video
                      ref={videoRef}
                      id="chaturbate-live-video"
                      poster={roomStream.snapshotUrl}
                      controls
                      autoPlay
                      playsInline
                      className="w-full h-full object-contain bg-black"
                    />
                    {isMutedForAutoplay && (
                      <button
                        type="button"
                        onClick={() => {
                          if (videoRef.current) {
                            videoRef.current.muted = false;
                            setIsMutedForAutoplay(false);
                          }
                        }}
                        className="absolute top-3 left-3 z-20 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/80 hover:bg-black text-white border border-white/20 text-xs font-bold shadow-lg"
                      >
                        <VolumeX className="w-3.5 h-3.5 text-[#f47321]" />
                        <span>Toque para Ativar Som</span>
                      </button>
                    )}
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center bg-black">
                    <p className="text-sm font-semibold text-neutral-200">
                      {streamError || 'Transmissão indisponível no momento.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setStreamReloadKey(k => k + 1)}
                        className="px-4 py-2 rounded-xl bg-[#f47321] hover:bg-[#e06516] text-white text-xs font-bold flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Recarregar Live</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenRealBrowser}
                        className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Abrir Chromium</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {!isAppFullscreen && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#16181d] border border-neutral-800 rounded-2xl p-3">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold uppercase tracking-wider shrink-0">
                        AO VIVO
                      </span>
                      <span className="font-bold text-sm text-white truncate">{route.username}</span>
                      {roomStream?.age && (
                        <span className="text-xs text-neutral-400 tabular-nums">{roomStream.age} anos</span>
                      )}
                      {roomStream?.viewers ? (
                        <span className="text-xs text-neutral-400 tabular-nums shrink-0 flex items-center gap-1">
                          <Users className="w-3.5 h-3.5" />
                          {roomStream.viewers}
                        </span>
                      ) : null}
                      {roomStream?.location && (
                        <span className="text-xs text-neutral-400 truncate flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-[#f47321]" />
                          {roomStream.location}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {hlsLevels.length > 0 && (
                        <select
                          aria-label="Qualidade da live"
                          value={selectedLevel}
                          onChange={(e) => setSelectedLevel(Number(e.target.value))}
                          className="px-2.5 py-1.5 rounded-xl bg-neutral-800 border border-neutral-700 text-neutral-100 text-xs font-semibold outline-none"
                        >
                          <option value={-1}>Qualidade: Auto</option>
                          {hlsLevels.map(l => (
                            <option key={l.index} value={l.index}>{l.label}</option>
                          ))}
                        </select>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          toggleFollowModel(
                            roomStream || {
                              username: route.username,
                              title: `${route.username} - Ao Vivo`,
                              status: 'public',
                              viewers: 0,
                              url: `https://chaturbate.com/${route.username}/`
                            }
                          )
                        }
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                          isFollowedModel(route.username)
                            ? 'bg-rose-600 text-white'
                            : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-200'
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${isFollowedModel(route.username) ? 'fill-white' : ''}`} />
                        <span>{isFollowedModel(route.username) ? 'Seguindo' : 'Seguir'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleTogglePiP}
                        className="px-2.5 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold flex items-center gap-1"
                        title="Picture-in-Picture"
                      >
                        <PictureInPicture2 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setStreamReloadKey(k => k + 1)}
                        className="px-2.5 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold flex items-center gap-1"
                        title="Atualizar transmissão"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={handleToggleFullscreen}
                        className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1"
                      >
                        <Maximize className="w-3.5 h-3.5" />
                        <span>Tela Cheia</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onPlayVideoModal({
                            id: `cb-${route.username}`,
                            type: 'video',
                            url: `https://chaturbate.com/${route.username}/`,
                            title: roomStream?.title || `${route.username} - Ao Vivo`,
                            thumbnailUrl: roomStream?.snapshotUrl || '',
                            channelOrAuthor: route.username,
                            duration: 'AO VIVO',
                            tags: ['Chaturbate', 'Live'],
                            createdAt: Date.now()
                          })
                        }
                        className="px-2.5 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-100 text-xs font-semibold flex items-center gap-1"
                      >
                        <Film className="w-3.5 h-3.5 text-[#f47321]" />
                        <span className="hidden sm:inline">Player</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onBookmarkVideo(
                            toRoomVideoMeta(
                              roomStream || {
                                username: route.username,
                                title: `${route.username} - Ao Vivo`,
                                status: 'public',
                                viewers: 0,
                                url: `https://chaturbate.com/${route.username}/`
                              }
                            )
                          )
                        }
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors ${
                          isVideoBookmarked
                            ? 'bg-[#f47321] text-white'
                            : 'bg-[#f47321]/20 text-[#ff9d5c] border border-[#f47321]/40 hover:bg-[#f47321] hover:text-white'
                        }`}
                      >
                        <Star className={`w-3.5 h-3.5 ${isVideoBookmarked ? 'fill-white' : ''}`} />
                        <span>{isVideoBookmarked ? 'Favoritado' : 'Favoritar'}</span>
                      </button>

                      {videoRef.current && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!videoRef.current) return;
                            videoRef.current.muted = !videoRef.current.muted;
                            setIsMutedForAutoplay(videoRef.current.muted);
                          }}
                          className="p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200"
                          title="Alternar Som"
                        >
                          {isMutedForAutoplay ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  </div>

                  {roomStream?.title && (
                    <div className="bg-[#16181d] border border-neutral-800 rounded-2xl p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h1 className="text-sm sm:text-base font-bold text-white leading-snug select-text">
                          {roomStream.title}
                        </h1>
                        {roomStream.followersCount ? (
                          <span className="text-xs text-neutral-400 tabular-nums shrink-0">
                            {roomStream.followersCount.toLocaleString('pt-BR')} seguidores
                          </span>
                        ) : null}
                      </div>
                      {roomStream.chatRules && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setShowChatRules(r => !r)}
                            className="text-xs font-semibold text-[#ff9d5c] hover:underline"
                          >
                            {showChatRules ? 'Ocultar regras da sala' : 'Ver regras da sala'}
                          </button>
                          {showChatRules && (
                            <p className="mt-1.5 text-xs text-neutral-400 leading-relaxed select-text">
                              {roomStream.chatRules}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Other Live Rooms Sidebar */}
            {!isAppFullscreen && (
              <div className="space-y-3">
                <h2 className="text-sm font-bold text-neutral-200 px-1">Outras Salas Ao Vivo</h2>
                <div className="grid grid-cols-2 lg:grid-cols-1 gap-2.5">
                  {rooms.filter(r => r.username !== route.username).slice(0, 12).map(rm => (
                    <div
                      key={rm.username}
                      onClick={() => onNavigate(rm.url)}
                      className="cursor-pointer rounded-xl overflow-hidden bg-[#16181d] border border-neutral-800 hover:border-neutral-600 flex flex-col lg:flex-row gap-2 p-2 transition-colors"
                    >
                      <div className="relative w-full lg:w-32 aspect-video rounded-lg overflow-hidden bg-black shrink-0">
                        <img src={rm.img} alt={rm.username} loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-bold tabular-nums">
                          {rm.viewers}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1 flex flex-col justify-between py-0.5">
                        <div className="font-bold text-xs text-white truncate">{rm.username}</div>
                        <p className="text-[11px] text-neutral-400 line-clamp-2 leading-snug">{rm.title}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* ================= DIRECTORY GRID ================= */
          <div className="max-w-7xl mx-auto p-3 sm:p-5 space-y-4 pb-24">
            {/* Gender Tabs + HD / Novas Salas Filters */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {GENDER_TABS.map(tab => (
                  <button
                    key={tab.id || 'all'}
                    type="button"
                    onClick={() => {
                      setActiveGender(tab.id);
                      setOffset(0);
                    }}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      activeGender === tab.id
                        ? 'bg-[#f47321] text-white'
                        : 'bg-[#16181d] hover:bg-neutral-800 text-neutral-200 border border-neutral-800'
                    }`}
                  >
                    {tab.id === 'following' ? `${tab.label} (${followedModels.length})` : tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeGender !== 'following' && (
                  <>
                    <button
                      type="button"
                      onClick={() => { setHdOnly(v => !v); setOffset(0); }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                        hdOnly ? 'bg-[#f47321] text-white border-[#f47321]' : 'bg-[#16181d] text-neutral-300 border-neutral-800 hover:bg-neutral-800'
                      }`}
                    >
                      Apenas HD
                    </button>
                    <button
                      type="button"
                      onClick={() => { setNewOnly(v => !v); setOffset(0); }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                        newOnly ? 'bg-emerald-600 text-white border-emerald-500' : 'bg-[#16181d] text-neutral-300 border-neutral-800 hover:bg-neutral-800'
                      }`}
                    >
                      Novas Salas
                    </button>
                  </>
                )}

                {(activeTag || activeQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTag('');
                      setActiveQuery('');
                      setSearchInput('');
                      setOffset(0);
                    }}
                    className="text-xs text-[#ff9d5c] hover:underline font-medium px-2"
                  >
                    Limpar ({activeTag ? `#${activeTag}` : activeQuery})
                  </button>
                )}
              </div>
            </div>

            {/* Live Trending Hashtags Bar */}
            {trendingTags.length > 0 && activeGender !== 'following' && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                <span className="text-[11px] font-bold text-[#ff9d5c] flex items-center gap-1 shrink-0 mr-1">
                  <Hash className="w-3.5 h-3.5" />
                  Tags:
                </span>
                {trendingTags.slice(0, 18).map(t => (
                  <button
                    key={t.tag}
                    type="button"
                    onClick={() => {
                      setActiveTag(activeTag === t.tag ? '' : t.tag);
                      setActiveQuery('');
                      setOffset(0);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      activeTag === t.tag
                        ? 'bg-[#f47321] text-white'
                        : 'bg-[#16181d] hover:bg-neutral-800 text-neutral-300 border border-neutral-800'
                    }`}
                  >
                    #{t.tag} ({t.rooms})
                  </button>
                ))}
              </div>
            )}

            {isLoadingRooms && rooms.length === 0 ? (
              <div className="py-20 flex flex-col items-center justify-center text-neutral-400 gap-3">
                <Loader2 className="w-8 h-8 text-[#f47321] animate-spin" />
                <p className="text-xs font-medium">Carregando transmissões ao vivo sem cadastro...</p>
              </div>
            ) : roomsError && rooms.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center text-center gap-3">
                <p className="text-sm text-red-400 font-semibold">{roomsError}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOffset(o => o)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#f47321] hover:bg-[#e06516] text-white text-xs font-bold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Tentar Novamente
                  </button>
                  <button
                    type="button"
                    onClick={onOpenRealBrowser}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Abrir Chromium
                  </button>
                </div>
              </div>
            ) : rooms.length === 0 ? (
              <div className="py-16 text-center text-sm text-neutral-400">
                {activeGender === 'following'
                  ? 'Você ainda não seguiu nenhuma sala aqui. Abra uma live e clique em Seguir.'
                  : 'Nenhuma sala encontrada neste filtro.'}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
                  {rooms.map(rm => {
                    const selected = selectedMap.has(rm.username);
                    return (
                      <div
                        key={rm.username}
                        onClick={() => {
                          if (isSelectMode) {
                            toggleSelectRoom(rm);
                          } else {
                            onNavigate(rm.url);
                          }
                        }}
                        className={`group cursor-pointer rounded-2xl overflow-hidden border transition-all flex flex-col ${
                          selected
                            ? 'border-emerald-500 ring-2 ring-emerald-500/40 bg-emerald-950/20'
                            : 'border-neutral-800/80 hover:border-neutral-600 bg-[#16181d]'
                        }`}
                      >
                        <div className="relative aspect-[4/3] bg-black overflow-hidden">
                          <img
                            src={rm.img}
                            alt={rm.username}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          {selected ? (
                            <div className="absolute top-2 left-2 w-6 h-6 rounded-full bg-emerald-600 text-white font-bold text-xs flex items-center justify-center border-2 border-white shadow">
                              ✓
                            </div>
                          ) : rm.isHd ? (
                            <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-bold">
                              HD
                            </span>
                          ) : rm.isNew ? (
                            <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                              NOVA
                            </span>
                          ) : null}
                          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-bold tabular-nums">
                            {rm.viewers}
                          </span>
                          {!isSelectMode && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onBookmarkVideo(toRoomVideoMeta(rm));
                              }}
                              title="Favoritar Live"
                              className="absolute top-1.5 right-1.5 p-1.5 rounded-lg bg-black/75 hover:bg-[#f47321] text-neutral-200 hover:text-white transition-colors"
                            >
                              <Star className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="p-2.5 flex flex-col gap-1 flex-1">
                          <div className="flex items-center justify-between gap-1 text-xs">
                            <span className="font-bold text-white truncate">{rm.username}</span>
                            {rm.age ? (
                              <span className="text-[11px] text-neutral-400 tabular-nums shrink-0">{rm.age}</span>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-neutral-400 line-clamp-2 leading-snug">
                            {rm.title}
                          </p>
                          {rm.tags && rm.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-auto pt-1">
                              {rm.tags.slice(0, 3).map(t => (
                                <button
                                  key={t}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveTag(t);
                                    setActiveGender('');
                                    setOffset(0);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-neutral-800/90 hover:bg-[#f47321] text-[10px] text-neutral-300 hover:text-white transition-colors"
                                >
                                  #{t}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {activeGender !== 'following' && (
                  <div className="flex justify-center pt-4">
                    <button
                      type="button"
                      disabled={isLoadingRooms}
                      onClick={() => setOffset(prev => prev + 36)}
                      className="px-6 py-2.5 rounded-xl bg-[#181b21] hover:bg-neutral-800 border border-neutral-700 text-xs font-bold text-neutral-100 flex items-center gap-2"
                    >
                      {isLoadingRooms && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{isLoadingRooms ? 'Carregando...' : 'Carregar mais salas'}</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Multi-Select Batch Favorites Bar */}
      {isSelectMode && rooms.length > 0 && route.mode === 'directory' && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-xl px-3.5 py-2.5 rounded-2xl bg-neutral-900/95 border border-emerald-500/60 shadow-2xl backdrop-blur-md flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-neutral-100 tabular-nums">
            {selectedMap.size > 0
              ? `${selectedMap.size} selecionada${selectedMap.size > 1 ? 's' : ''}`
              : 'Toque nas lives para selecionar'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = new Map<string, ChaturbateRoomItem>();
                rooms.forEach(rm => next.set(rm.username, rm));
                setSelectedMap(next);
              }}
              className="px-2.5 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-semibold border border-neutral-700 whitespace-nowrap"
            >
              Todas ({rooms.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setIsSelectMode(false);
                setSelectedMap(new Map());
              }}
              className="p-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300"
              title="Cancelar seleção"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={selectedMap.size === 0}
              onClick={handleSaveBatch}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold whitespace-nowrap ${
                selectedMap.size > 0
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-neutral-800 text-neutral-500 cursor-not-allowed'
              }`}
            >
              <Star className="w-3.5 h-3.5 fill-current" />
              <span>Salvar ({selectedMap.size})</span>
            </button>
          </div>
        </div>
      )}

      {batchSavedMsg && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-2xl flex items-center gap-2">
          <Check className="w-4 h-4" />
          <span>{batchSavedMsg}</span>
        </div>
      )}
    </div>
  );
};
