export type SearchEngine = 'google' | 'bing' | 'duckduckgo' | 'ecosia' | 'brave' | 'youtube';

export type HistoryCategory = 'search' | 'video' | 'article' | 'social' | 'shopping' | 'dev' | 'general';

export interface TabGroup {
  id: string;
  name: string;
  color: string; // hex or tailwind color
}

export interface BrowserTab {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  isLoading?: boolean;
  canGoBack?: boolean;
  canGoForward?: boolean;
  historyStack?: string[];
  historyIndex?: number;
  isPinned?: boolean;
  isMuted?: boolean;
  isSuspended?: boolean;
  groupId?: string;
  lastActive: number;
  previewThumbnail?: string;
  customZoom?: number;
}

export interface LinkBookmark {
  id: string;
  type: 'link';
  url: string;
  title: string;
  description?: string;
  favicon?: string;
  folderId?: string;
  tags: string[];
  createdAt: number;
  lastVisited?: number;
  visitCount?: number;
  isPinned?: boolean;
}

export interface VideoBookmark {
  id: string;
  type: 'video';
  url: string;
  title: string;
  channelOrAuthor?: string;
  duration?: string; // e.g. "12:45"
  resolution?: string; // e.g. "1080p", "4K"
  thumbnailUrl: string;
  // Multiple frame URLs or animated GIF for hover preview
  previewGifUrl?: string;
  previewFrames?: string[]; // 4-6 frames played on hover
  folderId?: string;
  tags: string[];
  timestampSeconds?: number; // point where user saved or wants to resume
  notes?: string;
  createdAt: number;
  lastWatched?: number;
  watchedCount?: number;
  isFavorite?: boolean;
}

export type BookmarkItem = LinkBookmark | VideoBookmark;

export interface BookmarkFolder {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  parentId?: string | null;
  createdAt: number;
  isProtected?: boolean; // locked with PIN
}

export interface HistoryItem {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  timestamp: number;
  category: HistoryCategory;
  folderId?: string;
  searchQuery?: string;
  thumbnailUrl?: string;
  isPrivate?: boolean;
  durationSpentSeconds?: number;
}

export interface SpeedDialShortcut {
  id: string;
  title: string;
  url: string;
  icon?: string;
  color?: string;
  folderId?: string;
  position: number;
  clicks: number;
}

export interface AdBlockStats {
  totalBlocked: number;
  adsBlocked: number;
  trackersBlocked: number;
  popupsBlocked: number;
  bandwidthSavedMb: number;
  estimatedTimeSavedSec: number;
  enabled: boolean;
  antiTrackerEnabled: boolean;
  popupsBlockedEnabled: boolean;
  whitelist: string[];
}

export interface BrowserSettings {
  defaultSearchEngine: SearchEngine;
  homePageUrl: string;
  theme: 'dark' | 'light' | 'amoled' | 'cyberpunk' | 'nord';
  accentColor: string;
  enableAdBlocker: boolean;
  enableAntiBlock: boolean;
  enableAntiTracking: boolean;
  enablePrivateMode: boolean;
  privateModePassword?: string;
  hardwareAcceleration: boolean;
  autoSaveSession: boolean;
  saveTabsOnExit: boolean;
  enableReaderMode: boolean;
  customUserAgent: 'default' | 'mobile' | 'desktop' | 'tablet';
  zoomLevel: number;
  showBookmarksBar: boolean;
  showTabPreviews: boolean;
  hibernateInactiveTabsAfterMinutes: number;
  enableVoiceSearch: boolean;
  downloadFolder: string;
}

export interface BrowserNote {
  id: string;
  title: string;
  content: string;
  url?: string;
  createdAt: number;
  updatedAt: number;
}

export interface DownloadItem {
  id: string;
  filename: string;
  url: string;
  sizeBytes: number;
  progress: number;
  status: 'downloading' | 'completed' | 'paused' | 'error';
  timestamp: number;
}
