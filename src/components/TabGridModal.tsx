import React, { useState } from 'react';
import { 
  X, 
  Plus, 
  Search, 
  Pin, 
  Globe
} from 'lucide-react';
import { BrowserTab, TabGroup } from '../types';

interface TabGridModalProps {
  isOpen: boolean;
  tabs: BrowserTab[];
  activeTabId: string;
  tabGroups: TabGroup[];
  onClose: () => void;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string, e: React.MouseEvent) => void;
  onNewTab: () => void;
  onTogglePinTab: (tabId: string) => void;
  onToggleMuteTab: (tabId: string) => void;
}

export const TabGridModal: React.FC<TabGridModalProps> = ({
  isOpen,
  tabs,
  activeTabId,
  tabGroups: _tabGroups,
  onClose,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onTogglePinTab: _onTogglePinTab,
  onToggleMuteTab: _onToggleMuteTab
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  if (!isOpen) return null;

  const filteredTabs = tabs.filter(
    (t) =>
      t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.url.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div 
      id="tab-grid-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Visão geral de abas"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8 bg-black/85 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-5xl h-[85vh] bg-neutral-900 border border-neutral-700/80 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-neutral-100">
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-bold text-neutral-100 flex items-center gap-2">
              <span>Visão Geral de Abas Abertas</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 font-mono">
                {tabs.length} abas
              </span>
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                onNewTab();
                onClose();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Aba</span>
            </button>

            <button
              id="btn-close-tab-grid"
              onClick={onClose}
              className="p-1.5 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-neutral-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="px-6 py-3 border-b border-neutral-800 bg-neutral-900/90">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-neutral-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar entre as abas abertas..."
              className="w-full bg-neutral-950 border border-neutral-700/80 rounded-xl pl-9 pr-4 py-2 text-xs text-neutral-100 placeholder-neutral-500 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Grid of Tabs */}
        <div className="flex-1 p-6 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTabs.map((tab) => {
              const isActive = tab.id === activeTabId;

              return (
                <div
                  key={tab.id}
                  onClick={() => {
                    onSelectTab(tab.id);
                    onClose();
                  }}
                  className={`group relative bg-neutral-950 border rounded-2xl overflow-hidden cursor-pointer transition-all duration-200 hover:scale-[1.02] shadow-md ${
                    isActive ? 'border-blue-500 ring-2 ring-blue-500/20 shadow-blue-500/10' : 'border-neutral-800 hover:border-neutral-700'
                  }`}
                >
                  {/* Card Top Titlebar */}
                  <div className="flex items-center justify-between px-3 py-2 bg-neutral-900/90 border-b border-neutral-800">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {tab.favicon && tab.favicon.trim() !== '' ? (
                        <img src={tab.favicon} alt="" className="w-3.5 h-3.5 object-contain" />
                      ) : (
                        <Globe className="w-3.5 h-3.5 text-neutral-400" />
                      )}
                      <span className="text-xs font-semibold text-neutral-200 truncate">
                        {tab.title || (tab.url === 'about:home' ? 'Nova Guia' : tab.url)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {tab.isPinned && <Pin className="w-3 h-3 text-blue-400" />}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onCloseTab(tab.id, e);
                        }}
                        className="p-1 rounded-full text-neutral-500 hover:text-red-400 hover:bg-neutral-800 transition-colors"
                        title="Fechar Aba"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Thumbnail Preview Area */}
                  <div className="aspect-video bg-neutral-900/60 flex items-center justify-center p-4">
                    {tab.previewThumbnail && tab.previewThumbnail.trim() !== '' ? (
                      <img src={tab.previewThumbnail} alt="" className="w-full h-full object-cover rounded-lg" />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-neutral-500">
                        <Globe className="w-6 h-6 opacity-40" />
                        <span className="text-[11px] font-mono truncate max-w-[200px]">{tab.url}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
