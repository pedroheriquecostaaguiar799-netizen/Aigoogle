import React, { useState } from 'react';
import { 
  Search, 
  Plus, 
  Film, 
  Star, 
  ExternalLink, 
  Globe, 
  ShieldCheck, 
  Play, 
  Trash2, 
  Flame,
  Sparkles,
  ArrowRight
} from 'lucide-react';
import { SpeedDialShortcut, VideoBookmark, LinkBookmark, AdBlockStats, SearchEngine } from '../types';

interface SpeedDialHomeProps {
  speedDials: SpeedDialShortcut[];
  videoBookmarks: VideoBookmark[];
  linkBookmarks: LinkBookmark[];
  adStats: AdBlockStats;
  searchEngine: SearchEngine;
  onNavigate: (url: string) => void;
  onPlayVideo: (video: VideoBookmark) => void;
  onAddSpeedDial: (shortcut: Omit<SpeedDialShortcut, 'id' | 'clicks' | 'position'>) => void;
  onDeleteSpeedDial: (id: string) => void;
  onOpenBookmarks: () => void;
}

export const SpeedDialHome: React.FC<SpeedDialHomeProps> = ({
  speedDials,
  videoBookmarks,
  linkBookmarks,
  adStats,
  searchEngine: _searchEngine,
  onNavigate,
  onPlayVideo,
  onAddSpeedDial,
  onDeleteSpeedDial,
  onOpenBookmarks
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [hoveredVideoId, setHoveredVideoId] = useState<string | null>(null);
  
  // New shortcut modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newColor, setNewColor] = useState('#3b82f6');

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchInput.trim()) return;
    const query = searchInput.trim();
    if (/^https?:\/\//i.test(query)) {
      onNavigate(query);
    } else {
      onNavigate(`https://www.google.com/search?q=${encodeURIComponent(query)}`);
    }
  };

  const handleCreateShortcut = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newUrl.trim()) return;
    let finalUrl = newUrl.trim();
    if (!/^https?:\/\//i.test(finalUrl)) {
      finalUrl = 'https://' + finalUrl;
    }
    onAddSpeedDial({
      title: newTitle.trim(),
      url: finalUrl,
      color: newColor
    });
    setNewTitle('');
    setNewUrl('');
    setShowAddModal(false);
  };

  return (
    <div 
      id="speed-dial-home-view"
      className="w-full h-full overflow-y-auto bg-gradient-to-b from-neutral-950 via-neutral-900 to-neutral-950 text-neutral-100 px-4 py-8 sm:px-8 sm:py-12 flex flex-col items-center"
    >
      <div className="w-full max-w-5xl flex flex-col items-center space-y-10">
        {/* Google Branding & Logo */}
        <div className="flex flex-col items-center gap-3 animate-in fade-in zoom-in-95 duration-300">
          <div className="flex items-center gap-2">
            <span className="text-4xl sm:text-5xl font-black tracking-tight text-blue-500">G</span>
            <span className="text-4xl sm:text-5xl font-black tracking-tight text-red-500">o</span>
            <span className="text-4xl sm:text-5xl font-black tracking-tight text-amber-400">o</span>
            <span className="text-4xl sm:text-5xl font-black tracking-tight text-blue-500">g</span>
            <span className="text-4xl sm:text-5xl font-black tracking-tight text-emerald-500">l</span>
            <span className="text-4xl sm:text-5xl font-black tracking-tight text-red-500">e</span>
          </div>
          <p className="text-xs text-neutral-400 font-medium tracking-wider uppercase">
            OmniBrowse Pro • Navegação Ultrarrápida & Persistente
          </p>
        </div>

        {/* Central Google Search Bar */}
        <div className="w-full max-w-2xl">
          <form 
            onSubmit={handleSearch}
            className="group relative flex items-center bg-neutral-900/90 hover:bg-neutral-900 border border-neutral-700/80 hover:border-blue-500/80 rounded-full px-5 py-3.5 shadow-2xl transition-all ring-1 ring-white/5 focus-within:border-blue-500 focus-within:ring-4 focus-within:ring-blue-500/20"
          >
            <Search className="w-5 h-5 text-neutral-400 group-hover:text-blue-400 mr-3 shrink-0 transition-colors" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Pesquisar no Google ou digitar URL..."
              className="w-full bg-transparent text-sm sm:text-base text-neutral-100 placeholder-neutral-500 focus:outline-none"
            />
            <button
              type="submit"
              className="ml-2 px-4 py-1.5 rounded-full bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-all shadow-md shrink-0"
            >
              Pesquisar
            </button>
          </form>

          {/* Quick trending suggestions chips */}
          <div className="flex flex-wrap items-center justify-center gap-2 mt-3 text-xs text-neutral-400">
            <span className="text-[11px] text-neutral-500 flex items-center gap-1 font-medium">
              <Flame className="w-3.5 h-3.5 text-amber-500" /> Tendências:
            </span>
            {['Gemini 2.0 Flash', 'React 19 Hooks', 'Inteligência Artificial', 'YouTube 4K', 'Notícias do Brasil'].map((trend, idx) => (
              <button
                key={idx}
                onClick={() => onNavigate(`https://www.google.com/search?q=${encodeURIComponent(trend)}`)}
                className="px-2.5 py-1 rounded-full bg-neutral-900/80 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 text-[11px] transition-colors"
              >
                {trend}
              </button>
            ))}
          </div>
        </div>

        {/* Nexus Unified Intelligence Platform Launch Card */}
        <button
          id="btn-launch-nexus"
          type="button"
          onClick={() => onNavigate('about:nexus')}
          className="group w-full max-w-2xl flex items-center justify-between gap-4 px-5 py-3.5 rounded-2xl bg-gradient-to-r from-indigo-950/90 via-sky-950/80 to-neutral-900/90 border border-sky-500/40 hover:border-sky-400 shadow-lg hover:shadow-sky-500/15 transition-all text-left"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white flex items-center gap-2">
                <span>Nexus</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 border border-sky-400/30 uppercase tracking-wide">
                  X + Reddit + YouTube
                </span>
              </div>
              <p className="text-xs text-neutral-300 truncate">
                Pesquisa Universal, Feed Algorítmico, Radar & Discussões
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-sky-400 group-hover:translate-x-1 transition-transform shrink-0" />
        </button>

        {/* Speed Dial Customizable Shortcuts Grid */}
        <div className="w-full space-y-4">
          <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-bold text-neutral-200">Atalhos Personalizáveis (Speed Dial)</h3>
            </div>
            <button
              onClick={() => setShowAddModal(true)}
              className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 text-blue-400 border border-blue-500/30 text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar Atalho</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
            {speedDials.map((shortcut) => (
              <div
                key={shortcut.id}
                id={`speed-dial-${shortcut.id}`}
                className="group relative bg-neutral-900/80 hover:bg-neutral-800/90 border border-neutral-800 hover:border-neutral-700 rounded-2xl p-3 flex flex-col items-center justify-center text-center cursor-pointer transition-all hover:scale-105 shadow-md"
                onClick={() => onNavigate(shortcut.url)}
              >
                <div 
                  className="w-11 h-11 rounded-2xl flex items-center justify-center text-white font-bold text-base shadow-lg mb-2 group-hover:rotate-6 transition-transform"
                  style={{ backgroundColor: shortcut.color || '#3b82f6' }}
                >
                  {shortcut.title.slice(0, 2).toUpperCase()}
                </div>
                <span className="text-xs font-medium text-neutral-200 truncate w-full">
                  {shortcut.title}
                </span>

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteSpeedDial(shortcut.id);
                  }}
                  className="absolute -top-1.5 -right-1.5 p-1 rounded-full bg-neutral-950 border border-neutral-700 text-neutral-400 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity shadow-lg"
                  title="Remover atalho"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}

            {/* Add shortcut card */}
            <div
              onClick={() => setShowAddModal(true)}
              className="border-2 border-dashed border-neutral-800 hover:border-neutral-600 rounded-2xl p-3 flex flex-col items-center justify-center text-center cursor-pointer transition-colors text-neutral-500 hover:text-neutral-300 min-h-[96px]"
            >
              <Plus className="w-6 h-6 mb-1" />
              <span className="text-xs font-medium">Novo</span>
            </div>
          </div>
        </div>

        {/* Featured Video Bookmarks with Live GIF Preview Showcase */}
        <div className="w-full space-y-4">
          <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
            <div className="flex items-center gap-2">
              <Film className="w-4 h-4 text-red-500" />
              <h3 className="text-sm font-bold text-neutral-200">Vídeos Salvos com Pré-visualização em GIF Dinâmico</h3>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/10 text-red-400 border border-red-500/20">
                Passe o mouse ou toque para animar
              </span>
            </div>
            <button
              onClick={onOpenBookmarks}
              className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 font-semibold"
            >
              <span>Ver Todos ({videoBookmarks.length})</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {videoBookmarks.slice(0, 4).map((video) => {
              const isHovered = hoveredVideoId === video.id;
              const baseGif = video.previewGifUrl && video.previewGifUrl.trim()
                ? (video.previewGifUrl.includes('/api/video-gif') && !video.previewGifUrl.includes('v=5')
                    ? `${video.previewGifUrl}${video.previewGifUrl.includes('?') ? '&' : '?'}v=5`
                    : video.previewGifUrl)
                : (video.url
                    ? `/api/video-gif?v=5&url=${encodeURIComponent(video.url)}&thumb=${encodeURIComponent(video.thumbnailUrl || '')}&title=${encodeURIComponent(video.title)}`
                    : '');
              const staticPoster = (video.thumbnailUrl && video.thumbnailUrl.trim() && !video.thumbnailUrl.includes('unsplash'))
                ? video.thumbnailUrl
                : (video.url ? `/api/video-poster?url=${encodeURIComponent(video.url)}&thumb=${encodeURIComponent(video.thumbnailUrl || '')}` : '');
              const displaySrc = (isHovered ? baseGif : staticPoster) || baseGif || null;

              return (
                <div
                  key={video.id}
                  id={`home-video-card-${video.id}`}
                  onMouseEnter={() => setHoveredVideoId(video.id)}
                  onMouseLeave={() => setHoveredVideoId(null)}
                  onTouchStart={() => setHoveredVideoId(video.id)}
                  onClick={() => onPlayVideo(video)}
                  className="group bg-neutral-900/90 border border-neutral-800 hover:border-red-500/50 rounded-2xl overflow-hidden shadow-lg transition-all duration-300 hover:shadow-red-500/10 cursor-pointer flex flex-col"
                >
                  <div className="relative aspect-video bg-neutral-950 overflow-hidden flex items-center justify-center">
                    {displaySrc ? (
                      <img
                        src={displaySrc}
                        alt={video.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          const target = e.currentTarget;
                          if (video.url && !target.dataset.retried) {
                            target.dataset.retried = '1';
                            target.src = `/api/video-poster?url=${encodeURIComponent(video.url)}`;
                          }
                        }}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Film className="w-8 h-8 text-neutral-700" />
                    )}

                    <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded-full bg-red-600/90 text-white text-[8px] font-extrabold tracking-wider flex items-center gap-1 shadow">
                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                      <span>GIF</span>
                    </div>

                    {video.duration && (
                      <div className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono text-neutral-200">
                        {video.duration}
                      </div>
                    )}

                    <div className={`absolute inset-0 bg-black/25 transition-opacity flex items-center justify-center ${isHovered ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                      <div className="w-9 h-9 rounded-full bg-red-600/90 text-white flex items-center justify-center shadow-xl">
                        <Play className="w-4 h-4 fill-white ml-0.5" />
                      </div>
                    </div>
                  </div>

                  <div className="p-3 flex-1 flex flex-col justify-between">
                    <div>
                      <h4 className="font-semibold text-xs text-neutral-100 line-clamp-2 group-hover:text-red-400 transition-colors">
                        {video.title}
                      </h4>
                      <p className="text-[10px] text-neutral-400 mt-1">{video.channelOrAuthor}</p>
                    </div>

                    <div className="flex items-center justify-between pt-2 mt-2 border-t border-neutral-800 text-[10px] text-neutral-500">
                      <span>Assistido {video.watchedCount || 1}x</span>
                      <span className="text-red-400 font-medium">Abrir player</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Browser Stats Quick Summary */}
        <div className="w-full grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800/80 flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-emerald-400">{adStats.totalBlocked}</span>
              <p className="text-[10px] text-neutral-400">Anúncios Bloqueados</p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800/80 flex items-center gap-3">
            <div className="p-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400">
              <Film className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-red-400">{videoBookmarks.length}</span>
              <p className="text-[10px] text-neutral-400">Vídeos com Capa GIF</p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800/80 flex items-center gap-3">
            <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <Star className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-amber-400">{linkBookmarks.length}</span>
              <p className="text-[10px] text-neutral-400">Links Favoritados</p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800/80 flex items-center gap-3">
            <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400">
              <Globe className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-blue-400">Firestore Cloud</span>
              <p className="text-[10px] text-neutral-400">Sincronização Ativa</p>
            </div>
          </div>
        </div>
      </div>

      {/* Add Speed Dial Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <form 
            onSubmit={handleCreateShortcut}
            className="bg-neutral-900 border border-neutral-700 p-6 rounded-3xl max-w-sm w-full shadow-2xl text-neutral-100"
          >
            <h3 className="font-bold text-sm mb-4 flex items-center gap-2">
              <Plus className="w-4 h-4 text-blue-400" />
              <span>Adicionar Novo Atalho</span>
            </h3>

            <div className="space-y-3 mb-5">
              <div>
                <label className="text-xs text-neutral-400 block mb-1">Título do Atalho</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ex: Netflix, Reddit, Portal"
                  className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-2 text-xs text-neutral-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs text-neutral-400 block mb-1">Endereço URL</label>
                <input
                  type="text"
                  required
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="Ex: https://netflix.com"
                  className="w-full bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-2 text-xs text-neutral-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs text-neutral-400 block mb-1">Cor do Ícone</label>
                <div className="flex items-center gap-2">
                  {['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#000000'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewColor(c)}
                      className={`w-6 h-6 rounded-full border-2 transition-transform ${newColor === c ? 'scale-125 border-white' : 'border-transparent'}`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-xl text-xs text-neutral-400 hover:bg-neutral-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-md"
              >
                Salvar Atalho
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
