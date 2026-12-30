import React, { useState, useEffect, useMemo, useRef, useCallback, memo } from 'react';
import {
  X,
  Search,
  Film,
  Star,
  Folder,
  FolderPlus,
  Plus,
  Play,
  Clock,
  Trash2,
  ExternalLink,
  Grid,
  List,
  Download,
  Upload,
  FolderOpen,
  RotateCcw,
  Check,
  Cloud
} from 'lucide-react';
import { LinkBookmark, VideoBookmark, BookmarkFolder, HistoryItem, BrowserTab } from '../types';
import { extractYouTubeId } from '../services/videoService';
import { normalizeBookmarkUrl } from '../services/storageService';
import type { User } from '../firebase';

interface BookmarksModalProps {
  isOpen: boolean;
  initialTab?: 'links' | 'videos';
  linkBookmarks: LinkBookmark[];
  videoBookmarks: VideoBookmark[];
  folders: BookmarkFolder[];
  history?: HistoryItem[];
  tabs?: BrowserTab[];
  closedTabs?: BrowserTab[];
  user?: User | null;
  onClose: () => void;
  onOpenUrl: (url: string) => void;
  onPlayVideo: (video: VideoBookmark) => void;
  onDeleteLinkBookmark: (id: string) => void;
  onDeleteVideoBookmark: (id: string) => void;
  onAddFolder: (name: string, color: string) => void;
  onSaveLinkBookmark: (bookmark: LinkBookmark) => void;
  onSaveLinkBookmarksBatch?: (bookmarks: LinkBookmark[]) => void;
  onSaveVideoBookmark: (bookmark: VideoBookmark) => void;
  onConnectGoogle?: () => Promise<void>;
  onExportBackup?: () => void;
  onImportBackup?: (jsonData: string) => void;
}

const INITIAL_BATCH_SIZE = 24;

// Lightweight GPU-friendly Video Bookmark Card: renders static poster at rest, animates GIF strictly on-demand
const VideoBookmarkCard = memo<{
  video: VideoBookmark;
  viewMode: 'grid' | 'list';
  isGifPreviewing: boolean;
  onRequestGifPreview: (id: string | null) => void;
  onPlayVideo: (video: VideoBookmark) => void;
  onOpenUrl: (url: string) => void;
  onDeleteVideoBookmark: (id: string) => void;
}>(({
  video,
  viewMode,
  isGifPreviewing,
  onRequestGifPreview,
  onPlayVideo,
  onOpenUrl,
  onDeleteVideoBookmark
}) => {
  const [posterFallbackStage, setPosterFallbackStage] = useState<0 | 1 | 2>(0);

  const ytId = useMemo(() => {
    return (
      extractYouTubeId(video.id) ||
      extractYouTubeId(video.url) ||
      extractYouTubeId(video.thumbnailUrl) ||
      extractYouTubeId(video.previewGifUrl)
    );
  }, [video.id, video.url, video.thumbnailUrl, video.previewGifUrl]);

  const staticPosterUrl = useMemo(() => {
    if (ytId) return `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
    if (video.thumbnailUrl && video.thumbnailUrl.trim() && !video.thumbnailUrl.includes('unsplash')) {
      return video.thumbnailUrl.trim();
    }
    return `/api/video-poster?url=${encodeURIComponent(video.url)}&thumb=${encodeURIComponent(video.thumbnailUrl || '')}`;
  }, [ytId, video.thumbnailUrl, video.url]);

  const proxyPosterUrl = useMemo(() => {
    return `/api/video-poster?url=${encodeURIComponent(video.url)}&thumb=${encodeURIComponent(video.thumbnailUrl || '')}`;
  }, [video.url, video.thumbnailUrl]);

  const resolvedGifUrl = useMemo(() => {
    if (ytId) {
      return `/api/video-gif?v=5&id=${ytId}&title=${encodeURIComponent(video.title)}`;
    }
    if (video.previewGifUrl && video.previewGifUrl.startsWith('/api/video-gif') && !video.previewGifUrl.includes('unsplash')) {
      return video.previewGifUrl.includes('v=5')
        ? video.previewGifUrl
        : `${video.previewGifUrl}${video.previewGifUrl.includes('?') ? '&' : '?'}v=5`;
    }
    return `/api/video-gif?v=5&url=${encodeURIComponent(video.url)}&thumb=${encodeURIComponent(video.thumbnailUrl || '')}&title=${encodeURIComponent(video.title)}`;
  }, [video.previewGifUrl, video.url, video.thumbnailUrl, video.title, ytId]);

  const activeImgSrc = isGifPreviewing
    ? resolvedGifUrl
    : posterFallbackStage === 0
      ? staticPosterUrl
      : posterFallbackStage === 1
        ? proxyPosterUrl
        : '';

  const formattedDate = useMemo(() => {
    try {
      return new Date(video.createdAt).toLocaleDateString('pt-BR');
    } catch {
      return '';
    }
  }, [video.createdAt]);

  return (
    <div
      id={`video-bookmark-${video.id}`}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') onRequestGifPreview(video.id);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse' && isGifPreviewing) onRequestGifPreview(null);
      }}
      style={{ contentVisibility: 'auto', containIntrinsicSize: '260px' }}
      className={`group relative bg-neutral-950 border rounded-2xl overflow-hidden shadow-md flex ${
        viewMode === 'list' ? 'flex-row items-stretch' : 'flex-col'
      } ${isGifPreviewing ? 'border-red-500' : 'border-neutral-800 hover:border-neutral-700'}`}
    >
      {/* Video Preview Container */}
      <div
        className={`relative bg-neutral-900 overflow-hidden cursor-pointer select-none shrink-0 ${
          viewMode === 'list' ? 'w-36 sm:w-48 aspect-video' : 'w-full aspect-video'
        }`}
        onClick={() => onPlayVideo(video)}
      >
        {activeImgSrc ? (
          <img
            src={activeImgSrc}
            alt={video.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover"
            onError={() => {
              if (isGifPreviewing) {
                onRequestGifPreview(null);
              } else if (posterFallbackStage === 0 && staticPosterUrl !== proxyPosterUrl) {
                setPosterFallbackStage(1);
              } else {
                setPosterFallbackStage(2);
              }
            }}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-neutral-950">
            <Film className="w-8 h-8 text-neutral-700" />
          </div>
        )}

        {/* Lightweight On-Demand GIF Toggle Badge */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRequestGifPreview(isGifPreviewing ? null : video.id);
          }}
          className={`absolute top-2 left-2 px-2 py-0.5 rounded-full text-white text-[10px] font-bold tracking-wide flex items-center gap-1 shadow border ${
            isGifPreviewing
              ? 'bg-red-600 border-red-400'
              : 'bg-black/75 border-white/15 hover:bg-red-600/90'
          }`}
          title={isGifPreviewing ? 'Pausar preview GIF' : 'Toque para animar GIF'}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${isGifPreviewing ? 'bg-white' : 'bg-red-500'}`} />
          <span>{isGifPreviewing ? 'GIF ATIVO' : 'GIF'}</span>
        </button>

        {/* Video Duration Badge */}
        {video.duration && (
          <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/85 text-neutral-100 text-[10px] font-mono font-medium flex items-center gap-1">
            <Clock className="w-2.5 h-2.5 text-neutral-400" />
            <span>{video.duration}</span>
          </div>
        )}

        {/* Timestamp Resume Tag */}
        {video.timestampSeconds !== undefined && video.timestampSeconds > 0 && (
          <div className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-mono font-medium">
            {Math.floor(video.timestampSeconds / 60)}:{(video.timestampSeconds % 60).toString().padStart(2, '0')}
          </div>
        )}

        {/* Resolution Badge */}
        {video.resolution && (
          <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[9px] font-bold text-amber-400 border border-amber-500/30">
            {video.resolution}
          </div>
        )}

        {/* Play Overlay Button */}
        <div className="absolute inset-0 pointer-events-none flex items-center justify-center opacity-0 group-hover:opacity-90 transition-opacity">
          <div className="w-11 h-11 rounded-full bg-red-600 text-white flex items-center justify-center shadow-lg border border-white/20">
            <Play className="w-5 h-5 fill-white ml-0.5" />
          </div>
        </div>
      </div>

      {/* Video Details & Meta */}
      <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between min-w-0">
        <div>
          <h4
            onClick={() => onPlayVideo(video)}
            className="font-semibold text-xs sm:text-sm text-neutral-100 line-clamp-2 hover:text-red-400 cursor-pointer"
          >
            {video.title}
          </h4>

          <p className="text-[11px] text-neutral-400 mt-1 flex items-center gap-1 truncate">
            <span>Canal:</span>
            <strong className="text-neutral-300 font-medium truncate">{video.channelOrAuthor || 'Vídeo Web'}</strong>
          </p>

          {video.tags && video.tags.length > 0 && viewMode === 'grid' && (
            <div className="flex flex-wrap gap-1 mt-2">
              {video.tags.slice(0, 3).map((tag, idx) => (
                <span key={idx} className="text-[10px] px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-300 border border-neutral-700/60">
                  #{tag}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Bottom Card Actions */}
        <div className="flex items-center justify-between pt-2.5 mt-2.5 border-t border-neutral-800/80">
          <span className="text-[10px] text-neutral-500 font-mono">{formattedDate}</span>

          <div className="flex items-center gap-1">
            <button
              onClick={() => onOpenUrl(video.url)}
              className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-blue-400"
              title="Abrir URL do vídeo em Nova Aba"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onDeleteVideoBookmark(video.id)}
              className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-red-400"
              title="Excluir vídeo dos favoritos"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

const LinkBookmarkCard = memo<{
  link: LinkBookmark;
  onOpenUrl: (url: string) => void;
  onDeleteLinkBookmark: (id: string) => void;
}>(({ link, onOpenUrl, onDeleteLinkBookmark }) => {
  return (
    <div
      id={`link-bookmark-${link.id}`}
      style={{ contentVisibility: 'auto', containIntrinsicSize: '150px' }}
      className="group bg-neutral-950 border border-neutral-800 hover:border-amber-500/40 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between shadow-sm"
    >
      <div>
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 rounded-xl bg-neutral-900 border border-neutral-700 flex items-center justify-center shrink-0 mt-0.5">
            {link.favicon && link.favicon.trim() !== '' ? (
              <img
                src={link.favicon}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-4 h-4 rounded-sm object-contain"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
            ) : (
              <Star className="w-4 h-4 text-amber-400" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h4
              onClick={() => onOpenUrl(link.url)}
              className="font-semibold text-xs sm:text-sm text-neutral-100 hover:text-amber-400 truncate cursor-pointer"
            >
              {link.title}
            </h4>
            <p className="text-[11px] text-neutral-400 truncate font-mono mt-0.5">{link.url}</p>
          </div>
        </div>

        {link.description && (
          <p className="text-xs text-neutral-400 mt-2 line-clamp-2">{link.description}</p>
        )}

        {link.tags && link.tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2.5">
            {link.tags.slice(0, 4).map((tag, idx) => (
              <span key={idx} className="text-[10px] px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-300 border border-neutral-700/60">
                #{tag}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between pt-2.5 mt-2.5 border-t border-neutral-800/80">
        <span className="text-[10px] text-neutral-500">
          {link.visitCount ? `${link.visitCount} visitas` : 'Salvo recente'}
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => onOpenUrl(link.url)}
            className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-blue-400"
            title="Abrir em Nova Aba"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onDeleteLinkBookmark(link.id)}
            className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-red-400"
            title="Excluir link dos favoritos"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
});

export const BookmarksModal: React.FC<BookmarksModalProps> = ({
  isOpen,
  initialTab = 'videos',
  linkBookmarks,
  videoBookmarks,
  folders,
  history = [],
  tabs = [],
  closedTabs = [],
  user = null,
  onClose,
  onOpenUrl,
  onPlayVideo,
  onDeleteLinkBookmark,
  onDeleteVideoBookmark,
  onAddFolder,
  onSaveLinkBookmark,
  onSaveLinkBookmarksBatch,
  onConnectGoogle,
  onExportBackup,
  onImportBackup
}) => {
  const [activeTab, setActiveTab] = useState<'videos' | 'links'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [activeGifVideoId, setActiveGifVideoId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_BATCH_SIZE);

  // Sub-modals
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderColor, setNewFolderColor] = useState('#3b82f6');

  const [showAddLinkModal, setShowAddLinkModal] = useState(false);
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkFolderId, setNewLinkFolderId] = useState('f-pessoal');

  // Recover Links Sub-modal
  const [showRecoverModal, setShowRecoverModal] = useState(false);
  const [selectedRecoveryUrls, setSelectedRecoveryUrls] = useState<Set<string>>(new Set());
  const [isConnectingCloud, setIsConnectingCloud] = useState(false);
  const [recoveryFeedback, setRecoveryFeedback] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      if (initialTab) setActiveTab(initialTab);
      setVisibleCount(INITIAL_BATCH_SIZE);
      setActiveGifVideoId(null);
    }
  }, [initialTab, isOpen]);

  // Reset pagination batch when filter changes
  useEffect(() => {
    setVisibleCount(INITIAL_BATCH_SIZE);
    setActiveGifVideoId(null);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [activeTab, selectedFolderId, searchQuery]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredVideos = useMemo(() => {
    return videoBookmarks.filter((item) => {
      if (selectedFolderId && item.folderId !== selectedFolderId) return false;
      if (!normalizedQuery) return true;
      return (
        item.title.toLowerCase().includes(normalizedQuery) ||
        (item.channelOrAuthor && item.channelOrAuthor.toLowerCase().includes(normalizedQuery)) ||
        (item.tags && item.tags.some(t => t.toLowerCase().includes(normalizedQuery)))
      );
    });
  }, [videoBookmarks, selectedFolderId, normalizedQuery]);

  const filteredLinks = useMemo(() => {
    return linkBookmarks.filter((item) => {
      if (selectedFolderId && item.folderId !== selectedFolderId) return false;
      if (!normalizedQuery) return true;
      return (
        item.title.toLowerCase().includes(normalizedQuery) ||
        item.url.toLowerCase().includes(normalizedQuery) ||
        (item.tags && item.tags.some(t => t.toLowerCase().includes(normalizedQuery)))
      );
    });
  }, [linkBookmarks, selectedFolderId, normalizedQuery]);

  const folderCounts = useMemo(() => {
    const map = new Map<string, number>();
    const list = activeTab === 'videos' ? videoBookmarks : linkBookmarks;
    for (const item of list) {
      if (item.folderId) {
        map.set(item.folderId, (map.get(item.folderId) || 0) + 1);
      }
    }
    return map;
  }, [activeTab, videoBookmarks, linkBookmarks]);

  const totalCurrentFiltered = activeTab === 'videos' ? filteredVideos.length : filteredLinks.length;
  const visibleVideos = useMemo(() => filteredVideos.slice(0, visibleCount), [filteredVideos, visibleCount]);
  const visibleLinks = useMemo(() => filteredLinks.slice(0, visibleCount), [filteredLinks, visibleCount]);

  // Auto-load next batch seamlessly as user scrolls down
  useEffect(() => {
    if (!isOpen) return;
    const sentinel = loadMoreSentinelRef.current;
    const root = scrollContainerRef.current;
    if (!sentinel || !root || visibleCount >= totalCurrentFiltered) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount(prev => Math.min(totalCurrentFiltered, prev + INITIAL_BATCH_SIZE));
        }
      },
      { root, rootMargin: '250px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [isOpen, visibleCount, totalCurrentFiltered]);

  const handleRequestGifPreview = useCallback((id: string | null) => {
    setActiveGifVideoId(id);
  }, []);

  // Build recoverable links from History, Tabs, Closed Tabs & Video Bookmarks not yet in linkBookmarks
  const recoverableCandidates = useMemo(() => {
    const existingSet = new Set(linkBookmarks.map(l => normalizeBookmarkUrl(l.url)));
    const map = new Map<string, { url: string; title: string; source: string; timestamp: number }>();

    const pushCandidate = (url?: string, title?: string, source = 'Histórico', timestamp = 0) => {
      if (!url || !/^https?:\/\//i.test(url)) return;
      if (
        /google\.com\/search\?/i.test(url) ||
        url.includes('/api/proxy') ||
        url.includes('/_xa/ads') ||
        url.includes('crmrc.livejasmin.com') ||
        url.includes('livejasmin.com/pu') ||
        url.includes('ctjdmar.com') ||
        url.includes('trafficjunky') ||
        url.includes('?utm=https://ais-')
      ) return;
      const norm = normalizeBookmarkUrl(url);
      if (!norm || existingSet.has(norm) || map.has(norm)) return;
      let cleanTitle = (title || '').trim();
      if (!cleanTitle || cleanTitle === url) {
        try {
          cleanTitle = new URL(url).hostname.replace(/^www\./, '');
        } catch {
          cleanTitle = url;
        }
      }
      map.set(norm, { url: url.trim(), title: cleanTitle, source, timestamp });
    };

    for (const t of tabs) pushCandidate(t.url, t.title, 'Aba Aberta', t.lastActive || 0);
    for (const t of closedTabs) pushCandidate(t.url, t.title, 'Aba Fechada', t.lastActive || 0);
    for (const h of history) pushCandidate(h.url, h.title, 'Histórico', h.timestamp || 0);
    for (const v of videoBookmarks) {
      pushCandidate(v.url, v.title, 'Vídeo Salvo', v.createdAt || 0);
    }

    return Array.from(map.values()).sort((a, b) => b.timestamp - a.timestamp);
  }, [linkBookmarks, history, tabs, closedTabs, videoBookmarks]);

  if (!isOpen) return null;

  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    onAddFolder(newFolderName.trim(), newFolderColor);
    setNewFolderName('');
    setShowNewFolderModal(false);
  };

  const handleCreateLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLinkUrl.trim()) return;
    let url = newLinkUrl.trim();
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    onSaveLinkBookmark({
      id: `bm-link-${Date.now()}`,
      type: 'link',
      url,
      title: newLinkTitle.trim() || url,
      folderId: newLinkFolderId || 'f-pessoal',
      tags: ['Favorito'],
      createdAt: Date.now(),
      visitCount: 1
    });
    setNewLinkTitle('');
    setNewLinkUrl('');
    setShowAddLinkModal(false);
    setActiveTab('links');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onImportBackup) return;
    try {
      const text = await file.text();
      onImportBackup(text);
    } catch {}
    e.target.value = '';
  };

  return (
    <div
      id="bookmarks-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Cofre de Favoritos"
      className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 md:p-6 bg-black/85"
    >
      <div className="relative w-full max-w-6xl h-[100dvh] sm:h-[90vh] bg-neutral-900 border-0 sm:border sm:border-neutral-700/80 rounded-none sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden text-neutral-100">
        {/* Modal Top Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-neutral-800 bg-neutral-950">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
              <Star className="w-4 h-4 sm:w-5 sm:h-5 fill-amber-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-lg font-bold text-neutral-100 tracking-tight flex items-center gap-2 truncate">
                <span className="truncate">Cofre de Favoritos</span>
                <span className="hidden sm:inline text-xs px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30 font-medium shrink-0">
                  Nuvem & Offline
                </span>
              </h2>
              <p className="text-[11px] sm:text-xs text-neutral-400 truncate">
                {videoBookmarks.length} vídeos • {linkBookmarks.length} links salvos
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onExportBackup && (
              <button
                type="button"
                onClick={onExportBackup}
                className="p-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 hover:text-blue-400"
                title="Exportar Backup JSON dos Favoritos"
              >
                <Download className="w-4 h-4" />
              </button>
            )}
            {onImportBackup && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 hover:text-emerald-400"
                  title="Importar Backup JSON"
                >
                  <Upload className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              id="btn-close-bookmarks-modal"
              onClick={onClose}
              aria-label="Fechar cofre de favoritos"
              className="p-2 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-neutral-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Selector & Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-6 py-2.5 sm:py-3 border-b border-neutral-800 bg-neutral-900">
          {/* Distinct Tabs: Videos vs Links */}
          <div className="flex items-center gap-1.5 p-1 bg-neutral-950 rounded-xl sm:rounded-2xl border border-neutral-800">
            <button
              id="tab-btn-videos"
              onClick={() => setActiveTab('videos')}
              className={`flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-xs font-semibold ${
                activeTab === 'videos'
                  ? 'bg-red-600 text-white shadow'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Film className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Vídeos ({videoBookmarks.length})</span>
            </button>

            <button
              id="tab-btn-links"
              onClick={() => setActiveTab('links')}
              className={`flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-xs font-semibold ${
                activeTab === 'links'
                  ? 'bg-amber-600 text-white shadow'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Star className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Links ({linkBookmarks.length})</span>
            </button>
          </div>

          {/* Search Input */}
          <div className="relative flex-1 min-w-[160px] max-w-md">
            <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-neutral-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeTab === 'videos' ? 'Buscar vídeos...' : 'Buscar links...'}
              className="w-full bg-neutral-950 border border-neutral-700/80 rounded-xl pl-8 pr-3 py-2 text-xs text-neutral-100 placeholder-neutral-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Actions: Recover Links, Add Link, Add Folder, View Mode */}
          <div className="flex items-center gap-1.5">
            {activeTab === 'links' && (
              <button
                type="button"
                id="btn-recover-links"
                onClick={() => {
                  setRecoveryFeedback(null);
                  setSelectedRecoveryUrls(new Set(recoverableCandidates.map(c => c.url)));
                  setShowRecoverModal(true);
                }}
                className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-[11px] sm:text-xs font-medium text-emerald-300 border border-emerald-500/30"
                title="Recuperar links do histórico, abas ou conta Google"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Recuperar ({recoverableCandidates.length})</span>
              </button>
            )}

            <button
              type="button"
              id="btn-quick-add-link"
              onClick={() => setShowAddLinkModal(true)}
              className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 text-xs font-medium text-amber-300 border border-amber-500/30"
              title="Adicionar Novo Link Favorito"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Novo Link</span>
            </button>

            <button
              type="button"
              onClick={() => setShowNewFolderModal(true)}
              className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-medium text-neutral-200 border border-neutral-700"
              title="Criar Nova Pasta"
            >
              <FolderPlus className="w-3.5 h-3.5 text-blue-400" />
              <span className="hidden md:inline">Nova Pasta</span>
            </button>

            <div className="flex items-center p-1 bg-neutral-950 rounded-xl border border-neutral-800">
              <button
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg ${viewMode === 'grid' ? 'bg-neutral-800 text-blue-400' : 'text-neutral-500'}`}
                title="Visualização em Grade"
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg ${viewMode === 'list' ? 'bg-neutral-800 text-blue-400' : 'text-neutral-500'}`}
                title="Visualização em Lista"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Horizontal Folders Strip */}
        <div className="flex md:hidden items-center gap-1.5 px-3 py-2 border-b border-neutral-800 bg-neutral-950/60 overflow-x-auto no-scrollbar shrink-0">
          <button
            onClick={() => setSelectedFolderId(null)}
            className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
              selectedFolderId === null
                ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                : 'bg-neutral-900 text-neutral-400 border-neutral-800'
            }`}
          >
            Todos ({activeTab === 'videos' ? videoBookmarks.length : linkBookmarks.length})
          </button>
          {folders.map((folder) => {
            const count = folderCounts.get(folder.id) || 0;
            const isSelected = selectedFolderId === folder.id;
            return (
              <button
                key={folder.id}
                onClick={() => setSelectedFolderId(folder.id)}
                className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                  isSelected
                    ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                    : 'bg-neutral-900 text-neutral-400 border-neutral-800'
                }`}
              >
                <Folder className="w-3 h-3" style={{ color: folder.color || '#3b82f6' }} />
                <span>{folder.name}</span>
                <span className="text-[10px] opacity-75">({count})</span>
              </button>
            );
          })}
        </div>

        {/* Content Body: Sidebar Folders + Main Items Grid */}
        <div className="flex-1 flex overflow-hidden">
          {/* Desktop Folders Sidebar */}
          <div className="w-60 border-r border-neutral-800 p-4 bg-neutral-950/40 overflow-y-auto hidden md:block">
            <div className="flex items-center justify-between mb-3 text-xs text-neutral-400 font-semibold uppercase tracking-wider">
              <span>Pastas & Categorias</span>
            </div>

            <div className="space-y-1">
              <button
                onClick={() => setSelectedFolderId(null)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium ${
                  selectedFolderId === null
                    ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30 font-semibold'
                    : 'text-neutral-300 hover:bg-neutral-800/60'
                }`}
              >
                <div className="flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-blue-400" />
                  <span>Todos os Favoritos</span>
                </div>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-neutral-800 text-neutral-400">
                  {activeTab === 'videos' ? videoBookmarks.length : linkBookmarks.length}
                </span>
              </button>

              {folders.map((folder) => {
                const isSelected = selectedFolderId === folder.id;
                const count = folderCounts.get(folder.id) || 0;

                return (
                  <button
                    key={folder.id}
                    onClick={() => setSelectedFolderId(folder.id)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium ${
                      isSelected
                        ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30 font-semibold'
                        : 'text-neutral-300 hover:bg-neutral-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Folder className="w-4 h-4 shrink-0" style={{ color: folder.color || '#3b82f6' }} />
                      <span className="truncate">{folder.name}</span>
                    </div>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-neutral-800 text-neutral-400">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Main Area */}
          <div ref={scrollContainerRef} className="flex-1 p-3 sm:p-6 overflow-y-auto bg-neutral-900/50">
            {/* 1. VIDEOS TAB */}
            {activeTab === 'videos' && (
              <div>
                {filteredVideos.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <div className="p-4 rounded-3xl bg-red-500/10 border border-red-500/20 text-red-400 mb-3">
                      <Film className="w-8 h-8" />
                    </div>
                    <h3 className="text-base font-bold text-neutral-200">Nenhum vídeo favoritado encontrado</h3>
                    <p className="text-xs text-neutral-400 max-w-sm mt-1">
                      Navegue em qualquer site com vídeos e clique no botão de favoritar na barra de ferramentas!
                    </p>
                  </div>
                ) : (
                  <>
                    <div className={viewMode === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4' : 'space-y-2.5'}>
                      {visibleVideos.map((video) => (
                        <VideoBookmarkCard
                          key={video.id}
                          video={video}
                          viewMode={viewMode}
                          isGifPreviewing={activeGifVideoId === video.id}
                          onRequestGifPreview={handleRequestGifPreview}
                          onPlayVideo={onPlayVideo}
                          onOpenUrl={onOpenUrl}
                          onDeleteVideoBookmark={onDeleteVideoBookmark}
                        />
                      ))}
                    </div>

                    {visibleCount < filteredVideos.length && (
                      <div ref={loadMoreSentinelRef} className="flex flex-col items-center justify-center py-6 gap-2">
                        <button
                          type="button"
                          onClick={() => setVisibleCount(prev => Math.min(filteredVideos.length, prev + INITIAL_BATCH_SIZE))}
                          className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-neutral-200"
                        >
                          Carregar mais vídeos ({filteredVideos.length - visibleCount} restantes)
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* 2. LINKS TAB */}
            {activeTab === 'links' && (
              <div>
                {onConnectGoogle && !user && (
                  <div className="mb-4 p-3 rounded-2xl bg-neutral-950 border border-blue-500/30 flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 text-xs text-neutral-300 min-w-0">
                        <Cloud className="w-4 h-4 text-blue-400 shrink-0" />
                        <span className="truncate">
                          Tinha links salvos na conta Google? Conecte para sincronizar da nuvem.
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isConnectingCloud}
                        onClick={async () => {
                          setIsConnectingCloud(true);
                          setRecoveryFeedback(null);
                          try {
                            await onConnectGoogle();
                            setRecoveryFeedback('Conta Google conectada! Links sincronizados da nuvem.');
                          } catch (err: any) {
                            setRecoveryFeedback(
                              err?.code === 'auth/popup-blocked'
                                ? 'Popup bloqueado pelo navegador. Permita popups e tente novamente.'
                                : 'Não foi possível conectar agora.'
                            );
                          } finally {
                            setIsConnectingCloud(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shrink-0"
                      >
                        {isConnectingCloud ? 'Conectando...' : 'Conectar Google'}
                      </button>
                    </div>
                    {recoveryFeedback && !showRecoverModal && (
                      <div className="px-3 py-1.5 rounded-xl bg-blue-500/10 border border-blue-500/25 text-xs text-blue-300">
                        {recoveryFeedback}
                      </div>
                    )}
                  </div>
                )}

                {filteredLinks.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <div className="p-4 rounded-3xl bg-amber-500/10 border border-amber-500/20 text-amber-400 mb-3">
                      <Star className="w-8 h-8" />
                    </div>
                    <h3 className="text-base font-bold text-neutral-200">Nenhum link favoritado encontrado</h3>
                    <p className="text-xs text-neutral-400 max-w-sm mt-1">
                      Clique na estrela amarela na barra de endereços ou em "+ Novo Link" para salvar links favoritos.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className={viewMode === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4' : 'space-y-2.5'}>
                      {visibleLinks.map((link) => (
                        <LinkBookmarkCard
                          key={link.id}
                          link={link}
                          onOpenUrl={onOpenUrl}
                          onDeleteLinkBookmark={onDeleteLinkBookmark}
                        />
                      ))}
                    </div>

                    {visibleCount < filteredLinks.length && (
                      <div ref={loadMoreSentinelRef} className="flex flex-col items-center justify-center py-6 gap-2">
                        <button
                          type="button"
                          onClick={() => setVisibleCount(prev => Math.min(filteredLinks.length, prev + INITIAL_BATCH_SIZE))}
                          className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-neutral-200"
                        >
                          Carregar mais links ({filteredLinks.length - visibleCount} restantes)
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Create New Folder Modal Sub-dialog */}
        {showNewFolderModal && (
          <div className="absolute inset-0 bg-black/75 flex items-center justify-center p-4 z-50">
            <form
              onSubmit={handleCreateFolder}
              className="bg-neutral-900 border border-neutral-700 p-6 rounded-3xl max-w-sm w-full shadow-2xl text-neutral-100"
            >
              <h3 className="font-bold text-sm mb-3 flex items-center gap-2">
                <FolderPlus className="w-4 h-4 text-blue-400" />
                <span>Nova Pasta de Favoritos</span>
              </h3>

              <div className="space-y-3 mb-5">
                <div>
                  <label className="text-xs text-neutral-400 block mb-1">Nome da Pasta</label>
                  <input
                    type="text"
                    required
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Ex: Tutoriais de Programação"
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-2 text-xs text-neutral-100 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-neutral-400 block mb-1">Cor de Destaque</label>
                  <div className="flex items-center gap-2">
                    {['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewFolderColor(c)}
                        className={`w-6 h-6 rounded-full border-2 ${newFolderColor === c ? 'scale-125 border-white' : 'border-transparent'}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewFolderModal(false)}
                  className="px-4 py-2 rounded-xl text-xs text-neutral-400 hover:bg-neutral-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-md"
                >
                  Criar Pasta
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Quick Add Link Sub-dialog */}
        {showAddLinkModal && (
          <div className="absolute inset-0 bg-black/75 flex items-center justify-center p-4 z-50">
            <form
              onSubmit={handleCreateLink}
              className="bg-neutral-900 border border-neutral-700 p-6 rounded-3xl max-w-sm w-full shadow-2xl text-neutral-100"
            >
              <h3 className="font-bold text-sm mb-3 flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-400" />
                <span>Adicionar Novo Link Favorito</span>
              </h3>

              <div className="space-y-3 mb-5">
                <div>
                  <label className="text-xs text-neutral-400 block mb-1">Endereço URL</label>
                  <input
                    type="text"
                    required
                    value={newLinkUrl}
                    onChange={(e) => setNewLinkUrl(e.target.value)}
                    placeholder="https://exemplo.com"
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-2 text-xs text-neutral-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-neutral-400 block mb-1">Título (opcional)</label>
                  <input
                    type="text"
                    value={newLinkTitle}
                    onChange={(e) => setNewLinkTitle(e.target.value)}
                    placeholder="Nome do site"
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-2 text-xs text-neutral-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-neutral-400 block mb-1">Pasta</label>
                  <select
                    value={newLinkFolderId}
                    onChange={(e) => setNewLinkFolderId(e.target.value)}
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-2 text-xs text-neutral-100 focus:outline-none focus:border-amber-500"
                  >
                    {folders.map(f => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddLinkModal(false)}
                  className="px-4 py-2 rounded-xl text-xs text-neutral-400 hover:bg-neutral-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white shadow-md"
                >
                  Salvar Link
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Recover Links Sub-dialog */}
        {showRecoverModal && (
          <div className="absolute inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
            <div className="bg-neutral-900 border border-neutral-700 p-5 rounded-3xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl text-neutral-100">
              <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
                <div className="flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-emerald-400" />
                  <h3 className="font-bold text-sm">Recuperar Links (Histórico, Abas & Nuvem)</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRecoverModal(false)}
                  className="p-1.5 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {onConnectGoogle && (
                <div className="mt-3 p-3 rounded-2xl bg-neutral-950 border border-neutral-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-neutral-300">
                    <Cloud className="w-4 h-4 text-blue-400 shrink-0" />
                    <span>
                      {user
                        ? `Conectado como ${user.email || user.displayName} (sincronização ativa)`
                        : 'Conecte sua conta Google para puxar links salvos na nuvem'}
                    </span>
                  </div>
                  {!user && (
                    <button
                      type="button"
                      disabled={isConnectingCloud}
                      onClick={async () => {
                        setIsConnectingCloud(true);
                        try {
                          await onConnectGoogle();
                          setRecoveryFeedback('Conta conectada! Links da nuvem sincronizados automaticamente.');
                        } catch (err: any) {
                          setRecoveryFeedback(
                            err?.code === 'auth/popup-blocked'
                              ? 'Popup bloqueado pelo navegador. Permita popups e tente novamente.'
                              : 'Não foi possível conectar agora.'
                          );
                        } finally {
                          setIsConnectingCloud(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
                    >
                      {isConnectingCloud ? 'Conectando...' : 'Conectar Conta Google'}
                    </button>
                  )}
                </div>
              )}

              {recoveryFeedback && (
                <div className="mt-2 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">
                  {recoveryFeedback}
                </div>
              )}

              <div className="mt-3 flex items-center justify-between text-xs text-neutral-400">
                <span>{recoverableCandidates.length} links encontrados fora dos favoritos atuais</span>
                {recoverableCandidates.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRecoveryUrls(new Set(recoverableCandidates.map(c => c.url)))}
                      className="text-blue-400 hover:underline"
                    >
                      Selecionar todos
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedRecoveryUrls(new Set())}
                      className="text-neutral-400 hover:underline"
                    >
                      Limpar
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-2 flex-1 overflow-y-auto space-y-1.5 pr-1">
                {recoverableCandidates.length === 0 ? (
                  <div className="py-10 text-center text-xs text-neutral-500">
                    Nenhum link extra encontrado no histórico local, abas ou vídeos salvos. Se você tinha links salvos em outra conta Google, conecte acima ou importe um backup JSON.
                  </div>
                ) : (
                  recoverableCandidates.map((cand) => {
                    const checked = selectedRecoveryUrls.has(cand.url);
                    return (
                      <label
                        key={cand.url}
                        className={`flex items-center gap-3 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                          checked
                            ? 'bg-emerald-600/10 border-emerald-500/40'
                            : 'bg-neutral-950 border-neutral-800 hover:border-neutral-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedRecoveryUrls(prev => {
                              const next = new Set(prev);
                              if (next.has(cand.url)) next.delete(cand.url);
                              else next.add(cand.url);
                              return next;
                            });
                          }}
                          className="accent-emerald-500 w-4 h-4 shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-semibold text-neutral-100 truncate">{cand.title}</div>
                          <div className="text-[11px] font-mono text-neutral-400 truncate">{cand.url}</div>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-300 shrink-0">
                          {cand.source}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              <div className="pt-3 mt-3 border-t border-neutral-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRecoverModal(false)}
                  className="px-4 py-2 rounded-xl text-xs text-neutral-400 hover:bg-neutral-800"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  disabled={selectedRecoveryUrls.size === 0}
                  onClick={() => {
                    const chosen = recoverableCandidates.filter(c => selectedRecoveryUrls.has(c.url));
                    const now = Date.now();
                    const newBookmarks: LinkBookmark[] = chosen.map((c, idx) => ({
                      id: `bm-link-rec-${now}-${idx}`,
                      type: 'link',
                      url: c.url,
                      title: c.title,
                      folderId: 'f-pessoal',
                      tags: ['Recuperado', c.source],
                      createdAt: now - idx,
                      visitCount: 1
                    }));
                    if (onSaveLinkBookmarksBatch) {
                      onSaveLinkBookmarksBatch(newBookmarks);
                    } else {
                      newBookmarks.forEach(b => onSaveLinkBookmark(b));
                    }
                    setShowRecoverModal(false);
                  }}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold shadow-md ${
                    selectedRecoveryUrls.size > 0
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-neutral-800 text-neutral-500 cursor-not-allowed'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Importar ({selectedRecoveryUrls.size})</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
