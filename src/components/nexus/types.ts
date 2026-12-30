export type NexusSource = 'x' | 'reddit' | 'youtube' | 'nexus';
export type NexusPostKind = 'post' | 'article' | 'video' | 'image' | 'poll' | 'thread' | 'discussion';

export interface NexusPollOption {
  id: string;
  label: string;
  votes: number;
}

export interface NexusEditEntry {
  editedAt: number;
  previousText: string;
  reason?: string;
}

export interface NexusPost {
  id: string;
  source: NexusSource;
  kind: NexusPostKind;
  title?: string;
  text: string;
  author: string;
  authorHandle: string;
  authorAvatar?: string;
  authorVerified?: boolean;
  community?: string;
  url: string;
  createdAt: number;
  dateLabel?: string;
  language?: string;
  location?: string;
  domain?: string;
  hashtags?: string[];
  mentions?: string[];
  images?: string[];
  altTexts?: string[];
  videoUrl?: string;
  videoThumb?: string;
  videoCaptions?: string;
  isHls?: boolean;
  links?: string[];
  poll?: { question: string; options: NexusPollOption[]; totalVotes: number; endsAt?: number; votedBy?: string[] };
  threadParts?: string[];
  likes: number;
  comments: number;
  reposts: number;
  views: number;
  saves?: number;
  downvotes?: number;
  isReply?: boolean;
  parentPostId?: string;
  parentPostTitle?: string;
  isRepost?: boolean;
  repostedBy?: string;
  quotePostId?: string;
  quotePostSnapshot?: { authorHandle: string; text: string; url: string };
  isPinned?: boolean;
  isLocked?: boolean;
  isSpoiler?: boolean;
  isSensitive?: boolean;
  hideMetrics?: boolean;
  scheduledAt?: number;
  replyPermission?: 'everyone' | 'followers' | 'mentioned' | 'closed';
  editHistory?: NexusEditEntry[];
  updatedAt?: number;
  relatedIds?: string[];
  updates?: Array<{ at: number; text: string; type: 'author' | 'correction' | 'context' }>;
  matchType?: 'exact' | 'literal' | 'semantic';
  relevanceScore?: number;
  whyShown?: string;
  velocityScore?: number;
}

export interface NexusComment {
  id: string;
  postId: string;
  postUrl?: string;
  postTitle?: string;
  community?: string;
  parentId?: string | null;
  author: string;
  authorHandle?: string;
  authorAvatar?: string;
  authorRole?: 'op' | 'mod' | 'official' | 'user';
  body: string;
  createdAt: number;
  age?: string;
  upvotes: number;
  downvotes: number;
  score: number;
  depth: number;
  isPinned?: boolean;
  isEdited?: boolean;
  url?: string;
  repliesCount?: number;
  quotedText?: string;
}

export interface NexusCommunity {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  visibility: 'public' | 'private' | 'restricted' | 'invite';
  membersCount: number;
  rules: string[];
  tags: string[];
  relatedSlugs: string[];
  isCustom?: boolean;
  iconUrl?: string;
  bannerUrl?: string;
  source?: NexusSource;
  joined?: boolean;
  pinnedPostIds?: string[];
  blindVoting?: boolean;
  contestMode?: boolean;
  autoModWords?: string[];
  joinRequests?: Array<{ id: string; handle: string; note?: string; at: number }>;
  bannedHandles?: string[];
  suspendedHandles?: string[];
  warnings?: Array<{ handle: string; reason: string; at: number }>;
  appeals?: Array<{ id: string; handle: string; targetId: string; text: string; status: 'open' | 'approved' | 'rejected'; at: number }>;
  modLog?: Array<{ at: number; actor: string; action: string; target: string; reason: string }>;
  reports?: Array<{ id: string; targetId: string; targetText: string; reason: string; status: 'open' | 'resolved' | 'dismissed'; at: number }>;
}

export interface NexusSavedSearch {
  id: string;
  name: string;
  query: string;
  filters: NexusSearchFilters;
  alertEnabled: boolean;
  alertFrequency: 'realtime' | 'daily' | 'weekly';
  createdAt: number;
  lastRunAt?: number;
  lastCount?: number;
}

export interface NexusNotification {
  id: string;
  category: 'reply' | 'mention' | 'like' | 'repost' | 'follow' | 'community' | 'alert' | 'update';
  title: string;
  body: string;
  at: number;
  read: boolean;
  targetUrl?: string;
  targetPostId?: string;
  groupKey?: string;
  count?: number;
}

export interface NexusSearchFilters {
  q: string;
  tab?: 'all' | 'posts' | 'comments' | 'people' | 'communities' | 'images' | 'videos' | 'articles' | 'discussions';
  sort?:
    | 'relevant'
    | 'recent'
    | 'oldest'
    | 'likes'
    | 'comments'
    | 'reposts'
    | 'views'
    | 'saves'
    | 'pop1h'
    | 'pop24h'
    | 'pop7d'
    | 'pop30d'
    | 'pop1y'
    | 'controversial'
    | 'discussed'
    | 'growth'
    | 'growth_asc';
  matchMode?: 'hybrid' | 'literal' | 'exact' | 'semantic';
  sources?: NexusSource[];
  datePreset?: 'all' | '1h' | '24h' | '7d' | '30d' | '1y' | 'custom';
  after?: string;
  before?: string;
  author?: string;
  excludeAuthor?: string;
  community?: string;
  excludeCommunity?: string;
  lang?: string;
  location?: string;
  domain?: string;
  hashtag?: string;
  mention?: string;
  exactPhrase?: string;
  anyWords?: string;
  allWords?: string;
  excludeWords?: string;
  minLikes?: number;
  maxLikes?: number;
  minComments?: number;
  maxComments?: number;
  minReposts?: number;
  minViews?: number;
  minSaves?: number;
  mediaType?: 'all' | 'images' | 'videos' | 'links' | 'text' | 'polls' | 'articles';
  hasReplies?: 'all' | 'yes' | 'no';
  onlyOriginal?: boolean;
  excludeReposts?: boolean;
  excludeReplies?: boolean;
  onlyFollowed?: boolean;
  onlyUnfollowed?: boolean;
  withUpdates?: boolean;
  activeDiscussions?: boolean;
  diverseAuthors?: boolean;
  includeScheduled?: boolean;
}

export interface NexusAlgorithmConfig {
  mode: 'forYou' | 'following' | 'communities' | 'chronological' | 'trending';
  recencyWeight: number;       // 0-100
  popularityWeight: number;    // 0-100
  interestsWeight: number;     // 0-100
  diversityWeight: number;     // 0-100
  antiRepetition: boolean;
  maxPerAuthor: number;        // 1-10
  interleaveEvery?: number;    // 1-10 followed posts per recommendation
  discoveryMix: number;        // 0-50%
  disablePersonalization: boolean;
  hideSeen: boolean;
  minDiscussionQuality: number;// 0-100
}

export interface NexusAIToggles {
  translation: boolean;
  discussionSummary: boolean;
  semanticSearch: boolean;
  investigativeParser: boolean;
  argumentAnalysis: boolean;
  spamDetection: boolean;
}

export interface NexusNotifPrefs {
  inAppEnabled: boolean;
  pushEnabled: boolean;
  categories: Record<'like' | 'comment' | 'reply' | 'mention' | 'repost' | 'follow' | 'community' | 'alert' | 'update', boolean>;
}

export interface NexusUserProfile {
  handle: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  bannerUrl: string;
  website: string;
  isPrivate: boolean;
  verified?: boolean;
  followerRequests: Array<{ handle: string; at: number }>;
}

export interface NexusPrefs {
  defaultFeed: NexusAlgorithmConfig['mode'];
  defaultSort: NonNullable<NexusSearchFilters['sort']>;
  reduceMotion: boolean;
  autoplayVideos: boolean;
  playbackRate: number;
  aiToggles: NexusAIToggles;
  notifPrefs: NexusNotifPrefs;
}

export interface NexusTopicNode {
  topic: string;
  count: number;
  communities: string[];
  sources: NexusSource[];
  velocity: number;
  status: 'new' | 'rising' | 'peak' | 'cooling' | 'resurgent';
  relatedTopics: string[];
  samplePostIds: string[];
  timelineBuckets: Array<{ label: string; count: number; avgSentiment: number }>;
}

export interface NexusDiscussionAnalysis {
  engine: 'gemini' | 'heuristic';
  summary: string;
  clusters: Array<{ topic: string; count: number; commentIds: string[]; highlight: string }>;
  arguments: Array<{ stance: 'favor' | 'contra' | 'complementar'; claim: string; commentId: string }>;
  unansweredQuestions: Array<{ question: string; commentId: string }>;
  duplicateGroups: Array<{ textSample: string; count: number; commentIds: string[] }>;
}
