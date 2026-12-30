import React, { useState, useEffect, useRef } from 'react';
import { 
  ArrowLeft, 
  ArrowRight, 
  RotateCw, 
  Home, 
  Lock, 
  Search, 
  Star, 
  Film, 
  ShieldCheck, 
  ShieldAlert, 
  Mic, 
  MicOff, 
  Bookmark, 
  History, 
  SlidersHorizontal,
  Cloud,
  X
} from 'lucide-react';
import { SearchEngine, AdBlockStats, HistoryItem } from '../types';
import { auth, signInWithPopup, googleProvider, signOut, type User } from '../firebase';

interface OmniboxProps {
  currentUrl: string;
  pageTitle: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  searchEngine: SearchEngine;
  adStats: AdBlockStats;
  isPrivateMode: boolean;
  isFullscreen: boolean;
  isCurrentUrlLinkBookmarked: boolean;
  isCurrentUrlVideoBookmarked: boolean;
  isVideoPage: boolean;
  historySuggestions: HistoryItem[];
  user: User | null;
  onNavigate: (url: string) => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onReload: () => void;
  onGoHome: () => void;
  onChangeSearchEngine: (engine: SearchEngine) => void;
  onToggleAdBlocker: () => void;
  onTogglePrivateMode: () => void;
  onToggleFullscreen: () => void;
  onBookmarkCurrentLink: () => void;
  onBookmarkCurrentVideo: () => void;
  onOpenBookmarksModal: (initialTab?: 'links' | 'videos') => void;
  onOpenHistoryModal: () => void;
  onOpenFeaturesDrawer: () => void;
  onOpenSettingsModal: () => void;
}

export const Omnibox: React.FC<OmniboxProps> = ({
  currentUrl,
  pageTitle: _pageTitle,
  isLoading,
  canGoBack,
  canGoForward,
  searchEngine,
  adStats,
  isPrivateMode,
  isFullscreen: _isFullscreen,
  isCurrentUrlLinkBookmarked,
  isCurrentUrlVideoBookmarked,
  isVideoPage,
  historySuggestions,
  user,
  onNavigate,
  onGoBack,
  onGoForward,
  onReload,
  onGoHome,
  onChangeSearchEngine,
  onToggleAdBlocker,
  onTogglePrivateMode,
  onToggleFullscreen: _onToggleFullscreen,
  onBookmarkCurrentLink,
  onBookmarkCurrentVideo,
  onOpenBookmarksModal,
  onOpenHistoryModal,
  onOpenFeaturesDrawer,
  onOpenSettingsModal
}) => {
  const [inputValue, setInputValue] = useState(currentUrl === 'about:home' ? '' : currentUrl);
  const [isFocused, setIsFocused] = useState(false);
  const [showEngineDropdown, setShowEngineDropdown] = useState(false);
  const [showAdBlockMenu, setShowAdBlockMenu] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setInputValue(currentUrl === 'about:home' ? '' : currentUrl);
  }, [currentUrl]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputValue.trim()) return;

    let targetUrl = inputValue.trim();

    // If looks like search term rather than URL
    const hasDomainPattern = /^https?:\/\//i.test(targetUrl) || /^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(targetUrl);

    if (hasDomainPattern) {
      if (!/^https?:\/\//i.test(targetUrl)) {
        targetUrl = 'https://' + targetUrl;
      }
    } else {
      // Execute query with selected engine (Google as default)
      if (searchEngine === 'google') {
        targetUrl = `https://www.google.com/search?q=${encodeURIComponent(targetUrl)}`;
      } else if (searchEngine === 'youtube') {
        targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(targetUrl)}`;
      } else if (searchEngine === 'bing') {
        targetUrl = `https://www.bing.com/search?q=${encodeURIComponent(targetUrl)}`;
      } else if (searchEngine === 'duckduckgo') {
        targetUrl = `https://duckduckgo.com/?q=${encodeURIComponent(targetUrl)}`;
      } else if (searchEngine === 'brave') {
        targetUrl = `https://search.brave.com/search?q=${encodeURIComponent(targetUrl)}`;
      } else {
        targetUrl = `https://www.ecosia.org/search?q=${encodeURIComponent(targetUrl)}`;
      }
    }

    onNavigate(targetUrl);
    setIsFocused(false);
    inputRef.current?.blur();
  };

  // Voice Search Web Speech API integration
  const handleToggleVoiceSearch = () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      alert('Seu navegador atual não suporta a API de reconhecimento de voz. Digite na barra de busca.');
      return;
    }

    try {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const recognition = new SpeechRecognition();
      recognition.lang = 'pt-BR';
      recognition.interimResults = false;

      if (!isListening) {
        setIsListening(true);
        recognition.start();

        recognition.onresult = (event: any) => {
          const transcript = event.results[0][0].transcript;
          setInputValue(transcript);
          setIsListening(false);
          onNavigate(`https://www.google.com/search?q=${encodeURIComponent(transcript)}`);
        };

        recognition.onerror = () => {
          setIsListening(false);
        };

        recognition.onend = () => {
          setIsListening(false);
        };
      } else {
        setIsListening(false);
      }
    } catch {
      setIsListening(false);
    }
  };

  const handleGoogleAuth = async () => {
    try {
      if (user) {
        await signOut(auth);
      } else {
        await signInWithPopup(auth, googleProvider);
      }
    } catch (err: any) {
      console.warn('Auth action:', err?.message || err);
    }
  };

  return (
    <nav 
      id="browser-omnibox-toolbar"
      aria-label="Barra de navegação e endereço"
      className={`relative w-full px-2 sm:px-3 py-1.5 sm:py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 sm:gap-2 border-b select-none transition-colors duration-200 z-30 ${
        isPrivateMode 
          ? 'bg-neutral-900 border-purple-900/60' 
          : 'bg-neutral-950 border-neutral-800'
      }`}
    >
      {/* Navigation Buttons */}
      <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
        <button
          id="btn-nav-back"
          onClick={onGoBack}
          disabled={!canGoBack}
          aria-label="Voltar para a página anterior"
          className="p-1.5 rounded-lg text-neutral-300 hover:bg-neutral-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
          title="Voltar (Alt + Seta Esquerda)"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <button
          id="btn-nav-forward"
          onClick={onGoForward}
          disabled={!canGoForward}
          aria-label="Avançar para a próxima página"
          className="p-1.5 rounded-lg text-neutral-300 hover:bg-neutral-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
          title="Avançar (Alt + Seta Direita)"
        >
          <ArrowRight className="w-4 h-4" />
        </button>

        <button
          id="btn-nav-reload"
          onClick={onReload}
          aria-label="Recarregar página"
          className={`p-1.5 rounded-lg text-neutral-300 hover:bg-neutral-800 transition-colors ${isLoading ? 'animate-spin text-blue-400' : ''}`}
          title="Recarregar página (Ctrl + R)"
        >
          <RotateCw className="w-4 h-4" />
        </button>

        <button
          id="btn-nav-home"
          onClick={onGoHome}
          aria-label="Página inicial"
          className="p-1.5 rounded-lg text-neutral-300 hover:bg-neutral-800 transition-colors"
          title="Página Inicial do Navegador"
        >
          <Home className="w-4 h-4" />
        </button>
      </div>

      {/* Omnibox Address & Search Input */}
      <div className="order-last sm:order-none w-full sm:w-auto sm:flex-1 relative flex items-center min-w-0">
        <form 
          onSubmit={handleSubmit}
          className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-full border transition-all duration-200 ${
            isFocused 
              ? isPrivateMode
                ? 'bg-neutral-900 border-purple-500 shadow-lg ring-2 ring-purple-500/20'
                : 'bg-neutral-900 border-blue-500 shadow-lg ring-2 ring-blue-500/20'
              : 'bg-neutral-900/80 border-neutral-700/80 hover:border-neutral-600'
          }`}
        >
          {/* Search Engine Selector Button */}
          <div className="relative">
            <button
              id="btn-search-engine-selector"
              type="button"
              onClick={() => setShowEngineDropdown(!showEngineDropdown)}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-neutral-800 text-neutral-300 hover:bg-neutral-700 transition-colors"
              title={`Motor de busca atual: ${searchEngine.toUpperCase()}`}
            >
              <Search className="w-3 h-3 text-blue-400" />
              <span className="font-semibold uppercase tracking-wider text-[10px]">{searchEngine}</span>
            </button>

            {showEngineDropdown && (
              <div 
                className="absolute top-8 left-0 z-50 bg-neutral-900 border border-neutral-700 rounded-xl shadow-2xl p-1.5 w-44 animate-in fade-in zoom-in-95 duration-100"
              >
                <p className="text-[10px] font-semibold text-neutral-400 px-2 py-1 uppercase tracking-wider">Motor de Busca</p>
                {[
                  { id: 'google', name: 'Google Search' },
                  { id: 'youtube', name: 'YouTube Vídeos' },
                  { id: 'duckduckgo', name: 'DuckDuckGo Privado' },
                  { id: 'bing', name: 'Microsoft Bing' },
                  { id: 'brave', name: 'Brave Search' },
                  { id: 'ecosia', name: 'Ecosia' }
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onChangeSearchEngine(item.id as SearchEngine);
                      setShowEngineDropdown(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 text-xs rounded-lg flex items-center justify-between ${
                      searchEngine === item.id ? 'bg-blue-600 text-white font-medium' : 'hover:bg-neutral-800 text-neutral-300'
                    }`}
                  >
                    <span>{item.name}</span>
                    {searchEngine === item.id && <span className="text-[10px]">✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Security SSL Lock Icon */}
          <span title="Conexão Segura e Criptografada SSL" className="shrink-0 flex items-center">
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
          </span>

          {/* Text Input */}
          <input
            ref={inputRef}
            id="omnibox-search-input"
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setTimeout(() => setIsFocused(false), 200)}
            placeholder="Pesquise no Google ou digite um endereço URL..."
            className="w-full bg-transparent text-sm text-neutral-100 placeholder-neutral-500 focus:outline-none font-sans"
          />

          {/* Clear input button */}
          {inputValue && (
            <button
              id="btn-clear-omnibox"
              type="button"
              onClick={() => {
                setInputValue('');
                inputRef.current?.focus();
              }}
              className="p-1 text-neutral-500 hover:text-neutral-200"
              title="Limpar"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Voice Search Mic */}
          <button
            id="btn-voice-search"
            type="button"
            onClick={handleToggleVoiceSearch}
            className={`p-1 rounded-full transition-colors ${
              isListening ? 'bg-red-600 text-white animate-pulse' : 'text-neutral-400 hover:text-neutral-100'
            }`}
            title="Pesquisa por Voz no Google"
          >
            {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </button>
        </form>

        {/* Live History & Search Suggestions Dropdown */}
        {isFocused && (
          <div className="absolute top-12 left-0 right-0 z-50 bg-neutral-900 border border-neutral-700 rounded-2xl shadow-2xl p-2 animate-in fade-in zoom-in-95 duration-100 max-h-80 overflow-y-auto">
            <div className="flex items-center justify-between px-3 py-1 text-[11px] text-neutral-400 border-b border-neutral-800 mb-1">
              <span>Sugestões Rápidas e Histórico Recente</span>
              <span className="text-[10px] text-blue-400">Pressione Enter para Buscar</span>
            </div>

            {inputValue && (
              <button
                type="button"
                onMouseDown={() => {
                  onNavigate(`https://www.google.com/search?q=${encodeURIComponent(inputValue)}`);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left hover:bg-neutral-800 text-neutral-200 text-xs font-medium"
              >
                <Search className="w-4 h-4 text-blue-400 shrink-0" />
                <span className="truncate">Pesquisar "<strong>{inputValue}</strong>" no Google</span>
              </button>
            )}

            {historySuggestions.slice(0, 6).map((item) => (
              <button
                key={item.id}
                type="button"
                onMouseDown={() => onNavigate(item.url)}
                className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-left hover:bg-neutral-800 text-neutral-300 text-xs"
              >
                {item.category === 'video' ? (
                  <Film className="w-4 h-4 text-red-400 shrink-0" />
                ) : item.category === 'search' ? (
                  <Search className="w-4 h-4 text-amber-400 shrink-0" />
                ) : (
                  <History className="w-4 h-4 text-neutral-400 shrink-0" />
                )}
                <div className="flex flex-col truncate flex-1">
                  <span className="truncate text-neutral-200 font-medium">{item.title}</span>
                  <span className="truncate text-[10px] text-neutral-500 font-mono">{item.url}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Right Action Tools: Favorite Link, Favorite Video, AdBlock Shield, Fullscreen, Menu */}
      <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
        {/* Dedicated Favorite LINK Button */}
        <button
          id="btn-favorite-link"
          onClick={onBookmarkCurrentLink}
          className={`flex items-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
            isCurrentUrlLinkBookmarked 
              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40 shadow-sm' 
              : 'hover:bg-neutral-800 text-neutral-400 hover:text-amber-400'
          }`}
          title={isCurrentUrlLinkBookmarked ? "Link já está nos Favoritos (Clique para gerenciar)" : "Favoritar Link da Página"}
        >
          <Star className={`w-4 h-4 ${isCurrentUrlLinkBookmarked ? 'fill-amber-400 text-amber-400' : ''}`} />
          <span className="hidden xl:inline text-[11px]">Link</span>
        </button>

        {/* Dedicated Favorite VIDEO Button (Distinct with animated thumbnail support) */}
        <button
          id="btn-favorite-video"
          onClick={onBookmarkCurrentVideo}
          className={`relative flex items-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
            isCurrentUrlVideoBookmarked 
              ? 'bg-red-500/20 text-red-400 border border-red-500/40 shadow-sm' 
              : isVideoPage 
                ? 'bg-red-950/70 text-red-400 border border-red-800/80 hover:bg-red-900/60 animate-pulse'
                : 'hover:bg-neutral-800 text-neutral-400 hover:text-red-400'
          }`}
          title={isCurrentUrlVideoBookmarked ? "Vídeo salvo com Capa/GIF dinâmico!" : "Favoritar Vídeo (Salvar com capa animada e GIF)"}
        >
          <Film className={`w-4 h-4 ${isCurrentUrlVideoBookmarked ? 'fill-red-400 text-red-400' : ''}`} />
          <span className="hidden xl:inline text-[11px]">Vídeo</span>
          {isVideoPage && !isCurrentUrlVideoBookmarked && (
            <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-red-500 animate-ping" />
          )}
        </button>

        {/* Open Bookmarks Hub */}
        <button
          id="btn-open-bookmarks-hub"
          onClick={() => onOpenBookmarksModal('videos')}
          className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-300 hover:text-white transition-colors"
          title="Abrir Central de Favoritos (Vídeos com GIF & Links)"
        >
          <Bookmark className="w-4 h-4" />
        </button>

        {/* Open History Hub */}
        <button
          id="btn-open-history-hub"
          onClick={onOpenHistoryModal}
          className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-300 hover:text-white transition-colors"
          title="Abrir Histórico Categorizado por Pastas"
        >
          <History className="w-4 h-4" />
        </button>

        {/* AdBlocker Native Shield Toggle with Counter */}
        <div className="relative">
          <button
            id="btn-adblocker-shield"
            onClick={() => setShowAdBlockMenu(!showAdBlockMenu)}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border transition-colors ${
              adStats.enabled 
                ? 'bg-emerald-950/70 border-emerald-800/80 text-emerald-400' 
                : 'bg-neutral-900 border-neutral-800 text-neutral-500 hover:text-neutral-300'
            }`}
            title={`Bloqueador de Anúncios Nativo: ${adStats.enabled ? 'Ativo' : 'Desativado'} (${adStats.totalBlocked} bloqueados)`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="text-[10px] font-mono font-bold">{adStats.totalBlocked}</span>
          </button>

          {showAdBlockMenu && (
            <div className="absolute right-0 top-10 z-50 bg-neutral-900 border border-neutral-700 rounded-2xl shadow-2xl p-3 w-64 animate-in fade-in zoom-in-95 duration-100">
              <div className="flex items-center justify-between pb-2 border-b border-neutral-800">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span className="font-semibold text-xs text-neutral-200">AdBlock Nativo Pro</span>
                </div>
                <button
                  onClick={onToggleAdBlocker}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors ${
                    adStats.enabled ? 'bg-emerald-500 text-neutral-950' : 'bg-neutral-700 text-neutral-300'
                  }`}
                >
                  {adStats.enabled ? 'LIGADO' : 'DESLIGADO'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 my-3 text-xs">
                <div className="p-2 rounded-xl bg-neutral-950/80 border border-neutral-800">
                  <span className="text-[10px] text-neutral-400 block">Anúncios</span>
                  <span className="text-base font-bold text-emerald-400">{adStats.adsBlocked}</span>
                </div>
                <div className="p-2 rounded-xl bg-neutral-950/80 border border-neutral-800">
                  <span className="text-[10px] text-neutral-400 block">Rastreadores</span>
                  <span className="text-base font-bold text-blue-400">{adStats.trackersBlocked}</span>
                </div>
                <div className="p-2 rounded-xl bg-neutral-950/80 border border-neutral-800">
                  <span className="text-[10px] text-neutral-400 block">Dados Salvos</span>
                  <span className="text-xs font-bold text-purple-400">{adStats.bandwidthSavedMb} MB</span>
                </div>
                <div className="p-2 rounded-xl bg-neutral-950/80 border border-neutral-800">
                  <span className="text-[10px] text-neutral-400 block">Tempo Salvo</span>
                  <span className="text-xs font-bold text-amber-400">{adStats.estimatedTimeSavedSec}s</span>
                </div>
              </div>

              <div className="text-[10px] text-neutral-400 flex items-center justify-between pt-1 border-t border-neutral-800">
                <span>Proteção anti-malware ativa</span>
                <button 
                  onClick={() => {
                    setShowAdBlockMenu(false);
                    onOpenSettingsModal();
                  }}
                  className="text-blue-400 hover:underline"
                >
                  Filtros
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Private Navigation Button */}
        <button
          id="btn-toggle-private-mode"
          onClick={onTogglePrivateMode}
          className={`p-1.5 rounded-lg transition-colors ${
            isPrivateMode 
              ? 'bg-purple-900 text-purple-200 ring-1 ring-purple-500' 
              : 'hover:bg-neutral-800 text-neutral-400 hover:text-purple-400'
          }`}
          title={isPrivateMode ? "Desativar Modo Privado" : "Ativar Navegação Privada Persistente"}
        >
          <ShieldAlert className="w-4 h-4" />
        </button>

        {/* Google Cloud / Auth Sync Indicator */}
        <button
          id="btn-google-auth-sync"
          onClick={handleGoogleAuth}
          className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs transition-colors ${
            user 
              ? 'bg-blue-950/60 border border-blue-800/80 text-blue-300' 
              : 'bg-neutral-900 border border-neutral-800 text-neutral-400 hover:text-neutral-200'
          }`}
          title={user ? `Sincronizado na Nuvem com: ${user.email} (Clique para sair)` : "Fazer Login com Google para Sincronizar na Nuvem"}
        >
          <Cloud className={`w-3.5 h-3.5 ${user ? 'text-blue-400' : 'text-neutral-500'}`} />
          <span className="text-[10px] hidden lg:inline max-w-[80px] truncate">
            {user ? user.displayName || 'Google User' : 'Sincronizar'}
          </span>
        </button>

        {/* All 60+ Features Drawer Menu */}
        <button
          id="btn-features-drawer-menu"
          onClick={onOpenFeaturesDrawer}
          className="p-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700/80 text-blue-400 hover:text-blue-300 transition-colors shadow-sm"
          title="Abrir Central de Recursos do Navegador (Mais de 60 Funções)"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>
      </div>
    </nav>
  );
};
