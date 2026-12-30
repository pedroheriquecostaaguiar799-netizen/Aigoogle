import React, { useState } from 'react';
import { 
  Plus, 
  X, 
  Pin, 
  VolumeX, 
  LayoutGrid, 
  ShieldAlert, 
  Globe,
  Columns,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { BrowserTab, TabGroup } from '../types';

interface BrowserHeaderProps {
  tabs: BrowserTab[];
  activeTabId: string;
  tabGroups: TabGroup[];
  isPrivateMode: boolean;
  isFullscreen: boolean;
  isSplitView: boolean;
  onSelectTab: (tabId: string) => void;
  onNewTab: (url?: string) => void;
  onCloseTab: (tabId: string, e: React.MouseEvent) => void;
  onTogglePinTab: (tabId: string) => void;
  onToggleMuteTab: (tabId: string) => void;
  onToggleFullscreen: () => void;
  onOpenTabGrid: () => void;
  onToggleSplitView: () => void;
  onAssignGroup: (tabId: string, groupId?: string) => void;
}

export const BrowserHeader: React.FC<BrowserHeaderProps> = ({
  tabs,
  activeTabId,
  tabGroups,
  isPrivateMode,
  isFullscreen,
  isSplitView,
  onSelectTab,
  onNewTab,
  onCloseTab,
  onTogglePinTab: _onTogglePinTab,
  onToggleMuteTab,
  onToggleFullscreen,
  onOpenTabGrid,
  onToggleSplitView,
  onAssignGroup: _onAssignGroup
}) => {
  const [hoveredTabId, setHoveredTabId] = useState<string | null>(null);

  return (
    <header 
      id="browser-window-header"
      aria-label="Barra de abas do navegador"
      className={`w-full select-none flex flex-col border-b transition-colors duration-200 ${
        isPrivateMode 
          ? 'bg-neutral-950 border-purple-900/60 text-purple-100' 
          : 'bg-neutral-900/90 backdrop-blur-md border-neutral-800 text-neutral-200'
      }`}
    >
      {/* Top Window Strip / System Bar */}
      <div className="flex items-center justify-between px-3 py-1.5 text-xs text-neutral-400 border-b border-neutral-800/50">
        <div className="flex items-center gap-2">
          {/* Mac-style colored window dots */}
          <div className="flex items-center gap-1.5 mr-2">
            <button 
              id="btn-win-close"
              aria-label="Fechar janela"
              className="w-3 h-3 rounded-full bg-red-500/80 hover:bg-red-500 transition-colors" 
              title="Fechar janela"
            />
            <button 
              id="btn-win-min"
              aria-label="Minimizar janela"
              className="w-3 h-3 rounded-full bg-amber-500/80 hover:bg-amber-500 transition-colors" 
              title="Minimizar"
            />
            <button 
              id="btn-win-max"
              aria-label="Alternar tela cheia"
              onClick={onToggleFullscreen} 
              className="w-3 h-3 rounded-full bg-emerald-500/80 hover:bg-emerald-500 transition-colors" 
              title="Tela cheia"
            />
          </div>

          <div className="flex items-center gap-1 font-semibold text-neutral-300">
            <span className="text-blue-500 font-extrabold tracking-tight">OmniBrowse</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400 font-mono font-medium">PRO</span>
          </div>

          {isPrivateMode && (
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-purple-900/60 border border-purple-700/50 text-purple-300 text-[11px] font-medium animate-pulse">
              <ShieldAlert className="w-3 h-3 text-purple-400" />
              <span>Navegação Privada Persistente</span>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5">
          <button
            id="btn-header-split-view"
            onClick={onToggleSplitView}
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] transition-colors ${
              isSplitView 
                ? 'bg-blue-600 text-white shadow-sm' 
                : 'hover:bg-neutral-800 text-neutral-400 hover:text-neutral-200'
            }`}
            title="Dividir tela com 2 abas (Split Screen)"
          >
            <Columns className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Split View</span>
          </button>

          <button
            id="btn-header-tab-grid"
            onClick={onOpenTabGrid}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] hover:bg-neutral-800 text-neutral-400 hover:text-neutral-200 transition-colors"
            title="Visão geral de abas em grade (Tab Exposé)"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Abas ({tabs.length})</span>
          </button>

          <button
            id="btn-header-fullscreen"
            onClick={onToggleFullscreen}
            className="p-1 rounded hover:bg-neutral-800 text-neutral-400 hover:text-neutral-200 transition-colors"
            title={isFullscreen ? "Sair da Tela Cheia" : "Modo Tela Cheia Total do Navegador"}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Tabs Strip */}
      <div className="flex items-center gap-1 px-2 pt-1.5 overflow-x-auto no-scrollbar relative">
        {/* Pinned and Standard Tabs */}
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const group = tabGroups.find(g => g.id === tab.groupId);

          return (
            <div
              key={tab.id}
              id={`tab-item-${tab.id}`}
              onMouseEnter={() => setHoveredTabId(tab.id)}
              onMouseLeave={() => setHoveredTabId(null)}
              onClick={() => onSelectTab(tab.id)}
              className={`group relative flex items-center gap-2 h-9 px-3 rounded-t-lg text-xs font-medium cursor-pointer transition-all duration-150 select-none ${
                tab.isPinned ? 'min-w-[42px] max-w-[48px] justify-center px-2' : 'min-w-[120px] max-w-[210px] flex-1'
              } ${
                isActive 
                  ? isPrivateMode
                    ? 'bg-neutral-900 text-purple-100 border-t-2 border-purple-500 shadow-lg'
                    : 'bg-neutral-950 text-neutral-100 border-t-2 border-blue-500 shadow-md'
                  : 'bg-neutral-900/60 text-neutral-400 hover:bg-neutral-800/80 hover:text-neutral-200 border-t-2 border-transparent'
              }`}
            >
              {/* Group color line indicator */}
              {group && (
                <div 
                  className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full" 
                  style={{ backgroundColor: group.color }}
                  title={`Grupo: ${group.name}`}
                />
              )}

              {/* Favicon or Spinner */}
              <div className="shrink-0 flex items-center justify-center w-4 h-4">
                {tab.isLoading ? (
                  <div className="w-3.5 h-3.5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                ) : tab.favicon && tab.favicon.trim() !== '' ? (
                  <img 
                    src={tab.favicon} 
                    alt="" 
                    className="w-3.5 h-3.5 object-contain rounded-sm"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none';
                    }} 
                  />
                ) : (
                  <Globe className="w-3.5 h-3.5 text-neutral-500" />
                )}
              </div>

              {/* Title (Hidden if pinned) */}
              {!tab.isPinned && (
                <span className="truncate flex-1 text-[12px]">
                  {tab.title || (tab.url === 'about:home' ? 'Nova Guia' : tab.url)}
                </span>
              )}

              {/* Action Buttons on Tab */}
              <div className="flex items-center gap-1 shrink-0">
                {tab.isMuted && (
                  <button
                    id={`btn-tab-unmute-${tab.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleMuteTab(tab.id);
                    }}
                    className="p-0.5 rounded hover:bg-neutral-700 text-red-400"
                    title="Desmutar áudio da aba"
                  >
                    <VolumeX className="w-3 h-3" />
                  </button>
                )}

                {tab.isPinned && (
                  <Pin className="w-2.5 h-2.5 text-blue-400 rotate-45" />
                )}

                {!tab.isPinned && (
                  <button
                    id={`btn-close-tab-${tab.id}`}
                    onClick={(e) => onCloseTab(tab.id, e)}
                    className="p-0.5 rounded-full text-neutral-500 hover:text-neutral-200 hover:bg-neutral-700/80 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                    title="Fechar aba (Ctrl+W)"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Hover Preview Card */}
              {hoveredTabId === tab.id && !isActive && (
                <div className="absolute top-10 left-0 z-50 p-2.5 bg-neutral-900 border border-neutral-700 rounded-lg shadow-2xl text-neutral-200 w-56 pointer-events-none animate-in fade-in zoom-in-95 duration-100">
                  <p className="font-semibold text-xs truncate mb-1">{tab.title || 'Guia do Navegador'}</p>
                  <p className="text-[10px] text-neutral-400 truncate mb-2 font-mono">{tab.url}</p>
                  <div className="w-full h-24 bg-neutral-950 rounded border border-neutral-800 flex items-center justify-center overflow-hidden">
                    {tab.previewThumbnail && tab.previewThumbnail.trim() !== '' ? (
                      <img src={tab.previewThumbnail} alt="Preview" className="w-full h-full object-cover" />
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-neutral-500 text-[10px]">
                        <Globe className="w-5 h-5 opacity-40" />
                        <span>Pré-visualização ativa</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* New Tab Button */}
        <button
          id="btn-new-tab"
          onClick={() => onNewTab()}
          className="flex items-center justify-center w-8 h-8 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-neutral-100 transition-colors shrink-0 mb-1"
          title="Abrir nova guia (Ctrl+T)"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
