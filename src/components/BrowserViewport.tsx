import React, { useState, useEffect, useRef } from 'react';
import { 
  Film, 
  Star, 
  ExternalLink, 
  BookOpen, 
  Code, 
  Check, 
  Lock, 
  RefreshCw, 
  AlertCircle,
  ArrowLeft,
  Maximize,
  Minimize,
  Play,
  Globe,
  CheckSquare
} from 'lucide-react';
import { BrowserTab, VideoBookmark } from '../types';
import { detectVideoMetadata, fetchVideoMetadataOnline, VideoMetadata } from '../services/videoService';
import { SpeedDialHome } from './SpeedDialHome';
import { GoogleSearchEngine } from './GoogleSearchEngine';
import { YouTubeEngine } from './YouTubeEngine';
import { RedditEngine } from './RedditEngine';
import { XEngine } from './XEngine';
import { ChaturbateEngine } from './ChaturbateEngine';
import { LiveBrowserViewport } from './LiveBrowserViewport';
import { NexusEngine } from './NexusEngine';

interface BrowserViewportProps {
  tab: BrowserTab;
  isPrivateMode: boolean;
  isReaderMode: boolean;
  zoomLevel: number;
  isVideoBookmarked: boolean;
  isLinkBookmarked: boolean;
  isAppFullscreen?: boolean;
  onSetAppFullscreen?: (active: boolean) => void;
  onToggleAppFullscreen?: () => void;
  onNavigate: (url: string) => void;
  onBookmarkVideo: (videoMeta: VideoMetadata, timestampSeconds?: number) => void;
  onBookmarkVideosBatch?: (videos: Array<{ url: string; title?: string; thumbnailUrl?: string; duration?: string; channelOrAuthor?: string }>) => void;
  onBookmarkLink: (url: string, title: string) => void;
  onPlayVideoModal: (video: VideoBookmark) => void;
  onUpdateTabInfo: (tabId: string, title: string, favicon?: string) => void;
  enableAntiBlock?: boolean;
  enableAdBlocker?: boolean;
  speedDialProps: any;
}

interface ExtractedArticle {
  title: string;
  domain: string;
  description?: string;
  mainImage?: string;
  paragraphs: string[];
  headings?: string[];
}

export const BrowserViewport: React.FC<BrowserViewportProps> = ({
  tab,
  isPrivateMode: _isPrivateMode,
  isReaderMode,
  zoomLevel,
  isVideoBookmarked,
  isLinkBookmarked,
  isAppFullscreen,
  onSetAppFullscreen,
  onToggleAppFullscreen,
  onNavigate,
  onBookmarkVideo,
  onBookmarkVideosBatch,
  onBookmarkLink,
  onPlayVideoModal,
  onUpdateTabInfo,
  enableAntiBlock = false,
  enableAdBlocker = false,
  speedDialProps
}) => {
  const [videoMeta, setVideoMeta] = useState<VideoMetadata | null>(null);
  const [currentVideoTimestamp] = useState<number>(0);
  const [showDevTools, setShowDevTools] = useState(false);
  const [readerFontSize, setReaderFontSize] = useState(18);
  const [isIframeLoaded, setIsIframeLoaded] = useState(false);
  const [iframeError, setIframeError] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(25);
  const [showSlowWarning, setShowSlowWarning] = useState(false);
  const [activeReaderMode, setActiveReaderMode] = useState(isReaderMode);
  const [isPageBlank, setIsPageBlank] = useState(false);
  const [extractedArticle, setExtractedArticle] = useState<ExtractedArticle | null>(null);
  const [isLoadingArticle, setIsLoadingArticle] = useState(false);
  const [localFullscreen, setLocalFullscreen] = useState(false);
  const [useRealBrowser, setUseRealBrowser] = useState(false);
  const [preferRawWeb, setPreferRawWeb] = useState(false);
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedVideos, setSelectedVideos] = useState<Array<{ url: string; title: string; thumbnailUrl: string; duration: string; channelOrAuthor: string }>>([]);
  const [batchSavedNotice, setBatchSavedNotice] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const iframeContainerRef = useRef<HTMLDivElement>(null);
  const youtubeContainerRef = useRef<HTMLDivElement>(null);
  const enteredNativeFsRef = useRef(false);
  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iframeLoadedRef = useRef(false);
  const prevHostRef = useRef('');

  const isFullscreen = isAppFullscreen !== undefined ? isAppFullscreen : localFullscreen;

  const setUnifiedFullscreen = (next: boolean) => {
    setLocalFullscreen(next);
    if (onSetAppFullscreen) {
      onSetAppFullscreen(next);
    }
  };

  const sendExitFullscreenToIframe = () => {
    try {
      iframeRef.current?.contentWindow?.postMessage({ type: 'OMNIBROWSE_EXIT_PURE_VIDEO_FULLSCREEN' }, '*');
    } catch {}
  };

  // Pure Fullscreen toggle handler: isolates ONLY the video across 100% of the screen (Desktop + iOS Safari)
  const handleToggleFullscreen = () => {
    try {
      const nextFs = !isFullscreen;
      const doc = document as any;
      const nativeFsEl = doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement;

      if (nextFs) {
        setUnifiedFullscreen(true);
        // 1. Command proxy iframe immediately to isolate ONLY the <video> (or nested video embed) at 100% viewport
        iframeRef.current?.contentWindow?.postMessage({ type: 'OMNIBROWSE_PURE_VIDEO_FULLSCREEN' }, '*');

        // 2. Try native fullscreen when parent app isn't already driving native fullscreen
        const target = iframeContainerRef.current || youtubeContainerRef.current;
        if (target && !nativeFsEl && !onToggleAppFullscreen) {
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
        setUnifiedFullscreen(false);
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
      console.warn('Fullscreen toggle error:', e);
    }
  };

  // Keep embedded proxy iframe pure-video theater synchronized whenever App header toggles fullscreen
  useEffect(() => {
    try {
      if (isFullscreen) {
        iframeRef.current?.contentWindow?.postMessage({ type: 'OMNIBROWSE_PURE_VIDEO_FULLSCREEN' }, '*');
      } else {
        sendExitFullscreenToIframe();
      }
    } catch {}
  }, [isFullscreen]);

  useEffect(() => {
    const handleFsChange = () => {
      const doc = document as any;
      const hasNativeFs = !!(doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement);
      if (hasNativeFs) {
        enteredNativeFsRef.current = true;
        setUnifiedFullscreen(true);
      } else if (enteredNativeFsRef.current) {
        enteredNativeFsRef.current = false;
        setUnifiedFullscreen(false);
        sendExitFullscreenToIframe();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setUnifiedFullscreen(false);
        enteredNativeFsRef.current = false;
        sendExitFullscreenToIframe();
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen]);

  // Synchronize reader mode prop
  useEffect(() => {
    setActiveReaderMode(isReaderMode);
  }, [isReaderMode]);

  // Reset loading states when tab url changes
  useEffect(() => {
    iframeLoadedRef.current = false;
    setIsIframeLoaded(false);
    setIframeError(false);
    setShowSlowWarning(false);
    setIsPageBlank(false);
    setLoadingProgress(30);
    setIsSelectMode(false);
    setSelectedVideos([]);
    if (slowTimerRef.current) {
      clearTimeout(slowTimerRef.current);
      slowTimerRef.current = null;
    }
    try {
      iframeRef.current?.contentWindow?.postMessage({ type: 'OMNIBROWSE_SET_SELECT_MODE', enabled: false }, '*');
    } catch {}
    if (tab.url === 'about:home' || tab.url === 'about:blank') {
      setUseRealBrowser(false);
      setPreferRawWeb(false);
      prevHostRef.current = '';
    } else {
      try {
        const nextHost = new URL(tab.url.startsWith('http') ? tab.url : `https://${tab.url}`).hostname.replace(/^www\./, '');
        if (prevHostRef.current && prevHostRef.current !== nextHost) {
          setPreferRawWeb(false);
          setUseRealBrowser(false);
          setActiveReaderMode(isReaderMode);
        }
        prevHostRef.current = nextHost;
      } catch {}
    }

    const progressInterval = setInterval(() => {
      setLoadingProgress(prev => {
        if (prev >= 85) {
          clearInterval(progressInterval);
          return 85;
        }
        return prev + 15;
      });
    }, 300);

    const revealTimer = setTimeout(() => {
      setIsIframeLoaded(true);
    }, 3500);

    slowTimerRef.current = setTimeout(() => {
      if (!iframeLoadedRef.current) {
        setShowSlowWarning(true);
      }
    }, 12000);

    return () => {
      clearInterval(progressInterval);
      clearTimeout(revealTimer);
      if (slowTimerRef.current) {
        clearTimeout(slowTimerRef.current);
        slowTimerRef.current = null;
      }
    };
  }, [tab.url]);

  // Fetch article content if reader mode is active
  useEffect(() => {
    if (activeReaderMode && tab.url && tab.url !== 'about:home') {
      setIsLoadingArticle(true);
      fetch(`/api/extract-content?url=${encodeURIComponent(tab.url)}`)
        .then(r => r.json())
        .then(data => {
          if (data.success) {
            setExtractedArticle(data);
          }
        })
        .catch(err => console.warn('Reader extract error:', err))
        .finally(() => setIsLoadingArticle(false));
    }
  }, [activeReaderMode, tab.url]);

  // Listen to postMessage from proxy iframe
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OMNIBROWSE_NAVIGATE' && event.data.url) {
        onNavigate(event.data.url);
      } else if (event.data?.type === 'OMNIBROWSE_PAGE_LOADED') {
        if (iframeRef.current?.contentWindow && event.source && event.source !== iframeRef.current.contentWindow) {
          return;
        }
        iframeLoadedRef.current = true;
        if (slowTimerRef.current) {
          clearTimeout(slowTimerRef.current);
          slowTimerRef.current = null;
        }
        setIsIframeLoaded(true);
        setShowSlowWarning(false);
        setIsPageBlank(false);
        setLoadingProgress(100);
        if (event.data.title) {
          onUpdateTabInfo(tab.id, event.data.title);
        }
      } else if (event.data?.type === 'OMNIBROWSE_PAGE_RENDER_STATUS') {
        if (iframeRef.current?.contentWindow && event.source && event.source !== iframeRef.current.contentWindow) {
          return;
        }
        if (event.data.hasContent) {
          iframeLoadedRef.current = true;
          if (slowTimerRef.current) {
            clearTimeout(slowTimerRef.current);
            slowTimerRef.current = null;
          }
          setIsPageBlank(false);
          setShowSlowWarning(false);
          setIsIframeLoaded(true);
        } else if (typeof event.data.textLength === 'number' && event.data.textLength < 15) {
          setIsPageBlank(true);
          setIsIframeLoaded(true);
        }
      } else if (event.data?.type === 'OMNIBROWSE_RELOAD_TAB') {
        iframeLoadedRef.current = false;
        setIsIframeLoaded(false);
        setIframeError(false);
        setShowSlowWarning(false);
        setIsPageBlank(false);
        setLoadingProgress(25);
        if (iframeRef.current) {
          iframeRef.current.src = `/api/proxy?url=${encodeURIComponent(tab.url)}&anti_block=${enableAntiBlock ? '1' : '0'}&ad_block=${enableAdBlocker ? '1' : '0'}&_t=${Date.now()}`;
        }
      } else if (event.data?.type === 'OMNIBROWSE_VIDEO_DETECTED' && event.data.videoMeta) {
        setVideoMeta(prev => {
          if (!prev) return event.data.videoMeta;
          return {
            ...prev,
            ...event.data.videoMeta,
            thumbnailUrl: event.data.videoMeta.thumbnailUrl || prev.thumbnailUrl
          };
        });
      } else if (event.data?.type === 'OMNIBROWSE_CAPTURED_THUMBNAIL' && event.data.thumbnailUrl) {
        setVideoMeta(prev => {
          if (!prev) return null;
          return {
            ...prev,
            thumbnailUrl: event.data.thumbnailUrl,
            previewGifUrl: `/api/video-gif?url=${encodeURIComponent(prev.url || tab.url)}&thumb=${encodeURIComponent(event.data.thumbnailUrl)}&title=${encodeURIComponent(prev.title)}`
          };
        });
      } else if (event.data?.type === 'OMNIBROWSE_TRIGGER_READER') {
        setActiveReaderMode(true);
      } else if (event.data?.type === 'OMNIBROWSE_ENABLE_REAL_MODE') {
        if (iframeRef.current?.contentWindow && event.source && event.source !== iframeRef.current.contentWindow) {
          return;
        }
        setUseRealBrowser(true);
      } else if (event.data?.type === 'OMNIBROWSE_PURE_VIDEO_FULLSCREEN_STATE') {
        if (iframeRef.current?.contentWindow && event.source && event.source !== iframeRef.current.contentWindow) {
          return;
        }
        if (typeof event.data.active === 'boolean') {
          setUnifiedFullscreen(event.data.active);
        }
      } else if (event.data?.type === 'OMNIBROWSE_MULTI_SELECT_UPDATE' && Array.isArray(event.data.items)) {
        if (iframeRef.current?.contentWindow && event.source && event.source !== iframeRef.current.contentWindow) {
          return;
        }
        setSelectedVideos(event.data.items);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [tab.id, tab.url, enableAntiBlock, enableAdBlocker, onNavigate, onUpdateTabInfo]);

  // Detect video on current URL and enrich with authentic online poster extraction
  useEffect(() => {
    if (tab.url && tab.url !== 'about:home') {
      const detected = detectVideoMetadata(tab.url, tab.title);
      setVideoMeta(detected);

      let isSubscribed = true;
      fetchVideoMetadataOnline(tab.url, tab.title).then(onlineMeta => {
        if (isSubscribed && onlineMeta) {
          setVideoMeta(prev => ({
            ...(prev || detected || {}),
            ...onlineMeta,
            thumbnailUrl: onlineMeta.thumbnailUrl || prev?.thumbnailUrl || ''
          }));
        }
      }).catch(() => {});

      return () => { isSubscribed = false; };
    } else {
      setVideoMeta(null);
    }
  }, [tab.url, tab.title]);

  const isXDomain = React.useMemo(() => {
    if (!tab.url || tab.url === 'about:home' || tab.url === 'about:blank') return false;
    try {
      const parsed = new URL(tab.url.startsWith('http') ? tab.url : `https://${tab.url}`);
      const h = parsed.hostname.toLowerCase();
      return h === 'x.com' || h.endsWith('.x.com') || h === 'twitter.com' || h.endsWith('.twitter.com');
    } catch {
      return false;
    }
  }, [tab.url]);

  // Handle Google URLs (Homepage + Search queries, hostname-strict)
  const { isGoogle, searchQuery } = React.useMemo(() => {
    if (!tab.url || tab.url === 'about:home' || tab.url === 'about:blank') {
      return { isGoogle: false, searchQuery: '' };
    }
    try {
      const urlObj = new URL(tab.url.startsWith('http') ? tab.url : `https://${tab.url}`);
      const h = urlObj.hostname.toLowerCase();
      const isGoogleHost = /^(?:[a-z0-9-]+\.)*google\.(?:com|com\.br|pt|co\.uk|es|fr|de)$/i.test(h);
      const isSearchPath = urlObj.pathname === '/' || urlObj.pathname === '/search' || urlObj.pathname === '/webhp' || !urlObj.pathname;
      if (isGoogleHost && isSearchPath) {
        return {
          isGoogle: true,
          searchQuery: urlObj.searchParams.get('q') || ''
        };
      }
      return { isGoogle: false, searchQuery: '' };
    } catch {
      return { isGoogle: false, searchQuery: '' };
    }
  }, [tab.url]);

  const isYouTube = React.useMemo(() => {
    if (!tab.url || tab.url === 'about:home' || tab.url === 'about:blank') return false;
    try {
      const urlObj = new URL(tab.url.startsWith('http') ? tab.url : `https://${tab.url}`);
      const h = urlObj.hostname.toLowerCase();
      return h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'youtu.be' || h.endsWith('.youtu.be');
    } catch {
      return false;
    }
  }, [tab.url]);

  const isReddit = React.useMemo(() => {
    if (!tab.url || tab.url === 'about:home' || tab.url === 'about:blank') return false;
    try {
      const parsed = new URL(tab.url.startsWith('http') ? tab.url : `https://${tab.url}`);
      const h = parsed.hostname.toLowerCase();
      return h === 'reddit.com' || h.endsWith('.reddit.com') || h === 'redd.it' || h === 'redlib.hbubli.cc';
    } catch {
      return false;
    }
  }, [tab.url]);

  const isChaturbate = React.useMemo(() => {
    if (!tab.url || tab.url === 'about:home' || tab.url === 'about:blank') return false;
    try {
      const parsed = new URL(tab.url.startsWith('http') ? tab.url : `https://${tab.url}`);
      const h = parsed.hostname.toLowerCase();
      return h === 'chaturbate.com' || h.endsWith('.chaturbate.com');
    } catch {
      return false;
    }
  }, [tab.url]);

  const isNexus = React.useMemo(() => {
    if (!tab.url) return false;
    const raw = tab.url.trim().toLowerCase();
    if (raw === 'about:nexus' || raw.startsWith('about:nexus?') || raw.startsWith('about:nexus/')) return true;
    try {
      const parsed = new URL(tab.url.startsWith('http') ? tab.url : `https://${tab.url}`);
      const h = parsed.hostname.toLowerCase();
      return h === 'nexus.omnibrowse.app' || ((h === 'omnibrowse.app' || h === 'www.omnibrowse.app') && parsed.pathname.startsWith('/nexus'));
    } catch {
      return false;
    }
  }, [tab.url]);

  // Handle Home Speed Dial (after all hooks)
  if (tab.url === 'about:home') {
    return <SpeedDialHome {...speedDialProps} onNavigate={onNavigate} />;
  }

  // Handle Nexus Unified Social Intelligence Engine
  if (isNexus) {
    return (
      <NexusEngine
        url={tab.url}
        onNavigate={onNavigate}
        onUpdateTabTitle={(nextTitle) => onUpdateTabInfo(tab.id, nextTitle)}
      />
    );
  }

  const useNativeReddit = isReddit && !preferRawWeb;
  const useNativeX = isXDomain && !preferRawWeb;
  const useNativeChaturbate = isChaturbate && !preferRawWeb;
  const hasNativeAppEngine = isYouTube || useNativeReddit || useNativeX || useNativeChaturbate || isGoogle;
  const shouldRenderLiveBrowser = useRealBrowser && !activeReaderMode && !isGoogle;

  const handleOpenDirectInNewTab = () => {
    if (isXDomain) {
      setUseRealBrowser(true);
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = tab.url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.click();
  };

  const handleReloadIframe = () => {
    iframeLoadedRef.current = false;
    setIsIframeLoaded(false);
    setIframeError(false);
    setShowSlowWarning(false);
    setIsPageBlank(false);
    setLoadingProgress(20);
    setIsSelectMode(false);
    setSelectedVideos([]);
    if (iframeRef.current) {
      iframeRef.current.src = `/api/proxy?url=${encodeURIComponent(tab.url)}&anti_block=${enableAntiBlock ? '1' : '0'}&ad_block=${enableAdBlocker ? '1' : '0'}&_t=${Date.now()}`;
    }
  };

  const handleToggleSelectMode = () => {
    const next = !isSelectMode;
    setIsSelectMode(next);
    if (!next) setSelectedVideos([]);
    try {
      iframeRef.current?.contentWindow?.postMessage({ type: 'OMNIBROWSE_SET_SELECT_MODE', enabled: next }, '*');
    } catch {}
  };

  const handleSelectAllVisible = () => {
    setIsSelectMode(true);
    try {
      iframeRef.current?.contentWindow?.postMessage({ type: 'OMNIBROWSE_SELECT_ALL_VIDEOS' }, '*');
    } catch {}
  };

  const handleClearSelectedVideos = () => {
    setSelectedVideos([]);
    try {
      iframeRef.current?.contentWindow?.postMessage({ type: 'OMNIBROWSE_CLEAR_SELECTED_VIDEOS' }, '*');
    } catch {}
  };

  const handleSaveSelectedVideosBatch = () => {
    if (selectedVideos.length === 0) return;
    const count = selectedVideos.length;
    if (onBookmarkVideosBatch) {
      onBookmarkVideosBatch(selectedVideos);
    } else {
      selectedVideos.forEach(item => {
        onBookmarkVideo({
          isVideo: true,
          type: 'generic_video',
          id: `video-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: item.title || 'Vídeo Salvo',
          url: item.url,
          thumbnailUrl: item.thumbnailUrl,
          duration: item.duration || 'HD',
          channelOrAuthor: item.channelOrAuthor || displayDomain,
          resolution: '1080p',
          previewGifUrl: item.thumbnailUrl || ''
        });
      });
    }
    setIsSelectMode(false);
    setSelectedVideos([]);
    try {
      iframeRef.current?.contentWindow?.postMessage({ type: 'OMNIBROWSE_SET_SELECT_MODE', enabled: false }, '*');
    } catch {}
    setBatchSavedNotice(`${count} vídeo${count > 1 ? 's' : ''} salvo${count > 1 ? 's' : ''} nos Favoritos`);
    setTimeout(() => setBatchSavedNotice(null), 3500);
  };

  // Build proxy URL
  const proxySrc = (tab.url && tab.url.trim() && tab.url !== 'about:home' && tab.url !== 'about:blank') 
    ? `/api/proxy?url=${encodeURIComponent(tab.url)}&anti_block=${enableAntiBlock ? '1' : '0'}&ad_block=${enableAdBlocker ? '1' : '0'}` 
    : '';

  let displayDomain = 'site.com';
  try {
    displayDomain = new URL(tab.url.startsWith('http') ? tab.url : `https://${tab.url}`).hostname.replace(/^www\./, '');
  } catch {}

  const needsZoomTransform = !isFullscreen && zoomLevel !== 100;

  return (
    <div 
      id={`browser-viewport-${tab.id}`}
      className="relative w-full h-full flex flex-col bg-neutral-950 overflow-hidden select-text"
      style={needsZoomTransform ? { transform: `scale(${zoomLevel / 100})`, transformOrigin: 'top left', width: `${10000 / zoomLevel}%`, height: `${10000 / zoomLevel}%` } : undefined}
    >
      {/* Top Animated Progress Bar for Web Navigation */}
      {!isFullscreen && !isIframeLoaded && !hasNativeAppEngine && !shouldRenderLiveBrowser && (
        <div className="absolute top-0 left-0 right-0 h-1 bg-neutral-900 z-50 overflow-hidden">
          <div 
            className="h-full bg-gradient-to-r from-blue-600 via-sky-400 to-indigo-500 transition-all duration-300 ease-out shadow-[0_0_8px_rgba(56,189,248,0.8)]"
            style={{ width: `${loadingProgress}%` }}
          />
        </div>
      )}

      {/* Floating Smart Video Detection Action Bar (sits cleanly below h-10 header bar) */}
      {!isFullscreen && !isSelectMode && videoMeta && !shouldRenderLiveBrowser && !hasNativeAppEngine && (
        <div className="absolute top-12 right-3 sm:right-4 z-30 flex items-center gap-1.5 sm:gap-2 p-1.5 px-2.5 sm:px-3 rounded-2xl bg-neutral-900/95 border border-red-500/50 shadow-2xl backdrop-blur-md animate-in slide-in-from-top-2 duration-200 max-w-[calc(100vw-24px)] overflow-x-auto">
          <div className="flex items-center gap-2 text-xs">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
            <Film className="w-4 h-4 text-red-500" />
            <span className="font-semibold text-neutral-200 hidden sm:inline">Vídeo Detectado</span>
          </div>

          <div className="h-4 w-px bg-neutral-700 mx-1" />

          {/* Watch in dedicated player */}
          <button
            onClick={() => onPlayVideoModal({
              id: videoMeta.id || `video-${Date.now()}`,
              type: 'video',
              url: tab.url,
              title: videoMeta.title || tab.title,
              thumbnailUrl: videoMeta.thumbnailUrl,
              channelOrAuthor: videoMeta.channelOrAuthor,
              duration: videoMeta.duration,
              resolution: videoMeta.resolution,
              tags: ['Vídeo'],
              createdAt: Date.now()
            })}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-neutral-800 hover:bg-neutral-700 text-neutral-100 border border-neutral-700 transition-all shadow-md"
            title="Assistir no Player Dedicado"
          >
            <Play className="w-3.5 h-3.5 text-blue-400 fill-blue-400" />
            <span>Assistir no Player</span>
          </button>

          {/* Watch in Fullscreen */}
          <button
            onClick={handleToggleFullscreen}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white transition-all shadow-md"
            title="Assistir Vídeo em Tela Cheia"
          >
            <Maximize className="w-3.5 h-3.5" />
            <span>Tela Cheia</span>
          </button>

          <button
            id="btn-quick-favorite-video-banner"
            onClick={() => onBookmarkVideo(videoMeta, currentVideoTimestamp)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-md ${
              isVideoBookmarked
                ? 'bg-red-600 text-white'
                : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300'
            }`}
            title="Favoritar este vídeo"
          >
            <Star className={`w-3.5 h-3.5 ${isVideoBookmarked ? 'fill-white' : ''}`} />
            <span>{isVideoBookmarked ? '✓ Favoritado' : 'Favoritar'}</span>
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 w-full h-full relative overflow-hidden bg-[#121316]">
        {/* Case 1: Reader Mode (Modo de Leitura sem Distrações) */}
        {activeReaderMode ? (
          <div className="max-w-3xl mx-auto py-10 px-6 sm:px-10 text-neutral-200 font-serif leading-relaxed overflow-y-auto h-full">
            <div className="flex items-center justify-between pb-5 mb-6 border-b border-neutral-800 font-sans">
              <button
                onClick={() => setActiveReaderMode(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-semibold transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar ao Site Original</span>
              </button>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-neutral-400 font-medium">Tamanho do texto:</span>
                <button 
                  onClick={() => setReaderFontSize(Math.max(14, readerFontSize - 2))}
                  className="px-2.5 py-1 bg-neutral-800 rounded-lg hover:bg-neutral-700 font-bold"
                >
                  A-
                </button>
                <button 
                  onClick={() => setReaderFontSize(Math.min(26, readerFontSize + 2))}
                  className="px-2.5 py-1 bg-neutral-800 rounded-lg hover:bg-neutral-700 font-bold"
                >
                  A+
                </button>
                <button
                  onClick={handleOpenDirectInNewTab}
                  className="ml-2 flex items-center gap-1 px-2.5 py-1 bg-blue-600/20 text-blue-400 border border-blue-500/30 rounded-lg hover:bg-blue-600 hover:text-white transition-colors"
                >
                  <span>Abrir Original</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
            </div>

            {isLoadingArticle ? (
              <div className="py-20 flex flex-col items-center justify-center text-center">
                <div className="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin mb-3" />
                <p className="text-sm font-sans text-neutral-400">Extraindo conteúdo limpo do artigo...</p>
              </div>
            ) : (
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-950 text-blue-400 border border-blue-800 text-[11px] font-sans font-bold uppercase">
                    {extractedArticle?.domain || displayDomain}
                  </span>
                  <span className="text-xs font-sans text-neutral-400">Modo de Leitura Rápida</span>
                </div>

                <h1 className="text-2xl sm:text-3xl font-bold font-sans text-neutral-100 mb-4 tracking-tight leading-snug">
                  {extractedArticle?.title || tab.title}
                </h1>

                {extractedArticle?.mainImage && extractedArticle.mainImage.trim() !== '' && (
                  <div className="my-6 rounded-2xl overflow-hidden border border-neutral-800 max-h-96">
                    <img 
                      src={extractedArticle.mainImage} 
                      alt="" 
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div style={{ fontSize: `${readerFontSize}px` }} className="space-y-5 text-neutral-300">
                  {extractedArticle?.paragraphs && extractedArticle.paragraphs.length > 0 ? (
                    extractedArticle.paragraphs.map((p, idx) => (
                      <p key={idx} className="leading-relaxed">
                        {p}
                      </p>
                    ))
                  ) : (
                    <div className="space-y-4">
                      <p>
                        Este é o modo de leitura nativo do <strong>OmniBrowse</strong>. Todos os elementos pesados, anúncios e rastreadores foram removidos para proporcionar uma leitura limpa.
                      </p>
                      <p>
                        Você pode navegar livremente pelo conteúdo ou clicar no botão acima para abrir a página completa na aba direta.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : shouldRenderLiveBrowser ? (
          /* Case 2: Real Integrated Chromium Viewport (Full X/Twitter, Live Sessions, or User-Selected Real Engine) */
          <LiveBrowserViewport
            sessionId={`tab-${tab.id}`}
            url={tab.url}
            title={tab.title}
            isAppFullscreen={isFullscreen}
            isVideoBookmarked={isVideoBookmarked}
            isLinkBookmarked={isLinkBookmarked}
            isXSite={isXDomain}
            onSetAppFullscreen={setUnifiedFullscreen}
            onUrlChange={(nextUrl, nextTitle) => {
              if (nextUrl && nextUrl !== 'about:blank' && nextUrl !== tab.url) {
                onNavigate(nextUrl);
              }
              if (nextTitle) {
                setTimeout(() => onUpdateTabInfo(tab.id, nextTitle), 0);
              }
            }}
            onBookmarkVideo={onBookmarkVideo}
            onBookmarkLink={onBookmarkLink}
            onPlayVideoModal={onPlayVideoModal}
            onExitRealMode={() => setUseRealBrowser(false)}
          />
        ) : isYouTube ? (
          /* Case 2.5: Native High-Speed YouTube Engine (Home, Categories, Search, Shorts, Watch + Multi-Engine Playback) */
          <div ref={youtubeContainerRef} className="w-full h-full relative">
            <YouTubeEngine
              url={tab.url}
              title={tab.title}
              isAppFullscreen={isFullscreen}
              isVideoBookmarked={isVideoBookmarked}
              onSetAppFullscreen={setUnifiedFullscreen}
              onNavigate={onNavigate}
              onBookmarkVideo={onBookmarkVideo}
              onBookmarkVideosBatch={onBookmarkVideosBatch}
              onPlayVideoModal={onPlayVideoModal}
              onOpenRealBrowser={() => setUseRealBrowser(true)}
              onUpdateTabTitle={(nextTitle) => onUpdateTabInfo(tab.id, nextTitle)}
            />
          </div>
        ) : useNativeReddit ? (
          /* Case 2.6: Native High-Speed 60fps Reddit Engine */
          <RedditEngine
            url={tab.url}
            onNavigate={onNavigate}
            onBookmarkVideo={onBookmarkVideo}
            onBookmarkVideosBatch={onBookmarkVideosBatch}
            onBookmarkLink={onBookmarkLink}
            onPlayVideoModal={onPlayVideoModal}
            onOpenRealBrowser={() => setUseRealBrowser(true)}
            onOpenRawWeb={() => setPreferRawWeb(true)}
            onUpdateTabTitle={(nextTitle) => onUpdateTabInfo(tab.id, nextTitle)}
          />
        ) : useNativeX ? (
          /* Case 2.7: Native High-Speed 60fps X / Twitter Engine (No Login Needed) */
          <XEngine
            url={tab.url}
            onNavigate={onNavigate}
            onBookmarkVideo={onBookmarkVideo}
            onBookmarkVideosBatch={onBookmarkVideosBatch}
            onBookmarkLink={onBookmarkLink}
            onPlayVideoModal={onPlayVideoModal}
            onOpenRealBrowser={() => setUseRealBrowser(true)}
            onOpenRawWeb={() => setPreferRawWeb(true)}
            onUpdateTabTitle={(nextTitle) => onUpdateTabInfo(tab.id, nextTitle)}
          />
        ) : useNativeChaturbate ? (
          /* Case 2.8: Native High-Speed 60fps Chaturbate Live HLS Engine */
          <ChaturbateEngine
            url={tab.url}
            isAppFullscreen={isFullscreen}
            isVideoBookmarked={isVideoBookmarked}
            onSetAppFullscreen={setUnifiedFullscreen}
            onNavigate={onNavigate}
            onBookmarkVideo={onBookmarkVideo}
            onBookmarkVideosBatch={onBookmarkVideosBatch}
            onPlayVideoModal={onPlayVideoModal}
            onOpenRealBrowser={() => setUseRealBrowser(true)}
            onOpenRawWeb={() => setPreferRawWeb(true)}
            onUpdateTabTitle={(nextTitle) => onUpdateTabInfo(tab.id, nextTitle)}
          />
        ) : isGoogle ? (
          /* Case 3: Google Search Engine Component */
          <div className="w-full h-full relative">
            {isFullscreen && (
              <button
                onClick={handleToggleFullscreen}
                className="fixed top-3 right-3 z-[2147483647] flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/75 hover:bg-black text-white border border-white/25 backdrop-blur-md text-xs font-semibold shadow-2xl transition-all"
                title="Sair da Tela Cheia"
              >
                <Minimize className="w-3.5 h-3.5" />
                <span>Sair Tela Cheia</span>
              </button>
            )}
            <GoogleSearchEngine
              query={searchQuery}
              onNavigate={onNavigate}
              onBookmarkLink={onBookmarkLink}
              onBookmarkVideo={onBookmarkVideo}
            />
          </div>
        ) : (
          /* Case 4: General Webpage Viewport with Protective Top Bar & Frame Recovery */
          <div className="w-full h-full flex flex-col bg-[#141517]">
            {/* Native Browser Action Header Bar for Every Webpage (hidden completely in pure video fullscreen) */}
            {!isFullscreen && (
              <div className="h-10 px-2 sm:px-3 border-b border-neutral-800 bg-[#1e2024] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 select-none overflow-hidden">
                <div className="flex items-center gap-1 sm:gap-2 min-w-0 shrink-0">
                  <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-neutral-900 border border-neutral-700/60 text-xs font-medium text-neutral-300 max-w-[120px] sm:max-w-xs">
                    <Lock className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span className="truncate">{displayDomain}</span>
                  </div>

                  <button
                    onClick={handleReloadIframe}
                    className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-neutral-200 transition-colors shrink-0 relative z-10"
                    title="Recarregar página"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar min-w-0">
                  {/* Fullscreen Video / Page Button */}
                  <button
                    onClick={handleToggleFullscreen}
                    className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                      isFullscreen
                        ? 'bg-blue-600 text-white'
                        : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300'
                    }`}
                    title={isFullscreen ? 'Sair da Tela Cheia' : 'Assistir em Tela Cheia'}
                  >
                    {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5 text-blue-400" />}
                    <span className="hidden sm:inline">{isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}</span>
                  </button>

                  {/* Smart Reader Mode Toggle */}
                  <button
                    onClick={() => setActiveReaderMode(true)}
                    className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-semibold transition-colors shrink-0"
                    title="Ativar Modo de Leitura limpo sem anúncios"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-sky-400" />
                    <span className="hidden sm:inline">Modo Leitura</span>
                  </button>

                  {/* Real Integrated Chromium Engine Toggle */}
                  <button
                    onClick={() => setUseRealBrowser(true)}
                    className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/30 text-xs font-semibold transition-colors shrink-0"
                    title="Abrir esta página com navegador Chromium real integrado dentro do app"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Navegador Real</span>
                  </button>

                  {/* Direct Open in New Tab Button (never shown for X/Twitter) */}
                  {!isXDomain && (
                    <button
                      onClick={handleOpenDirectInNewTab}
                      className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-colors shrink-0"
                      title="Abrir este site diretamente no seu navegador"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Abrir em Nova Aba</span>
                    </button>
                  )}

                  {/* Multi-Video Batch Selection Toggle */}
                  <button
                    id="btn-toggle-video-select-mode"
                    onClick={handleToggleSelectMode}
                    className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                      isSelectMode
                        ? 'bg-emerald-600 text-white shadow'
                        : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700/60'
                    }`}
                    title="Selecionar vários vídeos na página sem abrir nenhum e salvar nos Favoritos"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{isSelectMode ? 'Selecionando' : 'Selecionar Vídeos'}</span>
                  </button>

                  {/* Bookmark Button */}
                  <button
                    onClick={() => onBookmarkLink(tab.url, tab.title || displayDomain)}
                    className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                      isLinkBookmarked 
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40' 
                        : 'hover:bg-neutral-800 text-neutral-400 hover:text-amber-400'
                    }`}
                    title="Favoritar Site"
                  >
                    <Star className={`w-3.5 h-3.5 ${isLinkBookmarked ? 'fill-amber-400 text-amber-400' : ''}`} />
                  </button>
                </div>
              </div>
            )}

            {/* Assistance Banner if page takes long, has iframe blockers, or renders blank */}
            {!isFullscreen && (showSlowWarning || isPageBlank) && (
              <div className="px-3 sm:px-4 py-2 bg-blue-950/90 border-b border-blue-800/80 text-blue-200 text-xs flex flex-wrap items-center justify-between gap-2 animate-in fade-in duration-200">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>
                    {isPageBlank 
                      ? 'Esta página parece vazia no modo rápido. Use o Navegador Real para renderização completa.' 
                      : 'O site está demorando para responder ou possui proteção avançada.'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => setUseRealBrowser(true)}
                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] transition-colors flex items-center gap-1"
                  >
                    <Globe className="w-3 h-3" />
                    Navegador Real
                  </button>
                  <button
                    onClick={handleReloadIframe}
                    className="px-2.5 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-semibold text-[11px] transition-colors"
                  >
                    ↻ Recarregar
                  </button>
                  <button
                    onClick={() => setActiveReaderMode(true)}
                    className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold text-[11px] transition-colors"
                  >
                    📖 Leitura
                  </button>
                </div>
              </div>
            )}

            {/* Iframe Container - occupies 100vw x 100dvh fixed above everything when in pure video fullscreen */}
            <div
              ref={iframeContainerRef}
              className={isFullscreen
                ? "fixed inset-0 z-[2147483647] w-screen h-[100dvh] bg-black"
                : "flex-1 w-full h-full relative bg-neutral-950"
              }
            >
              {isFullscreen && (
                <button
                  onClick={handleToggleFullscreen}
                  className="absolute top-3 right-3 z-[2147483647] flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/55 hover:bg-black text-white/80 hover:text-white border border-white/20 backdrop-blur-md text-xs font-semibold shadow-2xl opacity-75 hover:opacity-100 transition-all"
                  title="Sair da Tela Cheia"
                >
                  <Minimize className="w-3.5 h-3.5" />
                  <span>Sair Tela Cheia</span>
                </button>
              )}

              {/* Elegant Loading Skeleton (Eliminates White Screen Flash & reveals automatically) */}
              {!isFullscreen && !isIframeLoaded && !iframeError && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#16181b] text-center p-6 select-none">
                  <div className="relative w-12 h-12 mb-4">
                    <div className="w-12 h-12 rounded-2xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center animate-pulse">
                      <Lock className="w-6 h-6 text-blue-400" />
                    </div>
                  </div>
                  <h3 className="text-sm font-bold text-neutral-200">Carregando {displayDomain}</h3>
                  <p className="text-xs text-neutral-400 mt-1 max-w-sm">
                    Iniciando navegação com proteção OmniBrowse...
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      onClick={() => setUseRealBrowser(true)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600/25 text-emerald-300 hover:bg-emerald-600 hover:text-white border border-emerald-500/40 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      Navegador Real
                    </button>
                    <button
                      onClick={() => setActiveReaderMode(true)}
                      className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-300 font-medium"
                    >
                      📖 Modo Leitura
                    </button>
                    <button
                      onClick={() => setIsIframeLoaded(true)}
                      className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-300 font-medium"
                    >
                      Mostrar Agora
                    </button>
                  </div>
                </div>
              )}

              {/* Real Webpage Iframe loaded through /api/proxy (No sandbox restrictions to ensure styles & scripts load) */}
              {proxySrc ? (
                <iframe
                  ref={iframeRef}
                  src={proxySrc}
                  title={tab.title}
                  className={isFullscreen ? "w-full h-full border-0 bg-black" : "w-full h-full border-0 bg-[#141517]"}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                  allowFullScreen={true}
                  onLoad={() => {
                    iframeLoadedRef.current = true;
                    if (slowTimerRef.current) {
                      clearTimeout(slowTimerRef.current);
                      slowTimerRef.current = null;
                    }
                    setIsIframeLoaded(true);
                    setShowSlowWarning(false);
                    setIsPageBlank(false);
                    setIframeError(false);
                    setLoadingProgress(100);
                    if (isFullscreen) {
                      try {
                        iframeRef.current?.contentWindow?.postMessage({ type: 'OMNIBROWSE_PURE_VIDEO_FULLSCREEN' }, '*');
                      } catch {}
                    }
                  }}
                  onError={() => {
                    iframeLoadedRef.current = true;
                    if (slowTimerRef.current) {
                      clearTimeout(slowTimerRef.current);
                      slowTimerRef.current = null;
                    }
                    setIframeError(true);
                    setIsIframeLoaded(true);
                    setShowSlowWarning(false);
                  }}
                />
              ) : null}

              {/* Multi-Video Batch Selection Floating Action Bar */}
              {!isFullscreen && isSelectMode && (
                <div
                  id="multi-video-select-bar"
                  className="absolute bottom-4 left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-xl px-3.5 py-2.5 rounded-2xl bg-neutral-900/95 border border-emerald-500/60 shadow-2xl backdrop-blur-md flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                    <span className="font-semibold text-neutral-100 truncate">
                      {selectedVideos.length > 0
                        ? `${selectedVideos.length} vídeo${selectedVideos.length > 1 ? 's' : ''} selecionado${selectedVideos.length > 1 ? 's' : ''}`
                        : 'Toque nos vídeos abaixo para selecionar'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleSelectAllVisible}
                      className="px-2.5 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-semibold border border-neutral-700 transition-colors"
                    >
                      Todos Visíveis
                    </button>
                    {selectedVideos.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearSelectedVideos}
                        className="px-2.5 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 font-medium transition-colors"
                      >
                        Limpar
                      </button>
                    )}
                    <button
                      id="btn-save-selected-videos-batch"
                      type="button"
                      disabled={selectedVideos.length === 0}
                      onClick={handleSaveSelectedVideosBatch}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-all ${
                        selectedVideos.length > 0
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg'
                          : 'bg-neutral-800 text-neutral-500 cursor-not-allowed'
                      }`}
                    >
                      <Star className="w-3.5 h-3.5 fill-current" />
                      <span>Salvar ({selectedVideos.length})</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Batch Saved Confirmation Toast */}
              {!isFullscreen && batchSavedNotice && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-2xl flex items-center gap-2">
                  <Check className="w-4 h-4" />
                  <span>{batchSavedNotice}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* DevTools Drawer if enabled */}
      {showDevTools && (
        <div className="h-48 border-t border-neutral-800 bg-neutral-950 p-3 flex flex-col font-mono text-xs text-neutral-300">
          <div className="flex items-center justify-between pb-2 border-b border-neutral-800 text-neutral-400">
            <div className="flex items-center gap-2">
              <Code className="w-3.5 h-3.5 text-blue-400" />
              <span>OmniDevTools Console & Proxy Engine</span>
            </div>
            <button onClick={() => setShowDevTools(false)} className="text-neutral-500 hover:text-neutral-200">✕</button>
          </div>
          <div className="flex-1 overflow-auto p-2 space-y-1 text-[11px]">
            <p className="text-emerald-400">[OmniProxy] Bypass CSP & Frame-Ancestors active: {tab.url}</p>
            <p className="text-blue-400">[AdBlock] Real-time banner interception active.</p>
            <p className="text-neutral-500">[Storage] Persistent snapshot synchronized with Firebase Firestore.</p>
          </div>
        </div>
      )}
    </div>
  );
};


