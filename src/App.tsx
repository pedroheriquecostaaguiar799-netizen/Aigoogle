/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { BrowserHeader } from './components/BrowserHeader';
import { Omnibox } from './components/Omnibox';
import { BrowserViewport } from './components/BrowserViewport';
import { BookmarksModal } from './components/BookmarksModal';
import { HistoryModal } from './components/HistoryModal';
import { FeaturesDrawer } from './components/FeaturesDrawer';
import { SettingsModal } from './components/SettingsModal';
import { TabGridModal } from './components/TabGridModal';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { SplitView } from './components/SplitView';
import { 
  BrowserTab, 
  LinkBookmark, 
  VideoBookmark, 
  BookmarkFolder, 
  HistoryItem, 
  SpeedDialShortcut, 
  BrowserSettings, 
  AdBlockStats,
  TabGroup
} from './types';
import {
  StorageService,
  mergeLinkBookmarks,
  mergeVideoBookmarks,
  mergeFolders,
  normalizeBookmarkUrl
} from './services/storageService';
import { detectVideoMetadata, extractYouTubeId } from './services/videoService';
import { auth, googleProvider, signInWithPopup, onAuthStateChanged, type User } from './firebase';

const storage = StorageService.getInstance();
const initialData = storage.loadInitialData();

export default function App() {
  // Authentication
  const [user, setUser] = useState<User | null>(null);

  // Tabs state
  const [tabs, setTabs] = useState<BrowserTab[]>(initialData.tabs);
  const [activeTabId, setActiveTabId] = useState<string>(initialData.activeTabId);
  const [closedTabs, setClosedTabs] = useState<BrowserTab[]>(initialData.closedTabs || []);
  const [tabGroups] = useState<TabGroup[]>(initialData.tabGroups);

  // Bookmarks & Folders
  const [linkBookmarks, setLinkBookmarks] = useState<LinkBookmark[]>(initialData.linkBookmarks);
  const [videoBookmarks, setVideoBookmarks] = useState<VideoBookmark[]>(initialData.videoBookmarks);
  const [bookmarkFolders, setBookmarkFolders] = useState<BookmarkFolder[]>(initialData.bookmarkFolders);
  const [deletedLinkIds, setDeletedLinkIds] = useState<string[]>(initialData.deletedLinkIds || []);
  const [deletedVideoIds, setDeletedVideoIds] = useState<string[]>(initialData.deletedVideoIds || []);
  const [notes] = useState(initialData.notes || []);
  const [downloads] = useState(initialData.downloads || []);

  // History & Speed Dial
  const [history, setHistory] = useState<HistoryItem[]>(initialData.history);
  const [speedDials, setSpeedDials] = useState<SpeedDialShortcut[]>(initialData.speedDials);

  // Browser Settings & AdBlock
  const [settings, setSettings] = useState<BrowserSettings>(initialData.settings);
  const [adStats, setAdStats] = useState<AdBlockStats>(initialData.adStats);

  // UI Modes
  const [isPrivateMode, setIsPrivateMode] = useState<boolean>(initialData.settings.enablePrivateMode || false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const enteredNativeAppFsRef = React.useRef<boolean>(false);
  const hasUserNavigatedRef = React.useRef<boolean>(false);
  const healedAttemptedRef = React.useRef<Set<string>>(new Set());
  const [isSplitView, setIsSplitView] = useState<boolean>(false);
  const [isReaderMode, setIsReaderMode] = useState<boolean>(false);

  // Modals
  const [showBookmarksModal, setShowBookmarksModal] = useState<boolean>(false);
  const [bookmarksModalTab, setBookmarksModalTab] = useState<'links' | 'videos'>('videos');
  const [showHistoryModal, setShowHistoryModal] = useState<boolean>(false);
  const [showFeaturesDrawer, setShowFeaturesDrawer] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [showTabGridModal, setShowTabGridModal] = useState<boolean>(false);
  const [activeVideoForPlayer, setActiveVideoForPlayer] = useState<VideoBookmark | null>(null);
  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [hydratedUserKey, setHydratedUserKey] = useState<string | null>(null);

  // Active Tab calculation
  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0] || {
    id: 'tab-1',
    url: 'about:home',
    title: 'Nova Guia',
    historyStack: ['about:home'],
    historyIndex: 0,
    lastActive: Date.now()
  };

  // Secondary tab for split screen view
  const secondaryTab = tabs.find((t) => t.id !== activeTabId) || activeTab;

  // Non-destructive Multi-Tier Hydration helper (merges local, server, guest cloud & user cloud)
  const applyMergedRemoteSync = useCallback((
    serverData: any,
    cloudData: any,
    guestCloudData: any
  ) => {
    const mergedDeletedLinks = new Set<string>([
      ...(serverData?.deletedLinkIds || []),
      ...(cloudData?.deletedLinkIds || []),
      ...(guestCloudData?.deletedLinkIds || [])
    ]);
    const mergedDeletedVideos = new Set<string>([
      ...(serverData?.deletedVideoIds || []),
      ...(cloudData?.deletedVideoIds || []),
      ...(guestCloudData?.deletedVideoIds || [])
    ]);

    setDeletedLinkIds(prev => {
      const combined = new Set<string>([...prev, ...mergedDeletedLinks]);
      return Array.from(combined).slice(-500);
    });
    setDeletedVideoIds(prev => {
      const combined = new Set<string>([...prev, ...mergedDeletedVideos]);
      return Array.from(combined).slice(-500);
    });

    setLinkBookmarks(prev => mergeLinkBookmarks(
      [prev, cloudData?.linkBookmarks, guestCloudData?.linkBookmarks, serverData?.linkBookmarks],
      mergedDeletedLinks
    ));

    setVideoBookmarks(prev => mergeVideoBookmarks(
      [prev, cloudData?.videoBookmarks, guestCloudData?.videoBookmarks, serverData?.videoBookmarks],
      mergedDeletedVideos
    ));

    setBookmarkFolders(prev => mergeFolders(
      [prev, cloudData?.bookmarkFolders, guestCloudData?.bookmarkFolders, serverData?.bookmarkFolders]
    ));

    const preferredRemote = cloudData || serverData || guestCloudData;
    if (preferredRemote && !hasUserNavigatedRef.current) {
      if (Array.isArray(preferredRemote.tabs) && preferredRemote.tabs.length > 0) {
        setTabs(preferredRemote.tabs);
      }
      if (preferredRemote.activeTabId) {
        setActiveTabId(preferredRemote.activeTabId);
      }
      if (Array.isArray(preferredRemote.history) && preferredRemote.history.length > 0) {
        setHistory(preferredRemote.history);
      }
      if (Array.isArray(preferredRemote.speedDials) && preferredRemote.speedDials.length > 0) {
        setSpeedDials(preferredRemote.speedDials);
      }
      if (preferredRemote.settings) {
        setSettings(prev => ({ ...prev, ...preferredRemote.settings }));
      }
    }
  }, []);

  // Hydrate data from Server Storage and Cloud Firestore on launch & auth changes
  useEffect(() => {
    let isCancelled = false;
    const targetKey = user?.uid || 'guest';
    async function hydrate() {
      try {
        const { serverData, cloudData, guestCloudData } = await storage.syncFromServerAndCloud(user?.uid);
        if (isCancelled) return;
        applyMergedRemoteSync(serverData, cloudData, guestCloudData);
      } catch (err) {
        console.warn('Hydration sync warning:', err);
      } finally {
        if (!isCancelled) {
          setIsHydrated(true);
          setHydratedUserKey(targetKey);
        }
      }
    }
    hydrate();
    return () => { isCancelled = true; };
  }, [user, applyMergedRemoteSync]);

  // Listen to Auth changes (triggers hydration merge via [user] above without blind overwrites)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
    });
    return () => unsubscribe();
  }, []);

  // Flush pending saves before tab closes or hides on mobile
  useEffect(() => {
    const handleFlush = () => storage.flushPendingSaves();
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') storage.flushPendingSaves();
    };
    window.addEventListener('pagehide', handleFlush);
    window.addEventListener('beforeunload', handleFlush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', handleFlush);
      window.removeEventListener('beforeunload', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Pause background tab videos/audio so keeping all tabs alive stays butter-smooth
  useEffect(() => {
    try {
      const hiddenPanels = document.querySelectorAll<HTMLElement>('[data-omni-tab-panel="true"][aria-hidden="true"]');
      hiddenPanels.forEach((panel) => {
        panel.querySelectorAll<HTMLMediaElement>('video, audio').forEach((media) => {
          if (!media.paused && document.pictureInPictureElement !== media) {
            try { media.pause(); } catch {}
          }
        });
      });
    } catch {}
  }, [activeTabId]);

  // Automatic Persistent Auto-Save on state changes (runs only after hydration completes for the active user/guest)
  useEffect(() => {
    const activeKey = user?.uid || 'guest';
    if (!isHydrated || hydratedUserKey !== activeKey) return;

    storage.saveAllData({
      tabs,
      activeTabId,
      linkBookmarks,
      videoBookmarks,
      bookmarkFolders,
      history,
      speedDials,
      settings,
      tabGroups,
      adStats,
      notes,
      downloads,
      closedTabs,
      deletedLinkIds,
      deletedVideoIds
    });
  }, [isHydrated, hydratedUserKey, user?.uid, tabs, activeTabId, linkBookmarks, videoBookmarks, bookmarkFolders, history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs, deletedLinkIds, deletedVideoIds]);

  // Auto-heal video bookmarks with missing thumbnails (probe each bookmark at most once per session)
  useEffect(() => {
    if (!isHydrated || videoBookmarks.length === 0) return;
    const needHeal = videoBookmarks.filter(
      v => (!v.thumbnailUrl || v.thumbnailUrl.trim() === '') && !healedAttemptedRef.current.has(v.id)
    );
    if (needHeal.length === 0) return;

    const batch = needHeal.slice(0, 5);
    batch.forEach(b => healedAttemptedRef.current.add(b.id));

    let isMounted = true;
    Promise.allSettled(
      batch.map(async (bm) => {
        try {
          const res = await fetch(`/api/extract-video-info?url=${encodeURIComponent(bm.url)}`);
          if (!res.ok) return null;
          const info = await res.json();
          if (info.success && info.thumbnailUrl) {
            return { id: bm.id, thumb: info.thumbnailUrl, duration: info.duration, frames: info.previewFrames };
          }
        } catch {}
        return null;
      })
    ).then((results) => {
      if (!isMounted) return;
      const healedMap = new Map<string, { thumb: string; duration?: string; frames?: string[] }>();
      results.forEach(r => {
        if (r.status === 'fulfilled' && r.value) {
          healedMap.set(r.value.id, { thumb: r.value.thumb, duration: r.value.duration, frames: r.value.frames });
        }
      });
      if (healedMap.size > 0) {
        setVideoBookmarks(prev => prev.map(v => {
          const h = healedMap.get(v.id);
          if (h) {
            return {
              ...v,
              thumbnailUrl: h.thumb,
              duration: h.duration || v.duration,
              previewGifUrl: `/api/video-gif?url=${encodeURIComponent(v.url)}&thumb=${encodeURIComponent(h.thumb)}&title=${encodeURIComponent(v.title)}`,
              previewFrames: h.frames || [h.thumb]
            };
          }
          return v;
        }));
      }
    });

    return () => { isMounted = false; };
  }, [isHydrated, videoBookmarks]);

  // Keyboard Shortcuts Handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl/Cmd + T: New Tab
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't' && !e.shiftKey) {
        e.preventDefault();
        handleNewTab();
      }
      // Ctrl/Cmd + W: Close Tab
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        handleCloseTab(activeTabId);
      }
      // Ctrl/Cmd + Shift + T: Undo Close Tab
      else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        handleRestoreClosedTab();
      }
      // Ctrl/Cmd + H: History
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setShowHistoryModal(true);
      }
      // Ctrl/Cmd + B: Bookmarks
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setShowBookmarksModal(true);
      }
      // F11: Toggle Fullscreen
      else if (e.key === 'F11') {
        e.preventDefault();
        handleToggleFullscreen();
      }
      // Escape: Exit Fullscreen
      else if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        enteredNativeAppFsRef.current = false;
        try {
          const doc = document as any;
          if (doc.fullscreenElement && doc.exitFullscreen) doc.exitFullscreen().catch(() => {});
          else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) doc.webkitExitFullscreen();
        } catch {}
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [tabs, activeTabId, closedTabs, isFullscreen]);

  // Tab operations
  const handleSelectTab = useCallback((tabId: string) => {
    setActiveTabId(tabId);
    setTabs(prev => prev.map(t => t.id === tabId ? { ...t, lastActive: Date.now() } : t));
  }, []);

  const handleNewTab = useCallback((url = 'about:home', title = 'Nova Guia') => {
    const newTabId = `tab-${Date.now()}`;
    const newTab: BrowserTab = {
      id: newTabId,
      url,
      title,
      favicon: url === 'about:home' ? 'https://www.google.com/favicon.ico' : undefined,
      isLoading: false,
      canGoBack: false,
      canGoForward: false,
      historyStack: [url],
      historyIndex: 0,
      lastActive: Date.now(),
      customZoom: 100
    };
    setTabs(prev => [...prev, newTab]);
    setActiveTabId(newTabId);
  }, []);

  const handleCloseTab = useCallback((tabId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setTabs(prev => {
      if (prev.length <= 1) {
        // Keep at least 1 tab open
        return [{
          id: `tab-${Date.now()}`,
          url: 'about:home',
          title: 'Nova Guia',
          historyStack: ['about:home'],
          historyIndex: 0,
          lastActive: Date.now()
        }];
      }

      const closingTab = prev.find(t => t.id === tabId);
      if (closingTab) {
        setClosedTabs(closed => [closingTab, ...closed].slice(0, 20));
      }

      const filtered = prev.filter(t => t.id !== tabId);
      if (tabId === activeTabId) {
        const nextActive = filtered[filtered.length - 1]?.id || filtered[0]?.id;
        setActiveTabId(nextActive);
      }
      return filtered;
    });
  }, [activeTabId]);

  const handleRestoreClosedTab = useCallback(() => {
    if (closedTabs.length === 0) return;
    const [lastClosed, ...remaining] = closedTabs;
    setTabs(prev => [...prev, lastClosed]);
    setActiveTabId(lastClosed.id);
    setClosedTabs(remaining);
  }, [closedTabs]);

  const handleTogglePinTab = useCallback((tabId: string) => {
    setTabs(prev => prev.map(t => t.id === tabId ? { ...t, isPinned: !t.isPinned } : t));
  }, []);

  const handleToggleMuteTab = useCallback((tabId: string) => {
    setTabs(prev => prev.map(t => t.id === tabId ? { ...t, isMuted: !t.isMuted } : t));
  }, []);

  // Navigation handlers
  const handleNavigate = useCallback((targetUrl: string, tabId = activeTabId) => {
    hasUserNavigatedRef.current = true;
    setTabs(prev => prev.map(t => {
      if (t.id !== tabId) return t;

      const currentIdx = t.historyIndex || 0;
      const baseStack = (t.historyStack || []).slice(0, currentIdx + 1);
      const lastUrl = baseStack[baseStack.length - 1];
      const newStack = lastUrl === targetUrl ? baseStack : [...baseStack, targetUrl];
      
      // Determine readable title
      let title = targetUrl;
      if (targetUrl === 'about:home') title = 'Nova Guia';
      else if (targetUrl.includes('google.com/search')) {
        try {
          const q = new URL(targetUrl).searchParams.get('q');
          title = q ? `${q} - Pesquisa Google` : 'Pesquisa Google';
        } catch {
          title = 'Pesquisa Google';
        }
      } else if (targetUrl.includes('youtube.com')) {
        title = 'YouTube Vídeo';
      }

      return {
        ...t,
        url: targetUrl,
        title,
        historyStack: newStack,
        historyIndex: newStack.length - 1,
        canGoBack: newStack.length > 1,
        canGoForward: false,
        isLoading: false
      };
    }));

    // Record in History if not private mode
    if (!isPrivateMode && targetUrl !== 'about:home') {
      let category: HistoryItem['category'] = 'general';
      let searchQuery: string | undefined = undefined;

      if (targetUrl.includes('google.com/search')) {
        category = 'search';
        try {
          searchQuery = new URL(targetUrl).searchParams.get('q') || undefined;
        } catch {}
      } else if (targetUrl.includes('youtube.com') || targetUrl.includes('youtu.be') || targetUrl.includes('vimeo.com')) {
        category = 'video';
      } else if (targetUrl.includes('developer.mozilla.org') || targetUrl.includes('github.com')) {
        category = 'dev';
      }

      const newHistItem: HistoryItem = {
        id: `hist-${Date.now()}`,
        url: targetUrl,
        title: targetUrl.includes('google.com/search') && searchQuery ? `${searchQuery} - Pesquisa Google` : targetUrl,
        timestamp: Date.now(),
        category,
        searchQuery
      };

      setHistory(prev => [newHistItem, ...prev].slice(0, 500));
    }
  }, [activeTabId, isPrivateMode]);

  const handleGoBack = useCallback(() => {
    setTabs(prev => prev.map(t => {
      if (t.id !== activeTabId || !t.historyStack || (t.historyIndex || 0) <= 0) return t;
      const nextIndex = (t.historyIndex || 0) - 1;
      const url = t.historyStack[nextIndex];
      return {
        ...t,
        url,
        historyIndex: nextIndex,
        canGoBack: nextIndex > 0,
        canGoForward: true
      };
    }));
  }, [activeTabId]);

  const handleGoForward = useCallback(() => {
    setTabs(prev => prev.map(t => {
      if (t.id !== activeTabId || !t.historyStack || (t.historyIndex || 0) >= t.historyStack.length - 1) return t;
      const nextIndex = (t.historyIndex || 0) + 1;
      const url = t.historyStack[nextIndex];
      return {
        ...t,
        url,
        historyIndex: nextIndex,
        canGoBack: true,
        canGoForward: nextIndex < t.historyStack.length - 1
      };
    }));
  }, [activeTabId]);

  const handleReload = useCallback(() => {
    setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, isLoading: true } : t));
    setTimeout(() => {
      setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, isLoading: false } : t));
    }, 600);
  }, [activeTabId]);

  // Bookmarking Handlers: Link vs Video
  const isCurrentUrlLinkBookmarked = useMemo(() => {
    const normActive = normalizeBookmarkUrl(activeTab.url);
    return linkBookmarks.some(b => normalizeBookmarkUrl(b.url) === normActive);
  }, [linkBookmarks, activeTab.url]);

  const isCurrentUrlVideoBookmarked = useMemo(() => {
    const normActive = normalizeBookmarkUrl(activeTab.url);
    return videoBookmarks.some(v => normalizeBookmarkUrl(v.url) === normActive);
  }, [videoBookmarks, activeTab.url]);

  const isVideoPage = useMemo(() => {
    return !!detectVideoMetadata(activeTab.url, activeTab.title);
  }, [activeTab.url, activeTab.title]);

  const handleBookmarkCurrentLink = useCallback((url = activeTab.url, title = activeTab.title) => {
    if (!url || url === 'about:home') return;
    const normTarget = normalizeBookmarkUrl(url);
    const existing = linkBookmarks.find(l => normalizeBookmarkUrl(l.url) === normTarget);

    if (existing) {
      const nextDeleted = Array.from(new Set([...deletedLinkIds, existing.id, normTarget])).slice(-500);
      const nextLinks = linkBookmarks.filter(l => normalizeBookmarkUrl(l.url) !== normTarget);
      setDeletedLinkIds(nextDeleted);
      setLinkBookmarks(nextLinks);
      storage.saveAllData({
        tabs, activeTabId, linkBookmarks: nextLinks, videoBookmarks, bookmarkFolders,
        history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs,
        deletedLinkIds: nextDeleted, deletedVideoIds
      }, { immediate: true });
    } else {
      const newLink: LinkBookmark = {
        id: `bm-link-${Date.now()}`,
        type: 'link',
        url,
        title: title || url,
        folderId: 'f-pessoal',
        tags: ['Geral'],
        createdAt: Date.now(),
        visitCount: 1
      };
      const nextDeleted = deletedLinkIds.filter(d => d !== normTarget && d !== newLink.id);
      const nextLinks = [newLink, ...linkBookmarks];
      setDeletedLinkIds(nextDeleted);
      setLinkBookmarks(nextLinks);
      storage.saveAllData({
        tabs, activeTabId, linkBookmarks: nextLinks, videoBookmarks, bookmarkFolders,
        history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs,
        deletedLinkIds: nextDeleted, deletedVideoIds
      }, { immediate: true });
    }
  }, [activeTab.url, activeTab.title, linkBookmarks, deletedLinkIds, deletedVideoIds, tabs, activeTabId, videoBookmarks, bookmarkFolders, history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs]);

  const handleBookmarkCurrentVideo = useCallback((customMeta?: any, timestampSeconds = 0) => {
    const targetUrl = customMeta?.url || activeTab.url;
    const normTarget = normalizeBookmarkUrl(targetUrl);
    const meta = customMeta || detectVideoMetadata(targetUrl, activeTab.title);

    if (isCurrentUrlVideoBookmarked && !customMeta) {
      const existing = videoBookmarks.find(v => normalizeBookmarkUrl(v.url) === normTarget);
      const nextDeleted = existing
        ? Array.from(new Set([...deletedVideoIds, existing.id, normTarget])).slice(-500)
        : deletedVideoIds;
      setDeletedVideoIds(nextDeleted);
      setVideoBookmarks(prev => {
        const next = prev.filter(v => normalizeBookmarkUrl(v.url) !== normTarget);
        storage.saveAllData({
          tabs, activeTabId, linkBookmarks, videoBookmarks: next, bookmarkFolders,
          history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs,
          deletedLinkIds, deletedVideoIds: nextDeleted
        }, { immediate: true });
        return next;
      });
      return;
    }

    const targetTitle = customMeta?.title || meta?.title || activeTab.title || 'Vídeo Salvo';
    const targetAuthor = customMeta?.channelOrAuthor || meta?.channelOrAuthor || 'Canal de Vídeo';
    const targetDuration = customMeta?.duration || meta?.duration || '10:00';
    const targetResolution = customMeta?.resolution || meta?.resolution || '1080p';

    const ytId = extractYouTubeId(customMeta?.id) ||
                 extractYouTubeId(customMeta?.url) ||
                 extractYouTubeId(meta?.id) ||
                 extractYouTubeId(targetUrl) ||
                 extractYouTubeId(customMeta?.thumbnailUrl);

    let targetThumb = customMeta?.thumbnailUrl || meta?.thumbnailUrl || '';
    if (targetThumb.includes('unsplash') || (targetThumb.startsWith('data:') && targetThumb.length > 16384)) {
      targetThumb = '';
    }
    let targetGif = customMeta?.previewGifUrl || meta?.previewGifUrl || '';
    let targetFrames = customMeta?.previewFrames || meta?.previewFrames || [];

    if (ytId) {
      targetThumb = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
      targetGif = `/api/video-gif?id=${ytId}&thumb=${encodeURIComponent(targetThumb)}&title=${encodeURIComponent(targetTitle)}`;
      targetFrames = [
        `https://img.youtube.com/vi/${ytId}/hq1.jpg`,
        `https://img.youtube.com/vi/${ytId}/hq2.jpg`,
        `https://img.youtube.com/vi/${ytId}/hq3.jpg`,
        `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`
      ];
    } else {
      targetGif = `/api/video-gif?url=${encodeURIComponent(targetUrl)}&thumb=${encodeURIComponent(targetThumb)}&title=${encodeURIComponent(targetTitle)}`;
      targetFrames = targetThumb ? [targetThumb] : [];
    }

    const newVideo: VideoBookmark = {
      id: `bm-video-${Date.now()}`,
      type: 'video',
      url: targetUrl,
      title: targetTitle,
      channelOrAuthor: targetAuthor,
      duration: targetDuration,
      resolution: targetResolution,
      thumbnailUrl: targetThumb,
      previewGifUrl: targetGif,
      previewFrames: targetFrames,
      folderId: 'f-videos',
      tags: ['Vídeo', 'Favorito'],
      timestampSeconds,
      createdAt: Date.now(),
      watchedCount: 1,
      isFavorite: true
    };

    const nextDeletedVideos = deletedVideoIds.filter(d => d !== normTarget && d !== newVideo.id);
    setDeletedVideoIds(nextDeletedVideos);

    if (!ytId && (!targetThumb || targetThumb === '')) {
      fetch(`/api/extract-video-info?url=${encodeURIComponent(targetUrl)}`)
        .then(r => r.json())
        .then(info => {
          if (info.success && info.isVideo && info.thumbnailUrl) {
            setVideoBookmarks(currentList => {
              const updatedList = currentList.map(v => {
                if (v.id === newVideo.id) {
                  return {
                    ...v,
                    title: (v.title === 'Vídeo Salvo' && info.title) ? info.title : v.title,
                    thumbnailUrl: info.thumbnailUrl,
                    duration: info.duration || v.duration,
                    previewGifUrl: `/api/video-gif?url=${encodeURIComponent(v.url)}&thumb=${encodeURIComponent(info.thumbnailUrl)}&title=${encodeURIComponent(v.title)}`,
                    previewFrames: info.previewFrames || [info.thumbnailUrl]
                  };
                }
                return v;
              });
              storage.saveAllData({
                tabs, activeTabId, linkBookmarks, videoBookmarks: updatedList, bookmarkFolders,
                history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs,
                deletedLinkIds, deletedVideoIds: nextDeletedVideos
              });
              return updatedList;
            });
          }
        })
        .catch(() => {});
    }

    setVideoBookmarks(prev => {
      const filtered = prev.filter(v => normalizeBookmarkUrl(v.url) !== normTarget && v.id !== newVideo.id);
      const next = [newVideo, ...filtered];
      storage.saveAllData({
        tabs, activeTabId, linkBookmarks, videoBookmarks: next, bookmarkFolders,
        history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs,
        deletedLinkIds, deletedVideoIds: nextDeletedVideos
      }, { immediate: true });
      return next;
    });
  }, [activeTab.url, activeTab.title, isCurrentUrlVideoBookmarked, videoBookmarks, deletedVideoIds, deletedLinkIds, tabs, activeTabId, linkBookmarks, bookmarkFolders, history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs]);

  // Batch save multiple selected videos at once without navigating into them
  const handleBookmarkVideosBatch = useCallback((items: Array<{ url: string; title?: string; thumbnailUrl?: string; duration?: string; channelOrAuthor?: string }>) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const now = Date.now();
    const normSet = new Set<string>();
    const newVideos: VideoBookmark[] = [];

    items.forEach((item, idx) => {
      if (!item?.url) return;
      const normUrl = normalizeBookmarkUrl(item.url);
      if (!normUrl || normSet.has(normUrl)) return;
      normSet.add(normUrl);

      const detected = detectVideoMetadata(item.url, item.title || '');
      const ytId = extractYouTubeId(item.url) || extractYouTubeId(item.thumbnailUrl) || extractYouTubeId(detected?.id);
      const cleanTitle = (item.title || detected?.title || 'Vídeo Salvo').trim();
      let thumb = item.thumbnailUrl || detected?.thumbnailUrl || '';
      if (thumb.includes('unsplash') || (thumb.startsWith('data:') && thumb.length > 16384)) thumb = '';

      if (ytId) {
        thumb = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
      }

      const id = `bm-video-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      newVideos.push({
        id,
        type: 'video',
        url: item.url,
        title: cleanTitle,
        channelOrAuthor: item.channelOrAuthor || detected?.channelOrAuthor || 'Vídeo Web',
        duration: item.duration || detected?.duration || 'HD',
        resolution: '1080p',
        thumbnailUrl: thumb,
        previewGifUrl: ytId
          ? `/api/video-gif?id=${ytId}&thumb=${encodeURIComponent(thumb)}&title=${encodeURIComponent(cleanTitle)}`
          : `/api/video-gif?url=${encodeURIComponent(item.url)}&thumb=${encodeURIComponent(thumb)}&title=${encodeURIComponent(cleanTitle)}`,
        previewFrames: thumb ? [thumb] : [],
        folderId: 'f-videos',
        tags: ['Vídeo', 'Favorito'],
        timestampSeconds: 0,
        createdAt: now - idx,
        watchedCount: 1,
        isFavorite: true
      });
    });

    if (newVideos.length === 0) return;

    const addedNorms = new Set(newVideos.map(v => normalizeBookmarkUrl(v.url)));
    const addedIds = new Set(newVideos.map(v => v.id));
    const nextDeletedVideos = deletedVideoIds.filter(d => !addedNorms.has(d) && !addedIds.has(d));
    setDeletedVideoIds(nextDeletedVideos);

    setVideoBookmarks(prev => {
      const filtered = prev.filter(v => !addedNorms.has(normalizeBookmarkUrl(v.url)));
      const next = [...newVideos, ...filtered];
      storage.saveAllData({
        tabs, activeTabId, linkBookmarks, videoBookmarks: next, bookmarkFolders,
        history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs,
        deletedLinkIds, deletedVideoIds: nextDeletedVideos
      }, { immediate: true });
      return next;
    });

    // Background enrich thumbnails/durations for items lacking thumbnails
    newVideos.filter(v => !v.thumbnailUrl).slice(0, 10).forEach(bm => {
      fetch(`/api/extract-video-info?url=${encodeURIComponent(bm.url)}`)
        .then(r => r.json())
        .then(info => {
          if (info.success && info.thumbnailUrl) {
            setVideoBookmarks(current => current.map(v => {
              if (v.id !== bm.id) return v;
              return {
                ...v,
                title: (v.title === 'Vídeo Salvo' && info.title) ? info.title : v.title,
                thumbnailUrl: info.thumbnailUrl,
                duration: info.duration || v.duration,
                previewGifUrl: `/api/video-gif?url=${encodeURIComponent(v.url)}&thumb=${encodeURIComponent(info.thumbnailUrl)}&title=${encodeURIComponent(v.title)}`,
                previewFrames: info.previewFrames || [info.thumbnailUrl]
              };
            }));
          }
        })
        .catch(() => {});
    });
  }, [deletedVideoIds, deletedLinkIds, tabs, activeTabId, linkBookmarks, bookmarkFolders, history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs]);

  const handleSaveLinkBookmarksBatch = useCallback((newLinks: LinkBookmark[]) => {
    if (!Array.isArray(newLinks) || newLinks.length === 0) return;
    const addedNorms = new Set(newLinks.map(l => normalizeBookmarkUrl(l.url)));
    const addedIds = new Set(newLinks.map(l => l.id));
    const nextDeleted = deletedLinkIds.filter(d => !addedNorms.has(d) && !addedIds.has(d));
    setDeletedLinkIds(nextDeleted);
    setLinkBookmarks(prev => {
      const nextLinks = mergeLinkBookmarks([newLinks, prev], new Set(nextDeleted));
      storage.saveAllData({
        tabs, activeTabId, linkBookmarks: nextLinks, videoBookmarks, bookmarkFolders,
        history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs,
        deletedLinkIds: nextDeleted, deletedVideoIds
      }, { immediate: true });
      return nextLinks;
    });
  }, [deletedLinkIds, deletedVideoIds, tabs, activeTabId, videoBookmarks, bookmarkFolders, history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs]);

  const handleConnectGoogle = useCallback(async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    if (cred.user?.uid) {
      const { serverData, cloudData, guestCloudData } = await storage.syncFromServerAndCloud(cred.user.uid);
      applyMergedRemoteSync(serverData, cloudData, guestCloudData);
      setHydratedUserKey(cred.user.uid);
    }
  }, [applyMergedRemoteSync]);

  // Sync native browser fullscreen exit (e.g., Desktop Esc from native fullscreen)
  useEffect(() => {
    const handleNativeFsChange = () => {
      const doc = document as any;
      const hasNativeFs = !!(
        doc.fullscreenElement ||
        doc.webkitFullscreenElement ||
        doc.mozFullScreenElement ||
        doc.msFullscreenElement
      );
      if (hasNativeFs) {
        enteredNativeAppFsRef.current = true;
        setIsFullscreen(true);
      } else if (enteredNativeAppFsRef.current) {
        enteredNativeAppFsRef.current = false;
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleNativeFsChange);
    document.addEventListener('webkitfullscreenchange', handleNativeFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleNativeFsChange);
      document.removeEventListener('webkitfullscreenchange', handleNativeFsChange);
    };
  }, []);

  // Fullscreen toggle handler: works reliably on BOTH iOS Safari (CSS pure fullscreen) & Desktop Chrome
  const handleToggleFullscreen = useCallback(() => {
    const nextFs = !isFullscreen;
    setIsFullscreen(nextFs);

    try {
      const doc = document as any;
      const docEl = document.documentElement as any;
      const nativeFsEl =
        doc.fullscreenElement ||
        doc.webkitFullscreenElement ||
        doc.mozFullScreenElement ||
        doc.msFullscreenElement;

      if (nextFs) {
        if (!nativeFsEl && docEl) {
          if (typeof docEl.requestFullscreen === 'function') {
            docEl.requestFullscreen()
              .then(() => { enteredNativeAppFsRef.current = true; })
              .catch(() => { enteredNativeAppFsRef.current = false; });
          } else if (typeof docEl.webkitRequestFullscreen === 'function') {
            docEl.webkitRequestFullscreen();
            enteredNativeAppFsRef.current = true;
          } else if (typeof docEl.mozRequestFullScreen === 'function') {
            docEl.mozRequestFullScreen();
            enteredNativeAppFsRef.current = true;
          }
        }
      } else {
        enteredNativeAppFsRef.current = false;
        if (nativeFsEl) {
          if (typeof doc.exitFullscreen === 'function') {
            doc.exitFullscreen().catch(() => {});
          } else if (typeof doc.webkitExitFullscreen === 'function') {
            doc.webkitExitFullscreen();
          } else if (typeof doc.mozCancelFullScreen === 'function') {
            doc.mozCancelFullScreen();
          } else if (typeof doc.msExitFullscreen === 'function') {
            doc.msExitFullscreen();
          }
        }
      }
    } catch {
      // Pure CSS fullscreen remains active cleanly when native Fullscreen API is blocked (iOS Safari / iframe)
    }
  }, [isFullscreen]);

  // Speed dial management
  const handleAddSpeedDial = (shortcut: Omit<SpeedDialShortcut, 'id' | 'clicks' | 'position'>) => {
    const newDial: SpeedDialShortcut = {
      ...shortcut,
      id: `sd-${Date.now()}`,
      position: speedDials.length,
      clicks: 1
    };
    setSpeedDials(prev => [...prev, newDial]);
  };

  const handleDeleteSpeedDial = (id: string) => {
    setSpeedDials(prev => prev.filter(d => d.id !== id));
  };

  // Export / Import Backup
  const handleExportBackup = () => {
    const backupData = {
      tabs,
      activeTabId,
      linkBookmarks,
      videoBookmarks,
      bookmarkFolders,
      history,
      speedDials,
      settings,
      adStats,
      exportedAt: new Date().toISOString()
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omnibrowse-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (jsonStr: string) => {
    const data = JSON.parse(jsonStr);
    if (data.tabs) setTabs(data.tabs);
    if (Array.isArray(data.linkBookmarks)) {
      setLinkBookmarks(prev => mergeLinkBookmarks([data.linkBookmarks, prev]));
    }
    if (Array.isArray(data.videoBookmarks)) {
      setVideoBookmarks(prev => mergeVideoBookmarks([data.videoBookmarks, prev]));
    }
    if (Array.isArray(data.bookmarkFolders)) {
      setBookmarkFolders(prev => mergeFolders([data.bookmarkFolders, prev]));
    }
    if (data.history) setHistory(data.history);
    if (data.speedDials) setSpeedDials(data.speedDials);
    if (data.settings) setSettings(data.settings);
    if (data.adStats) setAdStats(data.adStats);
  };

  const handleClearAllData = () => {
    const emptyTabs: BrowserTab[] = [
      {
        id: 'tab-1',
        url: 'about:home',
        title: 'Nova Guia',
        historyStack: ['about:home'],
        historyIndex: 0,
        lastActive: Date.now()
      }
    ];
    setTabs(emptyTabs);
    setActiveTabId('tab-1');
    setHistory([]);
    setClosedTabs([]);
    setLinkBookmarks([]);
    setVideoBookmarks([]);
    storage.saveAllData({
      tabs: emptyTabs,
      activeTabId: 'tab-1',
      linkBookmarks: [],
      videoBookmarks: [],
      bookmarkFolders,
      history: [],
      speedDials,
      settings,
      tabGroups,
      adStats,
      notes,
      downloads,
      closedTabs: [],
      deletedLinkIds: [],
      deletedVideoIds: []
    }, { immediate: true, explicitReset: true });
  };

  const speedDialProps = {
    speedDials,
    videoBookmarks,
    linkBookmarks,
    adStats,
    searchEngine: settings.defaultSearchEngine,
    onPlayVideo: (v: VideoBookmark) => setActiveVideoForPlayer(v),
    onAddSpeedDial: handleAddSpeedDial,
    onDeleteSpeedDial: handleDeleteSpeedDial,
    onOpenBookmarks: () => {
      setBookmarksModalTab('videos');
      setShowBookmarksModal(true);
    }
  };

  return (
    <div 
      id="omnibrowse-app-root"
      className={`fixed inset-0 w-screen h-screen flex flex-col overflow-hidden select-none transition-colors duration-200 ${
        isPrivateMode 
          ? 'bg-neutral-950 text-purple-100' 
          : 'bg-neutral-950 text-neutral-100'
      }`}
    >
      {/* 1. Header Tab Strip & Window System Bar (completely hidden in Fullscreen) */}
      {!isFullscreen && (
        <BrowserHeader
          tabs={tabs}
          activeTabId={activeTabId}
          tabGroups={tabGroups}
          isPrivateMode={isPrivateMode}
          isFullscreen={isFullscreen}
          isSplitView={isSplitView}
          onSelectTab={handleSelectTab}
          onNewTab={() => handleNewTab()}
          onCloseTab={handleCloseTab}
          onTogglePinTab={handleTogglePinTab}
          onToggleMuteTab={handleToggleMuteTab}
          onToggleFullscreen={handleToggleFullscreen}
          onOpenTabGrid={() => setShowTabGridModal(true)}
          onToggleSplitView={() => setIsSplitView(!isSplitView)}
          onAssignGroup={(tabId, groupId) => {
            setTabs(prev => prev.map(t => t.id === tabId ? { ...t, groupId } : t));
          }}
        />
      )}

      {/* 2. Omnibox Toolbar & Controls (completely hidden in Fullscreen) */}
      {!isFullscreen && (
        <Omnibox
          currentUrl={activeTab.url}
          pageTitle={activeTab.title}
          isLoading={!!activeTab.isLoading}
          canGoBack={!!activeTab.canGoBack}
          canGoForward={!!activeTab.canGoForward}
          searchEngine={settings.defaultSearchEngine}
          adStats={adStats}
          isPrivateMode={isPrivateMode}
          isFullscreen={isFullscreen}
          isCurrentUrlLinkBookmarked={isCurrentUrlLinkBookmarked}
          isCurrentUrlVideoBookmarked={isCurrentUrlVideoBookmarked}
          isVideoPage={isVideoPage}
          historySuggestions={history}
          user={user}
          onNavigate={handleNavigate}
          onGoBack={handleGoBack}
          onGoForward={handleGoForward}
          onReload={handleReload}
          onGoHome={() => handleNavigate('about:home')}
          onChangeSearchEngine={(engine) => setSettings(prev => ({ ...prev, defaultSearchEngine: engine }))}
          onToggleAdBlocker={() => setAdStats(prev => ({ ...prev, enabled: !prev.enabled }))}
          onTogglePrivateMode={() => setIsPrivateMode(!isPrivateMode)}
          onToggleFullscreen={handleToggleFullscreen}
          onBookmarkCurrentLink={() => handleBookmarkCurrentLink()}
          onBookmarkCurrentVideo={() => handleBookmarkCurrentVideo()}
          onOpenBookmarksModal={(initialTab) => {
            setBookmarksModalTab(initialTab || 'videos');
            setShowBookmarksModal(true);
          }}
          onOpenHistoryModal={() => setShowHistoryModal(true)}
          onOpenFeaturesDrawer={() => setShowFeaturesDrawer(true)}
          onOpenSettingsModal={() => setShowSettingsModal(true)}
        />
      )}

      {/* 3. Main Browser Viewport Area (Single View or Split Screen) */}
      <main
        id="browser-main-content-viewport"
        className={isFullscreen
          ? "fixed inset-0 z-[2147483647] w-screen h-[100dvh] bg-black overflow-hidden"
          : "flex-1 w-full h-full relative overflow-hidden"
        }
      >
        {isFullscreen && activeTab.url === 'about:home' && (
          <button
            id="btn-exit-home-fullscreen"
            onClick={handleToggleFullscreen}
            className="fixed top-3 right-3 z-[2147483647] flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/75 hover:bg-black text-white border border-white/25 backdrop-blur-md text-xs font-semibold shadow-2xl transition-all"
            title="Sair da Tela Cheia"
          >
            <span>✕ Sair Tela Cheia</span>
          </button>
        )}
        {isSplitView ? (
          <SplitView
            primaryTab={activeTab}
            secondaryTab={secondaryTab}
            isPrivateMode={isPrivateMode}
            isFullscreen={isFullscreen}
            enableAntiBlock={settings.enableAntiBlock}
            enableAdBlocker={adStats.enabled}
            onToggleFullscreen={handleToggleFullscreen}
            onSetFullscreen={setIsFullscreen}
            onCloseSplit={() => setIsSplitView(false)}
            onNavigatePrimary={(url) => handleNavigate(url, activeTab.id)}
            onNavigateSecondary={(url) => handleNavigate(url, secondaryTab.id)}
            onBookmarkVideo={handleBookmarkCurrentVideo}
            onBookmarkVideosBatch={handleBookmarkVideosBatch}
            onBookmarkLink={handleBookmarkCurrentLink}
            onPlayVideoModal={(v: VideoBookmark) => setActiveVideoForPlayer(v)}
            speedDialProps={speedDialProps}
          />
        ) : (
          <div className="relative w-full h-full">
            {tabs.map((t) => {
              const isActive = t.id === activeTab.id;
              const normUrl = normalizeBookmarkUrl(t.url);
              const tabVideoSaved = videoBookmarks.some(b => normalizeBookmarkUrl(b.url) === normUrl);
              const tabLinkSaved = linkBookmarks.some(b => normalizeBookmarkUrl(b.url) === normUrl);
              return (
                <div
                  key={t.id}
                  data-omni-tab-panel="true"
                  className={isActive ? 'w-full h-full block' : 'hidden'}
                  aria-hidden={!isActive}
                >
                  <BrowserViewport
                    tab={t}
                    isPrivateMode={isPrivateMode}
                    isReaderMode={isActive && isReaderMode}
                    zoomLevel={settings.zoomLevel}
                    isVideoBookmarked={tabVideoSaved}
                    isLinkBookmarked={tabLinkSaved}
                    isAppFullscreen={isActive && isFullscreen}
                    enableAntiBlock={settings.enableAntiBlock}
                    enableAdBlocker={adStats.enabled}
                    onSetAppFullscreen={setIsFullscreen}
                    onToggleAppFullscreen={handleToggleFullscreen}
                    onNavigate={(targetUrl) => handleNavigate(targetUrl, t.id)}
                    onBookmarkVideo={handleBookmarkCurrentVideo}
                    onBookmarkVideosBatch={handleBookmarkVideosBatch}
                    onBookmarkLink={handleBookmarkCurrentLink}
                    onPlayVideoModal={(v: VideoBookmark) => setActiveVideoForPlayer(v)}
                    onUpdateTabInfo={(tabId, title, favicon) => {
                      setTabs(prev => prev.map(item => item.id === tabId ? { ...item, title, favicon } : item));
                    }}
                    speedDialProps={speedDialProps}
                  />
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* 4. Modals & Hubs */}
      {/* Bookmarks Hub (Videos with GIF & Links) */}
      <BookmarksModal
        isOpen={showBookmarksModal}
        initialTab={bookmarksModalTab}
        linkBookmarks={linkBookmarks}
        videoBookmarks={videoBookmarks}
        folders={bookmarkFolders}
        history={history}
        tabs={tabs}
        closedTabs={closedTabs}
        user={user}
        onClose={() => setShowBookmarksModal(false)}
        onOpenUrl={(url) => {
          handleNewTab(url);
          setShowBookmarksModal(false);
        }}
        onPlayVideo={(video) => {
          setActiveVideoForPlayer(video);
          setShowBookmarksModal(false);
        }}
        onDeleteLinkBookmark={(id) => {
          const target = linkBookmarks.find(l => l.id === id);
          const nextDeleted = Array.from(new Set([
            ...deletedLinkIds,
            id,
            ...(target?.url ? [normalizeBookmarkUrl(target.url)] : [])
          ])).slice(-500);
          const nextLinks = linkBookmarks.filter(l => l.id !== id);
          setDeletedLinkIds(nextDeleted);
          setLinkBookmarks(nextLinks);
          storage.saveAllData({
            tabs, activeTabId, linkBookmarks: nextLinks, videoBookmarks, bookmarkFolders,
            history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs,
            deletedLinkIds: nextDeleted, deletedVideoIds
          }, { immediate: true });
        }}
        onDeleteVideoBookmark={(id) => {
          const target = videoBookmarks.find(v => v.id === id);
          const nextDeleted = Array.from(new Set([
            ...deletedVideoIds,
            id,
            ...(target?.url ? [normalizeBookmarkUrl(target.url)] : [])
          ])).slice(-500);
          const nextVideos = videoBookmarks.filter(v => v.id !== id);
          setDeletedVideoIds(nextDeleted);
          setVideoBookmarks(nextVideos);
          storage.saveAllData({
            tabs, activeTabId, linkBookmarks, videoBookmarks: nextVideos, bookmarkFolders,
            history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs,
            deletedLinkIds, deletedVideoIds: nextDeleted
          }, { immediate: true });
        }}
        onAddFolder={(name, color) => {
          const newFolder: BookmarkFolder = {
            id: `f-${Date.now()}`,
            name,
            color,
            parentId: null,
            createdAt: Date.now()
          };
          setBookmarkFolders(prev => [...prev, newFolder]);
        }}
        onSaveLinkBookmark={(bm) => {
          const normUrl = normalizeBookmarkUrl(bm.url);
          const nextDeleted = deletedLinkIds.filter(d => d !== bm.id && d !== normUrl);
          const nextLinks = [bm, ...linkBookmarks.filter(l => normalizeBookmarkUrl(l.url) !== normUrl)];
          setDeletedLinkIds(nextDeleted);
          setLinkBookmarks(nextLinks);
          storage.saveAllData({
            tabs, activeTabId, linkBookmarks: nextLinks, videoBookmarks, bookmarkFolders,
            history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs,
            deletedLinkIds: nextDeleted, deletedVideoIds
          }, { immediate: true });
        }}
        onSaveLinkBookmarksBatch={handleSaveLinkBookmarksBatch}
        onConnectGoogle={handleConnectGoogle}
        onSaveVideoBookmark={(bm) => {
          const normUrl = normalizeBookmarkUrl(bm.url);
          const nextDeleted = deletedVideoIds.filter(d => d !== bm.id && d !== normUrl);
          const nextVideos = [bm, ...videoBookmarks.filter(v => normalizeBookmarkUrl(v.url) !== normUrl)];
          setDeletedVideoIds(nextDeleted);
          setVideoBookmarks(nextVideos);
          storage.saveAllData({
            tabs, activeTabId, linkBookmarks, videoBookmarks: nextVideos, bookmarkFolders,
            history, speedDials, settings, tabGroups, adStats, notes, downloads, closedTabs,
            deletedLinkIds, deletedVideoIds: nextDeleted
          }, { immediate: true });
        }}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
      />

      {/* History Hub */}
      <HistoryModal
        isOpen={showHistoryModal}
        history={history}
        isPrivateMode={isPrivateMode}
        onClose={() => setShowHistoryModal(false)}
        onOpenUrl={(url) => {
          handleNewTab(url);
          setShowHistoryModal(false);
        }}
        onDeleteHistoryItem={(id) => setHistory(prev => prev.filter(h => h.id !== id))}
        onClearAllHistory={() => setHistory([])}
      />

      {/* 60+ Features Drawer */}
      <FeaturesDrawer
        isOpen={showFeaturesDrawer}
        settings={settings}
        adStats={adStats}
        isPrivateMode={isPrivateMode}
        isFullscreen={isFullscreen}
        isSplitView={isSplitView}
        isReaderMode={isReaderMode}
        tabsCount={tabs.length}
        videoBookmarksCount={videoBookmarks.length}
        linkBookmarksCount={linkBookmarks.length}
        onClose={() => setShowFeaturesDrawer(false)}
        onToggleAdBlocker={() => setAdStats(prev => ({ ...prev, enabled: !prev.enabled }))}
        onTogglePrivateMode={() => setIsPrivateMode(!isPrivateMode)}
        onToggleFullscreen={handleToggleFullscreen}
        onToggleSplitView={() => setIsSplitView(!isSplitView)}
        onToggleReaderMode={() => setIsReaderMode(!isReaderMode)}
        onOpenBookmarks={(t) => {
          setBookmarksModalTab(t || 'videos');
          setShowBookmarksModal(true);
        }}
        onOpenHistory={() => setShowHistoryModal(true)}
        onOpenTabGrid={() => setShowTabGridModal(true)}
        onOpenSettings={() => setShowSettingsModal(true)}
        onNewTab={() => handleNewTab()}
        onSaveSession={() => {
          const sessionFolder: BookmarkFolder = {
            id: `session-${Date.now()}`,
            name: `Sessão Salva (${new Date().toLocaleDateString('pt-BR')})`,
            color: '#10b981',
            parentId: null,
            createdAt: Date.now()
          };
          setBookmarkFolders(prev => [...prev, sessionFolder]);
        }}
        onRestoreClosedTab={handleRestoreClosedTab}
        onTakeScreenshot={() => {}}
        onExportBackup={handleExportBackup}
      />

      {/* Settings Modal */}
      <SettingsModal
        isOpen={showSettingsModal}
        settings={settings}
        adStats={adStats}
        user={user}
        onClose={() => setShowSettingsModal(false)}
        onUpdateSettings={(newSettings) => setSettings(prev => ({ ...prev, ...newSettings }))}
        onUpdateAdStats={(newStats) => setAdStats(prev => ({ ...prev, ...newStats }))}
        onClearAllData={handleClearAllData}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
      />

      {/* Tab Grid Modal */}
      <TabGridModal
        isOpen={showTabGridModal}
        tabs={tabs}
        activeTabId={activeTabId}
        tabGroups={tabGroups}
        onClose={() => setShowTabGridModal(false)}
        onSelectTab={handleSelectTab}
        onCloseTab={handleCloseTab}
        onNewTab={() => handleNewTab()}
        onTogglePinTab={handleTogglePinTab}
        onToggleMuteTab={handleToggleMuteTab}
      />

      {/* Dedicated Video Player Modal */}
      {activeVideoForPlayer && (
        <VideoPlayerModal
          video={activeVideoForPlayer}
          enableAntiBlock={settings.enableAntiBlock}
          enableAdBlocker={adStats.enabled}
          onClose={() => setActiveVideoForPlayer(null)}
          onUpdateVideo={(updated) => {
            setVideoBookmarks(prev => prev.map(v => v.id === updated.id ? updated : v));
            setActiveVideoForPlayer(updated);
          }}
          onOpenInTab={(url) => {
            handleNewTab(url);
            setActiveVideoForPlayer(null);
          }}
        />
      )}
    </div>
  );
}
