import {
  auth,
  db,
  doc,
  getDoc,
  setDoc,
  onAuthStateChanged,
  buildFirestoreErrorInfo,
  OperationType
} from '../firebase';

export type HubScope = 'x' | 'reddit' | 'youtube';

const pendingTimers: Partial<Record<HubScope, ReturnType<typeof setTimeout>>> = {};
const pendingPatches: Partial<Record<HubScope, Record<string, any>>> = {};
const pendingExplicitFlags: Partial<Record<HubScope, boolean>> = {};
const pendingCloudFlush: Partial<Record<HubScope, { patch: Record<string, any>; explicitDelete: boolean }>> = {};
const lastCloudWriteAt: Partial<Record<HubScope, number>> = {};
const cloudWriteTimers: Partial<Record<HubScope, ReturnType<typeof setTimeout>>> = {};
const hydratedDocs = new Set<string>();
const observedNonEmptyKeys: Partial<Record<HubScope, Set<string>>> = {};
const authListeners: Array<(uid: string | null) => void> = [];

let cloudBackoffUntil = 0;

function getGuestDocId(scope: HubScope): string {
  return `hub_${scope}`;
}

function getUserDocId(scope: HubScope, uid?: string | null): string | null {
  const clean = (uid || auth.currentUser?.uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  return clean ? `hub_${scope}_user_${clean}` : null;
}

function isPlainObject(v: any): v is Record<string, any> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Recursively strips `undefined` (Firestore rejects undefined values)
 * and trims oversized data-URI blobs inside feed snapshots so writes never exceed Firestore's 1MB cap.
 */
function stripForFirestore(value: any, depth = 0): any {
  if (value === undefined) return null;
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > 48000) {
      return '';
    }
    if (value.length > 250000) {
      return value.slice(0, 250000);
    }
    return value;
  }
  if (depth > 8) return null;
  if (Array.isArray(value)) {
    return value.map((item) => stripForFirestore(item, depth + 1));
  }
  if (isPlainObject(value)) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      out[k] = stripForFirestore(v, depth + 1);
    }
    return out;
  }
  return null;
}

/**
 * Ensures the serialized Firestore payload stays comfortably under 800KB
 * while prioritizing user-created permanent records (notebookIds, userProfile, customCommunities, customLists, canvasPosts).
 */
function compactPatchForFirestore(patch: Record<string, any>): Record<string, any> {
  const clean = stripForFirestore(patch) as Record<string, any>;
  try {
    let serialized = JSON.stringify(clean);
    if (serialized.length <= 720_000) return clean;

    const trimTargets: Array<[string, number]> = [
      ['viewedHistory', 30],
      ['watchHistory', 30],
      ['retweetedTweets', 80],
      ['likedTweets', 100],
      ['liveChatMessages', 40],
      ['notebookIds', 150],
      ['canvasPosts', 120]
    ];
    for (const [key, maxItems] of trimTargets) {
      if (Array.isArray(clean[key]) && clean[key].length > maxItems) {
        clean[key] = clean[key].slice(0, maxItems);
        serialized = JSON.stringify(clean);
        if (serialized.length <= 720_000) return clean;
      }
    }

    if (serialized.length > 820_000 && isPlainObject(clean.localReplies)) {
      const entries = Object.entries(clean.localReplies).slice(-40);
      clean.localReplies = Object.fromEntries(entries);
    }
    if (isPlainObject(clean.localCommentsByVideo)) {
      const entries = Object.entries(clean.localCommentsByVideo).slice(-40);
      clean.localCommentsByVideo = Object.fromEntries(entries);
    }
    if (isPlainObject(clean.localCommentsByPost)) {
      const entries = Object.entries(clean.localCommentsByPost).slice(-40);
      clean.localCommentsByPost = Object.fromEntries(entries);
    }
  } catch {}
  return clean;
}

function trackNonEmpty(scope: HubScope, data: Record<string, any> | null | undefined) {
  if (!data || !isPlainObject(data)) return;
  if (!observedNonEmptyKeys[scope]) observedNonEmptyKeys[scope] = new Set();
  const set = observedNonEmptyKeys[scope]!;
  for (const [k, v] of Object.entries(data)) {
    if (Array.isArray(v) && v.length > 0) set.add(k);
    else if (isPlainObject(v) && Object.keys(v).length > 0) set.add(k);
  }
}

function mergeScopeObjects(
  primary: Record<string, any>,
  secondary: Record<string, any>
): Record<string, any> {
  const out: Record<string, any> = { ...secondary };
  for (const [k, v] of Object.entries(primary || {})) {
    if (v === undefined || v === null) continue;
    const prev = out[k];
    if (Array.isArray(v) && Array.isArray(prev)) {
      if (k === 'joinedCommunityIds' || k === 'mutedHandles' || k === 'recentSearches' || k === 'hiddenVideoIds' || k === 'hiddenPostIds') {
        out[k] = mergeUniqueArray(v, prev, (x) => String(x).toLowerCase());
      } else if (k === 'dmThreads') {
        out[k] = v.length >= prev.length ? v : prev;
      } else {
        out[k] = mergeUniqueArray(v, prev, (x: any) =>
          typeof x === 'string' ? x : String(x?.id || x?.url || x?.handle || x?.name || JSON.stringify(x))
        );
      }
    } else if (isPlainObject(v) && isPlainObject(prev)) {
      if (k === 'localReplies' || k === 'localCommentsByVideo' || k === 'localCommentsByPost') {
        out[k] = mergeRecordLists(v as Record<string, any[]>, prev as Record<string, any[]>);
      } else if (k === 'userProfile') {
        out[k] = v.name ? { ...prev, ...v } : prev;
      } else {
        out[k] = { ...prev, ...v };
      }
    } else if (Array.isArray(v)) {
      out[k] = v.length > 0 || !prev ? v : prev;
    } else {
      out[k] = v;
    }
  }
  return out;
}

function isQuotaCooldown(): boolean {
  const now = Date.now();
  if (now < cloudBackoffUntil) return true;
  try {
    const stored = Number(sessionStorage.getItem('omnibrowse_fs_backoff_until') || '0');
    if (stored > now) {
      cloudBackoffUntil = stored;
      return true;
    }
  } catch {}
  return false;
}

function applyAntiLossGuard(
  scope: HubScope,
  patch: Record<string, any>,
  explicitDelete: boolean
): Record<string, any> {
  if (explicitDelete) return patch;
  const known = observedNonEmptyKeys[scope];
  const filtered: Record<string, any> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (known?.has(k)) {
      if (Array.isArray(v) && v.length === 0) continue;
      if (isPlainObject(v) && Object.keys(v).length === 0) continue;
    }
    filtered[k] = v;
  }
  return filtered;
}

async function writeScopeToFirestore(
  scope: HubScope,
  rawPatch: Record<string, any>,
  explicitDelete: boolean
): Promise<void> {
  if (isQuotaCooldown()) return;
  const guarded = applyAntiLossGuard(scope, rawPatch, explicitDelete);
  if (Object.keys(guarded).length === 0) return;

  const cleanPatch = compactPatchForFirestore(guarded);
  trackNonEmpty(scope, cleanPatch);

  const user = auth.currentUser;
  const targetDocIds = [getGuestDocId(scope)];
  const userDocId = getUserDocId(scope, user?.uid);
  if (userDocId && !targetDocIds.includes(userDocId)) {
    targetDocIds.push(userDocId);
  }

  const now = Date.now();
  const baseMeta = {
    hubScope: scope,
    updatedAt: now,
    userId: user ? user.uid : 'guest',
    userEmail: user?.email || 'guest@omnibrowse.app'
  };

  for (const docId of targetDocIds) {
    // Allow explicit user saves immediately; guard against blanking an unread doc
    if (!explicitDelete && !hydratedDocs.has(docId) && Object.keys(cleanPatch).length === 0) {
      continue;
    }
    const docPath = `browser_sessions/${docId}`;
    try {
      await setDoc(
        doc(db, 'browser_sessions', docId),
        {
          ...cleanPatch,
          ...baseMeta
        },
        { merge: true }
      );
      hydratedDocs.add(docId);
      lastCloudWriteAt[scope] = Date.now();
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      const info = buildFirestoreErrorInfo(err, OperationType.WRITE, docPath);
      if (msg.includes('resource-exhausted') || msg.includes('Quota limit exceeded')) {
        cloudBackoffUntil = Date.now() + 300_000;
        try {
          sessionStorage.setItem('omnibrowse_fs_backoff_until', String(cloudBackoffUntil));
        } catch {}
        console.warn('Firestore hub quota backoff:', info.error);
        return;
      }
      console.warn('Firestore hub sync notice:', JSON.stringify(info));
    }
  }
}

function scheduleFirestoreWrite(
  scope: HubScope,
  patch: Record<string, any>,
  options?: { explicitDelete?: boolean; immediate?: boolean }
) {
  const prev = pendingCloudFlush[scope];
  pendingCloudFlush[scope] = {
    patch: { ...(prev?.patch || {}), ...patch },
    explicitDelete: Boolean(prev?.explicitDelete || options?.explicitDelete)
  };

  if (cloudWriteTimers[scope]) {
    clearTimeout(cloudWriteTimers[scope]);
    delete cloudWriteTimers[scope];
  }

  const runFlush = () => {
    const queued = pendingCloudFlush[scope];
    if (!queued) return;
    delete pendingCloudFlush[scope];
    void writeScopeToFirestore(scope, queued.patch, queued.explicitDelete);
  };

  if (options?.immediate) {
    // Explicit bookmark/notebook/profile saves go straight to Firestore immediately!
    runFlush();
    return;
  }

  const elapsed = Date.now() - (lastCloudWriteAt[scope] || 0);
  const delay = Math.max(900, elapsed < 2200 ? 2200 - elapsed : 900);
  cloudWriteTimers[scope] = setTimeout(() => {
    delete cloudWriteTimers[scope];
    runFlush();
  }, delay);
}

/**
 * Hydrates state permanently from Cloud Firestore (guest + authenticated user doc)
 * merged with the server disk cache so saved items survive leaving AI Studio,
 * container restarts, redeploys, and dev/shared URL changes — with ZERO login required.
 */
export async function fetchHubState<T = Record<string, any>>(scope: HubScope): Promise<T | null> {
  const serverPromise = fetch(`/api/hub-state?scope=${encodeURIComponent(scope)}`, {
    cache: 'no-store',
    headers: { Accept: 'application/json' }
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const json = await res.json();
      if (!json?.success || !isPlainObject(json.data)) return null;
      return json.data as Record<string, any>;
    })
    .catch(() => null);

  const guestDocId = getGuestDocId(scope);
  const userDocId = getUserDocId(scope);

  const guestCloudPromise = (async () => {
    try {
      const snap = await getDoc(doc(db, 'browser_sessions', guestDocId));
      hydratedDocs.add(guestDocId);
      if (snap.exists()) return snap.data() as Record<string, any>;
    } catch (err) {
      const info = buildFirestoreErrorInfo(err, OperationType.GET, `browser_sessions/${guestDocId}`);
      console.warn('Firestore guest hub read notice:', info.error);
    }
    return null;
  })();

  const userCloudPromise = userDocId
    ? (async () => {
        try {
          const snap = await getDoc(doc(db, 'browser_sessions', userDocId));
          hydratedDocs.add(userDocId);
          if (snap.exists()) return snap.data() as Record<string, any>;
        } catch (err) {
          const info = buildFirestoreErrorInfo(err, OperationType.GET, `browser_sessions/${userDocId}`);
          console.warn('Firestore user hub read notice:', info.error);
        }
        return null;
      })()
    : Promise.resolve(null);

  const [serverData, guestCloud, userCloud] = await Promise.all([
    serverPromise,
    guestCloudPromise,
    userCloudPromise
  ]);

  // Strip internal Firestore metadata keys before returning to components
  const stripMeta = (obj: Record<string, any> | null) => {
    if (!obj) return {};
    const copy = { ...obj };
    delete copy.hubScope;
    delete copy.userId;
    delete copy.userEmail;
    delete copy.updatedAt;
    return copy;
  };

  let merged: Record<string, any> = {};
  if (serverData) merged = mergeScopeObjects(stripMeta(serverData), merged);
  if (guestCloud) merged = mergeScopeObjects(stripMeta(guestCloud), merged);
  if (userCloud) merged = mergeScopeObjects(stripMeta(userCloud), merged);

  if (Object.keys(merged).length === 0) return null;

  trackNonEmpty(scope, merged);

  // Backfill server disk cache if Firestore had data that the fresh container disk lacked
  if (guestCloud || userCloud) {
    const serverKeys = serverData ? Object.keys(serverData).length : 0;
    const cloudKeys = Object.keys(merged).length;
    if (serverKeys === 0 || cloudKeys > serverKeys) {
      void fetch('/api/hub-state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, patch: merged, explicitDelete: false })
      }).catch(() => {});
    }
  }

  return merged as T;
}

export function flushHubScopePatch(scope: HubScope): void {
  const patch = pendingPatches[scope];
  const explicitDelete = Boolean(pendingExplicitFlags[scope]);

  if (pendingTimers[scope]) {
    clearTimeout(pendingTimers[scope]);
    delete pendingTimers[scope];
  }

  if (patch && Object.keys(patch).length > 0) {
    delete pendingPatches[scope];
    delete pendingExplicitFlags[scope];

    try {
      void fetch('/api/hub-state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, patch, explicitDelete }),
        keepalive: true
      }).catch(() => {});
    } catch {}

    // Mirror into pending Firestore flush
    const prevCloud = pendingCloudFlush[scope];
    pendingCloudFlush[scope] = {
      patch: { ...(prevCloud?.patch || {}), ...patch },
      explicitDelete: Boolean(prevCloud?.explicitDelete || explicitDelete)
    };
  }

  if (cloudWriteTimers[scope]) {
    clearTimeout(cloudWriteTimers[scope]);
    delete cloudWriteTimers[scope];
  }

  const cloudQueued = pendingCloudFlush[scope];
  if (cloudQueued && Object.keys(cloudQueued.patch).length > 0) {
    delete pendingCloudFlush[scope];
    void writeScopeToFirestore(scope, cloudQueued.patch, cloudQueued.explicitDelete);
  }
}

/**
 * Triple-layer permanent save:
 * 1. Local disk JSON via `/api/hub-state` (fast container cache)
 * 2. Cloud Firestore `browser_sessions/hub_<scope>` (+ user doc when signed in) — survives restarts & exiting AI Studio forever!
 * 3. `localStorage` handled synchronously/debounced by callers.
 *
 * Pass `explicitDelete: true` when the user actively removed/cleared an item so an empty array/object persists.
 * Pass `immediate: true` for explicit saves (Caderno/favorites, profile edits, new posts/lists/communities).
 */
export function saveHubScopePatch(
  scope: HubScope,
  patch: Record<string, any>,
  options?: { explicitDelete?: boolean; immediate?: boolean }
): void {
  const clean = applyAntiLossGuard(scope, patch, Boolean(options?.explicitDelete));
  if (Object.keys(clean).length === 0) return;

  trackNonEmpty(scope, clean);

  pendingPatches[scope] = { ...(pendingPatches[scope] || {}), ...clean };
  if (options?.explicitDelete) {
    pendingExplicitFlags[scope] = true;
  }

  if (options?.immediate) {
    if (pendingTimers[scope]) {
      clearTimeout(pendingTimers[scope]);
      delete pendingTimers[scope];
    }
    const diskPatch = pendingPatches[scope]!;
    const diskExplicit = Boolean(pendingExplicitFlags[scope]);
    delete pendingPatches[scope];
    delete pendingExplicitFlags[scope];

    try {
      void fetch('/api/hub-state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, patch: diskPatch, explicitDelete: diskExplicit }),
        keepalive: true
      }).catch(() => {});
    } catch {}

    scheduleFirestoreWrite(scope, diskPatch, { explicitDelete: diskExplicit, immediate: true });
    return;
  }

  if (pendingTimers[scope]) {
    clearTimeout(pendingTimers[scope]);
  }
  pendingTimers[scope] = setTimeout(() => {
    delete pendingTimers[scope];
    const diskPatch = pendingPatches[scope];
    const diskExplicit = Boolean(pendingExplicitFlags[scope]);
    if (!diskPatch || Object.keys(diskPatch).length === 0) return;
    delete pendingPatches[scope];
    delete pendingExplicitFlags[scope];
    try {
      void fetch('/api/hub-state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, patch: diskPatch, explicitDelete: diskExplicit }),
        keepalive: true
      }).catch(() => {});
    } catch {}
    scheduleFirestoreWrite(scope, diskPatch, { explicitDelete: diskExplicit, immediate: false });
  }, 260);
}

/**
 * Allows components to re-merge cloud state whenever auth status changes.
 */
export function onHubAuthChange(cb: (uid: string | null) => void): () => void {
  authListeners.push(cb);
  return () => {
    const idx = authListeners.indexOf(cb);
    if (idx >= 0) authListeners.splice(idx, 1);
  };
}

/**
 * Helper to merge two arrays of objects/primitives without duplicates (server + cloud + localStorage migration).
 */
export function mergeUniqueArray<T>(
  primary: T[],
  secondary: T[],
  keyFn: (item: T) => string
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of [...primary, ...secondary]) {
    const k = keyFn(item);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

export function mergeRecordLists<T extends { id?: string }>(
  primary: Record<string, T[]>,
  secondary: Record<string, T[]>
): Record<string, T[]> {
  const out: Record<string, T[]> = { ...secondary };
  for (const [k, list] of Object.entries(primary || {})) {
    const prev = Array.isArray(out[k]) ? out[k] : [];
    const incoming = Array.isArray(list) ? list : [];
    out[k] = mergeUniqueArray(incoming, prev, (it) => String(it?.id || JSON.stringify(it)));
  }
  return out;
}

if (typeof window !== 'undefined') {
  const flushAll = () => {
    (['x', 'reddit', 'youtube'] as HubScope[]).forEach(flushHubScopePatch);
  };
  window.addEventListener('beforeunload', flushAll);
  window.addEventListener('pagehide', flushAll);
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
  });

  let lastUid: string | null = null;
  onAuthStateChanged(auth, (user) => {
    const nextUid = user?.uid || null;
    if (nextUid && nextUid !== lastUid) {
      lastUid = nextUid;
      authListeners.forEach((fn) => {
        try { fn(nextUid); } catch {}
      });
    } else {
      lastUid = nextUid;
    }
  });
}
