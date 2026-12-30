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

export interface BehaviorPayload {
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

export function trackBehavior(payload: BehaviorPayload): void {
  try {
    void fetch('/api/behavior/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true
    }).catch(() => {});
  } catch {}
}

export interface BehaviorSummaryResponse {
  success: boolean;
  eventCount: number;
  updatedAt: number;
  topTopics: Array<{ name: string; score: number }>;
  negativeTopics: Array<{ name: string; score: number }>;
  topYtChannels: Array<{ name: string; score: number }>;
  topXHandles: Array<{ name: string; score: number }>;
  topRedditSubs: Array<{ name: string; score: number }>;
  recentSearches: Array<{ platform: BehaviorPlatform; q: string; ts: number }>;
  hiddenCount: number;
}

export async function fetchBehaviorProfile(): Promise<BehaviorSummaryResponse | null> {
  try {
    const r = await fetch('/api/behavior/profile');
    if (!r.ok) return null;
    return (await r.json()) as BehaviorSummaryResponse;
  } catch {
    return null;
  }
}

export async function resetBehaviorProfile(): Promise<boolean> {
  try {
    const r = await fetch('/api/behavior/reset', { method: 'POST' });
    return r.ok;
  } catch {
    return false;
  }
}
