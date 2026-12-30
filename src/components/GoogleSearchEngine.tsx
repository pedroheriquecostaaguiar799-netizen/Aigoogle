import React, { useState, useEffect, useRef } from 'react';
import { 
  Search, 
  X, 
  Sparkles, 
  Volume2, 
  VolumeX, 
  ExternalLink, 
  Star, 
  Play, 
  ChevronDown, 
  ChevronUp, 
  Plane, 
  MapPin, 
  Maximize2, 
  Share2, 
  Check, 
  ArrowRight,
  Film,
  Globe,
  Bookmark,
  Mic,
  MicOff,
  Camera,
  Grid,
  TrendingUp
} from 'lucide-react';

const clientSearchCache = new Map<string, { data: any; timestamp: number }>();
const CLIENT_CACHE_TTL = 5 * 60 * 1000;

interface GoogleSearchProps {
  query: string;
  initialTab?: 'all' | 'images' | 'news' | 'videos' | 'maps';
  onNavigate: (url: string) => void;
  onBookmarkLink: (url: string, title: string) => void;
  onBookmarkVideo: (videoMeta: any, timestamp?: number) => void;
}

export const GoogleSearchEngine: React.FC<GoogleSearchProps> = ({
  query: initialQuery,
  initialTab = 'all',
  onNavigate,
  onBookmarkLink,
  onBookmarkVideo
}) => {
  const [currentQuery, setCurrentQuery] = useState(initialQuery || '');
  const [activeTab, setActiveTab] = useState<'all' | 'images' | 'news' | 'videos' | 'maps'>(initialTab);
  const [searchData, setSearchData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isOverviewExpanded, setIsOverviewExpanded] = useState(true);
  const [selectedImageForLightbox, setSelectedImageForLightbox] = useState<any | null>(null);
  const [activePlayingVideo, setActivePlayingVideo] = useState<any | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [activeFilterChip, setActiveFilterChip] = useState<string>('Todos');
  const [isListening, setIsListening] = useState(false);
  const [showLensModal, setShowLensModal] = useState(false);
  const [lensImageUrl, setLensImageUrl] = useState('');
  const [showAppsMenu, setShowAppsMenu] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  // Fetch real search results from server with instant client cache + non-blocking AI enrichment
  const fetchResults = async (q: string) => {
    const cleanQ = q ? q.trim() : '';
    if (!cleanQ) {
      setIsLoading(false);
      setSearchData(null);
      return;
    }

    const cacheKey = cleanQ.toLowerCase();
    const cached = clientSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CLIENT_CACHE_TTL) {
      setSearchData(cached.data);
      setIsLoading(false);
      return;
    }

    if (abortRef.current) abortRef.current.abort();
    if (aiAbortRef.current) aiAbortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(cleanQ)}`, {
        signal: controller.signal
      });
      if (res.ok) {
        const data = await res.json();
        clientSearchCache.set(cacheKey, { data, timestamp: Date.now() });
        setSearchData(data);
        setIsLoading(false);

        // Non-blocking background AI Overview enrichment if not cached yet
        if (!data.aiOverview) {
          const aiController = new AbortController();
          aiAbortRef.current = aiController;
          fetch(`/api/search-ai?q=${encodeURIComponent(cleanQ)}`, { signal: aiController.signal })
            .then(r => (r.ok ? r.json() : null))
            .then(aiData => {
              if (aiData && aiData.available) {
                setSearchData((prev: any) => {
                  if (!prev || prev.query?.toLowerCase() !== cacheKey) return prev;
                  const enriched = {
                    ...prev,
                    aiOverview: aiData.aiOverview || prev.aiOverview,
                    peopleAlsoAsk: aiData.peopleAlsoAsk?.length ? aiData.peopleAlsoAsk : prev.peopleAlsoAsk,
                    relatedSearches: aiData.relatedSearches?.length ? aiData.relatedSearches : prev.relatedSearches
                  };
                  clientSearchCache.set(cacheKey, { data: enriched, timestamp: Date.now() });
                  return enriched;
                });
              }
            })
            .catch(() => {});
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('Search query error:', err);
      }
    } finally {
      if (abortRef.current === controller) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    const q = initialQuery ? initialQuery.trim() : '';
    setCurrentQuery(q);
    if (q) {
      fetchResults(q);
    } else {
      setSearchData(null);
      setIsLoading(false);
    }
    return () => {
      if (abortRef.current) abortRef.current.abort();
      if (aiAbortRef.current) aiAbortRef.current.abort();
    };
  }, [initialQuery]);

  // Voice Speech Recognition
  const handleToggleVoiceSearch = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert('Reconhecimento de voz não suportado neste navegador.');
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'pt-BR';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => setIsListening(true);
      recognition.onend = () => setIsListening(false);
      recognition.onerror = () => setIsListening(false);

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        if (transcript) {
          setCurrentQuery(transcript);
          onNavigate(`https://www.google.com/search?q=${encodeURIComponent(transcript.trim())}`);
        }
      };

      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  // Audio Speech Reader for AI Overview
  const handleToggleSpeak = () => {
    if (!('speechSynthesis' in window)) {
      alert('Síntese de voz não suportada.');
      return;
    }

    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }

    const textToSpeak = searchData?.aiOverview?.text || searchData?.knowledgeGraph?.overview || currentQuery;
    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    utterance.lang = 'pt-BR';
    utterance.rate = 1.0;

    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);

    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = currentQuery.trim();
    if (q) {
      onNavigate(`https://www.google.com/search?q=${encodeURIComponent(q)}`);
    }
  };

  const handleImFeelingLucky = () => {
    const q = currentQuery.trim() || 'Brasil turismo';
    onNavigate(`https://www.google.com/search?q=${encodeURIComponent(q)}`);
  };

  const handleShare = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const isSearchActive = !!currentQuery.trim() || !!initialQuery?.trim();

  // =========================================================================
  // VIEW 1: GOOGLE HOMEPAGE (When no query is specified, matching screenshot)
  // =========================================================================
  if (!isSearchActive) {
    return (
      <div className="w-full h-full bg-[#202124] text-[#e8eaed] flex flex-col justify-between select-text overflow-y-auto font-sans">
        {/* Top Navigation Bar */}
        <header className="flex items-center justify-between p-4 px-6 text-sm">
          <div className="flex items-center gap-4 text-xs text-[#bdc1c6]">
            <button onClick={() => onNavigate('https://about.google')} className="hover:underline">Sobre</button>
            <button onClick={() => onNavigate('https://store.google.com')} className="hover:underline">Loja</button>
          </div>

          <div className="flex items-center gap-4">
            <button onClick={() => onNavigate('https://mail.google.com')} className="text-xs text-[#e8eaed] hover:underline">Gmail</button>
            <button onClick={() => { setActiveTab('images'); onNavigate('https://www.google.com/imghp'); }} className="text-xs text-[#e8eaed] hover:underline">Imagens</button>
            
            {/* Google Apps 9-dots menu */}
            <div className="relative">
              <button 
                onClick={() => setShowAppsMenu(!showAppsMenu)}
                className="p-2 rounded-full hover:bg-[#303134] text-[#bdc1c6] hover:text-white transition-colors"
                title="Google Apps"
              >
                <Grid className="w-5 h-5" />
              </button>

              {showAppsMenu && (
                <div className="absolute right-0 top-11 w-64 bg-[#303134] border border-[#3c4043] rounded-2xl shadow-2xl p-3 grid grid-cols-3 gap-2 z-50 animate-in fade-in zoom-in-95">
                  {[
                    { name: 'Pesquisa', icon: '🔍', url: 'https://www.google.com' },
                    { name: 'Maps', icon: '🗺️', url: 'https://maps.google.com' },
                    { name: 'YouTube', icon: '▶️', url: 'https://www.youtube.com' },
                    { name: 'Notícias', icon: '📰', url: 'https://news.google.com' },
                    { name: 'Gmail', icon: '✉️', url: 'https://mail.google.com' },
                    { name: 'Drive', icon: '📁', url: 'https://drive.google.com' }
                  ].map((app, i) => (
                    <button
                      key={i}
                      onClick={() => { setShowAppsMenu(false); onNavigate(app.url); }}
                      className="flex flex-col items-center gap-1 p-2 rounded-xl hover:bg-[#3c4043] transition-colors"
                    >
                      <span className="text-2xl">{app.icon}</span>
                      <span className="text-[11px] text-[#e8eaed]">{app.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Profile Avatar "P" */}
            <div className="w-8 h-8 rounded-full bg-[#8c574c] text-white flex items-center justify-center font-semibold text-sm shadow-md cursor-pointer">
              P
            </div>
          </div>
        </header>

        {/* Central Search Section */}
        <main className="flex-1 flex flex-col items-center justify-center px-4 -mt-10 max-w-2xl mx-auto w-full">
          {/* Official Google Vector Logo */}
          <div className="mb-7 cursor-pointer select-none">
            <svg className="w-48 sm:w-64 h-auto" viewBox="0 0 272 92">
              <path fill="#4285F4" d="M115.75 47.18c0 12.77-9.99 22.18-22.25 22.18s-22.25-9.41-22.25-22.18C71.25 34.32 81.24 25 93.5 25s22.25 9.32 22.25 22.18zm-9.74 0c0-7.98-5.79-13.44-12.51-13.44S80.99 39.2 80.99 47.18c0 7.9 5.79 13.44 12.51 13.44s12.51-5.55 12.51-13.44z"/>
              <path fill="#EA4335" d="M163.75 47.18c0 12.77-9.99 22.18-22.25 22.18s-22.25-9.41-22.25-22.18c0-12.85 9.99-22.18 22.25-22.18s22.25 9.32 22.25 22.18zm-9.74 0c0-7.98-5.79-13.44-12.51-13.44s-12.51 5.46-12.51 13.44c0 7.9 5.79 13.44 12.51 13.44s12.51-5.55 12.51-13.44z"/>
              <path fill="#4285F4" d="M209.75 26.34v39.82c0 16.38-9.66 23.07-21.08 23.07-10.75 0-17.22-7.19-19.66-13.07l8.48-3.53c1.51 3.61 5.21 7.87 11.17 7.87 7.31 0 11.84-4.51 11.84-13v-3.19h-.34c-2.18 2.69-6.38 5.04-11.68 5.04-11.09 0-21.25-9.66-21.25-22.09 0-12.52 10.16-22.26 21.25-22.26 5.29 0 9.49 2.35 11.68 4.96h.34v-3.61h9.45zm-8.82 21c0-7.81-5.21-13.44-11.93-13.44-6.8 0-12.51 5.63-12.51 13.44 0 7.72 5.71 13.36 12.51 13.36 6.72 0 11.93-5.63 11.93-13.36z"/>
              <path fill="#34A853" d="M225 3v65h-9.5V3h9.5z"/>
              <path fill="#FBBC05" d="M262.02 54.48l7.56 5.04c-2.44 3.61-8.32 9.83-18.48 9.83-12.6 0-22.01-9.74-22.01-22.18 0-13.19 9.49-22.18 20.92-22.18 11.51 0 17.14 9.16 18.98 14.11l1.01 2.52-29.65 12.28c2.27 4.45 5.8 6.72 10.75 6.72 4.96 0 8.4-2.44 10.92-6.14zm-13.27-8.24l19.91-8.24c-1.18-2.94-4.7-5.04-8.9-5.04-5.46 0-11.09 4.87-11.01 13.28z"/>
              <path fill="#4285F4" d="M35.29 41.41V32H67c.31 1.64.47 3.58.47 5.68 0 7.06-1.93 15.79-8.15 22.01-6.05 6.3-13.78 9.66-24.02 9.66C16.32 69.35.36 53.89.36 34.68.36 15.46 16.32 0 35.3 0c10.5 0 17.98 4.12 23.6 9.49l-6.64 6.64c-4.03-3.78-9.49-6.72-16.96-6.72-13.86 0-24.7 11.17-24.7 25.03 0 13.86 10.84 25.03 24.7 25.03 8.99 0 14.11-3.61 17.39-6.89 2.66-2.66 4.41-6.46 5.1-11.65l-22.5-.52z"/>
            </svg>
          </div>

          {/* Search Box */}
          <form 
            onSubmit={handleSearchSubmit}
            className="w-full flex items-center gap-3 bg-[#202124] border border-[#5f6368] hover:border-[#3c4043] focus-within:border-transparent hover:bg-[#303134] focus-within:bg-[#303134] focus-within:shadow-[0_1px_6px_rgba(32,33,36,0.28)] rounded-full px-4 py-3 shadow-md transition-all group"
          >
            <Search className="w-5 h-5 text-[#9aa0a6] shrink-0" />

            <input
              ref={searchInputRef}
              type="text"
              value={currentQuery}
              onChange={(e) => setCurrentQuery(e.target.value)}
              placeholder="Pesquise no Google ou digite um URL"
              className="flex-1 bg-transparent text-sm text-[#e8eaed] placeholder-[#9aa0a6] focus:outline-none"
              autoFocus
            />

            {currentQuery && (
              <button 
                type="button" 
                onClick={() => setCurrentQuery('')}
                className="p-1 text-[#9aa0a6] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}

            {/* Voice Search Mic */}
            <button
              type="button"
              onClick={handleToggleVoiceSearch}
              className={`p-1.5 rounded-full transition-colors ${
                isListening ? 'bg-red-600 text-white animate-pulse' : 'text-[#9aa0a6] hover:text-[#8ab4f8]'
              }`}
              title="Pesquisa por voz"
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            {/* Google Lens Camera Button */}
            <button
              type="button"
              onClick={() => setShowLensModal(true)}
              className="p-1.5 rounded-full text-[#9aa0a6] hover:text-[#8ab4f8] transition-colors"
              title="Pesquisar por imagem com o Google Lens"
            >
              <Camera className="w-4 h-4" />
            </button>
          </form>

          {/* Action Buttons */}
          <div className="flex items-center gap-3 mt-6">
            <button
              onClick={handleSearchSubmit}
              type="button"
              className="px-4 py-2 rounded-md bg-[#303134] hover:bg-[#3c4043] border border-transparent hover:border-[#5f6368] text-xs font-medium text-[#e8eaed] transition-all"
            >
              Pesquisa Google
            </button>

            <button
              onClick={handleImFeelingLucky}
              type="button"
              className="px-4 py-2 rounded-md bg-[#303134] hover:bg-[#3c4043] border border-transparent hover:border-[#5f6368] text-xs font-medium text-[#e8eaed] transition-all"
            >
              Estou com sorte
            </button>
          </div>

          {/* Suggested Trending Topics */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
            <span className="text-[11px] text-[#9aa0a6] flex items-center gap-1 mr-1">
              <TrendingUp className="w-3.5 h-3.5 text-[#8ab4f8]" />
              Em alta:
            </span>
            {[
              'Tecnologia',
              'Notícias de Hoje',
              'Maranhão Turismo',
              'Fórmula 1',
              'Previsão do Tempo',
              'Cinema'
            ].map((tag, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setCurrentQuery(tag);
                  onNavigate(`https://www.google.com/search?q=${encodeURIComponent(tag)}`);
                }}
                className="px-3 py-1 rounded-full bg-[#303134]/80 hover:bg-[#3c4043] border border-[#3c4043] text-[11px] text-[#bdc1c6] hover:text-[#8ab4f8] transition-colors"
              >
                {tag}
              </button>
            ))}
          </div>

          {/* Language Availability */}
          <div className="mt-6 text-xs text-[#bdc1c6]">
            Disponibilizado pelo Google em: <span className="text-[#8ab4f8] hover:underline cursor-pointer">English</span>, <span className="text-[#8ab4f8] hover:underline cursor-pointer">Español</span>
          </div>
        </main>

        {/* Footer Bar */}
        <footer className="bg-[#171717] text-[#9aa0a6] text-xs divide-y divide-[#212327]">
          <div className="px-6 py-3">
            <span>Brasil</span>
          </div>
          <div className="px-6 py-3 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6">
              <button onClick={() => onNavigate('https://about.google')} className="hover:underline">Sobre</button>
              <button onClick={() => onNavigate('https://ads.google.com')} className="hover:underline">Publicidade</button>
              <button onClick={() => onNavigate('https://www.google.com/services')} className="hover:underline">Negócios</button>
              <button onClick={() => onNavigate('https://www.google.com/search/howsearchworks')} className="hover:underline">Como funciona a Pesquisa</button>
            </div>
            <div className="flex flex-wrap items-center gap-6">
              <button onClick={() => onNavigate('https://policies.google.com/privacy')} className="hover:underline">Privacidade</button>
              <button onClick={() => onNavigate('https://policies.google.com/terms')} className="hover:underline">Termos</button>
              <button onClick={() => onNavigate('https://www.google.com/preferences')} className="hover:underline">Configurações</button>
            </div>
          </div>
        </footer>

        {/* Google Lens Modal */}
        {showLensModal && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-lg bg-[#202124] border border-[#3c4043] rounded-3xl p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Camera className="w-5 h-5 text-[#8ab4f8]" />
                  <h3 className="text-base font-bold text-white">Pesquisar com o Google Lens</h3>
                </div>
                <button onClick={() => setShowLensModal(false)} className="text-[#9aa0a6] hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="text-xs text-[#bdc1c6]">
                Cole o link de uma imagem ou digite o nome de um objeto para buscar visualmente.
              </p>

              <div className="space-y-3">
                <input
                  type="text"
                  value={lensImageUrl}
                  onChange={(e) => setLensImageUrl(e.target.value)}
                  placeholder="https://exemplo.com/foto.jpg ou termo visual"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#303134] border border-[#3c4043] text-xs text-white placeholder-[#9aa0a6] focus:outline-none focus:border-[#8ab4f8]"
                />

                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => setShowLensModal(false)}
                    className="px-4 py-2 rounded-xl bg-[#303134] hover:bg-[#3c4043] text-xs text-[#bdc1c6]"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={() => {
                      if (lensImageUrl.trim()) {
                        setShowLensModal(false);
                        setCurrentQuery(lensImageUrl.trim());
                        setActiveTab('images');
                        onNavigate(`https://www.google.com/search?q=${encodeURIComponent(lensImageUrl.trim())}&tbm=isch`);
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-[#8ab4f8] text-neutral-950 font-bold text-xs"
                  >
                    Pesquisar Imagem
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: GOOGLE SEARCH RESULTS VIEW (When query is present)
  // =========================================================================
  return (
    <div className="w-full h-full bg-[#181a1b] text-neutral-200 overflow-y-auto font-sans select-text pb-20">
      {/* Top Google Header bar matching screenshot */}
      <div className="sticky top-0 z-30 bg-[#181a1b]/98 border-b border-[#2d3134] backdrop-blur-md px-3 sm:px-6 pt-3 pb-0">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          {/* Google Search Bar */}
          <form 
            onSubmit={handleSearchSubmit}
            className="flex-1 flex items-center gap-2.5 bg-[#202124] border border-[#3c4043] focus-within:border-[#8ab4f8] rounded-full px-3.5 py-2 shadow-lg transition-all"
          >
            {/* Google Colored Logo Icon */}
            <div 
              className="flex items-center justify-center shrink-0 cursor-pointer" 
              onClick={() => {
                setCurrentQuery('');
                onNavigate('https://www.google.com');
              }}
              title="Google Home"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/>
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"/>
                <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.15z"/>
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"/>
              </svg>
            </div>

            {/* Input field */}
            <input
              ref={searchInputRef}
              type="text"
              value={currentQuery}
              onChange={(e) => setCurrentQuery(e.target.value)}
              placeholder="Pesquise no Google"
              className="flex-1 bg-transparent text-sm text-neutral-100 placeholder-neutral-500 focus:outline-none"
            />

            {/* Clear button */}
            {currentQuery && (
              <button 
                type="button" 
                onClick={() => {
                  setCurrentQuery('');
                  searchInputRef.current?.focus();
                }}
                className="p-1 text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}

            {/* Voice Mic */}
            <button
              type="button"
              onClick={handleToggleVoiceSearch}
              className={`p-1 rounded-full ${isListening ? 'text-red-500 animate-pulse' : 'text-neutral-400 hover:text-[#8ab4f8]'}`}
              title="Pesquisa por voz"
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            {/* Submit search button */}
            <button
              type="submit"
              className="p-1 text-[#8ab4f8] hover:text-white"
              title="Buscar"
            >
              <Search className="w-4 h-4" />
            </button>
          </form>

          {/* Profile Badge (P) matching screenshot */}
          <div className="w-8 h-8 rounded-full bg-[#8c574c] text-white flex items-center justify-center font-medium text-sm shrink-0 shadow-md">
            P
          </div>
        </div>

        {/* Navigation Category Tabs (Tudo, Imagens, Notícias, Vídeos, Maps) matching screenshot */}
        <div className="max-w-4xl mx-auto flex items-center gap-6 overflow-x-auto no-scrollbar pt-3 text-sm font-medium border-t border-transparent mt-1">
          <button
            onClick={() => setActiveTab('all')}
            className={`pb-2.5 transition-all flex items-center gap-1.5 border-b-2 whitespace-nowrap ${
              activeTab === 'all'
                ? 'border-[#8ab4f8] text-[#8ab4f8]'
                : 'border-transparent text-[#9aa0a6] hover:text-neutral-200'
            }`}
          >
            <span>Tudo</span>
          </button>

          <button
            onClick={() => setActiveTab('images')}
            className={`pb-2.5 transition-all flex items-center gap-1.5 border-b-2 whitespace-nowrap ${
              activeTab === 'images'
                ? 'border-[#8ab4f8] text-[#8ab4f8]'
                : 'border-transparent text-[#9aa0a6] hover:text-neutral-200'
            }`}
          >
            <span>Imagens</span>
          </button>

          <button
            onClick={() => setActiveTab('news')}
            className={`pb-2.5 transition-all flex items-center gap-1.5 border-b-2 whitespace-nowrap ${
              activeTab === 'news'
                ? 'border-[#8ab4f8] text-[#8ab4f8]'
                : 'border-transparent text-[#9aa0a6] hover:text-neutral-200'
            }`}
          >
            <span>Notícias</span>
          </button>

          <button
            onClick={() => setActiveTab('videos')}
            className={`pb-2.5 transition-all flex items-center gap-1.5 border-b-2 whitespace-nowrap ${
              activeTab === 'videos'
                ? 'border-[#8ab4f8] text-[#8ab4f8]'
                : 'border-transparent text-[#9aa0a6] hover:text-neutral-200'
            }`}
          >
            <span>Vídeos</span>
          </button>

          <button
            onClick={() => setActiveTab('maps')}
            className={`pb-2.5 transition-all flex items-center gap-1.5 border-b-2 whitespace-nowrap ${
              activeTab === 'maps'
                ? 'border-[#8ab4f8] text-[#8ab4f8]'
                : 'border-transparent text-[#9aa0a6] hover:text-neutral-200'
            }`}
          >
            <span>Maps</span>
          </button>
        </div>
      </div>

      {/* Main Results Container */}
      <div className="max-w-4xl mx-auto px-3 sm:px-6 pt-4">
        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3">
            <div className="w-8 h-8 border-2 border-[#8ab4f8] border-t-transparent rounded-full animate-spin" />
            <span className="text-xs text-[#9aa0a6]">Pesquisando dados em tempo real no Google...</span>
          </div>
        ) : (
          <>
            {/* ========================================================
                TAB 1: TUDO (All Results + Knowledge Graph + AI Overview)
                Matching Screenshot IMG_0720.png
            ======================================================== */}
            {activeTab === 'all' && (
              <div className="space-y-4">
                {/* 1. Knowledge Graph Header Card */}
                {searchData?.knowledgeGraph && (
                  <div className="space-y-3">
                    <span className="text-xs text-[#9aa0a6] font-medium block">
                      {searchData.knowledgeGraph.subtitle || 'Resultado verificado'}
                    </span>

                    {/* Knowledge Photos Carousel */}
                    {searchData.knowledgeGraph.photos && searchData.knowledgeGraph.photos.length > 1 && searchData.knowledgeGraph.photos[0] && searchData.knowledgeGraph.photos[1] && (
                      <div className="grid grid-cols-2 gap-2 h-48 sm:h-64 rounded-2xl overflow-hidden shadow-md">
                        <div className="relative h-full overflow-hidden group cursor-pointer" onClick={() => setActiveTab('images')}>
                          <img 
                            src={searchData.knowledgeGraph.photos[0]} 
                            alt={searchData.knowledgeGraph.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        </div>
                        <div className="relative h-full overflow-hidden group cursor-pointer" onClick={() => setActiveTab('images')}>
                          <img 
                            src={searchData.knowledgeGraph.photos[1]} 
                            alt={searchData.knowledgeGraph.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        </div>
                      </div>
                    )}

                    {/* Quick Info Action Grid */}
                    <div className="grid grid-cols-2 gap-2">
                      <div 
                        onClick={() => onNavigate(`https://www.google.com/travel/flights?q=${encodeURIComponent(currentQuery)}`)}
                        className="p-3.5 rounded-2xl bg-[#202124] border border-[#303134] hover:bg-[#282a2d] transition-colors cursor-pointer flex flex-col justify-between"
                      >
                        <div className="flex items-center justify-between text-[#8ab4f8] text-xs font-semibold">
                          <span>Informações & Rotas</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </div>
                        <div className="mt-2">
                          <div className="flex items-center gap-1.5 text-sm font-bold text-neutral-100">
                            <Plane className="w-3.5 h-3.5 text-[#8ab4f8]" />
                            <span>Guia de Viagem</span>
                          </div>
                          <span className="text-[11px] text-[#9aa0a6] block mt-0.5">Voos e Hotéis para {searchData.knowledgeGraph.title}</span>
                        </div>
                      </div>

                      <div 
                        onClick={() => setActiveTab('maps')}
                        className="relative p-3.5 rounded-2xl bg-[#1c2d3d] border border-[#2a4359] hover:bg-[#203447] transition-colors cursor-pointer flex flex-col justify-between overflow-hidden"
                      >
                        <div className="flex items-center justify-between text-[#8ab4f8] text-xs font-semibold relative z-10">
                          <span>Mapa</span>
                          <Maximize2 className="w-3.5 h-3.5" />
                        </div>
                        <div className="mt-2 relative z-10">
                          <span className="text-xs font-bold text-neutral-100 block">{searchData.knowledgeGraph.title}</span>
                          <span className="text-[10px] text-neutral-300">Localização geográfica</span>
                        </div>
                        <div className="absolute inset-0 opacity-20 bg-[radial-gradient(#8ab4f8_1px,transparent_1px)] [background-size:12px_12px]" />
                      </div>
                    </div>

                    {/* Visão Geral Dropdown Box */}
                    <div className="p-4 rounded-2xl bg-[#202124] border border-[#303134]">
                      <button 
                        onClick={() => setIsOverviewExpanded(!isOverviewExpanded)}
                        className="w-full flex items-center justify-between text-sm font-semibold text-neutral-200"
                      >
                        <span>Visão geral</span>
                        {isOverviewExpanded ? <ChevronUp className="w-4 h-4 text-[#9aa0a6]" /> : <ChevronDown className="w-4 h-4 text-[#9aa0a6]" />}
                      </button>

                      {isOverviewExpanded && (
                        <div className="mt-3 text-xs leading-relaxed text-[#bdc1c6] space-y-2 border-t border-[#303134] pt-3">
                          <p>{searchData.knowledgeGraph.overview}</p>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                            {searchData.knowledgeGraph.keyStats?.map((st: any, idx: number) => (
                              <div key={idx} className="p-2 rounded-xl bg-[#282a2d]">
                                <span className="text-[10px] text-[#9aa0a6] block">{st.label}</span>
                                <span className="text-xs font-semibold text-neutral-200 truncate block">{st.value}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 2. ✨ Visão geral criada por IA (Google AI Overview) */}
                {searchData?.aiOverview && (
                  <div className="p-4 rounded-2xl bg-[#1e232a] border border-[#2e3846] space-y-2.5 shadow-lg">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-[#8ab4f8]" />
                        <span className="text-xs font-bold text-[#8ab4f8] tracking-wide">
                          Visão geral criada por IA
                        </span>
                      </div>

                      <button
                        onClick={handleToggleSpeak}
                        className={`p-1.5 rounded-full transition-colors ${
                          isSpeaking 
                            ? 'bg-[#8ab4f8] text-neutral-950 animate-pulse' 
                            : 'bg-[#282a2d] hover:bg-[#35373b] text-[#9aa0a6] hover:text-white'
                        }`}
                        title="Ouvir resumo em áudio"
                      >
                        {isSpeaking ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                      </button>
                    </div>

                    <p className="text-xs sm:text-sm leading-relaxed text-neutral-200">
                      <strong className="text-[#8ab4f8] bg-[#8ab4f8]/20 px-1 py-0.5 rounded">
                        {searchData.aiOverview.keyHighlight || currentQuery}
                      </strong>{' '}
                      {searchData.aiOverview.text.replace(searchData.aiOverview.keyHighlight || '', '')}
                    </p>
                  </div>
                )}

                {/* 3. Top News Preview */}
                {searchData?.news && searchData.news.length > 0 && (
                  <div className="pt-2">
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-sm font-bold text-neutral-200">Principais notícias</span>
                      <button onClick={() => setActiveTab('news')} className="text-xs text-[#8ab4f8] hover:underline font-medium">
                        Ver todas
                      </button>
                    </div>

                    <div className="space-y-2">
                      {searchData.news.slice(0, 3).map((item: any) => (
                        <div 
                          key={item.id}
                          onClick={() => onNavigate(item.url)}
                          className="p-3 rounded-2xl bg-[#202124] border border-[#303134] hover:border-[#8ab4f8]/40 transition-all cursor-pointer flex items-center justify-between gap-3"
                        >
                          <div className="flex-1 min-w-0">
                            <span className="text-[11px] font-bold text-[#f28b82] block uppercase tracking-wider">{item.source}</span>
                            <h4 className="text-xs font-semibold text-neutral-100 line-clamp-2 mt-0.5">{item.title}</h4>
                            <span className="text-[10px] text-[#9aa0a6] mt-1 block">{item.timeAgo}</span>
                          </div>
                          {item.thumbnail && item.thumbnail.trim() !== '' && (
                            <img 
                              src={item.thumbnail} 
                              alt="" 
                              className="w-16 h-16 rounded-xl object-cover shrink-0 border border-[#303134]"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 4. Organic Web Results List (15-25+ Results) */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#9aa0a6]">Resultados da Web ({searchData?.results?.length || 0})</span>
                  </div>

                  {searchData?.results?.map((res: any) => (
                    <div 
                      key={res.id} 
                      className="p-4 rounded-2xl bg-[#202124] border border-[#303134] hover:border-[#8ab4f8]/50 transition-all shadow-sm group"
                    >
                      {/* URL / Domain Header */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 overflow-hidden">
                          {res.favicon && res.favicon.trim() !== '' ? (
                            <img src={res.favicon} alt="" className="w-4 h-4 rounded shrink-0" onError={(e: any) => { e.target.style.display = 'none'; }} />
                          ) : (
                            <Globe className="w-3.5 h-3.5 text-[#9aa0a6]" />
                          )}
                          <div className="flex flex-col truncate">
                            <span className="text-[11px] text-[#bdc1c6] font-medium truncate">{res.domain}</span>
                            <span className="text-[10px] text-[#9aa0a6] font-mono truncate">{res.url}</span>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onBookmarkLink(res.url, res.title);
                            }}
                            className="p-1 rounded-lg hover:bg-[#282a2d] text-[#9aa0a6] hover:text-amber-400"
                            title="Favoritar link"
                          >
                            <Star className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Title */}
                      <h3 
                        onClick={() => onNavigate(res.url)}
                        className="text-base font-medium text-[#8ab4f8] group-hover:underline cursor-pointer mt-1.5 leading-snug"
                      >
                        {res.title}
                      </h3>

                      {/* Snippet */}
                      <p className="text-xs text-[#bdc1c6] mt-1 leading-relaxed">{res.snippet}</p>
                    </div>
                  ))}
                </div>

                {/* 5. As Pessoas Também Perguntam (People Also Ask) */}
                {searchData?.peopleAlsoAsk && searchData.peopleAlsoAsk.length > 0 && (
                  <div className="p-4 rounded-2xl bg-[#202124] border border-[#303134] space-y-2">
                    <span className="text-xs font-bold text-neutral-300 block mb-2">As pessoas também perguntam</span>
                    {searchData.peopleAlsoAsk.map((item: any, pIdx: number) => (
                      <details key={pIdx} className="group border-b border-[#303134] pb-2 text-xs">
                        <summary className="flex items-center justify-between cursor-pointer text-[#bdc1c6] font-medium py-1">
                          <span>{item.q}</span>
                          <ChevronDown className="w-3.5 h-3.5 text-[#9aa0a6] group-open:rotate-180 transition-transform" />
                        </summary>
                        <p className="text-[#9aa0a6] mt-1.5 pl-2 border-l-2 border-[#8ab4f8] leading-relaxed">
                          {item.a}
                        </p>
                      </details>
                    ))}
                  </div>
                )}

                {/* 6. Pesquisas Relacionadas */}
                {searchData?.relatedSearches && searchData.relatedSearches.length > 0 && (
                  <div className="pt-2">
                    <span className="text-xs font-bold text-neutral-400 block mb-2">Pesquisas relacionadas</span>
                    <div className="flex flex-wrap gap-2">
                      {searchData.relatedSearches.map((rel: string, rIdx: number) => (
                        <button
                          key={rIdx}
                          onClick={() => {
                            setCurrentQuery(rel);
                            onNavigate(`https://www.google.com/search?q=${encodeURIComponent(rel)}`);
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#202124] border border-[#303134] hover:border-[#8ab4f8] text-xs text-[#bdc1c6] transition-all"
                        >
                          <Search className="w-3 h-3 text-[#9aa0a6]" />
                          <span>{rel}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ========================================================
                TAB 2: IMAGENS (Google Images Grid)
            ======================================================== */}
            {activeTab === 'images' && (
              <div className="space-y-4">
                {searchData?.relatedSearches && searchData.relatedSearches.length > 0 && (
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                    <button
                      onClick={() => setActiveFilterChip('Todos')}
                      className={`px-3 py-1.5 rounded-full border text-xs font-semibold whitespace-nowrap transition-all ${
                        activeFilterChip === 'Todos'
                          ? 'bg-[#303134] border-[#8ab4f8] text-white'
                          : 'bg-[#202124] border-[#3c4043] text-[#bdc1c6] hover:bg-[#282a2d]'
                      }`}
                    >
                      Todos
                    </button>
                    {searchData.relatedSearches.map((chipLabel: string, cIdx: number) => (
                      <button
                        key={cIdx}
                        onClick={() => {
                          setActiveFilterChip(chipLabel);
                          setCurrentQuery(chipLabel);
                          fetchResults(chipLabel);
                        }}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold whitespace-nowrap transition-all ${
                          activeFilterChip === chipLabel
                            ? 'bg-[#303134] border-[#8ab4f8] text-white'
                            : 'bg-[#202124] border-[#3c4043] text-[#bdc1c6] hover:bg-[#282a2d]'
                        }`}
                      >
                        <span>{chipLabel}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
                  {searchData?.images?.map((img: any) => (
                    <div 
                      key={img.id}
                      onClick={() => setSelectedImageForLightbox(img)}
                      className="group flex flex-col rounded-2xl bg-[#202124] border border-[#303134] overflow-hidden hover:border-[#8ab4f8]/50 transition-all cursor-pointer shadow-md"
                    >
                      <div className="relative aspect-square bg-neutral-900 overflow-hidden">
                        {img.url && img.url.trim() !== '' ? (
                          <img 
                            src={img.url} 
                            alt={img.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            loading="lazy"
                          />
                        ) : null}
                      </div>
                      <div className="p-2.5">
                        <h4 className="text-xs font-semibold text-neutral-200 line-clamp-1 group-hover:text-[#8ab4f8]">
                          {img.title}
                        </h4>
                        <span className="text-[11px] text-[#9aa0a6] block mt-0.5 truncate">
                          {img.sourceDomain}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ========================================================
                TAB 3: NOTÍCIAS (Google News Feed)
            ======================================================== */}
            {activeTab === 'news' && (
              <div className="space-y-6">
                {searchData?.news && searchData.news.length > 0 ? (
                  <div>
                    <h3 className="text-base font-bold text-neutral-100 mb-3">
                      Últimas notícias sobre {currentQuery}
                    </h3>

                    <div className="space-y-3">
                      {searchData.news.map((item: any) => (
                        <div 
                          key={item.id}
                          onClick={() => onNavigate(item.url)}
                          className="p-3.5 rounded-2xl bg-[#202124] border border-[#303134] hover:border-[#8ab4f8]/50 transition-all cursor-pointer flex items-start gap-3 shadow-md"
                        >
                          {item.thumbnail && item.thumbnail.trim() !== '' && (
                            <img 
                              src={item.thumbnail} 
                              alt="" 
                              className="w-20 h-20 rounded-2xl object-cover shrink-0 border border-[#303134]"
                            />
                          )}

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 mb-1">
                              <span className="w-4 h-4 rounded flex items-center justify-center text-[9px] font-black bg-red-600 text-white">
                                {item.source.charAt(0)}
                              </span>
                              <span className="text-xs font-bold text-neutral-300">{item.source}</span>
                            </div>

                            <h4 className="text-sm font-semibold text-neutral-100 line-clamp-2 leading-snug">
                              {item.title}
                            </h4>

                            <span className="text-[11px] text-[#9aa0a6] mt-1.5 block">
                              {item.timeAgo}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="py-12 text-center text-[#9aa0a6] text-xs">
                    Nenhuma notícia recente encontrada para esta pesquisa.
                  </div>
                )}
              </div>
            )}

            {/* ========================================================
                TAB 4: VÍDEOS (YouTube Videos List)
            ======================================================== */}
            {activeTab === 'videos' && (
              <div className="space-y-3">
                {searchData?.videos?.map((vid: any) => (
                  <div 
                    key={vid.id}
                    onClick={() => setActivePlayingVideo(vid)}
                    className="p-3 rounded-2xl bg-[#202124] border border-[#303134] hover:border-[#8ab4f8]/50 transition-all cursor-pointer flex items-center gap-3.5 shadow-md group"
                  >
                    <div className="relative w-36 sm:w-44 aspect-video rounded-xl bg-neutral-900 overflow-hidden shrink-0 border border-[#303134]">
                      {vid.thumbnail && vid.thumbnail.trim() !== '' ? (
                        <img 
                          src={vid.thumbnail} 
                          alt={vid.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : null}
                      <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <div className="w-8 h-8 rounded-full bg-red-600 text-white flex items-center justify-center shadow-lg">
                          <Play className="w-4 h-4 fill-white ml-0.5" />
                        </div>
                      </div>
                      <div className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-bold font-mono">
                        {vid.duration}
                      </div>
                    </div>

                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs sm:text-sm font-semibold text-neutral-100 line-clamp-2 leading-snug group-hover:text-[#8ab4f8]">
                        {vid.title}
                      </h4>

                      <div className="mt-1.5 text-[11px] text-[#9aa0a6] flex flex-wrap items-center gap-1">
                        <span className="text-neutral-300 font-medium">{vid.platform} · {vid.channel}</span>
                        <span>•</span>
                        <span>{vid.timeAgo}</span>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-1">
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          onBookmarkVideo({
                            id: vid.id,
                            title: vid.title,
                            channelOrAuthor: `${vid.platform} · ${vid.channel}`,
                            url: vid.url,
                            thumbnailUrl: vid.thumbnail,
                            previewGifUrl: vid.previewGifUrl || `/api/video-gif?id=${vid.id}`,
                            previewFrames: vid.previewFrames || [
                              `https://img.youtube.com/vi/${vid.id}/1.jpg`,
                              `https://img.youtube.com/vi/${vid.id}/2.jpg`,
                              `https://img.youtube.com/vi/${vid.id}/3.jpg`,
                              `https://img.youtube.com/vi/${vid.id}/hqdefault.jpg`
                            ],
                            duration: vid.duration,
                            resolution: '1080p'
                          });
                        }}
                        className="p-1.5 rounded-lg hover:bg-[#282a2d] text-[#9aa0a6] hover:text-amber-400 transition-colors"
                        title="Salvar nos favoritos com GIF animado"
                      >
                        <Bookmark className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* ========================================================
                TAB 5: MAPS
            ======================================================== */}
            {activeTab === 'maps' && (
              <div className="space-y-4">
                <div className="w-full h-80 rounded-2xl bg-[#202124] border border-[#303134] overflow-hidden relative flex flex-col items-center justify-center text-center p-6">
                  <div className="w-12 h-12 rounded-full bg-[#8ab4f8]/20 text-[#8ab4f8] flex items-center justify-center mb-3">
                    <MapPin className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-bold text-neutral-100">{currentQuery} no Google Maps</h3>
                  <p className="text-xs text-[#9aa0a6] max-w-md mt-1">
                    Explore visualização de satélite, pontos turísticos, rotas rodoviárias e dados geográficos detalhados.
                  </p>

                  <button
                    onClick={() => onNavigate(`https://www.google.com/maps/search/${encodeURIComponent(currentQuery)}`)}
                    className="mt-4 px-4 py-2 rounded-xl bg-[#8ab4f8] text-neutral-950 font-bold text-xs hover:bg-[#aecbfa] transition-colors"
                  >
                    Abrir Mapa Completo no Google Maps
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Lightbox Modal */}
      {selectedImageForLightbox && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4">
          <div className="relative w-full max-w-3xl bg-[#202124] border border-[#303134] rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between p-3.5 border-b border-[#303134]">
              <span className="text-xs font-bold text-neutral-200 truncate">{selectedImageForLightbox.title}</span>
              <button 
                onClick={() => setSelectedImageForLightbox(null)}
                className="p-1 rounded-full text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-2 flex items-center justify-center bg-black">
              {selectedImageForLightbox.url && selectedImageForLightbox.url.trim() !== '' ? (
                <img 
                  src={selectedImageForLightbox.url} 
                  alt={selectedImageForLightbox.title}
                  className="max-h-[60vh] max-w-full object-contain rounded-xl"
                />
              ) : null}
            </div>

            <div className="p-4 border-t border-[#303134] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[#9aa0a6]">
                Fonte: <span className="font-semibold text-neutral-200">{selectedImageForLightbox.sourceDomain}</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => onNavigate(selectedImageForLightbox.sourceUrl)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#8ab4f8] text-neutral-950 font-bold text-xs"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Visitar Página</span>
                </button>

                <button
                  onClick={() => handleShare(selectedImageForLightbox.url)}
                  className="p-2 rounded-xl bg-[#282a2d] hover:bg-[#35373b] text-neutral-200"
                  title="Copiar Link da Imagem"
                >
                  {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Inline Video Player Modal */}
      {activePlayingVideo && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4">
          <div className="relative w-full max-w-4xl bg-[#202124] border border-[#303134] rounded-3xl overflow-hidden shadow-2xl flex flex-col">
            <div className="flex items-center justify-between p-3.5 border-b border-[#303134]">
              <div className="flex items-center gap-2">
                <Film className="w-4 h-4 text-red-500" />
                <span className="text-xs font-bold text-neutral-200 truncate">{activePlayingVideo.title}</span>
              </div>
              <button 
                onClick={() => setActivePlayingVideo(null)}
                className="p-1 rounded-full text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="w-full aspect-video bg-black flex items-center justify-center">
              {activePlayingVideo.videoUrl && activePlayingVideo.videoUrl.trim() !== '' ? (
                <video 
                  src={activePlayingVideo.videoUrl} 
                  controls 
                  autoPlay 
                  className="w-full h-full object-contain"
                />
              ) : null}
            </div>

            <div className="p-4 border-t border-[#303134] flex items-center justify-between">
              <div className="text-xs text-[#9aa0a6]">
                Plataforma: <span className="text-neutral-200 font-semibold">{activePlayingVideo.platform} · {activePlayingVideo.channel}</span>
              </div>

              <button
                onClick={() => {
                  onBookmarkVideo({
                    id: activePlayingVideo.id,
                    title: activePlayingVideo.title,
                    channelOrAuthor: `${activePlayingVideo.platform} · ${activePlayingVideo.channel}`,
                    url: activePlayingVideo.url,
                    thumbnailUrl: activePlayingVideo.thumbnail,
                    gifPreviewUrl: activePlayingVideo.thumbnail,
                    durationSeconds: 120,
                    platform: 'custom'
                  });
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 text-white font-bold text-xs shadow-md"
              >
                <Star className="w-3.5 h-3.5 fill-white" />
                <span>Favoritar Vídeo</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
