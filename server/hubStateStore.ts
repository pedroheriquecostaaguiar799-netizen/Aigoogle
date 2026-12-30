import fs from 'fs';
import path from 'path';

export type HubScope = 'x' | 'reddit' | 'youtube';

export interface HubStateDoc {
  version: number;
  updatedAt: number;
  x: Record<string, any>;
  reddit: Record<string, any>;
  youtube: Record<string, any>;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const STATE_PATH = path.join(DATA_DIR, 'omni_hub_state.json');
const BACKUP_PATH = path.join(DATA_DIR, 'omni_hub_state.backup.json');

const EMPTY_DOC: HubStateDoc = {
  version: 1,
  updatedAt: 0,
  x: {},
  reddit: {},
  youtube: {}
};

let cache: HubStateDoc | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function normalizeDoc(raw: any): HubStateDoc {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_DOC, x: {}, reddit: {}, youtube: {} };
  return {
    version: 1,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    x: raw.x && typeof raw.x === 'object' && !Array.isArray(raw.x) ? raw.x : {},
    reddit: raw.reddit && typeof raw.reddit === 'object' && !Array.isArray(raw.reddit) ? raw.reddit : {},
    youtube: raw.youtube && typeof raw.youtube === 'object' && !Array.isArray(raw.youtube) ? raw.youtube : {}
  };
}

export function loadHubState(): HubStateDoc {
  if (cache) return cache;
  ensureDir();
  for (const candidate of [STATE_PATH, BACKUP_PATH]) {
    try {
      if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf-8');
        const parsed = JSON.parse(raw);
        cache = normalizeDoc(parsed);
        return cache;
      }
    } catch {}
  }
  cache = { version: 1, updatedAt: Date.now(), x: {}, reddit: {}, youtube: {} };
  return cache;
}

function persistAtomically(doc: HubStateDoc): Promise<void> {
  const snapshot = JSON.stringify(doc, null, 2);
  writeQueue = writeQueue.then(async () => {
    try {
      ensureDir();
      if (fs.existsSync(STATE_PATH)) {
        try {
          await fs.promises.copyFile(STATE_PATH, BACKUP_PATH);
        } catch {}
      }
      const tmpPath = `${STATE_PATH}.tmp.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
      await fs.promises.writeFile(tmpPath, snapshot, 'utf-8');
      await fs.promises.rename(tmpPath, STATE_PATH);
    } catch (err) {
      console.error('hubStateStore persist error:', err);
    }
  });
  return writeQueue;
}

function isPlainObject(v: any): v is Record<string, any> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Merges incoming scope patch into the durable server store with anti-loss protection:
 * - Only keys explicitly sent inside `patch` are updated.
 * - Optional `allowEmptyKeys` lets explicit user deletions (e.g. removing the last notebook item)
 *   replace a non-empty array/object cleanly while guarding accidental empty mount writes.
 */
export async function saveHubScopePatch(
  scope: HubScope,
  patch: Record<string, any>,
  options?: { explicitDelete?: boolean }
): Promise<HubStateDoc> {
  const doc = loadHubState();
  const current = { ...(doc[scope] || {}) };
  const explicitDelete = Boolean(options?.explicitDelete);

  for (const [key, value] of Object.entries(patch || {})) {
    if (value === undefined) continue;
    const prev = current[key];

    if (!explicitDelete) {
      // Anti-loss guard: skip overwriting non-empty arrays/maps with completely empty defaults
      if (Array.isArray(value) && value.length === 0 && Array.isArray(prev) && prev.length > 0) {
        continue;
      }
      if (isPlainObject(value) && Object.keys(value).length === 0 && isPlainObject(prev) && Object.keys(prev).length > 0) {
        continue;
      }
    }

    current[key] = value;
  }

  const nextDoc: HubStateDoc = {
    ...doc,
    updatedAt: Date.now(),
    [scope]: current
  };
  cache = nextDoc;
  await persistAtomically(nextDoc);
  return nextDoc;
}

export function getHubScopeState(scope: HubScope): { data: Record<string, any>; updatedAt: number } {
  const doc = loadHubState();
  return {
    data: doc[scope] || {},
    updatedAt: doc.updatedAt || 0
  };
}
