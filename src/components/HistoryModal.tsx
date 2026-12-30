import React, { useState } from 'react';
import { 
  X, 
  Search, 
  History, 
  Trash2, 
  Film, 
  Globe, 
  Code, 
  ExternalLink
} from 'lucide-react';
import { HistoryItem, HistoryCategory } from '../types';

interface HistoryModalProps {
  isOpen: boolean;
  history: HistoryItem[];
  isPrivateMode: boolean;
  onClose: () => void;
  onOpenUrl: (url: string) => void;
  onDeleteHistoryItem: (id: string) => void;
  onClearAllHistory: () => void;
}

export const HistoryModal: React.FC<HistoryModalProps> = ({
  isOpen,
  history,
  isPrivateMode: _isPrivateMode,
  onClose,
  onOpenUrl,
  onDeleteHistoryItem,
  onClearAllHistory
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<HistoryCategory | 'all'>('all');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | 'week'>('all');

  if (!isOpen) return null;

  const filteredHistory = history.filter((item) => {
    const matchesSearch = item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.url.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.searchQuery && item.searchQuery.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesCategory = selectedCategory === 'all' || item.category === selectedCategory;

    const now = Date.now();
    let matchesTime = true;
    if (timeFilter === 'today') {
      matchesTime = now - item.timestamp < 86400000;
    } else if (timeFilter === 'week') {
      matchesTime = now - item.timestamp < 86400000 * 7;
    }

    return matchesSearch && matchesCategory && matchesTime;
  });

  const getCategoryIcon = (category: HistoryCategory) => {
    switch (category) {
      case 'video': return <Film className="w-4 h-4 text-red-400" />;
      case 'search': return <Search className="w-4 h-4 text-amber-400" />;
      case 'dev': return <Code className="w-4 h-4 text-blue-400" />;
      default: return <Globe className="w-4 h-4 text-neutral-400" />;
    }
  };

  const categories = [
    { id: 'all', label: 'Tudo', count: history.length },
    { id: 'search', label: '🔍 Pesquisas Google', count: history.filter(h => h.category === 'search').length },
    { id: 'video', label: '🎬 Vídeos Assistidos', count: history.filter(h => h.category === 'video').length },
    { id: 'dev', label: '💻 Docs & Dev', count: history.filter(h => h.category === 'dev').length },
    { id: 'article', label: '📰 Artigos & Notícias', count: history.filter(h => h.category === 'article').length },
    { id: 'social', label: '💬 Social & Chat', count: history.filter(h => h.category === 'social').length },
  ];

  return (
    <div 
      id="history-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Histórico de navegação"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-5xl h-[88vh] bg-neutral-900 border border-neutral-700/80 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-neutral-100">
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950/60">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-blue-500/20 border border-blue-500/30 text-blue-400">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-neutral-100 tracking-tight flex items-center gap-2">
                <span>Histórico de Navegação e Pesquisas</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-300 font-mono font-medium">
                  {history.length} itens gravados
                </span>
              </h2>
              <p className="text-xs text-neutral-400">
                Organizado por categorias inteligentes, datas e termos pesquisados no Google
              </p>
            </div>
          </div>

          <button
            id="btn-close-history-modal"
            onClick={onClose}
            aria-label="Fechar histórico de navegação"
            className="p-2 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-neutral-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter and Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-b border-neutral-800 bg-neutral-900">
          {/* Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-neutral-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar em pesquisas Google, URLs e títulos..."
              className="w-full bg-neutral-950 border border-neutral-700/80 rounded-xl pl-9 pr-4 py-2 text-xs text-neutral-100 placeholder-neutral-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Time Filter */}
          <div className="flex items-center gap-1 p-1 bg-neutral-950 rounded-xl border border-neutral-800 text-xs">
            <button
              onClick={() => setTimeFilter('all')}
              className={`px-3 py-1.5 rounded-lg transition-colors ${timeFilter === 'all' ? 'bg-neutral-800 text-neutral-100 font-semibold' : 'text-neutral-400 hover:text-neutral-200'}`}
            >
              Todo Período
            </button>
            <button
              onClick={() => setTimeFilter('today')}
              className={`px-3 py-1.5 rounded-lg transition-colors ${timeFilter === 'today' ? 'bg-neutral-800 text-neutral-100 font-semibold' : 'text-neutral-400 hover:text-neutral-200'}`}
            >
              Hoje
            </button>
            <button
              onClick={() => setTimeFilter('week')}
              className={`px-3 py-1.5 rounded-lg transition-colors ${timeFilter === 'week' ? 'bg-neutral-800 text-neutral-100 font-semibold' : 'text-neutral-400 hover:text-neutral-200'}`}
            >
              Última Semana
            </button>
          </div>

          {/* Clear All Button */}
          <button
            onClick={() => {
              if (confirm('Tem certeza que deseja limpar todo o histórico de navegação?')) {
                onClearAllHistory();
              }
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-950/50 hover:bg-red-900/60 text-red-400 border border-red-800/80 text-xs font-semibold transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Limpar Histórico</span>
          </button>
        </div>

        {/* Content Layout */}
        <div className="flex-1 flex overflow-hidden">
          {/* Categories Sidebar */}
          <div className="w-64 border-r border-neutral-800 p-4 bg-neutral-950/40 overflow-y-auto hidden md:block">
            <p className="text-xs text-neutral-400 font-semibold uppercase tracking-wider mb-3">Categorias</p>
            <div className="space-y-1">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id as any)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                    selectedCategory === cat.id
                      ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30 font-semibold'
                      : 'text-neutral-300 hover:bg-neutral-800/60'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-400 font-mono">
                    {cat.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* History List Items */}
          <div className="flex-1 p-6 overflow-y-auto">
            {filteredHistory.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <div className="p-4 rounded-3xl bg-neutral-800/80 text-neutral-400 mb-3">
                  <History className="w-8 h-8" />
                </div>
                <h3 className="text-base font-bold text-neutral-200">Nenhum registro no histórico</h3>
                <p className="text-xs text-neutral-400 max-w-sm mt-1">
                  Suas buscas no Google e páginas visitadas aparecerão aqui automaticamente organizadas.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredHistory.map((item) => (
                  <div
                    key={item.id}
                    className="group bg-neutral-950/80 border border-neutral-800 hover:border-neutral-700 rounded-2xl p-3.5 flex items-center justify-between gap-4 transition-all"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="p-2 rounded-xl bg-neutral-900 border border-neutral-800 shrink-0">
                        {getCategoryIcon(item.category)}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h4 
                            onClick={() => onOpenUrl(item.url)}
                            className="font-semibold text-xs sm:text-sm text-neutral-100 hover:text-blue-400 truncate cursor-pointer transition-colors"
                          >
                            {item.title}
                          </h4>
                          {item.searchQuery && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-mono">
                              Busca Google
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-neutral-400 truncate font-mono mt-0.5">{item.url}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right text-[11px] text-neutral-500 font-mono hidden sm:block">
                        <div>{new Date(item.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>
                        <div className="text-[9px]">{new Date(item.timestamp).toLocaleDateString('pt-BR')}</div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => onOpenUrl(item.url)}
                          className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-blue-400 transition-colors"
                          title="Abrir URL"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onDeleteHistoryItem(item.id)}
                          className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-red-400 transition-colors"
                          title="Remover item do histórico"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
