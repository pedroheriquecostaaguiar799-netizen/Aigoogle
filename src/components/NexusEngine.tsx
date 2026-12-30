import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Search,
  Compass,
  Flame,
  Layers,
  Bell,
  Mail,
  Video,
  List,
  User,
  SlidersHorizontal,
  Plus,
  Heart,
  Repeat2,
  MessageSquare,
  Bookmark,
  ArrowUp,
  ArrowDown,
  Share2,
  Languages,
  EyeOff,
  ThumbsUp,
  ThumbsDown,
  Sun,
  Moon,
  RefreshCw,
  Loader2,
  Sparkles,
  Check,
  Edit3,
  Trash2,
  Pin,
  Shield,
  History,
  X,
  Send,
  AlertTriangle,
  TrendingUp,
  ExternalLink,
  Volume2,
  VolumeX,
  PlusCircle,
  Ban,
  Undo2,
  Settings,
  Clock,
  Eye,
  Archive,
  Smile,
  Lock,
  UserPlus
} from 'lucide-react';
import type {
  NexusPost,
  NexusCommunity,
  NexusSavedSearch,
  NexusNotification,
  NexusAlgorithmConfig,
  NexusTopicNode,
  NexusPrefs,
  NexusUserProfile
} from './nexus/types';
import { SearchStudio } from './nexus/SearchStudio';
import { DiscussionDrawer } from './nexus/DiscussionDrawer';
import { MediaLightbox } from './MediaLightbox';

interface NexusEngineProps {
  url: string;
  onNavigate: (url: string) => void;
  onUpdateTabTitle?: (title: string) => void;
}

type NexusSection = 'search' | 'feed' | 'radar' | 'communities' | 'videos' | 'lists' | 'messages' | 'notifications' | 'profile' | 'settings';

function formatNum(n?: number): string {
  if (!n || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

const InlineNexusVideo: React.FC<{ src: string; isHls?: boolean; poster?: string }> = ({ src, isHls, poster }) => {
  const ref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    const vid = ref.current;
    if (!vid || !src) return;
    if ((isHls || /\.m3u8/i.test(src)) && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hls.loadSource(src);
      hls.attachMedia(vid);
      return () => { try { hls.destroy(); } catch {} };
    }
    vid.src = src;
  }, [src, isHls]);

  useEffect(() => {
    if (ref.current) ref.current.playbackRate = speed;
  }, [speed]);

  return (
    <div className="relative rounded-xl overflow-hidden bg-black border border-white/10 mt-2">
      <video ref={ref} poster={poster} controls muted={muted} playsInline preload="metadata" className="w-full max-h-[380px] object-contain bg-black" />
      <div className="absolute top-2 right-2 flex items-center gap-1">
        <button
          type="button"
          onClick={() => setSpeed(s => s === 1 ? 1.5 : s === 1.5 ? 2 : 1)}
          className="px-2 py-1 rounded bg-black/75 text-white text-[11px] font-bold border border-white/15"
        >
          {speed}x
        </button>
        <button
          type="button"
          onClick={() => {
            const v = ref.current;
            if (v) { v.muted = !v.muted; setMuted(v.muted); }
          }}
          className="p-1.5 rounded bg-black/75 text-white border border-white/15"
        >
          {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
};

export const NexusEngine: React.FC<NexusEngineProps> = ({ url: _url, onNavigate, onUpdateTabTitle }) => {
  const [section, setSection] = useState<NexusSection>('feed');
  const [isLight, setIsLight] = useState<boolean>(() => {
    try { return localStorage.getItem('nexus_theme') === 'light'; } catch { return false; }
  });
  const [fontScale, setFontScale] = useState<'sm' | 'base' | 'lg'>('base');
  const [compactView, setCompactView] = useState<boolean>(false);
  const [toast, setToast] = useState<string>('');
  const [searchSeedQuery, setSearchSeedQuery] = useState<string>('');

  // Server-backed persistent state
  const [archiveCount, setArchiveCount] = useState(0);
  const [communities, setCommunities] = useState<NexusCommunity[]>([]);
  const [savedSearches, setSavedSearches] = useState<NexusSavedSearch[]>([]);
  const [notifications, setNotifications] = useState<NexusNotification[]>([]);
  const [likes, setLikes] = useState<Record<string, boolean>>({});
  const [reposts, setReposts] = useState<Record<string, boolean>>({});
  const [votes, setVotes] = useState<Record<string, 'up' | 'down'>>({});
  const [bookmarks, setBookmarks] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Array<{ id: string; title: string; text: string; community?: string; updatedAt: number }>>([]);
  const [lists, setLists] = useState<Array<{ id: string; name: string; isPrivate: boolean; collaborative?: boolean; handles: string[]; topics: string[] }>>([]);
  const [messages, setMessages] = useState<Array<{ id: string; name: string; isGroup: boolean; participants: string[]; archived?: boolean; pinnedMsgId?: string; items: Array<{ id: string; from: string; text: string; at: number; read?: boolean; sharedUrl?: string; sharedTitle?: string; replyTo?: string; reactions?: string[] }> }>>([]);
  const [followedHandles, setFollowedHandles] = useState<string[]>([]);
  const [followedCommunities, setFollowedCommunities] = useState<string[]>([]);
  const [followedTopics, setFollowedTopics] = useState<string[]>([]);
  const [mutedHandles, setMutedHandles] = useState<string[]>([]);
  const [blockedHandles, setBlockedHandles] = useState<string[]>([]);
  const [mutedTopics, setMutedTopics] = useState<string[]>([]);
  const [hiddenPostIds, setHiddenPostIds] = useState<string[]>([]);
  const [seenPostIds, setSeenPostIds] = useState<string[]>([]);
  const [savedComments, setSavedComments] = useState<string[]>([]);
  const [followedBranches, setFollowedBranches] = useState<string[]>([]);
  const [videoHistory, setVideoHistory] = useState<Array<{ postId: string; title: string; url: string; at: number }>>([]);
  const [dismissedHistory, setDismissedHistory] = useState<Array<{ postId: string; title: string; at: number; reason: string }>>([]);
  const [profile, setProfile] = useState<NexusUserProfile>({
    handle: 'voce', displayName: 'Você', bio: '', avatarUrl: '', bannerUrl: '', website: '', isPrivate: false, followerRequests: []
  });
  const [prefs, setPrefs] = useState<NexusPrefs>({
    defaultFeed: 'forYou',
    defaultSort: 'relevant',
    reduceMotion: false,
    autoplayVideos: false,
    playbackRate: 1,
    aiToggles: {
      translation: true,
      discussionSummary: true,
      semanticSearch: true,
      investigativeParser: true,
      argumentAnalysis: true,
      spamDetection: true
    },
    notifPrefs: {
      inAppEnabled: true,
      pushEnabled: false,
      categories: { like: true, comment: true, reply: true, mention: true, repost: true, follow: true, community: true, alert: true, update: true }
    }
  });
  const [algo, setAlgo] = useState<NexusAlgorithmConfig>({
    mode: 'forYou',
    recencyWeight: 65,
    popularityWeight: 45,
    interestsWeight: 80,
    diversityWeight: 70,
    antiRepetition: true,
    maxPerAuthor: 3,
    interleaveEvery: 3,
    discoveryMix: 20,
    disablePersonalization: false,
    hideSeen: false,
    minDiscussionQuality: 20
  });

  // Feed & Radar state
  const [feedPosts, setFeedPosts] = useState<NexusPost[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedCursor, setFeedCursor] = useState('');
  const [feedHasMore, setFeedHasMore] = useState(false);
  const [feedTotal, setFeedTotal] = useState(0);
  const nexusFeedSentinelRef = useRef<HTMLDivElement>(null);
  const [showAlgoPanel, setShowAlgoPanel] = useState(false);
  const [radarTopics, setRadarTopics] = useState<NexusTopicNode[]>([]);
  const [xTrends, setXTrends] = useState<Array<{ name: string; query: string; tweetVolume: number | null }>>([]);
  const [radarLoading, setRadarLoading] = useState(false);
  const [radarRegion, setRadarRegion] = useState('global');
  const [radarPeriod, setRadarPeriod] = useState('all');
  const [radarCategory, setRadarCategory] = useState('all');

  // Composer modal state
  const [showComposer, setShowComposer] = useState(false);
  const [compTitle, setCompTitle] = useState('');
  const [compText, setCompText] = useState('');
  const [compCommunity, setCompCommunity] = useState('');
  const [compImages, setCompImages] = useState('');
  const [compAltTexts, setCompAltTexts] = useState('');
  const [compVideoUrl, setCompVideoUrl] = useState('');
  const [compVideoCaptions, setCompVideoCaptions] = useState('');
  const [compPollOpts, setCompPollOpts] = useState('');
  const [compScheduledAt, setCompScheduledAt] = useState('');
  const [compThreadMode, setCompThreadMode] = useState(false);
  const [compSpoiler, setCompSpoiler] = useState(false);
  const [compSensitive, setCompSensitive] = useState(false);
  const [compHideMetrics, setCompHideMetrics] = useState(false);
  const [compPreview, setCompPreview] = useState(false);
  const [compReplyPerm, setCompReplyPerm] = useState<'everyone' | 'followers' | 'mentioned' | 'closed'>('everyone');

  // Edit / Update post modal
  const [editingPost, setEditingPost] = useState<NexusPost | null>(null);
  const [editText, setEditText] = useState('');
  const [editUpdateText, setEditUpdateText] = useState('');

  // Discussion drawer & Image Lightbox
  const [activeDiscussion, setActiveDiscussion] = useState<{ post: NexusPost; focusCommentId?: string } | null>(null);
  const [lightboxState, setLightboxState] = useState<{ images: string[]; index: number; caption?: string } | null>(null);

  // Translations
  const [translatedPosts, setTranslatedPosts] = useState<Record<string, string>>({});
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});

  // Community & Moderation UI
  const [selectedCommSlug, setSelectedCommSlug] = useState<string>('');
  const [newCommName, setNewCommName] = useState('');
  const [newCommDesc, setNewCommDesc] = useState('');
  const [newCommVis, setNewCommVis] = useState<'public' | 'private' | 'restricted' | 'invite'>('public');
  const [newCommRules, setNewCommRules] = useState('');
  const [showNewCommForm, setShowNewCommForm] = useState(false);
  const [autoModWord, setAutoModWord] = useState('');
  const [modTargetHandle, setModTargetHandle] = useState('');
  const [modReason, setModReason] = useState('');
  const [appealText, setAppealText] = useState('');

  // Lists & DM UI
  const [newListName, setNewListName] = useState('');
  const [newListCollab, setNewListCollab] = useState(false);
  const [newListPrivate, setNewListPrivate] = useState(false);
  const [newListHandle, setNewListHandle] = useState('');
  const [activeListId, setActiveListId] = useState('list-tech-ia');
  const [activeMsgId, setActiveMsgId] = useState('msg-group-1');
  const [msgInput, setMsgInput] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [msgInChatSearch, setMsgInChatSearch] = useState('');
  const [msgReplyTo, setMsgReplyTo] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [showArchivedMsgs, setShowArchivedMsgs] = useState(false);

  // Profile
  const [profileQuery, setProfileQuery] = useState('');
  const [profileHandleView, setProfileHandleView] = useState('voce');
  const [editingProfile, setEditingProfile] = useState(false);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 2800);
  };

  useEffect(() => {
    onUpdateTabTitle?.('Nexus · Rede & Pesquisa Unificada');
  }, []);

  useEffect(() => {
    try { localStorage.setItem('nexus_theme', isLight ? 'light' : 'dark'); } catch {}
  }, [isLight]);

  const persistState = (patch: Record<string, any>) => {
    fetch('/api/nexus/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    }).catch(() => {});
  };

  const loadState = async () => {
    try {
      const r = await fetch('/api/nexus/state');
      const d = await r.json();
      if (!d.success) return;
      setArchiveCount(d.archiveCount || 0);
      setCommunities(d.communities || []);
      setSavedSearches(d.savedSearches || []);
      setNotifications(d.notifications || []);
      setLikes(d.likes || {});
      setReposts(d.reposts || {});
      setVotes(d.votes || {});
      setBookmarks(d.bookmarks || {});
      setDrafts(d.drafts || []);
      setLists(d.lists || []);
      setMessages(d.messages || []);
      setFollowedHandles(d.followedHandles || []);
      setFollowedCommunities(d.followedCommunities || []);
      setFollowedTopics(d.followedTopics || []);
      setMutedHandles(d.mutedHandles || []);
      setBlockedHandles(d.blockedHandles || []);
      setMutedTopics(d.mutedTopics || []);
      setHiddenPostIds(d.hiddenPostIds || []);
      setSeenPostIds(d.seenPostIds || []);
      setSavedComments(d.savedComments || []);
      setFollowedBranches(d.followedBranches || []);
      setVideoHistory(d.videoHistory || []);
      setDismissedHistory(d.dismissedHistory || []);
      if (d.profile) setProfile(d.profile);
      if (d.prefs) setPrefs(d.prefs);
      if (d.algorithmConfig) setAlgo(d.algorithmConfig);
    } catch {}
  };

  const loadFeed = async (overrideAlgo?: NexusAlgorithmConfig, cursor = 0, append = false, refreshLive = false) => {
    setFeedLoading(true);
    try {
      const res = await fetch('/api/nexus/feed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          algorithmConfig: overrideAlgo || algo,
          cursor,
          pageSize: 30,
          refreshLive
        })
      });
      const data = await res.json();
      const incoming: NexusPost[] = Array.isArray(data.posts) ? data.posts : [];
      if (append) {
        setFeedPosts(prev => {
          const seen = new Set(prev.map(p => p.id));
          return [...prev, ...incoming.filter(p => !seen.has(p.id))];
        });
      } else {
        setFeedPosts(incoming);
      }
      setFeedCursor(String(data.nextCursor || ''));
      setFeedHasMore(Boolean(data.hasMore));
      setFeedTotal(Number(data.totalCount || incoming.length));
      if (typeof data.archiveTotal === 'number') setArchiveCount(data.archiveTotal);
    } catch {
      notify('Erro ao carregar o feed.');
    } finally {
      setFeedLoading(false);
    }
  };

  useEffect(() => {
    const el = nexusFeedSentinelRef.current;
    if (!el || section !== 'feed' || !feedHasMore || feedLoading || !feedCursor) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some(en => en.isIntersecting)) {
          void loadFeed(algo, Number(feedCursor), true);
        }
      },
      { rootMargin: '800px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [section, feedHasMore, feedLoading, feedCursor, feedPosts.length]);

  const loadRadar = async (region = radarRegion, period = radarPeriod, category = radarCategory) => {
    setRadarLoading(true);
    try {
      const qs = new URLSearchParams({ region, period, category }).toString();
      const res = await fetch(`/api/nexus/radar?${qs}`);
      const data = await res.json();
      if (data.success) {
        setRadarTopics(data.topics || []);
        setXTrends(data.xTrends || []);
        if (typeof data.archiveTotal === 'number') setArchiveCount(data.archiveTotal);
      }
    } catch {}
    setRadarLoading(false);
  };

  useEffect(() => {
    void loadState().then(() => {
      void loadFeed(undefined, 0, false, true);
    });
  }, []);

  useEffect(() => {
    if (section === 'radar' && radarTopics.length === 0) void loadRadar();
  }, [section]);

  const handleVoteAction = async (post: NexusPost, action: 'like' | 'repost' | 'bookmark' | 'up' | 'down' | 'poll', optionId?: string) => {
    try {
      const res = await fetch(`/api/nexus/posts/${encodeURIComponent(post.id)}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, optionId })
      });
      const data = await res.json();
      if (data.success) {
        if (data.likes) setLikes(data.likes);
        if (data.reposts) setReposts(data.reposts);
        if (data.votes) setVotes(data.votes);
        if (data.bookmarks) setBookmarks(data.bookmarks);
        if (data.post) {
          setFeedPosts(prev => prev.map(p => p.id === post.id ? { ...p, ...data.post } : p));
        }
      }
    } catch {}
  };

  const handleTranslatePost = async (post: NexusPost) => {
    if (translatedPosts[post.id]) {
      setTranslatedPosts(prev => { const n = { ...prev }; delete n[post.id]; return n; });
      return;
    }
    try {
      const res = await fetch('/api/nexus/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: `${post.title ? post.title + '\n' : ''}${post.text}`, targetLang: 'pt-BR' })
      });
      const data = await res.json();
      if (data.engine === 'gemini' && data.translated) {
        setTranslatedPosts(prev => ({ ...prev, [post.id]: data.translated }));
      } else {
        notify(data.error || 'Tradução indisponível.');
      }
    } catch {
      notify('Erro ao traduzir publicação.');
    }
  };

  const handleHidePost = (post: NexusPost) => {
    const nextHidden = Array.from(new Set([...hiddenPostIds, post.id]));
    const nextHistory = [{ postId: post.id, title: (post.title || post.text).slice(0, 70), at: Date.now(), reason: 'Ocultado pelo usuário' }, ...dismissedHistory].slice(0, 40);
    setHiddenPostIds(nextHidden);
    setDismissedHistory(nextHistory);
    setFeedPosts(prev => prev.filter(p => p.id !== post.id));
    persistState({ hiddenPostIds: nextHidden, dismissedHistory: nextHistory });
    notify('Publicação ocultada. Você pode desfazer nas configurações do algoritmo.');
  };

  const handleFeedbackTopic = (post: NexusPost, positive: boolean) => {
    const tok = post.hashtags?.[0] || post.community || '';
    if (!tok) {
      notify(positive ? 'Preferência registrada!' : 'Menos posts semelhantes serão exibidos.');
      return;
    }
    if (positive) {
      const next = Array.from(new Set([...followedTopics, tok]));
      setFollowedTopics(next);
      persistState({ followedTopics: next });
      notify(`Mais conteúdo sobre "${tok}"!`);
    } else {
      const next = Array.from(new Set([...mutedTopics, tok]));
      setMutedTopics(next);
      persistState({ mutedTopics: next });
      setFeedPosts(prev => prev.filter(p => p.id !== post.id));
      notify(`Reduzindo conteúdo sobre "${tok}".`);
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    const images = compImages.split(/\s*,\s*|\n/).map(s => s.trim()).filter(Boolean);
    const altTexts = compAltTexts.split('\n').map(s => s.trim()).filter(Boolean);
    const pollOptions = compPollOpts.split('\n').map(s => s.trim()).filter(Boolean);
    const threadParts = compThreadMode ? compText.split(/\n---\n/).map(s => s.trim()).filter(Boolean) : [];
    const scheduledTs = compScheduledAt ? new Date(compScheduledAt).getTime() : undefined;

    try {
      const res = await fetch('/api/nexus/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: compTitle.trim(),
          text: compThreadMode ? (threadParts[0] || compText) : compText.trim(),
          community: compCommunity.trim(),
          images,
          altTexts,
          videoUrl: compVideoUrl.trim() || undefined,
          videoCaptions: compVideoCaptions.trim() || undefined,
          poll: pollOptions.length >= 2 ? { question: compTitle || compText, options: pollOptions } : undefined,
          threadParts: compThreadMode && threadParts.length > 1 ? threadParts : undefined,
          isSpoiler: compSpoiler,
          isSensitive: compSensitive,
          hideMetrics: compHideMetrics,
          scheduledAt: scheduledTs && Number.isFinite(scheduledTs) ? scheduledTs : undefined,
          replyPermission: compReplyPerm
        })
      });
      const data = await res.json();
      if (data.success && data.post) {
        setFeedPosts(prev => [data.post, ...prev]);
        setArchiveCount(c => c + 1);
        setCompTitle(''); setCompText(''); setCompImages(''); setCompVideoUrl(''); setCompPollOpts(''); setCompSpoiler(false); setCompSensitive(false); setShowComposer(false);
        notify('Publicação criada e indexada!');
      } else {
        notify(data.error || 'Não foi possível publicar.');
      }
    } catch {
      notify('Erro ao criar publicação.');
    }
  };

  const handleSaveDraft = () => {
    if (!compText.trim() && !compTitle.trim()) return;
    const d = { id: `dr-${Date.now()}`, title: compTitle, text: compText, community: compCommunity, updatedAt: Date.now() };
    const next = [d, ...drafts].slice(0, 15);
    setDrafts(next);
    persistState({ drafts: next });
    notify('Rascunho salvo!');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPost) return;
    try {
      const res = await fetch(`/api/nexus/posts/${encodeURIComponent(editingPost.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: editText,
          addUpdate: editUpdateText.trim() ? { text: editUpdateText.trim(), type: 'author' } : undefined
        })
      });
      const data = await res.json();
      if (data.success && data.post) {
        setFeedPosts(prev => prev.map(p => p.id === editingPost.id ? data.post : p));
        setEditingPost(null);
        setEditUpdateText('');
        notify('Publicação atualizada com histórico preservado!');
      }
    } catch {
      notify('Erro ao editar publicação.');
    }
  };

  const openSearchFor = (q: string) => {
    setSearchSeedQuery(q);
    setSection('search');
  };

  // Theme tokens
  const rootCls = isLight ? 'bg-[#F5F7FA] text-zinc-900' : 'bg-[#0A0D13] text-zinc-100';
  const surfaceCls = isLight ? 'bg-white border-zinc-200' : 'bg-[#111621] border-white/[0.08]';
  const subtleCls = isLight ? 'bg-zinc-100 border-zinc-200 text-zinc-700' : 'bg-[#171C29] border-white/10 text-zinc-200';
  const mutedCls = isLight ? 'text-zinc-500' : 'text-zinc-400';
  const fontCls = fontScale === 'sm' ? 'text-[13px]' : fontScale === 'lg' ? 'text-[16px]' : 'text-[14px]';

  const highlightMatch = (text: string, q?: string) => {
    const clean = String(q || '').replace(/"[^"]+"/g, ' ').replace(/\b\w+:[^\s]+/g, ' ').trim();
    if (!clean || clean.length < 2) return text;
    const tok = clean.split(/\s+/).find(t => t.length >= 3);
    if (!tok) return text;
    const parts = text.split(new RegExp(`(${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
    return parts.map((pt, i) =>
      pt.toLowerCase() === tok.toLowerCase()
        ? <mark key={i} className="bg-teal-400/25 text-teal-300 rounded px-0.5">{pt}</mark>
        : <React.Fragment key={i}>{pt}</React.Fragment>
    );
  };

  const renderPostCard = (post: NexusPost, highlightQuery?: string) => {
    const isLiked = Boolean(likes[post.id]);
    const isReposted = Boolean(reposts[post.id]);
    const isBookmarked = Boolean(bookmarks[post.id]);
    const voteState = votes[post.id];
    const isSpoilerHidden = post.isSpoiler && !revealedSpoilers[post.id];

    const sourceBadge =
      post.source === 'x' ? 'bg-sky-500/15 text-sky-400 border-sky-500/25'
      : post.source === 'reddit' ? 'bg-orange-500/15 text-orange-400 border-orange-500/25'
      : post.source === 'youtube' ? 'bg-rose-500/15 text-rose-400 border-rose-500/25'
      : 'bg-teal-500/15 text-teal-400 border-teal-500/25';

    return (
      <article
        key={post.id}
        className={`rounded-2xl border transition-colors ${surfaceCls} ${compactView ? 'p-3' : 'p-4'} space-y-2.5`}
      >
        {/* Top Transparency & Source Header */}
        <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${sourceBadge}`}>
              {post.source}
            </span>
            <button
              type="button"
              onClick={() => { setProfileHandleView(post.authorHandle); setSection('profile'); }}
              className="font-bold hover:text-teal-400 truncate flex items-center gap-1"
            >
              <span>{post.author}</span>
              {post.authorVerified && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
            </button>
            <span className={`truncate ${mutedCls}`}>@{post.authorHandle}</span>
            {post.community && (
              <button
                type="button"
                onClick={() => { setSelectedCommSlug(post.community!); setSection('communities'); }}
                className="text-teal-400 hover:underline font-medium"
              >
                r/{post.community}
              </button>
            )}
            {post.dateLabel && <span className={mutedCls}>· {post.dateLabel}</span>}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {post.matchType && (
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                post.matchType === 'exact' ? 'bg-emerald-500/15 text-emerald-400' :
                post.matchType === 'semantic' ? 'bg-indigo-500/15 text-indigo-300' :
                'bg-white/10 text-zinc-400'
              }`}>
                {post.matchType === 'exact' ? 'Exato' : post.matchType === 'semantic' ? 'Semântico' : 'Literal'}
              </span>
            )}
            {post.editHistory && post.editHistory.length > 0 && (
              <span className={`text-[10px] ${mutedCls}`}>(editado {post.editHistory.length}x)</span>
            )}
            <button type="button" onClick={() => handleHidePost(post)} title="Ocultar publicação" className={`p-1 rounded hover:bg-white/10 ${mutedCls}`}>
              <EyeOff className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Algorithmic Transparency Strip */}
        {post.whyShown && (
          <div className={`flex items-center justify-between gap-2 text-[11px] px-2.5 py-1 rounded-lg ${isLight ? 'bg-zinc-100 text-zinc-600' : 'bg-white/[0.03] text-zinc-400'}`}>
            <span className="truncate">Por que apareceu: {post.whyShown}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button type="button" onClick={() => handleFeedbackTopic(post, true)} title="Mais disso" className="hover:text-emerald-400">
                <ThumbsUp className="w-3 h-3" />
              </button>
              <button type="button" onClick={() => handleFeedbackTopic(post, false)} title="Menos disso" className="hover:text-rose-400">
                <ThumbsDown className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Content Body */}
        {isSpoilerHidden ? (
          <button
            type="button"
            onClick={() => setRevealedSpoilers(p => ({ ...p, [post.id]: true }))}
            className="w-full py-4 px-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-bold flex items-center justify-center gap-2"
          >
            <AlertTriangle className="w-4 h-4" /> Conteúdo marcado como Spoiler — clique para revelar
          </button>
        ) : (
          <div className="space-y-2">
            {post.title && (
              <h3 className={`font-bold leading-snug ${compactView ? 'text-sm' : 'text-base'}`}>
                {highlightMatch(post.title, highlightQuery)}
              </h3>
            )}
            {post.text && (
              <p className={`leading-relaxed whitespace-pre-wrap break-words ${compactView ? 'line-clamp-3' : ''}`}>
                {translatedPosts[post.id] || highlightMatch(post.text, highlightQuery)}
              </p>
            )}

            {/* Multi-part Thread Reader */}
            {post.threadParts && post.threadParts.length > 1 && !compactView && (
              <div className="pl-3 border-l-2 border-teal-500/40 space-y-2 pt-1">
                {post.threadParts.slice(1).map((part, idx) => (
                  <p key={idx} className="text-sm opacity-90 whitespace-pre-wrap">{part}</p>
                ))}
              </div>
            )}

            {/* Poll */}
            {post.poll && (
              <div className={`p-3 rounded-xl border space-y-2 ${subtleCls}`}>
                <div className="text-xs font-bold">{post.poll.question}</div>
                {post.poll.options.map(opt => {
                  const pct = post.poll!.totalVotes > 0 ? Math.round((opt.votes / post.poll!.totalVotes) * 100) : 0;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleVoteAction(post, 'poll', opt.id)}
                      className="w-full text-left relative overflow-hidden rounded-lg border border-white/10 px-3 py-1.5 text-xs hover:border-teal-400"
                    >
                      <div className="absolute inset-y-0 left-0 bg-teal-500/20" style={{ width: `${pct}%` }} />
                      <div className="relative flex justify-between font-medium">
                        <span>{opt.label}</span>
                        <span>{pct}% ({opt.votes})</span>
                      </div>
                    </button>
                  );
                })}
                <div className={`text-[11px] ${mutedCls}`}>{post.poll.totalVotes} voto(s)</div>
              </div>
            )}

            {/* Media */}
            {!compactView && post.videoUrl && post.source !== 'youtube' && (
              <InlineNexusVideo src={post.videoUrl} isHls={post.isHls} poster={post.videoThumb} />
            )}
            {!compactView && post.source === 'youtube' && post.videoThumb && (
              <button
                type="button"
                onClick={() => onNavigate(post.url)}
                className="relative w-full rounded-xl overflow-hidden border border-white/10 block group"
              >
                <img src={post.videoThumb} alt={post.title || 'Vídeo'} className="w-full max-h-[300px] object-cover" />
                <div className="absolute inset-0 bg-black/30 group-hover:bg-black/20 flex items-center justify-center">
                  <span className="px-4 py-2 rounded-full bg-rose-600 text-white text-xs font-bold">Assistir no YouTube</span>
                </div>
              </button>
            )}
            {!compactView && !post.videoUrl && post.images && post.images.length > 0 && (
              <div className={`grid gap-1.5 rounded-xl overflow-hidden ${post.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {post.images.slice(0, 4).map((img, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxState({
                        images: post.images!,
                        index: i,
                        caption: post.title || post.text.slice(0, 120)
                      });
                    }}
                    title="Abrir foto em tela cheia com zoom"
                    className="block w-full overflow-hidden bg-zinc-900 cursor-zoom-in"
                  >
                    <img
                      src={img}
                      alt={post.altTexts?.[i] || 'Imagem'}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className={`w-full object-cover bg-zinc-900 hover:brightness-105 transition ${post.images!.length === 1 ? 'max-h-[360px]' : 'h-44'}`}
                    />
                  </button>
                ))}
              </div>
            )}

            {/* Developing Story Updates */}
            {post.updates && post.updates.length > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-500/[0.08] border border-amber-500/25 space-y-1">
                <div className="text-[11px] font-bold text-amber-400 uppercase">Atualizações desta história</div>
                {post.updates.map((u, idx) => (
                  <p key={idx} className="text-xs">• {u.text}</p>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Action Bar */}
        <div className={`flex items-center justify-between flex-wrap gap-2 pt-2 border-t text-xs ${isLight ? 'border-zinc-200' : 'border-white/[0.06]'} ${mutedCls}`}>
          <div className="flex items-center gap-1 sm:gap-2">
            <button type="button" onClick={() => handleVoteAction(post, 'up')} className={`p-1.5 rounded-lg hover:bg-emerald-500/15 flex items-center gap-1 ${voteState === 'up' ? 'text-emerald-400 font-bold' : ''}`}>
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => handleVoteAction(post, 'down')} className={`p-1.5 rounded-lg hover:bg-rose-500/15 ${voteState === 'down' ? 'text-rose-400 font-bold' : ''}`}>
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => handleVoteAction(post, 'like')} className={`px-2 py-1 rounded-lg hover:bg-rose-500/15 flex items-center gap-1 ${isLiked ? 'text-rose-400 font-bold' : ''}`}>
              <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
              <span>{formatNum(post.likes)}</span>
            </button>
            <button type="button" onClick={() => setActiveDiscussion({ post })} className="px-2 py-1 rounded-lg hover:bg-teal-500/15 hover:text-teal-400 flex items-center gap-1">
              <MessageSquare className="w-3.5 h-3.5" />
              <span>{formatNum(post.comments)}</span>
            </button>
            <button type="button" onClick={() => handleVoteAction(post, 'repost')} className={`px-2 py-1 rounded-lg hover:bg-emerald-500/15 flex items-center gap-1 ${isReposted ? 'text-emerald-400 font-bold' : ''}`}>
              <Repeat2 className="w-3.5 h-3.5" />
              <span>{formatNum(post.reposts)}</span>
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => handleTranslatePost(post)} title="Traduzir (mantém original)" className="p-1.5 rounded-lg hover:bg-teal-500/15 hover:text-teal-400">
              <Languages className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => handleVoteAction(post, 'bookmark')} title="Salvar" className={`p-1.5 rounded-lg hover:bg-amber-500/15 ${isBookmarked ? 'text-amber-400' : ''}`}>
              <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
            </button>
            {post.source === 'nexus' && (
              <button
                type="button"
                onClick={() => { setEditingPost(post); setEditText(post.text); setEditUpdateText(''); }}
                title="Editar / Adicionar atualização"
                className="p-1.5 rounded-lg hover:bg-sky-500/15 hover:text-sky-400"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                try { navigator.clipboard?.writeText(post.url); } catch {}
                notify('Link copiado!');
              }}
              title="Copiar link"
              className="p-1.5 rounded-lg hover:bg-white/10"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => onNavigate(post.url)} title="Abrir origem" className="p-1.5 rounded-lg hover:bg-white/10">
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </article>
    );
  };

  const unreadCount = notifications.filter(n => !n.read).length;
  const activeCommunity = communities.find(c => c.slug === selectedCommSlug) || communities[0];
  const activeList = lists.find(l => l.id === activeListId) || lists[0];
  const activeMsg = messages.find(m => m.id === activeMsgId) || messages[0];

  const videoFeedPosts = useMemo(() => feedPosts.filter(p => Boolean(p.videoUrl)), [feedPosts]);
  const profilePosts = useMemo(() => {
    const h = profileHandleView.toLowerCase();
    return feedPosts.filter(p => p.authorHandle.toLowerCase() === h && (!profileQuery.trim() || `${p.title || ''} ${p.text}`.toLowerCase().includes(profileQuery.toLowerCase())));
  }, [feedPosts, profileHandleView, profileQuery]);

  const navItems: Array<{ id: NexusSection; label: string; icon: any; badge?: number }> = [
    { id: 'feed', label: 'Feed', icon: Compass },
    { id: 'search', label: 'Pesquisa', icon: Search },
    { id: 'radar', label: 'Radar', icon: Flame },
    { id: 'communities', label: 'Comunidades', icon: Layers },
    { id: 'videos', label: 'Vídeos', icon: Video },
    { id: 'lists', label: 'Listas', icon: List },
    { id: 'messages', label: 'Mensagens', icon: Mail },
    { id: 'notifications', label: 'Alertas', icon: Bell, badge: unreadCount },
    { id: 'profile', label: 'Perfil', icon: User },
    { id: 'settings', label: 'Configurações', icon: Settings }
  ];

  return (
    <div className={`w-full h-full flex flex-col overflow-hidden ${rootCls} ${fontCls} ${prefs.reduceMotion ? '[&_*]:!transition-none [&_*]:!animate-none' : ''}`}>
      {/* Top Global Original Bar */}
      <header className={`shrink-0 h-14 px-3 sm:px-5 border-b flex items-center justify-between gap-3 ${surfaceCls}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-teal-400 to-indigo-500 flex items-center justify-center text-black font-black text-sm shrink-0">
            N
          </div>
          <div className="leading-tight hidden sm:block">
            <div className="font-black text-sm tracking-tight">Nexus</div>
            <div className={`text-[10px] ${mutedCls}`}>{archiveCount.toLocaleString('pt-BR')} itens indexados</div>
          </div>
        </div>

        {/* Fast Omnibox trigger */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSection('search');
          }}
          className="flex-1 max-w-lg hidden md:flex items-center relative"
        >
          <Search className={`w-3.5 h-3.5 absolute left-3 ${mutedCls}`} />
          <input
            type="text"
            value={searchSeedQuery}
            onChange={(e) => setSearchSeedQuery(e.target.value)}
            placeholder="Ir direto para Pesquisa Universal (operadores, IA, histórico)..."
            className={`w-full h-8 pl-8 pr-3 rounded-full border text-xs focus:outline-none focus:border-teal-400 ${subtleCls}`}
          />
        </form>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowComposer(true)}
            className="h-8 px-3 rounded-lg bg-teal-500 hover:bg-teal-400 text-black font-bold text-xs flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Publicar</span>
          </button>
          <button
            type="button"
            onClick={() => setCompactView(v => !v)}
            title="Alternar visualização compacta/expandida"
            className={`h-8 px-2 rounded-lg border text-[11px] font-semibold ${subtleCls}`}
          >
            {compactView ? 'Compacto' : 'Expandido'}
          </button>
          <button
            type="button"
            onClick={() => setFontScale(s => s === 'sm' ? 'base' : s === 'base' ? 'lg' : 'sm')}
            title="Ajustar tamanho da fonte"
            className={`h-8 w-8 rounded-lg border text-[11px] font-bold flex items-center justify-center ${subtleCls}`}
          >
            A{fontScale === 'lg' ? '+' : fontScale === 'sm' ? '-' : ''}
          </button>
          <button
            type="button"
            onClick={() => setIsLight(v => !v)}
            title="Alternar tema claro/escuro"
            className={`h-8 w-8 rounded-lg border flex items-center justify-center ${subtleCls}`}
          >
            {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Desktop Left Navigation Rail */}
        <aside className={`hidden lg:flex flex-col w-56 shrink-0 border-r p-3 space-y-1 overflow-y-auto ${surfaceCls}`}>
          {navItems.map(item => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between text-sm font-medium transition-colors ${
                  active ? 'bg-teal-500/15 text-teal-400 font-bold border border-teal-500/25' : `${mutedCls} hover:bg-white/[0.04] border border-transparent`
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </span>
                {item.badge ? <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-bold">{item.badge}</span> : null}
              </button>
            );
          })}
          <div className={`mt-4 pt-3 border-t text-[11px] space-y-1.5 ${isLight ? 'border-zinc-200' : 'border-white/[0.08]'} ${mutedCls}`}>
            <div className="font-bold uppercase tracking-wider px-2">Acesso direto</div>
            <button type="button" onClick={() => onNavigate('https://x.com/explore')} className="w-full text-left px-2 py-1 rounded hover:bg-white/5 hover:text-sky-400">Abrir X Nativo →</button>
            <button type="button" onClick={() => onNavigate('https://www.reddit.com/r/popular')} className="w-full text-left px-2 py-1 rounded hover:bg-white/5 hover:text-orange-400">Abrir Reddit Nativo →</button>
          </div>
        </aside>

        {/* Center Main Content */}
        <main className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-5">
          <div className="max-w-4xl mx-auto space-y-4">
            {/* 1. FEED & ALGORITHM STUDIO */}
            {section === 'feed' && (
              <>
                <div className={`p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-2 ${surfaceCls}`}>
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    {([
                      { id: 'forYou', label: 'Para Você' },
                      { id: 'following', label: 'Seguindo' },
                      { id: 'communities', label: 'Comunidades' },
                      { id: 'chronological', label: 'Cronológico' },
                      { id: 'trending', label: 'Tendências' }
                    ] as const).map(m => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          const next = { ...algo, mode: m.id };
                          setAlgo(next);
                          persistState({ algorithmConfig: next });
                          void loadFeed(next, 0, false);
                        }}
                        className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                          algo.mode === m.id ? 'bg-teal-500 text-black' : `${mutedCls} hover:bg-white/5`
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowAlgoPanel(v => !v)}
                      className={`h-8 px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${showAlgoPanel ? 'border-teal-400 text-teal-400 bg-teal-500/10' : subtleCls}`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Controlar Algoritmo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadFeed(algo, 0, false, true)}
                      className={`h-8 w-8 rounded-xl border flex items-center justify-center ${subtleCls}`}
                      title="Atualizar ao vivo"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${feedLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Algorithm Transparency Control Drawer */}
                {showAlgoPanel && (
                  <div className={`p-4 rounded-2xl border space-y-4 ${surfaceCls}`}>
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold flex items-center gap-2">
                        <SlidersHorizontal className="w-4 h-4 text-teal-400" />
                        Controle Total do Algoritmo (Pesos Reais)
                      </h3>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await fetch('/api/nexus/algo/reset', { method: 'POST' });
                          const d = await res.json();
                          if (d.success && d.algorithmConfig) {
                            setAlgo(d.algorithmConfig);
                            setDismissedHistory([]);
                            setHiddenPostIds([]);
                            void loadFeed(d.algorithmConfig, 0, false);
                            notify('Recomendações e histórico de algoritmo reiniciados!');
                          }
                        }}
                        className="text-xs text-teal-400 hover:underline"
                      >
                        Reiniciar recomendações
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                      {[
                        { key: 'recencyWeight', label: 'Atualidade' },
                        { key: 'popularityWeight', label: 'Popularidade' },
                        { key: 'interestsWeight', label: 'Seus interesses' },
                        { key: 'diversityWeight', label: 'Diversidade' }
                      ].map(sl => (
                        <label key={sl.key} className="space-y-1">
                          <div className="flex justify-between">
                            <span>{sl.label}</span>
                            <span className="font-bold text-teal-400">{(algo as any)[sl.key]}%</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={(algo as any)[sl.key]}
                            onChange={(e) => setAlgo(prev => ({ ...prev, [sl.key]: Number(e.target.value) }))}
                            className="w-full accent-teal-500"
                          />
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <label className="flex items-center gap-1.5">
                        <span>Máx. posts seguidos por autor:</span>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={algo.maxPerAuthor}
                          onChange={(e) => setAlgo(p => ({ ...p, maxPerAuthor: Number(e.target.value) || 3 }))}
                          className={`w-14 h-7 px-2 rounded border ${subtleCls}`}
                        />
                      </label>
                      <label className="flex items-center gap-1.5">
                        <span>1 recomendação a cada N seguidos:</span>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          value={algo.interleaveEvery ?? 3}
                          onChange={(e) => setAlgo(p => ({ ...p, interleaveEvery: Number(e.target.value) || 0 }))}
                          className={`w-14 h-7 px-2 rounded border ${subtleCls}`}
                        />
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input type="checkbox" checked={algo.disablePersonalization} onChange={e => setAlgo(p => ({ ...p, disablePersonalization: e.target.checked }))} className="accent-teal-500" />
                        <span>Desligar personalização (cronológico puro)</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input type="checkbox" checked={algo.antiRepetition} onChange={e => setAlgo(p => ({ ...p, antiRepetition: e.target.checked }))} className="accent-teal-500" />
                        <span>Evitar repetições</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          persistState({ algorithmConfig: algo });
                          void loadFeed(algo, 0, false);
                          notify('Algoritmo atualizado!');
                        }}
                        className="ml-auto px-4 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-black font-bold"
                      >
                        Aplicar no feed
                      </button>
                    </div>
                    {dismissedHistory.length > 0 && (
                      <div className="pt-2 border-t border-white/[0.06] space-y-1">
                        <div className="text-[11px] font-bold text-zinc-400">Ocultados recentemente (desfazer):</div>
                        <div className="flex flex-wrap gap-1.5">
                          {dismissedHistory.slice(0, 5).map(dh => (
                            <button
                              key={dh.postId}
                              type="button"
                              onClick={() => {
                                const nextH = hiddenPostIds.filter(id => id !== dh.postId);
                                const nextD = dismissedHistory.filter(x => x.postId !== dh.postId);
                                setHiddenPostIds(nextH);
                                setDismissedHistory(nextD);
                                persistState({ hiddenPostIds: nextH, dismissedHistory: nextD });
                                void loadFeed(algo, 0, false);
                              }}
                              className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[11px] flex items-center gap-1 hover:border-teal-400"
                            >
                              <Undo2 className="w-3 h-3" /> {dh.title.slice(0, 28)}...
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {feedLoading && feedPosts.length === 0 ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map(n => <div key={n} className={`h-32 rounded-2xl border animate-pulse ${surfaceCls}`} />)}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {feedPosts.map(p => renderPostCard(p))}
                    <div ref={nexusFeedSentinelRef} className="h-2" />
                    {feedHasMore && (
                      <div className="flex justify-center pt-2 pb-6">
                        <button
                          type="button"
                          disabled={feedLoading}
                          onClick={() => void loadFeed(algo, Number(feedCursor), true)}
                          className="px-5 py-2.5 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 border border-teal-400/30 text-teal-400 text-xs font-bold flex items-center gap-2"
                        >
                          {feedLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Carregar mais ({feedPosts.length} de {feedTotal}+)</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* 2. UNIVERSAL SEARCH STUDIO */}
            {section === 'search' && (
              <SearchStudio
                isLight={isLight}
                initialQuery={searchSeedQuery}
                savedSearches={savedSearches}
                onSaveSearch={(ss) => {
                  const next = [ss, ...savedSearches];
                  setSavedSearches(next);
                  persistState({ savedSearches: next });
                }}
                onDeleteSavedSearch={(id) => {
                  const next = savedSearches.filter(s => s.id !== id);
                  setSavedSearches(next);
                  persistState({ savedSearches: next });
                }}
                onOpenDiscussion={(post, focusCommentId) => setActiveDiscussion({ post, focusCommentId })}
                onOpenCommunity={(slug) => { setSelectedCommSlug(slug); setSection('communities'); }}
                onOpenProfile={(handle) => { setProfileHandleView(handle); setSection('profile'); }}
                renderPostCard={renderPostCard}
                onNotify={notify}
                defaultSort={prefs.defaultSort}
                onSetDefaultSort={(sort) => {
                  const next = { ...prefs, defaultSort: sort };
                  setPrefs(next);
                  persistState({ prefs: next });
                }}
              />
            )}

            {/* 3. EVENT RADAR & CONNECTED TOPIC GRAPH */}
            {section === 'radar' && (
              <div className="space-y-4">
                <div className={`p-4 rounded-2xl border space-y-3 ${surfaceCls}`}>
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <h2 className="font-bold text-base flex items-center gap-2">
                        <TrendingUp className="w-5 h-5 text-teal-400" />
                        Radar de Acontecimentos & Rede de Assuntos
                      </h2>
                      <p className={`text-xs ${mutedCls}`}>
                        Assuntos emergentes e em crescimento cruzados entre X, Reddit e o índice histórico ({archiveCount} itens).
                      </p>
                    </div>
                    <button type="button" onClick={() => void loadRadar()} className={`h-8 px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${subtleCls}`}>
                      <RefreshCw className={`w-3.5 h-3.5 ${radarLoading ? 'animate-spin' : ''}`} /> Atualizar
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <select value={radarRegion} onChange={e => { setRadarRegion(e.target.value); void loadRadar(e.target.value, radarPeriod, radarCategory); }} className={`h-8 px-2.5 rounded-lg border ${subtleCls}`}>
                      <option value="global">Região: Global</option>
                      <option value="br">Brasil (BR)</option>
                      <option value="us">Estados Unidos (US)</option>
                      <option value="pt">Portugal (PT)</option>
                      <option value="es">Espanha (ES)</option>
                    </select>
                    <select value={radarPeriod} onChange={e => { setRadarPeriod(e.target.value); void loadRadar(radarRegion, e.target.value, radarCategory); }} className={`h-8 px-2.5 rounded-lg border ${subtleCls}`}>
                      <option value="all">Período: Todo histórico</option>
                      <option value="1h">Última hora</option>
                      <option value="24h">Últimas 24h</option>
                      <option value="7d">Últimos 7 dias</option>
                      <option value="30d">Último mês</option>
                    </select>
                    <select value={radarCategory} onChange={e => { setRadarCategory(e.target.value); void loadRadar(radarRegion, radarPeriod, e.target.value); }} className={`h-8 px-2.5 rounded-lg border ${subtleCls}`}>
                      <option value="all">Categoria: Todas</option>
                      <option value="technology">Tecnologia & IA</option>
                      <option value="movies">Cinema & Séries</option>
                      <option value="gaming">Games</option>
                      <option value="brasil">Brasil & Notícias</option>
                      <option value="futebol">Esportes</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {radarTopics.map(t => {
                    const statusStyle =
                      t.status === 'new' ? 'bg-emerald-500/15 text-emerald-400' :
                      t.status === 'rising' ? 'bg-teal-500/15 text-teal-400' :
                      t.status === 'resurgent' ? 'bg-amber-500/15 text-amber-400' :
                      t.status === 'peak' ? 'bg-sky-500/15 text-sky-400' : 'bg-zinc-500/15 text-zinc-400';
                    const maxBucket = Math.max(1, ...t.timelineBuckets.map(b => b.count));
                    return (
                      <div key={t.topic} className={`p-4 rounded-2xl border space-y-2.5 ${surfaceCls}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <button type="button" onClick={() => openSearchFor(t.topic)} className="font-bold text-base hover:text-teal-400 capitalize">
                              {t.topic}
                            </button>
                            <div className={`text-[11px] ${mutedCls}`}>
                              {t.count} menções · velocidade {t.velocity} · {t.sources.join(' + ').toUpperCase()}
                            </div>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${statusStyle}`}>{t.status}</span>
                        </div>
                        {/* Mini Evolution Sparkline */}
                        <div className="flex items-end gap-1 h-8">
                          {t.timelineBuckets.map(b => (
                            <div key={b.label} className="flex-1 flex flex-col items-center gap-0.5" title={`${b.label}: ${b.count}`}>
                              <div className="w-full rounded-t bg-teal-500/60" style={{ height: `${Math.max(12, Math.round((b.count / maxBucket) * 100))}%` }} />
                              <span className={`text-[8px] ${mutedCls}`}>{b.label}</span>
                            </div>
                          ))}
                        </div>
                        {t.relatedTopics.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {t.relatedTopics.map(rt => (
                              <button key={rt} type="button" onClick={() => openSearchFor(`${t.topic} ${rt}`)} className={`px-2 py-0.5 rounded text-[10px] border hover:border-teal-400 ${subtleCls}`}>
                                ↔ {rt}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {xTrends.length > 0 && (
                  <div className={`p-4 rounded-2xl border space-y-2 ${surfaceCls}`}>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400">Tendências X (Brasil)</h3>
                    <div className="flex flex-wrap gap-2">
                      {xTrends.slice(0, 15).map((tr, i) => (
                        <button key={i} type="button" onClick={() => openSearchFor(tr.query || tr.name)} className={`px-3 py-1 rounded-full border text-xs hover:border-sky-400 ${subtleCls}`}>
                          {tr.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 4. COMMUNITIES & MODERATION */}
            {section === 'communities' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-base flex items-center gap-2"><Layers className="w-5 h-5 text-teal-400" /> Comunidades & Arquivo Temático</h2>
                  <button type="button" onClick={() => setShowNewCommForm(v => !v)} className="px-3 py-1.5 rounded-xl bg-teal-500 text-black text-xs font-bold flex items-center gap-1">
                    <PlusCircle className="w-4 h-4" /> Criar comunidade
                  </button>
                </div>

                {showNewCommForm && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const res = await fetch('/api/nexus/communities', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          action: 'create',
                          name: newCommName,
                          slug: newCommName,
                          description: newCommDesc,
                          visibility: newCommVis,
                          rules: newCommRules.split('\n').filter(Boolean)
                        })
                      });
                      const data = await res.json();
                      if (data.success) {
                        setCommunities(data.communities || []);
                        setShowNewCommForm(false);
                        setNewCommName(''); setNewCommDesc(''); setNewCommRules('');
                        notify('Comunidade criada!');
                      }
                    }}
                    className={`p-4 rounded-2xl border space-y-2.5 text-xs ${surfaceCls}`}
                  >
                    <input required value={newCommName} onChange={e => setNewCommName(e.target.value)} placeholder="Nome da comunidade (ex: Cinema Sci-Fi)" className={`w-full h-9 px-3 rounded-lg border ${subtleCls}`} />
                    <input value={newCommDesc} onChange={e => setNewCommDesc(e.target.value)} placeholder="Descrição" className={`w-full h-9 px-3 rounded-lg border ${subtleCls}`} />
                    <select value={newCommVis} onChange={e => setNewCommVis(e.target.value as any)} className={`h-8 px-2.5 rounded-lg border ${subtleCls}`}>
                      <option value="public">Pública</option>
                      <option value="restricted">Restrita</option>
                      <option value="private">Privada</option>
                      <option value="invite">Somente por convite</option>
                    </select>
                    <textarea value={newCommRules} onChange={e => setNewCommRules(e.target.value)} rows={2} placeholder="Regras (uma por linha)" className={`w-full p-2.5 rounded-lg border ${subtleCls}`} />
                    <button type="submit" className="px-4 py-1.5 rounded-lg bg-teal-500 text-black font-bold">Salvar comunidade</button>
                  </form>
                )}

                <div className="flex gap-2 overflow-x-auto pb-1">
                  {communities.map(c => (
                    <button
                      key={c.slug}
                      type="button"
                      onClick={() => setSelectedCommSlug(c.slug)}
                      className={`shrink-0 px-3 py-1.5 rounded-xl border text-xs font-bold ${
                        activeCommunity?.slug === c.slug ? 'bg-teal-500 text-black border-teal-400' : surfaceCls
                      }`}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>

                {activeCommunity && (
                  <div className={`p-4 rounded-2xl border space-y-3 ${surfaceCls}`}>
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div>
                        <h3 className="text-lg font-bold">{activeCommunity.name}</h3>
                        <p className={`text-xs mt-0.5 ${mutedCls}`}>{activeCommunity.description}</p>
                        <div className={`text-[11px] mt-1 ${mutedCls}`}>
                          {activeCommunity.visibility.toUpperCase()} · {formatNum(activeCommunity.membersCount)} membros
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => openSearchFor(`in:${activeCommunity.slug}`)}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-semibold ${subtleCls}`}
                        >
                          Pesquisar no arquivo
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await fetch('/api/nexus/communities', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ action: 'toggleJoin', slug: activeCommunity.slug })
                            });
                            const d = await res.json();
                            if (d.success) setCommunities(d.communities || []);
                          }}
                          className={`px-4 py-1.5 rounded-xl text-xs font-bold ${activeCommunity.joined ? `${subtleCls} border` : 'bg-teal-500 text-black'}`}
                        >
                          {activeCommunity.joined ? 'Participando' : 'Participar'}
                        </button>
                      </div>
                    </div>
                    {/* Advanced Community Moderation & AutoMod */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-white/[0.06]">
                      <div className="space-y-2">
                        <div className="font-bold flex items-center gap-1"><Shield className="w-3.5 h-3.5 text-emerald-400" /> Regras & Modos de Votação</div>
                        <ul className={`space-y-1 ${mutedCls}`}>
                          {(activeCommunity.rules || []).map((r, i) => <li key={i}>• {r}</li>)}
                        </ul>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await fetch('/api/nexus/communities', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'toggleBlindVoting', slug: activeCommunity.slug }) });
                              const d = await r.json(); if (d.success) setCommunities(d.communities || []);
                            }}
                            className={`px-2.5 py-1 rounded-lg border ${activeCommunity.blindVoting ? 'bg-amber-500/20 border-amber-400 text-amber-300' : subtleCls}`}
                          >
                            Votação às cegas: {activeCommunity.blindVoting ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await fetch('/api/nexus/communities', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'toggleContestMode', slug: activeCommunity.slug }) });
                              const d = await r.json(); if (d.success) setCommunities(d.communities || []);
                            }}
                            className={`px-2.5 py-1 rounded-lg border ${activeCommunity.contestMode ? 'bg-indigo-500/20 border-indigo-400 text-indigo-300' : subtleCls}`}
                          >
                            Modo concurso: {activeCommunity.contestMode ? 'ON' : 'OFF'}
                          </button>
                        </div>
                        <div className="space-y-1.5 pt-2">
                          <div className="font-bold">Filtros automáticos (AutoMod)</div>
                          <div className="flex gap-1.5">
                            <input value={autoModWord} onChange={e => setAutoModWord(e.target.value)} placeholder="Bloquear termo..." className={`flex-1 h-7 px-2 rounded border ${subtleCls}`} />
                            <button
                              type="button"
                              onClick={async () => {
                                if (!autoModWord.trim()) return;
                                const r = await fetch('/api/nexus/communities', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'addAutoMod', slug: activeCommunity.slug, word: autoModWord.trim() }) });
                                const d = await r.json(); if (d.success) { setCommunities(d.communities || []); setAutoModWord(''); }
                              }}
                              className="px-2.5 h-7 rounded bg-teal-500 text-black font-bold"
                            >
                              +
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {(activeCommunity.autoModWords || []).map(w => (
                              <span key={w} className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 flex items-center gap-1">
                                {w}
                                <button type="button" onClick={async () => {
                                  const r = await fetch('/api/nexus/communities', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'removeAutoMod', slug: activeCommunity.slug, word: w }) });
                                  const d = await r.json(); if (d.success) setCommunities(d.communities || []);
                                }}><X className="w-2.5 h-2.5" /></button>
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <div className="font-bold flex items-center gap-1"><History className="w-3.5 h-3.5 text-sky-400" /> Ações de Moderação & Recurso</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input value={modTargetHandle} onChange={e => setModTargetHandle(e.target.value)} placeholder="@membro ou ID" className={`h-7 px-2 rounded border ${subtleCls}`} />
                          <input value={modReason} onChange={e => setModReason(e.target.value)} placeholder="Motivo" className={`h-7 px-2 rounded border ${subtleCls}`} />
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(['warn', 'suspend', 'ban'] as const).map(op => (
                            <button
                              key={op}
                              type="button"
                              onClick={async () => {
                                if (!modTargetHandle.trim()) return notify('Informe @membro ou ID.');
                                const r = await fetch('/api/nexus/communities', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'modAction', slug: activeCommunity.slug, modOp: op, target: modTargetHandle.trim(), reason: modReason.trim() || op }) });
                                const d = await r.json(); if (d.success) { setCommunities(d.communities || []); setModTargetHandle(''); setModReason(''); notify(`Ação "${op}" registrada.`); }
                              }}
                              className="px-2.5 py-1 rounded border border-amber-500/30 text-amber-300 hover:bg-amber-500/15 font-semibold"
                            >
                              {op === 'warn' ? 'Advertir' : op === 'suspend' ? 'Suspender' : 'Banir'}
                            </button>
                          ))}
                        </div>
                        <div className="flex gap-1.5 pt-1">
                          <input value={appealText} onChange={e => setAppealText(e.target.value)} placeholder="Enviar recurso de punição..." className={`flex-1 h-7 px-2 rounded border ${subtleCls}`} />
                          <button
                            type="button"
                            onClick={async () => {
                              if (!appealText.trim()) return;
                              const r = await fetch('/api/nexus/communities', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'appeal', slug: activeCommunity.slug, text: appealText.trim() }) });
                              const d = await r.json(); if (d.success) { setCommunities(d.communities || []); setAppealText(''); notify('Recurso registrado para análise.'); }
                            }}
                            className={`px-2.5 h-7 rounded border font-semibold ${subtleCls}`}
                          >
                            Recurso
                          </button>
                        </div>
                        <div className="space-y-0.5 pt-1 max-h-28 overflow-y-auto">
                          {(activeCommunity.modLog || []).length === 0 ? (
                            <div className={mutedCls}>Nenhuma ação registrada ainda.</div>
                          ) : (
                            activeCommunity.modLog!.slice(0, 6).map((l, i) => (
                              <div key={i} className={mutedCls}>• <strong>{l.action}</strong> ({l.target}): {l.reason}</div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 5. VIDEOS HUB */}
            {section === 'videos' && (
              <div className="space-y-3">
                <div className={`p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-2 ${surfaceCls}`}>
                  <span className="font-bold text-sm flex items-center gap-2"><Video className="w-4 h-4 text-teal-400" /> Vídeos ({videoFeedPosts.length})</span>
                  <div className="flex items-center gap-3 text-xs">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={prefs.autoplayVideos} onChange={e => { const n = { ...prefs, autoplayVideos: e.target.checked }; setPrefs(n); persistState({ prefs: n }); }} className="accent-teal-500" />
                      <span>Reprodução automática</span>
                    </label>
                    <button type="button" onClick={() => openSearchFor('has:videos')} className="font-bold text-teal-400 hover:underline">
                      Pesquisar vídeos →
                    </button>
                  </div>
                </div>
                {videoHistory.length > 0 && (
                  <div className={`p-3 rounded-2xl border text-xs flex flex-wrap gap-1.5 items-center ${surfaceCls}`}>
                    <span className={`font-bold ${mutedCls}`}>Histórico:</span>
                    {videoHistory.slice(0, 5).map(vh => (
                      <span key={vh.postId} className={`px-2 py-0.5 rounded border ${subtleCls}`}>{vh.title.slice(0, 28)}</span>
                    ))}
                  </div>
                )}
                {videoFeedPosts.length === 0 ? (
                  <div className={`p-10 rounded-2xl border text-center text-sm ${surfaceCls} ${mutedCls}`}>
                    Carregando vídeos... Clique em atualizar no Feed para buscar mais vídeos ao vivo.
                  </div>
                ) : videoFeedPosts.map(p => renderPostCard(p))}
              </div>
            )}

            {/* 6. LISTS */}
            {section === 'lists' && (
              <div className="space-y-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newListName.trim()) return;
                    const created = { id: `list-${Date.now()}`, name: newListName.trim(), isPrivate: newListPrivate, collaborative: newListCollab, handles: ['NASA'], topics: [] };
                    const next = [created, ...lists];
                    setLists(next);
                    setActiveListId(created.id);
                    persistState({ lists: next });
                    setNewListName('');
                    setNewListCollab(false);
                    setNewListPrivate(false);
                  }}
                  className="flex flex-wrap items-center gap-2 text-xs"
                >
                  <input value={newListName} onChange={e => setNewListName(e.target.value)} placeholder="Nova lista temática..." className={`flex-1 min-w-[180px] h-9 px-3 rounded-xl border ${subtleCls}`} />
                  <label className="flex items-center gap-1"><input type="checkbox" checked={newListPrivate} onChange={e => setNewListPrivate(e.target.checked)} className="accent-teal-500" /> Privada</label>
                  <label className="flex items-center gap-1"><input type="checkbox" checked={newListCollab} onChange={e => setNewListCollab(e.target.checked)} className="accent-teal-500" /> Colaborativa</label>
                  <button type="submit" className="px-4 h-9 rounded-xl bg-teal-500 text-black font-bold">Criar lista</button>
                </form>
                <div className="flex flex-wrap gap-2">
                  {lists.map(l => (
                    <button key={l.id} type="button" onClick={() => setActiveListId(l.id)} className={`px-3 py-1.5 rounded-xl border text-xs font-bold ${activeList?.id === l.id ? 'bg-teal-500 text-black border-teal-400' : surfaceCls}`}>
                      {l.name} ({l.handles.length})
                    </button>
                  ))}
                </div>
                {activeList && (
                  <div className={`p-4 rounded-2xl border space-y-3 ${surfaceCls}`}>
                    <div className="flex justify-between items-center">
                      <h3 className="font-bold">{activeList.name}</h3>
                      <button type="button" onClick={() => openSearchFor(activeList.handles.slice(0, 2).map(h => `from:${h}`).join(' OR '))} className="text-xs text-teal-400 hover:underline font-bold">
                        Ver feed desta lista →
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeList.handles.map(h => (
                        <span key={h} className={`px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1.5 ${subtleCls}`}>
                          @{h}
                          <button type="button" onClick={() => {
                            const next = lists.map(l => l.id === activeList.id ? { ...l, handles: l.handles.filter(x => x !== h) } : l);
                            setLists(next);
                            persistState({ lists: next });
                          }}><X className="w-3 h-3" /></button>
                        </span>
                      ))}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = newListHandle.trim().replace(/^@/, '');
                        if (!clean) return;
                        const next = lists.map(l => l.id === activeList.id ? { ...l, handles: Array.from(new Set([...l.handles, clean])) } : l);
                        setLists(next);
                        persistState({ lists: next });
                        setNewListHandle('');
                      }}
                      className="flex gap-2"
                    >
                      <input value={newListHandle} onChange={e => setNewListHandle(e.target.value)} placeholder="Adicionar @arroba..." className={`flex-1 h-8 px-3 rounded-lg border text-xs ${subtleCls}`} />
                      <button type="submit" className="px-3 h-8 rounded-lg bg-teal-500 text-black text-xs font-bold">Adicionar</button>
                    </form>
                  </div>
                )}
              </div>
            )}

            {/* 7. MESSAGES */}
            {section === 'messages' && (
              <div className={`rounded-2xl border overflow-hidden flex flex-col sm:flex-row min-h-[440px] ${surfaceCls}`}>
                <div className={`sm:w-64 border-b sm:border-b-0 sm:border-r p-3 space-y-2 ${isLight ? 'border-zinc-200' : 'border-white/[0.08]'}`}>
                  <input value={msgSearch} onChange={e => setMsgSearch(e.target.value)} placeholder="Buscar conversas..." className={`w-full h-8 px-2.5 rounded-lg border text-xs ${subtleCls}`} />
                  <div className="flex gap-1">
                    <input value={newGroupName} onChange={e => setNewGroupName(e.target.value)} placeholder="Novo grupo..." className={`flex-1 h-7 px-2 rounded border text-[11px] ${subtleCls}`} />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newGroupName.trim()) return;
                        const grp = { id: `msg-${Date.now()}`, name: newGroupName.trim(), isGroup: true, participants: ['Você'], items: [] };
                        const next = [grp, ...messages];
                        setMessages(next);
                        setActiveMsgId(grp.id);
                        persistState({ messages: next });
                        setNewGroupName('');
                      }}
                      className="px-2 h-7 rounded bg-teal-500 text-black text-[11px] font-bold"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button type="button" onClick={() => setShowArchivedMsgs(v => !v)} className={`text-[11px] flex items-center gap-1 ${mutedCls} hover:text-teal-400`}>
                    <Archive className="w-3 h-3" /> {showArchivedMsgs ? 'Ver ativas' : 'Ver arquivadas'}
                  </button>
                  {messages
                    .filter(m => Boolean(m.archived) === showArchivedMsgs)
                    .filter(m => !msgSearch.trim() || m.name.toLowerCase().includes(msgSearch.toLowerCase()))
                    .map(m => (
                      <button key={m.id} type="button" onClick={() => setActiveMsgId(m.id)} className={`w-full p-2.5 rounded-xl text-left text-xs ${activeMsg?.id === m.id ? 'bg-teal-500/15 text-teal-400' : 'hover:bg-white/5'}`}>
                        <div className="font-bold flex justify-between">
                          <span className="truncate">{m.name}</span>
                          {m.isGroup && <span className="text-[9px] opacity-60">GRUPO</span>}
                        </div>
                        <div className={`truncate ${mutedCls}`}>{m.items[m.items.length - 1]?.text || 'Sem mensagens'}</div>
                      </button>
                    ))}
                </div>
                {activeMsg && (
                  <div className="flex-1 flex flex-col">
                    <div className={`p-3 border-b flex items-center justify-between gap-2 ${isLight ? 'border-zinc-200' : 'border-white/[0.08]'}`}>
                      <span className="font-bold text-sm truncate">{activeMsg.name}</span>
                      <div className="flex items-center gap-2">
                        <input value={msgInChatSearch} onChange={e => setMsgInChatSearch(e.target.value)} placeholder="Pesquisar na conversa..." className={`h-7 px-2 rounded border text-[11px] ${subtleCls}`} />
                        <button
                          type="button"
                          onClick={() => {
                            const next = messages.map(m => m.id === activeMsg.id ? { ...m, archived: !m.archived } : m);
                            setMessages(next);
                            persistState({ messages: next });
                            notify(activeMsg.archived ? 'Conversa desarquivada.' : 'Conversa arquivada.');
                          }}
                          className={`h-7 px-2 rounded border text-[11px] ${subtleCls}`}
                          title="Arquivar conversa"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {activeMsg.pinnedMsgId && (
                      <div className="px-3 py-1.5 bg-teal-500/10 text-[11px] text-teal-300 border-b border-teal-500/20 flex items-center gap-1.5">
                        <Pin className="w-3 h-3" /> {activeMsg.items.find(x => x.id === activeMsg.pinnedMsgId)?.text}
                      </div>
                    )}
                    <div className="flex-1 p-4 space-y-2 overflow-y-auto">
                      {activeMsg.items
                        .filter(it => !msgInChatSearch.trim() || it.text.toLowerCase().includes(msgInChatSearch.toLowerCase()))
                        .map(it => (
                          <div key={it.id} className={`flex flex-col ${it.from === 'Você' ? 'items-end' : 'items-start'}`}>
                            <div className={`max-w-[80%] px-3 py-2 rounded-2xl text-xs space-y-1 ${it.from === 'Você' ? 'bg-teal-500 text-black font-medium' : subtleCls}`}>
                              {it.replyTo && <div className="text-[10px] opacity-70 italic border-l-2 border-current pl-1.5">{it.replyTo}</div>}
                              <div>{it.text}</div>
                              <div className="flex items-center gap-2 text-[10px] opacity-70 pt-0.5">
                                {it.from === 'Você' && <span>✓✓ Lido</span>}
                                <button type="button" onClick={() => setMsgReplyTo(it.text.slice(0, 50))}>Responder</button>
                                <button type="button" onClick={() => {
                                  const next = messages.map(m => m.id === activeMsg.id ? { ...m, pinnedMsgId: it.id } : m);
                                  setMessages(next); persistState({ messages: next });
                                }}>Fixar</button>
                                <button type="button" onClick={() => {
                                  const next = messages.map(m => m.id === activeMsg.id ? {
                                    ...m,
                                    items: m.items.map(x => x.id === it.id ? { ...x, reactions: Array.from(new Set([...(x.reactions || []), '👍'])) } : x)
                                  } : m);
                                  setMessages(next); persistState({ messages: next });
                                }}><Smile className="w-3 h-3" /></button>
                              </div>
                            </div>
                            {it.reactions && it.reactions.length > 0 && (
                              <span className="text-[10px] px-1.5 rounded-full bg-white/10 mt-0.5">{it.reactions.join(' ')}</span>
                            )}
                          </div>
                        ))}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!msgInput.trim()) return;
                        const next = messages.map(m => m.id === activeMsg.id ? {
                          ...m,
                          items: [...m.items, { id: `mi-${Date.now()}`, from: 'Você', text: msgInput.trim(), at: Date.now(), read: true, replyTo: msgReplyTo || undefined }]
                        } : m);
                        setMessages(next);
                        persistState({ messages: next });
                        setMsgInput('');
                        setMsgReplyTo('');
                      }}
                      className={`p-3 border-t flex gap-2 ${isLight ? 'border-zinc-200' : 'border-white/[0.08]'}`}
                    >
                      <input value={msgInput} onChange={e => setMsgInput(e.target.value)} placeholder={msgReplyTo ? `Respondendo: "${msgReplyTo}"...` : 'Enviar mensagem...'} className={`flex-1 h-9 px-3 rounded-xl border text-xs ${subtleCls}`} />
                      <button type="submit" className="h-9 px-4 rounded-xl bg-teal-500 text-black font-bold text-xs"><Send className="w-3.5 h-3.5" /></button>
                    </form>
                  </div>
                )}
              </div>
            )}

            {/* 8. SMART NOTIFICATIONS */}
            {section === 'notifications' && (
              <div className="space-y-3">
                <div className={`p-3 rounded-2xl border flex items-center justify-between ${surfaceCls}`}>
                  <span className="font-bold text-sm flex items-center gap-2"><Bell className="w-4 h-4 text-teal-400" /> Notificações Inteligentes & Alertas</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = notifications.map(n => ({ ...n, read: true }));
                      setNotifications(next);
                      persistState({ notifications: next });
                    }}
                    className="text-xs text-teal-400 hover:underline font-semibold"
                  >
                    Marcar todas como lidas
                  </button>
                </div>
                {notifications.map(n => (
                  <div key={n.id} className={`p-4 rounded-2xl border space-y-1 ${surfaceCls} ${!n.read ? 'border-l-4 border-l-teal-400' : 'opacity-75'}`}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold">{n.title}</span>
                      <span className={`uppercase text-[10px] ${mutedCls}`}>{n.category}{n.count && n.count > 1 ? ` · ${n.count}x` : ''}</span>
                    </div>
                    <p className={`text-xs ${mutedCls}`}>{n.body}</p>
                  </div>
                ))}
              </div>
            )}

            {/* 9. PROFILE */}
            {section === 'profile' && (
              <div className="space-y-3">
                <div className={`rounded-2xl border overflow-hidden ${surfaceCls}`}>
                  <div className="h-20 bg-gradient-to-r from-teal-900/60 via-indigo-900/50 to-zinc-900" style={profileHandleView === 'voce' && profile.bannerUrl ? { backgroundImage: `url(${profile.bannerUrl})`, backgroundSize: 'cover' } : undefined} />
                  <div className="p-4 flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-lg font-bold">{profileHandleView === 'voce' ? (profile.displayName || 'Você') : `@${profileHandleView}`}</h2>
                        {profileHandleView === 'voce' && profile.isPrivate && <Lock className="w-3.5 h-3.5 text-amber-400" />}
                      </div>
                      <div className={`text-xs ${mutedCls}`}>@{profileHandleView} · {profilePosts.length} publicação(ões)</div>
                      {profileHandleView === 'voce' && profile.bio && <p className="text-xs mt-1.5">{profile.bio}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {profileHandleView === 'voce' && (
                        <button type="button" onClick={() => setEditingProfile(v => !v)} className={`px-3 py-1.5 rounded-xl border text-xs font-semibold ${subtleCls}`}>
                          Editar perfil
                        </button>
                      )}
                      <button type="button" onClick={() => openSearchFor(`from:${profileHandleView}`)} className="px-3 py-1.5 rounded-xl bg-teal-500/15 text-teal-400 text-xs font-bold">
                        Buscar todo histórico →
                      </button>
                      {profileHandleView !== 'voce' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const clean = profileHandleView.toLowerCase();
                              const next = mutedHandles.includes(clean) ? mutedHandles.filter(x => x !== clean) : [...mutedHandles, clean];
                              setMutedHandles(next);
                              persistState({ mutedHandles: next });
                              notify(next.includes(clean) ? `@${clean} silenciado.` : `@${clean} reativado.`);
                            }}
                            className={`px-3 py-1.5 rounded-xl border text-xs flex items-center gap-1 ${subtleCls}`}
                          >
                            <Ban className="w-3.5 h-3.5" /> {mutedHandles.includes(profileHandleView.toLowerCase()) ? 'Reativar' : 'Silenciar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const clean = profileHandleView.toLowerCase();
                              const next = blockedHandles.includes(clean) ? blockedHandles.filter(x => x !== clean) : [...blockedHandles, clean];
                              setBlockedHandles(next);
                              persistState({ blockedHandles: next });
                              notify(next.includes(clean) ? `@${clean} bloqueado.` : `@${clean} desbloqueado.`);
                            }}
                            className="px-3 py-1.5 rounded-xl border border-rose-500/30 text-rose-400 text-xs"
                          >
                            {blockedHandles.includes(profileHandleView.toLowerCase()) ? 'Desbloquear' : 'Bloquear'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {editingProfile && profileHandleView === 'voce' && (
                    <div className={`p-4 border-t grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs ${isLight ? 'border-zinc-200' : 'border-white/[0.06]'}`}>
                      <input value={profile.displayName} onChange={e => setProfile(p => ({ ...p, displayName: e.target.value }))} placeholder="Nome de exibição" className={`h-8 px-2.5 rounded border ${subtleCls}`} />
                      <input value={profile.website} onChange={e => setProfile(p => ({ ...p, website: e.target.value }))} placeholder="Link externo" className={`h-8 px-2.5 rounded border ${subtleCls}`} />
                      <input value={profile.bannerUrl} onChange={e => setProfile(p => ({ ...p, bannerUrl: e.target.value }))} placeholder="URL da imagem de capa" className={`h-8 px-2.5 rounded border ${subtleCls}`} />
                      <input value={profile.avatarUrl} onChange={e => setProfile(p => ({ ...p, avatarUrl: e.target.value }))} placeholder="URL da foto de perfil" className={`h-8 px-2.5 rounded border ${subtleCls}`} />
                      <textarea value={profile.bio} onChange={e => setProfile(p => ({ ...p, bio: e.target.value }))} placeholder="Biografia" rows={2} className={`sm:col-span-2 p-2.5 rounded border ${subtleCls}`} />
                      <label className="flex items-center gap-1.5"><input type="checkbox" checked={profile.isPrivate} onChange={e => setProfile(p => ({ ...p, isPrivate: e.target.checked }))} className="accent-teal-500" /> Conta privada (aprovar seguidores)</label>
                      <button type="button" onClick={() => { persistState({ profile }); setEditingProfile(false); notify('Perfil atualizado!'); }} className="px-4 h-8 rounded-lg bg-teal-500 text-black font-bold justify-self-end">Salvar perfil</button>
                    </div>
                  )}
                </div>
                <input value={profileQuery} onChange={e => setProfileQuery(e.target.value)} placeholder={`Filtrar publicações de @${profileHandleView}...`} className={`w-full h-9 px-3.5 rounded-xl border text-xs ${subtleCls}`} />
                {profilePosts.map(p => renderPostCard(p))}
              </div>
            )}

            {/* 10. SETTINGS: AI TOGGLES, NOTIF PREFS, DEFAULT FEED/SORT, REDUCE MOTION, BLOCKED USERS */}
            {section === 'settings' && (
              <div className="space-y-4 text-xs">
                <div className={`p-4 rounded-2xl border space-y-3 ${surfaceCls}`}>
                  <h2 className="font-bold text-base flex items-center gap-2"><Settings className="w-4 h-4 text-teal-400" /> Preferências & Acessibilidade</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="font-semibold">Feed inicial padrão</span>
                      <select value={prefs.defaultFeed} onChange={e => { const n = { ...prefs, defaultFeed: e.target.value as any }; setPrefs(n); persistState({ prefs: n }); }} className={`w-full h-9 px-2.5 rounded-lg border ${subtleCls}`}>
                        <option value="forYou">Para Você</option>
                        <option value="following">Seguindo</option>
                        <option value="communities">Comunidades</option>
                        <option value="chronological">Cronológico puro</option>
                        <option value="trending">Tendências</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold">Ordenação padrão de pesquisa</span>
                      <select value={prefs.defaultSort} onChange={e => { const n = { ...prefs, defaultSort: e.target.value as any }; setPrefs(n); persistState({ prefs: n }); }} className={`w-full h-9 px-2.5 rounded-lg border ${subtleCls}`}>
                        <option value="relevant">Relevância</option>
                        <option value="recent">Mais recentes</option>
                        <option value="oldest">Mais antigos</option>
                        <option value="likes">Mais curtidos</option>
                        <option value="comments">Mais comentados</option>
                        <option value="discussed">Mais discutidos</option>
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={prefs.reduceMotion} onChange={e => { const n = { ...prefs, reduceMotion: e.target.checked }; setPrefs(n); persistState({ prefs: n }); }} className="accent-teal-500" />
                      <span>Reduzir animações</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={prefs.autoplayVideos} onChange={e => { const n = { ...prefs, autoplayVideos: e.target.checked }; setPrefs(n); persistState({ prefs: n }); }} className="accent-teal-500" />
                      <span>Reprodução automática de vídeos</span>
                    </label>
                  </div>
                </div>

                <div className={`p-4 rounded-2xl border space-y-2.5 ${surfaceCls}`}>
                  <h3 className="font-bold text-sm flex items-center gap-2"><Sparkles className="w-4 h-4 text-indigo-400" /> Controles Individuais de IA (desative o que quiser)</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {([
                      ['translation', 'Tradução de posts e comentários'],
                      ['discussionSummary', 'Resumo opcional de discussões'],
                      ['semanticSearch', 'Busca semântica por contexto'],
                      ['investigativeParser', 'Interpretador de busca investigativa'],
                      ['argumentAnalysis', 'Detecção de argumentos favor/contra'],
                      ['spamDetection', 'Auxílio anti-spam na moderação']
                    ] as const).map(([key, label]) => (
                      <label key={key} className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer ${subtleCls}`}>
                        <input
                          type="checkbox"
                          checked={prefs.aiToggles[key]}
                          onChange={e => {
                            const n = { ...prefs, aiToggles: { ...prefs.aiToggles, [key]: e.target.checked } };
                            setPrefs(n);
                            persistState({ prefs: n });
                          }}
                          className="accent-teal-500"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className={`p-4 rounded-2xl border space-y-2.5 ${surfaceCls}`}>
                  <h3 className="font-bold text-sm flex items-center gap-2"><Bell className="w-4 h-4 text-teal-400" /> Preferências de Notificação</h3>
                  <div className="flex flex-wrap gap-4 pb-2 border-b border-white/[0.06]">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={prefs.notifPrefs.inAppEnabled} onChange={e => { const n = { ...prefs, notifPrefs: { ...prefs.notifPrefs, inAppEnabled: e.target.checked } }; setPrefs(n); persistState({ prefs: n }); }} className="accent-teal-500" />
                      <span>Notificações internas</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={prefs.notifPrefs.pushEnabled} onChange={e => { const n = { ...prefs, notifPrefs: { ...prefs.notifPrefs, pushEnabled: e.target.checked } }; setPrefs(n); persistState({ prefs: n }); }} className="accent-teal-500" />
                      <span>Notificações push</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(['like', 'comment', 'reply', 'mention', 'repost', 'follow', 'community', 'alert', 'update'] as const).map(cat => (
                      <label key={cat} className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border cursor-pointer ${subtleCls}`}>
                        <input
                          type="checkbox"
                          checked={prefs.notifPrefs.categories[cat]}
                          onChange={e => {
                            const n = { ...prefs, notifPrefs: { ...prefs.notifPrefs, categories: { ...prefs.notifPrefs.categories, [cat]: e.target.checked } } };
                            setPrefs(n);
                            persistState({ prefs: n });
                          }}
                          className="accent-teal-500"
                        />
                        <span className="capitalize">{cat}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {(blockedHandles.length > 0 || mutedHandles.length > 0) && (
                  <div className={`p-4 rounded-2xl border space-y-2 ${surfaceCls}`}>
                    <h3 className="font-bold text-sm">Contas silenciadas & bloqueadas</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {blockedHandles.map(h => (
                        <button key={`b-${h}`} type="button" onClick={() => { const n = blockedHandles.filter(x => x !== h); setBlockedHandles(n); persistState({ blockedHandles: n }); }} className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30">
                          Bloqueado: @{h} ✕
                        </button>
                      ))}
                      {mutedHandles.map(h => (
                        <button key={`m-${h}`} type="button" onClick={() => { const n = mutedHandles.filter(x => x !== h); setMutedHandles(n); persistState({ mutedHandles: n }); }} className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          Silenciado: @{h} ✕
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className={`lg:hidden shrink-0 border-t flex items-center justify-around py-1.5 px-1 overflow-x-auto ${surfaceCls}`}>
        {navItems.slice(0, 6).map(item => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button key={item.id} type="button" onClick={() => setSection(item.id)} className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] font-semibold ${active ? 'text-teal-400' : mutedCls}`}>
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Rich Composer Modal */}
      {showComposer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowComposer(false)}>
          <form onSubmit={handleCreatePost} onClick={e => e.stopPropagation()} className={`w-full max-w-xl rounded-2xl border p-5 space-y-3 shadow-2xl ${surfaceCls}`}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2"><Sparkles className="w-4 h-4 text-teal-400" /> Nova Publicação Rica</h3>
              <button type="button" onClick={() => setShowComposer(false)}><X className="w-4 h-4" /></button>
            </div>
            <input value={compTitle} onChange={e => setCompTitle(e.target.value)} placeholder="Título (opcional — transforma em artigo/discussão)" className={`w-full h-9 px-3 rounded-lg border text-sm ${subtleCls}`} />
            <textarea required value={compText} onChange={e => setCompText(e.target.value)} rows={4} placeholder={compThreadMode ? 'Separe cada parte da thread com uma linha "---"' : 'Escreva sua publicação, teoria ou análise... (#hashtags, @menções)'} className={`w-full p-3 rounded-lg border text-sm resize-none ${subtleCls}`} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <input value={compCommunity} onChange={e => setCompCommunity(e.target.value)} placeholder="Comunidade (ex: movies)" className={`h-8 px-2.5 rounded-lg border ${subtleCls}`} />
              <select value={compReplyPerm} onChange={e => setCompReplyPerm(e.target.value as any)} className={`h-8 px-2.5 rounded-lg border ${subtleCls}`}>
                <option value="everyone">Todos podem responder</option>
                <option value="followers">Só seguidores</option>
                <option value="mentioned">Só mencionados</option>
                <option value="closed">Comentários fechados</option>
              </select>
              <input value={compImages} onChange={e => setCompImages(e.target.value)} placeholder="URLs de imagem (vírgula)" className={`h-8 px-2.5 rounded-lg border ${subtleCls}`} />
              <input value={compAltTexts} onChange={e => setCompAltTexts(e.target.value)} placeholder="Texto alternativo (alt) da imagem" className={`h-8 px-2.5 rounded-lg border ${subtleCls}`} />
              <input value={compVideoUrl} onChange={e => setCompVideoUrl(e.target.value)} placeholder="URL de vídeo (mp4/m3u8)" className={`h-8 px-2.5 rounded-lg border ${subtleCls}`} />
              <input value={compVideoCaptions} onChange={e => setCompVideoCaptions(e.target.value)} placeholder="Legendas / transcrição do vídeo" className={`h-8 px-2.5 rounded-lg border ${subtleCls}`} />
            </div>
            <div className="flex items-center gap-2 text-xs">
              <Clock className={`w-3.5 h-3.5 ${mutedCls}`} />
              <span className={mutedCls}>Agendar (opcional):</span>
              <input type="datetime-local" value={compScheduledAt} onChange={e => setCompScheduledAt(e.target.value)} className={`h-7 px-2 rounded border ${subtleCls}`} />
            </div>
            <textarea value={compPollOpts} onChange={e => setCompPollOpts(e.target.value)} rows={2} placeholder="Enquete opcional (uma opção por linha)" className={`w-full p-2.5 rounded-lg border text-xs ${subtleCls}`} />
            {compPreview && (
              <div className={`p-3 rounded-xl border text-xs space-y-1 ${subtleCls}`}>
                <div className="font-bold text-teal-400">Pré-visualização:</div>
                {compTitle && <div className="font-bold text-sm">{compTitle}</div>}
                <div className="whitespace-pre-wrap">{compText || 'Sem texto ainda.'}</div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={compThreadMode} onChange={e => setCompThreadMode(e.target.checked)} className="accent-teal-500" /> Modo Thread</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={compSpoiler} onChange={e => setCompSpoiler(e.target.checked)} className="accent-teal-500" /> Spoiler</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={compSensitive} onChange={e => setCompSensitive(e.target.checked)} className="accent-teal-500" /> Sensível</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={compHideMetrics} onChange={e => setCompHideMetrics(e.target.checked)} className="accent-teal-500" /> Ocultar métricas</label>
              <button type="button" onClick={() => setCompPreview(v => !v)} className="flex items-center gap-1 text-sky-400 hover:underline">
                <Eye className="w-3.5 h-3.5" /> {compPreview ? 'Ocultar prévia' : 'Pré-visualizar'}
              </button>
              <div className="ml-auto flex gap-2">
                <button type="button" onClick={handleSaveDraft} className={`px-3 py-1.5 rounded-lg border font-semibold ${subtleCls}`}>Salvar rascunho</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-black font-bold">{compScheduledAt ? 'Agendar' : 'Publicar'}</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Edit / Developing Story Modal */}
      {editingPost && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setEditingPost(null)}>
          <form onSubmit={handleSaveEdit} onClick={e => e.stopPropagation()} className={`w-full max-w-lg rounded-2xl border p-5 space-y-3 ${surfaceCls}`}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm">Editar & Atualizar História (com histórico)</h3>
              <button type="button" onClick={() => setEditingPost(null)}><X className="w-4 h-4" /></button>
            </div>
            <textarea value={editText} onChange={e => setEditText(e.target.value)} rows={4} className={`w-full p-3 rounded-lg border text-sm ${subtleCls}`} />
            <input value={editUpdateText} onChange={e => setEditUpdateText(e.target.value)} placeholder="Adicionar atualização de história em desenvolvimento..." className={`w-full h-9 px-3 rounded-lg border text-xs ${subtleCls}`} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingPost(null)} className={`px-3 py-1.5 rounded-lg border text-xs ${subtleCls}`}>Cancelar</button>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-teal-500 text-black text-xs font-bold">Salvar</button>
            </div>
          </form>
        </div>
      )}

      {/* Navigable Discussion Drawer */}
      {activeDiscussion && (() => {
        const comm = communities.find(c => c.slug === activeDiscussion.post.community?.toLowerCase());
        return (
          <DiscussionDrawer
            post={activeDiscussion.post}
            focusCommentId={activeDiscussion.focusCommentId}
            isLight={isLight}
            blindVoting={Boolean(comm?.blindVoting)}
            contestMode={Boolean(comm?.contestMode)}
            savedComments={savedComments}
            followedBranches={followedBranches}
            onToggleSaveComment={(cid) => {
              const next = savedComments.includes(cid) ? savedComments.filter(x => x !== cid) : [...savedComments, cid];
              setSavedComments(next);
              persistState({ savedComments: next });
            }}
            onToggleFollowBranch={(cid) => {
              const next = followedBranches.includes(cid) ? followedBranches.filter(x => x !== cid) : [...followedBranches, cid];
              setFollowedBranches(next);
              persistState({ followedBranches: next });
            }}
            onClose={() => setActiveDiscussion(null)}
            onOpenExternal={onNavigate}
            onNotify={notify}
          />
        );
      })()}

      {/* Fullscreen Image Lightbox with Zoom & Pan */}
      {lightboxState && (
        <MediaLightbox
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          caption={lightboxState.caption}
          onClose={() => setLightboxState(null)}
        />
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-zinc-900 border border-teal-400/50 text-xs font-semibold text-white shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
};
