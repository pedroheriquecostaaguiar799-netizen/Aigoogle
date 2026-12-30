import React, { useState, useEffect, useRef } from 'react';
import Hls from 'hls.js';
import {
  X,
  Clock,
  ExternalLink,
  Save,
  Share2,
  Check,
  Film,
  RefreshCw,
  ShieldCheck,
  Globe,
  AlertTriangle,
  Maximize,
  Minimize
} from 'lucide-react';
import { VideoBookmark } from '../types';
import { resolveVideoEmbed, ResolvedVideoEmbed } from '../services/videoService';

interface VideoPlayerModalProps {
  video: VideoBookmark | null;
  enableAntiBlock?: boolean;
  enableAdBlocker?: boolean;
  onClose: () => void;
  onUpdateVideo: (updated: VideoBookmark) => void;
  onOpenInTab: (url: string) => void;
}

const EMBEDDABLE_TYPES = new Set([
  'youtube',
  'pornhub',
  'xvideos',
  'xnxx',
  'xhamster',
  'redtube',
  'youporn',
  'spankbang',
  'vimeo',
  'dailymotion',
  'chaturbate',
  'twitch',
  'kick',
  'reddit',
  'x'
]);

function isHlsStreamUrl(urlStr: string): boolean {
  if (!urlStr) return false;
  if (/\.m3u8(\?|$)/i.test(urlStr)) return true;
  if (urlStr.includes('/api/proxy') && urlStr.includes('url=')) {
    try {
      const inner = new URL(urlStr, 'http://localhost').searchParams.get('url') || '';
      return /\.m3u8(\?|$)/i.test(inner);
    } catch {
      return /\.m3u8/i.test(decodeURIComponent(urlStr));
    }
  }
  return false;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  video,
  enableAntiBlock = false,
  enableAdBlocker = false,
  onClose,
  onUpdateVideo,
  onOpenInTab
}) => {
  const [notes, setNotes] = useState(video?.notes || '');
  const [timestamp, setTimestamp] = useState(video?.timestampSeconds || 0);
  const [copied, setCopied] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [playerMode, setPlayerMode] = useState<'embed' | 'proxy' | 'direct'>('embed');
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [isLiveStream, setIsLiveStream] = useState(false);
  const [directUseProxy, setDirectUseProxy] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [isLoadingStream, setIsLoadingStream] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const videoContainerRef = useRef<HTMLDivElement>(null);
  const nativeVideoRef = useRef<HTMLVideoElement>(null);
  const iframePlayerRef = useRef<HTMLIFrameElement>(null);
  const hlsInstanceRef = useRef<Hls | null>(null);
  const enteredNativeFsRef = useRef(false);

  const sendExitFullscreenToIframe = () => {
    try {
      iframePlayerRef.current?.contentWindow?.postMessage({ type: 'OMNIBROWSE_EXIT_PURE_VIDEO_FULLSCREEN' }, '*');
    } catch {}
  };

  // Pure Video Fullscreen: isolates ONLY the video across 100% of the viewport (Desktop & iOS Safari)
  const handleToggleFullscreen = () => {
    try {
      const nextFs = !isFullscreen;
      const doc = document as any;
      const nativeFsEl = doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement;

      if (nextFs) {
        setIsFullscreen(true);
        if (nativeVideoRef.current) {
          const vid = nativeVideoRef.current as any;
          if (vid.webkitEnterFullscreen) {
            try { vid.webkitEnterFullscreen(); } catch {}
          } else if (vid.requestFullscreen) {
            vid.requestFullscreen().then(() => {
              enteredNativeFsRef.current = true;
            }).catch(() => {
              enteredNativeFsRef.current = false;
            });
          } else if (vid.webkitRequestFullscreen) {
            try {
              vid.webkitRequestFullscreen();
              enteredNativeFsRef.current = true;
            } catch {
              enteredNativeFsRef.current = false;
            }
          }
          return;
        }

        iframePlayerRef.current?.contentWindow?.postMessage({ type: 'OMNIBROWSE_PURE_VIDEO_FULLSCREEN' }, '*');

        const target = videoContainerRef.current || document.getElementById('video-screen-container');
        if (target && !nativeFsEl) {
          if (target.requestFullscreen) {
            target.requestFullscreen().then(() => {
              enteredNativeFsRef.current = true;
            }).catch(() => {
              enteredNativeFsRef.current = false;
            });
          } else if ((target as any).webkitRequestFullscreen) {
            try {
              (target as any).webkitRequestFullscreen();
              enteredNativeFsRef.current = true;
            } catch {
              enteredNativeFsRef.current = false;
            }
          }
        }
      } else {
        setIsFullscreen(false);
        enteredNativeFsRef.current = false;
        sendExitFullscreenToIframe();
        if (nativeFsEl) {
          if (document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
          } else if ((document as any).webkitExitFullscreen) {
            (document as any).webkitExitFullscreen();
          }
        }
      }
    } catch (e) {
      console.warn('Modal fullscreen error:', e);
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      const doc = document as any;
      const hasNativeFs = !!(doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement);
      if (hasNativeFs) {
        enteredNativeFsRef.current = true;
        setIsFullscreen(true);
      } else if (enteredNativeFsRef.current) {
        enteredNativeFsRef.current = false;
        setIsFullscreen(false);
        sendExitFullscreenToIframe();
      }
    };
    const handleMessage = (event: MessageEvent) => {
      if (iframePlayerRef.current?.contentWindow && event.source && event.source !== iframePlayerRef.current.contentWindow) {
        return;
      }
      if (event.data?.type === 'OMNIBROWSE_PURE_VIDEO_FULLSCREEN_STATE' && typeof event.data.active === 'boolean') {
        setIsFullscreen(event.data.active);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        enteredNativeFsRef.current = false;
        sendExitFullscreenToIframe();
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    window.addEventListener('message', handleMessage);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen]);

  // Synchronize state when video prop changes and resolve direct HLS/MP4 stream
  useEffect(() => {
    if (!video) return;
    setNotes(video.notes || '');
    setTimestamp(video.timestampSeconds || 0);
    const initialResolved = resolveVideoEmbed(video.url, video.timestampSeconds || 0);
    const hasOfficialEmbed = EMBEDDABLE_TYPES.has(initialResolved.type);
    const initialMode: 'embed' | 'proxy' | 'direct' = initialResolved.isDirectMedia
      ? 'direct'
      : (hasOfficialEmbed ? 'embed' : 'proxy');
    setPlayerMode(initialMode);
    setStreamUrl(null);
    setIsLiveStream(false);
    setDirectUseProxy(false);
    setHasError(false);
    setIsLoadingStream(true);

    let isMounted = true;
    fetch(`/api/video-stream?url=${encodeURIComponent(video.url)}`)
      .then(res => res.json())
      .then(data => {
        if (!isMounted) return;
        setIsLoadingStream(false);
        if (data.success && data.isLive) {
          setIsLiveStream(true);
        }
        if (data.success && data.streamUrl) {
          const urlStr = String(data.streamUrl);
          setStreamUrl(urlStr);
          const isHls = isHlsStreamUrl(urlStr);
          let canPlayHlsNatively = false;
          if (isHls && typeof document !== 'undefined') {
            const testVideo = document.createElement('video');
            canPlayHlsNatively = testVideo.canPlayType('application/vnd.apple.mpegurl') !== '' ||
                                 testVideo.canPlayType('application/x-mpegURL') !== '';
          }
          const hlsCapable = !isHls || Hls.isSupported() || canPlayHlsNatively;
          // Auto-switch to clean native HLS/MP4 player whenever a direct stream is resolved (zero ads, zero iframe blocks)
          if (hlsCapable && urlStr) {
            setPlayerMode('direct');
          }
        }
      })
      .catch(() => {
        if (isMounted) setIsLoadingStream(false);
      });

    return () => {
      isMounted = false;
    };
  }, [video?.url]);

  const resolved: ResolvedVideoEmbed = video
    ? resolveVideoEmbed(video.url, timestamp)
    : { type: 'generic', provider: 'Web Video', embedUrl: '', proxyEmbedUrl: '', isDirectMedia: false };

  const proxyFlags = `&anti_block=${enableAntiBlock ? '1' : '0'}&ad_block=${enableAdBlocker ? '1' : '0'}`;
  const rawProxyUrl = resolved.proxyEmbedUrl || (video ? `/api/proxy?url=${encodeURIComponent(video.url)}` : '');
  const flaggedProxyUrl = resolved.type === 'youtube'
    ? resolved.embedUrl
    : (rawProxyUrl.includes('/api/proxy') ? `${rawProxyUrl}${proxyFlags}` : rawProxyUrl);
  const activeUrl = playerMode === 'proxy' ? flaggedProxyUrl : resolved.embedUrl;
  const rawDirectSrc = streamUrl || resolved.embedUrl;
  const isDirectHls = isHlsStreamUrl(rawDirectSrc);
  const refOrigin = (() => {
    try { return video?.url ? new URL(video.url).origin + '/' : ''; } catch { return ''; }
  })();
  const shouldProxyDirect = directUseProxy || (isDirectHls && !rawDirectSrc.startsWith('/api/proxy'));
  const directVideoSrc = shouldProxyDirect && rawDirectSrc && !rawDirectSrc.startsWith('/api/proxy')
    ? `/api/proxy?url=${encodeURIComponent(rawDirectSrc)}&anti_block=1${refOrigin ? `&ref=${encodeURIComponent(refOrigin)}` : ''}`
    : rawDirectSrc;

  // Bind hls.js to native <video> element for smooth VOD & Live .m3u8 playback on all browsers
  useEffect(() => {
    if (hlsInstanceRef.current) {
      try { hlsInstanceRef.current.destroy(); } catch {}
      hlsInstanceRef.current = null;
    }

    if (playerMode !== 'direct' || !directVideoSrc || !nativeVideoRef.current) return;
    const videoEl = nativeVideoRef.current;

    if (!isDirectHls) {
      videoEl.src = directVideoSrc;
      videoEl.play().catch(() => {});
      return;
    }

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: isLiveStream,
        backBufferLength: 60
      });
      hlsInstanceRef.current = hls;
      let recoveredMedia = false;
      let recoveredNetwork = false;

      hls.loadSource(directVideoSrc);
      hls.attachMedia(videoEl);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        videoEl.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !recoveredNetwork) {
          recoveredNetwork = true;
          hls.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recoveredMedia) {
          recoveredMedia = true;
          hls.recoverMediaError();
          return;
        }
        try { hls.destroy(); } catch {}
        hlsInstanceRef.current = null;
        setStreamUrl(null);
        setPlayerMode(EMBEDDABLE_TYPES.has(resolved.type) ? 'embed' : 'proxy');
      });

      return () => {
        try { hls.destroy(); } catch {}
        if (hlsInstanceRef.current === hls) hlsInstanceRef.current = null;
      };
    }

    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = directVideoSrc;
      videoEl.play().catch(() => {});
    }
  }, [playerMode, directVideoSrc, isDirectHls, isLiveStream, resolved.type]);

  if (!video) return null;

  const handleSaveNotes = () => {
    onUpdateVideo({
      ...video,
      notes,
      timestampSeconds: timestamp
    });
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(video.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      id="video-player-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Player de vídeo dedicado"
      className={isFullscreen
        ? "fixed inset-0 z-[2147483647] bg-black"
        : "fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-black/90 backdrop-blur-md animate-in fade-in duration-200"
      }
    >
      <div className={isFullscreen
        ? "w-screen h-[100dvh] bg-black flex flex-col text-neutral-100"
        : "relative w-full max-w-5xl bg-neutral-900 border border-neutral-700/80 rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col text-neutral-100 max-h-[95vh]"
      }>
        {/* Top bar (hidden completely when Pure Video Fullscreen is active) */}
        {!isFullscreen && (
          <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b border-neutral-800 bg-neutral-950">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-1.5 rounded-lg bg-red-600 text-white shrink-0">
                <Film className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-sm text-neutral-100 truncate">{video.title}</h3>
                <div className="flex items-center gap-2 text-[11px] text-neutral-400">
                  <span className="text-red-400 font-semibold">{resolved.provider}</span>
                  {isLiveStream && (
                    <span className="px-1.5 py-0.5 rounded bg-red-600/20 text-red-400 border border-red-500/40 text-[9px] font-bold uppercase">
                      AO VIVO
                    </span>
                  )}
                  <span>•</span>
                  <span>{video.channelOrAuthor || 'Vídeo Web'}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Player mode selectors */}
              <div className="hidden sm:flex items-center bg-neutral-900 border border-neutral-800 rounded-lg p-0.5 text-xs">
                <button
                  onClick={() => { setPlayerMode('proxy'); setHasError(false); }}
                  className={`px-2.5 py-1 rounded-md transition-colors flex items-center gap-1 ${playerMode === 'proxy' ? 'bg-blue-600 text-white font-semibold' : 'text-neutral-400 hover:text-neutral-200'}`}
                  title="Proxy Anti-Bloqueio"
                >
                  <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  Anti-Bloqueio
                </button>
                <button
                  onClick={() => { setPlayerMode('embed'); setHasError(false); }}
                  className={`px-2.5 py-1 rounded-md transition-colors ${playerMode === 'embed' ? 'bg-neutral-800 text-white font-semibold' : 'text-neutral-400 hover:text-neutral-200'}`}
                  title="Player Embutido Oficial"
                >
                  Embutido
                </button>
                {(streamUrl || resolved.isDirectMedia) && (
                  <button
                    onClick={() => { setPlayerMode('direct'); setHasError(false); }}
                    className={`px-2.5 py-1 rounded-md transition-colors ${playerMode === 'direct' ? 'bg-emerald-600 text-white font-semibold' : 'text-neutral-400 hover:text-neutral-200'}`}
                    title="Player Nativo Direto (HLS / MP4 sem anúncios)"
                  >
                    {isDirectHls ? 'Nativo HLS' : 'Nativo MP4'}
                  </button>
                )}
              </div>

              <button
                onClick={() => onOpenInTab(video.url)}
                className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 hover:text-white text-xs font-medium flex items-center gap-1.5 border border-neutral-700/60"
                title="Abrir no Navegador OmniBrowse"
              >
                <Globe className="w-3.5 h-3.5 text-blue-400" />
                <span className="hidden md:inline">No Navegador</span>
              </button>

              <button
                onClick={handleToggleFullscreen}
                className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-colors flex items-center gap-1.5 text-xs font-semibold shadow"
                title="Assistir Somente o Vídeo em Tela Cheia"
              >
                <Maximize className="w-3.5 h-3.5" />
                <span>Tela Cheia</span>
              </button>

              <button
                onClick={handleCopyLink}
                className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-neutral-100"
                title="Copiar Link do Vídeo"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
              </button>
              {resolved.type !== 'x' && (
                <a
                  href={video.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-blue-400"
                  title="Abrir Site Original em Nova Aba Externa"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              )}
              <button
                id="btn-close-video-modal"
                onClick={onClose}
                className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-neutral-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Video Screen Container */}
        <div
          ref={videoContainerRef}
          id="video-screen-container"
          className={isFullscreen
            ? "fixed inset-0 z-[2147483647] w-screen h-[100dvh] bg-black flex items-center justify-center overflow-hidden"
            : "relative w-full aspect-video bg-black flex items-center justify-center overflow-hidden group"
          }
        >
          {isFullscreen && (
            <button
              onClick={handleToggleFullscreen}
              className="absolute top-3 right-3 z-[2147483647] flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/65 hover:bg-black text-white/90 hover:text-white border border-white/25 backdrop-blur-md text-xs font-semibold shadow-2xl transition-all"
              title="Sair da Tela Cheia"
            >
              <Minimize className="w-3.5 h-3.5" />
              <span>Sair Tela Cheia</span>
            </button>
          )}

          {hasError ? (
            <div className="flex flex-col items-center justify-center text-neutral-300 gap-3 p-6 text-center">
              <AlertTriangle className="w-10 h-10 text-amber-400" />
              <p className="text-sm font-medium">Falha ao carregar este modo do player.</p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setHasError(false);
                    setPlayerMode(playerMode === 'proxy' ? 'embed' : 'proxy');
                  }}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Alternar Modo de Reprodução
                </button>
                <button
                  onClick={() => onOpenInTab(video.url)}
                  className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold"
                >
                  Abrir no Navegador
                </button>
              </div>
            </div>
          ) : playerMode === 'direct' && (streamUrl || resolved.isDirectMedia) ? (
            <video
              ref={nativeVideoRef}
              id="modal-native-video"
              src={!isDirectHls ? directVideoSrc : undefined}
              poster={video.thumbnailUrl || undefined}
              controls
              autoPlay
              playsInline
              onError={() => {
                if (isDirectHls) return;
                if (!directUseProxy && rawDirectSrc && !rawDirectSrc.startsWith('/api/proxy')) {
                  setDirectUseProxy(true);
                  return;
                }
                setStreamUrl(null);
                setDirectUseProxy(false);
                setPlayerMode(EMBEDDABLE_TYPES.has(resolved.type) ? 'embed' : 'proxy');
              }}
              className="w-full h-full object-contain bg-black"
            />
          ) : activeUrl ? (
            <iframe
              ref={iframePlayerRef}
              id="video-player-iframe"
              src={activeUrl}
              title={video.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              className="w-full h-full border-0 bg-black"
              onError={() => setHasError(true)}
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-neutral-400 gap-3 p-6 text-center">
              <Film className="w-12 h-12 text-neutral-600" />
              <p className="text-sm font-medium">Não foi possível carregar o player embutido para este vídeo.</p>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => onOpenInTab(video.url)}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-2 shadow"
                >
                  <Globe className="w-4 h-4" />
                  Abrir no Navegador
                </button>
                {resolved.type !== 'x' && (
                  <a
                    href={video.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold flex items-center gap-2 border border-neutral-700"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Abrir Site Original
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Quick Fallback Banner (hidden completely in Pure Video Fullscreen!) */}
          {!isFullscreen && (
            <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between px-3 py-1.5 bg-black/80 backdrop-blur-md rounded-xl text-xs text-neutral-300 border border-neutral-800 pointer-events-auto">
              <div className="flex items-center gap-2 truncate">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="truncate">
                  {isLoadingStream ? 'Buscando stream...' : 'Modo atual:'}{' '}
                  <strong className="text-white">
                    {playerMode === 'proxy' ? 'Proxy Anti-Bloqueio' : playerMode === 'embed' ? 'Player Incorporado' : isDirectHls ? 'Stream HLS Direto' : 'Transmissão Direta'}
                  </strong>
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {streamUrl && playerMode !== 'direct' && (
                  <button
                    onClick={() => setPlayerMode('direct')}
                    className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold transition"
                  >
                    Usar HLS Direto
                  </button>
                )}
                <button
                  onClick={() => setPlayerMode(playerMode === 'proxy' ? 'embed' : 'proxy')}
                  className="px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-medium transition"
                >
                  {playerMode === 'proxy' ? 'Tentar Embutido' : 'Modo Anti-Bloqueio'}
                </button>
                <button
                  onClick={() => onOpenInTab(video.url)}
                  className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold transition"
                >
                  No Navegador
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Meta & Notes Editor (hidden completely when Pure Video Fullscreen is active) */}
        {!isFullscreen && (
          <div className="p-4 sm:p-6 overflow-y-auto space-y-4 bg-neutral-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-neutral-100">{video.title}</h2>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Canal / Autor: <span className="text-neutral-200 font-medium">{video.channelOrAuthor || resolved.provider}</span>
                  {' • '}
                  <span>Plataforma: <strong className="text-blue-400">{resolved.provider}</strong></span>
                </p>
              </div>

              <div className="flex items-center gap-2">
                <span className="px-2 py-1 rounded-md bg-neutral-800 text-neutral-300 text-xs font-mono">
                  {isLiveStream ? 'AO VIVO' : (video.duration || 'HD')}
                </span>
                <span className="px-2 py-1 rounded-md bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-bold font-mono">
                  {video.resolution || '1080p'}
                </span>
              </div>
            </div>

            {video.tags && video.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {video.tags.map((tag, idx) => (
                  <span key={idx} className="text-xs px-2.5 py-1 rounded-full bg-neutral-800 text-neutral-300 border border-neutral-700">
                    #{tag}
                  </span>
                ))}
              </div>
            )}

            <div className="p-4 rounded-2xl bg-neutral-950 border border-neutral-800 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-400" />
                  <span>Minutagem Marcada e Anotações Pessoais do Vídeo</span>
                </label>
                {isSaved && <span className="text-xs text-emerald-400 font-semibold">✓ Salvo!</span>}
              </div>

              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Momento importante aos 04:30 com resumo da explicação..."
                rows={2}
                className="w-full bg-neutral-900 border border-neutral-700/80 rounded-xl p-3 text-xs text-neutral-100 placeholder-neutral-500 focus:outline-none focus:border-blue-500"
              />

              <div className="flex items-center justify-end">
                <button
                  onClick={handleSaveNotes}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md transition-all"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Salvar Marcador</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
