import React, { useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Calendar,
  Check,
  Edit3,
  Link2,
  MapPin,
  X
} from 'lucide-react';
import type { XTweetItem } from '../XEngine';

export interface XUserProfileData {
  name: string;
  handle: string;
  bio: string;
  location: string;
  website: string;
  avatar: string;
  banner: string;
  joinedDate: string;
}

export const DEFAULT_X_USER_PROFILE: XUserProfileData = {
  name: 'Meu Perfil',
  handle: '@omnibrowse',
  bio: 'Perfil pessoal salvo permanentemente — sem precisar de login.',
  location: 'Brasil',
  website: '',
  avatar: '',
  banner: '',
  joinedDate: 'Dezembro de 2026'
};

type MyProfileTab = 'posts' | 'replies' | 'reposts' | 'likes' | 'media' | 'saved';

interface XPersonalProfileViewProps {
  profile: XUserProfileData;
  userPosts: XTweetItem[];
  allLocalReplies: XTweetItem[];
  likedTweets: XTweetItem[];
  retweetedTweets: XTweetItem[];
  notebookTweets: XTweetItem[];
  followingCount: number;
  onBack: () => void;
  onSaveProfile: (next: XUserProfileData) => void;
  onOpenFollowing: () => void;
  onOpenLightbox: (images: string[], index: number, caption?: string) => void;
  renderTweetCard: (tw: XTweetItem) => React.ReactNode;
  getFallbackAvatar: (seed: string) => string;
}

export const XPersonalProfileView: React.FC<XPersonalProfileViewProps> = ({
  profile,
  userPosts,
  allLocalReplies,
  likedTweets,
  retweetedTweets,
  notebookTweets,
  followingCount,
  onBack,
  onSaveProfile,
  onOpenFollowing,
  onOpenLightbox,
  renderTweetCard,
  getFallbackAvatar
}) => {
  const [tab, setTab] = useState<MyProfileTab>('posts');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<XUserProfileData>(profile);

  const openEdit = () => {
    setDraft(profile);
    setEditing(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHandle = draft.handle.trim().replace(/[^a-zA-Z0-9_@]/g, '');
    const normalizedHandle = cleanHandle
      ? (cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`)
      : '@omnibrowse';
    onSaveProfile({
      ...draft,
      name: draft.name.trim() || 'Meu Perfil',
      handle: normalizedHandle,
      bio: draft.bio.trim(),
      location: draft.location.trim(),
      website: draft.website.trim(),
      avatar: draft.avatar.trim(),
      banner: draft.banner.trim()
    });
    setEditing(false);
  };

  const mediaTweets = [
    ...userPosts,
    ...likedTweets,
    ...retweetedTweets,
    ...notebookTweets
  ].filter((t, idx, arr) =>
    (Boolean(t.videoUrl) || (Array.isArray(t.images) && t.images.length > 0)) &&
    arr.findIndex(x => x.id === t.id) === idx
  );

  const avatarSrc = profile.avatar || getFallbackAvatar(profile.handle || profile.name);

  const activeList =
    tab === 'posts' ? userPosts :
    tab === 'replies' ? allLocalReplies :
    tab === 'reposts' ? retweetedTweets :
    tab === 'likes' ? likedTweets :
    tab === 'media' ? mediaTweets :
    notebookTweets;

  const emptyMessage: Record<MyProfileTab, string> = {
    posts: 'Você ainda não publicou nenhum post. Use o compositor na aba Início para criar o primeiro.',
    replies: 'Suas respostas em comentários aparecerão aqui automaticamente.',
    reposts: 'Posts que você republicar ficam guardados aqui para sempre.',
    likes: 'Posts que você curtir ficam salvos aqui para sempre.',
    media: 'Fotos e vídeos que você publicar, curtir ou salvar aparecem aqui.',
    saved: 'Posts salvos no Caderno aparecem aqui.'
  };

  return (
    <div className="min-h-full">
      {/* Sticky Top Header */}
      <div className="px-4 py-2.5 flex items-center justify-between gap-3 sticky top-0 z-10 bg-[#0F1117]/95 backdrop-blur-md border-b border-white/[0.08]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-full hover:bg-white/10 text-zinc-200 flex items-center justify-center shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="font-bold text-white text-base flex items-center gap-1 truncate leading-tight">
              <span className="truncate">{profile.name}</span>
              <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />
            </div>
            <div className="text-xs text-zinc-400 tabular-nums leading-tight">
              {userPosts.length} posts · {likedTweets.length} curtidas
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={openEdit}
          className="px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0 whitespace-nowrap"
        >
          <Edit3 className="w-3.5 h-3.5" />
          <span>Editar perfil</span>
        </button>
      </div>

      {/* Banner */}
      <div className="h-36 bg-gradient-to-r from-sky-900/50 via-slate-900 to-indigo-900/50 relative overflow-hidden">
        {profile.banner && (
          <button
            type="button"
            onClick={() => onOpenLightbox([profile.banner], 0, `Capa de ${profile.name}`)}
            className="w-full h-full block cursor-zoom-in"
          >
            <img
              src={profile.banner}
              alt="Capa do perfil"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </button>
        )}
      </div>

      {/* Avatar & Info */}
      <div className="px-4 pb-3 border-b border-white/[0.08]">
        <div className="flex items-end justify-between -mt-11 mb-2.5 gap-2">
          <button
            type="button"
            onClick={() => onOpenLightbox([avatarSrc], 0, `${profile.name} (${profile.handle})`)}
            className="rounded-full cursor-zoom-in relative z-10"
            title="Ver foto de perfil em tela cheia"
          >
            <img
              src={avatarSrc}
              alt={profile.name}
              referrerPolicy="no-referrer"
              onError={(e) => { (e.currentTarget as HTMLImageElement).src = getFallbackAvatar(profile.handle); }}
              className="w-22 h-22 w-[88px] h-[88px] rounded-full border-4 border-[#0F1117] object-cover bg-zinc-800"
            />
          </button>
          <button
            type="button"
            onClick={openEdit}
            className="px-4 py-1.5 rounded-full border border-white/25 hover:bg-white/10 text-xs font-semibold text-white transition-colors"
          >
            Editar perfil
          </button>
        </div>

        <div className="font-bold text-xl text-white flex items-center gap-1.5">
          <span>{profile.name}</span>
          <BadgeCheck className="w-4 h-4 text-sky-400" />
        </div>
        <div className="text-sm text-zinc-400">{profile.handle}</div>
        {profile.bio && (
          <p className="text-sm text-zinc-200 mt-2 whitespace-pre-wrap leading-relaxed">{profile.bio}</p>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2.5 text-xs text-zinc-400">
          {profile.location && (
            <span className="flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-zinc-500" />
              {profile.location}
            </span>
          )}
          {profile.website && (
            <a
              href={profile.website.startsWith('http') ? profile.website : `https://${profile.website}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-sky-400 hover:underline"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span className="truncate max-w-[220px]">{profile.website.replace(/^https?:\/\//, '')}</span>
            </a>
          )}
          <span className="flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5 text-zinc-500" />
            Entrou em {profile.joinedDate}
          </span>
        </div>

        <div className="flex items-center gap-5 mt-3 text-xs text-zinc-400 tabular-nums">
          <button
            type="button"
            onClick={onOpenFollowing}
            className="hover:underline"
          >
            <strong className="text-white font-semibold">{followingCount}</strong> Seguindo
          </button>
          <span>
            <strong className="text-white font-semibold">{likedTweets.length}</strong> Curtidas
          </span>
          <span>
            <strong className="text-white font-semibold">{notebookTweets.length}</strong> Salvos
          </span>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex border-b border-white/[0.08] overflow-x-auto no-scrollbar text-xs sm:text-sm sticky top-[57px] z-10 bg-[#0F1117]/95 backdrop-blur-md">
        {([
          { id: 'posts', label: 'Posts', count: userPosts.length },
          { id: 'replies', label: 'Respostas', count: allLocalReplies.length },
          { id: 'reposts', label: 'Reposts', count: retweetedTweets.length },
          { id: 'likes', label: 'Curtidas', count: likedTweets.length },
          { id: 'media', label: 'Mídia', count: mediaTweets.length },
          { id: 'saved', label: 'Salvos', count: notebookTweets.length }
        ] as Array<{ id: MyProfileTab; label: string; count: number }>).map(item => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`shrink-0 px-4 py-3 font-medium border-b-2 transition-colors whitespace-nowrap tabular-nums ${
              tab === item.id
                ? 'border-sky-400 text-white font-semibold'
                : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.03]'
            }`}
          >
            {item.label} <span className="text-[11px] text-zinc-500 ml-0.5">{item.count}</span>
          </button>
        ))}
      </div>

      {/* Content List */}
      {activeList.length === 0 ? (
        <div className="py-16 px-6 text-center text-sm text-zinc-400">
          {emptyMessage[tab]}
        </div>
      ) : (
        <div>{activeList.map(renderTweetCard)}</div>
      )}

      {/* Edit Profile Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditing(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-[#131722] border border-white/15 shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
                <h3 className="font-bold text-sm text-white">Editar Meu Perfil</h3>
              </div>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full bg-white text-black hover:bg-zinc-200 text-xs font-bold flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Salvar</span>
              </button>
            </div>

            <div className="p-4 space-y-3 max-h-[75vh] overflow-y-auto">
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">Nome de exibição</span>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft(d => ({ ...d, name: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-500"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">@usuário</span>
                <input
                  type="text"
                  value={draft.handle}
                  onChange={(e) => setDraft(d => ({ ...d, handle: e.target.value }))}
                  placeholder="@seuperfil"
                  className="w-full h-10 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-500"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">Bio</span>
                <textarea
                  rows={3}
                  value={draft.bio}
                  onChange={(e) => setDraft(d => ({ ...d, bio: e.target.value }))}
                  className="w-full p-3 rounded-xl bg-[#0F1117] border border-white/10 text-sm text-white resize-none focus:outline-none focus:border-sky-500"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs text-zinc-400">Localização</span>
                  <input
                    type="text"
                    value={draft.location}
                    onChange={(e) => setDraft(d => ({ ...d, location: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-500"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-zinc-400">Site</span>
                  <input
                    type="text"
                    value={draft.website}
                    onChange={(e) => setDraft(d => ({ ...d, website: e.target.value }))}
                    placeholder="https://..."
                    className="w-full h-10 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-500"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">URL da foto de perfil (opcional)</span>
                <input
                  type="text"
                  value={draft.avatar}
                  onChange={(e) => setDraft(d => ({ ...d, avatar: e.target.value }))}
                  placeholder="https://..."
                  className="w-full h-10 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-500"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">URL da foto de capa (opcional)</span>
                <input
                  type="text"
                  value={draft.banner}
                  onChange={(e) => setDraft(d => ({ ...d, banner: e.target.value }))}
                  placeholder="https://..."
                  className="w-full h-10 px-3 rounded-xl bg-[#0F1117] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-500"
                />
              </label>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
