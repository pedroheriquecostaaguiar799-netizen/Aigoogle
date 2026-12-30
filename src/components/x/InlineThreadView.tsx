import React from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Bookmark,
  ExternalLink,
  Eye,
  Heart,
  Loader2,
  MessageCircle,
  RefreshCw,
  Repeat2,
  Share2,
  ChevronDown
} from 'lucide-react';
import type { XTweetItem } from '../XEngine';

interface InlineThreadViewProps {
  threadMain: XTweetItem | null;
  threadItems: XTweetItem[];
  threadReplies: XTweetItem[];
  localReplies: XTweetItem[];
  threadLoading: boolean;
  threadLoadingMore: boolean;
  threadError: string;
  threadSort: 'relevant' | 'recent';
  threadHasMore: boolean;
  replyDraft: string;
  canGoBackStack: boolean;
  isLiked: boolean;
  isRetweeted: boolean;
  isSavedNotebook: boolean;
  userAvatar: string;
  userName: string;
  userHandle: string;
  onBack: () => void;
  onSortChange: (sort: 'relevant' | 'recent') => void;
  onRetry: () => void;
  onLoadMore: () => void;
  onReplyDraftChange: (v: string) => void;
  onSubmitReply: (e: React.FormEvent) => void;
  onToggleLike: (tw: XTweetItem) => void;
  onToggleRetweet: (tw: XTweetItem) => void;
  onToggleNotebook: (tw: XTweetItem) => void;
  onShare: (tw: XTweetItem) => void;
  onOpenProfile: (handle: string) => void;
  onOpenThread: (url: string, hint?: XTweetItem) => void;
  onOpenLightbox: (images: string[], index: number, caption?: string) => void;
  renderRichText: (text: string) => React.ReactNode;
  renderInlineVideo: (tw: XTweetItem) => React.ReactNode;
  renderTweetCard: (tw: XTweetItem) => React.ReactNode;
  getFallbackAvatar: (seed: string) => string;
  formatCompactCount: (val?: number | string) => string;
}

export const InlineThreadView: React.FC<InlineThreadViewProps> = ({
  threadMain,
  threadItems,
  threadReplies,
  localReplies,
  threadLoading,
  threadLoadingMore,
  threadError,
  threadSort,
  threadHasMore,
  replyDraft,
  canGoBackStack,
  isLiked,
  isRetweeted,
  isSavedNotebook,
  userAvatar,
  userName,
  userHandle,
  onBack,
  onSortChange,
  onRetry,
  onLoadMore,
  onReplyDraftChange,
  onSubmitReply,
  onToggleLike,
  onToggleRetweet,
  onToggleNotebook,
  onShare,
  onOpenProfile,
  onOpenThread,
  onOpenLightbox,
  renderRichText,
  renderInlineVideo,
  renderTweetCard,
  getFallbackAvatar,
  formatCompactCount
}) => {
  const combinedReplies = [...localReplies, ...threadReplies];

  return (
    <div className="min-h-full bg-[#0F1117]">
      {/* Sticky Top Header */}
      <div className="sticky top-0 z-20 px-4 py-2.5 bg-[#0F1117] border-b border-white/[0.08] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-full hover:bg-white/10 text-zinc-100 flex items-center justify-center shrink-0 transition-colors"
            title={canGoBackStack ? 'Voltar ao post anterior' : 'Voltar ao feed'}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="font-bold text-base text-white truncate leading-tight">Post</h2>
            {combinedReplies.length > 0 && (
              <p className="text-[11px] text-zinc-400 tabular-nums leading-tight">
                {combinedReplies.length}{threadHasMore ? '+' : ''} respostas carregadas
              </p>
            )}
          </div>
        </div>
        {threadMain?.url && (
          <a
            href={threadMain.url}
            target="_blank"
            rel="noopener noreferrer"
            className="px-2.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white hover:bg-white/[0.06] flex items-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Original</span>
          </a>
        )}
      </div>

      {/* Initial Loading Skeleton when no cached main post yet */}
      {threadLoading && !threadMain ? (
        <div className="p-4 space-y-4 animate-pulse">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-white/[0.08]" />
            <div className="space-y-1.5">
              <div className="h-3.5 w-32 rounded bg-white/[0.08]" />
              <div className="h-3 w-24 rounded bg-white/[0.05]" />
            </div>
          </div>
          <div className="space-y-2">
            <div className="h-4 w-full rounded bg-white/[0.06]" />
            <div className="h-4 w-4/5 rounded bg-white/[0.06]" />
          </div>
          <div className="h-56 w-full rounded-2xl bg-white/[0.04]" />
        </div>
      ) : (
        <>
          {/* Self-thread parent posts */}
          {threadItems.length > 0 && (
            <div className="border-b border-white/[0.08] bg-white/[0.012]">
              <div className="px-4 pt-2.5 text-[11px] font-medium text-sky-400">
                Início da conversa
              </div>
              {threadItems.map(renderTweetCard)}
            </div>
          )}

          {/* Focal Post (Full X-style layout matching reference screenshot) */}
          {threadMain && (
            <article className="px-4 pt-4 pb-3 border-b border-white/[0.08]">
              {/* Author Row */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenProfile(threadMain.username)}
                  className="shrink-0"
                >
                  <img
                    src={threadMain.avatar || getFallbackAvatar(threadMain.username || threadMain.fullname)}
                    alt={threadMain.fullname}
                    referrerPolicy="no-referrer"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).src = getFallbackAvatar(threadMain.username); }}
                    className="w-11 h-11 rounded-full object-cover bg-zinc-800 border border-white/10"
                  />
                </button>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(threadMain.username)}
                    className="font-bold text-[15px] text-white hover:underline flex items-center gap-1 truncate max-w-full"
                  >
                    <span className="truncate">{threadMain.fullname}</span>
                    {threadMain.verified && <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />}
                  </button>
                  <div className="text-sm text-zinc-400 truncate">{threadMain.username}</div>
                </div>
              </div>

              {/* Post Body Text (larger editorial size) */}
              {threadMain.text && (
                <div className="mt-3 text-[17px] leading-[1.48] text-zinc-100 whitespace-pre-wrap break-words">
                  {renderRichText(threadMain.text)}
                </div>
              )}

              {/* Inline Video (plays right here, never opens a separate tab) */}
              {threadMain.videoUrl && (
                <div className="mt-3">{renderInlineVideo(threadMain)}</div>
              )}

              {/* Clickable Photos (fullscreen zoom lightbox) */}
              {!threadMain.videoUrl && threadMain.images && threadMain.images.length > 0 && (
                <div
                  className={`mt-3 grid gap-1.5 rounded-2xl overflow-hidden border border-white/10 ${
                    threadMain.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  {threadMain.images.slice(0, 4).map((img, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => onOpenLightbox(threadMain.images!, i, `${threadMain.fullname} (${threadMain.username}) — ${threadMain.text.slice(0, 140)}`)}
                      title="Abrir foto em tela cheia com zoom"
                      className="overflow-hidden bg-zinc-950 cursor-zoom-in block w-full"
                    >
                      <img
                        src={img}
                        alt="Mídia do post"
                        referrerPolicy="no-referrer"
                        className={`w-full object-cover hover:brightness-105 transition ${
                          threadMain.images!.length === 1 ? 'max-h-[540px]' : 'h-56'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              )}

              {/* Quoted Post */}
              {threadMain.quote && (threadMain.quote.text || threadMain.quote.image) && (
                <div
                  onClick={() => { if (threadMain.quote?.url) onOpenThread(threadMain.quote.url); }}
                  className="mt-3 p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 hover:border-white/20 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-1.5 text-xs text-zinc-400 mb-1">
                    <span className="font-semibold text-zinc-100">{threadMain.quote.fullname || 'Post citado'}</span>
                    {threadMain.quote.username && <span>{threadMain.quote.username}</span>}
                  </div>
                  {threadMain.quote.text && (
                    <p className="text-sm text-zinc-200 whitespace-pre-wrap">{threadMain.quote.text}</p>
                  )}
                  {threadMain.quote.image && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenLightbox([threadMain.quote!.image!], 0, `${threadMain.quote?.fullname || 'Post citado'}`);
                      }}
                      className="mt-2.5 w-full rounded-xl overflow-hidden border border-white/10 cursor-zoom-in block"
                    >
                      <img
                        src={threadMain.quote.image}
                        alt="Imagem citada"
                        referrerPolicy="no-referrer"
                        className="w-full max-h-72 object-cover bg-zinc-900"
                      />
                    </button>
                  )}
                </div>
              )}

              {/* Timestamp & Views line (clean unboxed metadata) */}
              <div className="mt-3 pt-2.5 flex items-center flex-wrap gap-2 text-[13px] text-zinc-400 tabular-nums border-b border-white/[0.08] pb-3">
                {threadMain.date && <span>{threadMain.date}</span>}
                {formatCompactCount(threadMain.views) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="flex items-center gap-1 text-zinc-300">
                      <Eye className="w-3.5 h-3.5 text-zinc-500" />
                      <strong className="text-white font-semibold">{formatCompactCount(threadMain.views)}</strong>
                      <span className="text-zinc-400">visualizações</span>
                    </span>
                  </>
                )}
              </div>

              {/* Action Bar (X style) */}
              <div className="py-2 flex items-center justify-around border-b border-white/[0.08] text-zinc-400 tabular-nums">
                <span className="flex items-center gap-1.5 text-sm py-1.5 px-2.5 text-sky-400">
                  <MessageCircle className="w-[18px] h-[18px]" />
                  <span>{formatCompactCount(threadMain.repliesNum ?? threadMain.replies) || String(combinedReplies.length)}</span>
                </span>

                <button
                  type="button"
                  onClick={() => onToggleRetweet(threadMain)}
                  className={`flex items-center gap-1.5 text-sm py-1.5 px-2.5 rounded-lg transition-colors ${
                    isRetweeted ? 'text-emerald-400 font-semibold' : 'hover:text-emerald-400 hover:bg-emerald-500/10'
                  }`}
                >
                  <Repeat2 className="w-[18px] h-[18px]" />
                  <span>{threadMain.retweets || '0'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleLike(threadMain)}
                  className={`flex items-center gap-1.5 text-sm py-1.5 px-2.5 rounded-lg transition-colors ${
                    isLiked ? 'text-rose-400 font-semibold' : 'hover:text-rose-400 hover:bg-rose-500/10'
                  }`}
                >
                  <Heart className={`w-[18px] h-[18px] ${isLiked ? 'fill-current' : ''}`} />
                  <span>{threadMain.likes || '0'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleNotebook(threadMain)}
                  title={isSavedNotebook ? 'Remover do Caderno' : 'Salvar no Caderno'}
                  className={`flex items-center gap-1.5 text-sm py-1.5 px-2.5 rounded-lg transition-colors ${
                    isSavedNotebook ? 'text-sky-400' : 'hover:text-sky-400 hover:bg-sky-500/10'
                  }`}
                >
                  <Bookmark className={`w-[18px] h-[18px] ${isSavedNotebook ? 'fill-current' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => onShare(threadMain)}
                  title="Copiar link"
                  className="flex items-center gap-1.5 text-sm py-1.5 px-2.5 rounded-lg hover:text-sky-400 hover:bg-sky-500/10 transition-colors"
                >
                  <Share2 className="w-[18px] h-[18px]" />
                </button>
              </div>

              {/* Relevantes v  |  Ver comentários count (matching IMG_2968 exactly) */}
              <div className="pt-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onSortChange(threadSort === 'relevant' ? 'recent' : 'relevant')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.06] text-zinc-100 font-semibold transition-colors whitespace-nowrap"
                  >
                    <span>{threadSort === 'relevant' ? 'Relevantes' : 'Mais recentes'}</span>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                  </button>
                </div>
                <div className="flex items-center gap-3 text-zinc-400 tabular-nums">
                  <button
                    type="button"
                    onClick={onRetry}
                    className="hover:text-white flex items-center gap-1 transition-colors"
                    title="Atualizar respostas"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${threadLoading ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">Atualizar</span>
                  </button>
                  <span className="font-semibold text-zinc-200">
                    {combinedReplies.length > 0
                      ? `${combinedReplies.length}${threadHasMore ? '+' : ''} comentários`
                      : 'Comentários'}
                  </span>
                </div>
              </div>
            </article>
          )}

          {/* Inline Reply Composer (saves permanently) */}
          <form
            onSubmit={onSubmitReply}
            className="px-4 py-3 border-b border-white/[0.08] flex items-center gap-3 bg-[#11151E]/60"
          >
            <img
              src={userAvatar || getFallbackAvatar(userHandle || userName)}
              alt={userName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover shrink-0 border border-white/10 bg-zinc-800"
            />
            <input
              type="text"
              value={replyDraft}
              onChange={(e) => onReplyDraftChange(e.target.value)}
              placeholder={`Postar sua resposta como ${userName}...`}
              className="flex-1 h-10 px-3.5 rounded-full bg-[#161A24] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
            />
            <button
              type="submit"
              disabled={!replyDraft.trim()}
              className="h-9 px-4 rounded-full bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
            >
              Responder
            </button>
          </form>

          {/* Error Banner with Retry */}
          {threadError && (
            <div className="mx-4 my-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3">
              <span className="text-xs text-rose-200">{threadError}</span>
              <button
                type="button"
                onClick={onRetry}
                className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-rose-100 shrink-0"
              >
                Tentar novamente
              </button>
            </div>
          )}

          {/* Replies List */}
          {threadLoading && combinedReplies.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
              <span>Carregando comentários reais...</span>
            </div>
          ) : combinedReplies.length === 0 ? (
            <div className="py-14 text-center text-xs text-zinc-500 space-y-2.5">
              <p>Nenhuma resposta pública encontrada para este post ainda.</p>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-zinc-200 text-xs font-medium"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Tentar novamente
              </button>
            </div>
          ) : (
            <div>
              {combinedReplies.map(renderTweetCard)}
              {threadHasMore && (
                <div className="p-4 flex justify-center border-t border-white/[0.06]">
                  <button
                    type="button"
                    onClick={onLoadMore}
                    disabled={threadLoadingMore}
                    className="px-5 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/10 border border-white/10 text-xs font-semibold text-sky-300 flex items-center gap-2 disabled:opacity-50"
                  >
                    {threadLoadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{threadLoadingMore ? 'Carregando mais...' : 'Ver mais comentários'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
