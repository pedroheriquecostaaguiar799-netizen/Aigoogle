import fs from 'fs';
import path from 'path';

export type BehaviorPlatform = 'youtube' | 'x' | 'reddit' | 'nexus';
export type BehaviorAction =
  | 'search'
  | 'open'
  | 'watch'
  | 'like'
  | 'upvote'
  | 'save'
  | 'follow'
  | 'subscribe'
  | 'dislike'
  | 'downvote'
  | 'skip'
  | 'hide'
  | 'not_interested'
  | 'dwell';

export interface BehaviorEventInput {
  platform: BehaviorPlatform;
  action: BehaviorAction;
  itemId?: string;
  title?: string;
  text?: string;
  creator?: string;
  community?: string;
  query?: string;
  dwellSeconds?: number;
}

export interface BehaviorProfileStore {
  updatedAt: number;
  topics: Record<string, number>;
  ytChannels: Record<string, number>;
  xHandles: Record<string, number>;
  redditSubs: Record<string, number>;
  recentSearches: Array<{ platform: BehaviorPlatform; q: string; ts: number }>;
  hiddenIds: string[];
  eventCount: number;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'omni_behavior.json');

const STOP_WORDS = new Set([
  'para', 'como', 'mais', 'isso', 'este', 'esta', 'esse', 'essa', 'sobre', 'entre',
  'onde', 'qual', 'quais', 'quando', 'porque', 'porqu', 'pelo', 'pela', 'pelos', 'pelas',
  'com', 'sem', 'dos', 'das', 'nos', 'nas', 'num', 'numa', 'uma', 'uns', 'umas', 'que',
  'nao', 'não', 'sim', 'muito', 'muita', 'tudo', 'nada', 'todo', 'toda', 'aqui', 'agora',
  'hoje', 'ontem', 'amanha', 'video', 'vídeo', 'videos', 'canal', 'post', 'posts', 'thread',
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'you', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'what', 'when', 'where', 'how', 'why', 'who', 'will',
  'just', 'like', 'new', 'official', 'trailer', 'full', 'part', 'live', 'watch', 'breaking'
]);

const ACTION_WEIGHTS: Record<BehaviorAction, number> = {
  search: 3.0,
  open: 2.2,
  watch: 2.8,
  like: 4.5,
  upvote: 4.0,
  save: 5.5,
  follow: 8.5,
  subscribe: 8.5,
  dwell: 1.5,
  skip: -2.0,
  dislike: -5.5,
  downvote: -4.5,
  hide: -6.5,
  not_interested: -7.5
};

function createEmptyStore(): BehaviorProfileStore {
  return {
    updatedAt: Date.now(),
    topics: {},
    ytChannels: {},
    xHandles: {},
    redditSubs: {},
    recentSearches: [],
    hiddenIds: [],
    eventCount: 0
  };
}

let cachedStore: BehaviorProfileStore | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function norm(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function extractBehaviorTokens(raw: string): string[] {
  const cleaned = norm(raw).replace(/https?:\/\/\S+/g, ' ').replace(/[^a-z0-9_#@\s]/g, ' ');
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of cleaned.split(/\s+/)) {
    const tok = part.replace(/^[#@]+/, '').trim();
    if (tok.length < 3 || tok.length > 28) continue;
    if (/^\d+$/.test(tok)) continue;
    if (STOP_WORDS.has(tok)) continue;
    if (!seen.has(tok)) {
      seen.add(tok);
      out.push(tok);
    }
    if (out.length >= 10) break;
  }
  return out;
}

export function loadBehaviorStore(): BehaviorProfileStore {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        cachedStore = {
          updatedAt: Number(parsed.updatedAt || Date.now()),
          topics: parsed.topics && typeof parsed.topics === 'object' ? parsed.topics : {},
          ytChannels: parsed.ytChannels && typeof parsed.ytChannels === 'object' ? parsed.ytChannels : {},
          xHandles: parsed.xHandles && typeof parsed.xHandles === 'object' ? parsed.xHandles : {},
          redditSubs: parsed.redditSubs && typeof parsed.redditSubs === 'object' ? parsed.redditSubs : {},
          recentSearches: Array.isArray(parsed.recentSearches) ? parsed.recentSearches.slice(0, 60) : [],
          hiddenIds: Array.isArray(parsed.hiddenIds) ? parsed.hiddenIds.slice(0, 600) : [],
          eventCount: Number(parsed.eventCount || 0)
        };
        return cachedStore;
      }
    }
  } catch {}
  cachedStore = createEmptyStore();
  return cachedStore;
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    try {
      if (!cachedStore) return;
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STORE_PATH, JSON.stringify(cachedStore, null, 2), 'utf8');
    } catch {}
  }, 500);
}

function bumpMap(map: Record<string, number>, key: string, delta: number, maxEntries = 200) {
  const k = key.trim();
  if (!k) return;
  const next = (Number(map[k] || 0) + delta);
  if (Math.abs(next) < 0.05) {
    delete map[k];
  } else {
    map[k] = Math.max(-40, Math.min(120, Math.round(next * 100) / 100));
  }
  const keys = Object.keys(map);
  if (keys.length > maxEntries) {
    keys.sort((a, b) => Math.abs(map[a]) - Math.abs(map[b]));
    for (let i = 0; i < keys.length - maxEntries; i++) {
      delete map[keys[i]];
    }
  }
}

export function recordBehaviorEvent(ev: BehaviorEventInput): BehaviorProfileStore {
  const store = loadBehaviorStore();
  let weight = ACTION_WEIGHTS[ev.action] ?? 0;
  if (ev.action === 'dwell' && ev.dwellSeconds) {
    weight = Math.min(6, Math.max(0.5, ev.dwellSeconds / 15));
  }

  // Extract topic tokens from title/text/query
  const textBlob = [ev.query || '', ev.title || '', (ev.text || '').slice(0, 220)].join(' ').trim();
  const tokens = extractBehaviorTokens(textBlob);
  const perTokenWeight = ev.action === 'search' ? weight : weight * 0.55;
  for (const tok of tokens) {
    bumpMap(store.topics, tok, perTokenWeight, 240);
  }

  if (ev.query && ev.query.trim().length >= 2) {
    const qClean = ev.query.trim().slice(0, 120);
    store.recentSearches = [
      { platform: ev.platform, q: qClean, ts: Date.now() },
      ...store.recentSearches.filter(s => !(s.platform === ev.platform && s.q.toLowerCase() === qClean.toLowerCase()))
    ].slice(0, 60);
  }

  if (ev.creator && ev.creator.trim()) {
    const cRaw = ev.creator.trim();
    if (ev.platform === 'x') {
      const h = cRaw.replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '');
      if (h.length >= 2) bumpMap(store.xHandles, h, weight, 160);
    } else if (ev.platform === 'youtube') {
      bumpMap(store.ytChannels, cRaw.slice(0, 80), weight, 140);
    }
  }

  if (ev.community && ev.community.trim()) {
    const sub = ev.community.trim().replace(/^\/?r\//i, '').replace(/[^A-Za-z0-9_]/g, '');
    if (sub.length >= 2) bumpMap(store.redditSubs, sub, weight, 140);
  }

  if ((ev.action === 'hide' || ev.action === 'not_interested') && ev.itemId) {
    if (!store.hiddenIds.includes(ev.itemId)) {
      store.hiddenIds = [ev.itemId, ...store.hiddenIds].slice(0, 600);
    }
  }

  store.eventCount += 1;
  store.updatedAt = Date.now();
  scheduleFlush();
  return store;
}

export function resetBehaviorStore(): BehaviorProfileStore {
  cachedStore = createEmptyStore();
  scheduleFlush();
  return cachedStore;
}

export function getBehaviorSummary() {
  const store = loadBehaviorStore();
  const topEntries = (map: Record<string, number>, minScore = 0.5, limit = 16) =>
    Object.entries(map)
      .filter(([, score]) => score >= minScore)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([name, score]) => ({ name, score }));

  const negativeTopics = Object.entries(store.topics)
    .filter(([, score]) => score <= -2)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 20)
    .map(([name, score]) => ({ name, score }));

  return {
    eventCount: store.eventCount,
    updatedAt: store.updatedAt,
    topTopics: topEntries(store.topics, 0.5, 20),
    negativeTopics,
    topYtChannels: topEntries(store.ytChannels, 1, 14),
    topXHandles: topEntries(store.xHandles, 1, 18),
    topRedditSubs: topEntries(store.redditSubs, 1, 16),
    recentSearches: store.recentSearches.slice(0, 20),
    hiddenCount: store.hiddenIds.length
  };
}

export function scoreItemByBehavior(item: {
  id?: string;
  platform: BehaviorPlatform;
  title?: string;
  text?: string;
  creator?: string;
  community?: string;
}): { score: number; hidden: boolean; reasons: string[] } {
  const store = loadBehaviorStore();
  if (item.id && store.hiddenIds.includes(item.id)) {
    return { score: -999, hidden: true, reasons: ['ocultado por você'] };
  }

  let score = 0;
  const reasons: string[] = [];

  if (item.creator) {
    if (item.platform === 'x') {
      const h = item.creator.replace(/^@/, '').trim();
      const found = Object.entries(store.xHandles).find(([k]) => k.toLowerCase() === h.toLowerCase());
      if (found) {
        score += found[1] * 2.2;
        if (found[1] >= 2) reasons.push(`perfil @${found[0]}`);
      }
    } else if (item.platform === 'youtube') {
      const found = Object.entries(store.ytChannels).find(([k]) => k.toLowerCase() === item.creator!.toLowerCase());
      if (found) {
        score += found[1] * 2.4;
        if (found[1] >= 2) reasons.push(`canal ${found[0]}`);
      }
    }
  }

  if (item.community) {
    const sub = item.community.replace(/^\/?r\//i, '').trim().toLowerCase();
    const found = Object.entries(store.redditSubs).find(([k]) => k.toLowerCase() === sub);
    if (found) {
      score += found[1] * 2.2;
      if (found[1] >= 2) reasons.push(`r/${found[0]}`);
    }
  }

  const tokens = extractBehaviorTokens(`${item.title || ''} ${(item.text || '').slice(0, 260)}`);
  let topicBoost = 0;
  const hitTopics: string[] = [];
  for (const tok of tokens) {
    const w = store.topics[tok];
    if (w) {
      topicBoost += w;
      if (w >= 2.5 && hitTopics.length < 2) hitTopics.push(tok);
    }
  }
  score += Math.max(-25, Math.min(45, topicBoost * 1.1));
  if (hitTopics.length > 0) reasons.push(`interesse: ${hitTopics.join(', ')}`);

  return { score, hidden: score < -18, reasons };
}
