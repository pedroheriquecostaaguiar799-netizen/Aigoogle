import {
  db,
  auth,
  doc,
  setDoc,
  getDoc,
  getDocs,
  collection,
  query,
  where,
  limit,
  OperationType,
  buildFirestoreErrorInfo
} from '../firebase';
import {
  BrowserTab,
  LinkBookmark,
  VideoBookmark,
  BookmarkFolder,
  HistoryItem,
  SpeedDialShortcut,
  AdBlockStats,
  BrowserSettings,
  BrowserNote,
  TabGroup,
  DownloadItem
} from '../types';
import { CURATED_DEMO_VIDEOS, extractYouTubeId } from './videoService';
import { INITIAL_AD_STATS } from './adBlockerService';

// Default initial state
export const DEFAULT_SETTINGS: BrowserSettings = {
  defaultSearchEngine: 'google',
  homePageUrl: 'about:home',
  theme: 'dark',
  accentColor: '#3b82f6',
  enableAdBlocker: true,
  enableAntiBlock: false,
  enableAntiTracking: true,
  enablePrivateMode: false,
  hardwareAcceleration: true,
  autoSaveSession: true,
  saveTabsOnExit: true,
  enableReaderMode: false,
  customUserAgent: 'default',
  zoomLevel: 100,
  showBookmarksBar: true,
  showTabPreviews: true,
  hibernateInactiveTabsAfterMinutes: 30,
  enableVoiceSearch: true,
  downloadFolder: 'Downloads/OmniBrowse'
};

export const DEFAULT_SPEED_DIALS: SpeedDialShortcut[] = [
  { id: 'sd-1', title: 'Google', url: 'https://www.google.com', icon: 'search', color: '#4285F4', position: 0, clicks: 84 },
  { id: 'sd-2', title: 'YouTube', url: 'https://www.youtube.com', icon: 'video', color: '#FF0000', position: 1, clicks: 120 },
  { id: 'sd-3', title: 'GitHub', url: 'https://github.com', icon: 'code', color: '#24292F', position: 2, clicks: 45 },
  { id: 'sd-4', title: 'Wikipedia', url: 'https://pt.wikipedia.org', icon: 'book', color: '#636466', position: 3, clicks: 32 },
  { id: 'sd-5', title: 'ChatGPT', url: 'https://chatgpt.com', icon: 'bot', color: '#10A37F', position: 4, clicks: 67 },
  { id: 'sd-6', title: 'Reddit', url: 'https://www.reddit.com', icon: 'message-circle', color: '#FF4500', position: 5, clicks: 19 },
  { id: 'sd-7', title: 'Notícias Tech', url: 'https://news.ycombinator.com', icon: 'newspaper', color: '#FF6600', position: 6, clicks: 28 },
  { id: 'sd-8', title: 'Twitter / X', url: 'https://x.com', icon: 'share-2', color: '#000000', position: 7, clicks: 41 }
];

export const DEFAULT_BOOKMARK_FOLDERS: BookmarkFolder[] = [
  { id: 'f-videos', name: '🎬 Vídeos & Podcasts', color: '#ef4444', parentId: null, createdAt: Date.now() - 86400000 * 5 },
  { id: 'f-dev', name: '💻 Desenvolvimento & IA', color: '#3b82f6', parentId: null, createdAt: Date.now() - 86400000 * 4 },
  { id: 'f-estudos', name: '📚 Estudos & Artigos', color: '#10b981', parentId: null, createdAt: Date.now() - 86400000 * 3 },
  { id: 'f-trabalho', name: '💼 Trabalho & Produtividade', color: '#8b5cf6', parentId: null, createdAt: Date.now() - 86400000 * 2 },
  { id: 'f-pessoal', name: '⭐ Favoritos Gerais', color: '#f59e0b', parentId: null, createdAt: Date.now() - 86400000 }
];

export const DEFAULT_LINK_BOOKMARKS: LinkBookmark[] = [
  {
    id: 'bm-link-1',
    type: 'link',
    url: 'https://www.google.com',
    title: 'Google Search - O Maior Motor de Busca Global',
    description: 'Pesquise bilhões de páginas web, notícias, imagens e artigos.',
    favicon: 'https://www.google.com/favicon.ico',
    folderId: 'f-pessoal',
    tags: ['Busca', 'Google', 'Geral'],
    createdAt: Date.now() - 86400000 * 6,
    visitCount: 92,
    isPinned: true
  },
  {
    id: 'bm-link-2',
    type: 'link',
    url: 'https://developer.mozilla.org/pt-BR/',
    title: 'MDN Web Docs - Documentação Web para Desenvolvedores',
    description: 'Recursos para desenvolvedores, por desenvolvedores. Referência de HTML, CSS, JavaScript.',
    favicon: 'https://developer.mozilla.org/favicon-48x48.png',
    folderId: 'f-dev',
    tags: ['Frontend', 'JavaScript', 'Docs', 'CSS'],
    createdAt: Date.now() - 86400000 * 5,
    visitCount: 38
  },
  {
    id: 'bm-link-3',
    type: 'link',
    url: 'https://github.com',
    title: 'GitHub - Repositórios de Código e Comunidade Open Source',
    description: 'Hospede e revise código, gerencie projetos e crie softwares com milhões de desenvolvedores.',
    favicon: 'https://github.githubassets.com/favicons/favicon.png',
    folderId: 'f-dev',
    tags: ['Git', 'Código', 'OpenSource'],
    createdAt: Date.now() - 86400000 * 4,
    visitCount: 64,
    isPinned: true
  },
  {
    id: 'bm-link-4',
    type: 'link',
    url: 'https://pt.wikipedia.org/wiki/Portal:Ci%C3%AAncia',
    title: 'Portal da Ciência - Wikipédia em Português',
    description: 'Enciclopédia livre com artigos de física, química, biologia e astronomia.',
    favicon: 'https://pt.wikipedia.org/static/favicon/wikipedia.ico',
    folderId: 'f-estudos',
    tags: ['Ciência', 'Pesquisa', 'Enciclopédia'],
    createdAt: Date.now() - 86400000 * 3,
    visitCount: 15
  }
];

export const DEFAULT_VIDEO_BOOKMARKS: VideoBookmark[] = CURATED_DEMO_VIDEOS.map((v, index) => ({
  ...v,
  id: `bm-video-${index + 1}`,
  folderId: 'f-videos',
  createdAt: Date.now() - (index + 1) * 3600000 * 12
}));

export const DEFAULT_HISTORY_ITEMS: HistoryItem[] = [
  {
    id: 'hist-1',
    url: 'https://www.google.com/search?q=novidades+ia+google+gemini',
    title: 'novidades ia google gemini - Pesquisa Google',
    favicon: 'https://www.google.com/favicon.ico',
    timestamp: Date.now() - 1000 * 60 * 15,
    category: 'search',
    searchQuery: 'novidades ia google gemini',
    durationSpentSeconds: 45
  },
  {
    id: 'hist-2',
    url: 'https://www.youtube.com/watch?v=EngW7tLk6R8',
    title: 'Telescópio Espacial James Webb: As Maiores Revelações do Universo Profundo',
    favicon: 'https://www.youtube.com/s/desktop/favicon.ico',
    timestamp: Date.now() - 1000 * 60 * 45,
    category: 'video',
    thumbnailUrl: 'https://img.youtube.com/vi/EngW7tLk6R8/hqdefault.jpg',
    durationSpentSeconds: 320
  },
  {
    id: 'hist-3',
    url: 'https://developer.mozilla.org/pt-BR/docs/Web/JavaScript',
    title: 'JavaScript Guia Completo - MDN Web Docs',
    favicon: 'https://developer.mozilla.org/favicon-48x48.png',
    timestamp: Date.now() - 1000 * 60 * 120,
    category: 'dev',
    durationSpentSeconds: 180
  },
  {
    id: 'hist-4',
    url: 'https://www.google.com/search?q=como+otimizar+react+19',
    title: 'como otimizar react 19 - Pesquisa Google',
    favicon: 'https://www.google.com/favicon.ico',
    timestamp: Date.now() - 1000 * 60 * 240,
    category: 'search',
    searchQuery: 'como otimizar react 19',
    durationSpentSeconds: 90
  },
  {
    id: 'hist-5',
    url: 'https://www.youtube.com/watch?v=LXb3EKWsInQ',
    title: 'COSTA RICA IN 4K 60fps HDR (Ultra HD Wildlife & Nature)',
    favicon: 'https://www.youtube.com/s/desktop/favicon.ico',
    timestamp: Date.now() - 1000 * 60 * 360,
    category: 'video',
    thumbnailUrl: 'https://img.youtube.com/vi/LXb3EKWsInQ/hqdefault.jpg',
    durationSpentSeconds: 410
  }
];

export const DEFAULT_TABS: BrowserTab[] = [
  {
    id: 'tab-1',
    url: 'about:home',
    title: 'Nova Guia',
    favicon: 'https://www.google.com/favicon.ico',
    isLoading: false,
    canGoBack: false,
    canGoForward: false,
    historyStack: ['about:home'],
    historyIndex: 0,
    lastActive: Date.now(),
    isPinned: false,
    customZoom: 100
  },
  {
    id: 'tab-2',
    url: 'https://www.google.com',
    title: 'Google',
    favicon: 'https://www.google.com/favicon.ico',
    isLoading: false,
    canGoBack: false,
    canGoForward: false,
    historyStack: ['https://www.google.com'],
    historyIndex: 0,
    lastActive: Date.now() - 1000,
    isPinned: true,
    customZoom: 100
  },
  {
    id: 'tab-3',
    url: 'https://www.youtube.com/watch?v=EngW7tLk6R8',
    title: 'James Webb - Universo Profundo (4K)',
    favicon: 'https://www.youtube.com/s/desktop/favicon.ico',
    isLoading: false,
    canGoBack: false,
    canGoForward: false,
    historyStack: ['https://www.youtube.com/watch?v=EngW7tLk6R8'],
    historyIndex: 0,
    lastActive: Date.now() - 2000,
    isPinned: false,
    customZoom: 100
  }
];

export interface PersistedBrowserData {
  tabs: BrowserTab[];
  activeTabId: string;
  linkBookmarks: LinkBookmark[];
  videoBookmarks: VideoBookmark[];
  bookmarkFolders: BookmarkFolder[];
  history: HistoryItem[];
  speedDials: SpeedDialShortcut[];
  settings: BrowserSettings;
  tabGroups: TabGroup[];
  adStats: AdBlockStats;
  notes: BrowserNote[];
  downloads: DownloadItem[];
  closedTabs: BrowserTab[];
  deletedLinkIds?: string[];
  deletedVideoIds?: string[];
  explicitReset?: boolean;
}

const LOCAL_STORAGE_KEY = 'omnibrowse_browser_store_v1';
const LINKS_VAULT_KEY = 'omnibrowse_links_vault_v1';
export const DEFAULT_LINK_IDS = new Set(DEFAULT_LINK_BOOKMARKS.map(b => b.id));

export function normalizeBookmarkUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  return rawUrl.trim().replace(/\/+$/, '').toLowerCase();
}

export function sanitizeVideoBookmark(v: VideoBookmark): VideoBookmark {
  const ytId =
    extractYouTubeId(v.id) ||
    extractYouTubeId(v.url) ||
    extractYouTubeId(v.thumbnailUrl) ||
    extractYouTubeId(v.previewGifUrl);

  let thumbnailUrl = v.thumbnailUrl || '';
  if (thumbnailUrl.includes('unsplash')) thumbnailUrl = '';
  // Strip oversized inline data URLs from storage to prevent Firestore 1MB limit and localStorage quota errors
  if (thumbnailUrl.startsWith('data:') && thumbnailUrl.length > 16384) {
    thumbnailUrl = '';
  }

  if (ytId) {
    return {
      ...v,
      thumbnailUrl: `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`,
      previewGifUrl: `/api/video-gif?id=${ytId}&title=${encodeURIComponent(v.title || 'Vídeo')}`,
      previewFrames: [
        `https://img.youtube.com/vi/${ytId}/hq1.jpg`,
        `https://img.youtube.com/vi/${ytId}/hq2.jpg`,
        `https://img.youtube.com/vi/${ytId}/hq3.jpg`,
        `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`
      ]
    };
  }

  return {
    ...v,
    thumbnailUrl
  };
}

export function mergeLinkBookmarks(
  lists: Array<LinkBookmark[] | undefined | null>,
  deletedIds: Set<string> = new Set()
): LinkBookmark[] {
  const byKey = new Map<string, LinkBookmark>();

  const scoreLink = (item: LinkBookmark) => {
    let score = 0;
    if (item.description) score += 2;
    if (item.favicon && !item.favicon.startsWith('data:')) score += 1;
    if (item.folderId) score += 1;
    score += (item.tags?.length || 0);
    score += Math.min(10, item.visitCount || 0);
    if (!DEFAULT_LINK_IDS.has(item.id)) score += 5;
    return score;
  };

  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || !item.url) continue;
      const normUrl = normalizeBookmarkUrl(item.url);
      if (!normUrl) continue;
      if ((item.id && deletedIds.has(item.id)) || deletedIds.has(normUrl)) continue;

      const cleanItem: LinkBookmark = {
        ...item,
        type: 'link',
        favicon:
          item.favicon && item.favicon.startsWith('data:') && item.favicon.length > 8192
            ? undefined
            : item.favicon,
        tags: Array.isArray(item.tags) ? item.tags : ['Geral'],
        createdAt: item.createdAt || Date.now()
      };

      const existing = byKey.get(normUrl);
      if (!existing || scoreLink(cleanItem) > scoreLink(existing)) {
        byKey.set(normUrl, cleanItem);
      }
    }
  }

  return Array.from(byKey.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function mergeVideoBookmarks(
  lists: Array<VideoBookmark[] | undefined | null>,
  deletedIds: Set<string> = new Set()
): VideoBookmark[] {
  const byKey = new Map<string, VideoBookmark>();

  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const rawItem of list) {
      if (!rawItem || !rawItem.url) continue;
      const normUrl = normalizeBookmarkUrl(rawItem.url);
      const itemId = rawItem.id ? String(rawItem.id) : '';
      if ((itemId && deletedIds.has(itemId)) || (normUrl && deletedIds.has(normUrl))) continue;

      const clean = sanitizeVideoBookmark(rawItem);
      const key = normUrl || itemId;
      if (!key) continue;

      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, clean);
      } else if ((!existing.thumbnailUrl && clean.thumbnailUrl) || (clean.createdAt || 0) > (existing.createdAt || 0)) {
        byKey.set(key, {
          ...existing,
          ...clean,
          thumbnailUrl: clean.thumbnailUrl || existing.thumbnailUrl
        });
      }
    }
  }

  return Array.from(byKey.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function mergeFolders(
  lists: Array<BookmarkFolder[] | undefined | null>
): BookmarkFolder[] {
  const byId = new Map<string, BookmarkFolder>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const f of list) {
      if (f && f.id && f.name && !byId.has(f.id)) {
        byId.set(f.id, f);
      }
    }
  }
  return Array.from(byId.values());
}

export class StorageService {
  private static instance: StorageService;
  private localSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private cloudSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private lastCloudWriteAt = 0;
  private lastCloudHash = '';
  private cloudBackoffUntil = 0;
  private cloudBackoffMs = 60000;
  private latestPendingData: PersistedBrowserData | null = null;
  private initialCloudSyncOkForDoc = new Set<string>();
  private maxObservedLinks = 0;
  private maxObservedVideos = 0;

  private constructor() {}

  public static getInstance(): StorageService {
    if (!StorageService.instance) {
      StorageService.instance = new StorageService();
    }
    return StorageService.instance;
  }

  private sanitizePayload(data: PersistedBrowserData) {
    const cleanLinks = (data.linkBookmarks || []).map(l => ({
      ...l,
      favicon: l.favicon && l.favicon.startsWith('data:') && l.favicon.length > 8192 ? undefined : l.favicon
    }));
    const cleanVideos = (data.videoBookmarks || []).map(sanitizeVideoBookmark);
    const cleanTabs = (data.tabs || []).slice(0, 40).map(t => ({
      ...t,
      previewThumbnail: undefined,
      historyStack: (t.historyStack || [t.url]).slice(-15)
    }));

    return {
      tabs: cleanTabs,
      activeTabId: data.activeTabId || cleanTabs[0]?.id || 'tab-1',
      linkBookmarks: cleanLinks,
      videoBookmarks: cleanVideos,
      bookmarkFolders: data.bookmarkFolders || DEFAULT_BOOKMARK_FOLDERS,
      history: (data.history || []).slice(0, 200),
      speedDials: data.speedDials || DEFAULT_SPEED_DIALS,
      settings: data.settings || DEFAULT_SETTINGS,
      tabGroups: data.tabGroups || [],
      adStats: data.adStats || INITIAL_AD_STATS,
      notes: (data.notes || []).slice(0, 50),
      downloads: (data.downloads || []).slice(0, 50),
      closedTabs: (data.closedTabs || []).slice(0, 15).map(t => ({ ...t, previewThumbnail: undefined })),
      deletedLinkIds: (data.deletedLinkIds || []).slice(-500),
      deletedVideoIds: (data.deletedVideoIds || []).slice(-500)
    };
  }

  private saveVaultToLocalStorage(sanitized: ReturnType<StorageService['sanitizePayload']>) {
    try {
      const vault = {
        linkBookmarks: sanitized.linkBookmarks,
        bookmarkFolders: sanitized.bookmarkFolders,
        deletedLinkIds: sanitized.deletedLinkIds,
        updatedAt: Date.now()
      };
      localStorage.setItem(LINKS_VAULT_KEY, JSON.stringify(vault));
    } catch (e) {
      console.warn('Vault localStorage save warning:', e);
    }

    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(sanitized));
    } catch (e) {
      // If full store exceeds mobile quota, trim history/closedTabs and retry
      try {
        const compact = { ...sanitized, history: sanitized.history.slice(0, 50), closedTabs: [] };
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(compact));
      } catch (inner) {
        console.warn('LocalStorage save error:', inner || e);
      }
    }
  }

  private async postToServer(
    sanitized: ReturnType<StorageService['sanitizePayload']>,
    explicitReset = false
  ) {
    try {
      await fetch('/api/storage/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...sanitized, explicitReset })
      });
    } catch (e) {
      console.warn('Server storage sync warning:', e);
    }
  }

  private computeCloudHash(sanitized: ReturnType<StorageService['sanitizePayload']>): string {
    return JSON.stringify({
      l: (sanitized.linkBookmarks || []).map(x => x.id + ':' + x.url),
      v: (sanitized.videoBookmarks || []).map(x => x.id + ':' + x.url),
      f: (sanitized.bookmarkFolders || []).map(x => x.id + ':' + x.name),
      sd: (sanitized.speedDials || []).map(x => x.id),
      t: (sanitized.tabs || []).map(x => x.id + ':' + x.url),
      n: (sanitized.notes || []).map(x => x.id + ':' + (x.updatedAt || 0)),
      s: sanitized.settings,
      dl: sanitized.deletedLinkIds || [],
      dv: sanitized.deletedVideoIds || []
    });
  }

  private isCloudInQuotaCooldown(): boolean {
    const now = Date.now();
    if (now < this.cloudBackoffUntil) return true;
    try {
      const storedUntil = Number(sessionStorage.getItem('omnibrowse_fs_backoff_until') || '0');
      if (storedUntil > now) {
        this.cloudBackoffUntil = storedUntil;
        return true;
      }
    } catch {}
    return false;
  }

  private scheduleCloudRetry(delayMs: number) {
    if (this.cloudSaveTimer) clearTimeout(this.cloudSaveTimer);
    this.cloudSaveTimer = setTimeout(() => {
      if (!this.latestPendingData) return;
      const latest = this.sanitizePayload(this.latestPendingData);
      void this.writeToCloud(latest, false, false);
    }, delayMs);
  }

  private async writeToCloud(
    sanitized: ReturnType<StorageService['sanitizePayload']>,
    explicitReset = false,
    forceImmediate = false
  ) {
    const now = Date.now();
    if (this.isCloudInQuotaCooldown()) return;

    const user = auth.currentUser;
    const docId = user ? `user_${user.uid}` : 'guest_browser_session';
    const docPath = `browser_sessions/${docId}`;

    if (!explicitReset) {
      // Never overwrite a remote cloud doc before we have successfully read it in this session;
      // reschedule instead of silently dropping the user's save.
      if (!this.initialCloudSyncOkForDoc.has(docId)) {
        this.scheduleCloudRetry(1200);
        return;
      }

      // Never overwrite a larger observed link vault with just the 4 default links
      const links = sanitized.linkBookmarks || [];
      const onlyDefaults = links.length <= DEFAULT_LINK_BOOKMARKS.length && links.every(l => DEFAULT_LINK_IDS.has(l.id));
      if (onlyDefaults && this.maxObservedLinks > links.length) {
        return;
      }
    }

    const hashPayload = this.computeCloudHash(sanitized);

    if (!explicitReset && hashPayload === this.lastCloudHash) return;
    if (!explicitReset && !forceImmediate && now - this.lastCloudWriteAt < 5000) {
      this.scheduleCloudRetry(Math.max(800, 5050 - (now - this.lastCloudWriteAt)));
      return;
    }

    try {
      const docRef = doc(db, 'browser_sessions', docId);
      const cleanObj = JSON.parse(JSON.stringify(sanitized));
      await setDoc(
        docRef,
        {
          ...cleanObj,
          updatedAt: now,
          userId: user ? user.uid : 'guest',
          userEmail: user ? user.email : 'guest@omnibrowse.app'
        },
        { merge: true }
      );
      this.lastCloudHash = hashPayload;
      this.lastCloudWriteAt = now;
      this.cloudBackoffMs = 60000;
      this.maxObservedLinks = Math.max(this.maxObservedLinks, (sanitized.linkBookmarks || []).length);
      this.maxObservedVideos = Math.max(this.maxObservedVideos, (sanitized.videoBookmarks || []).length);
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      const info = buildFirestoreErrorInfo(err, OperationType.WRITE, docPath);
      if (msg.includes('resource-exhausted') || msg.includes('Quota limit exceeded')) {
        const until = Date.now() + Math.max(300000, this.cloudBackoffMs);
        this.cloudBackoffUntil = until;
        this.cloudBackoffMs = Math.min(900000, this.cloudBackoffMs * 2);
        try {
          sessionStorage.setItem('omnibrowse_fs_backoff_until', String(until));
        } catch {}
        console.warn('Firestore quota backoff active:', JSON.stringify(info));
      } else if (msg.includes('Missing or insufficient permissions')) {
        console.error('Firestore Error: ', JSON.stringify(info));
      } else {
        console.warn('Firestore background sync notice:', info.error);
        this.scheduleCloudRetry(4000);
      }
    }
  }

  public saveAllData(
    data: PersistedBrowserData,
    options: { immediate?: boolean; explicitReset?: boolean } = {}
  ) {
    this.latestPendingData = data;
    const sanitized = this.sanitizePayload(data);

    // Always mirror link vault + localStorage synchronously (cheap) or fast
    this.saveVaultToLocalStorage(sanitized);

    if (options.immediate) {
      if (this.localSaveTimer) clearTimeout(this.localSaveTimer);
      if (this.cloudSaveTimer) clearTimeout(this.cloudSaveTimer);
      this.postToServer(sanitized, !!options.explicitReset);
      void this.writeToCloud(sanitized, !!options.explicitReset, true);
      return;
    }

    if (this.localSaveTimer) clearTimeout(this.localSaveTimer);
    this.localSaveTimer = setTimeout(() => {
      const latest = this.latestPendingData ? this.sanitizePayload(this.latestPendingData) : sanitized;
      this.postToServer(latest, false);
    }, 400);

    if (this.cloudSaveTimer) clearTimeout(this.cloudSaveTimer);
    this.cloudSaveTimer = setTimeout(() => {
      const latest = this.latestPendingData ? this.sanitizePayload(this.latestPendingData) : sanitized;
      void this.writeToCloud(latest, false, false);
    }, 1800);
  }

  public flushPendingSaves() {
    if (!this.latestPendingData) return;
    const sanitized = this.sanitizePayload(this.latestPendingData);
    this.saveVaultToLocalStorage(sanitized);
    try {
      if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
        const blob = new Blob([JSON.stringify(sanitized)], { type: 'application/json' });
        navigator.sendBeacon('/api/storage/sync', blob);
      }
    } catch {}
    void this.writeToCloud(sanitized, false, true);
  }

  // Load state from localStorage + links vault or fallback defaults
  public loadInitialData(): PersistedBrowserData {
    let vaultLinks: LinkBookmark[] | undefined;
    let vaultFolders: BookmarkFolder[] | undefined;
    let vaultDeletedLinks: string[] = [];

    try {
      const rawVault = localStorage.getItem(LINKS_VAULT_KEY);
      if (rawVault) {
        const parsedVault = JSON.parse(rawVault);
        if (Array.isArray(parsedVault.linkBookmarks)) vaultLinks = parsedVault.linkBookmarks;
        if (Array.isArray(parsedVault.bookmarkFolders)) vaultFolders = parsedVault.bookmarkFolders;
        if (Array.isArray(parsedVault.deletedLinkIds)) vaultDeletedLinks = parsedVault.deletedLinkIds;
      }
    } catch {}

    try {
      const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        const deletedLinkSet = new Set<string>([...(parsed.deletedLinkIds || []), ...vaultDeletedLinks]);
        const deletedVideoSet = new Set<string>(parsed.deletedVideoIds || []);

        const mergedLinks = mergeLinkBookmarks(
          [parsed.linkBookmarks, vaultLinks, DEFAULT_LINK_BOOKMARKS],
          deletedLinkSet
        );
        const mergedVideos = mergeVideoBookmarks(
          [parsed.videoBookmarks, DEFAULT_VIDEO_BOOKMARKS],
          deletedVideoSet
        );
        const mergedFolderList = mergeFolders([parsed.bookmarkFolders, vaultFolders, DEFAULT_BOOKMARK_FOLDERS]);

        return {
          tabs: parsed.tabs && parsed.tabs.length > 0 ? parsed.tabs : DEFAULT_TABS,
          activeTabId: parsed.activeTabId || parsed.tabs?.[0]?.id || 'tab-1',
          linkBookmarks: mergedLinks,
          videoBookmarks: mergedVideos,
          bookmarkFolders: mergedFolderList,
          history: parsed.history || DEFAULT_HISTORY_ITEMS,
          speedDials: parsed.speedDials || DEFAULT_SPEED_DIALS,
          settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
          tabGroups: parsed.tabGroups || [
            { id: 'group-1', name: 'Trabalho', color: '#3b82f6' },
            { id: 'group-2', name: 'Vídeos', color: '#ef4444' }
          ],
          adStats: { ...INITIAL_AD_STATS, ...(parsed.adStats || {}) },
          notes: parsed.notes || [
            { id: 'note-1', title: 'Ideias de Projetos', content: 'Explorar APIs do Gemini e novas funcionalidades do React 19.', createdAt: Date.now() - 86400000, updatedAt: Date.now() }
          ],
          downloads: parsed.downloads || [],
          closedTabs: parsed.closedTabs || [],
          deletedLinkIds: Array.from(deletedLinkSet),
          deletedVideoIds: Array.from(deletedVideoSet)
        };
      }
    } catch (e) {
      console.warn('Error reading local storage:', e);
    }

    return {
      tabs: DEFAULT_TABS,
      activeTabId: 'tab-1',
      linkBookmarks: vaultLinks && vaultLinks.length > 0 ? mergeLinkBookmarks([vaultLinks, DEFAULT_LINK_BOOKMARKS], new Set(vaultDeletedLinks)) : DEFAULT_LINK_BOOKMARKS,
      videoBookmarks: DEFAULT_VIDEO_BOOKMARKS,
      bookmarkFolders: vaultFolders || DEFAULT_BOOKMARK_FOLDERS,
      history: DEFAULT_HISTORY_ITEMS,
      speedDials: DEFAULT_SPEED_DIALS,
      settings: DEFAULT_SETTINGS,
      tabGroups: [
        { id: 'group-1', name: 'Trabalho', color: '#3b82f6' },
        { id: 'group-2', name: 'Vídeos', color: '#ef4444' }
      ],
      adStats: INITIAL_AD_STATS,
      notes: [
        { id: 'note-1', title: 'Ideias de Projetos', content: 'Explorar APIs do Gemini e novas funcionalidades do React 19.', createdAt: Date.now() - 86400000, updatedAt: Date.now() }
      ],
      downloads: [],
      closedTabs: [],
      deletedLinkIds: vaultDeletedLinks,
      deletedVideoIds: []
    };
  }

  // Non-destructive multi-tier sync across localStorage, Server Disk, Guest Cloud & Authenticated Cloud
  public async syncFromServerAndCloud(userId?: string): Promise<{
    serverData: any;
    cloudData: any;
    guestCloudData: any;
  }> {
    let serverData: any = null;
    let cloudData: any = null;
    let guestCloudData: any = null;

    // 1. Server disk snapshot
    const serverPromise = fetch('/api/storage/sync', { cache: 'no-store' })
      .then(async res => {
        if (res.ok) {
          const json = await res.json();
          if (json && json.success && json.data) serverData = json.data;
        }
      })
      .catch(e => console.warn('Server sync error:', e));

    // 2. Cloud Firestore snapshot (check user_<uid>, sessions by userEmail, link_bookmarks & video_bookmarks, and guest doc)
    const activeUid = userId || auth.currentUser?.uid;
    const activeEmail = auth.currentUser?.emailVerified ? auth.currentUser?.email : null;
    const cloudPromise = (async () => {
      try {
        if (activeUid) {
          const userDocId = `user_${activeUid}`;
          const userSnap = await getDoc(doc(db, 'browser_sessions', userDocId));
          this.initialCloudSyncOkForDoc.add(userDocId);
          if (userSnap.exists()) cloudData = userSnap.data();

          const extraLinkLists: LinkBookmark[][] = [];
          const extraVideoLists: VideoBookmark[][] = [];
          const extraFolderLists: BookmarkFolder[][] = [];

          // Recover any prior browser_sessions saved under the same verified email
          if (activeEmail) {
            try {
              const emailSessionsQ = query(
                collection(db, 'browser_sessions'),
                where('userEmail', '==', activeEmail),
                limit(10)
              );
              const emailSessionsSnap = await getDocs(emailSessionsQ);
              emailSessionsSnap.forEach((d) => {
                const raw = d.data() as any;
                if (!raw) return;
                if (!cloudData) cloudData = raw;
                if (Array.isArray(raw.linkBookmarks)) extraLinkLists.push(raw.linkBookmarks);
                if (Array.isArray(raw.videoBookmarks)) extraVideoLists.push(raw.videoBookmarks);
                if (Array.isArray(raw.bookmarkFolders)) extraFolderLists.push(raw.bookmarkFolders);
              });
            } catch {}
          }

          // Recover individual link_bookmarks saved by userId or verified userEmail
          const collectLinkDocs = async (qRef: ReturnType<typeof query>) => {
            try {
              const snap = await getDocs(qRef);
              if (!snap.empty) {
                const colLinks: LinkBookmark[] = [];
                snap.forEach((d) => {
                  const raw = d.data() as any;
                  if (raw && raw.url) {
                    colLinks.push({
                      id: raw.id || d.id,
                      type: 'link',
                      url: raw.url,
                      title: raw.title || raw.url,
                      description: raw.description,
                      favicon: raw.favicon,
                      folderId: raw.folderId || 'f-pessoal',
                      tags: Array.isArray(raw.tags) ? raw.tags : ['Recuperado'],
                      createdAt: raw.createdAt || Date.now(),
                      visitCount: raw.visitCount || 1
                    });
                  }
                });
                if (colLinks.length > 0) extraLinkLists.push(colLinks);
              }
            } catch {}
          };

          await collectLinkDocs(query(collection(db, 'link_bookmarks'), where('userId', '==', activeUid), limit(250)));
          if (activeEmail) {
            await collectLinkDocs(query(collection(db, 'link_bookmarks'), where('userEmail', '==', activeEmail), limit(250)));
          }

          try {
            const videosQ = query(collection(db, 'video_bookmarks'), where('userId', '==', activeUid), limit(250));
            const videosSnap = await getDocs(videosQ);
            if (!videosSnap.empty) {
              const colVideos: VideoBookmark[] = [];
              videosSnap.forEach((d) => {
                const raw = d.data() as any;
                if (raw && raw.url) colVideos.push({ ...raw, id: raw.id || d.id, type: 'video' });
              });
              if (colVideos.length > 0) extraVideoLists.push(colVideos);
            }
          } catch {}

          if (extraLinkLists.length > 0 || extraVideoLists.length > 0 || extraFolderLists.length > 0) {
            cloudData = cloudData || {};
            if (extraLinkLists.length > 0) {
              cloudData.linkBookmarks = mergeLinkBookmarks([cloudData.linkBookmarks, ...extraLinkLists]);
            }
            if (extraVideoLists.length > 0) {
              cloudData.videoBookmarks = mergeVideoBookmarks([cloudData.videoBookmarks, ...extraVideoLists]);
            }
            if (extraFolderLists.length > 0) {
              cloudData.bookmarkFolders = mergeFolders([cloudData.bookmarkFolders, ...extraFolderLists]);
            }
          }
        }
      } catch (e) {
        const info = buildFirestoreErrorInfo(e, OperationType.GET, activeUid ? `browser_sessions/user_${activeUid}` : null);
        console.warn('User cloud load notice:', info.error);
      }

      try {
        const guestSnap = await getDoc(doc(db, 'browser_sessions', 'guest_browser_session'));
        this.initialCloudSyncOkForDoc.add('guest_browser_session');
        if (guestSnap.exists()) {
          guestCloudData = guestSnap.data();
          if (!cloudData) cloudData = guestCloudData;
        }
      } catch (e) {
        const info = buildFirestoreErrorInfo(e, OperationType.GET, 'browser_sessions/guest_browser_session');
        console.warn('Guest cloud load notice:', info.error);
      }
    })();

    await Promise.all([serverPromise, cloudPromise]);
    const counts = [serverData, cloudData, guestCloudData];
    for (const c of counts) {
      if (Array.isArray(c?.linkBookmarks)) {
        this.maxObservedLinks = Math.max(this.maxObservedLinks, c.linkBookmarks.length);
      }
      if (Array.isArray(c?.videoBookmarks)) {
        this.maxObservedVideos = Math.max(this.maxObservedVideos, c.videoBookmarks.length);
      }
    }
    if (cloudData) {
      try {
        this.lastCloudHash = this.computeCloudHash(this.sanitizePayload(cloudData as PersistedBrowserData));
      } catch {}
    }
    return { serverData, cloudData, guestCloudData };
  }

  public async loadFromCloud(userId?: string) {
    const uid = userId || auth.currentUser?.uid;
    const docId = uid ? `user_${uid}` : 'guest_browser_session';
    const docPath = `browser_sessions/${docId}`;
    try {
      const docRef = doc(db, 'browser_sessions', docId);
      const snapshot = await getDoc(docRef);
      if (snapshot.exists()) {
        return snapshot.data();
      }
    } catch (e) {
      const info = buildFirestoreErrorInfo(e, OperationType.GET, docPath);
      console.warn('Cloud load notice:', info.error);
    }
    return null;
  }
}
