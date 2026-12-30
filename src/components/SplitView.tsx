import React from 'react';
import { Columns, X } from 'lucide-react';
import { BrowserTab } from '../types';
import { BrowserViewport } from './BrowserViewport';

interface SplitViewProps {
  primaryTab: BrowserTab;
  secondaryTab: BrowserTab;
  isPrivateMode: boolean;
  isFullscreen?: boolean;
  enableAntiBlock?: boolean;
  enableAdBlocker?: boolean;
  onToggleFullscreen?: () => void;
  onSetFullscreen?: (active: boolean) => void;
  onCloseSplit: () => void;
  onNavigatePrimary: (url: string) => void;
  onNavigateSecondary: (url: string) => void;
  onBookmarkVideo: any;
  onBookmarkVideosBatch?: (videos: Array<{ url: string; title?: string; thumbnailUrl?: string; duration?: string; channelOrAuthor?: string }>) => void;
  onBookmarkLink: any;
  onPlayVideoModal: any;
  speedDialProps: any;
}

export const SplitView: React.FC<SplitViewProps> = ({
  primaryTab,
  secondaryTab,
  isPrivateMode,
  isFullscreen = false,
  enableAntiBlock = false,
  enableAdBlocker = false,
  onToggleFullscreen,
  onSetFullscreen,
  onCloseSplit,
  onNavigatePrimary,
  onNavigateSecondary,
  onBookmarkVideo,
  onBookmarkVideosBatch,
  onBookmarkLink,
  onPlayVideoModal,
  speedDialProps
}) => {
  return (
    <div className="w-full h-full flex flex-col sm:flex-row bg-neutral-950 divide-y sm:divide-y-0 sm:divide-x divide-neutral-800 relative">
      {/* Top Split View Bar (hidden in fullscreen) */}
      {!isFullscreen && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-3 py-1 rounded-full bg-neutral-900/95 border border-purple-500/50 shadow-2xl backdrop-blur-md text-xs font-semibold text-neutral-200">
          <Columns className="w-3.5 h-3.5 text-purple-400" />
          <span>Modo Tela Dividida (Split Screen Dual)</span>
          <button
            onClick={onCloseSplit}
            className="ml-2 p-1 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-white"
            title="Fechar tela dividida"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Primary Tab Viewport */}
      <div className="flex-1 h-full overflow-hidden relative flex flex-col">
        {!isFullscreen && (
          <div className="px-3 py-1 bg-neutral-900/90 border-b border-neutral-800 text-[11px] text-neutral-300 truncate font-medium">
            Aba 1: {primaryTab.title}
          </div>
        )}
        <div className="flex-1 overflow-hidden">
          <BrowserViewport
            key={primaryTab.id}
            tab={primaryTab}
            isPrivateMode={isPrivateMode}
            isReaderMode={false}
            zoomLevel={100}
            isVideoBookmarked={false}
            isLinkBookmarked={false}
            isAppFullscreen={isFullscreen}
            enableAntiBlock={enableAntiBlock}
            enableAdBlocker={enableAdBlocker}
            onToggleAppFullscreen={onToggleFullscreen}
            onSetAppFullscreen={onSetFullscreen}
            onNavigate={onNavigatePrimary}
            onBookmarkVideo={onBookmarkVideo}
            onBookmarkVideosBatch={onBookmarkVideosBatch}
            onBookmarkLink={onBookmarkLink}
            onPlayVideoModal={onPlayVideoModal}
            onUpdateTabInfo={() => {}}
            speedDialProps={speedDialProps}
          />
        </div>
      </div>

      {/* Secondary Tab Viewport */}
      <div className="flex-1 h-full overflow-hidden relative flex flex-col">
        {!isFullscreen && (
          <div className="px-3 py-1 bg-neutral-900/90 border-b border-neutral-800 text-[11px] text-neutral-300 truncate font-medium">
            Aba 2: {secondaryTab.title}
          </div>
        )}
        <div className="flex-1 overflow-hidden">
          <BrowserViewport
            key={secondaryTab.id}
            tab={secondaryTab}
            isPrivateMode={isPrivateMode}
            isReaderMode={false}
            zoomLevel={100}
            isVideoBookmarked={false}
            isLinkBookmarked={false}
            enableAntiBlock={enableAntiBlock}
            enableAdBlocker={enableAdBlocker}
            onNavigate={onNavigateSecondary}
            onBookmarkVideo={onBookmarkVideo}
            onBookmarkVideosBatch={onBookmarkVideosBatch}
            onBookmarkLink={onBookmarkLink}
            onPlayVideoModal={onPlayVideoModal}
            onUpdateTabInfo={() => {}}
            speedDialProps={speedDialProps}
          />
        </div>
      </div>
    </div>
  );
};
