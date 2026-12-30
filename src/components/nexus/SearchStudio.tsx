import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  Sparkles,
  SlidersHorizontal,
  Loader2,
  Bookmark,
  Bell,
  Copy,
  AlertCircle,
  X,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Users,
  Layers,
  History,
  Trash2,
  Check
} from 'lucide-react';
import type { NexusPost, NexusSavedSearch, NexusSearchFilters, NexusComment, NexusCommunity } from './types';

interface SearchStudioProps {
  isLight: boolean;
  initialQuery?: string;
  savedSearches: NexusSavedSearch[];
  onSaveSearch: (search: NexusSavedSearch) => void;
  onDeleteSavedSearch: (id: string) => void;
  onOpenDiscussion: (post: NexusPost, focusCommentId?: string) => void;
  onOpenCommunity: (slug: string) => void;
  onOpenProfile: (handle: string) => void;
  renderPostCard: (post: NexusPost, highlightQuery?: string) => React.ReactNode;
  onNotify: (msg: string) => void;
  defaultSort?: NexusSearchFilters['sort'];
  onSetDefaultSort?: (sort: NonNullable<NexusSearchFilters['sort']>) => void;
}

const OPERATOR_HINTS = [
  'from:', 'to:', 'mentions:', 'in:', 'after:2026-01-01', 'before:2026-12-31',
  'min_likes:', 'min_comments:', 'min_reposts:', 'has:videos', 'has:images',
  'has:links', 'is:reply', 'is:original', 'lang:pt', 'domain:', 'AND', 'OR', 'NOT'
];

const SEARCH_TABS: Array<{ id: NonNullable<NexusSearchFilters['tab']>; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'posts', label: 'Publicações' },
  { id: 'comments', label: 'Comentários' },
  { id: 'people', label: 'Pessoas' },
  { id: 'communities', label: 'Comunidades' },
  { id: 'images', label: 'Imagens' },
  { id: 'videos', label: 'Vídeos' },
  { id: 'articles', label: 'Artigos' },
  { id: 'discussions', label: 'Discussões' }
];

const DEFAULT_FILTERS: NexusSearchFilters = {
  q: '',
  tab: 'all',
  sort: 'relevant',
  matchMode: 'hybrid',
  datePreset: 'all',
  mediaType: 'all',
  hasReplies: 'all'
};

export const SearchStudio: React.FC<SearchStudioProps> = ({
  isLight,
  initialQuery = '',
  savedSearches,
  onSaveSearch,
  onDeleteSavedSearch,
  onOpenDiscussion,
  onOpenCommunity,
  onOpenProfile,
  renderPostCard,
  onNotify,
  defaultSort,
  onSetDefaultSort
}) => {
  const [filters, setFilters] = useState<NexusSearchFilters>(() => {
    try {
      const persisted = JSON.parse(localStorage.getItem('nexus_last_search') || 'null');
      if (persisted && typeof persisted === 'object' && !initialQuery) {
        return { ...DEFAULT_FILTERS, ...persisted };
      }
    } catch {}
    return { ...DEFAULT_FILTERS, q: initialQuery };
  });
  const [showVisualBuilder, setShowVisualBuilder] = useState(false);
  const [investigativePrompt, setInvestigativePrompt] = useState('');
  const [interpreting, setInterpreting] = useState(false);
  const [interpretNote, setInterpretNote] = useState<{ engine: string; text: string } | null>(null);
  const [alertFreq, setAlertFreq] = useState<'realtime' | 'daily' | 'weekly'>('daily');
  const [autoLoad, setAutoLoad] = useState(true);

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [syntaxErrors, setSyntaxErrors] = useState<string[]>([]);
  const [posts, setPosts] = useState<NexusPost[]>([]);
  const [comments, setComments] = useState<NexusComment[]>([]);
  const [people, setPeople] = useState<any[]>([]);
  const [communities, setCommunities] = useState<NexusCommunity[]>([]);
  const [countsByTab, setCountsByTab] = useState<Record<string, number>>({});
  const [relatedTerms, setRelatedTerms] = useState<string[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [archiveTotal, setArchiveTotal] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [nextCursor, setNextCursor] = useState('');
  const [prevCursor, setPrevCursor] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [didYouMean, setDidYouMean] = useState('');
  const [searchError, setSearchError] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [recentHistory, setRecentHistory] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('nexus_search_history') || '[]'); } catch { return []; }
  });
  const sentinelRef = useRef<HTMLDivElement>(null);

  const cardBg = isLight ? 'bg-white border-zinc-200 text-zinc-900' : 'bg-[#121620] border-white/[0.08] text-zinc-100';
  const inputBg = isLight ? 'bg-zinc-50 border-zinc-300 text-zinc-900' : 'bg-[#0C0F16] border-white/10 text-zinc-100';
  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';

  const runSearch = async (overrideFilters?: NexusSearchFilters, cursorOffset = 0, append = false, refreshLive = false) => {
    const f = overrideFilters || filters;
    setSyntaxErrors([]);
    setSearchError('');
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      localStorage.setItem('nexus_last_search', JSON.stringify(f));
      if (f.q.trim()) {
        setRecentHistory(prev => {
          const next = [f.q.trim(), ...prev.filter(x => x.toLowerCase() !== f.q.trim().toLowerCase())].slice(0, 12);
          try { localStorage.setItem('nexus_search_history', JSON.stringify(next)); } catch {}
          return next;
        });
      }
      const res = await fetch('/api/nexus/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filters: f, cursor: cursorOffset, pageSize: 40, refreshLive })
      });
      const data = await res.json();
      if (!data.success && Array.isArray(data.syntaxErrors) && data.syntaxErrors.length > 0) {
        setSyntaxErrors(data.syntaxErrors);
        setLoading(false);
        setLoadingMore(false);
        return;
      }
      const incoming: NexusPost[] = Array.isArray(data.posts) ? data.posts : [];
      if (append) {
        setPosts(prev => {
          const seen = new Set(prev.map(p => p.id));
          const merged = [...prev];
          for (const item of incoming) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
          return merged;
        });
      } else {
        setPosts(incoming);
      }
      setComments(Array.isArray(data.comments) ? data.comments : []);
      setPeople(Array.isArray(data.people) ? data.people : []);
      setCommunities(Array.isArray(data.communities) ? data.communities : []);
      setCountsByTab(data.countsByTab || {});
      setRelatedTerms(Array.isArray(data.relatedTerms) ? data.relatedTerms : []);
      setTotalCount(Number(data.totalCount || 0));
      setArchiveTotal(Number(data.archiveTotal || 0));
      setCursor(Number(data.cursor || 0));
      const sameCursor = append && String(data.nextCursor || '') === String(cursorOffset) && incoming.length === 0;
      setNextCursor(sameCursor ? '' : String(data.nextCursor || ''));
      setPrevCursor(String(data.prevCursor || ''));
      setHasMore(sameCursor ? false : Boolean(data.hasMore));
      setDidYouMean(typeof data.didYouMean === 'string' ? data.didYouMean : '');
      setHasSearched(true);
    } catch {
      setSearchError('Falha ao consultar o índice de pesquisa. Tente novamente.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (initialQuery) {
      const f = { ...filters, q: initialQuery };
      setFilters(f);
      void runSearch(f, 0, false);
    }
  }, [initialQuery]);

  // Optional auto-load via IntersectionObserver
  useEffect(() => {
    if (!autoLoad || !hasMore || loadingMore || loading || !nextCursor) return;
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) {
        void runSearch(filters, Number(nextCursor), true);
      }
    }, { rootMargin: '800px 0px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [autoLoad, hasMore, loadingMore, loading, nextCursor, filters]);

  const handleInvestigativeInterpret = async () => {
    if (!investigativePrompt.trim() || interpreting) return;
    setInterpreting(true);
    try {
      const res = await fetch('/api/nexus/interpret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: investigativePrompt.trim() })
      });
      const data = await res.json();
      if (data?.success) {
        const next: NexusSearchFilters = {
          ...DEFAULT_FILTERS,
          ...data.filters,
          q: data.query || investigativePrompt.trim(),
          tab: 'all'
        };
        setFilters(next);
        setInterpretNote({
          engine: data.engine === 'gemini' ? 'Gemini' : 'Parser Estrutural',
          text: data.explanation || 'Filtros aplicados automaticamente.'
        });
        void runSearch(next, 0, false, true);
      }
    } catch {
      onNotify('Erro ao interpretar pedido de busca.');
    } finally {
      setInterpreting(false);
    }
  };

  const handleSaveCurrentSearch = () => {
    if (!filters.q.trim() && !filters.author && !filters.community) {
      onNotify('Execute uma pesquisa antes de salvar.');
      return;
    }
    const item: NexusSavedSearch = {
      id: `ss-${Date.now()}`,
      name: filters.q.trim() || filters.author || filters.community || 'Pesquisa salva',
      query: filters.q,
      filters,
      alertEnabled: true,
      alertFrequency: alertFreq,
      createdAt: Date.now(),
      lastCount: totalCount,
      lastRunAt: Date.now()
    };
    onSaveSearch(item);
    onNotify('Pesquisa salva com alerta ativado!');
  };

  const activeTab = filters.tab || 'all';

  return (
    <div className="space-y-4">
      {/* Investigative Natural Language Bar */}
      <div className={`p-4 rounded-2xl border ${cardBg} space-y-3`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-400">
            <Sparkles className="w-4 h-4" />
            <span>Pesquisa Universal & Investigativa (Sem Limite Artificial)</span>
          </div>
          {archiveTotal > 0 && (
            <span className={`text-xs ${muted}`}>{archiveTotal.toLocaleString('pt-BR')} publicações no índice local + busca ao vivo</span>
          )}
        </div>

        {/* Main Operator Search Input */}
        <form
          onSubmit={(e) => { e.preventDefault(); void runSearch(filters, 0, false, true); }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="relative flex-1">
            <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${muted}`} />
            <input
              type="text"
              value={filters.q}
              onChange={(e) => setFilters(prev => ({ ...prev, q: e.target.value }))}
              placeholder='Ex: "Avengers Doomsday" from:usuario after:2026-01-01 min_likes:100 -spoiler'
              className={`w-full h-11 pl-10 pr-9 rounded-xl border text-sm focus:outline-none focus:border-teal-400 ${inputBg}`}
            />
            {filters.q && (
              <button
                type="button"
                onClick={() => setFilters(prev => ({ ...prev, q: '' }))}
                className={`absolute right-3 top-1/2 -translate-y-1/2 ${muted} hover:text-white`}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <div className={`h-11 p-1 rounded-xl border flex items-center text-[11px] font-bold ${inputBg}`}>
              <button
                type="button"
                onClick={() => setShowVisualBuilder(false)}
                className={`h-full px-2.5 rounded-lg transition-colors ${!showVisualBuilder ? 'bg-teal-500 text-black' : muted}`}
              >
                Texto
              </button>
              <button
                type="button"
                onClick={() => setShowVisualBuilder(true)}
                className={`h-full px-2.5 rounded-lg transition-colors flex items-center gap-1 ${showVisualBuilder ? 'bg-teal-500 text-black' : muted}`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Visual</span>
              </button>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="h-11 px-5 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:opacity-50 text-black font-bold text-sm flex items-center gap-1.5"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>Pesquisar</span>
            </button>
          </div>
        </form>

        {/* Natural Language Investigative Box */}
        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <input
            type="text"
            value={investigativePrompt}
            onChange={(e) => setInvestigativePrompt(e.target.value)}
            placeholder='Linguagem natural: "Encontre discussões sobre GTA 6 nos últimos 6 meses com pelo menos 500 curtidas e críticas"'
            className={`flex-1 h-9 px-3.5 rounded-xl border text-xs focus:outline-none focus:border-teal-400 ${inputBg}`}
          />
          <button
            type="button"
            onClick={handleInvestigativeInterpret}
            disabled={interpreting || !investigativePrompt.trim()}
            className="h-9 px-4 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-300 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            {interpreting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>Interpretar Pedido</span>
          </button>
        </div>

        {/* Inline Operator Autocomplete Hints */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {OPERATOR_HINTS.map(op => (
            <button
              key={op}
              type="button"
              onClick={() => setFilters(prev => ({ ...prev, q: `${prev.q}${prev.q ? ' ' : ''}${op}` }))}
              className={`shrink-0 px-2 py-0.5 rounded-md border text-[11px] font-mono transition-colors ${inputBg} hover:border-teal-400 hover:text-teal-300`}
            >
              {op}
            </button>
          ))}
        </div>

        {interpretNote && (
          <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-400/30 text-xs text-indigo-200 flex items-center justify-between gap-2">
            <span><strong>{interpretNote.engine}:</strong> {interpretNote.text}</span>
            <button type="button" onClick={() => setInterpretNote(null)}><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {syntaxErrors.length > 0 && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 space-y-1">
            {syntaxErrors.map((err, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{err}</span>
              </div>
            ))}
          </div>
        )}

        {didYouMean && didYouMean.toLowerCase() !== filters.q.trim().toLowerCase() && (
          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200 flex items-center justify-between gap-2">
            <span>
              Você quis dizer:{' '}
              <button
                type="button"
                onClick={() => {
                  const next = { ...filters, q: didYouMean };
                  setFilters(next);
                  void runSearch(next, 0, false, true);
                }}
                className="font-bold underline hover:text-amber-100"
              >
                {didYouMean}
              </button>
              ? (Sua pesquisa original não foi alterada.)
            </span>
            <button type="button" onClick={() => setDidYouMean('')}><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {/* Visual Advanced Filter Builder */}
        {showVisualBuilder && (
          <div className={`pt-3 mt-1 border-t grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs ${isLight ? 'border-zinc-200' : 'border-white/[0.08]'}`}>
            <input value={filters.exactPhrase || ''} onChange={e => setFilters(p => ({ ...p, exactPhrase: e.target.value }))} placeholder="Frase exata" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input value={filters.allWords || ''} onChange={e => setFilters(p => ({ ...p, allWords: e.target.value }))} placeholder="Exigir todas as palavras" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input value={filters.anyWords || ''} onChange={e => setFilters(p => ({ ...p, anyWords: e.target.value }))} placeholder="Qualquer uma das palavras" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input value={filters.excludeWords || ''} onChange={e => setFilters(p => ({ ...p, excludeWords: e.target.value }))} placeholder="Excluir palavras" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />

            <input value={filters.author || ''} onChange={e => setFilters(p => ({ ...p, author: e.target.value }))} placeholder="Autor (@usuario)" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input value={filters.excludeAuthor || ''} onChange={e => setFilters(p => ({ ...p, excludeAuthor: e.target.value }))} placeholder="Excluir autor" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input value={filters.community || ''} onChange={e => setFilters(p => ({ ...p, community: e.target.value }))} placeholder="Comunidade (ex: movies)" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input value={filters.excludeCommunity || ''} onChange={e => setFilters(p => ({ ...p, excludeCommunity: e.target.value }))} placeholder="Excluir comunidade" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input value={filters.location || ''} onChange={e => setFilters(p => ({ ...p, location: e.target.value }))} placeholder="Localização (ex: Brasil)" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input value={filters.domain || ''} onChange={e => setFilters(p => ({ ...p, domain: e.target.value }))} placeholder="Domínio (ex: youtube.com)" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />

            <input value={filters.hashtag || ''} onChange={e => setFilters(p => ({ ...p, hashtag: e.target.value }))} placeholder="#hashtag" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input value={filters.mention || ''} onChange={e => setFilters(p => ({ ...p, mention: e.target.value }))} placeholder="Menção @usuario" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <select value={filters.lang || 'all'} onChange={e => setFilters(p => ({ ...p, lang: e.target.value }))} className={`h-8 px-2 rounded-lg border ${inputBg}`}>
              <option value="all">Qualquer idioma</option>
              <option value="pt">Português (pt)</option>
              <option value="en">Inglês (en)</option>
              <option value="es">Espanhol (es)</option>
            </select>
            <select value={filters.datePreset || 'all'} onChange={e => setFilters(p => ({ ...p, datePreset: e.target.value as any }))} className={`h-8 px-2 rounded-lg border ${inputBg}`}>
              <option value="all">Qualquer data</option>
              <option value="1h">Última hora</option>
              <option value="24h">Últimas 24 horas</option>
              <option value="7d">Últimos 7 dias</option>
              <option value="30d">Último mês</option>
              <option value="1y">Último ano</option>
              <option value="custom">Período personalizado</option>
            </select>

            {filters.datePreset === 'custom' && (
              <>
                <input type="date" value={filters.after || ''} onChange={e => setFilters(p => ({ ...p, after: e.target.value }))} className={`h-8 px-2 rounded-lg border ${inputBg}`} />
                <input type="date" value={filters.before || ''} onChange={e => setFilters(p => ({ ...p, before: e.target.value }))} className={`h-8 px-2 rounded-lg border ${inputBg}`} />
              </>
            )}

            <input type="number" min={0} value={filters.minLikes ?? ''} onChange={e => setFilters(p => ({ ...p, minLikes: e.target.value ? Number(e.target.value) : undefined }))} placeholder="Mín. curtidas" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input type="number" min={0} value={filters.maxLikes ?? ''} onChange={e => setFilters(p => ({ ...p, maxLikes: e.target.value ? Number(e.target.value) : undefined }))} placeholder="Máx. curtidas" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input type="number" min={0} value={filters.minComments ?? ''} onChange={e => setFilters(p => ({ ...p, minComments: e.target.value ? Number(e.target.value) : undefined }))} placeholder="Mín. comentários" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input type="number" min={0} value={filters.maxComments ?? ''} onChange={e => setFilters(p => ({ ...p, maxComments: e.target.value ? Number(e.target.value) : undefined }))} placeholder="Máx. comentários" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input type="number" min={0} value={filters.minReposts ?? ''} onChange={e => setFilters(p => ({ ...p, minReposts: e.target.value ? Number(e.target.value) : undefined }))} placeholder="Mín. reposts" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input type="number" min={0} value={filters.minViews ?? ''} onChange={e => setFilters(p => ({ ...p, minViews: e.target.value ? Number(e.target.value) : undefined }))} placeholder="Mín. visualizações" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />
            <input type="number" min={0} value={filters.minSaves ?? ''} onChange={e => setFilters(p => ({ ...p, minSaves: e.target.value ? Number(e.target.value) : undefined }))} placeholder="Mín. salvamentos" className={`h-8 px-2.5 rounded-lg border ${inputBg}`} />

            <select value={filters.mediaType || 'all'} onChange={e => setFilters(p => ({ ...p, mediaType: e.target.value as any }))} className={`h-8 px-2 rounded-lg border ${inputBg}`}>
              <option value="all">Qualquer mídia</option>
              <option value="images">Com imagens</option>
              <option value="videos">Com vídeos</option>
              <option value="links">Com links</option>
              <option value="text">Somente texto</option>
              <option value="polls">Enquetes</option>
              <option value="articles">Artigos</option>
            </select>
            <select value={filters.matchMode || 'hybrid'} onChange={e => setFilters(p => ({ ...p, matchMode: e.target.value as any }))} className={`h-8 px-2 rounded-lg border ${inputBg}`}>
              <option value="hybrid">Busca: Híbrida (Exata + Semântica)</option>
              <option value="exact">Somente correspondência exata</option>
              <option value="literal">Correspondência literal</option>
              <option value="semantic">Busca semântica por contexto</option>
            </select>
            <select value={filters.hasReplies || 'all'} onChange={e => setFilters(p => ({ ...p, hasReplies: e.target.value as any }))} className={`h-8 px-2 rounded-lg border ${inputBg}`}>
              <option value="all">Com ou sem respostas</option>
              <option value="yes">Apenas com respostas</option>
              <option value="no">Sem respostas</option>
            </select>

            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-2 pt-1">
              {[
                { key: 'onlyOriginal', label: 'Apenas originais' },
                { key: 'excludeReposts', label: 'Sem reposts' },
                { key: 'excludeReplies', label: 'Sem respostas' },
                { key: 'onlyFollowed', label: 'Só contas seguidas' },
                { key: 'onlyUnfollowed', label: 'Só não seguidos' },
                { key: 'withUpdates', label: 'Com atualizações' },
                { key: 'activeDiscussions', label: 'Discussões ativas (5+)' },
                { key: 'diverseAuthors', label: 'Diversificar autores' }
              ].map(cb => (
                <label key={cb.key} className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border cursor-pointer ${inputBg}`}>
                  <input
                    type="checkbox"
                    checked={Boolean((filters as any)[cb.key])}
                    onChange={(e) => setFilters(p => ({ ...p, [cb.key]: e.target.checked }))}
                    className="accent-teal-500"
                  />
                  <span>{cb.label}</span>
                </label>
              ))}
              <button
                type="button"
                onClick={() => { setFilters(DEFAULT_FILTERS); }}
                className="ml-auto px-3 py-1 rounded-lg text-rose-400 hover:bg-rose-500/10"
              >
                Limpar tudo
              </button>
            </div>
          </div>
        )}

        {/* Sort + Save Alert + Share + AutoLoad */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filters.sort || 'relevant'}
              onChange={(e) => {
                const next = { ...filters, sort: e.target.value as any };
                setFilters(next);
                if (hasSearched) void runSearch(next, 0, false);
              }}
              className={`h-8 px-2.5 rounded-lg border ${inputBg}`}
            >
              <option value="relevant">Ordenar: Relevância</option>
              <option value="recent">Mais recentes</option>
              <option value="oldest">Mais antigos</option>
              <option value="likes">Mais curtidos</option>
              <option value="comments">Mais comentados</option>
              <option value="reposts">Mais republicados</option>
              <option value="views">Mais visualizados</option>
              <option value="saves">Mais salvos</option>
              <option value="pop1h">Populares na última hora</option>
              <option value="pop24h">Populares nas últimas 24h</option>
              <option value="pop7d">Populares na última semana</option>
              <option value="pop30d">Populares no último mês</option>
              <option value="pop1y">Populares no último ano</option>
              <option value="controversial">Mais controversos</option>
              <option value="discussed">Mais discutidos</option>
              <option value="growth">Maior crescimento</option>
              <option value="growth_asc">Menor crescimento</option>
            </select>
            {onSetDefaultSort && (filters.sort || 'relevant') !== (defaultSort || 'relevant') && (
              <button
                type="button"
                onClick={() => {
                  onSetDefaultSort((filters.sort || 'relevant') as any);
                  onNotify('Ordenação padrão salva!');
                }}
                className="text-[11px] text-teal-400 hover:underline"
              >
                Definir como padrão
              </button>
            )}
            <label className={`flex items-center gap-1.5 cursor-pointer ${muted}`}>
              <input type="checkbox" checked={autoLoad} onChange={e => setAutoLoad(e.target.checked)} className="accent-teal-500" />
              <span>Carregar automaticamente ao rolar</span>
            </label>
          </div>
          <div className="flex items-center gap-1.5">
            <select value={alertFreq} onChange={e => setAlertFreq(e.target.value as any)} className={`h-8 px-2 rounded-lg border ${inputBg}`}>
              <option value="realtime">Alerta: Tempo real</option>
              <option value="daily">Diário</option>
              <option value="weekly">Semanal</option>
            </select>
            <button type="button" onClick={handleSaveCurrentSearch} className={`h-8 px-2.5 rounded-lg border flex items-center gap-1 hover:border-teal-400 ${inputBg}`}>
              <Bell className="w-3.5 h-3.5 text-teal-400" />
              <span>Salvar alerta</span>
            </button>
            <button
              type="button"
              onClick={() => {
                try { navigator.clipboard?.writeText(JSON.stringify(filters)); } catch {}
                onNotify('Configuração completa da pesquisa copiada!');
              }}
              className={`h-8 px-2.5 rounded-lg border flex items-center gap-1 hover:border-teal-400 ${inputBg}`}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            {hasSearched && (
              <button
                type="button"
                onClick={() => void runSearch(filters, 0, false, true)}
                className={`h-8 px-2.5 rounded-lg border flex items-center gap-1 hover:border-teal-400 ${inputBg}`}
                title="Atualizar resultados ao vivo"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>

        {/* Saved Searches & Recent History */}
        {(savedSearches.length > 0 || recentHistory.length > 0) && (
          <div className={`pt-2 border-t space-y-2 text-[11px] ${isLight ? 'border-zinc-200' : 'border-white/[0.06]'}`}>
            {savedSearches.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`flex items-center gap-1 ${muted}`}><Bookmark className="w-3 h-3 text-teal-400" /> Salvas:</span>
                {savedSearches.map(ss => (
                  <div key={ss.id} className={`flex items-center gap-1 px-2 py-0.5 rounded-full border ${inputBg}`}>
                    <button type="button" onClick={() => { setFilters(ss.filters); void runSearch(ss.filters, 0, false); }} className="hover:text-teal-400 font-medium">
                      {ss.name} ({ss.alertFrequency})
                    </button>
                    <button type="button" onClick={() => onDeleteSavedSearch(ss.id)} className="text-zinc-500 hover:text-rose-400">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {recentHistory.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`flex items-center gap-1 ${muted}`}><History className="w-3 h-3" /> Recentes:</span>
                {recentHistory.slice(0, 7).map(term => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      const next = { ...filters, q: term };
                      setFilters(next);
                      void runSearch(next, 0, false);
                    }}
                    className={`px-2 py-0.5 rounded-full border hover:border-teal-400 ${inputBg}`}
                  >
                    {term}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setRecentHistory([]);
                    try { localStorage.removeItem('nexus_search_history'); } catch {}
                    void fetch('/api/nexus/search/history/clear', { method: 'POST' });
                    onNotify('Histórico de pesquisa apagado.');
                  }}
                  className="ml-auto text-zinc-500 hover:text-rose-400 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" /> Limpar
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Category Tabs with Counts */}
      {hasSearched && (
        <>
          <div className={`flex items-center gap-1 overflow-x-auto pb-1 border-b ${isLight ? 'border-zinc-200' : 'border-white/[0.08]'}`}>
            {SEARCH_TABS.map(tab => {
              const active = activeTab === tab.id;
              const cnt = countsByTab[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    const next = { ...filters, tab: tab.id };
                    setFilters(next);
                    if (!['comments', 'people', 'communities'].includes(tab.id)) {
                      void runSearch(next, 0, false);
                    }
                  }}
                  className={`shrink-0 px-3 py-2 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
                    active ? 'border-teal-400 text-teal-400' : `border-transparent ${muted} hover:text-white`
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof cnt === 'number' && (
                    <span className={`px-1.5 rounded text-[10px] ${active ? 'bg-teal-500/20' : 'bg-white/10'}`}>{cnt}</span>
                  )}
                </button>
              );
            })}
          </div>

          {relatedTerms.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className={muted}>Assuntos conectados:</span>
              {relatedTerms.map(term => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    if (term.startsWith('r/')) onOpenCommunity(term.slice(2));
                    else {
                      const next = { ...filters, q: term, tab: 'all' as const };
                      setFilters(next);
                      void runSearch(next, 0, false, true);
                    }
                  }}
                  className={`px-2.5 py-0.5 rounded-full border hover:border-teal-400 hover:text-teal-400 ${cardBg}`}
                >
                  {term.startsWith('r/') ? term : `#${term}`}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {searchError && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300 flex items-center justify-between">
          <span>{searchError}</span>
          <button type="button" onClick={() => void runSearch(filters, cursor, false)} className="px-3 py-1 rounded-lg bg-rose-500 text-white text-xs font-bold">
            Tentar novamente
          </button>
        </div>
      )}

      {/* Results View */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map(n => (
            <div key={n} className={`h-28 rounded-2xl border animate-pulse ${cardBg}`} />
          ))}
        </div>
      ) : !hasSearched ? (
        <div className={`p-10 rounded-2xl border text-center space-y-2 ${cardBg}`}>
          <Search className="w-8 h-8 mx-auto text-teal-400 opacity-80" />
          <h3 className="font-bold text-base">Pesquisa unificada sem limites artificiais</h3>
          <p className={`text-xs max-w-lg mx-auto ${muted}`}>
            Pesquise simultaneamente no X, Reddit, YouTube e em todo o arquivo histórico indexado. Use operadores, filtros visuais ou peça em linguagem natural.
          </p>
        </div>
      ) : activeTab === 'comments' ? (
        <div className="space-y-2.5">
          {comments.length === 0 ? (
            <div className={`p-8 rounded-2xl border text-center text-sm ${cardBg} ${muted}`}>
              Nenhum comentário indexado corresponde ainda. Abra discussões para indexar centenas de respostas automaticamente.
            </div>
          ) : comments.map(c => (
            <div key={c.id} className={`p-4 rounded-2xl border ${cardBg} space-y-2`}>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-3.5 h-3.5 text-teal-400" />
                  <span className="font-bold">@{c.author}</span>
                  {c.community && <span className={muted}>em r/{c.community}</span>}
                  {c.age && <span className={muted}>· {c.age}</span>}
                </div>
                <span className={muted}>{c.score} pts</span>
              </div>
              {c.postTitle && <div className={`text-xs italic ${muted}`}>Discussão: {c.postTitle}</div>}
              <p className="text-sm leading-relaxed">{c.body}</p>
              <button
                type="button"
                onClick={() => onOpenDiscussion({
                  id: c.postId,
                  source: c.postId.startsWith('x:') ? 'x' : c.postId.startsWith('reddit:') ? 'reddit' : 'nexus',
                  kind: 'discussion',
                  title: c.postTitle,
                  text: '',
                  author: '',
                  authorHandle: '',
                  community: c.community,
                  url: c.postUrl || '',
                  createdAt: c.createdAt,
                  likes: 0,
                  comments: 0,
                  reposts: 0,
                  views: 0
                }, c.id)}
                className="text-xs font-semibold text-teal-400 hover:underline"
              >
                Abrir discussão neste comentário →
              </button>
            </div>
          ))}
        </div>
      ) : activeTab === 'people' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {people.map((p, i) => (
            <div key={i} className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${cardBg}`}>
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-teal-500/20 text-teal-300 font-bold flex items-center justify-center shrink-0">
                  {String(p.name || p.handle || '?').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate flex items-center gap-1">
                    {p.name}
                    {p.verified && <Check className="w-3.5 h-3.5 text-sky-400" />}
                  </div>
                  <div className={`text-xs truncate ${muted}`}>{p.handle}{p.followers ? ` · ${p.followers}` : ''}</div>
                  {p.bio && <p className={`text-xs truncate mt-0.5 ${muted}`}>{p.bio}</p>}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenProfile(String(p.handle || '').replace(/^@/, ''))}
                className="px-3 py-1.5 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 text-teal-400 text-xs font-bold shrink-0"
              >
                Ver perfil
              </button>
            </div>
          ))}
        </div>
      ) : activeTab === 'communities' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {communities.map(c => (
            <div key={c.slug} className={`p-4 rounded-2xl border space-y-2 ${cardBg}`}>
              <div className="flex items-center justify-between">
                <div className="font-bold text-sm flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-teal-400" />
                  <span>{c.name}</span>
                </div>
                <span className={`text-[11px] ${muted}`}>{c.category}</span>
              </div>
              <p className={`text-xs line-clamp-2 ${muted}`}>{c.description}</p>
              <button
                type="button"
                onClick={() => onOpenCommunity(c.slug)}
                className="px-3 py-1.5 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 text-teal-400 text-xs font-bold"
              >
                Abrir comunidade →
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <div className={`text-xs flex items-center justify-between ${muted}`}>
            <span>
              Mostrando <strong>{posts.length}</strong> de <strong>{totalCount.toLocaleString('pt-BR')}</strong> resultado(s) correspondentes
              {hasMore ? ' (mais páginas disponíveis)' : ' — fim verdadeiro dos resultados'}
            </span>
          </div>
          {posts.length === 0 ? (
            <div className={`p-10 rounded-2xl border text-center text-sm ${cardBg} ${muted}`}>
              Nenhum resultado corresponde à combinação exata de filtros. Tente ampliar a data ou usar o modo Híbrido.
            </div>
          ) : (
            posts.map(p => renderPostCard(p, filters.q))
          )}

          {/* Cursor Pagination Controls */}
          <div ref={sentinelRef} className="flex items-center justify-center gap-3 pt-2 pb-4">
            {prevCursor && (
              <button
                type="button"
                onClick={() => void runSearch(filters, Number(prevCursor), false)}
                className={`px-4 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${cardBg}`}
              >
                <ChevronLeft className="w-4 h-4" /> Página anterior
              </button>
            )}
            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void runSearch(filters, Number(nextCursor), true)}
                className="px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:opacity-50 text-black text-xs font-bold flex items-center gap-2"
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{loadingMore ? 'Carregando mais...' : 'Carregar mais resultados'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
