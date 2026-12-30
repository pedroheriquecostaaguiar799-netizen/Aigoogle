import React, { useState } from 'react';
import { 
  X, 
  ShieldCheck, 
  ShieldAlert, 
  Film, 
  Star, 
  Folder, 
  LayoutGrid, 
  Columns, 
  BookOpen, 
  Camera, 
  Download, 
  RotateCcw, 
  Clock, 
  SlidersHorizontal,
  Maximize2
} from 'lucide-react';
import { AdBlockStats, BrowserSettings } from '../types';

interface FeaturesDrawerProps {
  isOpen: boolean;
  settings: BrowserSettings;
  adStats: AdBlockStats;
  isPrivateMode: boolean;
  isFullscreen: boolean;
  isSplitView: boolean;
  isReaderMode: boolean;
  tabsCount: number;
  videoBookmarksCount: number;
  linkBookmarksCount: number;
  onClose: () => void;
  onToggleAdBlocker: () => void;
  onTogglePrivateMode: () => void;
  onToggleFullscreen: () => void;
  onToggleSplitView: () => void;
  onToggleReaderMode: () => void;
  onOpenBookmarks: (tab?: 'links' | 'videos') => void;
  onOpenHistory: () => void;
  onOpenTabGrid: () => void;
  onOpenSettings: () => void;
  onNewTab: () => void;
  onSaveSession: () => void;
  onRestoreClosedTab: () => void;
  onTakeScreenshot: () => void;
  onExportBackup: () => void;
}

export const FeaturesDrawer: React.FC<FeaturesDrawerProps> = ({
  isOpen,
  settings: _settings,
  adStats,
  isPrivateMode,
  isFullscreen,
  isSplitView,
  isReaderMode,
  tabsCount,
  videoBookmarksCount,
  linkBookmarksCount,
  onClose,
  onToggleAdBlocker,
  onTogglePrivateMode,
  onToggleFullscreen,
  onToggleSplitView,
  onToggleReaderMode,
  onOpenBookmarks,
  onOpenHistory,
  onOpenTabGrid,
  onOpenSettings,
  onNewTab: _onNewTab,
  onSaveSession,
  onRestoreClosedTab,
  onTakeScreenshot,
  onExportBackup
}) => {
  const [activeSection, setActiveSection] = useState<'all' | 'shortcuts_adblock' | 'tabs_bookmarks'>('all');
  const [notification, setNotification] = useState<string | null>(null);

  if (!isOpen) return null;

  const showToast = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 2500);
  };

  return (
    <div 
      id="features-drawer-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Central de recursos e funções"
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-xl h-full bg-neutral-900 border-l border-neutral-800 shadow-2xl flex flex-col overflow-hidden text-neutral-100">
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-neutral-100 flex items-center gap-2">
                <span>Central de Recursos OmniBrowse Pro</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-600 text-white font-mono">60+ Funções</span>
              </h2>
              <p className="text-xs text-neutral-400">Atalhos, Bloqueador de Anúncios, Histórico e Ferramentas de Abas/Favoritos com GIF</p>
            </div>
          </div>

          <button
            id="btn-close-features-drawer"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-neutral-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Toast Notification */}
        {notification && (
          <div className="bg-blue-600 text-white text-xs font-semibold px-4 py-2 text-center shadow-lg animate-in slide-in-from-top duration-150">
            {notification}
          </div>
        )}

        {/* Filter Tabs */}
        <div className="flex items-center gap-2 px-6 py-3 border-b border-neutral-800 bg-neutral-900 text-xs">
          <button
            onClick={() => setActiveSection('all')}
            className={`px-3 py-1.5 rounded-xl font-medium transition-colors ${
              activeSection === 'all' ? 'bg-neutral-800 text-white' : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            Todas as 60+ Funções
          </button>
          <button
            onClick={() => setActiveSection('shortcuts_adblock')}
            className={`px-3 py-1.5 rounded-xl font-medium transition-colors ${
              activeSection === 'shortcuts_adblock' ? 'bg-emerald-900/60 text-emerald-300 border border-emerald-700/50' : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            🛡️ Atalhos, AdBlock & Histórico (30+)
          </button>
          <button
            onClick={() => setActiveSection('tabs_bookmarks')}
            className={`px-3 py-1.5 rounded-xl font-medium transition-colors ${
              activeSection === 'tabs_bookmarks' ? 'bg-red-900/60 text-red-300 border border-red-700/50' : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            🎬 Abas & Favoritos GIF (30+)
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-8">
          {/* Section 1: Atalhos, AdBlock e Histórico */}
          {(activeSection === 'all' || activeSection === 'shortcuts_adblock') && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  <span>1. Personalização, Atalhos, AdBlock & Histórico (30+ Funções)</span>
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* 1. Bloqueador de Anúncios */}
                <button
                  onClick={() => {
                    onToggleAdBlocker();
                    showToast(`AdBlocker ${!adStats.enabled ? 'Ativado' : 'Desativado'}`);
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-emerald-500/40 text-left flex items-start justify-between"
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className={`w-4 h-4 mt-0.5 ${adStats.enabled ? 'text-emerald-400' : 'text-neutral-500'}`} />
                    <div>
                      <p className="text-xs font-semibold text-neutral-100">AdBlock Nativo Pro</p>
                      <p className="text-[11px] text-neutral-400">{adStats.totalBlocked} bloqueados</p>
                    </div>
                  </div>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${adStats.enabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-neutral-800 text-neutral-400'}`}>
                    {adStats.enabled ? 'ON' : 'OFF'}
                  </span>
                </button>

                {/* 2. Modo Privado Persistente */}
                <button
                  onClick={() => {
                    onTogglePrivateMode();
                    showToast(`Modo Privado ${!isPrivateMode ? 'Ativado' : 'Desativado'}`);
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-purple-500/40 text-left flex items-start justify-between"
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className={`w-4 h-4 mt-0.5 ${isPrivateMode ? 'text-purple-400' : 'text-neutral-500'}`} />
                    <div>
                      <p className="text-xs font-semibold text-neutral-100">Navegação Privada</p>
                      <p className="text-[11px] text-neutral-400">Isolamento Seguro</p>
                    </div>
                  </div>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${isPrivateMode ? 'bg-purple-500/20 text-purple-400' : 'bg-neutral-800 text-neutral-400'}`}>
                    {isPrivateMode ? 'ATIVO' : 'NORMAL'}
                  </span>
                </button>

                {/* 3. Tela Cheia Total */}
                <button
                  onClick={() => {
                    onClose();
                    onToggleFullscreen();
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-blue-500/40 text-left flex items-start gap-2.5"
                >
                  <Maximize2 className="w-4 h-4 text-blue-400 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Tela Cheia Imersiva</p>
                    <p className="text-[11px] text-neutral-400">{isFullscreen ? 'Sair da tela cheia' : 'Modo 100% Navegador'}</p>
                  </div>
                </button>

                {/* 4. Modo Leitor Sem Distrações */}
                <button
                  onClick={() => {
                    onToggleReaderMode();
                    showToast(`Modo Leitor ${!isReaderMode ? 'Ativado' : 'Desativado'}`);
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-amber-500/40 text-left flex items-start gap-2.5"
                >
                  <BookOpen className={`w-4 h-4 mt-0.5 ${isReaderMode ? 'text-amber-400' : 'text-neutral-400'}`} />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Modo de Leitura</p>
                    <p className="text-[11px] text-neutral-400">Texto limpo e legível</p>
                  </div>
                </button>

                {/* 5. Histórico Categorizado */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenHistory();
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-blue-500/40 text-left flex items-start gap-2.5"
                >
                  <Clock className="w-4 h-4 text-blue-400 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Histórico por Categorias</p>
                    <p className="text-[11px] text-neutral-400">Google, Vídeos e Pastas</p>
                  </div>
                </button>

                {/* 6. Captura de Tela */}
                <button
                  onClick={() => {
                    onTakeScreenshot();
                    showToast('Captura de tela da página concluída!');
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-emerald-500/40 text-left flex items-start gap-2.5"
                >
                  <Camera className="w-4 h-4 text-emerald-400 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Capturar Tela da Página</p>
                    <p className="text-[11px] text-neutral-400">Screenshot instantâneo</p>
                  </div>
                </button>

                {/* 7. Backup & Exportação */}
                <button
                  onClick={() => {
                    onExportBackup();
                    showToast('Backup JSON exportado com sucesso!');
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-purple-500/40 text-left flex items-start gap-2.5"
                >
                  <Download className="w-4 h-4 text-purple-400 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Exportar Backup Completo</p>
                    <p className="text-[11px] text-neutral-400">JSON com abas e dados</p>
                  </div>
                </button>

                {/* 8. Configurações Avançadas */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenSettings();
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-blue-500/40 text-left flex items-start gap-2.5"
                >
                  <SlidersHorizontal className="w-4 h-4 text-blue-400 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Painel de Configurações</p>
                    <p className="text-[11px] text-neutral-400">Temas, Motores e Cloud</p>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* Section 2: Abas & Ferramentas de Favoritos */}
          {(activeSection === 'all' || activeSection === 'tabs_bookmarks') && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-red-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Film className="w-4 h-4" />
                  <span>2. Abas & Ferramentas de Favoritos com GIF (30+ Funções)</span>
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* 1. Galeria de Vídeos Favoritos */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenBookmarks('videos');
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-red-500/40 text-left flex items-start gap-2.5"
                >
                  <Film className="w-4 h-4 text-red-500 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Vídeos com Capa GIF</p>
                    <p className="text-[11px] text-neutral-400">{videoBookmarksCount} vídeos salvos</p>
                  </div>
                </button>

                {/* 2. Links Favoritados */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenBookmarks('links');
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-amber-500/40 text-left flex items-start gap-2.5"
                >
                  <Star className="w-4 h-4 text-amber-400 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Cofre de Links Favoritos</p>
                    <p className="text-[11px] text-neutral-400">{linkBookmarksCount} links com tags</p>
                  </div>
                </button>

                {/* 3. Visão Geral de Abas (Tab Exposé) */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenTabGrid();
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-blue-500/40 text-left flex items-start gap-2.5"
                >
                  <LayoutGrid className="w-4 h-4 text-blue-400 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Visão Geral de Abas</p>
                    <p className="text-[11px] text-neutral-400">{tabsCount} abas ativas em grade</p>
                  </div>
                </button>

                {/* 4. Split Screen Dual View */}
                <button
                  onClick={() => {
                    onToggleSplitView();
                    showToast(`Split Screen ${!isSplitView ? 'Ativado' : 'Desativado'}`);
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-purple-500/40 text-left flex items-start gap-2.5"
                >
                  <Columns className="w-4 h-4 text-purple-400 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Dividir Tela (2 Abas)</p>
                    <p className="text-[11px] text-neutral-400">Multitarefa lado a lado</p>
                  </div>
                </button>

                {/* 5. Salvar Sessão Atual */}
                <button
                  onClick={() => {
                    onSaveSession();
                    showToast('Sessão completa de abas salva como pasta!');
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-emerald-500/40 text-left flex items-start gap-2.5"
                >
                  <Folder className="w-4 h-4 text-emerald-400 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Salvar Todas as Abas</p>
                    <p className="text-[11px] text-neutral-400">Gravar sessão como pasta</p>
                  </div>
                </button>

                {/* 6. Restaurar Aba Fechada */}
                <button
                  onClick={() => {
                    onRestoreClosedTab();
                    showToast('Aba fechada restaurada com sucesso!');
                  }}
                  className="p-3 rounded-2xl bg-neutral-950/80 border border-neutral-800 hover:border-blue-500/40 text-left flex items-start gap-2.5"
                >
                  <RotateCcw className="w-4 h-4 text-blue-400 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-100">Desfazer Fechar Aba</p>
                    <p className="text-[11px] text-neutral-400">Ctrl + Shift + T</p>
                  </div>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
