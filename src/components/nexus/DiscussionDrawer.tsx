import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  MessageSquare,
  ArrowUp,
  ArrowDown,
  Search,
  Sparkles,
  Loader2,
  Languages,
  Quote,
  HelpCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Send,
  CornerDownRight,
  ExternalLink,
  Layers,
  Shield,
  Bookmark,
  Edit3,
  Trash2,
  Link2,
  Bell
} from 'lucide-react';
import type { NexusComment, NexusDiscussionAnalysis, NexusPost } from './types';
import { MediaLightbox } from '../MediaLightbox';

interface DiscussionDrawerProps {
  post: NexusPost;
  isLight: boolean;
  focusCommentId?: string;
  blindVoting?: boolean;
  contestMode?: boolean;
  savedComments?: string[];
  followedBranches?: string[];
  onToggleSaveComment?: (id: string) => void;
  onToggleFollowBranch?: (id: string) => void;
  onClose: () => void;
  onOpenExternal: (url: string) => void;
  onNotify: (msg: string) => void;
}

type CommentSort = 'relevant' | 'top' | 'useful' | 'recent' | 'oldest' | 'replies' | 'controversial' | 'op' | 'mod';

export const DiscussionDrawer: React.FC<DiscussionDrawerProps> = ({
  post,
  isLight,
  focusCommentId,
  blindVoting = false,
  contestMode = false,
  savedComments = [],
  followedBranches = [],
  onToggleSaveComment,
  onToggleFollowBranch,
  onClose,
  onOpenExternal,
  onNotify
}) => {
  const [comments, setComments] = useState<NexusComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [lightboxState, setLightboxState] = useState<{ images: string[]; index: number; caption?: string } | null>(null);
  const [analysis, setAnalysis] = useState<NexusDiscussionAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [showSummary, setShowSummary] = useState(true);
  const [activeClusterTopic, setActiveClusterTopic] = useState<string>('');
  const [commentQuery, setCommentQuery] = useState('');
  const [commentAuthor, setCommentAuthor] = useState('');
  const [commentLang, setCommentLang] = useState<'all' | 'pt' | 'en'>('all');
  const [minScore, setMinScore] = useState('');
  const [sortBy, setSortBy] = useState<CommentSort>('relevant');
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [localVotes, setLocalVotes] = useState<Record<string, 'up' | 'down'>>({});
  const [replyDraft, setReplyDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<NexusComment | null>(null);
  const [quotedText, setQuotedText] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentBody, setEditingCommentBody] = useState('');
  const [translatedMap, setTranslatedMap] = useState<Record<string, string>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string>(focusCommentId || '');
  const [contextBranchId, setContextBranchId] = useState<string>('');

  const cardBg = isLight ? 'bg-white border-zinc-200 text-zinc-900' : 'bg-[#0E1118] border-white/10 text-zinc-100';
  const subBg = isLight ? 'bg-zinc-50 border-zinc-200' : 'bg-[#141822] border-white/[0.08]';
  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    setAnalysis(null);
    setActiveClusterTopic('');
    fetch('/api/nexus/discussion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        postId: post.id,
        source: post.source,
        url: post.url,
        title: post.title || post.text.slice(0, 100),
        community: post.community
      })
    })
      .then(r => r.json())
      .then(data => {
        if (cancelled) return;
        if (data?.success === false) {
          setLoadError(data.error || 'Não foi possível carregar os comentários agora.');
          setComments([]);
          return;
        }
        const list = Array.isArray(data?.comments) ? data.comments : [];
        setComments(list);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError('Falha ao conectar para buscar os comentários.');
          onNotify('Não foi possível carregar os comentários agora.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [post.id, reloadTick]);

  const handleAnalyze = async () => {
    if (analyzing || comments.length === 0) return;
    setAnalyzing(true);
    try {
      const res = await fetch('/api/nexus/discussion/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: post.id,
          title: post.title || post.text.slice(0, 120),
          comments
        })
      });
      const data = await res.json();
      if (data?.success && data.analysis) {
        setAnalysis(data.analysis);
        setShowSummary(true);
      }
    } catch {
      onNotify('Falha ao organizar a discussão.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleTranslate = async (id: string, text: string) => {
    if (translatedMap[id]) {
      setTranslatedMap(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    setTranslatingId(id);
    try {
      const res = await fetch('/api/nexus/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, targetLang: 'pt-BR' })
      });
      const data = await res.json();
      if (data?.translated && data.engine === 'gemini') {
        setTranslatedMap(prev => ({ ...prev, [id]: data.translated }));
      } else {
        onNotify(data?.error || 'Tradução indisponível no momento.');
      }
    } catch {
      onNotify('Erro ao traduzir comentário.');
    } finally {
      setTranslatingId(null);
    }
  };

  const handleSubmitReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyDraft.trim()) return;
    try {
      const res = await fetch('/api/nexus/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: post.id,
          parentId: replyTarget?.id || null,
          body: replyDraft.trim(),
          quotedText: quotedText || undefined
        })
      });
      const data = await res.json();
      if (data?.success && data.comment) {
        setComments(prev => [data.comment, ...prev]);
        setReplyDraft('');
        setReplyTarget(null);
        setQuotedText('');
        onNotify('Resposta publicada na discussão!');
      }
    } catch {
      onNotify('Erro ao publicar resposta.');
    }
  };

  const jumpToComment = (id: string) => {
    setActiveClusterTopic('');
    setContextBranchId('');
    setHighlightedId(id);
    setTimeout(() => {
      const el = document.getElementById(`nexus-comment-${id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const activeClusterIds = useMemo(() => {
    if (!activeClusterTopic || !analysis) return null;
    const found = analysis.clusters.find(c => c.topic === activeClusterTopic);
    return found ? new Set(found.commentIds) : null;
  }, [activeClusterTopic, analysis]);

  const contextChain = useMemo(() => {
    if (!contextBranchId) return [];
    const map = new Map(comments.map(c => [c.id, c]));
    const chain: NexusComment[] = [];
    let cur = map.get(contextBranchId);
    let guard = 0;
    while (cur && guard < 12) {
      chain.unshift(cur);
      cur = cur.parentId ? map.get(cur.parentId) : undefined;
      guard++;
    }
    return chain;
  }, [contextBranchId, comments]);

  const visibleComments = useMemo(() => {
    let list = [...comments];
    if (activeClusterIds) {
      list = list.filter(c => activeClusterIds.has(c.id));
    }
    if (commentQuery.trim()) {
      const q = commentQuery.trim().toLowerCase();
      list = list.filter(c => c.body.toLowerCase().includes(q) || c.author.toLowerCase().includes(q));
    }
    if (commentAuthor.trim()) {
      const a = commentAuthor.trim().replace(/^@/, '').toLowerCase();
      list = list.filter(c => c.author.toLowerCase().includes(a));
    }
    if (minScore.trim()) {
      const ms = Number(minScore);
      if (Number.isFinite(ms)) list = list.filter(c => (c.score || 0) >= ms);
    }
    if (commentLang !== 'all') {
      const ptRe = /\b(não|nao|que|para|como|mais|muito|sobre|também|isso|esse|essa|você|está|aqui)\b/i;
      list = list.filter(c => commentLang === 'pt' ? ptRe.test(c.body) : !ptRe.test(c.body));
    }
    if (sortBy === 'op') {
      list = list.filter(c => c.authorRole === 'op' || c.author === post.author);
    } else if (sortBy === 'mod') {
      list = list.filter(c => c.authorRole === 'mod' || c.authorRole === 'official');
    }

    const sorted = [...list];
    if (contestMode) {
      // Contest mode shuffles display order deterministically by id hash
      sorted.sort((a, b) => a.id.localeCompare(b.id));
    } else if (sortBy === 'top') sorted.sort((a, b) => (b.score || 0) - (a.score || 0));
    else if (sortBy === 'useful') sorted.sort((a, b) => (b.body.length * 0.1 + (b.score || 0) * 2) - (a.body.length * 0.1 + (a.score || 0) * 2));
    else if (sortBy === 'recent') sorted.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    else if (sortBy === 'oldest') sorted.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    else if (sortBy === 'replies') sorted.sort((a, b) => (b.repliesCount || 0) - (a.repliesCount || 0));
    else if (sortBy === 'controversial') sorted.sort((a, b) => ((b.repliesCount || 0) + 1) / (Math.abs(b.score) + 2) - ((a.repliesCount || 0) + 1) / (Math.abs(a.score) + 2));
    else sorted.sort((a, b) => (b.score || 0) + (b.depth === 0 ? 5 : 0) - ((a.score || 0) + (a.depth === 0 ? 5 : 0)));
    return sorted;
  }, [comments, activeClusterIds, commentQuery, commentAuthor, commentLang, minScore, sortBy, post.author, contestMode]);

  const highlightText = (text: string) => {
    const q = commentQuery.trim();
    if (!q || q.length < 2) return text;
    const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
    return parts.map((part, i) =>
      part.toLowerCase() === q.toLowerCase()
        ? <mark key={i} className="bg-amber-400/30 text-amber-200 rounded px-0.5">{part}</mark>
        : <React.Fragment key={i}>{part}</React.Fragment>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-end"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-4xl h-full border-l flex flex-col shadow-2xl ${cardBg}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`shrink-0 px-5 py-3.5 border-b flex items-center justify-between gap-3 ${subBg}`}>
          <div className="min-w-0">
            <div className={`text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5 ${muted}`}>
              <MessageSquare className="w-3.5 h-3.5 text-teal-400" />
              <span>Discussão Navegável · {post.source.toUpperCase()}</span>
              {post.community && <span>· r/{post.community}</span>}
              {blindVoting && <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">Votação às cegas</span>}
              {contestMode && <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[10px]">Modo concurso</span>}
            </div>
            <h2 className="text-sm sm:text-base font-bold truncate mt-0.5">
              {post.title || post.text.slice(0, 90)}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleAnalyze}
              disabled={analyzing || comments.length === 0}
              className="h-8 px-3 rounded-lg bg-teal-500 hover:bg-teal-400 disabled:opacity-40 text-black text-xs font-bold flex items-center gap-1.5"
            >
              {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>Organizar por Tópicos</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenExternal(post.url)}
              title="Abrir origem"
              className={`h-8 w-8 rounded-lg border flex items-center justify-center ${subBg} hover:border-teal-400`}
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className={`h-8 w-8 rounded-lg border flex items-center justify-center ${subBg} hover:border-rose-400`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Original Post Context */}
          <div className={`p-4 rounded-2xl border ${subBg} space-y-2`}>
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold">{post.author}</span>
                <span className={muted}>@{post.authorHandle}</span>
                {post.dateLabel && <span className={muted}>· {post.dateLabel}</span>}
              </div>
              <button
                type="button"
                onClick={() => handleTranslate(post.id, `${post.title || ''}\n${post.text}`)}
                className="flex items-center gap-1 text-teal-400 hover:underline font-medium"
              >
                <Languages className="w-3.5 h-3.5" />
                <span>{translatedMap[post.id] ? 'Ver original' : 'Traduzir'}</span>
              </button>
            </div>
            {post.title && <h3 className="text-base font-bold leading-snug">{post.title}</h3>}
            {post.text && (
              <p className="text-sm leading-relaxed whitespace-pre-wrap">
                {translatedMap[post.id] || post.text}
              </p>
            )}
          </div>

          {/* Navigable Discussion Intelligence Panel */}
          {analysis && (
            <div className={`p-4 rounded-2xl border space-y-3 ${isLight ? 'bg-teal-50/70 border-teal-200' : 'bg-teal-500/[0.06] border-teal-500/25'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-400">
                  <Layers className="w-4 h-4" />
                  <span>Mapa da Discussão ({analysis.engine === 'gemini' ? 'IA Gemini' : 'Análise Estrutural'})</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSummary(v => !v)}
                  className="text-xs text-teal-400 hover:underline"
                >
                  {showSummary ? 'Recolher' : 'Expandir'}
                </button>
              </div>
              {showSummary && (
                <>
                  <p className="text-xs sm:text-sm leading-relaxed">{analysis.summary}</p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setActiveClusterTopic('')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                        !activeClusterTopic ? 'bg-teal-500 text-black border-teal-400' : `${subBg}`
                      }`}
                    >
                      Todos ({comments.length})
                    </button>
                    {analysis.clusters.map(cl => (
                      <button
                        key={cl.topic}
                        type="button"
                        onClick={() => setActiveClusterTopic(activeClusterTopic === cl.topic ? '' : cl.topic)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                          activeClusterTopic === cl.topic ? 'bg-teal-500 text-black border-teal-400' : `${subBg} hover:border-teal-400`
                        }`}
                      >
                        {cl.topic} ({cl.count})
                      </button>
                    ))}
                  </div>

                  {analysis.arguments.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      {(['favor', 'contra', 'complementar'] as const).map(stance => {
                        const items = analysis.arguments.filter(a => a.stance === stance);
                        if (!items.length) return null;
                        const label = stance === 'favor' ? 'Favoráveis' : stance === 'contra' ? 'Contrários / Críticas' : 'Complementares';
                        const tone = stance === 'favor' ? 'text-emerald-400' : stance === 'contra' ? 'text-rose-400' : 'text-sky-400';
                        return (
                          <div key={stance} className={`p-2.5 rounded-xl border ${subBg} space-y-1.5`}>
                            <div className={`text-[11px] font-bold uppercase ${tone}`}>{label}</div>
                            {items.slice(0, 3).map(item => (
                              <button
                                key={item.commentId + item.claim}
                                type="button"
                                onClick={() => jumpToComment(item.commentId)}
                                className="block w-full text-left text-xs hover:text-teal-400 line-clamp-2"
                              >
                                “{item.claim}”
                              </button>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {(analysis.unansweredQuestions.length > 0 || analysis.duplicateGroups.length > 0) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {analysis.unansweredQuestions.length > 0 && (
                        <div className={`p-2.5 rounded-xl border ${subBg} space-y-1`}>
                          <div className="text-[11px] font-bold text-amber-400 flex items-center gap-1 uppercase">
                            <HelpCircle className="w-3.5 h-3.5" /> Perguntas sem resposta
                          </div>
                          {analysis.unansweredQuestions.slice(0, 4).map(uq => (
                            <button
                              key={uq.commentId}
                              type="button"
                              onClick={() => jumpToComment(uq.commentId)}
                              className="block w-full text-left text-xs hover:text-amber-300 truncate"
                            >
                              • {uq.question}
                            </button>
                          ))}
                        </div>
                      )}
                      {analysis.duplicateGroups.length > 0 && (
                        <div className={`p-2.5 rounded-xl border ${subBg} space-y-1`}>
                          <div className="text-[11px] font-bold text-zinc-400 flex items-center gap-1 uppercase">
                            <AlertTriangle className="w-3.5 h-3.5" /> Comentários repetitivos
                          </div>
                          {analysis.duplicateGroups.slice(0, 3).map((dg, idx) => (
                            <div key={idx} className="text-xs text-zinc-400 truncate">
                              {dg.count}x: “{dg.textSample}”
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Context Breadcrumb when viewing a nested branch */}
          {contextChain.length > 0 && (
            <div className={`p-3 rounded-xl border ${subBg} space-y-1.5`}>
              <div className="flex items-center justify-between text-[11px] font-bold text-teal-400">
                <span>Caminho completo da resposta (contexto preservado)</span>
                <button type="button" onClick={() => setContextBranchId('')} className="hover:underline">Fechar contexto</button>
              </div>
              {contextChain.map((cc, i) => (
                <div key={cc.id} style={{ paddingLeft: `${i * 12}px` }} className="text-xs flex items-start gap-1.5">
                  <CornerDownRight className="w-3 h-3 mt-0.5 text-teal-400 shrink-0" />
                  <span><strong>@{cc.author}</strong>: {cc.body.slice(0, 140)}</span>
                </div>
              ))}
            </div>
          )}

          {/* In-Discussion Search & Sort Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${muted}`} />
              <input
                type="text"
                value={commentQuery}
                onChange={(e) => setCommentQuery(e.target.value)}
                placeholder="Pesquisar dentro dos comentários..."
                className={`w-full h-8 pl-8 pr-3 rounded-lg border text-xs focus:outline-none focus:border-teal-400 ${subBg}`}
              />
            </div>
            <input
              type="text"
              value={commentAuthor}
              onChange={(e) => setCommentAuthor(e.target.value)}
              placeholder="@autor"
              className={`w-28 h-8 px-2.5 rounded-lg border text-xs focus:outline-none focus:border-teal-400 ${subBg}`}
            />
            <input
              type="number"
              value={minScore}
              onChange={(e) => setMinScore(e.target.value)}
              placeholder="Min votos"
              className={`w-24 h-8 px-2.5 rounded-lg border text-xs focus:outline-none focus:border-teal-400 ${subBg}`}
            />
            <select
              value={commentLang}
              onChange={(e) => setCommentLang(e.target.value as any)}
              className={`h-8 px-2 rounded-lg border text-xs focus:outline-none focus:border-teal-400 ${subBg}`}
            >
              <option value="all">Todos idiomas</option>
              <option value="pt">Português</option>
              <option value="en">Outros/EN</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as CommentSort)}
              className={`h-8 px-2.5 rounded-lg border text-xs focus:outline-none focus:border-teal-400 ${subBg}`}
            >
              <option value="relevant">Relevantes</option>
              <option value="useful">Mais úteis</option>
              <option value="top">Mais votados</option>
              <option value="recent">Mais recentes</option>
              <option value="oldest">Mais antigos</option>
              <option value="replies">Mais respondidos</option>
              <option value="controversial">Mais controversos</option>
              <option value="op">Apenas Autor/OP</option>
              <option value="mod">Moderadores</option>
            </select>
          </div>

          {/* Reply Composer */}
          <form onSubmit={handleSubmitReply} className={`p-3 rounded-xl border ${subBg} space-y-2`}>
            {(replyTarget || quotedText) && (
              <div className="flex items-center justify-between gap-2 text-xs text-teal-400">
                <span className="truncate">
                  {replyTarget ? `Respondendo a @${replyTarget.author}` : 'Citação anexada'}
                  {quotedText ? `: “${quotedText.slice(0, 60)}...”` : ''}
                </span>
                <button type="button" onClick={() => { setReplyTarget(null); setQuotedText(''); }}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
                placeholder="Escreva uma resposta ou cite um comentário..."
                className={`flex-1 h-9 px-3 rounded-lg border text-xs sm:text-sm focus:outline-none focus:border-teal-400 ${isLight ? 'bg-white border-zinc-300' : 'bg-[#0C0F16] border-white/10'}`}
              />
              <button
                type="submit"
                disabled={!replyDraft.trim()}
                className="h-9 px-4 rounded-lg bg-teal-500 hover:bg-teal-400 disabled:opacity-40 text-black font-bold text-xs flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Enviar</span>
              </button>
            </div>
          </form>

          {/* Comments Tree */}
          {loadError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3">
              <span className="text-xs text-rose-200">{loadError}</span>
              <button
                type="button"
                onClick={() => setReloadTick(t => t + 1)}
                className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-rose-100 shrink-0"
              >
                Tentar novamente
              </button>
            </div>
          )}
          {loading ? (
            <div className={`py-14 flex flex-col items-center gap-2 ${muted}`}>
              <Loader2 className="w-6 h-6 animate-spin text-teal-400" />
              <span className="text-xs">Carregando árvore de comentários reais...</span>
            </div>
          ) : visibleComments.length === 0 ? (
            <div className={`py-12 text-center text-sm ${muted}`}>
              Nenhum comentário encontrado com os filtros atuais.
            </div>
          ) : (
            <div className="space-y-2">
              {visibleComments.map(c => {
                const isCollapsed = Boolean(collapsedIds[c.id]);
                const myVote = localVotes[c.id];
                const displayScore = c.score + (myVote === 'up' ? 1 : myVote === 'down' ? -1 : 0);
                const indentPx = Math.min(5, c.depth || 0) * 18;
                const isHighlighted = highlightedId === c.id;
                return (
                  <div
                    id={`nexus-comment-${c.id}`}
                    key={c.id}
                    style={{ marginLeft: `${indentPx}px` }}
                    className={`p-3 rounded-xl border transition-colors ${subBg} ${
                      isHighlighted ? 'ring-2 ring-teal-400' : ''
                    } ${c.depth > 0 ? 'border-l-2 border-l-teal-500/40' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setCollapsedIds(prev => ({ ...prev, [c.id]: !prev[c.id] }))}
                          className={`p-0.5 rounded hover:bg-white/10 ${muted}`}
                          title={isCollapsed ? 'Expandir' : 'Recolher'}
                        >
                          {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                        <span className="font-bold">@{c.author}</span>
                        {c.authorRole === 'op' && <span className="px-1.5 py-0.2 rounded bg-sky-500/20 text-sky-300 text-[10px] font-bold">OP</span>}
                        {c.authorRole === 'mod' && (
                          <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold flex items-center gap-0.5">
                            <Shield className="w-2.5 h-2.5" /> MOD
                          </span>
                        )}
                        {c.age && <span className={muted}>· {c.age}</span>}
                      </div>
                      <button
                        type="button"
                        onClick={() => setContextBranchId(c.id)}
                        className={`text-[11px] hover:text-teal-400 ${muted}`}
                      >
                        Ver contexto
                      </button>
                    </div>

                    {!isCollapsed && (
                      <div className="mt-2 space-y-2">
                        {c.quotedText && (
                          <blockquote className="pl-2.5 border-l-2 border-teal-400/50 text-xs italic opacity-80">
                            “{c.quotedText}”
                          </blockquote>
                        )}
                        {editingCommentId === c.id ? (
                          <div className="flex gap-2">
                            <input
                              value={editingCommentBody}
                              onChange={e => setEditingCommentBody(e.target.value)}
                              className={`flex-1 h-8 px-2.5 rounded-lg border text-xs ${isLight ? 'bg-white border-zinc-300' : 'bg-[#0C0F16] border-white/10'}`}
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                if (!editingCommentBody.trim()) return;
                                const r = await fetch(`/api/nexus/comments/${encodeURIComponent(c.id)}`, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ body: editingCommentBody.trim() })
                                });
                                const d = await r.json();
                                if (d.success && d.comment) {
                                  setComments(prev => prev.map(x => x.id === c.id ? d.comment : x));
                                  setEditingCommentId(null);
                                  onNotify('Comentário editado.');
                                }
                              }}
                              className="h-8 px-3 rounded-lg bg-teal-500 text-black text-xs font-bold"
                            >
                              Salvar
                            </button>
                            <button type="button" onClick={() => setEditingCommentId(null)} className={`h-8 px-2 text-xs ${muted}`}>Cancelar</button>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                              {translatedMap[c.id] || highlightText(c.body)}
                              {c.isEdited && <span className={`ml-1.5 text-[10px] ${muted}`}>(editado)</span>}
                            </div>
                            {Array.isArray((c as any).images) && (c as any).images.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {(c as any).images.map((imgUrl: string, i: number) => (
                                  <button
                                    key={i}
                                    type="button"
                                    onClick={() => setLightboxState({ images: (c as any).images, index: i, caption: `Comentário de ${c.author}` })}
                                    className="rounded-lg overflow-hidden border border-white/10 bg-black cursor-zoom-in"
                                  >
                                    <img
                                      src={imgUrl}
                                      alt="Imagem do comentário"
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                      className="max-h-48 object-contain"
                                    />
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                        <div className={`flex items-center flex-wrap gap-3 text-xs pt-1 ${muted}`}>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const nextVote = myVote === 'up' ? undefined : 'up';
                                setLocalVotes(prev => ({ ...prev, [c.id]: nextVote as any }));
                                void fetch(`/api/nexus/comments/${encodeURIComponent(c.id)}/vote`, {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ dir: 'up' })
                                });
                              }}
                              className={`p-1 rounded hover:bg-emerald-500/15 ${myVote === 'up' ? 'text-emerald-400' : ''}`}
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <span className="font-semibold tabular-nums">{blindVoting ? '••' : displayScore}</span>
                            <button
                              type="button"
                              onClick={() => {
                                const nextVote = myVote === 'down' ? undefined : 'down';
                                setLocalVotes(prev => ({ ...prev, [c.id]: nextVote as any }));
                                void fetch(`/api/nexus/comments/${encodeURIComponent(c.id)}/vote`, {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ dir: 'down' })
                                });
                              }}
                              className={`p-1 rounded hover:bg-rose-500/15 ${myVote === 'down' ? 'text-rose-400' : ''}`}
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => { setReplyTarget(c); setQuotedText(''); }}
                            className="hover:text-teal-400 flex items-center gap-1"
                          >
                            <CornerDownRight className="w-3.5 h-3.5" /> Responder
                          </button>
                          <button
                            type="button"
                            onClick={() => { setReplyTarget(c); setQuotedText(c.body.slice(0, 140)); }}
                            className="hover:text-teal-400 flex items-center gap-1"
                          >
                            <Quote className="w-3.5 h-3.5" /> Citar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTranslate(c.id, c.body)}
                            className="hover:text-teal-400 flex items-center gap-1"
                          >
                            <Languages className="w-3.5 h-3.5" />
                            <span>{translatingId === c.id ? '...' : translatedMap[c.id] ? 'Original' : 'Traduzir'}</span>
                          </button>
                          {onToggleSaveComment && (
                            <button
                              type="button"
                              onClick={() => onToggleSaveComment(c.id)}
                              className={`hover:text-teal-400 flex items-center gap-1 ${savedComments.includes(c.id) ? 'text-teal-400 font-semibold' : ''}`}
                            >
                              <Bookmark className="w-3 h-3" /> {savedComments.includes(c.id) ? 'Salvo' : 'Salvar'}
                            </button>
                          )}
                          {onToggleFollowBranch && (
                            <button
                              type="button"
                              onClick={() => onToggleFollowBranch(c.id)}
                              className={`hover:text-teal-400 flex items-center gap-1 ${followedBranches.includes(c.id) ? 'text-sky-400 font-semibold' : ''}`}
                            >
                              <Bell className="w-3 h-3" /> {followedBranches.includes(c.id) ? 'Seguindo ramo' : 'Acompanhar'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              try { navigator.clipboard?.writeText(`${post.url}#comment-${c.id}`); } catch {}
                              onNotify('Link direto do comentário copiado!');
                            }}
                            className="hover:text-teal-400 flex items-center gap-1"
                            title="Copiar link direto"
                          >
                            <Link2 className="w-3 h-3" />
                          </button>
                          {c.authorHandle === 'voce' && (
                            <>
                              <button
                                type="button"
                                onClick={() => { setEditingCommentId(c.id); setEditingCommentBody(c.body); }}
                                className="hover:text-teal-400"
                                title="Editar comentário"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await fetch(`/api/nexus/comments/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
                                  if (r.ok) {
                                    setComments(prev => prev.filter(x => x.id !== c.id));
                                    onNotify('Comentário excluído.');
                                  }
                                }}
                                className="hover:text-rose-400"
                                title="Excluir comentário"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {lightboxState && (
        <MediaLightbox
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          caption={lightboxState.caption}
          onClose={() => setLightboxState(null)}
        />
      )}
    </div>
  );
};
