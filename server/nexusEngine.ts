import fs from 'fs';
import path from 'path';
import type { GoogleGenAI } from '@google/genai';
import type {
  NexusPost,
  NexusComment,
  NexusCommunity,
  NexusSavedSearch,
  NexusNotification,
  NexusSearchFilters,
  NexusAlgorithmConfig,
  NexusTopicNode,
  NexusDiscussionAnalysis,
  NexusSource,
  NexusPrefs,
  NexusUserProfile
} from '../src/components/nexus/types';

export interface NexusStoreData {
  posts: Record<string, NexusPost>;
  comments: Record<string, NexusComment[]>;
  communities: Record<string, NexusCommunity>;
  savedSearches: NexusSavedSearch[];
  notifications: NexusNotification[];
  votes: Record<string, 'up' | 'down'>;
  commentVotes: Record<string, 'up' | 'down'>;
  savedComments: string[];
  followedBranches: string[];
  likes: Record<string, boolean>;
  reposts: Record<string, boolean>;
  bookmarks: Record<string, boolean>;
  drafts: Array<{ id: string; title: string; text: string; community?: string; updatedAt: number; kind?: string }>;
  lists: Array<{ id: string; name: string; isPrivate: boolean; collaborative?: boolean; handles: string[]; topics: string[] }>;
  messages: Array<{ id: string; name: string; isGroup: boolean; participants: string[]; archived?: boolean; pinnedMsgId?: string; items: Array<{ id: string; from: string; text: string; at: number; read?: boolean; sharedUrl?: string; sharedTitle?: string; replyTo?: string; reactions?: string[] }> }>;
  followedHandles: string[];
  followedCommunities: string[];
  followedTopics: string[];
  mutedHandles: string[];
  blockedHandles: string[];
  mutedThreads: string[];
  mutedTopics: string[];
  hiddenPostIds: string[];
  seenPostIds: string[];
  videoHistory: Array<{ postId: string; title: string; url: string; at: number }>;
  topicAffinity: Record<string, number>;
  dismissedHistory: Array<{ postId: string; title: string; at: number; reason: string }>;
  searchHistory: string[];
  profile: NexusUserProfile;
  prefs: NexusPrefs;
  algorithmConfig: NexusAlgorithmConfig;
  updatedAt: number;
}

const STORE_PATH = path.resolve(process.cwd(), 'data', 'nexus_store.json');
const MAX_STORED_POSTS = 25000;

const DEFAULT_COMMUNITIES: NexusCommunity[] = [
  {
    id: 'comm-brasil',
    slug: 'brasil',
    name: 'r/brasil · Brasil',
    description: 'Notícias, cultura, debates e acontecimentos do Brasil em tempo real.',
    category: 'Notícias & Sociedade',
    visibility: 'public',
    membersCount: 2400000,
    rules: ['Respeite outros participantes', 'Cite fontes confiáveis em notícias', 'Sem spam ou autopromoção excessiva'],
    tags: ['notícias', 'política', 'cultura', 'economia'],
    relatedSlugs: ['worldnews', 'futebol', 'technology'],
    source: 'reddit',
    joined: true,
    modLog: [],
    reports: []
  },
  {
    id: 'comm-technology',
    slug: 'technology',
    name: 'r/technology · Tecnologia & IA',
    description: 'Discussões profundas sobre IA, hardware, software, privacidade e ciência da computação.',
    category: 'Tecnologia',
    visibility: 'public',
    membersCount: 16200000,
    rules: ['Links diretos para fontes originais', 'Sem títulos sensacionalistas', 'Mantenha o debate técnico'],
    tags: ['ia', 'software', 'hardware', 'ciência'],
    relatedSlugs: ['movies', 'gaming', 'brasil'],
    source: 'reddit',
    joined: true,
    modLog: [],
    reports: []
  },
  {
    id: 'comm-movies',
    slug: 'movies',
    name: 'r/movies · Cinema & Séries',
    description: 'Análises, teorias, trailers, efeitos visuais, bilheteria e críticas de cinema.',
    category: 'Cinema & Cultura',
    visibility: 'public',
    membersCount: 33400000,
    rules: ['Use aviso de spoiler em lançamentos', 'Argumente suas críticas', 'Identifique rumores vs confirmações'],
    tags: ['cinema', 'marvel', 'trailers', 'cgi', 'bilheteria'],
    relatedSlugs: ['gaming', 'technology', 'popculture'],
    source: 'reddit',
    joined: true,
    modLog: [],
    reports: []
  },
  {
    id: 'comm-gaming',
    slug: 'gaming',
    name: 'r/gaming · Games',
    description: 'GTA, Nintendo, PlayStation, PC, reviews, lançamentos e discussões de gameplay.',
    category: 'Games',
    visibility: 'public',
    membersCount: 42100000,
    rules: ['Dê crédito aos criadores', 'Sem pirataria', 'Use tags de spoiler'],
    tags: ['gta', 'nintendo', 'playstation', 'pc', 'indie'],
    relatedSlugs: ['movies', 'technology'],
    source: 'reddit',
    joined: false,
    modLog: [],
    reports: []
  },
  {
    id: 'comm-worldnews',
    slug: 'worldnews',
    name: 'r/worldnews · Mundo',
    description: 'Principais acontecimentos internacionais com fontes verificáveis e debates contextualizados.',
    category: 'Notícias & Sociedade',
    visibility: 'public',
    membersCount: 38900000,
    rules: ['Apenas notícias factuais', 'Sem colunas de opinião como fato', 'Mantenha civilidade'],
    tags: ['mundo', 'geopolítica', 'economia', 'ciência'],
    relatedSlugs: ['brasil', 'technology'],
    source: 'reddit',
    joined: false,
    modLog: [],
    reports: []
  },
  {
    id: 'comm-futebol',
    slug: 'futebol',
    name: 'r/futebol · Futebol',
    description: 'Brasileirão, Libertadores, seleções, mercado da bola, lances e análises táticas.',
    category: 'Esportes',
    visibility: 'public',
    membersCount: 680000,
    rules: ['Sem xingamentos pessoais', 'Evite reposts duplicados do mesmo lance'],
    tags: ['flamengo', 'corinthians', 'palmeiras', 'seleção', 'messi'],
    relatedSlugs: ['brasil', 'worldnews'],
    source: 'reddit',
    joined: true,
    modLog: [],
    reports: []
  }
];

const DEFAULT_STORE: NexusStoreData = {
  posts: {},
  comments: {},
  communities: Object.fromEntries(DEFAULT_COMMUNITIES.map(c => [c.slug, c])),
  savedSearches: [],
  notifications: [
    {
      id: 'notif-welcome',
      category: 'update',
      title: 'Índice Nexus ativo',
      body: 'Pesquisas em X, Reddit e YouTube são indexadas automaticamente para histórico e busca contínua.',
      at: Date.now(),
      read: false,
      groupKey: 'system',
      count: 1
    }
  ],
  votes: {},
  commentVotes: {},
  savedComments: [],
  followedBranches: [],
  likes: {},
  reposts: {},
  bookmarks: {},
  drafts: [],
  lists: [
    { id: 'list-tech-ia', name: 'IA & Engenharia', isPrivate: false, collaborative: false, handles: ['OpenAI', 'verge', 'github', 'NASA'], topics: ['ia', 'tecnologia', 'openai'] },
    { id: 'list-news-br', name: 'Notícias & Tempo Real', isPrivate: false, collaborative: false, handles: ['g1', 'UOLNoticias', 'CNNBrasil', 'folha'], topics: ['brasil', 'notícias', 'economia'] },
    { id: 'list-cinema', name: 'Cinema & Teorias', isPrivate: false, collaborative: false, handles: ['DiscussingFilm', 'IGN', 'Variety', 'PopBase'], topics: ['marvel', 'cinema', 'avengers'] }
  ],
  messages: [
    {
      id: 'msg-group-1',
      name: 'Radar de Notícias & Cinema',
      isGroup: true,
      participants: ['Você', '@g1', '@DiscussingFilm'],
      items: [
        { id: 'mi-1', from: '@DiscussingFilm', text: 'Compartilhe links de discussões aqui para acompanhar teorias e atualizações.', at: Date.now() - 3600_000, read: true, reactions: ['👍'] }
      ]
    }
  ],
  followedHandles: ['NASA', 'g1', 'OpenAI', 'Flamengo', 'DiscussingFilm'],
  followedCommunities: ['brasil', 'technology', 'movies', 'futebol'],
  followedTopics: ['ia', 'cinema', 'brasil', 'futebol'],
  mutedHandles: [],
  blockedHandles: [],
  mutedThreads: [],
  mutedTopics: [],
  hiddenPostIds: [],
  seenPostIds: [],
  videoHistory: [],
  topicAffinity: {},
  dismissedHistory: [],
  searchHistory: [],
  profile: {
    handle: 'voce',
    displayName: 'Você',
    bio: 'Explorando discussões, vídeos e notícias no Nexus.',
    avatarUrl: '',
    bannerUrl: '',
    website: '',
    isPrivate: false,
    verified: false,
    followerRequests: []
  },
  prefs: {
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
      categories: {
        like: true,
        comment: true,
        reply: true,
        mention: true,
        repost: true,
        follow: true,
        community: true,
        alert: true,
        update: true
      }
    }
  },
  algorithmConfig: {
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
  },
  updatedAt: Date.now()
};

let storeCache: NexusStoreData | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export function loadNexusStore(): NexusStoreData {
  if (storeCache) return storeCache;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      storeCache = {
        ...DEFAULT_STORE,
        ...parsed,
        communities: { ...DEFAULT_STORE.communities, ...(parsed.communities || {}) },
        algorithmConfig: { ...DEFAULT_STORE.algorithmConfig, ...(parsed.algorithmConfig || {}) },
        profile: { ...DEFAULT_STORE.profile, ...(parsed.profile || {}) },
        prefs: {
          ...DEFAULT_STORE.prefs,
          ...(parsed.prefs || {}),
          aiToggles: { ...DEFAULT_STORE.prefs.aiToggles, ...(parsed.prefs?.aiToggles || {}) },
          notifPrefs: {
            ...DEFAULT_STORE.prefs.notifPrefs,
            ...(parsed.prefs?.notifPrefs || {}),
            categories: { ...DEFAULT_STORE.prefs.notifPrefs.categories, ...(parsed.prefs?.notifPrefs?.categories || {}) }
          }
        }
      };
      return storeCache!;
    }
  } catch (err) {
    console.warn('[NexusStore] Failed reading store, using defaults:', err);
  }
  storeCache = structuredClone(DEFAULT_STORE);
  return storeCache!;
}

export function scheduleSaveNexusStore() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!storeCache) return;
    try {
      const dir = path.dirname(STORE_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      // Trim only if exceeding huge limit (keep user-created posts first)
      const keys = Object.keys(storeCache.posts);
      if (keys.length > MAX_STORED_POSTS) {
        const sorted = keys
          .map(k => storeCache!.posts[k])
          .sort((a, b) => {
            if (a.source === 'nexus' && b.source !== 'nexus') return -1;
            if (b.source === 'nexus' && a.source !== 'nexus') return 1;
            return (b.createdAt || 0) - (a.createdAt || 0);
          })
          .slice(0, MAX_STORED_POSTS);
        storeCache.posts = Object.fromEntries(sorted.map(p => [p.id, p]));
      }
      storeCache.updatedAt = Date.now();
      fs.writeFileSync(STORE_PATH, JSON.stringify(storeCache), 'utf8');
    } catch (err) {
      console.warn('[NexusStore] Failed writing store:', err);
    }
  }, 600);
}

// ---------- Normalization Helpers ----------
const STOPWORDS = new Set([
  'a', 'o', 'e', 'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'nos', 'nas',
  'um', 'uma', 'uns', 'umas', 'para', 'por', 'com', 'sem', 'sobre', 'que', 'se',
  'mais', 'mas', 'como', 'quando', 'onde', 'qual', 'quais', 'isso', 'esse', 'essa',
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was', 'were', 'has',
  'have', 'had', 'not', 'but', 'you', 'your', 'about', 'into', 'http', 'https', 'www',
  'com', 'status', 'video', 'post', 'posts', 'now', 'new', 'out', 'all', 'just', 'like'
]);

const SYNONYMS: Record<string, string[]> = {
  ia: ['ai', 'inteligencia artificial', 'artificial intelligence', 'llm', 'chatgpt', 'gemini', 'openai'],
  ai: ['ia', 'inteligencia artificial', 'openai', 'gemini', 'llm', 'claude'],
  filme: ['movie', 'movies', 'cinema', 'trailer', 'bilheteria', 'roteiro'],
  movie: ['filme', 'filmes', 'cinema', 'trailer', 'box office', 'cgi'],
  efeitos: ['cgi', 'vfx', 'efeitos visuais', 'visual effects'],
  cgi: ['efeitos', 'vfx', 'efeitos visuais', 'visual effects'],
  vingadores: ['avengers', 'marvel', 'doomsday', 'mcu'],
  avengers: ['vingadores', 'marvel', 'doomsday', 'mcu'],
  futebol: ['soccer', 'football', 'brasileirao', 'gol', 'libertadores', 'champions'],
  gato: ['cat', 'cats', 'gatos', 'kitty', 'kitten'],
  cats: ['gato', 'gatos', 'cat', 'kitty'],
  jogo: ['game', 'games', 'jogos', 'gaming', 'gameplay'],
  game: ['jogo', 'jogos', 'games', 'gaming'],
  receita: ['recipe', 'bolo', 'comida', 'culinaria', 'cooking'],
  recipe: ['receita', 'cooking', 'food', 'bolo'],
  musica: ['music', 'song', 'album', 'spotify', 'cantor'],
  music: ['musica', 'song', 'album', 'spotify'],
  noticia: ['news', 'noticias', 'urgente', 'reportagem', 'breaking'],
  news: ['noticia', 'noticias', 'breaking']
};

export function normText(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function extractHashtags(text: string): string[] {
  const out = new Set<string>();
  for (const m of String(text || '').matchAll(/#([A-Za-z0-9_\u00C0-\u017F]{2,40})/g)) {
    out.add(normText(m[1]));
  }
  return Array.from(out).slice(0, 12);
}

export function extractMentions(text: string): string[] {
  const out = new Set<string>();
  for (const m of String(text || '').matchAll(/@([A-Za-z0-9_]{2,30})/g)) {
    out.add(m[1].toLowerCase());
  }
  return Array.from(out).slice(0, 12);
}

export function extractUrlsAndDomain(text: string, fallbackUrl?: string): { links: string[]; domain?: string } {
  const links: string[] = [];
  for (const m of String(text || '').matchAll(/https?:\/\/[^\s)>"']+/gi)) {
    if (!links.includes(m[0])) links.push(m[0]);
  }
  let domain: string | undefined;
  const pick = links[0] || fallbackUrl;
  if (pick) {
    try {
      domain = new URL(pick).hostname.replace(/^www\./, '').toLowerCase();
    } catch {}
  }
  return { links: links.slice(0, 8), domain };
}

export function parseCompactMetric(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val));
  const raw = String(val || '').trim().toUpperCase().replace(/,/g, '.');
  if (!raw) return 0;
  const m = raw.match(/([\d.]+)\s*([KMB])?/);
  if (!m) return 0;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num)) return 0;
  if (m[2] === 'B') return Math.round(num * 1_000_000_000);
  if (m[2] === 'M') return Math.round(num * 1_000_000);
  if (m[2] === 'K') return Math.round(num * 1_000);
  return Math.round(num);
}

export function detectLanguageHeuristic(text: string): string {
  const t = ` ${normText(text)} `;
  const ptHits = [' que ', ' nao ', ' com ', ' para ', ' uma ', ' mais ', ' por ', ' dos ', ' das ', ' esta ', ' voce ', ' tambem ', ' brasil ', ' jogo ', ' hoje '].filter(w => t.includes(w)).length;
  const enHits = [' the ', ' and ', ' for ', ' with ', ' that ', ' this ', ' from ', ' have ', ' just ', ' will ', ' about ', ' your '].filter(w => t.includes(w)).length;
  const esHits = [' que ', ' los ', ' las ', ' una ', ' para ', ' con ', ' pero ', ' esta ', ' muy ', ' hoy '].filter(w => t.includes(w)).length;
  if (ptHits >= enHits && ptHits >= 2) return 'pt';
  if (esHits > enHits && esHits > ptHits && esHits >= 2) return 'es';
  if (enHits >= 2) return 'en';
  return 'und';
}

export function indexExternalPosts(posts: NexusPost[]) {
  if (!posts.length) return;
  const store = loadNexusStore();
  let added = 0;
  for (const p of posts) {
    if (!p.id) continue;
    const prev = store.posts[p.id];
    if (!prev) {
      store.posts[p.id] = p;
      added++;
    } else if (prev.source !== 'nexus') {
      // Refresh metrics/video urls while keeping earliest known timestamp
      store.posts[p.id] = {
        ...prev,
        ...p,
        createdAt: p.createdAt || prev.createdAt,
        likes: Math.max(p.likes || 0, prev.likes || 0),
        comments: Math.max(p.comments || 0, prev.comments || 0),
        reposts: Math.max(p.reposts || 0, prev.reposts || 0),
        views: Math.max(p.views || 0, prev.views || 0)
      };
    }
  }
  if (added > 0) {
    scheduleSaveNexusStore();
    checkSavedSearchAlerts(posts);
  }
}

export function indexExternalComments(postId: string, postTitle: string, postUrl: string, community: string | undefined, comments: NexusComment[]) {
  if (!postId || !comments.length) return;
  const store = loadNexusStore();
  const existing = store.comments[postId] || [];
  const map = new Map<string, NexusComment>();
  for (const c of existing) map.set(c.id, c);
  for (const c of comments) {
    map.set(c.id, {
      ...c,
      postId,
      postTitle: c.postTitle || postTitle,
      postUrl: c.postUrl || postUrl,
      community: c.community || community
    });
  }
  store.comments[postId] = Array.from(map.values()).slice(0, 600);
  scheduleSaveNexusStore();
}

export function mapXTweetToNexus(tw: any): NexusPost {
  const text = String(tw.text || '');
  const { links, domain } = extractUrlsAndDomain(text, tw.url);
  const handle = String(tw.username || '').replace(/^@/, '');
  const images = Array.isArray(tw.images) ? tw.images : [];
  const kind: NexusPost['kind'] = tw.videoUrl ? 'video' : images.length > 0 ? 'image' : links.length > 0 && domain && !/x\.com|twitter\.com/.test(domain) ? 'article' : 'post';
  return {
    id: `x:${tw.id}`,
    source: 'x',
    kind,
    text,
    author: tw.fullname || handle || 'X User',
    authorHandle: handle,
    authorAvatar: tw.avatar || '',
    authorVerified: Boolean(tw.verified),
    community: tw.community || undefined,
    url: tw.url || `https://x.com/${handle}/status/${tw.id}`,
    createdAt: Number(tw.createdAtMs || Date.now()),
    dateLabel: tw.date || '',
    language: detectLanguageHeuristic(text),
    domain,
    hashtags: extractHashtags(text),
    mentions: extractMentions(text),
    images,
    videoUrl: tw.videoUrl || undefined,
    videoThumb: tw.videoThumb || undefined,
    isHls: Boolean(tw.isHls),
    links,
    likes: typeof tw.likesNum === 'number' ? tw.likesNum : parseCompactMetric(tw.likes),
    comments: typeof tw.repliesNum === 'number' ? tw.repliesNum : parseCompactMetric(tw.replies),
    reposts: typeof tw.retweetsNum === 'number' ? tw.retweetsNum : parseCompactMetric(tw.retweets),
    views: parseCompactMetric(tw.views),
    isReply: Boolean(tw.isReply),
    isRepost: Boolean(tw.retweetedBy),
    repostedBy: tw.retweetedBy || undefined,
    isPinned: Boolean(tw.isPinned)
  };
}

export function mapRedditPostToNexus(rp: any): NexusPost {
  const text = String(rp.selfText || '');
  const full = `${rp.title || ''} ${text}`.trim();
  const { links, domain } = extractUrlsAndDomain(full, rp.url);
  const sub = String(rp.subreddit || '').replace(/^\/?r\//i, '');
  const images = Array.isArray(rp.gallery) && rp.gallery.length > 0
    ? rp.gallery
    : rp.imageUrl ? [rp.imageUrl] : [];
  const kind: NexusPost['kind'] = rp.isVideo || rp.videoUrl
    ? 'video'
    : images.length > 0
      ? 'image'
      : domain && !/reddit\.com|redd\.it/.test(domain)
        ? 'article'
        : 'discussion';
  return {
    id: `reddit:${rp.id || Buffer.from(String(rp.permalink || rp.url)).toString('base64').slice(0, 18)}`,
    source: 'reddit',
    kind,
    title: rp.title || '',
    text,
    author: rp.author || 'redditor',
    authorHandle: rp.author || 'redditor',
    authorAvatar: rp.authorAvatar || '',
    community: sub || undefined,
    url: rp.permalink?.startsWith('http') ? rp.permalink : `https://www.reddit.com${rp.permalink || ''}`,
    createdAt: parseAgeToMs(rp.age),
    dateLabel: rp.age || '',
    language: detectLanguageHeuristic(full),
    domain,
    hashtags: extractHashtags(full),
    mentions: extractMentions(full),
    images,
    videoUrl: rp.videoUrl || undefined,
    videoThumb: rp.thumbnailUrl || undefined,
    isHls: Boolean(rp.isHls),
    links,
    likes: parseCompactMetric(rp.score),
    comments: parseCompactMetric(rp.commentsCount),
    reposts: 0,
    views: Math.max(0, parseCompactMetric(rp.score) * 14)
  };
}

export function mapYouTubeVideoToNexus(v: any): NexusPost {
  const title = String(v.title || '');
  const desc = String(v.description || '');
  const url = v.url || (v.id ? `https://www.youtube.com/watch?v=${v.id}` : '');
  return {
    id: `yt:${v.id || Buffer.from(url).toString('base64').slice(0, 16)}`,
    source: 'youtube',
    kind: 'video',
    title,
    text: desc,
    author: v.channel || v.author || 'YouTube',
    authorHandle: String(v.channel || v.author || 'youtube').replace(/\s+/g, ''),
    authorAvatar: v.channelAvatar || '',
    url,
    createdAt: parseAgeToMs(v.published || v.uploadedAt),
    dateLabel: v.published || v.duration || '',
    language: detectLanguageHeuristic(`${title} ${desc}`),
    domain: 'youtube.com',
    hashtags: extractHashtags(`${title} ${desc}`),
    mentions: [],
    images: v.thumbnail ? [v.thumbnail] : [],
    videoThumb: v.thumbnail || '',
    videoUrl: url,
    likes: 0,
    comments: 0,
    reposts: 0,
    views: parseCompactMetric(v.views)
  };
}

function parseAgeToMs(age?: string): number {
  const now = Date.now();
  const s = String(age || '').toLowerCase().trim();
  if (!s) return now;
  const iso = Date.parse(s);
  if (Number.isFinite(iso) && iso > 946684800000) return iso;
  const m = s.match(/(\d+)\s*(s|sec|seg|m|min|h|hr|hora|d|dia|w|sem|mo|mes|m[eê]s|y|ano)/);
  if (!m) return now;
  const n = parseInt(m[1], 10);
  const u = m[2];
  if (u.startsWith('s') && !u.startsWith('sem')) return now - n * 1000;
  if (u.startsWith('m') && !u.startsWith('mo') && !u.startsWith('me')) return now - n * 60_000;
  if (u.startsWith('h')) return now - n * 3_600_000;
  if (u.startsWith('d')) return now - n * 86_400_000;
  if (u.startsWith('w') || u.startsWith('sem')) return now - n * 7 * 86_400_000;
  if (u.startsWith('mo') || u.startsWith('me')) return now - n * 30 * 86_400_000;
  if (u.startsWith('y') || u.startsWith('a')) return now - n * 365 * 86_400_000;
  return now;
}

// ---------- Operator & Boolean Query Parser + Validator ----------
export interface ParsedQuery {
  cleanedText: string;
  exactPhrases: string[];
  excludedTerms: string[];
  orGroups: string[][];
  requiredTerms: string[];
  operators: {
    from?: string;
    to?: string;
    mentions?: string;
    after?: string;
    before?: string;
    inCommunity?: string;
    lang?: string;
    domain?: string;
    hashtag?: string;
    mediaType?: 'images' | 'videos' | 'links';
    isReply?: boolean;
    isOriginal?: boolean;
    minLikes?: number;
    maxLikes?: number;
    minComments?: number;
    maxComments?: number;
    minReposts?: number;
  };
  syntaxErrors: string[];
  valid: boolean;
}

export function parseNexusQuery(rawInput: string): ParsedQuery {
  const input = String(rawInput || '').trim();
  const syntaxErrors: string[] = [];
  const exactPhrases: string[] = [];
  const excludedTerms: string[] = [];
  const operators: ParsedQuery['operators'] = {};

  // Check balanced quotes and parentheses
  const quoteCount = (input.match(/"/g) || []).length;
  if (quoteCount % 2 !== 0) {
    syntaxErrors.push('Aspas não fechadas na pesquisa. Feche com " ao final da frase exata.');
  }
  let parenDepth = 0;
  for (const ch of input) {
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth--;
    if (parenDepth < 0) break;
  }
  if (parenDepth !== 0) {
    syntaxErrors.push('Parênteses desbalanceados na expressão booleana.');
  }

  let working = input;

  // Extract quoted exact phrases
  working = working.replace(/"([^"]+)"/g, (_, ph) => {
    const clean = String(ph).trim();
    if (clean) exactPhrases.push(clean);
    return ' ';
  });

  // Extract operators
  const extractOp = (regex: RegExp, fn: (val: string) => void) => {
    working = working.replace(regex, (_, val) => {
      fn(String(val || '').trim());
      return ' ';
    });
  };

  extractOp(/\bfrom:@?([A-Za-z0-9_.-]{1,40})/gi, v => { operators.from = v; });
  extractOp(/\bto:@?([A-Za-z0-9_.-]{1,40})/gi, v => { operators.to = v; });
  extractOp(/\bmentions?:@?([A-Za-z0-9_.-]{1,40})/gi, v => { operators.mentions = v; });
  extractOp(/\bin:(?:r\/)?([A-Za-z0-9_.-]{1,40})/gi, v => { operators.inCommunity = v; });
  extractOp(/\blang:([a-z]{2,3})/gi, v => { operators.lang = v.toLowerCase(); });
  extractOp(/\bdomain:([A-Za-z0-9.-]+\.[A-Za-z]{2,})/gi, v => { operators.domain = v.toLowerCase(); });
  extractOp(/\bhashtag:#?([A-Za-z0-9_\u00C0-\u017F]+)/gi, v => { operators.hashtag = normText(v); });
  extractOp(/\bafter:([^\s)]+)/gi, v => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) operators.after = v;
    else syntaxErrors.push(`Data inválida em after:${v}. Use o formato AAAA-MM-DD (ex: after:2026-01-01).`);
  });
  extractOp(/\bbefore:([^\s)]+)/gi, v => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) operators.before = v;
    else syntaxErrors.push(`Data inválida em before:${v}. Use o formato AAAA-MM-DD (ex: before:2026-12-31).`);
  });
  extractOp(/\bmin_likes:(\d+)/gi, v => { operators.minLikes = parseInt(v, 10); });
  extractOp(/\bmax_likes:(\d+)/gi, v => { operators.maxLikes = parseInt(v, 10); });
  extractOp(/\bmin_comments:(\d+)/gi, v => { operators.minComments = parseInt(v, 10); });
  extractOp(/\bmax_comments:(\d+)/gi, v => { operators.maxComments = parseInt(v, 10); });
  extractOp(/\bmin_(?:reposts|retweets):(\d+)/gi, v => { operators.minReposts = parseInt(v, 10); });
  extractOp(/\bmin_faves:(\d+)/gi, v => { operators.minLikes = Math.max(operators.minLikes || 0, parseInt(v, 10)); });
  extractOp(/\b(?:has|filter):(images?|videos?|links?|media)/gi, v => {
    const low = v.toLowerCase();
    if (low.startsWith('image')) operators.mediaType = 'images';
    else if (low.startsWith('video')) operators.mediaType = 'videos';
    else if (low.startsWith('link')) operators.mediaType = 'links';
  });
  extractOp(/\bis:(reply|original)/gi, v => {
    if (v.toLowerCase() === 'reply') operators.isReply = true;
    else operators.isOriginal = true;
  });

  // Extract NOT term or -term
  working = working.replace(/\bNOT\s+([A-Za-z0-9_#@À-ÿ.-]+)/g, (_, w) => {
    excludedTerms.push(normText(w));
    return ' ';
  });
  working = working.replace(/(?:^|\s)-([A-Za-z0-9_#@À-ÿ.-]{2,})/g, (_, w) => {
    excludedTerms.push(normText(w));
    return ' ';
  });

  // Remove parens for tokenization & split OR groups
  const flat = working.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  const orGroups: string[][] = [];
  const requiredTerms: string[] = [];

  if (flat) {
    // Support simple A OR B | C AND D
    const orParts = flat.split(/\s+OR\s+/);
    if (orParts.length > 1) {
      for (const part of orParts) {
        const toks = part.split(/\s+AND\s+|\s+/).map(t => normText(t.replace(/^[#@]+/, ''))).filter(t => t.length >= 2);
        if (toks.length > 0) orGroups.push(toks);
      }
    } else {
      const toks = flat.split(/\s+AND\s+|\s+/).map(t => normText(t.replace(/^[#@]+/, ''))).filter(t => t.length >= 2);
      for (const t of toks) {
        if (!requiredTerms.includes(t)) requiredTerms.push(t);
      }
    }
  }

  const cleanedText = [...requiredTerms, ...orGroups.flat(), ...exactPhrases].join(' ').trim();
  return {
    cleanedText,
    exactPhrases,
    excludedTerms,
    orGroups,
    requiredTerms,
    operators,
    syntaxErrors,
    valid: syntaxErrors.length === 0
  };
}

function expandSemanticTokens(tokens: string[]): string[] {
  const out = new Set<string>();
  for (const t of tokens) {
    out.add(t);
    // Singular/plural simple Portuguese/English stem
    if (t.length >= 4 && t.endsWith('s')) out.add(t.slice(0, -1));
    else if (t.length >= 3) out.add(`${t}s`);
    const syns = SYNONYMS[t];
    if (syns) {
      for (const s of syns) out.add(normText(s));
    }
  }
  return Array.from(out);
}

// ---------- Search Filter & Scoring ----------
export function filterAndRankNexusPosts(
  pool: NexusPost[],
  filters: NexusSearchFilters,
  parsed: ParsedQuery,
  followedHandles: string[]
): { posts: NexusPost[]; countsByTab: Record<string, number>; relatedTerms: string[] } {
  const mergedExact = [...parsed.exactPhrases];
  if (filters.exactPhrase?.trim()) mergedExact.push(filters.exactPhrase.trim());
  const mergedExclude = [...parsed.excludedTerms];
  if (filters.excludeWords?.trim()) {
    for (const w of filters.excludeWords.split(/[\s,]+/)) {
      const clean = normText(w.replace(/^-+/, ''));
      if (clean.length >= 2) mergedExclude.push(clean);
    }
  }
  const anyWords = (filters.anyWords || '').split(/[\s,]+/).map(normText).filter(w => w.length >= 2);
  const allWords = (filters.allWords || '').split(/[\s,]+/).map(normText).filter(w => w.length >= 2);

  const authorFilter = (filters.author || parsed.operators.from || '').replace(/^@/, '').toLowerCase().trim();
  const excludeAuthor = (filters.excludeAuthor || '').replace(/^@/, '').toLowerCase().trim();
  const communityFilter = (filters.community || parsed.operators.inCommunity || '').replace(/^\/?r\//i, '').toLowerCase().trim();
  const excludeCommunity = (filters.excludeCommunity || '').replace(/^\/?r\//i, '').toLowerCase().trim();
  const langFilter = (filters.lang || parsed.operators.lang || '').toLowerCase().trim();
  const locationFilter = normText(filters.location || '');
  const domainFilter = (filters.domain || parsed.operators.domain || '').replace(/^www\./, '').toLowerCase().trim();
  const hashtagFilter = normText((filters.hashtag || parsed.operators.hashtag || '').replace(/^#/, ''));
  const mentionFilter = (filters.mention || parsed.operators.mentions || parsed.operators.to || '').replace(/^@/, '').toLowerCase().trim();

  const minLikes = filters.minLikes ?? parsed.operators.minLikes;
  const maxLikes = filters.maxLikes ?? parsed.operators.maxLikes;
  const minComments = filters.minComments ?? parsed.operators.minComments;
  const maxComments = filters.maxComments ?? parsed.operators.maxComments;
  const minReposts = filters.minReposts ?? parsed.operators.minReposts;
  const minViews = filters.minViews;

  const mediaType = filters.mediaType && filters.mediaType !== 'all'
    ? filters.mediaType
    : parsed.operators.mediaType || 'all';

  const now = Date.now();
  let afterMs = parsed.operators.after ? Date.parse(`${parsed.operators.after}T00:00:00Z`) : 0;
  let beforeMs = parsed.operators.before ? Date.parse(`${parsed.operators.before}T23:59:59Z`) : 0;
  if (filters.datePreset === '1h') afterMs = Math.max(afterMs, now - 3_600_000);
  else if (filters.datePreset === '24h') afterMs = Math.max(afterMs, now - 86_400_000);
  else if (filters.datePreset === '7d') afterMs = Math.max(afterMs, now - 7 * 86_400_000);
  else if (filters.datePreset === '30d') afterMs = Math.max(afterMs, now - 30 * 86_400_000);
  else if (filters.datePreset === '1y') afterMs = Math.max(afterMs, now - 365 * 86_400_000);
  else if (filters.datePreset === 'custom') {
    if (filters.after) afterMs = Date.parse(`${filters.after}T00:00:00Z`);
    if (filters.before) beforeMs = Date.parse(`${filters.before}T23:59:59Z`);
  }

  const followedSet = new Set(followedHandles.map(h => h.replace(/^@/, '').toLowerCase()));
  const baseTokens = parsed.requiredTerms.filter(t => !STOPWORDS.has(t));
  const semTokens = expandSemanticTokens(baseTokens);
  const matchMode = filters.matchMode || 'hybrid';

  const scored: NexusPost[] = [];
  const coTerms = new Map<string, number>();

  for (const p of pool) {
    if (!filters.includeScheduled && p.scheduledAt && p.scheduledAt > now) continue;
    if (filters.sources && filters.sources.length > 0 && !filters.sources.includes(p.source)) continue;
    const hay = normText(`${p.title || ''} ${p.text || ''} ${p.videoCaptions || ''} ${p.author || ''} ${p.authorHandle || ''} ${p.community || ''} ${(p.hashtags || []).join(' ')}`);

    // Hard filters
    if (authorFilter && !p.authorHandle.toLowerCase().includes(authorFilter) && !p.author.toLowerCase().includes(authorFilter)) continue;
    if (excludeAuthor && (p.authorHandle.toLowerCase() === excludeAuthor || p.author.toLowerCase() === excludeAuthor)) continue;
    if (communityFilter && !(p.community || '').toLowerCase().includes(communityFilter)) continue;
    if (excludeCommunity && (p.community || '').toLowerCase() === excludeCommunity) continue;
    if (langFilter && langFilter !== 'all' && p.language && p.language !== 'und' && p.language !== langFilter) continue;
    if (locationFilter && !normText(p.location || '').includes(locationFilter)) continue;
    if (domainFilter && !(p.domain || '').toLowerCase().includes(domainFilter)) continue;
    if (hashtagFilter && !(p.hashtags || []).includes(hashtagFilter) && !hay.includes(hashtagFilter)) continue;
    if (mentionFilter && !(p.mentions || []).includes(mentionFilter) && !hay.includes(mentionFilter)) continue;

    if (afterMs && (p.createdAt || 0) < afterMs) continue;
    if (beforeMs && (p.createdAt || 0) > beforeMs) continue;

    if (typeof minLikes === 'number' && p.likes < minLikes) continue;
    if (typeof maxLikes === 'number' && p.likes > maxLikes) continue;
    if (typeof minComments === 'number' && p.comments < minComments) continue;
    if (typeof maxComments === 'number' && p.comments > maxComments) continue;
    if (typeof minReposts === 'number' && p.reposts < minReposts) continue;
    if (typeof minViews === 'number' && p.views < minViews) continue;
    if (typeof filters.minSaves === 'number' && (p.saves || 0) < filters.minSaves) continue;

    if (mediaType === 'images' && !(p.images && p.images.length > 0)) continue;
    if (mediaType === 'videos' && !p.videoUrl) continue;
    if (mediaType === 'links' && !(p.links && p.links.length > 0)) continue;
    if (mediaType === 'text' && (p.videoUrl || (p.images && p.images.length > 0))) continue;
    if (mediaType === 'polls' && p.kind !== 'poll' && !p.poll) continue;
    if (mediaType === 'articles' && p.kind !== 'article') continue;

    if (filters.hasReplies === 'yes' && p.comments <= 0) continue;
    if (filters.hasReplies === 'no' && p.comments > 0) continue;
    if ((filters.onlyOriginal || parsed.operators.isOriginal) && (p.isReply || p.isRepost)) continue;
    if (parsed.operators.isReply && !p.isReply) continue;
    if (filters.excludeReposts && p.isRepost) continue;
    if (filters.excludeReplies && p.isReply) continue;
    if (filters.onlyFollowed && !followedSet.has(p.authorHandle.toLowerCase())) continue;
    if (filters.onlyUnfollowed && followedSet.has(p.authorHandle.toLowerCase())) continue;
    if (filters.withUpdates && !(p.updates && p.updates.length > 0) && !(p.editHistory && p.editHistory.length > 0)) continue;
    if (filters.activeDiscussions && p.comments < 5) continue;

    // Excluded words
    if (mergedExclude.some(ex => hay.includes(ex))) continue;
    // Exact phrases
    if (mergedExact.some(ph => !hay.includes(normText(ph)))) continue;
    // All words
    if (allWords.some(w => !hay.includes(w))) continue;
    // Any words
    if (anyWords.length > 0 && !anyWords.some(w => hay.includes(w))) continue;
    // Boolean OR groups
    if (parsed.orGroups.length > 0) {
      const orHit = parsed.orGroups.some(group => group.every(tok => hay.includes(tok)));
      if (!orHit) continue;
    }

    // Match scoring (distinguish exact, literal, semantic!)
    let matchType: NexusPost['matchType'] = 'literal';
    let score = 0;

    if (mergedExact.length > 0) {
      score += 50;
      matchType = 'exact';
    }

    if (baseTokens.length > 0) {
      const exactPhraseRaw = normText(baseTokens.join(' '));
      const fullExactHit = baseTokens.length > 1 && hay.includes(exactPhraseRaw);
      const literalHits = baseTokens.filter(t => hay.includes(t)).length;
      const semHits = semTokens.filter(t => hay.includes(t)).length;

      if (matchMode === 'exact' && !fullExactHit && literalHits < baseTokens.length) continue;
      if (matchMode === 'literal' && literalHits === 0) continue;
      if (matchMode === 'semantic' && semHits === 0 && literalHits === 0) continue;
      if (matchMode === 'hybrid' && literalHits === 0 && semHits === 0) continue;

      if (fullExactHit) {
        matchType = 'exact';
        score += 40;
      } else if (literalHits === baseTokens.length) {
        matchType = 'literal';
        score += 26;
      } else if (literalHits > 0) {
        matchType = 'literal';
        score += literalHits * 10;
      } else {
        matchType = 'semantic';
        score += Math.min(18, semHits * 6);
      }
    } else if (mergedExact.length === 0 && !authorFilter && !communityFilter && !hashtagFilter && !domainFilter) {
      score += 5;
    }

    // Separate relevance from popularity! Give small tie-breaker boost without burying small accounts
    const ageHours = Math.max(1, (now - (p.createdAt || now)) / 3_600_000);
    const velocity = (p.likes + p.comments * 2 + p.reposts * 1.5) / Math.pow(ageHours + 2, 0.75);
    const smallPopBoost = Math.min(8, Math.log10(p.likes + p.comments + 1) * 1.8);
    const finalScore = score + smallPopBoost + (p.videoUrl ? 1.5 : 0);

    scored.push({
      ...p,
      matchType,
      relevanceScore: Math.round(finalScore * 10) / 10,
      velocityScore: Math.round(velocity * 10) / 10
    });

    // Collect co-occurring related terms
    for (const tag of p.hashtags || []) {
      if (!baseTokens.includes(tag) && tag.length >= 3) coTerms.set(tag, (coTerms.get(tag) || 0) + 1);
    }
    if (p.community && !baseTokens.includes(normText(p.community))) {
      const ck = `r/${p.community}`;
      coTerms.set(ck, (coTerms.get(ck) || 0) + 1);
    }
  }

  // Sort results (includes windowed popularity & least-growth!)
  const sort = filters.sort || 'relevant';
  const popInWindow = (p: NexusPost, windowMs: number) => {
    const within = (now - (p.createdAt || 0)) <= windowMs;
    const eng = (p.likes || 0) + (p.comments || 0) * 2 + (p.reposts || 0) * 1.5;
    return within ? 1e9 + eng : eng;
  };
  scored.sort((a, b) => {
    switch (sort) {
      case 'recent': return (b.createdAt || 0) - (a.createdAt || 0);
      case 'oldest': return (a.createdAt || 0) - (b.createdAt || 0);
      case 'likes': return (b.likes || 0) - (a.likes || 0);
      case 'comments': return (b.comments || 0) - (a.comments || 0);
      case 'reposts': return (b.reposts || 0) - (a.reposts || 0);
      case 'views': return (b.views || 0) - (a.views || 0);
      case 'saves': return (b.saves || 0) - (a.saves || 0);
      case 'pop1h': return popInWindow(b, 3_600_000) - popInWindow(a, 3_600_000);
      case 'pop24h': return popInWindow(b, 86_400_000) - popInWindow(a, 86_400_000);
      case 'pop7d': return popInWindow(b, 7 * 86_400_000) - popInWindow(a, 7 * 86_400_000);
      case 'pop30d': return popInWindow(b, 30 * 86_400_000) - popInWindow(a, 30 * 86_400_000);
      case 'pop1y': return popInWindow(b, 365 * 86_400_000) - popInWindow(a, 365 * 86_400_000);
      case 'controversial': {
        const ratioA = (a.comments * 3) / Math.max(10, a.likes + 10);
        const ratioB = (b.comments * 3) / Math.max(10, b.likes + 10);
        return ratioB - ratioA;
      }
      case 'discussed': return (b.comments * 2 + b.reposts) - (a.comments * 2 + a.reposts);
      case 'growth': return (b.velocityScore || 0) - (a.velocityScore || 0);
      case 'growth_asc': return (a.velocityScore || 0) - (b.velocityScore || 0);
      case 'relevant':
      default: {
        const typeRank = (m?: string) => m === 'exact' ? 3 : m === 'literal' ? 2 : 1;
        const diff = typeRank(b.matchType) - typeRank(a.matchType);
        if (diff !== 0 && matchMode === 'hybrid') return diff;
        return (b.relevanceScore || 0) - (a.relevanceScore || 0);
      }
    }
  });

  // Author diversity pass (optional toggle)
  let ordered = scored;
  if (filters.diverseAuthors) {
    const out: NexusPost[] = [];
    const deferred: NexusPost[] = [];
    const seenAuthor = new Map<string, number>();
    for (const p of scored) {
      const key = p.authorHandle.toLowerCase();
      const cnt = seenAuthor.get(key) || 0;
      if (cnt < 2) {
        seenAuthor.set(key, cnt + 1);
        out.push(p);
      } else {
        deferred.push(p);
      }
    }
    ordered = [...out, ...deferred];
  }

  const countsByTab: Record<string, number> = {
    all: ordered.length,
    posts: ordered.filter(p => p.kind === 'post' || p.kind === 'thread' || p.kind === 'poll').length,
    images: ordered.filter(p => p.images && p.images.length > 0).length,
    videos: ordered.filter(p => Boolean(p.videoUrl)).length,
    articles: ordered.filter(p => p.kind === 'article').length,
    discussions: ordered.filter(p => p.kind === 'discussion' || p.comments >= 5).length
  };

  const relatedTerms = Array.from(coTerms.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([k]) => k);

  return { posts: ordered, countsByTab, relatedTerms };
}

// ---------- Transparent Algorithm Feed Ranker ----------
export function rankNexusFeed(
  pool: NexusPost[],
  config: NexusAlgorithmConfig,
  store: NexusStoreData
): NexusPost[] {
  const now = Date.now();
  const followedSet = new Set(store.followedHandles.map(h => h.replace(/^@/, '').toLowerCase()));
  const followedCommSet = new Set(store.followedCommunities.map(c => c.replace(/^\/?r\//i, '').toLowerCase()));
  const followedTopics = store.followedTopics.map(normText);
  const mutedHandles = new Set(store.mutedHandles.map(h => h.replace(/^@/, '').toLowerCase()));
  const mutedTopics = store.mutedTopics.map(normText);
  const hiddenSet = new Set(store.hiddenPostIds);
  const seenSet = new Set(store.seenPostIds);

  // Deduplicate exact same text/title
  const seenTextSig = new Set<string>();
  const filtered: NexusPost[] = [];

  const blockedHandles = new Set((store.blockedHandles || []).map(h => h.replace(/^@/, '').toLowerCase()));
  const affinityEntries = Object.entries(store.topicAffinity || {}).filter(([, v]) => v > 0);

  for (const p of pool) {
    if (p.scheduledAt && p.scheduledAt > now) continue;
    if (hiddenSet.has(p.id)) continue;
    if (mutedHandles.has(p.authorHandle.toLowerCase())) continue;
    if (blockedHandles.has(p.authorHandle.toLowerCase())) continue;
    const hay = normText(`${p.title || ''} ${p.text || ''} ${(p.hashtags || []).join(' ')}`);
    if (mutedTopics.some(mt => mt && hay.includes(mt))) continue;
    if (config.hideSeen && seenSet.has(p.id)) continue;

    const isFollowedAuthor = followedSet.has(p.authorHandle.toLowerCase());
    const isFollowedComm = p.community ? followedCommSet.has(p.community.toLowerCase()) : false;

    if (config.mode === 'following' && !isFollowedAuthor) continue;
    if (config.mode === 'communities' && !isFollowedComm && p.source !== 'reddit') continue;

    const sig = normText(`${p.title || ''} ${p.text || ''}`).replace(/\s+/g, ' ').slice(0, 90);
    if (sig.length > 25 && seenTextSig.has(sig)) continue;
    if (sig.length > 25) seenTextSig.add(sig);

    filtered.push(p);
  }

  // Chronological mode: pure newest-first, never filtered by popularity!
  if (config.mode === 'chronological' || config.disablePersonalization) {
    return filtered
      .map(p => ({
        ...p,
        whyShown: followedSet.has(p.authorHandle.toLowerCase())
          ? `Ordem cronológica · Seguindo @${p.authorHandle}`
          : 'Ordem cronológica pura (sem personalização)'
      }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  const scored = filtered.map(p => {
    const hay = normText(`${p.title || ''} ${p.text || ''} ${(p.hashtags || []).join(' ')} ${p.community || ''}`);
    const ageHours = Math.max(0.5, (now - (p.createdAt || now)) / 3_600_000);
    const recencyScore = Math.max(0, 100 - Math.log2(ageHours + 1) * 14);
    const engTotal = p.likes + p.comments * 2.5 + p.reposts * 1.8;
    const popScore = Math.min(100, Math.log10(engTotal + 1) * 22);
    const velocity = engTotal / Math.pow(ageHours + 2, 0.72);

    const isFollowedAuthor = followedSet.has(p.authorHandle.toLowerCase());
    const isFollowedComm = p.community ? followedCommSet.has(p.community.toLowerCase()) : false;
    const matchedTopics = followedTopics.filter(t => t && hay.includes(t));

    let interestScore = 20;
    const reasons: string[] = [];
    if (isFollowedAuthor) { interestScore += 45; reasons.push(`Você segue @${p.authorHandle}`); }
    if (isFollowedComm) { interestScore += 30; reasons.push(`Comunidade r/${p.community}`); }
    if (matchedTopics.length > 0) {
      interestScore += Math.min(35, matchedTopics.length * 18);
      reasons.push(`Assunto acompanhado: ${matchedTopics.slice(0, 2).join(', ')}`);
    }
    const matchedAffinity = affinityEntries.filter(([tok]) => tok && hay.includes(tok));
    if (matchedAffinity.length > 0) {
      interestScore += Math.min(30, matchedAffinity.reduce((acc, [, v]) => acc + Math.min(10, v), 0));
      if (reasons.length === 0) reasons.push(`Baseado no seu tempo de leitura: ${matchedAffinity[0][0]}`);
    }
    if (reasons.length === 0) {
      if (velocity > 15) reasons.push('Em rápido crescimento em várias fontes');
      else reasons.push('Descoberta transversal relacionada');
    }
    if (config.antiRepetition && seenSet.has(p.id)) {
      interestScore -= 40;
    }

    const qualityBonus = p.comments >= 5 ? Math.min(15, Math.log10(p.comments + 1) * 8) : 0;

    let finalScore = 0;
    if (config.mode === 'trending') {
      finalScore = velocity * 2 + popScore * 0.4 + recencyScore * 0.5;
    } else {
      finalScore =
        (recencyScore * (config.recencyWeight / 100)) +
        (popScore * (config.popularityWeight / 100)) +
        (interestScore * (config.interestsWeight / 100)) +
        qualityBonus;
    }

    return {
      post: {
        ...p,
        velocityScore: Math.round(velocity * 10) / 10,
        whyShown: reasons[0]
      },
      score: finalScore
    };
  });

  scored.sort((a, b) => b.score - a.score);

  // Enforce diversity cap (maxPerAuthor)
  const cap = Math.max(1, Math.min(10, config.maxPerAuthor || 3));
  const out: NexusPost[] = [];
  const overflow: NexusPost[] = [];
  const authorCounts = new Map<string, number>();

  for (const item of scored) {
    const key = item.post.authorHandle.toLowerCase();
    const cur = authorCounts.get(key) || 0;
    if (cur < cap) {
      authorCounts.set(key, cur + 1);
      out.push(item.post);
    } else {
      overflow.push(item.post);
    }
  }
  const diversified = [...out, ...overflow];

  // Interleave recommendations between followed posts if interleaveEvery is set
  const interleaveN = Math.max(0, Math.min(10, config.interleaveEvery || 0));
  if (config.mode === 'forYou' && interleaveN > 0 && followedSet.size > 0) {
    const fol = diversified.filter(p => followedSet.has(p.authorHandle.toLowerCase()));
    const rec = diversified.filter(p => !followedSet.has(p.authorHandle.toLowerCase()));
    if (fol.length > 0 && rec.length > 0) {
      const mixed: NexusPost[] = [];
      let fi = 0;
      let ri = 0;
      while (fi < fol.length || ri < rec.length) {
        for (let k = 0; k < interleaveN && fi < fol.length; k++) mixed.push(fol[fi++]);
        if (ri < rec.length) mixed.push(rec[ri++]);
      }
      return mixed;
    }
  }
  return diversified;
}

// ---------- Spell Suggestion (never silently modifies the query) ----------
function levenshtein(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

export function suggestSpellCorrection(query: string, posts: NexusPost[]): string {
  const tokens = normText(query).split(/\s+/).filter(t => t.length >= 4 && !t.includes(':'));
  if (tokens.length === 0) return '';
  const vocab = new Map<string, number>();
  for (const p of posts.slice(0, 600)) {
    const words = normText(`${p.title || ''} ${p.text || ''} ${(p.hashtags || []).join(' ')} ${p.community || ''}`).split(/[^a-z0-9]+/);
    for (const w of words) {
      if (w.length >= 4 && !STOPWORDS.has(w)) vocab.set(w, (vocab.get(w) || 0) + 1);
    }
  }
  let changed = false;
  const corrected = tokens.map(tok => {
    if ((vocab.get(tok) || 0) >= 2) return tok;
    let best = tok;
    let bestDist = 3;
    let bestFreq = 0;
    for (const [word, freq] of vocab.entries()) {
      if (freq < 2) continue;
      const d = levenshtein(tok, word);
      if (d > 0 && d <= 2 && (d < bestDist || (d === bestDist && freq > bestFreq))) {
        best = word;
        bestDist = d;
        bestFreq = freq;
      }
    }
    if (best !== tok) changed = true;
    return best;
  });
  return changed ? corrected.join(' ') : '';
}

// ---------- Radar of Events & Connected Topic Graph ----------
export function buildNexusRadar(
  posts: NexusPost[],
  opts?: { region?: string; period?: string; category?: string }
): NexusTopicNode[] {
  const now = Date.now();
  const periodMs: Record<string, number> = {
    '1h': 3_600_000,
    '24h': 86_400_000,
    '7d': 7 * 86_400_000,
    '30d': 30 * 86_400_000
  };
  const maxAge = opts?.period && periodMs[opts.period] ? periodMs[opts.period] : 0;
  const region = (opts?.region || 'global').toLowerCase();
  const category = normText(opts?.category || '');

  const filteredPosts = posts.filter(p => {
    if (p.scheduledAt && p.scheduledAt > now) return false;
    if (maxAge && (now - (p.createdAt || 0)) > maxAge) return false;
    if (region && region !== 'global') {
      const langMap: Record<string, string[]> = { br: ['pt'], pt: ['pt'], us: ['en'], es: ['es'] };
      const allowedLangs = langMap[region];
      const hayLoc = normText(`${p.location || ''} ${p.community || ''} ${p.text || ''}`);
      if (allowedLangs && p.language && p.language !== 'und' && !allowedLangs.includes(p.language)) {
        if (!hayLoc.includes(region)) return false;
      }
    }
    if (category && category !== 'todas' && category !== 'all') {
      const hay = normText(`${p.title || ''} ${p.text || ''} ${p.community || ''} ${(p.hashtags || []).join(' ')}`);
      if (!hay.includes(category)) return false;
    }
    return true;
  });
  const buckets = new Map<string, {
    topic: string;
    count: number;
    recentCount: number;
    olderCount: number;
    communities: Set<string>;
    sources: Set<NexusSource>;
    coOccurs: Map<string, number>;
    postIds: string[];
    totalEng: number;
    timeSlices: number[]; // 6 slices
  }>();

  for (const p of filteredPosts) {
    const rawText = `${p.title || ''} ${p.text || ''}`;
    const tags = new Set<string>(p.hashtags || []);
    for (const tok of normText(rawText).split(/[^a-z0-9_]+/)) {
      if (tok.length >= 4 && !STOPWORDS.has(tok) && !/^\d+$/.test(tok)) {
        tags.add(tok);
      }
    }
    const chosen = Array.from(tags).slice(0, 6);
    const ageHours = Math.max(0.5, (now - (p.createdAt || now)) / 3_600_000);
    const sliceIdx = ageHours < 2 ? 5 : ageHours < 6 ? 4 : ageHours < 24 ? 3 : ageHours < 72 ? 2 : ageHours < 168 ? 1 : 0;

    for (const tok of chosen) {
      let b = buckets.get(tok);
      if (!b) {
        b = {
          topic: tok,
          count: 0,
          recentCount: 0,
          olderCount: 0,
          communities: new Set(),
          sources: new Set(),
          coOccurs: new Map(),
          postIds: [],
          totalEng: 0,
          timeSlices: [0, 0, 0, 0, 0, 0]
        };
        buckets.set(tok, b);
      }
      b.count++;
      if (ageHours < 12) b.recentCount++;
      else b.olderCount++;
      if (p.community) b.communities.add(`r/${p.community}`);
      b.sources.add(p.source);
      if (b.postIds.length < 8) b.postIds.push(p.id);
      b.totalEng += p.likes + p.comments * 2 + p.reposts;
      b.timeSlices[sliceIdx]++;

      for (const other of chosen) {
        if (other !== tok) b.coOccurs.set(other, (b.coOccurs.get(other) || 0) + 1);
      }
    }
  }

  const sliceLabels = ['+7d', '3-7d', '1-3d', '24h', '6h', '2h'];
  return Array.from(buckets.values())
    .filter(b => b.count >= 2 && (b.sources.size >= 1))
    .map(b => {
      const velocity = Math.round(((b.recentCount * 2.5 + Math.log10(b.totalEng + 1) * 3) * (b.communities.size > 1 ? 1.4 : 1) * (b.sources.size > 1 ? 1.35 : 1)) * 10) / 10;
      let status: NexusTopicNode['status'] = 'rising';
      if (b.olderCount === 0 && b.recentCount >= 2) status = 'new';
      else if (b.recentCount > b.olderCount * 1.4) status = 'rising';
      else if (b.timeSlices[0] > 0 && b.timeSlices[5] > 0 && b.timeSlices[2] === 0) status = 'resurgent';
      else if (b.recentCount >= 3 && b.olderCount >= 3) status = 'peak';
      else status = 'cooling';

      return {
        topic: b.topic,
        count: b.count,
        communities: Array.from(b.communities).slice(0, 6),
        sources: Array.from(b.sources),
        velocity,
        status,
        relatedTopics: Array.from(b.coOccurs.entries()).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k]) => k),
        samplePostIds: b.postIds,
        timelineBuckets: sliceLabels.map((label, i) => ({
          label,
          count: b.timeSlices[i],
          avgSentiment: 0.5
        }))
      };
    })
    .sort((a, b) => b.velocity - a.velocity)
    .slice(0, 28);
}

// ---------- Saved Search Alert Checker ----------
function checkSavedSearchAlerts(newPosts: NexusPost[]) {
  const store = loadNexusStore();
  if (!store.savedSearches.length) return;
  for (const s of store.savedSearches) {
    if (!s.alertEnabled) continue;
    const parsed = parseNexusQuery(s.query);
    const { posts } = filterAndRankNexusPosts(newPosts, { ...s.filters, q: s.query }, parsed, store.followedHandles);
    if (posts.length > 0) {
      const notifId = `alert:${s.id}:${new Date().toISOString().slice(0, 13)}`;
      const existing = store.notifications.find(n => n.id === notifId);
      if (existing) {
        existing.count = (existing.count || 1) + posts.length;
        existing.body = `${existing.count} nova(s) publicação(ões) para "${s.name || s.query}".`;
        existing.at = Date.now();
        existing.read = false;
      } else {
        store.notifications.unshift({
          id: notifId,
          category: 'alert',
          title: `Alerta de busca: ${s.name || s.query}`,
          body: `${posts.length} nova(s) publicação(ões) correspondente(s).`,
          at: Date.now(),
          read: false,
          groupKey: `alert:${s.id}`,
          count: posts.length,
          targetPostId: posts[0].id
        });
      }
      s.lastCount = (s.lastCount || 0) + posts.length;
      s.lastRunAt = Date.now();
    }
  }
}

// ---------- Investigative Search Interpreter (Gemini + Deterministic Fallback) ----------
export async function interpretInvestigativeQuery(
  prompt: string,
  gemini: GoogleGenAI | null
): Promise<{
  engine: 'gemini' | 'heuristic';
  explanation: string;
  query: string;
  filters: Partial<NexusSearchFilters>;
  semanticTerms: string[];
}> {
  const p = String(prompt || '').trim();
  const heuristic = () => {
    const low = normText(p);
    const filters: Partial<NexusSearchFilters> = { matchMode: 'hybrid', sort: 'relevant' };
    const semanticTerms: string[] = [];
    const now = new Date();

    const likesM = low.match(/(?:pelo menos|minimo|acima de|mais de|at least|>=?)\s*(\d+)\s*(?:curtidas|likes|votos|upvotes)/);
    if (likesM) filters.minLikes = parseInt(likesM[1], 10);
    const commM = low.match(/(?:pelo menos|mais de|minimo)\s*(\d+)\s*(?:comentarios|respostas|comments)/);
    if (commM) filters.minComments = parseInt(commM[1], 10);

    if (/ultimos?\s*6\s*meses|seis meses|last 6 months/.test(low)) {
      const d = new Date(now.getTime() - 180 * 86_400_000);
      filters.datePreset = 'custom';
      filters.after = d.toISOString().slice(0, 10);
    } else if (/ultimo ano|last year/.test(low)) {
      filters.datePreset = '1y';
    } else if (/ultimo mes|30 dias|last month/.test(low)) {
      filters.datePreset = '30d';
    } else if (/ultima semana|7 dias|last week/.test(low)) {
      filters.datePreset = '7d';
    } else if (/hoje|24 horas|last 24/.test(low)) {
      filters.datePreset = '24h';
    }

    if (/video|videos/.test(low)) filters.mediaType = 'videos';
    else if (/imagem|imagens|fotos?/.test(low)) filters.mediaType = 'images';
    else if (/artigo|artigos|link|fonte/.test(low)) filters.mediaType = 'articles';

    if (/contrari|critica|debate|polemic|discussoes|argumentos/.test(low)) {
      filters.sort = 'controversial';
      filters.activeDiscussions = true;
      semanticTerms.push('crítica', 'teoria', 'debate');
    } else if (/recente|novo|ultim/.test(low)) {
      filters.sort = 'recent';
    } else if (/curtid|popular|principai/.test(low)) {
      filters.sort = 'likes';
    }

    const fromM = p.match(/(?:de|por|from)\s+@?([A-Za-z0-9_]{3,25})/i);
    if (fromM && !['ultimos', 'pelo', 'menos', 'sobre', 'nos', 'mais'].includes(fromM[1].toLowerCase())) {
      filters.author = fromM[1];
    }

    // Strip meta-instruction words to isolate core subject
    const core = p
      .replace(/encontre|procure|busque|mostre|quero|as principais|os principais|discussoes|discussões|publicacoes|publicações|comentarios|comentários|sobre|incluindo|publicadas|nos ultimos|nos últimos|seis meses|com pelo menos|\d+\s*(curtidas|likes|comentarios|comentários)|e que apresentem|argumentos contrarios|argumentos contrários/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      engine: 'heuristic' as const,
      explanation: `Filtros extraídos automaticamente da sua solicitação (${[
        filters.after ? `após ${filters.after}` : '',
        filters.datePreset && filters.datePreset !== 'custom' ? `período ${filters.datePreset}` : '',
        filters.minLikes ? `≥ ${filters.minLikes} curtidas` : '',
        filters.mediaType ? `mídia ${filters.mediaType}` : '',
        filters.sort ? `ordem ${filters.sort}` : ''
      ].filter(Boolean).join(', ') || 'relevância híbrida'}).`,
      query: core || p,
      filters,
      semanticTerms
    };
  };

  if (!gemini) return heuristic();

  try {
    const interaction: any = await Promise.race([
      gemini.interactions.create({
        model: 'gemini-3.5-flash-lite',
        store: false,
        system_instruction: 'Você interpreta pedidos de pesquisa investigativa em português/inglês e converte APENAS em filtros estruturados de busca (nunca invente posts, comentários ou métricas). Hoje é ' + new Date().toISOString().slice(0, 10) + '.',
        input: p,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            explanation: { type: 'string' },
            query: { type: 'string' },
            after: { type: 'string' },
            before: { type: 'string' },
            minLikes: { type: 'integer' },
            minComments: { type: 'integer' },
            author: { type: 'string' },
            community: { type: 'string' },
            mediaType: { type: 'string', enum: ['all', 'images', 'videos', 'links', 'articles', 'text', 'polls'] },
            sort: { type: 'string', enum: ['relevant', 'recent', 'oldest', 'likes', 'comments', 'controversial', 'discussed', 'growth'] },
            activeDiscussions: { type: 'boolean' },
            semanticTerms: { type: 'array', items: { type: 'string' } }
          },
            required: ['explanation', 'query', 'sort']
          }
        }
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Gemini interpret timeout')), 12000))
    ]);
    const outText = interaction?.outputs?.[0]?.text || interaction?.output_text || '';
    const parsed = JSON.parse(outText);
    const filters: Partial<NexusSearchFilters> = {
      matchMode: 'hybrid',
      sort: parsed.sort || 'relevant',
      mediaType: parsed.mediaType || 'all',
      activeDiscussions: Boolean(parsed.activeDiscussions)
    };
    if (parsed.after && /^\d{4}-\d{2}-\d{2}$/.test(parsed.after)) {
      filters.datePreset = 'custom';
      filters.after = parsed.after;
    }
    if (parsed.before && /^\d{4}-\d{2}-\d{2}$/.test(parsed.before)) {
      filters.datePreset = 'custom';
      filters.before = parsed.before;
    }
    if (typeof parsed.minLikes === 'number' && parsed.minLikes > 0) filters.minLikes = parsed.minLikes;
    if (typeof parsed.minComments === 'number' && parsed.minComments > 0) filters.minComments = parsed.minComments;
    if (parsed.author) filters.author = String(parsed.author).replace(/^@/, '');
    if (parsed.community) filters.community = String(parsed.community).replace(/^\/?r\//i, '');
    return {
      engine: 'gemini',
      explanation: parsed.explanation || 'Pesquisa interpretada pela IA.',
      query: parsed.query || p,
      filters,
      semanticTerms: Array.isArray(parsed.semanticTerms) ? parsed.semanticTerms.slice(0, 8) : []
    };
  } catch (err) {
    console.warn('[Nexus] Gemini interpret fallback:', (err as any)?.message || err);
    return heuristic();
  }
}

// ---------- Discussion Intelligence (Clusters, Arguments, Unanswered Questions, Duplicates, Summary) ----------
export async function analyzeNexusDiscussion(
  postTitle: string,
  comments: NexusComment[],
  gemini: GoogleGenAI | null
): Promise<NexusDiscussionAnalysis> {
  const safeComments = comments.slice(0, 120);

  const runHeuristic = (): NexusDiscussionAnalysis => {
    const topicRules: Array<{ topic: string; keys: string[] }> = [
      { topic: 'História & Roteiro', keys: ['historia', 'story', 'roteiro', 'plot', 'script', 'ending', 'final', 'canon'] },
      { topic: 'Personagens & Elenco', keys: ['personagem', 'character', 'actor', 'ator', 'doom', 'rogers', 'tony', 'stark', 'cast'] },
      { topic: 'Efeitos Visuais & Técnico', keys: ['cgi', 'vfx', 'efeito', 'visual', 'fps', 'qualidade', 'som', 'audio', 'bug', 'video'] },
      { topic: 'Teorias & Especulação', keys: ['teoria', 'theory', 'acho', 'talvez', 'leak', 'rumor', 'trailer', 'multiverso'] },
      { topic: 'Críticas & Opiniões', keys: ['ruim', 'horrivel', 'decepcion', 'bad', 'worst', 'hate', 'overrated', 'problema', 'discordo'] },
      { topic: 'Elogios & Apoio', keys: ['otimo', 'bom', 'incrivel', 'amo', 'good', 'great', 'amazing', 'love', 'concordo', 'perfeito'] },
      { topic: 'Bilheteria, Preço & Números', keys: ['bilheteria', 'box office', 'preco', 'price', 'dinheiro', 'milhao', 'billion', 'dolar', 'venda'] },
      { topic: 'Fontes & Links', keys: ['http', 'fonte', 'source', 'link', 'artigo', 'oficial', 'noticia'] }
    ];

    const clustersMap = new Map<string, { commentIds: string[]; highlight: string }>();
    const args: NexusDiscussionAnalysis['arguments'] = [];
    const unanswered: NexusDiscussionAnalysis['unansweredQuestions'] = [];
    const dupMap = new Map<string, { sample: string; ids: string[] }>();

    for (const c of safeComments) {
      const n = normText(c.body);
      let matchedTopic = false;
      for (const rule of topicRules) {
        if (rule.keys.some(k => n.includes(k))) {
          matchedTopic = true;
          const cur = clustersMap.get(rule.topic) || { commentIds: [], highlight: c.body.slice(0, 120) };
          cur.commentIds.push(c.id);
          clustersMap.set(rule.topic, cur);
        }
      }
      if (!matchedTopic) {
        const cur = clustersMap.get('Discussão Geral') || { commentIds: [], highlight: c.body.slice(0, 120) };
        cur.commentIds.push(c.id);
        clustersMap.set('Discussão Geral', cur);
      }

      if (c.body.includes('?') && (c.repliesCount || 0) === 0 && unanswered.length < 8) {
        unanswered.push({ question: c.body.slice(0, 180), commentId: c.id });
      }
      if (args.length < 9) {
        if (/discordo|nao acho|mas |por[eé]m|contr|disagree|wrong|problem/.test(n)) {
          args.push({ stance: 'contra', claim: c.body.slice(0, 160), commentId: c.id });
        } else if (/concordo|verdade|exato|agree|great|true|amazing|melhor/.test(n)) {
          args.push({ stance: 'favor', claim: c.body.slice(0, 160), commentId: c.id });
        } else if (c.body.length >= 120) {
          args.push({ stance: 'complementar', claim: c.body.slice(0, 160), commentId: c.id });
        }
      }

      const sig = n.replace(/[^a-z0-9 ]/g, '').trim().slice(0, 48);
      if (sig.length >= 18) {
        const d = dupMap.get(sig) || { sample: c.body.slice(0, 100), ids: [] };
        d.ids.push(c.id);
        dupMap.set(sig, d);
      }
    }

    const clusters = Array.from(clustersMap.entries())
      .map(([topic, v]) => ({ topic, count: v.commentIds.length, commentIds: v.commentIds, highlight: v.highlight }))
      .sort((a, b) => b.count - a.count);

    const duplicateGroups = Array.from(dupMap.values())
      .filter(d => d.ids.length >= 2)
      .slice(0, 6)
      .map(d => ({ textSample: d.sample, count: d.ids.length, commentIds: d.ids }));

    return {
      engine: 'heuristic',
      summary: safeComments.length > 0
        ? `Análise de ${safeComments.length} comentário(s) reais organizados em ${clusters.length} tópico(s). ${unanswered.length} pergunta(s) ainda sem resposta direta.`
        : 'Ainda não há comentários suficientes para resumir.',
      clusters,
      arguments: args,
      unansweredQuestions: unanswered,
      duplicateGroups
    };
  };

  if (!gemini || safeComments.length < 3) return runHeuristic();

  try {
    const compactInput = `Título: ${postTitle}\n\nComentários reais (use APENAS os IDs fornecidos, nunca invente):\n` +
      safeComments.slice(0, 60).map(c => `[ID:${c.id}] @${c.author} (score:${c.score}): ${c.body.replace(/\s+/g, ' ').slice(0, 260)}`).join('\n');

    const interaction: any = await Promise.race([
      gemini.interactions.create({
        model: 'gemini-3.5-flash-lite',
        store: false,
        system_instruction: 'Organize a discussão real em tópicos navegáveis, argumentos principais (favor/contra/complementar), perguntas sem resposta e um resumo objetivo em português. NUNCA invente comentários ou IDs; cite exclusivamente IDs fornecidos.',
        input: compactInput,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            clusters: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  topic: { type: 'string' },
                  commentIds: { type: 'array', items: { type: 'string' } },
                  highlight: { type: 'string' }
                },
                required: ['topic', 'commentIds']
              }
            },
            arguments: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  stance: { type: 'string', enum: ['favor', 'contra', 'complementar'] },
                  claim: { type: 'string' },
                  commentId: { type: 'string' }
                },
                required: ['stance', 'claim', 'commentId']
              }
            },
            unansweredQuestions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  commentId: { type: 'string' }
                },
                required: ['question', 'commentId']
              }
            }
          },
          required: ['summary', 'clusters']
        }
      }
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Gemini discussion timeout')), 15000))
    ]);
    const outText = interaction?.outputs?.[0]?.text || interaction?.output_text || '';
    const parsed = JSON.parse(outText);
    const validIds = new Set(safeComments.map(c => c.id));
    const fallback = runHeuristic();
    return {
      engine: 'gemini',
      summary: parsed.summary || fallback.summary,
      clusters: (parsed.clusters || []).map((cl: any) => {
        const ids = (cl.commentIds || []).filter((id: string) => validIds.has(id));
        return { topic: cl.topic, count: ids.length, commentIds: ids, highlight: cl.highlight || '' };
      }).filter((cl: any) => cl.count > 0),
      arguments: (parsed.arguments || []).filter((a: any) => validIds.has(a.commentId)).slice(0, 12),
      unansweredQuestions: (parsed.unansweredQuestions || []).filter((q: any) => validIds.has(q.commentId)).slice(0, 8),
      duplicateGroups: fallback.duplicateGroups
    };
  } catch (err) {
    console.warn('[Nexus] Gemini discussion analyze fallback:', (err as any)?.message || err);
    return runHeuristic();
  }
}

export async function translateNexusText(
  text: string,
  targetLang: string,
  gemini: GoogleGenAI | null
): Promise<{ translated: string; engine: 'gemini' | 'unavailable'; error?: string }> {
  if (!gemini) {
    return { translated: text, engine: 'unavailable', error: 'Tradução via Gemini indisponível (chave API ausente).' };
  }
  try {
    const interaction: any = await Promise.race([
      gemini.interactions.create({
        model: 'gemini-3.5-flash-lite',
        store: false,
        system_instruction: `Traduza fielmente o texto abaixo para ${targetLang || 'pt-BR'} sem alterar a intenção, tom ou informações. Retorne apenas a tradução.`,
        input: String(text || '').slice(0, 4000)
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Gemini translate timeout')), 12000))
    ]);
    const outText = interaction?.outputs?.[0]?.text || interaction?.output_text || '';
    if (!outText) return { translated: text, engine: 'unavailable', error: 'Sem resposta de tradução.' };
    return { translated: outText.trim(), engine: 'gemini' };
  } catch (err: any) {
    return { translated: text, engine: 'unavailable', error: err?.message || 'Erro ao traduzir.' };
  }
}
