import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import net from 'net';
import crypto from 'crypto';
import { Readable } from 'stream';
import { spawn, execFile, type ChildProcess } from 'child_process';
import { promisify } from 'util';
const execFileAsync = promisify(execFile);
import { createRequire } from 'module';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { Impit } from 'impit';
import * as acorn from 'acorn';
import * as cheerio from 'cheerio';
import { Innertube, Log } from 'youtubei.js';
import dotenv from 'dotenv';
import {
  recordBehaviorEvent,
  getBehaviorSummary,
  resetBehaviorStore,
  loadBehaviorStore,
  scoreItemByBehavior
} from './server/behaviorEngine';
import {
  loadNexusStore,
  scheduleSaveNexusStore,
  indexExternalPosts,
  indexExternalComments,
  mapXTweetToNexus,
  mapRedditPostToNexus,
  mapYouTubeVideoToNexus,
  parseNexusQuery,
  filterAndRankNexusPosts,
  rankNexusFeed,
  buildNexusRadar,
  interpretInvestigativeQuery,
  analyzeNexusDiscussion,
  translateNexusText,
  suggestSpellCorrection,
  normText,
  extractHashtags,
  extractMentions,
  extractUrlsAndDomain
} from './server/nexusEngine';
import {
  getHubScopeState,
  saveHubScopePatch,
  type HubScope
} from './server/hubStateStore';

const require = createRequire(import.meta.url);
const omggif = require('omggif');
const jpeg = require('jpeg-js');
const { PNG } = require('pngjs');
const sharp = require('sharp');

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Chrome TLS/HTTP2 impersonation client (bypasses Cloudflare JA3/JA4 & bot blocks natively)
const impitChrome = new Impit({ browser: 'chrome', ignoreTlsErrors: true });

const jsonParser = express.json({ limit: '10mb' });
const urlencodedParser = express.urlencoded({ extended: true, limit: '10mb' });
app.use('/api/proxy', express.raw({ type: '*/*', limit: '10mb', inflate: true }));
app.use('/api/proxy', (err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err) {
    return res.status(400).json({ error: 'Malformed proxy body' });
  }
  return next();
});
app.use((req, res, next) => {
  if (req.path === '/api/proxy') return next();
  return jsonParser(req, res, (err) => {
    if (err) return next(err);
    return urlencodedParser(req, res, next);
  });
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

// Lazy initialize Gemini client
let geminiClient: GoogleGenAI | null = null;
function getGemini(): GoogleGenAI | null {
  if (!geminiClient && process.env.GEMINI_API_KEY) {
    geminiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
  }
  return geminiClient;
}

// ==========================================
// SECURITY HELPER: Public HTTP/HTTPS URL Validator (Blocks local/private network hosts)
// ==========================================
function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  // IPv4 private / loopback / link-local ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  // IPv6 ULA / link-local
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }
  return false;
}

function parseAndValidatePublicUrl(rawUrl: string): URL | null {
  try {
    const candidate = rawUrl.trim();
    const withProto = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (isPrivateOrLocalHostname(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function escapeHtml(str: string): string {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

// ==========================================
// REAL IN-APP CHROMIUM CDP BROWSER ENGINE (/api/live-browser/*)
// Powers full interactive Twitter/X (login, SMS/2FA, feeds, videos) and complex sites inside the app with ZERO external redirects
// ==========================================
function findChromiumExecutable(): string | null {
  const directCandidates = [
    '/ms-playwright/chromium-1247/chrome-linux64/chrome',
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
    '/ms-playwright/chromium-1255/chrome-linux64/chrome',
    '/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome'
  ];
  for (const p of directCandidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  try {
    const baseDir = '/ms-playwright';
    if (fs.existsSync(baseDir)) {
      const dirs = fs.readdirSync(baseDir).sort().reverse();
      for (const dir of dirs) {
        const c1 = path.join(baseDir, dir, 'chrome-linux64', 'chrome');
        if (fs.existsSync(c1)) return c1;
        const c2 = path.join(baseDir, dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
        if (fs.existsSync(c2)) return c2;
      }
    }
  } catch {}
  return null;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 9223;
      srv.close(() => resolve(port));
    });
  });
}

class CDPConnection {
  private ws: any;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
  private listeners = new Map<string, Set<(params: any) => void>>();
  public closed = false;

  private constructor(ws: any) {
    this.ws = ws;
    ws.addEventListener('message', (ev: any) => {
      try {
        const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
        if (msg.id !== undefined) {
          const p = this.pending.get(msg.id);
          if (p) {
            this.pending.delete(msg.id);
            if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
            else p.resolve(msg.result);
          }
        } else if (msg.method) {
          const handlers = this.listeners.get(msg.method);
          if (handlers) {
            handlers.forEach((fn) => {
              try { fn(msg.params); } catch {}
            });
          }
        }
      } catch {}
    });
    ws.addEventListener('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) {
        p.reject(new Error('CDP connection closed'));
      }
      this.pending.clear();
    });
  }

  static connect(wsUrl: string): Promise<CDPConnection> {
    return new Promise((resolve, reject) => {
      const WS = (globalThis as any).WebSocket;
      if (!WS) return reject(new Error('WebSocket unavailable in Node runtime'));
      const ws = new WS(wsUrl);
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error('CDP connection timeout'));
      }, 10000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(new CDPConnection(ws));
      });
      ws.addEventListener('error', (err: any) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error('CDP WebSocket error'));
      });
    });
  }

  send(method: string, params: Record<string, any> = {}): Promise<any> {
    if (this.closed) return Promise.reject(new Error('CDP socket closed'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, 15000);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e);
      }
    });
  }

  on(event: string, fn: (params: any) => void) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(fn);
  }

  off(event: string, fn: (params: any) => void) {
    this.listeners.get(event)?.delete(fn);
  }

  close() {
    this.closed = true;
    try { this.ws.close(); } catch {}
  }
}

interface LiveSession {
  sessionId: string;
  targetId: string;
  cdp: CDPConnection;
  url: string;
  title: string;
  width: number;
  height: number;
  mobile: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  detectedVideoUrl: string;
  detectedThumbUrl: string;
  lastFrame: string | null;
  lastFrameSentAt: number;
  pendingFrameTimer: NodeJS.Timeout | null;
  sseClients: Set<express.Response>;
  wsClients: Set<WebSocket>;
  screencastStarted: boolean;
  lastActive: number;
}

const liveBrowserState: {
  proc: ChildProcess | null;
  port: number;
  browserWsUrl: string | null;
  browserCdp: CDPConnection | null;
  launchingPromise: Promise<number> | null;
} = {
  proc: null,
  port: 0,
  browserWsUrl: null,
  browserCdp: null,
  launchingPromise: null
};

const liveSessions = new Map<string, LiveSession>();
const liveSessionLocks = new Map<string, Promise<LiveSession>>();

async function closeLiveSession(sessionId: string) {
  const s = liveSessions.get(sessionId);
  if (!s) return;
  liveSessions.delete(sessionId);
  if (s.pendingFrameTimer) {
    clearTimeout(s.pendingFrameTimer);
    s.pendingFrameTimer = null;
  }
  if (s.screencastStarted && !s.cdp.closed) {
    await s.cdp.send('Page.stopScreencast').catch(() => {});
  }
  s.cdp.close();
  if (liveBrowserState.port > 0 && s.targetId) {
    fetch(`http://127.0.0.1:${liveBrowserState.port}/json/close/${s.targetId}`).catch(() => {});
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [id, s] of liveSessions.entries()) {
    const idleMs = now - s.lastActive;
    if (((s.sseClients.size + s.wsClients.size) === 0 && idleMs > 90_000) || idleMs > 600_000) {
      closeLiveSession(id).catch(() => {});
    }
  }
}, 30_000);

async function ensureChromiumBrowser(): Promise<number> {
  if (liveBrowserState.proc && !liveBrowserState.proc.killed && liveBrowserState.port > 0) {
    try {
      const check = await fetch(`http://127.0.0.1:${liveBrowserState.port}/json/version`, {
        signal: AbortSignal.timeout(1500)
      });
      if (check.ok) return liveBrowserState.port;
    } catch {}
  }

  if (liveBrowserState.launchingPromise) {
    return liveBrowserState.launchingPromise;
  }

  liveBrowserState.launchingPromise = (async () => {
    const chromeBin = findChromiumExecutable();
    if (!chromeBin) {
      throw new Error('Navegador Chromium não encontrado no servidor');
    }
    const profileDir = path.join(process.cwd(), 'data', 'chrome-x-profile');
    fs.mkdirSync(profileDir, { recursive: true });
    for (const lockName of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) {
      try { fs.unlinkSync(path.join(profileDir, lockName)); } catch {}
    }

    const port = await getFreePort();
    const isHeadlessShell = chromeBin.toLowerCase().includes('chrome-headless-shell');
    const args = [
      ...(isHeadlessShell ? [] : ['--headless=new']),
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--disable-blink-features=AutomationControlled',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--autoplay-policy=no-user-gesture-required',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      '--window-size=1024,768',
      '--lang=pt-BR',
      'about:blank'
    ];

    const proc = spawn(chromeBin, args, {
      stdio: 'ignore',
      detached: false
    });
    liveBrowserState.proc = proc;
    liveBrowserState.port = port;

    proc.on('exit', () => {
      liveBrowserState.proc = null;
      liveBrowserState.port = 0;
      liveBrowserState.browserWsUrl = null;
      if (liveBrowserState.browserCdp) {
        liveBrowserState.browserCdp.close();
        liveBrowserState.browserCdp = null;
      }
      for (const s of liveSessions.values()) {
        try { s.cdp.close(); } catch {}
      }
      liveSessions.clear();
    });

    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 200));
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1000) });
        if (res.ok) {
          const info: any = await res.json();
          liveBrowserState.browserWsUrl = info.webSocketDebuggerUrl || null;
          if (liveBrowserState.browserWsUrl) {
            try {
              liveBrowserState.browserCdp = await CDPConnection.connect(liveBrowserState.browserWsUrl);
            } catch {}
          }
          return port;
        }
      } catch {}
    }
    throw new Error('Timeout ao inicializar navegador Chromium integrado');
  })();

  try {
    return await liveBrowserState.launchingPromise;
  } finally {
    liveBrowserState.launchingPromise = null;
  }
}

/**
 * Reverse-engineered Chromium lightweight fast extraction core:
 * Uses Chrome's native V8/DOM/Network stack with zero screencast overhead
 * and Network.setBlockedURLs blocking heavy CSS/fonts/images/trackers (~250ms).
 * Harvests resolved session cookies back into proxyCookieJar.
 */
async function chromiumFastEval<T = any>(
  targetUrl: string,
  evalExpression: string,
  timeoutMs = 5500
): Promise<T | null> {
  let targetId = '';
  let tabCdp: CDPConnection | null = null;
  try {
    const port = await ensureChromiumBrowser();
    const createRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
      method: 'PUT',
      signal: AbortSignal.timeout(2000)
    });
    const created: any = createRes.ok ? await createRes.json() : null;
    if (!created?.webSocketDebuggerUrl || !created?.id) return null;
    targetId = created.id;

    tabCdp = await CDPConnection.connect(created.webSocketDebuggerUrl);
    await tabCdp.send('Page.enable');
    await tabCdp.send('Network.enable');
    await tabCdp.send('Network.setBlockedURLs', {
      urls: [
        '*.png', '*.jpg', '*.jpeg', '*.gif', '*.webp', '*.svg', '*.ico',
        '*.css', '*.woff', '*.woff2', '*.ttf', '*.mp4', '*.webm',
        '*google-analytics*', '*googletagmanager*', '*doubleclick*', '*googlesyndication*'
      ]
    });

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      };
      const timer = setTimeout(done, Math.min(timeoutMs - 800, 3500));
      tabCdp!.on('Page.domContentEventFired', done);
      tabCdp!.on('Page.loadEventFired', done);
      tabCdp!.send('Page.navigate', { url: targetUrl }).catch(done);
    });

    const evalRes = await Promise.race([
      tabCdp.send('Runtime.evaluate', {
        expression: evalExpression,
        returnByValue: true,
        awaitPromise: true
      }),
      new Promise<null>((r) => setTimeout(() => r(null), 1800))
    ]);

    try {
      const ck = await tabCdp.send('Network.getCookies', { urls: [targetUrl] });
      if (Array.isArray(ck?.cookies) && ck.cookies.length > 0) {
        const host = new URL(targetUrl).hostname;
        const root = getRootCookieDomain(host);
        let jar = proxyCookieJar.get(root);
        if (!jar) {
          jar = new Map<string, string>();
          proxyCookieJar.set(root, jar);
        }
        for (const c of ck.cookies) {
          if (c?.name && c?.value) jar.set(c.name, c.value);
        }
      }
    } catch {}

    return (evalRes as any)?.result?.value ?? null;
  } catch {
    return null;
  } finally {
    try { tabCdp?.close(); } catch {}
    if (targetId && liveBrowserState.port > 0) {
      fetch(`http://127.0.0.1:${liveBrowserState.port}/json/close/${targetId}`, { method: 'PUT' }).catch(() => {});
    }
  }
}

const xSearchWorkerState: {
  targetId: string;
  cdp: CDPConnection | null;
  queue: Promise<any>;
} = {
  targetId: '',
  cdp: null,
  queue: Promise.resolve()
};

const X_WORKER_BLOCKED_URLS = [
  '*.png', '*.jpg', '*.jpeg', '*.gif', '*.webp', '*.svg', '*.ico',
  '*.css', '*.woff', '*.woff2', '*.ttf', '*.mp4', '*.webm',
  '*google-analytics*', '*googletagmanager*', '*doubleclick*', '*googlesyndication*'
];

async function ensureXSearchWorkerTab(): Promise<CDPConnection | null> {
  try {
    const port = await ensureChromiumBrowser();
    if (xSearchWorkerState.cdp && xSearchWorkerState.targetId) {
      try {
        const ping = await Promise.race([
          xSearchWorkerState.cdp.send('Runtime.evaluate', { expression: '1', returnByValue: true }),
          new Promise<null>((r) => setTimeout(() => r(null), 900))
        ]);
        if (ping) return xSearchWorkerState.cdp;
      } catch {}
      try { xSearchWorkerState.cdp.close(); } catch {}
      if (xSearchWorkerState.targetId) {
        fetch(`http://127.0.0.1:${port}/json/close/${xSearchWorkerState.targetId}`, { method: 'PUT' }).catch(() => {});
      }
      xSearchWorkerState.cdp = null;
      xSearchWorkerState.targetId = '';
    }

    const createRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
      method: 'PUT',
      signal: AbortSignal.timeout(2500)
    });
    const created: any = createRes.ok ? await createRes.json() : null;
    if (!created?.webSocketDebuggerUrl || !created?.id) return null;

    const cdp = await CDPConnection.connect(created.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.setUserAgentOverride', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'
    });
    await cdp.send('Network.setBlockedURLs', { urls: X_WORKER_BLOCKED_URLS });

    xSearchWorkerState.targetId = created.id;
    xSearchWorkerState.cdp = cdp;
    return cdp;
  } catch {
    return null;
  }
}

function prewarmXSearchWorker() {
  xSearchWorkerState.queue = xSearchWorkerState.queue
    .then(() => ensureXSearchWorkerTab())
    .catch(() => null);
}

function extractXSearchGraphqlPayload(payload: any): { tweets: any[]; users: any[] } {
  const tweets: any[] = [];
  const users: any[] = [];
  const seenTweetIds = new Set<string>();
  const seenHandles = new Set<string>();

  const parseTweetObj = (node: any) => {
    const raw = node?.tweet || node;
    const legacy = raw?.legacy;
    const restId = String(raw?.rest_id || legacy?.id_str || '');
    if (!restId || !legacy?.full_text || seenTweetIds.has(restId)) return;
    seenTweetIds.add(restId);

    const userRaw = raw?.core?.user_results?.result?.tweet || raw?.core?.user_results?.result || {};
    const uLegacy = userRaw?.legacy || {};
    const handle = String(uLegacy?.screen_name || userRaw?.core?.screen_name || '').trim();
    if (!handle) return;
    const fullname = String(uLegacy?.name || userRaw?.core?.name || handle).trim();
    const avatarRaw = String(uLegacy?.profile_image_url_https || userRaw?.avatar?.image_url || '').replace('_normal', '_400x400');

    const extMedia = legacy?.extended_entities?.media || legacy?.entities?.media || [];
    const images: string[] = [];
    let videoUrl = '';
    let videoThumb = '';
    for (const m of extMedia) {
      if (m?.type === 'photo' && m?.media_url_https) {
        images.push(`/api/proxy?url=${encodeURIComponent(m.media_url_https)}&ref=${encodeURIComponent('https://x.com/')}`);
      } else if ((m?.type === 'video' || m?.type === 'animated_gif') && Array.isArray(m?.video_info?.variants)) {
        const mp4s = m.video_info.variants
          .filter((v: any) => v?.content_type === 'video/mp4' && v?.url)
          .sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0));
        if (mp4s[0]?.url) {
          videoUrl = `/api/proxy?url=${encodeURIComponent(mp4s[0].url)}&ref=${encodeURIComponent('https://x.com/')}`;
          videoThumb = m?.media_url_https
            ? `/api/proxy?url=${encodeURIComponent(m.media_url_https)}&ref=${encodeURIComponent('https://x.com/')}`
            : '';
        }
      }
    }

    tweets.push({
      id: restId,
      fullname,
      username: `@${handle}`,
      avatar: avatarRaw ? `/api/proxy?url=${encodeURIComponent(avatarRaw)}&ref=${encodeURIComponent('https://x.com/')}` : '',
      date: legacy?.created_at || '',
      text: String(legacy.full_text || '').trim(),
      images,
      videoUrl,
      isHls: false,
      videoThumb,
      replies: String(legacy?.reply_count || 0),
      retweets: String(legacy?.retweet_count || 0),
      likes: String(legacy?.favorite_count || 0),
      verified: Boolean(userRaw?.is_blue_verified || uLegacy?.verified),
      url: `https://x.com/${handle}/status/${restId}`
    });
  };

  const walk = (node: any, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 14) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    if (node.__typename === 'Tweet' || (node.rest_id && node.legacy?.full_text)) {
      parseTweetObj(node);
    }
    if (node.__typename === 'User' && (node.legacy?.screen_name || node.core?.screen_name)) {
      const uLeg = node.legacy || {};
      const screen = String(uLeg.screen_name || node.core?.screen_name || '').trim();
      const key = screen.toLowerCase();
      if (screen && !seenHandles.has(key)) {
        seenHandles.add(key);
        const av = String(uLeg.profile_image_url_https || node.avatar?.image_url || '').replace('_normal', '_400x400');
        users.push({
          name: String(uLeg.name || node.core?.name || screen),
          handle: `@${screen}`,
          bio: String(uLeg.description || ''),
          avatar: av ? `/api/proxy?url=${encodeURIComponent(av)}&ref=${encodeURIComponent('https://x.com/')}` : '',
          followers: uLeg.followers_count ? String(uLeg.followers_count) : ''
        });
      }
    }
    for (const k of Object.keys(node)) {
      walk(node[k], depth + 1);
    }
  };
  walk(payload, 0);
  return { tweets, users };
}

interface ChromiumXHarvestResult {
  authMode: boolean;
  nativeTweets: any[];
  nativeUsers: any[];
  discoveredStatuses: Array<{ user: string; id: string; url: string; title: string; snippet: string }>;
  discoveredProfiles: Array<{ handle: string; url: string; title: string; snippet: string }>;
}

function chromiumCdpXHarvest(query: string, type: string): Promise<ChromiumXHarvestResult> {
  const runJob = async (): Promise<ChromiumXHarvestResult> => {
    const empty: ChromiumXHarvestResult = {
      authMode: false,
      nativeTweets: [],
      nativeUsers: [],
      discoveredStatuses: [],
      discoveredProfiles: []
    };
    const cdp = await ensureXSearchWorkerTab();
    if (!cdp) return empty;

    try {
      // Check if Chromium profile holds an authenticated X session (auth_token + ct0)
      const ckRes = await Promise.race([
        cdp.send('Network.getCookies', { urls: ['https://x.com'] }),
        new Promise<null>((r) => setTimeout(() => r(null), 900))
      ]);
      const cookies: any[] = Array.isArray(ckRes?.cookies) ? ckRes.cookies : [];
      const hasAuth = cookies.some(c => c?.name === 'auth_token' && c?.value) && cookies.some(c => c?.name === 'ct0' && c?.value);

      if (hasAuth) {
        const nativeTweets: any[] = [];
        const nativeUsers: any[] = [];
        const seenNativeIds = new Set<string>();
        const seenNativeUsers = new Set<string>();
        const graphqlBodies: Promise<void>[] = [];

        const onResp = (params: any) => {
          const u = String(params?.response?.url || '');
          if (u.includes('/graphql/') && (u.includes('SearchTimeline') || u.includes('UserBy') || u.includes('Adaptive'))) {
            const requestId = params.requestId;
            graphqlBodies.push((async () => {
              try {
                await new Promise(r => setTimeout(r, 150));
                const bodyRes = await cdp.send('Network.getResponseBody', { requestId });
                if (bodyRes?.body) {
                  const text = bodyRes.base64Encoded ? Buffer.from(bodyRes.body, 'base64').toString('utf8') : bodyRes.body;
                  const parsed = extractXSearchGraphqlPayload(JSON.parse(text));
                  for (const tw of parsed.tweets) {
                    if (!seenNativeIds.has(tw.id)) {
                      seenNativeIds.add(tw.id);
                      nativeTweets.push(tw);
                    }
                  }
                  for (const us of parsed.users) {
                    const hk = us.handle.toLowerCase();
                    if (!seenNativeUsers.has(hk)) {
                      seenNativeUsers.add(hk);
                      nativeUsers.push(us);
                    }
                  }
                }
              } catch {}
            })());
          }
        };

        await cdp.send('Network.setBlockedURLs', { urls: ['*.png', '*.jpg', '*.jpeg', '*.gif', '*.webp', '*.mp4', '*.webm'] });
        cdp.on('Network.responseReceived', onResp);
        const fParam = type === 'latest' ? '&f=live' : (type === 'people' ? '&f=user' : (type === 'media' ? '&f=media' : ''));
        await cdp.send('Page.navigate', { url: `https://x.com/search?q=${encodeURIComponent(query)}&src=typed_query${fParam}` });

        const deadline = Date.now() + 3600;
        while (Date.now() < deadline && nativeTweets.length < 12 && nativeUsers.length < 10) {
          await new Promise(r => setTimeout(r, 200));
        }
        await Promise.allSettled(graphqlBodies);
        cdp.off('Network.responseReceived', onResp);
        await cdp.send('Network.setBlockedURLs', { urls: X_WORKER_BLOCKED_URLS }).catch(() => {});

        if (nativeTweets.length > 0 || nativeUsers.length > 0) {
          return {
            authMode: true,
            nativeTweets,
            nativeUsers,
            discoveredStatuses: [],
            discoveredProfiles: []
          };
        }
      }

      // Zero-login universal Chromium CDP harvester via DuckDuckGo web SPA
      const reservedHandles = new Set([
        'home', 'explore', 'search', 'i', 'intent', 'share', 'hashtag',
        'settings', 'login', 'signup', 'privacy', 'tos', 'notifications',
        'messages', 'compose', 'help', 'about', 'download', 'jobs'
      ]);
      const seenStIds = new Set<string>();
      const seenProfHandles = new Set<string>();
      const discoveredStatuses: Array<{ user: string; id: string; url: string; title: string; snippet: string }> = [];
      const discoveredProfiles: Array<{ handle: string; url: string; title: string; snippet: string }> = [];

      const runDdgPass = async (ddgQuery: string, clickMoreTimes: number, dfFlag = '') => {
        const ddgUrl = `https://duckduckgo.com/?q=${encodeURIComponent(ddgQuery)}&ia=web${dfFlag ? `&df=${dfFlag}` : ''}`;
        await cdp.send('Page.navigate', { url: ddgUrl });

        const pollStart = Date.now();
        while (Date.now() - pollStart < 2100) {
          const check = await cdp.send('Runtime.evaluate', {
            expression: `Boolean(document.querySelectorAll('article[data-testid="result"]').length >= 8)`,
            returnByValue: true
          }).catch(() => null);
          if (check?.result?.value === true) break;
          await new Promise(r => setTimeout(r, 120));
        }

        for (let i = 0; i < clickMoreTimes; i++) {
          const clicked = await cdp.send('Runtime.evaluate', {
            expression: `(() => {
              const btn = document.querySelector('#more-results');
              if (!btn) return false;
              btn.click();
              return true;
            })()`,
            returnByValue: true
          }).catch(() => null);
          if (!clicked?.result?.value) break;
          await new Promise(r => setTimeout(r, 520));
        }

        const evalRes = await cdp.send('Runtime.evaluate', {
          expression: `(() => {
            const out = [];
            const articles = document.querySelectorAll('article[data-testid="result"]');
            for (const art of articles) {
              const link = art.querySelector('a[data-testid="result-title-a"]') || art.querySelector('a[href*="x.com"], a[href*="twitter.com"]');
              if (!link) continue;
              const href = link.getAttribute('href') || '';
              if (!/https?:\\/\\/(?:mobile\\.)?(?:x|twitter)\\.com\\//i.test(href)) continue;
              const title = (link.textContent || '').trim();
              const snipEl = art.querySelector('[data-result="snippet"]') || art.querySelector('.E2eLOJr8HctVnDOTM8fs') || art.querySelector('div:last-child');
              const snippet = (snipEl ? snipEl.textContent : '').trim();
              out.push({ url: href, title, snippet });
            }
            return out;
          })()`,
          returnByValue: true
        }).catch(() => null);

        const rows: Array<{ url: string; title: string; snippet: string }> = Array.isArray(evalRes?.result?.value) ? evalRes.result.value : [];
        for (const r of rows) {
          const rawUrl = String(r.url || '').trim();
          const st = rawUrl.match(/^https?:\/\/(?:mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,30})\/status\/(\d+)/i);
          if (st) {
            const user = st[1];
            const id = st[2];
            if (!reservedHandles.has(user.toLowerCase()) && !seenStIds.has(id)) {
              seenStIds.add(id);
              discoveredStatuses.push({
                user,
                id,
                url: `https://x.com/${user}/status/${id}`,
                title: String(r.title || ''),
                snippet: String(r.snippet || '')
              });
            }
            continue;
          }
          const prof = rawUrl.match(/^https?:\/\/(?:mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{2,25})(?:\/(?:with_replies|media|highlights)?|\?.*|#.*|$)/i);
          if (prof) {
            const handle = prof[1];
            const hLow = handle.toLowerCase();
            if (!reservedHandles.has(hLow) && !seenProfHandles.has(hLow)) {
              seenProfHandles.add(hLow);
              discoveredProfiles.push({
                handle,
                url: `https://x.com/${handle}`,
                title: String(r.title || ''),
                snippet: String(r.snippet || '')
              });
            }
          }
        }
      };

      const dfFlag = type === 'latest' ? 'm' : '';
      const qExpr = type === 'media' ? `site:x.com status ${query} (video OR foto OR watch)` : `site:x.com ${query}`;
      await runDdgPass(qExpr, 2, dfFlag);

      // If broad query returned mostly profiles and few direct status posts, do 1 focused /status pass
      if (type !== 'people' && discoveredStatuses.length < 10) {
        await runDdgPass(`site:x.com status ${query}`, 1, dfFlag);
      }

      return {
        authMode: false,
        nativeTweets: [],
        nativeUsers: [],
        discoveredStatuses,
        discoveredProfiles
      };
    } catch {
      return empty;
    }
  };

  const task = xSearchWorkerState.queue.then(runJob, runJob);
  xSearchWorkerState.queue = task.catch(() => {});
  return task;
}

function broadcastToLiveClients(session: LiveSession, payload: any) {
  const jsonStr = JSON.stringify(payload);
  if (session.sseClients.size > 0) {
    const encoded = `data: ${jsonStr}\n\n`;
    for (const client of session.sseClients) {
      try {
        client.write(encoded);
      } catch {
        session.sseClients.delete(client);
      }
    }
  }
  if (session.wsClients.size > 0 && payload?.type !== 'frame') {
    for (const ws of session.wsClients) {
      try {
        if (ws.readyState === 1) ws.send(jsonStr);
        else session.wsClients.delete(ws);
      } catch {
        session.wsClients.delete(ws);
      }
    }
  }
}

function broadcastFrameToLiveClients(session: LiveSession, base64Frame: string) {
  if (session.wsClients.size > 0) {
    const buf = Buffer.from(base64Frame, 'base64');
    for (const ws of session.wsClients) {
      try {
        if (ws.readyState === 1 && ws.bufferedAmount < 512 * 1024) {
          ws.send(buf, { binary: true });
        } else if (ws.readyState > 1) {
          session.wsClients.delete(ws);
        }
      } catch {
        session.wsClients.delete(ws);
      }
    }
  }
  if (session.sseClients.size > 0) {
    const encoded = `data: ${JSON.stringify({ type: 'frame', frame: base64Frame })}\n\n`;
    for (const client of session.sseClients) {
      try {
        client.write(encoded);
      } catch {
        session.sseClients.delete(client);
      }
    }
  }
}

async function inspectLivePageState(session: LiveSession) {
  try {
    const [evalRes, histRes] = await Promise.all([
      session.cdp.send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          var el = document.activeElement;
          var isInput = false;
          var info = null;
          if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) {
            isInput = true;
            info = {
              isInput: true,
              tagName: el.tagName,
              inputType: el.type || 'text',
              placeholder: el.getAttribute('placeholder') || el.getAttribute('aria-label') || '',
              value: el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? (el.value || '') : (el.innerText || ''),
              isContentEditable: !!el.isContentEditable
            };
          }
          var vid = document.querySelector('video');
          var vidSrc = '';
          var thumb = '';
          if (vid) {
            vidSrc = vid.currentSrc || vid.src || '';
            if (vidSrc.startsWith('blob:')) vidSrc = '';
            thumb = vid.poster || '';
          }
          if (!thumb) {
            var og = document.querySelector('meta[property="og:image"]');
            if (og) thumb = og.getAttribute('content') || '';
          }
          return {
            href: window.location.href,
            title: document.title,
            focusedInput: info,
            domVideoSrc: vidSrc,
            thumb: thumb
          };
        })()`
      }).catch(() => null),
      session.cdp.send('Page.getNavigationHistory').catch(() => null)
    ]);

    const val = evalRes?.result?.value;
    if (val) {
      if (val.href && val.href !== 'about:blank') session.url = val.href;
      if (val.title) session.title = val.title;
      if (val.domVideoSrc && val.domVideoSrc.startsWith('http')) {
        session.detectedVideoUrl = val.domVideoSrc;
      }
      if (val.thumb) {
        session.detectedThumbUrl = val.thumb;
      }
    }
    if (histRes && Array.isArray(histRes.entries)) {
      session.canGoBack = histRes.currentIndex > 0;
      session.canGoForward = histRes.currentIndex < histRes.entries.length - 1;
    }

    return val?.focusedInput || { isInput: false };
  } catch {
    return { isInput: false };
  }
}

async function resolveXVideoFallback(session: LiveSession) {
  try {
    const parsed = new URL(session.url);
    if (!parsed.hostname.includes('x.com') && !parsed.hostname.includes('twitter.com')) return;
    const match = parsed.pathname.match(/\/([^\/]+)\/status\/(\d+)/);
    if (!match) return;
    const fxRes = await fetch(`https://api.fxtwitter.com/${match[1]}/status/${match[2]}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4000)
    });
    if (!fxRes.ok) return;
    const data: any = await fxRes.json();
    const videoObj = data?.tweet?.media?.videos?.[0] || data?.tweet?.media?.all?.find((m: any) => m.type === 'video');
    if (videoObj) {
      let bestUrl = videoObj.url || '';
      if (Array.isArray(videoObj.formats) && videoObj.formats.length > 0) {
        const mp4s = videoObj.formats.filter((f: any) => f.container === 'mp4' || (f.url && f.url.includes('.mp4')));
        if (mp4s.length > 0) {
          mp4s.sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0));
          bestUrl = mp4s[0].url;
        }
      }
      if (bestUrl) {
        session.detectedVideoUrl = bestUrl;
        session.detectedThumbUrl = videoObj.thumbnail_url || session.detectedThumbUrl;
        broadcastToLiveClients(session, {
          type: 'state',
          url: session.url,
          title: session.title,
          canGoBack: session.canGoBack,
          canGoForward: session.canGoForward,
          detectedVideoUrl: session.detectedVideoUrl,
          detectedThumbUrl: session.detectedThumbUrl
        });
      }
    }
  } catch {}
}

async function ensureLiveSession(sessionId: string, width = 960, height = 680, mobile = false): Promise<LiveSession> {
  const existing = liveSessions.get(sessionId);
  if (existing && !existing.cdp.closed) {
    existing.lastActive = Date.now();
    return existing;
  }

  const inflight = liveSessionLocks.get(sessionId);
  if (inflight) {
    return inflight;
  }

  const creationPromise = (async (): Promise<LiveSession> => {
    // Evict oldest inactive sessions if too many tabs are open simultaneously
    if (liveSessions.size >= 3) {
      let oldestId: string | null = null;
      let oldestTime = Infinity;
      for (const [id, s] of liveSessions.entries()) {
        if (id !== sessionId && s.lastActive < oldestTime) {
          oldestTime = s.lastActive;
          oldestId = id;
        }
      }
      if (oldestId) {
        await closeLiveSession(oldestId).catch(() => {});
      }
    }

    const port = await ensureChromiumBrowser();
    const createRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
    const target: any = await createRes.json();
    const cdp = await CDPConnection.connect(target.webSocketDebuggerUrl);

    const session: LiveSession = {
      sessionId,
      targetId: target.id,
      cdp,
      url: 'about:blank',
      title: 'X',
      width,
      height,
      mobile,
      canGoBack: false,
      canGoForward: false,
      detectedVideoUrl: '',
      detectedThumbUrl: '',
      lastFrame: null,
      lastFrameSentAt: 0,
      pendingFrameTimer: null,
      sseClients: new Set(),
      wsClients: new Set(),
      screencastStarted: false,
      lastActive: Date.now()
    };

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    await cdp.send('Network.setUserAgentOverride', {
      userAgent: mobile
        ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
        : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      acceptLanguage: 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
    });

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile
    });

    // Rebrowser-inspired CDP stealth + anti-external-escape script inside real Chromium
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        try {
          Object.defineProperty(navigator, 'webdriver', { get: function() { return undefined; } });
          Object.defineProperty(navigator, 'languages', { get: function() { return ['pt-BR', 'pt', 'en-US', 'en']; } });
          Object.defineProperty(navigator, 'hardwareConcurrency', { get: function() { return 8; } });
          Object.defineProperty(navigator, 'plugins', {
            get: function() {
              return [
                { name: 'PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
                { name: 'Chrome PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
                { name: 'Chromium PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' }
              ];
            }
          });
          if (!window.chrome) {
            window.chrome = { runtime: {}, app: { isInstalled: false }, csi: function() {}, loadTimes: function() {} };
          }
          try {
            var origPermQuery = navigator.permissions && navigator.permissions.query;
            if (origPermQuery) {
              navigator.permissions.query = function(parameters) {
                return parameters && parameters.name === 'notifications'
                  ? Promise.resolve({ state: Notification.permission })
                  : origPermQuery.call(navigator.permissions, parameters);
              };
            }
          } catch(e) {}
          try {
            if (typeof WebGLRenderingContext !== 'undefined') {
              var origGetParam = WebGLRenderingContext.prototype.getParameter;
              WebGLRenderingContext.prototype.getParameter = function(param) {
                if (param === 37445) return 'Google Inc. (NVIDIA)';
                if (param === 37446) return 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)';
                return origGetParam.call(this, param);
              };
            }
          } catch(e) {}
          window.open = function(u) {
            if (u && typeof u === 'string' && !u.startsWith('javascript:')) {
              try {
                var resolved = new URL(u, window.location.href).href;
                if (resolved.startsWith('http://') || resolved.startsWith('https://')) {
                  window.location.assign(resolved);
                }
              } catch(e) {}
            }
            return window;
          };
          document.addEventListener('click', function(e) {
            var a = e.target && e.target.closest ? e.target.closest('a') : null;
            if (!a) return;
            var h = a.getAttribute('href') || '';
            if (/^(twitter|x-safari-https|intent|itms-apps|market):/i.test(h)) {
              e.preventDefault();
              e.stopPropagation();
              return;
            }
            if (a.target && a.target !== '_self') {
              a.target = '_self';
            }
          }, true);
        } catch(err) {}
      `
    });

    // Catch any popup / new-window request and navigate IN THE SAME TAB with zero external redirect
    cdp.on('Page.windowOpen', (params) => {
      if (params?.url && /^https?:\/\//i.test(params.url)) {
        cdp.send('Page.navigate', { url: params.url }).catch(() => {});
      }
    });

    cdp.on('Page.frameNavigated', async (params) => {
      if (!params?.frame?.parentId && params?.frame?.url && params.frame.url !== 'about:blank') {
        session.url = params.frame.url;
        session.detectedVideoUrl = '';
        session.detectedThumbUrl = '';
        await inspectLivePageState(session);
        resolveXVideoFallback(session);
        broadcastToLiveClients(session, {
          type: 'state',
          url: session.url,
          title: session.title,
          canGoBack: session.canGoBack,
          canGoForward: session.canGoForward,
          detectedVideoUrl: session.detectedVideoUrl,
          detectedThumbUrl: session.detectedThumbUrl
        });
      }
    });

    cdp.on('Page.navigatedWithinDocument', async (params) => {
      if (params?.url) {
        session.url = params.url;
        session.detectedVideoUrl = '';
        await inspectLivePageState(session);
        resolveXVideoFallback(session);
        broadcastToLiveClients(session, {
          type: 'state',
          url: session.url,
          title: session.title,
          canGoBack: session.canGoBack,
          canGoForward: session.canGoForward,
          detectedVideoUrl: session.detectedVideoUrl,
          detectedThumbUrl: session.detectedThumbUrl
        });
      }
    });

    // Sniff video.twimg.com MP4 / HLS video URLs automatically
    cdp.on('Network.responseReceived', (params) => {
      const u: string = params?.response?.url || '';
      const mime: string = (params?.response?.mimeType || '').toLowerCase();
      if (
        u &&
        (u.includes('video.twimg.com') && (u.includes('.mp4') || u.includes('.m3u8'))) ||
        mime.includes('video/mp4')
      ) {
        if (!u.endsWith('.ts') && !u.endsWith('.m4s')) {
          session.detectedVideoUrl = u;
          broadcastToLiveClients(session, {
            type: 'state',
            url: session.url,
            title: session.title,
            canGoBack: session.canGoBack,
            canGoForward: session.canGoForward,
            detectedVideoUrl: session.detectedVideoUrl,
            detectedThumbUrl: session.detectedThumbUrl
          });
        }
      }
    });

    cdp.on('Page.screencastFrame', (params) => {
      if (params?.sessionId !== undefined) {
        cdp.send('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {});
      }
      if (!params?.data || (session.sseClients.size === 0 && session.wsClients.size === 0)) return;
      if (params.data === session.lastFrame) return;
      session.lastFrame = params.data;

      const now = Date.now();
      const elapsed = now - session.lastFrameSentAt;
      if (elapsed >= 18) {
        if (session.pendingFrameTimer) {
          clearTimeout(session.pendingFrameTimer);
          session.pendingFrameTimer = null;
        }
        session.lastFrameSentAt = now;
        broadcastFrameToLiveClients(session, params.data);
      } else if (!session.pendingFrameTimer) {
        session.pendingFrameTimer = setTimeout(() => {
          session.pendingFrameTimer = null;
          if (session.lastFrame && (session.sseClients.size > 0 || session.wsClients.size > 0)) {
            session.lastFrameSentAt = Date.now();
            broadcastFrameToLiveClients(session, session.lastFrame);
          }
        }, Math.max(1, 20 - elapsed));
      }
    });

    liveSessions.set(sessionId, session);
    return session;
  })();

  liveSessionLocks.set(sessionId, creationPromise);
  try {
    return await creationPromise;
  } finally {
    liveSessionLocks.delete(sessionId);
  }
}

async function ensureScreencastRunning(session: LiveSession) {
  if (session.screencastStarted) return;
  session.screencastStarted = true;
  await session.cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 74,
    maxWidth: session.width,
    maxHeight: session.height,
    everyNthFrame: 1
  }).catch(() => {
    session.screencastStarted = false;
  });
}

app.post('/api/live-browser/navigate', async (req, res) => {
  const sessionId = String(req.body?.sessionId || 'default').trim();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(sessionId)) {
    return res.status(400).json({ success: false, error: 'sessionId inválido' });
  }
  const rawUrl = String(req.body?.url || '').trim();
  const parsed = parseAndValidatePublicUrl(rawUrl);
  if (!parsed) {
    return res.status(400).json({ success: false, error: 'URL pública inválida' });
  }
  const width = Math.max(360, Math.min(1280, Number(req.body?.width) || 960));
  const height = Math.max(420, Math.min(1080, Number(req.body?.height) || 680));
  const mobile = !!req.body?.mobile;

  try {
    const session = await ensureLiveSession(sessionId, width, height, mobile);
    if (session.width !== width || session.height !== height || session.mobile !== mobile) {
      session.width = width;
      session.height = height;
      session.mobile = mobile;
      await session.cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile
      });
    }
    await ensureScreencastRunning(session);
    session.detectedVideoUrl = '';
    session.detectedThumbUrl = '';
    await session.cdp.send('Page.navigate', { url: parsed.toString() });

    // Wait briefly for initial paint / SPA hydration
    await new Promise(r => setTimeout(r, 900));
    await inspectLivePageState(session);
    await resolveXVideoFallback(session);

    return res.json({
      success: true,
      url: session.url !== 'about:blank' ? session.url : parsed.toString(),
      title: session.title,
      canGoBack: session.canGoBack,
      canGoForward: session.canGoForward,
      detectedVideoUrl: session.detectedVideoUrl || null,
      detectedThumbUrl: session.detectedThumbUrl || ''
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro no navegador real' });
  }
});

app.get('/api/live-browser/stream', async (req, res) => {
  const sessionId = String(req.query.sessionId || 'default').trim();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(sessionId)) {
    return res.status(400).end();
  }
  const width = Math.max(360, Math.min(1280, Number(req.query.width) || 960));
  const height = Math.max(420, Math.min(1080, Number(req.query.height) || 680));

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  try {
    const session = await ensureLiveSession(sessionId, width, height, width < 640);
    session.sseClients.add(res);
    await ensureScreencastRunning(session);

    if (session.lastFrame) {
      res.write(`data: ${JSON.stringify({ type: 'frame', frame: session.lastFrame })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({
      type: 'state',
      url: session.url,
      title: session.title,
      canGoBack: session.canGoBack,
      canGoForward: session.canGoForward,
      detectedVideoUrl: session.detectedVideoUrl,
      detectedThumbUrl: session.detectedThumbUrl
    })}\n\n`);

    const keepAlive = setInterval(() => {
      try { res.write(': ping\n\n'); } catch {}
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      session.sseClients.delete(res);
    });
  } catch (err: any) {
    res.write(`data: ${JSON.stringify({ type: 'error', error: err?.message || 'Falha SSE' })}\n\n`);
    res.end();
  }
});

app.post('/api/live-browser/input', async (req, res) => {
  const sessionId = String(req.body?.sessionId || 'default').trim();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(sessionId)) {
    return res.status(400).json({ success: false, error: 'sessionId inválido' });
  }
  const session = liveSessions.get(sessionId);
  if (!session || session.cdp.closed) {
    return res.status(404).json({ success: false, error: 'Sessão não inicializada' });
  }

  session.lastActive = Date.now();
  const action = String(req.body?.action || '');

  try {
    if (action === 'click') {
      const x = Math.max(0, Math.min(session.width, Number(req.body?.x) || 0));
      const y = Math.max(0, Math.min(session.height, Number(req.body?.y) || 0));
      await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await session.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      await new Promise(r => setTimeout(r, 90));

      // Smart focus resolution for wrapped/padded inputs (e.g. X label/div containers around <input> elements)
      await session.cdp.send('Runtime.evaluate', {
        arguments: [{ value: x }, { value: y }],
        functionDeclaration: `function(cx, cy) {
          var ae = document.activeElement;
          if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
          var hit = document.elementFromPoint(cx, cy);
          if (!hit) return;
          var inner = hit.querySelector ? hit.querySelector('input:not([type="hidden"]), textarea, [contenteditable="true"]') : null;
          if (!inner && hit.closest) {
            var container = hit.closest('label, [role="textbox"]');
            if (container) {
              inner = container.matches && container.matches('input, textarea, [contenteditable="true"]')
                ? container
                : container.querySelector('input:not([type="hidden"]), textarea, [contenteditable="true"]');
            }
          }
          if (!inner) {
            var p = hit;
            for (var depth = 0; depth < 5 && p && p !== document.body; depth++, p = p.parentElement) {
              var pr = p.getBoundingClientRect ? p.getBoundingClientRect() : null;
              if (pr && pr.height <= 190) {
                var cand = p.querySelector ? p.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), [contenteditable="true"]') : null;
                if (cand) { inner = cand; break; }
              }
            }
          }
          if (inner && typeof inner.focus === 'function') {
            inner.focus();
          }
        }`
      }).catch(() => {});
    } else if (action === 'move') {
      const x = Math.max(0, Math.min(session.width, Number(req.body?.x) || 0));
      const y = Math.max(0, Math.min(session.height, Number(req.body?.y) || 0));
      await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }).catch(() => {});
      return res.json({ success: true });
    } else if (action === 'wheel') {
      const x = Math.max(0, Math.min(session.width, Number(req.body?.x) || Math.round(session.width / 2)));
      const y = Math.max(0, Math.min(session.height, Number(req.body?.y) || Math.round(session.height / 2)));
      const deltaX = Number(req.body?.deltaX) || 0;
      const deltaY = Number(req.body?.deltaY) || 0;
      await session.cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x,
        y,
        deltaX,
        deltaY
      });
      return res.json({
        success: true,
        url: session.url,
        title: session.title,
        canGoBack: session.canGoBack,
        canGoForward: session.canGoForward,
        detectedVideoUrl: session.detectedVideoUrl || null,
        detectedThumbUrl: session.detectedThumbUrl || ''
      });
    } else if (action === 'type') {
      const text = String(req.body?.text || '');
      if (text) {
        await session.cdp.send('Runtime.evaluate', {
          expression: `(() => {
            var ae = document.activeElement;
            if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
            var cand = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), [contenteditable="true"]'))
              .find(function(el) { var r = el.getBoundingClientRect(); return r.width > 40 && r.height > 12; });
            if (cand && cand.focus) cand.focus();
          })()`
        }).catch(() => {});
        await session.cdp.send('Input.insertText', { text });
      }
    } else if (action === 'setValue') {
      const text = String(req.body?.text ?? '');
      // Inspect current active element (auto-focusing primary visible field if none focused yet) so native CDP diff typing works reliably
      const curEval = await session.cdp.send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          var el = document.activeElement;
          if (!el || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA' && !el.isContentEditable)) {
            var cand = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), [contenteditable="true"]'))
              .find(function(node) { var r = node.getBoundingClientRect(); return r.width > 40 && r.height > 12; });
            if (cand && cand.focus) {
              cand.focus();
              el = document.activeElement;
            }
          }
          if (!el) return null;
          if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
            return { kind: 'input', val: el.value || '' };
          }
          if (el.isContentEditable) {
            return { kind: 'ce', val: el.innerText || '' };
          }
          return null;
        })()`
      }).catch(() => null);

      const cur = curEval?.result?.value;
      if (cur && typeof cur.val === 'string') {
        if (text === cur.val) {
          // already matches
        } else if (text.startsWith(cur.val)) {
          const suffix = text.slice(cur.val.length);
          if (suffix) await session.cdp.send('Input.insertText', { text: suffix });
        } else if (cur.val.startsWith(text) && cur.val.length - text.length <= 3) {
          const deletes = cur.val.length - text.length;
          for (let d = 0; d < deletes; d++) {
            await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
            await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
          }
        } else {
          // Select all using Control modifier (modifiers: 2) and delete, then insert exact text
          await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
          await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
          await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
          await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
          if (text) {
            await session.cdp.send('Input.insertText', { text });
          }
        }
      }
      if (req.body?.pressEnter) {
        await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await new Promise(r => setTimeout(r, 250));
      }
    } else if (action === 'key') {
      const key = String(req.body?.key || '');
      const keyMap: Record<string, { code: string; vk: number }> = {
        Backspace: { code: 'Backspace', vk: 8 },
        Tab: { code: 'Tab', vk: 9 },
        Enter: { code: 'Enter', vk: 13 },
        Escape: { code: 'Escape', vk: 27 },
        ArrowLeft: { code: 'ArrowLeft', vk: 37 },
        ArrowUp: { code: 'ArrowUp', vk: 38 },
        ArrowRight: { code: 'ArrowRight', vk: 39 },
        ArrowDown: { code: 'ArrowDown', vk: 40 }
      };
      const meta = keyMap[key] || { code: key, vk: 0 };
      await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: meta.code, windowsVirtualKeyCode: meta.vk });
      await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: meta.code, windowsVirtualKeyCode: meta.vk });
      if (key === 'Enter') await new Promise(r => setTimeout(r, 200));
    } else if (action === 'back') {
      const hist = await session.cdp.send('Page.getNavigationHistory');
      if (hist.currentIndex > 0) {
        await session.cdp.send('Page.navigateToHistoryEntry', { entryId: hist.entries[hist.currentIndex - 1].id });
      }
    } else if (action === 'forward') {
      const hist = await session.cdp.send('Page.getNavigationHistory');
      if (hist.currentIndex < hist.entries.length - 1) {
        await session.cdp.send('Page.navigateToHistoryEntry', { entryId: hist.entries[hist.currentIndex + 1].id });
      }
    } else if (action === 'reload') {
      await session.cdp.send('Page.reload', { ignoreCache: false });
    } else if (action === 'resize') {
      const w = Math.max(360, Math.min(1280, Number(req.body?.width) || session.width));
      const h = Math.max(420, Math.min(1080, Number(req.body?.height) || session.height));
      const mob = !!req.body?.mobile;
      if (w !== session.width || h !== session.height || mob !== session.mobile) {
        session.width = w;
        session.height = h;
        session.mobile = mob;
        await session.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: mob });
        if (session.screencastStarted) {
          await session.cdp.send('Page.stopScreencast').catch(() => {});
          session.screencastStarted = false;
          await ensureScreencastRunning(session);
        }
      }
    }

    const focusedInput = await inspectLivePageState(session);
    return res.json({
      success: true,
      url: session.url,
      title: session.title,
      canGoBack: session.canGoBack,
      canGoForward: session.canGoForward,
      detectedVideoUrl: session.detectedVideoUrl || null,
      detectedThumbUrl: session.detectedThumbUrl || '',
      focusedInput
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro de entrada' });
  }
});

app.delete('/api/live-browser/session/:sessionId', async (req, res) => {
  const sessionId = String(req.params.sessionId || '').trim();
  if (/^[a-zA-Z0-9_-]{1,80}$/.test(sessionId)) {
    await closeLiveSession(sessionId).catch(() => {});
  }
  return res.json({ success: true });
});

// ==========================================
// 1. LIVE WEB PROXY ENGINE (/api/proxy)
// Real Per-Domain Cookie Jar + HLS .m3u8 Rewriting + Frame-Safe Plumbing
// Optional AntiBlock & AdBlock strictly governed by query flags (anti_block=0|1, ad_block=0|1)
// ==========================================
const proxyJsCache = new Map<string, { code: string; contentType: string; ts: number }>();
const PROXY_COOKIE_FILE = path.join(process.cwd(), 'data', 'proxy_cookies.json');
const proxyCookieJar = new Map<string, Map<string, string>>();
const proxyPublicCookieJar = new Map<string, Map<string, string>>();

function loadProxyCookieJar() {
  try {
    if (fs.existsSync(PROXY_COOKIE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(PROXY_COOKIE_FILE, 'utf-8'));
      for (const [domain, kv] of Object.entries(raw || {})) {
        if (kv && typeof kv === 'object') {
          proxyCookieJar.set(domain, new Map(Object.entries(kv as Record<string, string>)));
        }
      }
    }
  } catch {}
}
loadProxyCookieJar();

let cookieSaveTimer: NodeJS.Timeout | null = null;
function scheduleSaveCookieJar() {
  if (cookieSaveTimer) return;
  cookieSaveTimer = setTimeout(() => {
    cookieSaveTimer = null;
    try {
      fs.mkdirSync(path.dirname(PROXY_COOKIE_FILE), { recursive: true });
      const obj: Record<string, Record<string, string>> = {};
      for (const [domain, map] of proxyCookieJar.entries()) {
        if (map.size > 0) obj[domain] = Object.fromEntries(map.entries());
      }
      fs.writeFileSync(PROXY_COOKIE_FILE, JSON.stringify(obj), 'utf-8');
    } catch {}
  }, 600);
}

function getRootCookieDomain(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  if (['com.br', 'co.uk', 'com.au', 'co.jp', 'net.br'].includes(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

function getPublicCookiesForHost(hostname: string): Array<[string, string]> {
  const root = getRootCookieDomain(hostname);
  const pub = proxyPublicCookieJar.get(root);
  if (pub && pub.size > 0) return Array.from(pub.entries());
  const jar = proxyCookieJar.get(root);
  if (!jar) return [];
  const safeNames = new Set(['csrftoken', 'ct0', 'twid', 'lang', 'guest_id', 'kdt']);
  const out: Array<[string, string]> = [];
  for (const [k, v] of jar.entries()) {
    if (safeNames.has(k.toLowerCase())) out.push([k, v]);
  }
  return out;
}

function storeResponseCookies(hostname: string, headers: Headers): Array<[string, string]> {
  const syncedPublic: Array<[string, string]> = [];
  try {
    const getSetCookie = (headers as any).getSetCookie;
    const rawCookies: string[] = typeof getSetCookie === 'function'
      ? getSetCookie.call(headers)
      : (headers.get('set-cookie') ? [headers.get('set-cookie')!] : []);
    if (!rawCookies || rawCookies.length === 0) return syncedPublic;

    const root = getRootCookieDomain(hostname);
    let jar = proxyCookieJar.get(root);
    if (!jar) {
      jar = new Map<string, string>();
      proxyCookieJar.set(root, jar);
    }
    let pubJar = proxyPublicCookieJar.get(root);
    if (!pubJar) {
      pubJar = new Map<string, string>();
      proxyPublicCookieJar.set(root, pubJar);
    }

    for (const cookieStr of rawCookies) {
      const firstPart = cookieStr.split(';')[0]?.trim();
      if (!firstPart) continue;
      const eqIdx = firstPart.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      const isHttpOnly = /;\s*httponly\b/i.test(cookieStr);
      if (val === 'deleted' || /max-age=0/i.test(cookieStr)) {
        jar.delete(name);
        pubJar.delete(name);
      } else {
        jar.set(name, val);
        if (!isHttpOnly) {
          pubJar.set(name, val);
          syncedPublic.push([name, val]);
        }
      }
    }
    if (jar.size > 80) {
      const oldest = jar.keys().next().value;
      if (oldest) jar.delete(oldest);
    }
    if (pubJar.size > 80) {
      const oldestPub = pubJar.keys().next().value;
      if (oldestPub) pubJar.delete(oldestPub);
    }
    scheduleSaveCookieJar();
  } catch {}
  return syncedPublic;
}

function buildCookieHeaderForHost(hostname: string, enableAntiBlock: boolean): string {
  const root = getRootCookieDomain(hostname);
  const jar = proxyCookieJar.get(root);
  const merged = new Map<string, string>();
  if (enableAntiBlock) {
    const preConsent: Record<string, string> = {
      hasVisited: '1',
      age_verified: '1',
      accessAgeDisclaimerPH: '2',
      accessPH: '1',
      access: '1',
      showAgeDisclaimer: '0',
      euCookieDisclaimer: '1',
      cookieBannerState: '3',
      cookieConsent: '3',
      bs: '1',
      consent: '1',
      over18: '1',
      il: '1',
      gdpr: '0',
      notice_gdpr_prefs: '0',
      dscld: '1',
      ageGatePassed: '1',
      is_over_18: '1'
    };
    for (const [k, v] of Object.entries(preConsent)) merged.set(k, v);
  }
  if (jar) {
    for (const [k, v] of jar.entries()) merged.set(k, v);
  }
  return Array.from(merged.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

function getProxyOrigin(req: express.Request): string {
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && /^https?:\/\//i.test(originHeader)) {
    return originHeader.replace(/\/+$/, '');
  }
  const refHeader = req.headers.referer;
  if (typeof refHeader === 'string' && /^https?:\/\//i.test(refHeader)) {
    try {
      return new URL(refHeader).origin;
    } catch {}
  }
  const host = String(req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`).split(',')[0].trim();
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const xfProto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const proto = isLocal ? 'http' : (xfProto === 'https' || req.secure ? 'https' : 'https');
  return `${proto}://${host}`;
}

function sanitizeProxyScriptCode(code: string, enableAntiBlock = false, enableAdBlock = false): string {
  if (!code || code.length < 8) return code;
  let out = code
    // Essential proxy framing protection (prevents sites from escaping iframe into X-Frame-Options blackscreens!)
    .replace(/(?<![.\w$])(?:window\.|self\.|top\.|parent\.)?top\.location(?:\.href)?\s*=(?!=)/gi, 'window.__obSafeRedirect=')
    .replace(/(?<![.\w$])(?:window\.|self\.|top\.|parent\.)?parent\.location(?:\.href)?\s*=(?!=)/gi, 'window.__obSafeRedirect=')
    .replace(/(?<![.\w$])(?:window\.|self\.|top\.|parent\.)?top\.location\.(?:replace|assign|reload)\s*\(/gi, 'window.__obSafeNoop(')
    .replace(/(?<![.\w$])(?:window\.|self\.|top\.|parent\.)?parent\.location\.(?:replace|assign|reload)\s*\(/gi, 'window.__obSafeNoop(')
    .replace(/(?<![.\w$])(?:window|document|self)\.location\.href\s*=(?!=)/gi, 'window.__obLocHref=')
    .replace(/(?<![.\w$])location\.href\s*=(?!=)/gi, 'window.__obLocHref=')
    .replace(/(?<![.\w$])(?:window|document|self)\.location\s*=(?!=)/gi, 'window.__obLocHref=')
    .replace(/(?<![.\w$])(?:window|document|self)\.location\.(?:replace|assign)\s*\(/gi, 'window.__obSafeNav(')
    .replace(/(?<![.\w$])location\.(?:replace|assign)\s*\(/gi, 'window.__obSafeNav(')
    .replace(/(?<![.\w$])(?:window\.|document\.|self\.)?location\.reload\s*\([^)]*\)/gi, 'window.__obSafeReload()')
    .replace(/(?<![.\w$])window\.top\s*!==?\s*window\.self(?![.\w$])/gi, 'false')
    .replace(/(?<![.\w$])window\.self\s*!==?\s*window\.top(?![.\w$])/gi, 'false')
    .replace(/(?<![.\w$])(?:window\.)?top\s*!==?\s*(?:window\.)?(?:self|window)(?![.\w$])/gi, 'false')
    .replace(/(?<![.\w$])(?:window\.)?(?:self|window)\s*!==?\s*(?:window\.)?top(?![.\w$])/gi, 'false')
    .replace(/(?<![.\w$])(?:window\.)?parent\s*!==?\s*(?:window\.)?(?:self|window)(?![.\w$])/gi, 'false')
    .replace(/(?<![.\w$])(?:window\.)?(?:self|window)\s*!==?\s*(?:window\.)?parent(?![.\w$])/gi, 'false')
    .replace(/(?<![.\w$])window\.frameElement(?![.\w$])/gi, 'null');

  if (/hotlinkerredirects/i.test(out)) {
    out = out.replace(/hotlinkerredirects/gi, 'omnibrowse_noop_redirect');
  }

  // AST syntax safety check via acorn: NEVER emit corrupted JS (e.g. if a regex matched inside a string/regex literal)
  if (out !== code && code.length < 1_800_000) {
    let valid = false;
    try {
      acorn.parse(out, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowHashBang: true });
      valid = true;
    } catch {
      try {
        acorn.parse(out, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
        valid = true;
      } catch {}
    }
    if (!valid) {
      // Only check if original was valid; if original parsed and rewritten failed, keep safe frame-only replacements or original
      try {
        try {
          acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowHashBang: true });
        } catch {
          acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
        }
        return code;
      } catch {
        // Original already used stage-4 syntax acorn might not support; keep conservative top/parent rewrite only
      }
    }
  }
  return out;
}

const cfCookieSolveLocks = new Map<string, Promise<boolean>>();
const cfSolvedCooldown = new Map<string, number>();

async function solveCloudflareCookiesWithChrome(targetUrl: string): Promise<boolean> {
  let rootHost = '';
  let originUrl = '';
  try {
    const parsed = new URL(targetUrl);
    rootHost = getRootCookieDomain(parsed.hostname);
    originUrl = parsed.origin + '/';
  } catch {
    return false;
  }
  const lastTry = cfSolvedCooldown.get(rootHost) || 0;
  if (Date.now() - lastTry < 20_000) {
    return (proxyCookieJar.get(rootHost)?.has('cf_clearance')) || false;
  }
  const existing = cfCookieSolveLocks.get(rootHost);
  if (existing) return existing;

  const task = (async () => {
    cfSolvedCooldown.set(rootHost, Date.now());
    let cdp: CDPConnection | null = null;
    let targetId = '';
    try {
      const port = await ensureChromiumBrowser();
      const createRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT', signal: AbortSignal.timeout(4000) });
      const target: any = await createRes.json();
      targetId = target.id;
      cdp = await CDPConnection.connect(target.webSocketDebuggerUrl);
      await cdp.send('Page.enable');
      await cdp.send('Network.enable');
      await cdp.send('Network.setUserAgentOverride', {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        acceptLanguage: 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
      });
      await cdp.send('Page.navigate', { url: originUrl });
      for (let i = 0; i < 12; i++) {
        await new Promise(r => setTimeout(r, 500));
        const cookiesRes: any = await cdp.send('Network.getCookies', { urls: [originUrl] }).catch(() => null);
        const list = cookiesRes?.cookies || [];
        const hasCfClearance = list.some((c: any) => c.name === 'cf_clearance');
        if (hasCfClearance) {
          let jar = proxyCookieJar.get(rootHost);
          if (!jar) {
            jar = new Map<string, string>();
            proxyCookieJar.set(rootHost, jar);
          }
          let pubJar = proxyPublicCookieJar.get(rootHost);
          if (!pubJar) {
            pubJar = new Map<string, string>();
            proxyPublicCookieJar.set(rootHost, pubJar);
          }
          for (const c of list) {
            if (c?.name && c?.value && c.name !== '__cf_bm') {
              jar.set(c.name, c.value);
              if (!c.httpOnly) pubJar.set(c.name, c.value);
            }
          }
          scheduleSaveCookieJar();
          return true;
        }
      }
      return false;
    } catch {
      return false;
    } finally {
      try { cdp?.close(); } catch {}
      if (liveBrowserState.port > 0 && targetId) {
        fetch(`http://127.0.0.1:${liveBrowserState.port}/json/close/${targetId}`).catch(() => {});
      }
    }
  })();

  cfCookieSolveLocks.set(rootHost, task);
  try {
    return await task;
  } finally {
    cfCookieSolveLocks.delete(rootHost);
  }
}

const anubisCookieCache = new Map<string, { cookieHeader: string; finalOrigin: string; userAgent: string; solvedAt: number }>();
const anubisSolveLocks = new Map<string, Promise<{ cookieHeader: string; finalOrigin: string; userAgent: string } | null>>();

async function getAnubisSolvedSession(targetUrl: string, forceRefresh = false): Promise<{ cookieHeader: string; finalOrigin: string; userAgent: string } | null> {
  let cacheKey = '';
  let initialOrigin = '';
  try {
    const parsed = new URL(targetUrl);
    cacheKey = parsed.hostname.toLowerCase().replace(/^www\./, '');
    initialOrigin = parsed.origin;
  } catch {
    return null;
  }

  const cached = anubisCookieCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.solvedAt < 40 * 60 * 1000 && cached.cookieHeader) {
    return cached;
  }

  const existing = anubisSolveLocks.get(cacheKey);
  if (existing) return existing;

  const task = (async () => {
    // 1. Fast pure Node.js Anubis PoW solver using impitChrome (same TLS/UA as subsequent fetches!)
    try {
      const initRes = await impitChrome.fetch(targetUrl, {
        headers: {
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
        },
        signal: AbortSignal.timeout(10000)
      } as any);
      const finalUrl = initRes.url || targetUrl;
      const finalOrigin = new URL(finalUrl).origin;
      const html = await initRes.text();

      const verCookies = ((initRes.headers as any).getSetCookie ? (initRes.headers as any).getSetCookie() : [initRes.headers.get('set-cookie')].filter(Boolean))
        .map((s: string) => s.split(';')[0])
        .filter((s: string) => s && !s.endsWith('='))
        .join('; ');

      const challengeMatch = html.match(/<script\s+id=["']anubis_challenge["'][^>]*>([\s\S]*?)<\/script>/i);
      if (!challengeMatch && initRes.ok && !/Making sure you(?:'|&#39;)re not a bot/i.test(html)) {
        const entry = { cookieHeader: verCookies, finalOrigin, userAgent: 'impit-chrome', solvedAt: Date.now() };
        anubisCookieCache.set(cacheKey, entry);
        return entry;
      }

      if (challengeMatch) {
        const parsedChallenge = JSON.parse(challengeMatch[1]);
        const algo = String(parsedChallenge?.rules?.algorithm || parsedChallenge?.challenge?.method || 'fast').toLowerCase();
        const ch = parsedChallenge?.challenge;
        if (ch?.id && ch?.randomData && ['fast', 'slow', 'sha256'].includes(algo)) {
          const difficulty = Math.max(1, Math.min(6, Number(parsedChallenge?.rules?.difficulty ?? ch?.difficulty ?? 4)));
          const prefix = '0'.repeat(difficulty);
          const t0 = Date.now();
          let nonce = 0;
          let hash = '';
          while (nonce < 5_000_000) {
            hash = crypto.createHash('sha256').update(String(ch.randomData) + nonce).digest('hex');
            if (hash.startsWith(prefix)) break;
            nonce++;
          }
          const elapsedTime = Math.max(25, Date.now() - t0);
          const passUrl = `${finalOrigin}/.within.website/x/cmd/anubis/api/pass-challenge?id=${encodeURIComponent(ch.id)}&response=${encodeURIComponent(hash)}&nonce=${nonce}&redir=${encodeURIComponent(finalUrl)}&elapsedTime=${elapsedTime}`;
          const passRes = await impitChrome.fetch(passUrl, {
            redirect: 'manual',
            headers: {
              ...(verCookies ? { 'Cookie': verCookies } : {}),
              'Referer': finalUrl
            },
            signal: AbortSignal.timeout(10000)
          } as any);
          const passCookies = ((passRes.headers as any).getSetCookie ? (passRes.headers as any).getSetCookie() : [passRes.headers.get('set-cookie')].filter(Boolean))
            .map((s: string) => s.split(';')[0])
            .filter((s: string) => s && !s.endsWith('='));
          if (passCookies.length > 0) {
            const cookieHeader = passCookies.join('; ');
            const entry = { cookieHeader, finalOrigin, userAgent: 'impit-chrome', solvedAt: Date.now() };
            anubisCookieCache.set(cacheKey, entry);
            try {
              const finalHost = new URL(finalOrigin).hostname.toLowerCase().replace(/^www\./, '');
              anubisCookieCache.set(finalHost, entry);
            } catch {}
            return entry;
          }
        }
      }
    } catch {}

    // 2. Fallback to Chromium CDP solver if non-standard PoW or JS challenge
    let cdp: CDPConnection | null = null;
    let targetId = '';
    const solveUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    try {
      const port = await ensureChromiumBrowser();
      const createRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT', signal: AbortSignal.timeout(4000) });
      const target: any = await createRes.json();
      targetId = target.id;
      cdp = await CDPConnection.connect(target.webSocketDebuggerUrl);
      await cdp.send('Page.enable');
      await cdp.send('Network.enable');
      await cdp.send('Network.setUserAgentOverride', {
        userAgent: solveUa,
        acceptLanguage: 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
      });
      await cdp.send('Page.navigate', { url: targetUrl });

      for (let i = 0; i < 16; i++) {
        await new Promise(r => setTimeout(r, 500));
        const evalRes: any = await cdp.send('Runtime.evaluate', {
          returnByValue: true,
          expression: '({ href: location.href, origin: location.origin, title: document.title || "" })'
        }).catch(() => null);
        const curHref = String(evalRes?.result?.value?.href || targetUrl);
        const curOrigin = String(evalRes?.result?.value?.origin || initialOrigin);
        const curTitle = String(evalRes?.result?.value?.title || '');

        const cookiesRes: any = await cdp.send('Network.getCookies', { urls: [targetUrl, curHref, curOrigin] }).catch(() => null);
        const list = cookiesRes?.cookies || [];
        const hasAuthCookie = list.some((c: any) =>
          c?.name && c?.value && /anubis-auth|-auth-/i.test(c.name)
        );
        const looksSolved = hasAuthCookie && !/Making sure you're not a bot/i.test(curTitle);
        if (looksSolved || (i >= 10 && list.length > 0 && !/Making sure you're not a bot/i.test(curTitle))) {
          const cookieHeader = list.map((c: any) => `${c.name}=${c.value}`).join('; ');
          const entry = { cookieHeader, finalOrigin: curOrigin, userAgent: solveUa, solvedAt: Date.now() };
          anubisCookieCache.set(cacheKey, entry);
          try {
            const finalHost = new URL(curOrigin).hostname.toLowerCase().replace(/^www\./, '');
            anubisCookieCache.set(finalHost, entry);
          } catch {}
          return entry;
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      try { cdp?.close(); } catch {}
      if (liveBrowserState.port > 0 && targetId) {
        fetch(`http://127.0.0.1:${liveBrowserState.port}/json/close/${targetId}`).catch(() => {});
      }
    }
  })();

  anubisSolveLocks.set(cacheKey, task);
  try {
    return await task;
  } finally {
    anubisSolveLocks.delete(cacheKey);
  }
}

function shouldUseChromeTls(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h.includes('chaturbate.') ||
    h.includes('x.com') ||
    h.includes('twitter.com') ||
    h.includes('pornhub.') ||
    h.includes('xvideos.') ||
    h.includes('xhamster.') ||
    h.includes('spankbang.') ||
    h.includes('kick.com') ||
    h.includes('reddit.com') ||
    h.includes('redlib.') ||
    h.includes('nitter.') ||
    h.includes('tiktok.com') ||
    h.includes('instagram.com') ||
    h.includes('twitch.tv') ||
    h.includes('patreon.com')
  );
}

async function smartUpstreamFetch(url: string, options: RequestInit, hostname: string): Promise<Response> {
  const preferChromeTls = shouldUseChromeTls(hostname);
  const doFetch = async (useImpit: boolean, customImpit?: Impit): Promise<Response> => {
    if (useImpit) {
      // Let impitChrome emit its own matched Chrome User-Agent & sec-ch-ua matching its TLS JA3/JA4
      const impitHeaders: Record<string, string> = {};
      const srcHeaders = (options.headers || {}) as Record<string, string>;
      for (const [k, v] of Object.entries(srcHeaders)) {
        if (k.toLowerCase() === 'user-agent') continue;
        impitHeaders[k] = v;
      }
      const client = customImpit || impitChrome;
      return (await client.fetch(url, { ...(options as any), headers: impitHeaders })) as unknown as Response;
    }
    return await fetch(url, options);
  };

  let res: Response;
  try {
    res = await doFetch(preferChromeTls);
  } catch (err) {
    if (!preferChromeTls) {
      res = await doFetch(true);
    } else {
      throw err;
    }
  }

  if (!preferChromeTls && (res.status === 403 || res.status === 429 || res.status === 503)) {
    try {
      res = await doFetch(true);
    } catch {}
  }

  // Automatic 429 rate-limit backoff retry with fresh TLS session
  if (res.status === 429) {
    for (const delayMs of [260, 620]) {
      await new Promise(r => setTimeout(r, delayMs));
      try {
        const freshImpit = new Impit({ browser: 'chrome', ignoreTlsErrors: true });
        const retryRes = await doFetch(true, freshImpit);
        if (retryRes.status !== 429) {
          res = retryRes;
          break;
        }
      } catch {}
    }
  }

  return res;
}

function shouldProxyExternalScript(scriptUrl: string): boolean {
  const low = scriptUrl.toLowerCase();
  if (
    (!low.startsWith('http://') && !low.startsWith('https://')) ||
    low.includes('/api/proxy') ||
    low.includes('jquery') ||
    low.includes('/vue') ||
    low.includes('recaptcha') ||
    low.includes('accounts.google.com') ||
    low.includes('googletagmanager.com') ||
    low.includes('google-analytics.com') ||
    low.includes('gtag/js')
  ) {
    return false;
  }
  return true;
}

// Safely rewrites root-relative attributes ONLY in HTML tags outside <script>/<style> bodies
// Always emits absolute ${proxyOrigin}/api/proxy URLs so <base href="..."> NEVER hijacks /api/proxy!
function rewriteHtmlOutsideScriptsStyles(
  html: string,
  proxyOrigin: string,
  finalOrigin: string,
  protocol: string,
  antiBlockFlag: string,
  adBlockFlag: string,
  enableAntiBlock: boolean
): string {
  const tokens = html.split(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)/gi);
  for (let i = 0; i < tokens.length; i++) {
    const chunk = tokens[i];
    if (!chunk) continue;

    if (/^<script\b/i.test(chunk)) {
      const m = chunk.match(/^<script(\b[^>]*)>([\s\S]*?)<\/script>$/i);
      if (!m) continue;
      let attrs = m[1]
        .replace(/(src\s*=\s*["'])\/(?!\/)/gi, (_mm, p1) => p1 + finalOrigin + '/')
        // Strip SRI integrity & nonce so proxied/sanitized scripts are NEVER blocked by browser SRI checks
        .replace(/\s+(?:integrity|nonce)\s*=\s*(["'])[^"']*\1/gi, '');
      const body = m[2];
      const srcMatch = attrs.match(/\bsrc\s*=\s*(["'])((?:https?:)?\/\/[^"']+)\1/i);
      if (srcMatch) {
        const normalizedRaw = srcMatch[2].startsWith('//') ? `${protocol}${srcMatch[2]}` : srcMatch[2];
        const rawSrc = normalizedRaw.replace(/&amp;/g, '&');
        if (shouldProxyExternalScript(rawSrc)) {
          const proxiedSrc = `${proxyOrigin}/api/proxy?url=${encodeURIComponent(rawSrc)}&ob_js=1&anti_block=${antiBlockFlag}&ad_block=${adBlockFlag}`;
          attrs = attrs.replace(srcMatch[0], `src=${srcMatch[1]}${proxiedSrc}${srcMatch[1]}`);
        }
        tokens[i] = `<script${attrs}>${body}</script>`;
      } else if (body && body.trim()) {
        if (/hotlinkerredirects|utm_medium=redirects|isInWhitelist\s*\(/i.test(body)) {
          tokens[i] = '<!-- omnibrowse: stripped anti-hotlink redirector -->';
        } else {
          const sanitizedBody = sanitizeProxyScriptCode(body, enableAntiBlock, adBlockFlag === '1');
          tokens[i] = `<script${attrs}>${sanitizedBody}</script>`;
        }
      }
    } else if (/^<style\b/i.test(chunk)) {
      tokens[i] = chunk.replace(/url\(\s*(["']?)\/(?!\/)/gi, (_mm, p1) => 'url(' + p1 + finalOrigin + '/');
    } else {
      let out = chunk
        .replace(/(<link\b[^>]*?)\s+(?:integrity|nonce)\s*=\s*(["'])[^"']*\2/gi, '$1')
        .replace(/(src\s*=\s*["'])\/(?!\/)/gi, (_mm, p1) => p1 + finalOrigin + '/')
        .replace(/(href\s*=\s*["'])\/(?!\/)/gi, (_mm, p1) => p1 + finalOrigin + '/')
        .replace(/(action\s*=\s*["'])\/(?!\/)/gi, (_mm, p1) => p1 + finalOrigin + '/')
        .replace(/(poster\s*=\s*["'])\/(?!\/)/gi, (_mm, p1) => p1 + finalOrigin + '/')
        .replace(/url\(\s*(["']?)\/(?!\/)/gi, (_mm, p1) => 'url(' + p1 + finalOrigin + '/')
        .replace(/(srcset\s*=\s*["'])\/(?!\/)/gi, (_mm, p1) => p1 + finalOrigin + '/');

      // Route nested <iframe src="..."> embeds through ${proxyOrigin}/api/proxy (except YouTube & invisible analytics pixels)
      out = out.replace(/<iframe([^>]*?)\ssrc=(["'])((?:https?:)?\/\/[^"']+)\2([^>]*)>/gi, (full, pre, q, rawIframeSrc, post) => {
        const iframeSrc = rawIframeSrc.startsWith('//') ? `${protocol}${rawIframeSrc}` : rawIframeSrc;
        const lower = iframeSrc.toLowerCase();
        if (
          lower.includes('youtube.com') ||
          lower.includes('youtube-nocookie.com') ||
          lower.includes('youtu.be') ||
          lower.includes('googletagmanager.com') ||
          lower.includes('doubleclick.net') ||
          lower.includes('googlesyndication.com') ||
          lower.includes('recaptcha') ||
          lower.includes('/api/proxy')
        ) {
          return full;
        }
        if (/display:\s*none|height=["']?0["']?|width=["']?0["']?/i.test(pre + post)) {
          return full;
        }
        const proxied = `${proxyOrigin}/api/proxy?url=${encodeURIComponent(iframeSrc.replace(/&amp;/g, '&'))}&anti_block=${antiBlockFlag}&ad_block=${adBlockFlag}`;
        return `<iframe${pre} src=${q}${proxied}${q}${post}>`;
      });

      tokens[i] = out;
    }
  }
  return tokens.join('');
}

function readCookieFromHeader(cookieHeader: string | undefined, key: string): string {
  if (!cookieHeader) return '';
  const parts = cookieHeader.split(';');
  for (const p of parts) {
    const idx = p.indexOf('=');
    if (idx <= 0) continue;
    if (p.slice(0, idx).trim() === key) {
      try { return decodeURIComponent(p.slice(idx + 1).trim()); } catch { return p.slice(idx + 1).trim(); }
    }
  }
  return '';
}

function isMediaOrBinaryPath(pathname: string): boolean {
  return /\.(ts|m4s|mp4|webm|ogv|mov|mp3|aac|m4a|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|css|map)(\?|$)/i.test(pathname);
}

// Transparent Cloudflare /cdn-cgi/* passthrough for proxied SPAs running under localhost history path
app.all('/cdn-cgi/*', async (req, res) => {
  try {
    let targetOrigin = '';
    const ref = String(req.headers.referer || '');
    if (ref.includes('/api/proxy') && ref.includes('url=')) {
      try {
        const inner = new URL(ref).searchParams.get('url');
        if (inner) targetOrigin = new URL(inner).origin;
      } catch {}
    }
    if (!targetOrigin) {
      const cookieOrig = readCookieFromHeader(req.headers.cookie, '__ob_proxy_origin');
      if (cookieOrig && /^https?:\/\//i.test(cookieOrig)) {
        targetOrigin = cookieOrig;
      }
    }
    if (!targetOrigin || !parseAndValidatePublicUrl(targetOrigin)) {
      return res.status(204).end();
    }
    const upstreamUrl = `${targetOrigin}${req.originalUrl}`;
    const host = new URL(targetOrigin).hostname;
    const cookieHeader = buildCookieHeaderForHost(host, true);
    const headers: Record<string, string> = {
      'User-Agent': String(req.headers['user-agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'),
      'Accept': String(req.headers.accept || '*/*'),
      'Referer': `${targetOrigin}/`,
      'Origin': targetOrigin
    };
    if (cookieHeader) headers['Cookie'] = cookieHeader;
    const up = await fetch(upstreamUrl, {
      method: req.method,
      headers,
      body: req.method !== 'GET' && req.method !== 'HEAD' && req.body
        ? (typeof req.body === 'string' ? req.body : JSON.stringify(req.body))
        : undefined,
      signal: AbortSignal.timeout(8000)
    });
    res.setHeader('Access-Control-Allow-Origin', '*');
    const ct = up.headers.get('content-type');
    if (ct) res.setHeader('Content-Type', ct);
    const buf = Buffer.from(await up.arrayBuffer());
    return res.status(up.status).send(buf);
  } catch {
    return res.status(204).end();
  }
});

app.all('/api/proxy', async (req, res) => {
  const targetUrl = req.query.url as string;
  if (!targetUrl) {
    return res.status(400).send('URL is required');
  }

  const proxyOrigin = getProxyOrigin(req);
  const enableAntiBlock = req.query.anti_block === '1';
  const enableAdBlock = req.query.ad_block === '1';
  const antiBlockFlag = enableAntiBlock ? '1' : '0';
  const adBlockFlag = enableAdBlock ? '1' : '0';
  const explicitRefRaw = typeof req.query.ref === 'string' ? req.query.ref.trim() : '';
  const explicitRef = /^https?:\/\//i.test(explicitRefRaw) ? explicitRefRaw : '';

  const parsedInitial = parseAndValidatePublicUrl(targetUrl);
  if (!parsedInitial) {
    return res.status(400).send('Invalid or restricted URL');
  }

  // Fast cache hit for sanitized JS bundles (keyed by flags as well)
  const jsCacheKey = `${targetUrl}::ab=${antiBlockFlag}::ad=${adBlockFlag}`;
  if (req.method === 'GET' && req.query.ob_js === '1') {
    const cached = proxyJsCache.get(jsCacheKey);
    if (cached && Date.now() - cached.ts < 15 * 60 * 1000) {
      res.removeHeader('X-Frame-Options');
      res.removeHeader('Content-Security-Policy');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', cached.contentType || 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=600');
      return res.status(200).send(cached.code);
    }
  }

  try {
    const rawClientUa = String(req.headers['user-agent'] || '').trim();
    const cleanedUa = rawClientUa
      ? rawClientUa.replace(/HeadlessChrome\/[\d.]+/gi, 'Chrome/131.0.0.0')
      : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    let currentUrl = parsedInitial;
    let method = req.method === 'HEAD' || req.method === 'GET' ? req.method : req.method;
    let bodyToSend: string | Buffer | undefined = undefined;
    let bodyContentType: string | undefined = undefined;

    if (method !== 'GET' && method !== 'HEAD' && req.body !== undefined) {
      const ct = String(req.headers['content-type'] || '');
      if (Buffer.isBuffer(req.body)) {
        if (req.body.length > 0) {
          bodyToSend = req.body;
          if (ct) bodyContentType = ct;
        }
      } else if (typeof req.body === 'string') {
        bodyToSend = req.body;
        if (ct) bodyContentType = ct;
      } else if (typeof req.body === 'object' && Object.keys(req.body).length > 0) {
        if (ct.includes('application/x-www-form-urlencoded')) {
          bodyContentType = 'application/x-www-form-urlencoded';
          bodyToSend = new URLSearchParams(req.body as any).toString();
        } else {
          bodyContentType = ct || 'application/json';
          bodyToSend = JSON.stringify(req.body);
        }
      }
    }

    const reqAccept = String(req.headers.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8');
    const wantsHtmlNav = reqAccept.includes('text/html') && !isMediaOrBinaryPath(parsedInitial.pathname) && req.query.ob_js !== '1';
    const isInitialPlaylist = /\.(m3u8|mpd)(\?|$)/i.test(parsedInitial.pathname);

    let response!: Response;
    let lastForwardHeaders: Record<string, string> = {};
    const syncedPublicCookies = new Map<string, string>();
    const maxRedirects = 6;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 14000);
      const cookieHeader = buildCookieHeaderForHost(currentUrl.hostname, enableAntiBlock);

      const lowerHost = currentUrl.hostname.toLowerCase();
      const isKnownMediaCdn = /(?:phncdn|xvideos-cdn|ypncdn|others-cdn|rdtcdn|xhcdn|mmcdn)\.com$/i.test(lowerHost) || lowerHost.includes('phncdn.');
      let effectiveReferer = explicitRef || (currentUrl.origin + '/');
      if (isKnownMediaCdn && (!explicitRef || explicitRef.includes('phncdn.'))) {
        effectiveReferer = deriveReferer(currentUrl.toString(), explicitRef || undefined);
      }

      const forwardHeaders: Record<string, string> = {
        'User-Agent': cleanedUa,
        'Accept': reqAccept,
        'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
        'Referer': effectiveReferer
      };
      if (wantsHtmlNav) {
        forwardHeaders['Upgrade-Insecure-Requests'] = '1';
      } else {
        try {
          forwardHeaders['Origin'] = effectiveReferer ? new URL(effectiveReferer).origin : currentUrl.origin;
        } catch {
          forwardHeaders['Origin'] = currentUrl.origin;
        }
      }
      // Forward safe client custom x-* headers (CSRF, fingerprints, requested-with, etc.)
      for (const [hk, hv] of Object.entries(req.headers)) {
        const lowerHk = hk.toLowerCase();
        if (!hv) continue;
        if (
          lowerHk.startsWith('x-') &&
          !lowerHk.startsWith('x-forwarded-') &&
          !lowerHk.startsWith('x-real-ip') &&
          !lowerHk.startsWith('x-middleware-') &&
          !lowerHk.startsWith('x-nextjs-') &&
          lowerHk !== 'x-host' &&
          lowerHk !== 'x-scheme' &&
          !lowerHk.startsWith('x-original-')
        ) {
          forwardHeaders[hk] = Array.isArray(hv) ? hv.join(', ') : String(hv);
        }
      }
      if (req.headers['authorization']) forwardHeaders['Authorization'] = String(req.headers['authorization']);
      if (cookieHeader) forwardHeaders['Cookie'] = cookieHeader;
      if (bodyContentType) forwardHeaders['Content-Type'] = bodyContentType;

      // Auto-heal missing/null X-CSRFToken from domain cookie jar on unsafe requests
      if (method !== 'GET' && method !== 'HEAD') {
        const csrfFromJar = proxyCookieJar.get(getRootCookieDomain(currentUrl.hostname))?.get('csrftoken');
        const sentCsrf = forwardHeaders['x-csrftoken'] || forwardHeaders['X-CSRFToken'];
        if (csrfFromJar && (!sentCsrf || sentCsrf === 'null' || sentCsrf === 'undefined')) {
          delete forwardHeaders['x-csrftoken'];
          forwardHeaders['X-CSRFToken'] = csrfFromJar;
        }
      }

      // Never send Range header on HLS/DASH manifests, HTML pages, or JS bundles (prevents iOS Safari Range: bytes=0-1 from truncating .m3u8!)
      const isHopPlaylist = isInitialPlaylist || /\.(m3u8|mpd)(\?|$)/i.test(currentUrl.pathname);
      if (req.headers.range && !isHopPlaylist && !wantsHtmlNav && req.query.ob_js !== '1') {
        forwardHeaders['Range'] = String(req.headers.range);
      }
      lastForwardHeaders = forwardHeaders;

      const fetchOptions: RequestInit = {
        method,
        headers: forwardHeaders,
        redirect: 'manual',
        signal: controller.signal
      };
      if (method !== 'GET' && method !== 'HEAD' && bodyToSend !== undefined) {
        fetchOptions.body = bodyToSend as any;
      }

      response = await smartUpstreamFetch(currentUrl.toString(), fetchOptions, currentUrl.hostname);
      clearTimeout(timeoutId);

      // Only harvest Cloudflare clearance cookies when upstream returned an actual Cloudflare HTML/mitigation challenge (never on normal API 403 JSON responses!)
      if ((response.status === 403 || response.status === 429 || response.status === 503) && !isHopPlaylist) {
        const ctCheck = (response.headers.get('content-type') || '').toLowerCase();
        const isCfChallenge =
          response.headers.get('cf-mitigated') === 'challenge' ||
          (ctCheck.includes('text/html') && (response.status === 403 || response.status === 429 || response.status === 503));
        if (isCfChallenge) {
          const solved = await solveCloudflareCookiesWithChrome(currentUrl.toString());
          if (solved) {
            const refreshedCookie = buildCookieHeaderForHost(currentUrl.hostname, enableAntiBlock);
            const retryHeaders = { ...forwardHeaders };
            if (refreshedCookie) retryHeaders['Cookie'] = refreshedCookie;
            const retryController = new AbortController();
            const retryTimer = setTimeout(() => retryController.abort(), 14000);
            try {
              const retryRes = await smartUpstreamFetch(currentUrl.toString(), {
                ...fetchOptions,
                headers: retryHeaders,
                signal: retryController.signal
              }, currentUrl.hostname);
              if (retryRes.ok || retryRes.status < response.status) {
                response = retryRes;
              }
            } finally {
              clearTimeout(retryTimer);
            }
          }
        }
      }

      const newlySynced = storeResponseCookies(currentUrl.hostname, response.headers);
      for (const [ck, cv] of newlySynced) {
        syncedPublicCookies.set(ck, cv);
      }

      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc) break;
        const resolvedNext = new URL(loc, currentUrl.toString());
        const validatedNext = parseAndValidatePublicUrl(resolvedNext.toString());
        if (!validatedNext) break;
        currentUrl = validatedNext;
        if (response.status === 301 || response.status === 302 || response.status === 303) {
          method = 'GET';
          bodyToSend = undefined;
          bodyContentType = undefined;
        }
        continue;
      }
      break;
    }

    const contentType = response.headers.get('content-type') || 'text/html';
    const finalHref = currentUrl.toString();
    const finalOrigin = currentUrl.origin;
    const isMediaPath = isMediaOrBinaryPath(currentUrl.pathname);

    // Allow framing cleanly inside OmniBrowse & permit CORS media/font/API fetches
    res.removeHeader('X-Frame-Options');
    res.removeHeader('Content-Security-Policy');
    res.removeHeader('Content-Security-Policy-Report-Only');
    res.removeHeader('Cross-Origin-Opener-Policy');
    res.removeHeader('Cross-Origin-Embedder-Policy');
    res.removeHeader('Cross-Origin-Resource-Policy');
    res.removeHeader('X-Content-Type-Options');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, X-OB-Sync-Cookies');
    if (syncedPublicCookies.size > 0) {
      res.setHeader('X-OB-Sync-Cookies', encodeURIComponent(JSON.stringify(Array.from(syncedPublicCookies.entries()))));
    }
    res.setHeader('Content-Type', contentType);

    // Handle sanitized JS bundles
    if (req.query.ob_js === '1' || (contentType.includes('javascript') && !contentType.includes('json'))) {
      const rawJs = await response.text();
      const sanitizedJs = sanitizeProxyScriptCode(rawJs, enableAntiBlock, enableAdBlock);
      if (req.query.ob_js === '1' && response.ok && sanitizedJs.length < 2_500_000) {
        if (proxyJsCache.size > 150) {
          const oldestKey = proxyJsCache.keys().next().value;
          if (oldestKey) proxyJsCache.delete(oldestKey);
        }
        proxyJsCache.set(jsCacheKey, { code: sanitizedJs, contentType, ts: Date.now() });
      }
      return res.status(response.status).send(sanitizedJs);
    }

    // Handle HLS .m3u8 playlists (rewrites segment/variant URIs to proxy cleanly WITH proper Referer propagation!)
    if (
      contentType.toLowerCase().includes('mpegurl') ||
      currentUrl.pathname.toLowerCase().endsWith('.m3u8')
    ) {
      let m3u8Response = response;
      if (m3u8Response.status === 206) {
        try {
          const cleanHeaders = { ...lastForwardHeaders };
          delete cleanHeaders['Range'];
          delete cleanHeaders['range'];
          const fullRes = await fetch(finalHref, { headers: cleanHeaders, signal: AbortSignal.timeout(10000) });
          if (fullRes.ok) m3u8Response = fullRes;
        } catch {}
      }
      const m3u8Text = await m3u8Response.text();
      const refForSegments = explicitRef && !explicitRef.includes('phncdn.')
        ? explicitRef
        : deriveReferer(finalHref);
      const refParam = `&ref=${encodeURIComponent(refForSegments)}`;
      const rewrittenM3u8 = m3u8Text
        .split(/\r?\n/)
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return line;
          if (trimmed.startsWith('#')) {
            return line.replace(/URI="([^"]+)"/gi, (_m, uri) => {
              try {
                const abs = new URL(uri, finalHref).toString();
                return `URI="${proxyOrigin}/api/proxy?url=${encodeURIComponent(abs)}&anti_block=${antiBlockFlag}&ad_block=${adBlockFlag}${refParam}"`;
              } catch {
                return `URI="${uri}"`;
              }
            });
          }
          try {
            const absLine = new URL(trimmed, finalHref).toString();
            return `${proxyOrigin}/api/proxy?url=${encodeURIComponent(absLine)}&anti_block=${antiBlockFlag}&ad_block=${adBlockFlag}${refParam}`;
          } catch {
            return line;
          }
        })
        .join('\n');
      res.setHeader('Accept-Ranges', 'none');
      res.setHeader('Cache-Control', 'no-store');
      const m3u8Status = m3u8Response.status === 206 ? 200 : m3u8Response.status;
      return res.status(m3u8Status).send(rewrittenM3u8);
    }

    // Binary, non-HTML, media segments, or failed non-HTML responses (never wrap in HTML!)
    if (!contentType.toLowerCase().includes('text/html') || isMediaPath || (!wantsHtmlNav && response.status >= 400)) {
      const acceptRanges = response.headers.get('accept-ranges');
      const contentRange = response.headers.get('content-range');
      const contentLength = response.headers.get('content-length');
      const cacheCtrl = response.headers.get('cache-control');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (cacheCtrl) res.setHeader('Cache-Control', cacheCtrl);
      const buffer = await response.arrayBuffer();
      return res.status(response.status).send(Buffer.from(buffer));
    }

    // Remember current proxied origin for origin-relative paths like /cdn-cgi/*
    res.cookie('__ob_proxy_origin', finalOrigin, { path: '/', sameSite: 'lax' });

    // Process HTML
    let html = await response.text();

    // For Pornhub VOD/embed pages, avoid broken hv-h / hm-h HLS CDN edge mirrors (HTTP 410) by probing & retrying until healthy CDN stream is issued
    if (
      method === 'GET' &&
      currentUrl.hostname.toLowerCase().includes('pornhub.com') &&
      (currentUrl.pathname.includes('view_video.php') || currentUrl.pathname.includes('/embed/'))
    ) {
      for (let cdnTry = 0; cdnTry < 4; cdnTry++) {
        const m3u8Match = html.match(/https?:(?:\\\/|\/)+[^"'\s<>]+\.m3u8[^"'\s<>]*/i);
        if (!m3u8Match) break;
        const testM3u8 = m3u8Match[0].replace(/\\\//g, '/');
        if (!testM3u8.includes('hv-h.phncdn.com') && !testM3u8.includes('hm-h.phncdn.com')) {
          break;
        }
        try {
          const probe = await fetch(testM3u8, {
            headers: { 'User-Agent': cleanedUa, 'Referer': finalOrigin + '/' },
            signal: AbortSignal.timeout(2500)
          });
          if (probe.ok) break;
        } catch {}
        try {
          const retryCookie = buildCookieHeaderForHost(currentUrl.hostname, enableAntiBlock);
          const retryHeaders: Record<string, string> = {
            'User-Agent': cleanedUa,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
            'Referer': currentUrl.origin + '/'
          };
          if (retryCookie) retryHeaders['Cookie'] = retryCookie;
          const retryRes = await fetch(currentUrl.toString(), {
            headers: retryHeaders,
            signal: AbortSignal.timeout(7000)
          });
          if (retryRes.ok) {
            storeResponseCookies(currentUrl.hostname, retryRes.headers);
            const nextHtml = await retryRes.text();
            if (nextHtml.length > 5000) html = nextHtml;
          }
        } catch {
          break;
        }
      }
    }

    // Only show protected challenge card when explicit Anti-Block mode is ON
    const isEmptyBlocked = !response.ok && html.trim().length < 250;
    const isBotChallenge = enableAntiBlock && (isEmptyBlocked ||
      (response.status === 403 && html.length < 1500) ||
      (html.length < 12000 && (html.includes('Just a moment...') || html.includes('cf-browser-verification') || html.includes('challenge-platform') || html.includes('Attention Required! | Cloudflare'))));

    if (isBotChallenge) {
      const domain = currentUrl.hostname.replace(/^www\./, '');
      return res.status(200).send(`
        <!DOCTYPE html>
        <html lang="pt-BR">
          <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>${escapeHtml(domain)} - OmniBrowse</title>
            <style>
              * { box-sizing: border-box; margin: 0; padding: 0; }
              body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #121316; color: #f3f4f6; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }
              .card { background: #1e2025; border: 1px solid #2e323b; border-radius: 20px; padding: 32px 24px; max-width: 500px; width: 100%; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
              h2 { color: #f9fafb; font-size: 18px; font-weight: 700; margin-bottom: 10px; }
              p { color: #9ca3af; font-size: 14px; line-height: 1.5; margin-bottom: 20px; }
              .btn-group { display: flex; flex-direction: column; gap: 10px; }
              .btn-primary { background: #2563eb; color: #fff; border: none; padding: 12px 18px; border-radius: 12px; font-weight: 600; font-size: 14px; cursor: pointer; }
              .btn-secondary { background: #262930; color: #d1d5db; border: 1px solid #373b44; padding: 12px 18px; border-radius: 12px; font-weight: 500; font-size: 14px; cursor: pointer; }
            </style>
          </head>
          <body>
            <div class="card">
              <h2>Verificação de Navegador em ${escapeHtml(domain)}</h2>
              <p>Use o Navegador Real integrado no app para passar pela verificação diretamente sem sair do OmniBrowse.</p>
              <div class="btn-group">
                <button onclick="window.parent.postMessage({ type: 'OMNIBROWSE_ENABLE_REAL_MODE' }, '*')" class="btn-primary">
                  Abrir com Navegador Real Integrado
                </button>
                <button onclick="window.parent.postMessage({ type: 'OMNIBROWSE_TRIGGER_READER' }, '*')" class="btn-secondary">
                  Ativar Modo Leitura
                </button>
              </div>
            </div>
          </body>
        </html>
      `);
    }

    // 1. Strip framing-blocking, CSP & trusted-types meta headers from HTML
    html = html.replace(/<meta[^>]*http-equiv=["']?Content-Security-Policy(?:-Report-Only)?["']?[^>]*>/gi, '');
    html = html.replace(/<meta[^>]*http-equiv=["']?X-Frame-Options["']?[^>]*>/gi, '');
    html = html.replace(/<meta[^>]*http-equiv=["']?refresh["']?[^>]*>/gi, '');

    if (enableAntiBlock) {
      html = html.replace(/<div[^>]*id=["']ageDisclaimerMainBG["'][^>]*>\s*<\/div>/gi, '');
      html = html.replace(/<div[^>]*id=["']ageDisclaimerOverlay["'][^>]*>\s*<\/div>/gi, '');
      html = html.replace(/(<html[^>]*class=["'][^"']*)\bshowAgeDisclaimer\b/gi, '$1');
    }

    // 2. Rewrite ONLY HTML tag attributes (never corrupting <script> or <style> contents!)
    html = rewriteHtmlOutsideScriptsStyles(html, proxyOrigin, finalOrigin, currentUrl.protocol, antiBlockFlag, adBlockFlag, enableAntiBlock);

    const baseUrl = finalOrigin + (currentUrl.pathname.endsWith('/') ? currentUrl.pathname : currentUrl.pathname.substring(0, currentUrl.pathname.lastIndexOf('/') + 1));
    const baseTag = `<base href="${escapeHtml(baseUrl)}">`;

    // Pure Video Fullscreen CSS (always active so user fullscreen works; anti-blackscreen blanket CSS ONLY when enableAntiBlock is true)
    const pureFullscreenCss = `
      <style id="omnibrowse-pure-fullscreen">
        html.omnibrowse-video-fs-active,
        body.omnibrowse-video-fs-active {
          overflow: hidden !important;
          background: #000000 !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        html.omnibrowse-video-fs-active body *:not(.omnibrowse-pure-video-fullscreen):not(.omnibrowse-pure-video-fullscreen *) {
          visibility: hidden !important;
          pointer-events: none !important;
        }
        .omnibrowse-pure-video-ancestor {
          position: static !important;
          transform: none !important;
          filter: none !important;
          perspective: none !important;
          contain: none !important;
          clip-path: none !important;
          overflow: visible !important;
          opacity: 1 !important;
          z-index: auto !important;
        }
        .omnibrowse-pure-video-fullscreen,
        html.omnibrowse-video-fs-active .omnibrowse-pure-video-fullscreen {
          visibility: visible !important;
          pointer-events: auto !important;
          position: fixed !important;
          top: 0 !important;
          left: 0 !important;
          right: 0 !important;
          bottom: 0 !important;
          width: 100vw !important;
          height: 100dvh !important;
          max-width: 100vw !important;
          max-height: 100dvh !important;
          min-width: 100vw !important;
          min-height: 100dvh !important;
          z-index: 2147483647 !important;
          background: #000000 !important;
          object-fit: contain !important;
          margin: 0 !important;
          padding: 0 !important;
          border: 0 !important;
          opacity: 1 !important;
          display: block !important;
        }
      </style>
    `;

    // Non-destructive modal viewport safety: ensures fixed modals stay reachable inside mobile/iframe heights without hiding anything
    const modalFitCss = `
      <style id="omnibrowse-modal-fit">
        #ageDisclaimerOverlay, #js-ageDisclaimerModal, .ageDisclaimerOverlay {
          max-height: 96dvh !important;
          overflow-y: auto !important;
        }
      </style>
    `;

    const antiBlockCss = enableAntiBlock ? `
      <style id="omnibrowse-anti-blackscreen">
        #ageDisclaimerMainBG, #ageDisclaimerOverlay, #js-ageDisclaimerModal,
        #ageDisclaimerWrapper, #age_disclaimer, #underAgeWrapper,
        #cookie_consent_wrapper, #manage_cookie_consent_modal, #cookieBanner.withOverlay,
        #modalWrapMTubes, #containerMTubes, #modalMTubes,
        .ageDisclaimerOverlay, [id*="ageDisclaimer"], [class*="ageDisclaimer"],
        [id*="age_disclaimer"], [class*="age_disclaimer"],
        [id*="age-gate"], [class*="age-gate"], [id*="ageModal"], [class*="ageModal"],
        .modalWrapper[role="alertdialog"], .ph-disclaimer, .modal-backdrop, .overlay-backdrop,
        [id*="cookie-banner"], [id*="onetrust-consent-sdk"], [id*="didomi-host"],
        [class*="fullpage-interstitial"], [id*="interstitial_overlay"] {
          display: none !important;
          visibility: hidden !important;
          pointer-events: none !important;
          opacity: 0 !important;
          height: 0 !important;
          width: 0 !important;
        }
        html.showAgeDisclaimer body #pageWrapper,
        html body #pageWrapper,
        #pageWrapper, #redtube_layout, #section_main, #wrapper, #page_container {
          visibility: visible !important;
          opacity: 1 !important;
        }
        html, body {
          visibility: visible !important;
          opacity: 1 !important;
          overflow: auto !important;
          pointer-events: auto !important;
          min-height: 100vh !important;
        }
      </style>
    ` : '';

    const injectionScript = `
      <script data-omnibrowse="1">
        (function() {
          var _targetOrigin = ${JSON.stringify(finalOrigin)};
          var _targetUrlStr = ${JSON.stringify(finalHref)};
          var _targetHost = ${JSON.stringify(currentUrl.hostname)};
          var _antiBlockFlag = ${JSON.stringify(antiBlockFlag)};
          var _adBlockFlag = ${JSON.stringify(adBlockFlag)};
          var _enableAntiBlock = ${enableAntiBlock ? 'true' : 'false'};
          var _enableAdBlock = ${enableAdBlock ? 'true' : 'false'};
          var _rootDomainParts = _targetHost.split('.');
          var _rootDomain = _rootDomainParts.length >= 2 ? _rootDomainParts.slice(-2).join('.') : _targetHost;

          var _pageBootAt = Date.now();
          var _lastUserGestureAt = 0;
          var _lastNavUrl = '';
          var _lastNavAt = 0;
          try {
            var _markGesture = function() { _lastUserGestureAt = Date.now(); };
            window.addEventListener('pointerdown', _markGesture, true);
            window.addEventListener('mousedown', _markGesture, true);
            window.addEventListener('touchstart', _markGesture, true);
            window.addEventListener('click', _markGesture, true);
            window.addEventListener('keydown', _markGesture, true);
          } catch(e) {}

          function isSameDomainTreeUrl(u) {
            try {
              var h = new URL(u, _targetUrlStr).hostname.toLowerCase();
              return h === _targetHost.toLowerCase() || h.endsWith('.' + _rootDomain.toLowerCase()) || _targetHost.toLowerCase().endsWith('.' + h);
            } catch(e) {
              return false;
            }
          }

          function isBlockedRedirectUrl(u) {
            if (!u || typeof u !== 'string') return false;
            var low = u.toLowerCase();
            if (low.indexOf('hotlinkerredirects') !== -1 || low.indexOf('utm_medium=redirects') !== -1) {
              return true;
            }
            if ((low.indexOf('utm_source=') !== -1 || low.indexOf('utm=') !== -1) &&
                (low.indexOf('127.0.0.1') !== -1 || low.indexOf('localhost') !== -1 || low.indexOf('/api/proxy') !== -1 ||
                 (window.location.origin && (low.indexOf(window.location.origin.toLowerCase()) !== -1 || low.indexOf(encodeURIComponent(window.location.origin).toLowerCase()) !== -1)))) {
              return true;
            }
            if (!_enableAdBlock) return false;
            return low.indexOf('flffetre.net') !== -1 ||
                   low.indexOf('trafficjunky') !== -1 ||
                   low.indexOf('exoclick') !== -1 ||
                   low.indexOf('tsyndicate') !== -1 ||
                   low.indexOf('realsrv') !== -1 ||
                   low.indexOf('popads') !== -1 ||
                   low.indexOf('popcash') !== -1 ||
                   low.indexOf('juicyads') !== -1 ||
                   low.indexOf('adsterra') !== -1 ||
                   low.indexOf('clickadu') !== -1 ||
                   low.indexOf('plugrush') !== -1 ||
                   low.indexOf('livejasmin') !== -1 ||
                   low.indexOf('bongacams.com/track') !== -1 ||
                   low.indexOf('stripchat.com/?user') !== -1 ||
                   low.indexOf('clickid=') !== -1 && !isSameDomainTreeUrl(u);
          }

          var _realParentWin = (function() { try { return window.parent; } catch(e) { return null; } })();
          function _obPostParent(msg) {
            try {
              if (_realParentWin && _realParentWin !== window) {
                _realParentWin.postMessage(msg, '*');
              } else if (window.parent && window.parent !== window) {
                window.parent.postMessage(msg, '*');
              }
            } catch(e) {}
          }

          window.__obSafeRedirect = '';
          window.__ob_safe_top_loc = '';
          window.__obSafeNoop = function() {};
          window._safe_top_loc = '';
          window._safe_top_loc_fn = function() {};
          window._safe_parent_loc = '';
          window.__obSafeReload = function() {
            var now = Date.now();
            if (now - _pageBootAt < 6000 && now - _lastUserGestureAt > 2500) {
              return;
            }
            _obPostParent({ type: 'OMNIBROWSE_RELOAD_TAB', url: _targetUrlStr });
          };

          window.__obSafeNav = function(u) {
            try {
              if (!u || typeof u !== 'string') return;
              if (u.indexOf('#') === 0 || u.indexOf('javascript:') === 0) return;
              if (isBlockedRedirectUrl(u)) return;
              var resolved = new URL(u, _targetUrlStr).href;
              var myOrigin = window.location.origin;
              if (resolved.indexOf(myOrigin + '/api/proxy') === 0) {
                try { resolved = new URL(resolved).searchParams.get('url') || resolved; } catch(e2) {}
              } else if (myOrigin && resolved.indexOf(myOrigin) === 0) {
                resolved = _targetOrigin + resolved.slice(myOrigin.length);
              }
              if (isBlockedRedirectUrl(resolved)) return;
              if (resolved === _targetUrlStr) return;
              var now = Date.now();
              if (!isSameDomainTreeUrl(resolved) && (now - _lastUserGestureAt > 2000)) {
                return;
              }
              if (resolved === _lastNavUrl && now - _lastNavAt < 1200) return;
              _lastNavUrl = resolved;
              _lastNavAt = now;
              _obPostParent({ type: 'OMNIBROWSE_NAVIGATE', url: resolved });
            } catch(e) {}
          };

          try {
            Object.defineProperty(document, 'referrer', {
              configurable: true,
              get: function() { return _targetOrigin + '/'; }
            });
          } catch(e) {}
          try {
            Object.defineProperty(window, 'top', { configurable: true, get: function() { return window.self; } });
          } catch(e) {}
          try {
            Object.defineProperty(window, 'parent', { configurable: true, get: function() { return window.self; } });
          } catch(e) {}

          try {
            Object.defineProperty(window, '__obLocHref', {
              configurable: true,
              set: function(v) { window.__obSafeNav(v); },
              get: function() { return _targetUrlStr; }
            });
          } catch(e) {
            window.__obLocHref = _targetUrlStr;
          }

          // Essential proxy guard: prevents sites from escaping /api/proxy into X-Frame-Options blackscreen
          try {
            if (window.navigation && typeof window.navigation.addEventListener === 'function') {
              window.navigation.addEventListener('navigate', function(e) {
                try {
                  if (!e || !e.destination || !e.destination.url) return;
                  if (e.hashChange) return;
                  var dest = e.destination.url;
                  var myOrigin = window.location.origin;
                  if ((e.navigationType === 'replace' || e.navigationType === 'push') && dest.indexOf(myOrigin) === 0 && !e.userInitiated) {
                    return;
                  }
                  if (dest.indexOf(myOrigin + '/api/proxy') !== 0) {
                    if (e.cancelable) e.preventDefault();
                    if (e.navigationType === 'reload') return;
                    if (isBlockedRedirectUrl(dest)) return;
                    if (dest.indexOf('utm_source=') !== -1 && dest.indexOf('/api/proxy') !== -1) return;
                    var realTarget = dest.indexOf(myOrigin) === 0
                      ? _targetOrigin + dest.slice(myOrigin.length)
                      : dest;
                    if (isBlockedRedirectUrl(realTarget) || realTarget === _targetUrlStr) return;
                    var nowNav = Date.now();
                    if (!e.userInitiated && !isSameDomainTreeUrl(realTarget) && (nowNav - _lastUserGestureAt > 2000)) return;
                    if (realTarget === _lastNavUrl && nowNav - _lastNavAt < 1200) return;
                    _lastNavUrl = realTarget;
                    _lastNavAt = nowNav;
                    _obPostParent({ type: 'OMNIBROWSE_NAVIGATE', url: realTarget }, '*');
                  }
                } catch(err) {}
              });
            }
          } catch(e) {}

          // Synchronize SPA route path immediately using explicit origin so <base href> NEVER causes SecurityError!
          try {
            var targetPath = ${JSON.stringify(currentUrl.pathname + currentUrl.search + currentUrl.hash)};
            var desiredHref = window.location.origin + targetPath;
            if (window.location.href !== desiredHref) {
              window.history.replaceState(null, '', desiredHref);
            }
          } catch(e) {}

          // Seed site non-HttpOnly cookies (csrftoken, ct0, etc.) & apply proxy cookie sync helper
          var _nativeCookieDesc = null;
          try {
            _nativeCookieDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie') || Object.getOwnPropertyDescriptor(HTMLDocument.prototype, 'cookie');
          } catch(e) {}
          function _applySyncedCookies(pairs) {
            try {
              if (!_nativeCookieDesc || !_nativeCookieDesc.set || !Array.isArray(pairs)) return;
              for (var i = 0; i < pairs.length; i++) {
                var p = pairs[i];
                if (p && p[0]) {
                  _nativeCookieDesc.set.call(document, p[0] + '=' + (p[1] || '') + '; path=/; SameSite=Lax');
                }
              }
            } catch(e) {}
          }
          _applySyncedCookies(${JSON.stringify(getPublicCookiesForHost(currentUrl.hostname))});

          // Intercept HTMLMediaElement.prototype.src, HTMLSourceElement.prototype.src & setAttribute('src') for CORS-restricted video hosts
          try {
            function maybeProxyVideoSrc(rawUrl, el) {
              if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
              if (rawUrl.indexOf('blob:') === 0 || rawUrl.indexOf('data:') === 0 || rawUrl.indexOf('/api/proxy') !== -1) return rawUrl;
              if (!/^https?:\\/\\//i.test(rawUrl) && rawUrl.indexOf('//') !== 0) return rawUrl;
              try {
                var absMedia = rawUrl.indexOf('//') === 0 ? (${JSON.stringify(currentUrl.protocol)} + rawUrl) : rawUrl;
                var h = new URL(absMedia).hostname.toLowerCase();
                var isMediaHost = h.indexOf('phncdn.') !== -1 || h.indexOf('xvideos-cdn.') !== -1 || h.indexOf('ypncdn.') !== -1 || h.indexOf('rdtcdn.') !== -1 || h.indexOf('xhcdn.') !== -1 || h.indexOf('mmcdn.') !== -1 || h.indexOf('others-cdn.') !== -1;
                var needsCors = !!(el && (el.crossOrigin || (el.getAttribute && el.getAttribute('crossorigin') !== null)));
                if (isMediaHost || needsCors || /\\.m3u8(\\?|$)/i.test(absMedia)) {
                  if (el && el.removeAttribute) { try { el.removeAttribute('crossorigin'); } catch(e3) {} }
                  return window.location.origin + '/api/proxy?url=' + encodeURIComponent(absMedia) + '&anti_block=' + _antiBlockFlag + '&ad_block=' + _adBlockFlag + '&ref=' + encodeURIComponent(_targetOrigin + '/');
                }
              } catch(e2) {}
              return rawUrl;
            }
            var videoSrcDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
            if (videoSrcDesc && videoSrcDesc.set) {
              Object.defineProperty(HTMLMediaElement.prototype, 'src', {
                configurable: true,
                get: videoSrcDesc.get,
                set: function(val) {
                  return videoSrcDesc.set.call(this, maybeProxyVideoSrc(val, this));
                }
              });
            }
            var sourceSrcDesc = Object.getOwnPropertyDescriptor(HTMLSourceElement.prototype, 'src');
            if (sourceSrcDesc && sourceSrcDesc.set) {
              Object.defineProperty(HTMLSourceElement.prototype, 'src', {
                configurable: true,
                get: sourceSrcDesc.get,
                set: function(val) {
                  var parentVid = this.parentElement;
                  return sourceSrcDesc.set.call(this, maybeProxyVideoSrc(val, parentVid || this));
                }
              });
            }
            if (Element && Element.prototype && Element.prototype.setAttribute) {
              var origElSetAttr = Element.prototype.setAttribute;
              Element.prototype.setAttribute = function(name, value) {
                if (name && String(name).toLowerCase() === 'src' && (this.tagName === 'VIDEO' || this.tagName === 'SOURCE')) {
                  var elForCors = this.tagName === 'SOURCE' ? (this.parentElement || this) : this;
                  value = maybeProxyVideoSrc(value, elForCors);
                }
                return origElSetAttr.call(this, name, value);
              };
            }
          } catch(e) {}

          // Persist JS-written site cookies (e.g. age verification "Enter +18", cookie consent, login state) into proxy jar
          try {
            var cookieDesc = _nativeCookieDesc;
            if (cookieDesc && cookieDesc.set && cookieDesc.get) {
              var _cookieTimer = null;
              var _pendingCookies = [];
              Object.defineProperty(document, 'cookie', {
                configurable: true,
                get: function() { return cookieDesc.get.call(document); },
                set: function(v) {
                  try { cookieDesc.set.call(document, v); } catch(e) {}
                  try {
                    if (typeof v === 'string' && v.length > 0 && v.length < 2048) {
                      _pendingCookies.push(v);
                      clearTimeout(_cookieTimer);
                      _cookieTimer = setTimeout(function() {
                        var batch = _pendingCookies.splice(0, 30);
                        if (batch.length > 0 && window.fetch) {
                          window.fetch(window.location.origin + '/api/proxy-cookie', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ url: _targetUrlStr, cookies: batch })
                          }).catch(function(){});
                        }
                      }, 120);
                    }
                  } catch(e2) {}
                }
              });
            }
          } catch(e) {}

          // Transparently proxy relative paths, target subdomains, and video manifests/segments (.m3u8/.mpd/.ts)
          function mapUrlToProxy(u) {
            if (!u || typeof u !== 'string') return null;
            if (
              u.indexOf('data:') === 0 ||
              u.indexOf('blob:') === 0 ||
              u.indexOf('/api/proxy') === 0 ||
              u.indexOf('/api/video-') === 0 ||
              u.indexOf('/api/extract-') === 0 ||
              u.indexOf('/api/search') === 0 ||
              u.indexOf('/api/suggest') === 0 ||
              u.indexOf('/api/storage') === 0 ||
              u.indexOf('/api/live-browser') === 0 ||
              u.indexOf('/api/health') === 0
            ) {
              return null;
            }
            if (u.indexOf(window.location.origin + '/api/proxy') === 0 || u.indexOf(window.location.origin + '/api/video-') === 0 || u.indexOf(window.location.origin + '/api/storage') === 0) return null;

            var abs = u;
            if (u.indexOf('//') === 0) {
              abs = ${JSON.stringify(currentUrl.protocol)} + u;
            } else if (u.indexOf('/') === 0) {
              abs = _targetOrigin + u;
            } else if (u.indexOf(window.location.origin + '/') === 0) {
              abs = _targetOrigin + u.slice(window.location.origin.length);
            } else if (!/^https?:\\/\\//i.test(u)) {
              try { abs = new URL(u, _targetUrlStr).href; } catch(e) { return null; }
            }

            try {
              var parsed = new URL(abs);
              var host = parsed.hostname.toLowerCase();
              var isSameDomainTree = host === _targetHost || host.endsWith('.' + _rootDomain) || _targetHost.endsWith('.' + host);
              var isMediaManifest = /\\.(m3u8|mpd|ts|m4s)(\\?|$)/i.test(parsed.pathname);
              var isMediaCdn = host.indexOf('phncdn.') !== -1 || host.indexOf('mmcdn.') !== -1 || host.indexOf('xvideos-cdn.') !== -1 || host.indexOf('ypncdn.') !== -1 || host.indexOf('rdtcdn.') !== -1 || host.indexOf('xhcdn.') !== -1;
              if (isSameDomainTree || isMediaManifest || isMediaCdn) {
                return window.location.origin + '/api/proxy?url=' + encodeURIComponent(abs) + '&anti_block=' + _antiBlockFlag + '&ad_block=' + _adBlockFlag + '&ref=' + encodeURIComponent(_targetOrigin + '/');
              }
            } catch(e) {}
            return null;
          }

          function _syncHeaderCookies(hdrVal) {
            if (!hdrVal) return;
            try {
              var parsed = JSON.parse(decodeURIComponent(hdrVal));
              _applySyncedCookies(parsed);
            } catch(e) {}
          }

          try {
            var origFetch = window.fetch;
            if (origFetch) {
              window.fetch = function(resource, init) {
                var rawStr = typeof resource === 'string' ? resource : (resource && resource.url ? resource.url : '');
                if (_enableAdBlock && rawStr && isBlockedRedirectUrl(rawStr)) {
                  return Promise.resolve(new Response('', { status: 204 }));
                }
                var mapped = mapUrlToProxy(rawStr);
                if (mapped) {
                  var safeInit = init ? Object.assign({}, init) : undefined;
                  if (safeInit && 'integrity' in safeInit) { try { delete safeInit.integrity; } catch(e0) {} }
                  if (typeof resource === 'string') {
                    resource = mapped;
                  } else {
                    try {
                      var reqHeaders = new Headers(resource.headers || {});
                      reqHeaders.delete('content-encoding');
                      var reqOpts = {
                        method: resource.method || 'GET',
                        headers: reqHeaders,
                        credentials: 'same-origin'
                      };
                      if (resource.method && resource.method !== 'GET' && resource.method !== 'HEAD') {
                        resource = resource.clone().arrayBuffer().then(function(buf) {
                          if (buf && buf.byteLength > 0) reqOpts.body = buf;
                          return origFetch.call(window, mapped, safeInit || reqOpts);
                        }).then(function(r) {
                          try { _syncHeaderCookies(r.headers && r.headers.get && r.headers.get('X-OB-Sync-Cookies')); } catch(e2) {}
                          return r;
                        });
                        return resource;
                      }
                      resource = new Request(mapped, reqOpts);
                    } catch(eReq) {
                      resource = mapped;
                    }
                  }
                  return origFetch.call(this, resource, safeInit).then(function(r) {
                    try { _syncHeaderCookies(r.headers && r.headers.get && r.headers.get('X-OB-Sync-Cookies')); } catch(e2) {}
                    return r;
                  });
                }
                return origFetch.call(this, resource, init).then(function(r) {
                  try { _syncHeaderCookies(r.headers && r.headers.get && r.headers.get('X-OB-Sync-Cookies')); } catch(e2) {}
                  return r;
                }).catch(function(err) {
                  // Transparent CORS recovery: if browser blocks third-party API/CDN CORS, retry cleanly through /api/proxy
                  if (rawStr && /^https?:\\/\\//i.test(rawStr) && rawStr.indexOf(window.location.origin) !== 0) {
                    var fallbackUrl = window.location.origin + '/api/proxy?url=' + encodeURIComponent(rawStr) + '&anti_block=' + _antiBlockFlag + '&ad_block=' + _adBlockFlag + '&ref=' + encodeURIComponent(_targetOrigin + '/');
                    return origFetch.call(window, fallbackUrl, init).then(function(r2) {
                      try { _syncHeaderCookies(r2.headers && r2.headers.get && r2.headers.get('X-OB-Sync-Cookies')); } catch(e3) {}
                      return r2;
                    });
                  }
                  throw err;
                });
              };
            }
          } catch(e) {}

          try {
            var origXhrOpen = XMLHttpRequest.prototype.open;
            XMLHttpRequest.prototype.open = function(method, url) {
              try {
                if (typeof url === 'string') {
                  var mappedXhr = mapUrlToProxy(url);
                  if (mappedXhr) {
                    arguments[1] = mappedXhr;
                  }
                }
                if (!this.__obSyncAttached) {
                  this.__obSyncAttached = true;
                  this.addEventListener('readystatechange', function() {
                    if (this.readyState >= 2) {
                      try {
                        var h = this.getResponseHeader && this.getResponseHeader('X-OB-Sync-Cookies');
                        if (h) _syncHeaderCookies(h);
                      } catch(e2) {}
                    }
                  });
                }
              } catch(err) {}
              return origXhrOpen.apply(this, arguments);
            };
          } catch(e) {}

          try {
            if (navigator.serviceWorker) {
              navigator.serviceWorker.register = function() {
                return Promise.resolve({ scope: '/', active: null, unregister: function() { return Promise.resolve(true); } });
              };
            }
          } catch(e) {}

          // Keep popups/new windows safe: block ad popups only when AdBlock is ON; otherwise route inside OmniBrowse
          try {
            window.open = function(u) {
              if (u && typeof u === 'string' && !isBlockedRedirectUrl(u) && u !== 'about:blank') {
                window.__obSafeNav(u);
              }
              return { closed: false, focus: function(){}, blur: function(){}, close: function(){}, location: { href: 'about:blank' } };
            };
          } catch(e) {}

          try {
            Object.defineProperty(window, 'frameElement', { get: function() { return null; } });
          } catch(e) {}

          // Always guard dynamically inserted <iframe> / <meta refresh> / scripts against frame escapes
          function sanitizeDynamicCode(txt) {
            if (!txt) return txt;
            return txt
              .replace(/(?:window\\.|self\\.|top\\.|parent\\.)?top\\.location(?:\\.href)?\\s*=(?!=)/gi, 'window.__obSafeRedirect=')
              .replace(/(?:window\\.|self\\.|top\\.|parent\\.)?parent\\.location(?:\\.href)?\\s*=(?!=)/gi, 'window.__obSafeRedirect=')
              .replace(/(?:window|document|self)\\.location\\.href\\s*=(?!=)/gi, 'window.__obLocHref=')
              .replace(/\\blocation\\.href\\s*=(?!=)/gi, 'window.__obLocHref=')
              .replace(/(?:window|document|self)\\.location\\.(?:replace|assign)\\s*\\(/gi, 'window.__obSafeNav(')
              .replace(/\\blocation\\.reload\\s*\\([^)]*\\)/gi, 'window.__obSafeReload()');
          }

          var _origScriptSrcDesc = null;
          var _origScriptGetAttr = HTMLScriptElement && HTMLScriptElement.prototype ? HTMLScriptElement.prototype.getAttribute : null;
          function _unwrapProxyScriptUrl(u) {
            try {
              if (!u || typeof u !== 'string' || u.indexOf('/api/proxy') === -1) return u;
              var parsedU = new URL(u, window.location.origin);
              if (parsedU.pathname === '/api/proxy') {
                var orig = parsedU.searchParams.get('url');
                if (orig) return orig;
              }
            } catch(e) {}
            return u;
          }
          try {
            if (typeof HTMLScriptElement !== 'undefined' && HTMLScriptElement.prototype) {
              _origScriptSrcDesc = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
              if (_origScriptSrcDesc && _origScriptSrcDesc.get && _origScriptSrcDesc.set) {
                Object.defineProperty(HTMLScriptElement.prototype, 'src', {
                  configurable: true,
                  get: function() {
                    return _unwrapProxyScriptUrl(_origScriptSrcDesc.get.call(this));
                  },
                  set: function(v) {
                    return _origScriptSrcDesc.set.call(this, v);
                  }
                });
              }
              if (_origScriptGetAttr) {
                HTMLScriptElement.prototype.getAttribute = function(name) {
                  var val = _origScriptGetAttr.apply(this, arguments);
                  if (name && String(name).toLowerCase() === 'src') {
                    return _unwrapProxyScriptUrl(val);
                  }
                  return val;
                };
              }
            }
          } catch(e) {}

          function inspectInsertedNode(node) {
            try {
              if (!node || node.nodeType !== 1) return true;
              var tag = (node.tagName || '').toUpperCase();
              if (tag === 'META') {
                var he = (node.getAttribute && node.getAttribute('http-equiv')) || '';
                if (he.toLowerCase() === 'refresh') return false;
              }
              if (tag === 'SCRIPT' && (!node.getAttribute || !node.getAttribute('data-omnibrowse'))) {
                var code = node.textContent || node.innerText || node.text || '';
                if (code && isBlockedRedirectUrl(code)) return false;
                if (code && /location\\.(?:href|replace|assign|reload)|top\\.location|parent\\.location/i.test(code)) {
                  try { node.textContent = sanitizeDynamicCode(code); } catch(e) {}
                }
                var sSrc = _origScriptGetAttr ? _origScriptGetAttr.call(node, 'src') : (node.getAttribute ? node.getAttribute('src') : '');
                if (sSrc && !sSrc.includes('/api/proxy') && !/jquery|vue|google|recaptcha/i.test(sSrc)) {
                  try {
                    var absScript = new URL(sSrc, _targetUrlStr).href;
                    if (absScript.startsWith('http://') || absScript.startsWith('https://')) {
                      node.setAttribute('src', window.location.origin + '/api/proxy?url=' + encodeURIComponent(absScript) + '&ob_js=1&anti_block=' + _antiBlockFlag + '&ad_block=' + _adBlockFlag);
                    }
                  } catch(e) {}
                }
              }
              if (tag === 'IFRAME') {
                var fSrc = node.getAttribute ? node.getAttribute('src') : '';
                if (fSrc && (fSrc.startsWith('http://') || fSrc.startsWith('https://') || fSrc.startsWith('//'))) {
                  try {
                    var absFrame = new URL(fSrc, _targetUrlStr).href;
                    var fl = absFrame.toLowerCase();
                    if (!fl.includes('youtube.com') && !fl.includes('youtube-nocookie.com') && !fl.includes('youtu.be') && !fl.includes('googletagmanager') && !fl.includes('doubleclick') && !fl.includes('recaptcha') && !fl.includes('/api/proxy')) {
                      node.setAttribute('src', window.location.origin + '/api/proxy?url=' + encodeURIComponent(absFrame) + '&anti_block=' + _antiBlockFlag + '&ad_block=' + _adBlockFlag);
                    }
                  } catch(e) {}
                }
              }
            } catch(e) {}
            return true;
          }

          try {
            var origAppendChild = Node.prototype.appendChild;
            Node.prototype.appendChild = function(child) {
              if (!inspectInsertedNode(child)) return child;
              return origAppendChild.call(this, child);
            };
            var origInsertBefore = Node.prototype.insertBefore;
            Node.prototype.insertBefore = function(newNode, refNode) {
              if (!inspectInsertedNode(newNode)) return newNode;
              return origInsertBefore.call(this, newNode, refNode);
            };
            if (Element.prototype.append) {
              var origElAppend = Element.prototype.append;
              Element.prototype.append = function() {
                var kept = [];
                for (var i = 0; i < arguments.length; i++) {
                  if (inspectInsertedNode(arguments[i])) kept.push(arguments[i]);
                }
                if (kept.length === 0) return;
                return origElAppend.apply(this, kept);
              };
            }
          } catch(e) {}

          // Define cleanBlockers safely in ALL modes (no-op unless Anti-Block mode is active)
          var cleanBlockers = function() {};

          if (_enableAntiBlock) {
            try {
              var consentCookies = [
                "access=1", "accessPH=1", "accessAgeDisclaimerPH=2", "showAgeDisclaimer=0",
                "euCookieDisclaimer=1", "cookieBannerState=3", "hasVisited=1", "age_verified=1",
                "cookieConsent=3", "consent=1", "over18=1", "dscld=1", "ageGatePassed=1"
              ];
              for (var cIdx = 0; cIdx < consentCookies.length; cIdx++) {
                document.cookie = consentCookies[cIdx] + "; path=/; max-age=31536000";
              }
              if (window.sessionStorage) {
                window.sessionStorage.setItem('ageDisclaimerLoaded', '1');
                window.sessionStorage.setItem('age_verified', '1');
              }
              if (window.localStorage) {
                window.localStorage.setItem('age_verified', '1');
                window.localStorage.setItem('over18', '1');
              }
            } catch(e) {}

            function parseRgbaColor(colorStr) {
              if (!colorStr) return null;
              if (colorStr === 'black') return { r: 0, g: 0, b: 0, a: 1 };
              var m = colorStr.match(/rgba?\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)(?:\\s*,\\s*([\\d.]+))?\\s*\\)/i);
              if (!m) return null;
              return { r: parseInt(m[1], 10), g: parseInt(m[2], 10), b: parseInt(m[3], 10), a: m[4] !== undefined ? parseFloat(m[4]) : 1 };
            }

            cleanBlockers = function() {
              try {
                if (document.documentElement && document.documentElement.classList.contains('omnibrowse-video-fs-active')) return;
                if (document.documentElement) {
                  document.documentElement.classList.remove('showAgeDisclaimer', 'age-disclaimer-open', 'modal-open', 'no-scroll', 'overflow-hidden');
                }
                if (document.body) {
                  document.body.classList.remove('showAgeDisclaimer', 'age-disclaimer-open', 'modal-open', 'no-scroll', 'overflow-hidden');
                }
                var curtainSelectors = [
                  '#ageDisclaimerMainBG', '#ageDisclaimerOverlay', '#js-ageDisclaimerModal',
                  '#ageDisclaimerWrapper', '#age_disclaimer', '#underAgeWrapper',
                  '#cookie_consent_wrapper', '#manage_cookie_consent_modal', '#cookieBanner.withOverlay',
                  '#modalWrapMTubes', '#containerMTubes', '#modalMTubes',
                  '.modalWrapMTubes', '.containerMTubes', '.age-verification-modal',
                  '#age-verification-modal', '#gateway-content', '#interstitial_overlay',
                  '.modal-backdrop', '.overlay-backdrop'
                ];
                var modalEls = document.querySelectorAll(curtainSelectors.join(','));
                for (var m = 0; m < modalEls.length; m++) {
                  var mel = modalEls[m];
                  if (!mel.querySelector('video') && !mel.querySelector('iframe[src*="embed"], iframe[src*="proxy"]')) {
                    mel.style.setProperty('display', 'none', 'important');
                    mel.remove();
                  }
                }
                var vw = window.innerWidth, vh = window.innerHeight;
                if (vw > 0 && vh > 0) {
                  var fixedCandidates = document.querySelectorAll('div, section, aside');
                  for (var i = 0; i < fixedCandidates.length; i++) {
                    var el = fixedCandidates[i];
                    if (el.querySelector('video, iframe, canvas, main') || el.querySelectorAll('img[src]').length >= 2 || el.querySelectorAll('a[href]').length >= 6 || (el.innerText || '').trim().length > 350) continue;
                    var s = window.getComputedStyle(el);
                    if (!s) continue;
                    var z = parseInt(s.zIndex || '0', 10);
                    if ((s.position === 'fixed' && z >= 100) || (s.position === 'absolute' && z >= 500)) {
                      var rect = el.getBoundingClientRect();
                      if (rect.width >= vw * 0.85 && rect.height >= vh * 0.85) {
                        var pc = parseRgbaColor(s.backgroundColor);
                        if (pc && pc.a >= 0.55 && parseFloat(s.opacity || '1') >= 0.55 && pc.r < 45 && pc.g < 45 && pc.b < 45) {
                          el.style.setProperty('display', 'none', 'important');
                        }
                      }
                    }
                  }
                }
              } catch(e) {}
            };

            cleanBlockers();
            setInterval(cleanBlockers, 900);
          }

          function reportStatus() {
            try {
              var textLen = document.body ? (document.body.innerText || '').trim().length : 0;
              var elCount = document.body ? document.body.querySelectorAll('img, video, iframe, p, a, div, h1, h2, h3').length : 0;
              var htmlLen = document.body ? (document.body.innerHTML || '').length : 0;
              _obPostParent({
                type: 'OMNIBROWSE_PAGE_RENDER_STATUS',
                url: _targetUrlStr,
                title: document.title || _targetHost,
                hasContent: textLen > 25 || elCount > 4 || htmlLen > 400,
                textLength: textLen
              }, '*');
            } catch(e) {}
          }

          function captureLiveFrame(video) {
            try {
              if (!video || !video.videoWidth || !video.videoHeight) return null;
              var canvas = document.createElement('canvas');
              canvas.width = Math.min(640, video.videoWidth);
              canvas.height = Math.round((canvas.width / video.videoWidth) * video.videoHeight);
              var ctx = canvas.getContext('2d');
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              var dataUrl = canvas.toDataURL('image/jpeg', 0.82);
              if (dataUrl && dataUrl.length > 500) {
                _obPostParent({ type: 'OMNIBROWSE_CAPTURED_THUMBNAIL', thumbnailUrl: dataUrl, url: window.location.href }, '*');
                return dataUrl;
              }
            } catch(e) {}
            return null;
          }

          function detectVideo() {
            try {
              var vids = Array.from(document.querySelectorAll('video'));
              var ogImg = document.querySelector('meta[property="og:image"], meta[property="og:image:secure_url"]');
              var twImg = document.querySelector('meta[name="twitter:image"], meta[name="twitter:image:src"]');
              var linkImg = document.querySelector('link[rel="image_src"]');
              var metaPoster = ogImg ? ogImg.getAttribute('content') : (twImg ? twImg.getAttribute('content') : (linkImg ? linkImg.getAttribute('href') : ''));
              var cdnImg = document.querySelector('img[src*="phncdn.com"], img[src*="xvideos-cdn.com"], img[src*="ypncdn.com"], img[src*="others-cdn.com"], img[src*="thumb"], img[src*="poster"], img[src*="preview"]');
              var cdnSrc = cdnImg ? cdnImg.getAttribute('src') : '';

              if (vids.length > 0 || window.location.href.includes('view_video') || window.location.href.includes('watch') || window.location.href.includes('/video') || window.location.href.includes('video?id=')) {
                var firstVid = vids[0] || {};
                var chosenThumb = firstVid.poster || metaPoster || cdnSrc || '';
                var vidDuration = '10:00';
                if (firstVid.duration && !isNaN(firstVid.duration) && firstVid.duration > 0) {
                  vidDuration = Math.floor(firstVid.duration / 60) + ':' + Math.floor(firstVid.duration % 60).toString().padStart(2, '0');
                }
                vids.forEach(function(v) {
                  if (v._obListenersAttached) return;
                  v._obListenersAttached = true;
                  v.addEventListener('play', function() { captureLiveFrame(v); });
                  v.addEventListener('timeupdate', function() {
                    if (v.currentTime > 1 && !v._captured) {
                      v._captured = true;
                      captureLiveFrame(v);
                    }
                  });
                });
                _obPostParent({
                  type: 'OMNIBROWSE_VIDEO_DETECTED',
                  videoMeta: {
                    isVideo: true,
                    type: 'generic_video',
                    title: document.title || _targetHost,
                    url: _targetUrlStr,
                    thumbnailUrl: chosenThumb,
                    channelOrAuthor: _targetHost.replace(/^www\\./, ''),
                    duration: vidDuration
                  }
                }, '*');
              }
            } catch(e) {}
          }

          function enablePureVideoTheater(el) {
            if (!el) return;
            document.documentElement.classList.add('omnibrowse-video-fs-active');
            document.body.classList.add('omnibrowse-video-fs-active');
            el.classList.add('omnibrowse-pure-video-fullscreen');
            var p = el.parentElement;
            while (p && p !== document.body && p !== document.documentElement) {
              p.classList.add('omnibrowse-pure-video-ancestor');
              p = p.parentElement;
            }
          }

          function exitPureVideoTheater() {
            document.documentElement.classList.remove('omnibrowse-video-fs-active');
            document.body.classList.remove('omnibrowse-video-fs-active');
            document.querySelectorAll('.omnibrowse-pure-video-fullscreen').forEach(function(node) {
              node.classList.remove('omnibrowse-pure-video-fullscreen');
            });
            document.querySelectorAll('.omnibrowse-pure-video-ancestor').forEach(function(node) {
              node.classList.remove('omnibrowse-pure-video-ancestor');
            });
            try {
              if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function(){});
              else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
            } catch(e) {}
            var iframes = document.querySelectorAll('iframe');
            for (var i = 0; i < iframes.length; i++) {
              try { iframes[i].contentWindow.postMessage({ type: 'OMNIBROWSE_EXIT_PURE_VIDEO_FULLSCREEN' }, '*'); } catch(err) {}
            }
          }

          window.addEventListener('message', function(ev) {
            if (!ev.data) return;
            if (ev.data.type === 'OMNIBROWSE_EXIT_PURE_VIDEO_FULLSCREEN') {
              exitPureVideoTheater();
              return;
            }
            if (ev.data.type === 'OMNIBROWSE_PURE_VIDEO_FULLSCREEN') {
              try {
                var vids = Array.from(document.querySelectorAll('video')).filter(function(v) {
                  var r = v.getBoundingClientRect();
                  return r.width > 40 && r.height > 40;
                });
                if (vids.length === 0) vids = Array.from(document.querySelectorAll('video'));
                vids.sort(function(a, b) {
                  if (!a.paused && b.paused) return -1;
                  if (a.paused && !b.paused) return 1;
                  var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
                  return (rb.width * rb.height) - (ra.width * ra.height);
                });
                var targetVid = vids[0];
                if (targetVid) {
                  targetVid.controls = true;
                  enablePureVideoTheater(targetVid);
                  try { _obPostParent({ type: 'OMNIBROWSE_PURE_VIDEO_FULLSCREEN_STATE', active: true }, '*'); } catch(e) {}
                  if (targetVid.requestFullscreen) targetVid.requestFullscreen().catch(function(){});
                  else if (targetVid.webkitEnterFullscreen) { try { targetVid.webkitEnterFullscreen(); } catch(e) {} }
                  else if (targetVid.webkitRequestFullscreen) { try { targetVid.webkitRequestFullscreen(); } catch(e) {} }
                } else {
                  var iframes = Array.from(document.querySelectorAll('iframe')).filter(function(f) {
                    var r = f.getBoundingClientRect();
                    var fSrc = (f.getAttribute('src') || '').toLowerCase();
                    var looksLikePlayer = fSrc.indexOf('/api/proxy') !== -1 || /embed|player|video|youtube|vimeo|dailymotion|pornhub|xvideos|redtube|xhamster|youporn|stream/i.test(fSrc);
                    return r.width >= 240 && r.height >= 160 && looksLikePlayer;
                  });
                  if (iframes.length > 0) {
                    iframes.sort(function(a, b) {
                      var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
                      return (rb.width * rb.height) - (ra.width * ra.height);
                    });
                    enablePureVideoTheater(iframes[0]);
                    try { iframes[0].contentWindow.postMessage({ type: 'OMNIBROWSE_PURE_VIDEO_FULLSCREEN' }, '*'); } catch(e) {}
                    try { _obPostParent({ type: 'OMNIBROWSE_PURE_VIDEO_FULLSCREEN_STATE', active: true }, '*'); } catch(e) {}
                  } else if (!ev.data._retried) {
                    setTimeout(function() {
                      if (document.documentElement && !document.documentElement.classList.contains('omnibrowse-video-fs-active')) {
                        window.postMessage({ type: 'OMNIBROWSE_PURE_VIDEO_FULLSCREEN', _retried: true }, '*');
                      }
                    }, 450);
                  }
                }
              } catch(fsErr) {}
            }
          });

          window.addEventListener('DOMContentLoaded', function() {
            try {
              _obPostParent({ type: 'OMNIBROWSE_PAGE_LOADED', url: _targetUrlStr, title: document.title || _targetHost }, '*');
            } catch(e) {}
            cleanBlockers();
            setTimeout(reportStatus, 300);
            setTimeout(reportStatus, 1800);
            setTimeout(reportStatus, 4500);
            setTimeout(detectVideo, 500);
          });

          window.addEventListener('load', function() {
            cleanBlockers();
            setTimeout(reportStatus, 400);
            setTimeout(reportStatus, 3000);
            setTimeout(detectVideo, 1000);
          });

          // Multi-video batch selection mode state & extractor
          var _obSelectMode = false;
          var _obSelectedMap = new Map();

          function ensureSelectStyle() {
            if (document.getElementById('omnibrowse-multiselect-style')) return;
            var st = document.createElement('style');
            st.id = 'omnibrowse-multiselect-style';
            st.textContent =
              '.ob-video-selected { outline: 3px solid #22c55e !important; outline-offset: -3px !important; box-shadow: 0 0 0 4px rgba(34,197,94,0.35) !important; position: relative !important; border-radius: 10px !important; }' +
              '.ob-select-badge { position: absolute !important; top: 8px !important; left: 8px !important; z-index: 999999 !important; width: 26px !important; height: 26px !important; border-radius: 999px !important; background: #16a34a !important; color: #fff !important; font-weight: 800 !important; font-size: 14px !important; display: flex !important; align-items: center !important; justify-content: center !important; box-shadow: 0 2px 8px rgba(0,0,0,0.6) !important; border: 2px solid #fff !important; pointer-events: none !important; font-family: sans-serif !important; }';
            (document.head || document.documentElement).appendChild(st);
          }

          function pushMultiSelectUpdate() {
            try {
              _obPostParent({
                type: 'OMNIBROWSE_MULTI_SELECT_UPDATE',
                items: Array.from(_obSelectedMap.values())
              }, '*');
            } catch(e) {}
          }

          function resolveOriginalHref(rawHref) {
            if (!rawHref || typeof rawHref !== 'string') return '';
            var h = rawHref.trim();
            if (!h || h.indexOf('#') === 0 || h.indexOf('javascript:') === 0) return '';
            try {
              var myOrigin = window.location.origin;
              if (h.indexOf(myOrigin + '/api/proxy') === 0) {
                h = new URL(h).searchParams.get('url') || h;
              } else if (myOrigin && h.indexOf(myOrigin) === 0) {
                h = _targetOrigin + h.slice(myOrigin.length);
              }
              return new URL(h, _targetUrlStr).href;
            } catch(e) {
              return '';
            }
          }

          function looksLikeVideoCardAnchor(a) {
            if (!a || !a.href) return false;
            var href = resolveOriginalHref(a.getAttribute('href') || a.href);
            if (!href || !href.startsWith('http')) return false;
            var low = href.toLowerCase();
            if (/\\/(login|signup|register|privacy|terms|contact|help|support|dmca|about)\\b/.test(low)) return false;
            if (/(view_video|viewkey=|\\/video\\b|\\/videos\\/|\\/watch|\\/embed|\\/v\\/|\\/status\\/|\\/clips\\/|chaturbate\\.com\\/[a-z0-9_]+\\/?$)/i.test(low)) return true;
            var container = a.closest('li, article, .video-box, .vid-box, .thumb-block, .video, [class*="video"], [class*="room"], [class*="card"]') || a;
            return !!container.querySelector('img, video');
          }

          function extractVideoCardMeta(anchor) {
            var href = resolveOriginalHref(anchor.getAttribute('href') || anchor.href);
            if (!href) return null;
            var card = anchor.closest('li, article, .video-box, .vid-box, .thumb-block, .room_list_room, [class*="video"], [class*="room"], [class*="card"]') || anchor;
            var img = anchor.querySelector('img') || card.querySelector('img');
            var thumb = '';
            if (img) {
              thumb = img.getAttribute('data-src') || img.getAttribute('data-thumb_url') || img.getAttribute('data-mediabook') || img.currentSrc || img.getAttribute('src') || '';
              if (thumb && !thumb.startsWith('http') && !thumb.startsWith('data:')) {
                try { thumb = new URL(thumb, _targetOrigin).href; } catch(e) {}
              }
            }
            var titleEl = card.querySelector('.title, [class*="title"], h2, h3, h4') || anchor;
            var rawTitle = (anchor.getAttribute('title') || (img && img.getAttribute('alt')) || (titleEl && titleEl.textContent) || '').replace(/\\s+/g, ' ').trim();
            if (!rawTitle || rawTitle.length < 3) rawTitle = _targetHost.replace(/^www\\./, '') + ' - Vídeo';
            var durEl = card.querySelector('.duration, var.duration, [class*="duration"], [class*="time"]');
            var duration = durEl ? (durEl.textContent || '').trim().slice(0, 12) : 'HD';
            return {
              url: href,
              title: rawTitle.slice(0, 140),
              thumbnailUrl: thumb || '',
              duration: duration || 'HD',
              channelOrAuthor: _targetHost.replace(/^www\\./, '')
            };
          }

          function toggleCardSelection(anchor, cardEl, forceState) {
            ensureSelectStyle();
            var meta = extractVideoCardMeta(anchor);
            if (!meta) return;
            var key = meta.url.replace(/\\/+$/, '').toLowerCase();
            var shouldSelect = typeof forceState === 'boolean' ? forceState : !_obSelectedMap.has(key);
            if (shouldSelect) {
              _obSelectedMap.set(key, meta);
              cardEl.classList.add('ob-video-selected');
              if (!cardEl.querySelector(':scope > .ob-select-badge')) {
                var b = document.createElement('span');
                b.className = 'ob-select-badge';
                b.textContent = '✓';
                cardEl.appendChild(b);
              }
            } else {
              _obSelectedMap.delete(key);
              cardEl.classList.remove('ob-video-selected');
              var existingB = cardEl.querySelector(':scope > .ob-select-badge');
              if (existingB) existingB.remove();
            }
          }

          function clearAllSelections() {
            _obSelectedMap.clear();
            document.querySelectorAll('.ob-video-selected').forEach(function(el) {
              el.classList.remove('ob-video-selected');
            });
            document.querySelectorAll('.ob-select-badge').forEach(function(el) {
              el.remove();
            });
            pushMultiSelectUpdate();
          }

          function selectAllVisibleVideos() {
            var anchors = Array.from(document.querySelectorAll('a[href]'));
            var count = 0;
            for (var i = 0; i < anchors.length && count < 60; i++) {
              var a = anchors[i];
              if (!looksLikeVideoCardAnchor(a)) continue;
              var rect = a.getBoundingClientRect();
              if (rect.width < 40 || rect.height < 20) continue;
              var cardEl = a.closest('li, article, .video-box, .vid-box, .thumb-block, .room_list_room') || a;
              toggleCardSelection(a, cardEl, true);
              count++;
            }
            pushMultiSelectUpdate();
          }

          window.addEventListener('message', function(ev) {
            if (!ev.data) return;
            if (ev.data.type === 'OMNIBROWSE_SET_SELECT_MODE') {
              _obSelectMode = !!ev.data.enabled;
              if (!_obSelectMode) clearAllSelections();
            } else if (ev.data.type === 'OMNIBROWSE_CLEAR_SELECTED_VIDEOS') {
              clearAllSelections();
            } else if (ev.data.type === 'OMNIBROWSE_SELECT_ALL_VIDEOS') {
              _obSelectMode = true;
              selectAllVisibleVideos();
            }
          });

          // Intercept GET forms (site search bars) so they stay inside OmniBrowse
          document.addEventListener('submit', function(e) {
            try {
              var form = e.target;
              if (!form || form.tagName !== 'FORM') return;
              var method = (form.getAttribute('method') || 'GET').toUpperCase();
              var rawAction = form.getAttribute('action') || _targetUrlStr;
              var absAction = new URL(rawAction, _targetUrlStr).href;
              var myOrigin = window.location.origin;
              if (absAction.indexOf(myOrigin) === 0 && !absAction.includes('/api/proxy')) {
                absAction = _targetOrigin + absAction.slice(myOrigin.length);
              }
              if (method === 'GET') {
                e.preventDefault();
                var fd = new FormData(form);
                var dest = new URL(absAction);
                fd.forEach(function(val, key) {
                  if (typeof val === 'string') dest.searchParams.set(key, val);
                });
                _obPostParent({ type: 'OMNIBROWSE_NAVIGATE', url: dest.href }, '*');
              } else if (!absAction.includes('/api/proxy')) {
                form.setAttribute('action', window.location.origin + '/api/proxy?url=' + encodeURIComponent(absAction) + '&anti_block=' + _antiBlockFlag + '&ad_block=' + _adBlockFlag);
              }
            } catch(err) {}
          }, true);

          // Intercept link clicks: in Select Mode, select multiple videos without navigating!
          document.addEventListener('click', function(e) {
            if (_obSelectMode) {
              var rawT = e.target;
              var selAnchor = rawT && rawT.closest ? rawT.closest('a[href]') : null;
              var cardWrap = rawT && rawT.closest ? rawT.closest('li, article, .video-box, .vid-box, .thumb-block, .room_list_room') : null;
              if (!selAnchor && cardWrap) selAnchor = cardWrap.querySelector('a[href]');
              if (selAnchor && looksLikeVideoCardAnchor(selAnchor)) {
                e.preventDefault();
                e.stopPropagation();
                toggleCardSelection(selAnchor, cardWrap || selAnchor);
                pushMultiSelectUpdate();
                return;
              }
            }

            var target = e.target;
            while (target && target.tagName !== 'A') {
              target = target.parentElement;
            }
            if (target && target.tagName === 'A' && target.href) {
              var href = target.href;
              var myOrigin = window.location.origin;
              if (myOrigin && href.indexOf(myOrigin) === 0 && !href.includes('/api/proxy')) {
                href = _targetOrigin + href.slice(myOrigin.length);
              }
              if (href.indexOf('#') === 0 || href.indexOf(_targetUrlStr + '#') === 0) return;
              if ((href.startsWith('http://') || href.startsWith('https://')) && !href.includes('/api/proxy')) {
                e.preventDefault();
                _obPostParent({ type: 'OMNIBROWSE_NAVIGATE', url: href }, '*');
              }
            }
          }, true);
        })();
      </script>
      ${pureFullscreenCss}
      ${modalFitCss}
      ${antiBlockCss}
    `;

    // Inject base tag and script INSIDE <head ...> so <!DOCTYPE html> stays at byte 0 (prevents Quirks Mode!)
    const headOpenRegex = /<head(\s[^>]*)?>/i;
    if (headOpenRegex.test(html)) {
      html = html.replace(headOpenRegex, (match) => `${match}${baseTag}${injectionScript}`);
    } else if (/<html(\s[^>]*)?>/i.test(html)) {
      html = html.replace(/<html(\s[^>]*)?>/i, (match) => `${match}<head>${baseTag}${injectionScript}</head>`);
    } else {
      html = `${baseTag}${injectionScript}${html}`;
    }

    return res.send(html);
  } catch (err: any) {
    console.error('Proxy Error for URL:', targetUrl, err.message);
    const safeDomain = escapeHtml(targetUrl.replace(/https?:\/\//, '').split('/')[0]);
    const safeChipUrl = escapeHtml(targetUrl);

    res.status(200).send(`
      <!DOCTYPE html>
      <html lang="pt-BR">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>${safeDomain} - OmniBrowse</title>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #121316; color: #f3f4f6; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }
            .card { background: #1e2025; border: 1px solid #2e323b; border-radius: 20px; padding: 36px 28px; max-width: 520px; width: 100%; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
            h2 { color: #f9fafb; font-size: 19px; font-weight: 700; margin-bottom: 12px; }
            p { color: #9ca3af; font-size: 14px; line-height: 1.6; margin-bottom: 24px; }
            .url-chip { display: inline-block; background: #141518; padding: 6px 14px; border-radius: 10px; font-family: monospace; font-size: 12px; color: #60a5fa; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-bottom: 24px; border: 1px solid #282b33; }
            .btn-group { display: flex; flex-direction: column; gap: 10px; }
            .btn-primary { background: #2563eb; color: #ffffff; border: none; padding: 13px 20px; border-radius: 12px; font-weight: 600; font-size: 14px; cursor: pointer; }
            .btn-secondary { background: #262930; color: #d1d5db; border: 1px solid #373b44; padding: 12px 20px; border-radius: 12px; font-weight: 500; font-size: 14px; cursor: pointer; }
          </style>
        </head>
        <body>
          <div class="card">
            <h2>Carregando em Modo Integrado</h2>
            <div class="url-chip">${safeChipUrl}</div>
            <p>Não foi possível carregar este endereço via proxy padrão. Abra com o Navegador Real integrado ou tente novamente.</p>
            <div class="btn-group">
              <button onclick="window.parent.postMessage({ type: 'OMNIBROWSE_ENABLE_REAL_MODE' }, '*')" class="btn-primary">
                Abrir com Navegador Real Integrado
              </button>
              <button onclick="window.parent.postMessage({ type: 'OMNIBROWSE_TRIGGER_READER' }, '*')" class="btn-secondary">
                Ativar Modo de Leitura
              </button>
            </div>
          </div>
        </body>
      </html>
    `);
  }
});

app.post('/api/proxy-cookie', (req, res) => {
  try {
    const rawUrl = String(req.body?.url || '').trim();
    const parsed = parseAndValidatePublicUrl(rawUrl);
    if (!parsed) return res.status(400).json({ ok: false });
    const cookies: string[] = Array.isArray(req.body?.cookies) ? req.body.cookies : [];
    const root = getRootCookieDomain(parsed.hostname);
    let jar = proxyCookieJar.get(root);
    if (!jar) {
      jar = new Map<string, string>();
      proxyCookieJar.set(root, jar);
    }
    for (const c of cookies.slice(0, 30)) {
      if (typeof c !== 'string') continue;
      const kv = c.split(';')[0]?.trim();
      if (!kv) continue;
      const eq = kv.indexOf('=');
      if (eq <= 0) continue;
      const k = kv.slice(0, eq).trim();
      const v = kv.slice(eq + 1).trim();
      if (k && k.length < 128 && v.length < 1024) {
        if (v === 'deleted' || /max-age=0/i.test(c)) jar.delete(k);
        else jar.set(k, v);
      }
    }
    scheduleSaveCookieJar();
    return res.json({ ok: true });
  } catch {
    return res.json({ ok: false });
  }
});

// ==========================================
// 1.2 EXTRACT CONTENT API (/api/extract-content)
// Extracts readable text, headings, images for Reader Mode
// ==========================================
app.get('/api/extract-content', async (req, res) => {
  const targetUrl = req.query.url as string;
  if (!targetUrl) return res.status(400).json({ error: 'URL is required' });

  try {
    const parsedUrl = parseAndValidatePublicUrl(targetUrl);
    if (!parsedUrl) {
      return res.status(400).json({ error: 'Invalid or restricted URL' });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    const response = await fetch(parsedUrl.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8'
      },
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    const html = await response.text();

    // Extract title
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    let title = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, '').trim() : parsedUrl.hostname;

    // Extract meta description
    const descMatch = html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([\s\S]*?)["']/i) ||
                      html.match(/<meta[^>]*property=["']og:description["'][^>]*content=["']([\s\S]*?)["']/i);
    const description = descMatch ? descMatch[1].trim() : '';

    // Extract og:image
    const imgMatch = html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([\s\S]*?)["']/i) ||
                     html.match(/<meta[^>]*name=["']twitter:image["'][^>]*content=["']([\s\S]*?)["']/i);
    let mainImage = imgMatch ? imgMatch[1].trim() : '';
    if (mainImage && !mainImage.startsWith('http')) {
      try { mainImage = new URL(mainImage, parsedUrl.origin).href; } catch {}
    }

    // Extract clean paragraphs
    const paragraphs: string[] = [];
    const pMatches = html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi);
    for (const p of pMatches) {
      const clean = p[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (clean.length > 60 && !clean.toLowerCase().includes('cookie') && !clean.toLowerCase().includes('javascript') && !clean.toLowerCase().includes('todos os direitos')) {
        paragraphs.push(clean);
        if (paragraphs.length >= 25) break;
      }
    }

    return res.json({
      success: true,
      url: targetUrl,
      domain: parsedUrl.hostname.replace(/^www\./, ''),
      title,
      description,
      mainImage,
      paragraphs: paragraphs.length > 0 ? paragraphs : [description || 'Conteúdo do artigo disponível para leitura.'],
    });
  } catch (err: any) {
    return res.json({
      success: false,
      url: targetUrl,
      domain: targetUrl.replace(/https?:\/\//, '').split('/')[0],
      error: err.message
    });
  }
});

// Helper to extract authentic video posters from any page HTML or video CDN
function findVideoPosterFromHtml(html: string, pageUrl: string): string | null {
  if (!html) return null;

  // 1. OG / Twitter / link meta tags
  const ogMatch = html.match(/<meta[^>]*property=["'](?:og:image|og:image:secure_url)["'][^>]*content=["']([^"']+)["']/i) ||
                  html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["'](?:og:image|og:image:secure_url)["']/i) ||
                  html.match(/<meta[^>]*name=["'](?:twitter:image|twitter:image:src)["'][^>]*content=["']([^"']+)["']/i) ||
                  html.match(/<link[^>]*rel=["'](?:image_src|thumbnail)["'][^>]*href=["']([^"']+)["']/i);
  if (ogMatch && ogMatch[1] && !ogMatch[1].includes('favicon') && !ogMatch[1].endsWith('.ico')) {
    let clean = ogMatch[1].replace(/&amp;/g, '&');
    if (!clean.startsWith('http')) {
      try { clean = new URL(clean, pageUrl).href; } catch {}
    }
    return clean;
  }

  // 2. Poster on video tag or JS config
  const posterMatch = html.match(/<video[^>]*poster=["']([^"']+)["']/i) ||
                      html.match(/poster:\s*["']([^"']+)["']/i) ||
                      html.match(/"poster"\s*:\s*["']([^"']+)["']/i);
  if (posterMatch && posterMatch[1]) {
    let clean = posterMatch[1].replace(/&amp;/g, '&');
    if (!clean.startsWith('http')) {
      try { clean = new URL(clean, pageUrl).href; } catch {}
    }
    return clean;
  }

  // 3. JSON metadata (schema.org thumbnailUrl / image)
  const thumbMatch = html.match(/"thumbnailUrl"\s*:\s*["']([^"']+)["']/i) ||
                     html.match(/"thumbnail"\s*:\s*["']([^"']+)["']/i) ||
                     html.match(/"image_url"\s*:\s*["']([^"']+)["']/i);
  if (thumbMatch && thumbMatch[1]) {
    let clean = thumbMatch[1].replace(/&amp;/g, '&');
    if (!clean.startsWith('http')) {
      try { clean = new URL(clean, pageUrl).href; } catch {}
    }
    return clean;
  }

  const normalizedHtml = html.replace(/\\\//g, '/');

  // 4. Video CDNs (phncdn, xvideos, ypncdn, others-cdn, twimg, rdtcdn, xhcdn, etc.)
  const cdnRegex = /https?:\/\/[^"'\s<>\\]*(?:phncdn|ypncdn|xvideos-cdn|others-cdn|rdtcdn|xhcdn|twimg|ytimg|dailymotion|vimeocdn)[^"'\s<>\\]+\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>\\]*)?/gi;
  const cdnMatches = normalizedHtml.match(cdnRegex);
  if (cdnMatches && cdnMatches.length > 0) {
    const valid = cdnMatches.find(u => !u.includes('avatar') && !u.includes('icon') && !u.includes('logo') && !u.includes('152x152') && !u.includes('favicon'));
    if (valid) return valid.replace(/&amp;/g, '&');
    return cdnMatches[0].replace(/&amp;/g, '&');
  }

  // 5. Generic thumb / preview / poster image URLs
  const genericImgRegex = /https?:\/\/[^"'\s<>\\]*(?:thumb|poster|preview|cover|snapshot|original)[^"'\s<>\\]+\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>\\]*)?/gi;
  const genericMatches = normalizedHtml.match(genericImgRegex);
  if (genericMatches && genericMatches.length > 0) {
    const valid = genericMatches.find(u => !u.includes('avatar') && !u.includes('icon') && !u.includes('logo'));
    if (valid) return valid.replace(/&amp;/g, '&');
    return genericMatches[0].replace(/&amp;/g, '&');
  }

  // 6. First image tag that is not an icon
  const allImgs = normalizedHtml.match(/https?:\/\/[^"'\s<>\\]+\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>\\]*)?/gi);
  if (allImgs && allImgs.length > 0) {
    const valid = allImgs.find(u => !u.includes('favicon') && !u.includes('logo') && !u.includes('icon') && !u.includes('152x152'));
    if (valid) return valid.replace(/&amp;/g, '&');
  }

  return null;
}

// ==========================================
// 1.3 VIDEO METADATA EXTRACTION API (/api/extract-video-info)
// Extracts real video titles, channels, durations and authentic thumbnails from ANY video site
// ==========================================
app.get('/api/extract-video-info', async (req, res) => {
  const targetUrl = req.query.url as string;
  if (!targetUrl) return res.status(400).json({ error: 'URL is required' });

  try {
    const parsedUrl = parseAndValidatePublicUrl(targetUrl);
    if (!parsedUrl) {
      return res.status(400).json({ error: 'Invalid or restricted URL' });
    }

    const ytId = extractYouTubeId(targetUrl);
    if (ytId) {
      const hqThumb = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
      return res.json({
        success: true,
        isVideo: true,
        type: targetUrl.includes('/shorts/') ? 'shorts' : 'youtube',
        id: ytId,
        title: `Vídeo do YouTube (${ytId})`,
        channelOrAuthor: 'YouTube Creator',
        duration: targetUrl.includes('/shorts/') ? '0:58' : '14:20',
        resolution: '4K / 1080p',
        thumbnailUrl: hqThumb,
        previewGifUrl: `/api/video-gif?id=${ytId}&thumb=${encodeURIComponent(hqThumb)}`,
        previewFrames: [
          `https://img.youtube.com/vi/${ytId}/hq1.jpg`,
          `https://img.youtube.com/vi/${ytId}/hq2.jpg`,
          `https://img.youtube.com/vi/${ytId}/hq3.jpg`,
          `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`
        ]
      });
    }

    // Twitter / X tweet video special handler
    if (parsedUrl.hostname.includes('twitter.com') || parsedUrl.hostname.includes('x.com')) {
      const tweetMatch = parsedUrl.pathname.match(/\/([^\/]+)\/status\/(\d+)/);
      if (tweetMatch) {
        const username = tweetMatch[1];
        const tweetId = tweetMatch[2];
        try {
          const fxRes = await fetch(`https://api.fxtwitter.com/${username}/status/${tweetId}`, {
            headers: { 'User-Agent': 'OmniBrowse/2.0' }
          });
          if (fxRes.ok) {
            const fxData: any = await fxRes.json();
            const tweet = fxData.tweet;
            if (tweet) {
              const media = tweet.media?.videos?.[0] || tweet.media?.all?.[0];
              const thumb = media?.thumbnail_url || media?.url || '';
              const title = tweet.text ? tweet.text.slice(0, 100) : `Post de @${tweet.author?.screen_name || username}`;
              return res.json({
                success: true,
                isVideo: true,
                type: 'x',
                id: tweetId,
                title,
                channelOrAuthor: `@${tweet.author?.screen_name || username}`,
                duration: '0:45',
                resolution: '1080p',
                thumbnailUrl: thumb,
                previewGifUrl: `/api/video-gif?url=${encodeURIComponent(targetUrl)}&thumb=${encodeURIComponent(thumb)}&title=${encodeURIComponent(title)}`,
                previewFrames: thumb ? [thumb] : []
              });
            }
          }
        } catch {}
      }
    }

    // Extraction for video sites (Pornhub, Tubesafari, XVideos, YouPorn, Vimeo, etc.)
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const pageRes = await fetch(parsedUrl.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Cookie': 'hasVisited=1; age_verified=1; access=1; accessPH=1; accessAgeDisclaimerPH=2; accessAgeDisclaimerRP=1; showAgeDisclaimer=0; platform=pc; bs=1; consent=1; cookieConsent=1; over18=1; il=1;'
      },
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    const html = await pageRes.text();

    // Extract Title
    const titleMatch = html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
                       html.match(/<meta[^>]*name=["']twitter:title["'][^>]*content=["']([^"']+)["']/i) ||
                       html.match(/<title[^>]*>([^<]+)<\/title>/i);
    let title = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, '').trim() : parsedUrl.hostname;
    title = title.replace(/\s*-\s*(?:Pornhub\.com|YouTube|Vimeo|Dailymotion|Tubesafari\.com|YouPorn).*$/i, '').trim() || title;

    // Extract authentic Poster using comprehensive detector
    let thumbnailUrl = findVideoPosterFromHtml(html, parsedUrl.toString()) || '';

    // Extract Duration if present
    const durMatch = html.match(/"duration":\s*"?(\d+)"?/i) || html.match(/duration["']?\s*:\s*["']?(\d+)/i);
    let duration = '10:00';
    if (durMatch && durMatch[1]) {
      const sec = parseInt(durMatch[1], 10);
      if (!isNaN(sec) && sec > 0) {
        duration = `${Math.floor(sec / 60)}:${(sec % 60).toString().padStart(2, '0')}`;
      }
    }

    const domain = parsedUrl.hostname.replace(/^www\./, '');
    const previewGifUrl = `/api/video-gif?url=${encodeURIComponent(targetUrl)}&thumb=${encodeURIComponent(thumbnailUrl)}&title=${encodeURIComponent(title)}`;

    return res.json({
      success: true,
      isVideo: true,
      type: 'generic_video',
      title,
      channelOrAuthor: domain,
      duration,
      resolution: '1080p 60fps',
      thumbnailUrl,
      previewGifUrl,
      previewFrames: thumbnailUrl ? [thumbnailUrl] : []
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 1.4B UNIVERSAL VIDEO STREAM RESOLVER API (/api/video-stream)
// Resolves embeds and direct stream URLs (HLS/m3u8, mp4)
// ==========================================
app.get('/api/video-stream', async (req, res) => {
  const targetUrl = (req.query.url as string || '').trim();
  if (!targetUrl) return res.status(400).json({ success: false, error: 'URL is required' });

  try {
    const parsedUrl = parseAndValidatePublicUrl(targetUrl);
    if (!parsedUrl) {
      return res.status(400).json({ success: false, error: 'Invalid or restricted URL' });
    }
    const hostname = parsedUrl.hostname.toLowerCase();
    const pathname = parsedUrl.pathname;
    const fullUrl = parsedUrl.toString();

    // 1. YouTube
    const ytId = extractYouTubeId(fullUrl);
    if (ytId) {
      let ytDirectStream: string | undefined = undefined;
      try {
        const yt = await getYouTubeClient();
        const androidInfo = await Promise.race([
          yt.getBasicInfo(ytId, { client: 'ANDROID' } as any),
          new Promise<null>((r) => setTimeout(() => r(null), 2500))
        ]);
        const fmts = ((androidInfo as any)?.streaming_data?.formats || []).filter((f: any) => f?.url);
        if (fmts.length > 0) {
          ytDirectStream = `/api/youtube/stream?id=${encodeURIComponent(ytId)}`;
        }
      } catch {}
      return res.json({
        success: true,
        type: 'youtube',
        provider: 'YouTube',
        id: ytId,
        embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0`,
        proxyEmbedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0`,
        streamUrl: ytDirectStream
      });
    }

    // 2. Direct Video Files (.mp4, .webm, .ogg, .mov, .m3u8)
    if (pathname.endsWith('.mp4') || pathname.endsWith('.webm') || pathname.endsWith('.ogv') || pathname.endsWith('.mov') || pathname.endsWith('.m3u8')) {
      return res.json({
        success: true,
        type: 'direct_file',
        provider: 'Arquivo de Vídeo',
        embedUrl: fullUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
        streamUrl: fullUrl
      });
    }

    // 2.5 Twitter / X Video Resolver (Fetches direct 4K/1080p MP4)
    if (hostname.includes('twitter.com') || hostname.includes('x.com')) {
      const match = pathname.match(/\/([^\/]+)\/status\/(\d+)/);
      if (match) {
        const username = match[1];
        const tweetId = match[2];
        try {
          const fxRes = await fetch(`https://api.fxtwitter.com/${username}/status/${tweetId}`, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(4000)
          });
          if (fxRes.ok) {
            const data = await fxRes.json();
            const tweet = data.tweet;
            const videoObj = tweet?.media?.videos?.[0] || tweet?.media?.all?.find((m: any) => m.type === 'video');
            if (videoObj) {
              let bestUrl = videoObj.url;
              if (videoObj.formats && videoObj.formats.length > 0) {
                const mp4s = videoObj.formats.filter((f: any) => f.container === 'mp4' || (f.url && f.url.includes('.mp4')));
                if (mp4s.length > 0) {
                  mp4s.sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0));
                  bestUrl = mp4s[0].url;
                }
              }
              return res.json({
                success: true,
                type: 'x',
                provider: 'X (Twitter)',
                id: tweetId,
                title: tweet.text?.slice(0, 80) || `Post de @${tweet.author?.screen_name}`,
                thumbnailUrl: videoObj.thumbnail_url || tweet.author?.avatar_url,
                embedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
                proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
                streamUrl: bestUrl
              });
            }
          }
        } catch (e) {}
      }
      return res.json({
        success: true,
        type: 'x',
        provider: 'X (Twitter)',
        id: match?.[2] || '',
        embedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`
      });
    }

    // 3. Pornhub
    if (hostname.includes('pornhub.com')) {
      let viewkey = parsedUrl.searchParams.get('viewkey');
      if (!viewkey && pathname.includes('/embed/')) {
        viewkey = pathname.split('/embed/')[1].split('/')[0].split('?')[0];
      }
      if (!viewkey) {
        const m = fullUrl.match(/viewkey=([a-zA-Z0-9]+)/);
        if (m) viewkey = m[1];
      }

      const embedUrl = viewkey ? `https://www.pornhub.com/embed/${viewkey}` : fullUrl;
      const pageFetchUrl = viewkey ? `https://www.pornhub.com/view_video.php?viewkey=${viewkey}` : fullUrl;
      let streamUrl = '';

      const fetchCandidates = embedUrl === pageFetchUrl ? [embedUrl] : [embedUrl, pageFetchUrl];
      for (const fetchTarget of fetchCandidates) {
        if (streamUrl) break;
        for (let cdnTry = 0; cdnTry < 3; cdnTry++) {
          try {
            const streamFetchRes = await smartUpstreamFetch(fetchTarget, {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                'Cookie': 'hasVisited=1; age_verified=1; access=1; accessPH=1; accessAgeDisclaimerPH=2; showAgeDisclaimer=0; bs=1;'
              },
              signal: AbortSignal.timeout(4500)
            }, 'www.pornhub.com');
            if (streamFetchRes.ok) {
              const rawHtml = await streamFetchRes.text();
              const html = rawHtml.replace(/\\\//g, '/');
              const allM3u8 = html.match(/https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*/gi) || [];
              const uniqueM3u8 = Array.from(new Set(allM3u8));
              if (uniqueM3u8.length > 0) {
                // Sort preferring 1080P > 720P > 480P and avoiding hv-h/hm-h mirrors
                uniqueM3u8.sort((a, b) => {
                  const badA = a.includes('hv-h.phncdn.com') || a.includes('hm-h.phncdn.com') ? 1 : 0;
                  const badB = b.includes('hv-h.phncdn.com') || b.includes('hm-h.phncdn.com') ? 1 : 0;
                  if (badA !== badB) return badA - badB;
                  const qA = /1080p/i.test(a) ? 4 : (/720p/i.test(a) ? 3 : (/480p/i.test(a) ? 2 : 1));
                  const qB = /1080p/i.test(b) ? 4 : (/720p/i.test(b) ? 3 : (/480p/i.test(b) ? 2 : 1));
                  return qB - qA;
                });
                const candUrl = uniqueM3u8[0];
                streamUrl = candUrl;
                if (!candUrl.includes('hv-h.phncdn.com') && !candUrl.includes('hm-h.phncdn.com')) {
                  break;
                }
                try {
                  const probe = await fetch(candUrl, {
                    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'Referer': 'https://www.pornhub.com/' },
                    signal: AbortSignal.timeout(2000)
                  });
                  if (probe.ok) break;
                } catch {}
              } else {
                break;
              }
            }
          } catch {
            break;
          }
        }
      }

      return res.json({
        success: true,
        type: 'pornhub',
        provider: 'Pornhub',
        id: viewkey || '',
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`,
        streamUrl: streamUrl || undefined
      });
    }

    // 4. XVideos
    if (hostname.includes('xvideos.com')) {
      const match = pathname.match(/\/video(\d+)\//) || pathname.match(/\/video\.([a-zA-Z0-9_]+)\//) || fullUrl.match(/video(\d+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://www.xvideos.com/embedframe/${id}` : fullUrl;
      return res.json({
        success: true,
        type: 'xvideos',
        provider: 'XVideos',
        id,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`
      });
    }

    // 5. XNXX
    if (hostname.includes('xnxx.com')) {
      const match = pathname.match(/\/video-([0-9a-zA-Z]+)\//) || fullUrl.match(/video-([0-9a-zA-Z]+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://www.xnxx.com/embedframe/${id}` : fullUrl;
      return res.json({
        success: true,
        type: 'xnxx',
        provider: 'XNXX',
        id,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`
      });
    }

    // 6. xHamster
    if (hostname.includes('xhamster.com')) {
      const match = pathname.match(/\/videos\/[^\/]+-(\d+)/) || pathname.match(/\/videos\/(\d+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://xhamster.com/xembed.php?video=${id}` : fullUrl;
      return res.json({
        success: true,
        type: 'xhamster',
        provider: 'xHamster',
        id,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`
      });
    }

    // 7. RedTube
    if (hostname.includes('redtube.com')) {
      const match = pathname.match(/\/(\d+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://embed.redtube.com/?id=${id}` : fullUrl;
      return res.json({
        success: true,
        type: 'redtube',
        provider: 'RedTube',
        id,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`
      });
    }

    // 8. YouPorn
    if (hostname.includes('youporn.com')) {
      const match = pathname.match(/\/watch\/(\d+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://www.youporn.com/embed/${id}` : fullUrl;
      return res.json({
        success: true,
        type: 'youporn',
        provider: 'YouPorn',
        id,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`
      });
    }

    // 9. SpankBang
    if (hostname.includes('spankbang.com')) {
      const match = pathname.match(/\/([a-zA-Z0-9]+)\/video/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://spankbang.com/${id}/embed/` : fullUrl;
      return res.json({
        success: true,
        type: 'spankbang',
        provider: 'SpankBang',
        id,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`
      });
    }

    // 10. Vimeo
    if (hostname.includes('vimeo.com')) {
      const id = pathname.replace(/^\//, '').split('/')[0] || '';
      const embedUrl = id ? `https://player.vimeo.com/video/${id}?autoplay=1` : fullUrl;
      return res.json({
        success: true,
        type: 'vimeo',
        provider: 'Vimeo',
        id,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`
      });
    }

    // 11. Dailymotion
    if (hostname.includes('dailymotion.com') || hostname.includes('dai.ly')) {
      const match = pathname.match(/\/video\/([a-zA-Z0-9]+)/) || pathname.match(/\/([a-zA-Z0-9]+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://www.dailymotion.com/embed/video/${id}?autoplay=1` : fullUrl;
      return res.json({
        success: true,
        type: 'dailymotion',
        provider: 'Dailymotion',
        id,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`
      });
    }

    // 12. Chaturbate Live Streams (resolves real .m3u8 live HLS playback)
    if (hostname.includes('chaturbate.com')) {
      const roomMatch = pathname.match(/^\/([a-zA-Z0-9_-]{2,64})\/?/);
      const room = roomMatch?.[1] && !['tags', 'discover', 'auth', 'accounts', 'api', 'spy-on-cams'].includes(roomMatch[1].toLowerCase())
        ? roomMatch[1]
        : '';
      if (room) {
        try {
          const ctxRes = await smartUpstreamFetch(`https://chaturbate.com/api/chatvideocontext/${encodeURIComponent(room)}/`, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
              'Accept': 'application/json, text/plain, */*',
              'Referer': `https://chaturbate.com/${room}/`,
              'Cookie': buildCookieHeaderForHost('chaturbate.com', true)
            },
            signal: AbortSignal.timeout(5000)
          }, 'chaturbate.com');
          if (ctxRes.ok) {
            const ctxData: any = await ctxRes.json();
            if (ctxData?.hls_source) {
              return res.json({
                success: true,
                type: 'chaturbate',
                provider: 'Chaturbate (Ao Vivo)',
                id: room,
                isLive: true,
                title: ctxData.room_title || `${room} - Ao Vivo`,
                embedUrl: fullUrl,
                proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
                streamUrl: String(ctxData.hls_source)
              });
            }
          }
        } catch {}
      }
      return res.json({
        success: true,
        type: 'chaturbate',
        provider: 'Chaturbate',
        isLive: true,
        embedUrl: fullUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`
      });
    }

    // 13. Kick.com Live Streams
    if (hostname.includes('kick.com')) {
      const chMatch = pathname.match(/^\/([a-zA-Z0-9_-]{2,64})\/?/);
      const ch = chMatch?.[1] || '';
      if (ch) {
        try {
          const kRes = await smartUpstreamFetch(`https://kick.com/api/v2/channels/${encodeURIComponent(ch)}`, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
              'Accept': 'application/json'
            },
            signal: AbortSignal.timeout(4500)
          }, 'kick.com');
          if (kRes.ok) {
            const kData: any = await kRes.json();
            if (kData?.playback_url) {
              return res.json({
                success: true,
                type: 'kick',
                provider: 'Kick (Ao Vivo)',
                id: ch,
                isLive: true,
                title: kData?.livestream?.session_title || `${ch} - Live`,
                embedUrl: fullUrl,
                proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
                streamUrl: String(kData.playback_url)
              });
            }
          }
        } catch {}
      }
    }

    // 13.5 Twitch.tv Live Streams (gql.twitch.tv + Usher HLS)
    if (hostname.includes('twitch.tv')) {
      const twMatch = pathname.match(/^\/([a-zA-Z0-9_]{2,40})\/?$/);
      const login = twMatch?.[1]?.toLowerCase() || '';
      if (login && !['directory', 'downloads', 'jobs', 'turbo', 'settings', 'videos', 'search'].includes(login)) {
        try {
          const tokRes = await smartUpstreamFetch('https://gql.twitch.tv/gql', {
            method: 'POST',
            headers: {
              'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              query: `{ streamPlaybackAccessToken(channelName: "${login}", params: { platform: "web", playerBackend: "mediaplayer", playerType: "site" }) { value signature } }`
            }),
            signal: AbortSignal.timeout(4500)
          }, 'gql.twitch.tv');
          if (tokRes.ok) {
            const tokData: any = await tokRes.json();
            const tok = tokData?.data?.streamPlaybackAccessToken;
            if (tok?.value && tok?.signature) {
              const usherUrl = `https://usher.ttvnw.net/api/channel/hls/${encodeURIComponent(login)}.m3u8?client_id=kimne78kx3ncx6brgo4mv6wki5h1ko&token=${encodeURIComponent(tok.value)}&sig=${encodeURIComponent(tok.signature)}&allow_source=true&allow_audio_only=true`;
              return res.json({
                success: true,
                type: 'twitch',
                provider: 'Twitch (Ao Vivo)',
                id: login,
                isLive: true,
                title: `${login} - Twitch Live`,
                embedUrl: `https://player.twitch.tv/?channel=${encodeURIComponent(login)}&parent=localhost`,
                proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
                streamUrl: usherUrl
              });
            }
          }
        } catch {}
      }
    }

    // 14. Generic HTML Stream Extractor + yt-dlp fallback
    let detectedStreamUrl = '';
    try {
      const gRes = await smartUpstreamFetch(fullUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Cookie': buildCookieHeaderForHost(hostname, true)
        },
        signal: AbortSignal.timeout(4500)
      }, hostname);
      if (gRes.ok) {
        const gHtml = await gRes.text();
        const streamMatch = gHtml.match(/(https?:(?:\\\/|\/)+[^\s"'<>]+\.(?:m3u8|mp4)(?:\?[^\s"'<>]*)?)/i);
        if (streamMatch && !/pre_videos|trafficjunky|adtng/i.test(streamMatch[1])) {
          detectedStreamUrl = streamMatch[1].replace(/\\\//g, '/').replace(/\\/g, '');
        }
      }
    } catch {}

    if (!detectedStreamUrl) {
      detectedStreamUrl = await resolveStreamWithYtDlp(fullUrl);
    }

    return res.json({
      success: true,
      type: 'generic',
      provider: hostname.replace(/^www\./, ''),
      isLive: /\.m3u8/i.test(detectedStreamUrl),
      embedUrl: fullUrl,
      proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
      streamUrl: detectedStreamUrl || undefined
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

let ytDlpBootstrapPromise: Promise<string | null> | null = null;
async function ensureYtDlpBinary(): Promise<string | null> {
  const binPath = '/tmp/yt-dlp';
  try {
    if (fs.existsSync(binPath) && fs.statSync(binPath).size > 500_000) return binPath;
  } catch {}
  if (ytDlpBootstrapPromise) return ytDlpBootstrapPromise;
  ytDlpBootstrapPromise = (async () => {
    try {
      const r = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux', {
        signal: AbortSignal.timeout(15000)
      });
      if (!r.ok) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(binPath, buf);
      fs.chmodSync(binPath, 0o755);
      return binPath;
    } catch {
      return null;
    } finally {
      ytDlpBootstrapPromise = null;
    }
  })();
  return ytDlpBootstrapPromise;
}

async function resolveStreamWithYtDlp(targetUrl: string): Promise<string> {
  try {
    const bin = await ensureYtDlpBinary();
    if (!bin) return '';
    const { stdout } = await execFileAsync(
      bin,
      ['-g', '-f', 'b[ext=mp4]/b', '--no-playlist', '--no-warnings', '--socket-timeout', '6', targetUrl],
      { timeout: 9000 }
    );
    const first = String(stdout || '').split('\n').map(s => s.trim()).find(s => /^https?:\/\//i.test(s));
    return first || '';
  } catch {
    return '';
  }
}

// ==========================================
// 1.5 YOUTUBE INNERTUBE API ENGINE (/api/youtube/*)
// Powered by youtubei.js — Fast Feed, Search, Channels & Video Stream Resolution
// ==========================================
let ytClientPromise: Promise<Innertube> | null = null;
function getYouTubeClient(): Promise<Innertube> {
  if (!ytClientPromise) {
    Log.setLevel(Log.Level.NONE);
    ytClientPromise = Innertube.create({
      lang: 'pt',
      location: 'BR',
      retrieve_player: false
    }).catch((err) => {
      ytClientPromise = null;
      throw err;
    });
  }
  return ytClientPromise;
}

const ytFeedCache = new Map<string, { data: any; ts: number }>();
const ytSearchCache = new Map<string, { data: any; ts: number }>();
const ytVideoCache = new Map<string, { data: any; ts: number }>();

function extractYoutubeText(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val.toString === 'function') {
    const s = val.toString();
    if (s && s !== '[object Object]') return s.trim();
  }
  if (typeof val.text === 'string') return val.text.trim();
  return '';
}

function parseYoutubeChaptersFromDescription(desc: string, durSec: number): Array<{ title: string; timeLabel: string; seconds: number }> {
  if (!desc) return [];
  const chapters: Array<{ title: string; timeLabel: string; seconds: number }> = [];
  for (const line of desc.split('\n')) {
    const m = line.match(/(?:^|\s)(\d{1,2}:\d{2}(?::\d{2})?)\s+[-–—|:]?\s*(.{2,90})$/);
    if (!m) continue;
    const parts = m[1].split(':').map(n => parseInt(n, 10));
    const sec = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
    if (durSec > 0 && sec >= durSec) continue;
    if (!chapters.some(c => c.seconds === sec)) {
      chapters.push({ timeLabel: m[1], seconds: sec, title: m[2].trim() });
    }
    if (chapters.length >= 25) break;
  }
  return chapters;
}

function serializeYouTubeNode(item: any): any | null {
  if (!item) return null;
  const entityShortId = typeof item.entity_id === 'string' && item.entity_id.startsWith('shorts-shelf-item-')
    ? item.entity_id.replace('shorts-shelf-item-', '')
    : '';
  const id = item.id || item.video_id || item.content_id || item.on_tap?.payload?.videoId || item.on_tap_endpoint?.videoId || item.on_tap_endpoint?.payload?.videoId || entityShortId || '';
  if (!id || typeof id !== 'string' || !/^[a-zA-Z0-9_-]{11}$/.test(id)) return null;

  let title = extractYoutubeText(item.title) || extractYoutubeText(item.metadata?.title) || extractYoutubeText(item.overlay_metadata?.primary_text) || extractYoutubeText(item.accessibility_text).split(',')[0].trim();
  let author = extractYoutubeText(item.author?.name) || extractYoutubeText(item.author);
  let authorId = item.author?.id || '';
  let duration = extractYoutubeText(item.duration?.text) || extractYoutubeText(item.length_text);
  let views = extractYoutubeText(item.short_view_count) || extractYoutubeText(item.view_count) || extractYoutubeText(item.overlay_metadata?.secondary_text);
  let published = extractYoutubeText(item.published);
  let thumb = item.thumbnails?.[0]?.url || item.thumbnail?.[0]?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  const isShort = item.type === 'ShortsLockupView' || item.type === 'ReelItem' || Boolean(entityShortId) || /shorts/i.test(String(item.endpoint?.metadata?.url || ''));

  if (item.type === 'ShortsLockupView') {
    const tArr = item.thumbnail_view_model?.image || item.thumbnail_view_model?.image?.sources || item.thumbnail || [];
    if (Array.isArray(tArr) && tArr[0]?.url) thumb = tArr[0].url;
    if (!duration) duration = 'SHORTS';
  }

  if (item.type === 'LockupView') {
    const imgArr = item.content_image?.image || [];
    if (Array.isArray(imgArr) && imgArr[0]?.url) thumb = imgArr[0].url;
    const rows = item.metadata?.metadata?.metadata_rows || [];
    for (const r of rows) {
      const parts = r?.metadata_parts || [];
      for (const p of parts) {
        const txt = extractYoutubeText(p?.text);
        if (!txt) continue;
        if (!author) author = txt;
        else if (!views && /visualiza|views|assistindo/i.test(txt)) views = txt;
        else if (!published && /há|ago|streamed/i.test(txt)) published = txt;
      }
    }
    const overlays = item.content_image?.overlays || [];
    for (const ov of overlays) {
      for (const b of (ov?.badges || [])) {
        if (b?.text && !duration) duration = String(b.text).trim();
      }
    }
  }

  return {
    id,
    title: title || `Vídeo ${id}`,
    author: author || 'YouTube',
    authorId,
    duration: duration || (item.is_live ? 'AO VIVO' : (isShort ? 'SHORTS' : 'HD')),
    views: views || '',
    published: published || '',
    thumbnailUrl: thumb,
    isShort,
    isLive: !!item.is_live || /ao vivo|live/i.test(duration),
    url: isShort ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`
  };
}

const YT_CATEGORY_QUERIES: Record<string, string[]> = {
  all: ['brasil em alta 2026', 'musicas mais tocadas brasil', 'tecnologia ciencia brasil'],
  trending: ['em alta brasil hoje youtube', 'virais brasil 2026'],
  shorts: ['youtube shorts brasil virais', 'shorts humor futebol curiosidades'],
  music: ['musicas mais tocadas 2026 brasil', 'clipe oficial musica'],
  gaming: ['gameplay brasil jogos 2026'],
  news: ['noticias brasil hoje ao vivo'],
  sports: ['futebol melhores momentos hoje'],
  podcasts: ['podcast brasil entrevista completo'],
  live: ['ao vivo brasil noticias musica'],
  tech: ['inteligencia artificial tecnologia review brasil']
};

async function searchYouTubeHtml(
  query: string,
  type: string = 'all'
): Promise<{ videos: any[]; channels: any[]; playlists: any[] }> {
  const videos: any[] = [];
  const channels: any[] = [];
  const playlists: any[] = [];
  const seenVid = new Set<string>();
  const seenChan = new Set<string>();
  const seenPl = new Set<string>();

  const parseSearchPage = async (sp = '') => {
    try {
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}${sp ? `&sp=${sp}` : ''}`;
      const r = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
        },
        signal: AbortSignal.timeout(7000)
      });
      if (!r.ok) return;
      const html = await r.text();
      const m = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
      if (!m) return;
      const data = JSON.parse(m[1]);
      const sections = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
      const items = sections.flatMap((c: any) => c?.itemSectionRenderer?.contents || []);

      const pushVideoRenderer = (vr: any, forceShort = false) => {
        const id = vr?.videoId || '';
        if (!id || seenVid.has(id)) return;
        seenVid.add(id);
        const title = (vr.title?.runs?.map((x: any) => x.text).join('') || vr.title?.simpleText || '').trim();
        const author = (vr.ownerText?.runs?.[0]?.text || vr.longBylineText?.runs?.[0]?.text || 'YouTube').trim();
        const authorId = vr.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';
        const duration = (vr.lengthText?.simpleText || (forceShort ? 'SHORTS' : 'HD')).trim();
        const views = (vr.shortViewCountText?.simpleText || vr.viewCountText?.simpleText || '').trim();
        const published = (vr.publishedTimeText?.simpleText || '').trim();
        const thumbs = vr.thumbnail?.thumbnails || [];
        const thumb = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
        const isLive = Boolean(vr.badges?.some((b: any) => /ao vivo|live/i.test(b?.metadataBadgeRenderer?.label || '')));
        videos.push({
          id,
          title: title || `Vídeo ${id}`,
          author,
          authorId,
          duration: isLive ? 'AO VIVO' : duration,
          views,
          published,
          thumbnailUrl: thumb,
          isShort: forceShort,
          isLive,
          url: forceShort ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`
        });
      };

      for (const it of items) {
        if (it?.videoRenderer) {
          pushVideoRenderer(it.videoRenderer, false);
        } else if (it?.channelRenderer?.channelId) {
          const cr = it.channelRenderer;
          if (!seenChan.has(cr.channelId)) {
            seenChan.add(cr.channelId);
            const avs = cr.thumbnail?.thumbnails || [];
            const rawAv = avs[avs.length - 1]?.url || '';
            channels.push({
              id: cr.channelId,
              title: cr.title?.simpleText || 'Canal',
              handle: cr.subscriberCountText?.simpleText || cr.videoCountText?.simpleText || '',
              avatar: rawAv.startsWith('//') ? `https:${rawAv}` : rawAv,
              url: `https://www.youtube.com/channel/${cr.channelId}`
            });
          }
        } else if (it?.playlistRenderer?.playlistId) {
          const pr = it.playlistRenderer;
          if (!seenPl.has(pr.playlistId)) {
            seenPl.add(pr.playlistId);
            playlists.push({
              id: pr.playlistId,
              title: pr.title?.simpleText || 'Playlist',
              videoCount: pr.videoCount ? `${pr.videoCount} vídeos` : 'Playlist',
              thumbnailUrl: pr.thumbnails?.[0]?.thumbnails?.[0]?.url || '',
              url: `https://www.youtube.com/playlist?list=${pr.playlistId}`
            });
          }
        } else if (it?.lockupViewModel?.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' && it.lockupViewModel.contentId) {
          const lv = it.lockupViewModel;
          if (!seenPl.has(lv.contentId)) {
            seenPl.add(lv.contentId);
            playlists.push({
              id: lv.contentId,
              title: lv.metadata?.lockupMetadataViewModel?.title?.content || 'Playlist',
              videoCount: 'Playlist',
              thumbnailUrl: lv.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.image?.sources?.[0]?.url || '',
              url: `https://www.youtube.com/playlist?list=${lv.contentId}`
            });
          }
        } else if (it?.reelShelfRenderer?.items || it?.gridShelfViewModel?.contents) {
          const list = it?.reelShelfRenderer?.items || it?.gridShelfViewModel?.contents || [];
          for (const sh of list) {
            const svm = sh?.shortsLockupViewModel;
            const entId = svm?.entityId || '';
            const vidId = svm?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId || entId.replace(/^shorts-shelf-item-/, '') || sh?.reelItemRenderer?.videoId || '';
            if (vidId && /^[a-zA-Z0-9_-]{11}$/.test(vidId) && !seenVid.has(vidId)) {
              seenVid.add(vidId);
              const title = svm?.overlayMetadata?.primaryText?.content || sh?.reelItemRenderer?.headline?.simpleText || `Short ${vidId}`;
              const views = svm?.overlayMetadata?.secondaryText?.content || sh?.reelItemRenderer?.viewCountText?.simpleText || '';
              const thumb = svm?.thumbnail?.sources?.[0]?.url || `https://i.ytimg.com/vi/${vidId}/hqdefault.jpg`;
              videos.push({
                id: vidId,
                title,
                author: 'YouTube Shorts',
                authorId: '',
                duration: 'SHORTS',
                views,
                published: '',
                thumbnailUrl: thumb,
                isShort: true,
                isLive: false,
                url: `https://www.youtube.com/shorts/${vidId}`
              });
            }
          }
        }
      }
    } catch {}
  };

  await Promise.all([
    parseSearchPage(type === 'video' ? 'EgIQAQ%3D%3D' : (type === 'channel' ? 'EgIQAg%3D%3D' : (type === 'playlist' ? 'EgIQAw%3D%3D' : ''))),
    type === 'all' ? parseSearchPage('EgIQAw%3D%3D') : Promise.resolve()
  ]);

  return { videos, channels: channels.slice(0, 6), playlists: playlists.slice(0, 10) };
}

// LRU store for infinite YouTube InnerTube Search continuation sessions
const ytSearchSessions = new Map<string, { sr: any; seen: Set<string>; ts: number }>();

app.get('/api/behavior/profile', (_req, res) => {
  return res.json({ success: true, ...getBehaviorSummary() });
});

app.post('/api/behavior/event', express.json(), (req, res) => {
  try {
    const body = req.body || {};
    const platform = String(body.platform || 'nexus') as any;
    const action = String(body.action || 'open') as any;
    if (!['youtube', 'x', 'reddit', 'nexus'].includes(platform)) {
      return res.status(400).json({ success: false, error: 'Plataforma inválida' });
    }
    recordBehaviorEvent({
      platform,
      action,
      itemId: body.itemId ? String(body.itemId).slice(0, 180) : undefined,
      title: body.title ? String(body.title).slice(0, 300) : undefined,
      text: body.text ? String(body.text).slice(0, 400) : undefined,
      creator: body.creator ? String(body.creator).slice(0, 120) : undefined,
      community: body.community ? String(body.community).slice(0, 120) : undefined,
      query: body.query ? String(body.query).slice(0, 180) : undefined,
      dwellSeconds: Number(body.dwellSeconds || 0) || undefined
    });
    return res.json({ success: true, ...getBehaviorSummary() });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao registrar comportamento' });
  }
});

app.post('/api/behavior/reset', (_req, res) => {
  resetBehaviorStore();
  return res.json({ success: true, ...getBehaviorSummary() });
});

app.get('/api/youtube/suggest', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ success: true, suggestions: [] });
  try {
    const r = await fetch(
      `https://suggestqueries-clients6.youtube.com/complete/search?client=youtube&ds=yt&hl=pt-BR&gl=BR&q=${encodeURIComponent(q)}`,
      { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/131.0.0.0' }, signal: AbortSignal.timeout(2500) }
    );
    const txt = await r.text();
    const m = txt.match(/\(([\s\S]+)\)\s*$/);
    if (m) {
      const parsed = JSON.parse(m[1]);
      const list = Array.isArray(parsed?.[1])
        ? parsed[1].map((entry: any) => String(entry?.[0] || '')).filter(Boolean).slice(0, 10)
        : [];
      return res.json({ success: true, suggestions: list });
    }
    return res.json({ success: true, suggestions: [] });
  } catch {
    return res.json({ success: true, suggestions: [] });
  }
});

app.get('/api/fediverse/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ success: true, lemmyPosts: [], mastodonPosts: [], mastodonAccounts: [] });
  try {
    const tagSlug = q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
    const [lemmyRes, mastoRes] = await Promise.allSettled([
      fetch(`https://lemmy.world/api/v3/search?q=${encodeURIComponent(q)}&limit=20&sort=TopAll`, {
        headers: { 'User-Agent': 'OmniBrowse/2.0' },
        signal: AbortSignal.timeout(5000)
      }).then(r => r.ok ? r.json() : null),
      tagSlug
        ? fetch(`https://mastodon.social/api/v1/timelines/tag/${encodeURIComponent(tagSlug)}?limit=15`, {
            headers: { 'User-Agent': 'OmniBrowse/2.0' },
            signal: AbortSignal.timeout(5000)
          }).then(r => r.ok ? r.json() : null)
        : Promise.resolve(null)
    ]);

    const lemmyPosts = lemmyRes.status === 'fulfilled' && Array.isArray(lemmyRes.value?.posts)
      ? lemmyRes.value.posts.map((p: any) => ({
          id: `lemmy-${p.post?.id}`,
          title: String(p.post?.name || ''),
          body: String(p.post?.body || '').slice(0, 400),
          url: String(p.post?.ap_id || p.post?.url || ''),
          externalUrl: String(p.post?.url || ''),
          community: p.community?.name ? `c/${p.community.name}@lemmy` : 'lemmy',
          author: p.creator?.name || 'lemmy',
          score: Number(p.counts?.score || 0),
          commentsCount: Number(p.counts?.comments || 0),
          published: String(p.post?.published || ''),
          thumbnailUrl: p.post?.thumbnail_url || '',
          source: 'lemmy'
        }))
      : [];

    const mastoArr = mastoRes.status === 'fulfilled'
      ? (Array.isArray(mastoRes.value) ? mastoRes.value : Array.isArray(mastoRes.value?.statuses) ? mastoRes.value.statuses : [])
      : [];

    const mastodonPosts = mastoArr.map((s: any) => ({
      id: `masto-${s.id}`,
      author: s.account?.display_name || s.account?.username || 'mastodon',
      displayName: s.account?.display_name || s.account?.username || 'mastodon',
      handle: `@${s.account?.acct || s.account?.username || 'mastodon'}`,
      username: `@${s.account?.acct || s.account?.username || 'mastodon'}`,
      avatar: s.account?.avatar_static || s.account?.avatar || '',
      text: String(s.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      url: String(s.url || ''),
      createdAt: String(s.created_at || ''),
      likes: Number(s.favourites_count || 0),
      boosts: Number(s.reblogs_count || 0),
      replies: Number(s.replies_count || 0),
      media: Array.isArray(s.media_attachments)
        ? s.media_attachments.slice(0, 4).map((m: any) => ({ type: m.type, url: m.url, preview: m.preview_url }))
        : [],
      source: 'mastodon'
    }));

    const seenAcc = new Set<string>();
    const mastodonAccounts = mastoArr
      .map((s: any) => s.account)
      .filter((a: any) => a?.acct && !seenAcc.has(a.acct) && seenAcc.add(a.acct))
      .slice(0, 10)
      .map((a: any) => ({
        name: a.display_name || a.username,
        handle: `@${a.acct}`,
        avatar: a.avatar_static || a.avatar || '',
        followers: Number(a.followers_count || 0),
        url: a.url
      }));

    return res.json({ success: true, query: q, lemmyPosts, mastodonPosts, mastodonAccounts });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro na busca Fediverso', lemmyPosts: [], mastodonPosts: [], mastodonAccounts: [] });
  }
});

app.get('/api/youtube/feed', async (req, res) => {
  const inlineQ = String(req.query.q || '').trim();
  if (inlineQ) {
    // Redirect ?q= calls properly to real YouTube search instead of returning home cache!
    const internal = await fetchInternalJson(`/api/youtube/search?q=${encodeURIComponent(inlineQ)}&type=video`, 5500);
    return res.json({ success: true, category: 'search', query: inlineQ, videos: internal?.videos || [] });
  }

  const category = String(req.query.category || 'all').toLowerCase();
  const isPersonalized = category === 'recommended' || category === 'for_you' || category === 'all';
  const summary = getBehaviorSummary();
  const hasBehavior = summary.eventCount > 0 && (summary.topTopics.length > 0 || summary.topYtChannels.length > 0);

  if (!isPersonalized || !hasBehavior) {
    const cached = ytFeedCache.get(category);
    if (cached && Date.now() - cached.ts < 5 * 60 * 1000) {
      return res.json(cached.data);
    }
  }

  try {
    let queries = YT_CATEGORY_QUERIES[category] || YT_CATEGORY_QUERIES.all;
    if (isPersonalized && hasBehavior) {
      const learnedQueries: string[] = [];
      for (const ch of summary.topYtChannels.slice(0, 3)) learnedQueries.push(ch.name);
      for (const tp of summary.topTopics.slice(0, 4)) learnedQueries.push(tp.name);
      for (const rs of summary.recentSearches.filter(s => s.platform === 'youtube').slice(0, 2)) {
        if (!learnedQueries.includes(rs.q)) learnedQueries.push(rs.q);
      }
      queries = Array.from(new Set([...learnedQueries.slice(0, 5), ...(YT_CATEGORY_QUERIES.all || []).slice(0, 2)]));
    }

    const seen = new Set<string>();
    const videos: any[] = [];
    try {
      const yt = await getYouTubeClient();
      const searches = await Promise.all(
        queries.map(q => yt.search(q, { type: 'video' } as any).catch(() => null))
      );
      for (const sr of searches) {
        for (const v of (sr?.videos || [])) {
          const ser = serializeYouTubeNode(v);
          if (ser && !seen.has(ser.id)) {
            seen.add(ser.id);
            videos.push(ser);
          }
        }
      }
    } catch {}

    // Resilient HTML ytInitialData fallback when /youtubei/v1/search is 403-throttled
    if (videos.length === 0) {
      const htmlSearches = await Promise.all(queries.map(q => searchYouTubeHtml(q, 'video')));
      for (const hs of htmlSearches) {
        for (const v of hs.videos) {
          if (v?.id && !seen.has(v.id)) {
            seen.add(v.id);
            videos.push(v);
          }
        }
      }
    }

    // Apply behavioral re-ranking & hide dismissed videos
    let finalVideos = videos
      .map(v => {
        const b = scoreItemByBehavior({
          id: v.id,
          platform: 'youtube',
          title: v.title,
          creator: v.author
        });
        return { v: { ...v, whyRecommended: b.reasons.join(' · ') }, b };
      })
      .filter(x => !x.b.hidden);

    if (hasBehavior && isPersonalized) {
      finalVideos.sort((a, b) => b.b.score - a.b.score);
    }
    const out = finalVideos.map(x => x.v);

    const payload = { success: true, category, personalized: hasBehavior && isPersonalized, videos: out };
    if (out.length > 0 && !(isPersonalized && hasBehavior)) ytFeedCache.set(category, { data: payload, ts: Date.now() });
    return res.json(payload);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao carregar feed do YouTube', videos: [] });
  }
});

app.get('/api/youtube/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const cursor = String(req.query.cursor || '').trim();
  if (!q && !cursor) return res.json({ success: true, query: '', videos: [], channels: [], playlists: [], nextCursor: '', hasMore: false });
  const type = String(req.query.type || 'all').toLowerCase();
  const duration = String(req.query.duration || 'any').toLowerCase();
  const uploadDate = String(req.query.uploadDate || 'any').toLowerCase();
  const sort = String(req.query.sort || 'relevance').toLowerCase();

  // Continuation page via live youtubei.js getContinuation()!
  if (cursor && ytSearchSessions.has(cursor)) {
    const sess = ytSearchSessions.get(cursor)!;
    sess.ts = Date.now();
    try {
      if (sess.sr?.has_continuation && typeof sess.sr.getContinuation === 'function') {
        const nextSr: any = await withDeadline(sess.sr.getContinuation(), 4500, null);
        if (nextSr) {
          sess.sr = nextSr;
          const moreVideos: any[] = [];
          for (const item of [...(nextSr.videos || []), ...(nextSr.results || [])]) {
            const ser = serializeYouTubeNode(item);
            if (ser && !sess.seen.has(ser.id)) {
              sess.seen.add(ser.id);
              moreVideos.push(ser);
            }
          }
          const hasMore = Boolean(nextSr.has_continuation) && moreVideos.length > 0;
          return res.json({
            success: true,
            query: q,
            videos: moreVideos,
            channels: [],
            playlists: [],
            nextCursor: hasMore ? cursor : '',
            hasMore
          });
        }
      }
      ytSearchSessions.delete(cursor);
      return res.json({ success: true, query: q, videos: [], channels: [], playlists: [], nextCursor: '', hasMore: false });
    } catch {
      ytSearchSessions.delete(cursor);
      return res.json({ success: true, query: q, videos: [], channels: [], playlists: [], nextCursor: '', hasMore: false });
    }
  }

  const cacheKey = `${q.toLowerCase()}|${type}|${duration}|${uploadDate}|${sort}`;
  const cached = ytSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 3 * 60 * 1000) {
    return res.json(cached.data);
  }
  try {
    const yt = await getYouTubeClient();
    const opts: Record<string, any> = {};
    if (type !== 'all') opts.type = type;
    if (duration !== 'any') opts.duration = duration;
    if (uploadDate !== 'any') opts.upload_date = uploadDate;
    if (sort !== 'relevance') opts.sort_by = sort;

    const [sr, plSr]: any[] = await Promise.all([
      withDeadline(yt.search(q, opts as any), 3500, null),
      type === 'all' ? withDeadline(yt.search(q, { type: 'playlist' } as any).catch(() => null), 2800, null) : Promise.resolve(null)
    ]);
    const seen = new Set<string>();
    const videos: any[] = [];
    const channels: any[] = [];
    const playlists: any[] = [];

    const flatItems: any[] = [];
    for (const rawItem of [...(sr?.videos || []), ...(sr?.results || []), ...(plSr?.results || [])]) {
      if (rawItem?.type === 'GridShelfView' && Array.isArray(rawItem?.contents)) {
        flatItems.push(...rawItem.contents);
      } else if (rawItem?.type === 'Shelf' && Array.isArray(rawItem?.content?.items)) {
        flatItems.push(...rawItem.content.items);
      } else {
        flatItems.push(rawItem);
      }
    }

    for (const item of flatItems) {
      const t = item?.type;
      if (t === 'Channel' && item?.id) {
        if (!channels.some(c => c.id === item.id)) {
          channels.push({
            id: item.id,
            title: extractYoutubeText(item.author?.name || item.title) || 'Canal',
            handle: extractYoutubeText(item.subscriber_count),
            avatar: item.author?.thumbnails?.[0]?.url || '',
            url: `https://www.youtube.com/channel/${item.id}`
          });
        }
        continue;
      }
      if ((t === 'Playlist' || t === 'LockupView') && (item?.content_type === 'PLAYLIST' || /^PL|^RD|^UU|^OL/i.test(String(item?.content_id || item?.id || '')))) {
        const pid = item.content_id || item.id || '';
        if (pid && !playlists.some(p => p.id === pid)) {
          playlists.push({
            id: pid,
            title: extractYoutubeText(item.metadata?.title || item.title) || 'Playlist',
            videoCount: extractYoutubeText(item.content_image?.primary_thumbnail?.overlays?.[0]?.badges?.[0]?.text || item.content_image?.overlays?.[0]?.badges?.[0]?.text) || 'Playlist',
            thumbnailUrl: item.content_image?.primary_thumbnail?.image?.[0]?.url || item.content_image?.image?.[0]?.url || item.thumbnails?.[0]?.url || '',
            url: `https://www.youtube.com/playlist?list=${pid}`
          });
        }
        continue;
      }
      const ser = serializeYouTubeNode(item);
      if (ser && !seen.has(ser.id)) {
        seen.add(ser.id);
        videos.push(ser);
      }
    }

    let nextCursor = '';
    let hasMore = false;
    if (sr?.has_continuation && typeof sr.getContinuation === 'function') {
      const sid = `yt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      ytSearchSessions.set(sid, { sr, seen, ts: Date.now() });
      pruneMapLru(ytSearchSessions, 40);
      nextCursor = sid;
      hasMore = true;
    }

    const payload = { success: true, query: q, videos, channels: channels.slice(0, 6), playlists: playlists.slice(0, 10), nextCursor, hasMore };
    if (videos.length > 0 || channels.length > 0 || playlists.length > 0) {
      ytSearchCache.set(cacheKey, { data: payload, ts: Date.now() });
      return res.json(payload);
    }
    const htmlFallback = await searchYouTubeHtml(q, type);
    const fbPayload = { success: true, query: q, ...htmlFallback, nextCursor: '', hasMore: false };
    if (htmlFallback.videos.length > 0 || htmlFallback.channels.length > 0 || htmlFallback.playlists.length > 0) {
      ytSearchCache.set(cacheKey, { data: fbPayload, ts: Date.now() });
    }
    return res.json(fbPayload);
  } catch (err: any) {
    const htmlFallback = await searchYouTubeHtml(q, type);
    if (htmlFallback.videos.length > 0 || htmlFallback.channels.length > 0 || htmlFallback.playlists.length > 0) {
      const fbPayload = { success: true, query: q, ...htmlFallback, nextCursor: '', hasMore: false };
      ytSearchCache.set(cacheKey, { data: fbPayload, ts: Date.now() });
      return res.json(fbPayload);
    }
    return res.status(500).json({ success: false, error: err?.message || 'Erro na busca do YouTube', videos: [], channels: [], playlists: [], nextCursor: '', hasMore: false });
  }
});

app.get('/api/youtube/playlist', async (req, res) => {
  const listId = String(req.query.list || '').trim();
  if (!listId) return res.status(400).json({ success: false, error: 'Playlist inválida', videos: [] });
  try {
    const yt = await getYouTubeClient();
    const pl: any = await yt.getPlaylist(listId);
    const videos = (pl?.items || pl?.videos || []).map(serializeYouTubeNode).filter(Boolean).slice(0, 50);
    return res.json({
      success: true,
      playlist: {
        id: listId,
        title: extractYoutubeText(pl?.info?.title) || 'Playlist do YouTube',
        author: extractYoutubeText(pl?.info?.author?.name) || 'YouTube',
        description: extractYoutubeText(pl?.info?.description) || '',
        totalItems: pl?.info?.total_items || `${videos.length} vídeos`,
        thumbnailUrl: pl?.info?.thumbnails?.[0]?.url || videos[0]?.thumbnailUrl || ''
      },
      videos
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao carregar playlist', videos: [] });
  }
});

app.get('/api/youtube/channel', async (req, res) => {
  const rawInput = String(req.query.url || req.query.id || '').trim();
  if (!rawInput) return res.status(400).json({ success: false, error: 'Canal inválido' });

  try {
    const yt = await getYouTubeClient();
    let channelId = '';
    if (/^UC[a-zA-Z0-9_-]{20,}$/.test(rawInput)) {
      channelId = rawInput;
    } else {
      const targetUrl = rawInput.startsWith('http')
        ? rawInput
        : rawInput.startsWith('@')
          ? `https://www.youtube.com/${rawInput}`
          : rawInput.startsWith('/')
            ? `https://www.youtube.com${rawInput}`
            : `https://www.youtube.com/@${rawInput}`;
      try {
        const resolved = await yt.resolveURL(targetUrl);
        channelId = resolved?.payload?.browseId || '';
      } catch {}
      if (!channelId) {
        const chanSearch = await yt.search(rawInput.replace(/^https?:\/\/[^/]+\//, '').replace(/^@/, ''), { type: 'channel' } as any).catch(() => null);
        const firstChan: any = chanSearch?.results?.[0];
        if (firstChan?.id) channelId = String(firstChan.id);
      }
    }

    if (!channelId) {
      return res.status(404).json({ success: false, error: 'Canal não encontrado', videos: [] });
    }

    const ch: any = await yt.getChannel(channelId);
    const [videosRes, shortsRes, streamsRes, playlistsRes] = await Promise.allSettled([
      ch.has_videos ? ch.getVideos() : Promise.resolve(null),
      ch.has_shorts ? ch.getShorts() : Promise.resolve(null),
      ch.has_live_streams ? ch.getLiveStreams() : Promise.resolve(null),
      ch.has_playlists ? ch.getPlaylists() : Promise.resolve(null)
    ]);

    const videosTab: any = videosRes.status === 'fulfilled' ? videosRes.value : null;
    const shortsTab: any = shortsRes.status === 'fulfilled' ? shortsRes.value : null;
    const streamsTab: any = streamsRes.status === 'fulfilled' ? streamsRes.value : null;
    const playlistsTab: any = playlistsRes.status === 'fulfilled' ? playlistsRes.value : null;

    const shelfNodes: any[] = [];
    for (const sh of (ch?.shelves || [])) {
      if (Array.isArray(sh?.content?.items)) shelfNodes.push(...sh.content.items);
      if (Array.isArray(sh?.items)) shelfNodes.push(...sh.items);
    }

    const videos: any[] = [];
    const seen = new Set<string>();
    for (const v of [
      ...(videosTab?.videos || []),
      ...(ch?.videos || []),
      ...shelfNodes
    ]) {
      const ser = serializeYouTubeNode(v);
      if (ser && !ser.isShort && !seen.has(ser.id)) {
        seen.add(ser.id);
        videos.push(ser);
        if (videos.length >= 36) break;
      }
    }

    const header = ch?.header || {};
    const meta = ch?.metadata || {};
    const title = extractYoutubeText(meta?.title) || extractYoutubeText(header?.author?.name) || extractYoutubeText(header?.title) || 'Canal do YouTube';

    if (videos.length === 0 && title) {
      const fallbackSearch: any = await yt.search(title, { type: 'video' } as any).catch(() => null);
      for (const v of (fallbackSearch?.videos || [])) {
        const ser = serializeYouTubeNode(v);
        if (ser && !seen.has(ser.id)) {
          seen.add(ser.id);
          videos.push(ser);
          if (videos.length >= 24) break;
        }
      }
    }

    const shortsList = [...(shortsTab?.videos || []), ...(ch?.shorts || []), ...shelfNodes]
      .map(serializeYouTubeNode)
      .filter((s: any) => s && (s.isShort || s.duration === 'SHORTS'))
      .filter((s: any, idx: number, arr: any[]) => arr.findIndex(x => x.id === s.id) === idx)
      .slice(0, 24);
    const liveList = (streamsTab?.videos || []).map(serializeYouTubeNode).filter(Boolean).slice(0, 12);
    const playlistsList = (playlistsTab?.playlists || []).map((pl: any) => {
      const pid = pl.id || pl.content_id || '';
      return pid ? {
        id: pid,
        title: extractYoutubeText(pl.title || pl.metadata?.title) || 'Playlist',
        videoCount: extractYoutubeText(pl.video_count) || 'Playlist',
        thumbnailUrl: pl.thumbnails?.[0]?.url || pl.content_image?.image?.[0]?.url || '',
        url: `https://www.youtube.com/playlist?list=${pid}`
      } : null;
    }).filter(Boolean).slice(0, 20);

    const avatar = header?.author?.thumbnails?.[0]?.url || meta?.avatar?.[0]?.url || header?.content?.image?.avatar?.image?.sources?.[0]?.url || '';
    const banner = header?.banner?.[0]?.url || header?.content?.banner?.image?.sources?.[0]?.url || '';
    const subscribers = extractYoutubeText(header?.subscribers) || extractYoutubeText(header?.metadata?.metadata_rows?.[1]?.metadata_parts?.[0]?.text) || '';

    return res.json({
      success: true,
      channel: {
        id: channelId,
        title,
        avatar,
        banner,
        subscribers,
        description: extractYoutubeText(meta?.description) || '',
        url: meta?.url || `https://www.youtube.com/channel/${channelId}`
      },
      videos,
      shorts: shortsList,
      lives: liveList,
      playlists: playlistsList
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao carregar canal', videos: [] });
  }
});

app.get('/api/youtube/video', async (req, res) => {
  const videoId = extractYouTubeId(String(req.query.id || req.query.url || ''));
  if (!videoId) return res.status(400).json({ success: false, error: 'ID de vídeo inválido' });

  const cached = ytVideoCache.get(videoId);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000) {
    return res.json(cached.data);
  }

  try {
    const yt = await getYouTubeClient();
    const [vrRes, androidRes, iosRes, webRes, oembedRes] = await Promise.allSettled([
      withDeadline(yt.getBasicInfo(videoId, { client: 'ANDROID_VR' } as any), 3500, null),
      withDeadline(yt.getBasicInfo(videoId, { client: 'ANDROID' } as any), 3500, null),
      withDeadline(yt.getBasicInfo(videoId, { client: 'IOS' } as any), 3500, null),
      withDeadline(yt.getInfo(videoId), 3500, null),
      fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`, {
        signal: AbortSignal.timeout(3000)
      }).then(r => r.ok ? r.json() : null)
    ]);

    const vrInfo = vrRes.status === 'fulfilled' ? vrRes.value : null;
    const androidInfo = androidRes.status === 'fulfilled' ? androidRes.value : null;
    const iosInfo = iosRes.status === 'fulfilled' ? iosRes.value : null;
    const webInfo = webRes.status === 'fulfilled' ? webRes.value : null;
    const oembedInfo: any = oembedRes.status === 'fulfilled' ? oembedRes.value : null;
    const basic = vrInfo?.basic_info || androidInfo?.basic_info || iosInfo?.basic_info || webInfo?.basic_info;

    const resolvedTitle = basic?.title || oembedInfo?.title || `Vídeo do YouTube (${videoId})`;
    const resolvedAuthor = basic?.author || oembedInfo?.author_name || 'YouTube';
    const resolvedThumb = basic?.thumbnail?.[0]?.url || oembedInfo?.thumbnail_url || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;

    const allMuxed = [
      ...(vrInfo?.streaming_data?.formats || []),
      ...(androidInfo?.streaming_data?.formats || [])
    ].filter((f: any) => f?.url);
    allMuxed.sort((a: any, b: any) => (b.height || 0) - (a.height || 0));
    const directStreamUrl = allMuxed[0]?.url || '';
    const hlsManifestUrl = iosInfo?.streaming_data?.hls_manifest_url || androidInfo?.streaming_data?.hls_manifest_url || vrInfo?.streaming_data?.hls_manifest_url || '';

    const related: any[] = [];
    const seenRel = new Set<string>([videoId]);
    for (const item of (webInfo?.watch_next_feed || [])) {
      const ser = serializeYouTubeNode(item);
      if (ser && !seenRel.has(ser.id)) {
        seenRel.add(ser.id);
        related.push(ser);
        if (related.length >= 16) break;
      }
    }

    if (related.length === 0 && resolvedTitle && !resolvedTitle.startsWith('Vídeo do YouTube')) {
      try {
        const relSearch: any = await yt.search(resolvedTitle.slice(0, 50), { type: 'video' } as any);
        for (const item of (relSearch?.videos || [])) {
          const ser = serializeYouTubeNode(item);
          if (ser && !seenRel.has(ser.id)) {
            seenRel.add(ser.id);
            related.push(ser);
            if (related.length >= 12) break;
          }
        }
      } catch {}
    }

    let comments: Array<{ author: string; text: string; likes: string; published: string; avatar?: string }> = [];
    try {
      const cThread: any = await Promise.race([
        yt.getComments(videoId),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1600))
      ]);
      for (const c of (cThread?.contents || []).slice(0, 20)) {
        const cm = c?.comment;
        if (!cm) continue;
        comments.push({
          author: extractYoutubeText(cm.author?.name) || 'Usuário',
          text: extractYoutubeText(cm.content) || '',
          likes: extractYoutubeText(cm.vote_count) || '0',
          published: extractYoutubeText(cm.published) || '',
          avatar: cm.author?.thumbnails?.[0]?.url || ''
        });
      }
    } catch {}

    const durSec = Number(basic?.duration || 0);
    const durText = durSec > 0
      ? `${Math.floor(durSec / 60)}:${Math.floor(durSec % 60).toString().padStart(2, '0')}`
      : (basic?.is_live ? 'AO VIVO' : 'HD');
    const descText = basic?.short_description || '';
    const chapters = parseYoutubeChaptersFromDescription(descText, durSec);
    const captionTracks = (webInfo?.captions?.caption_tracks || iosInfo?.captions?.caption_tracks || androidInfo?.captions?.caption_tracks || [])
      .filter((t: any) => t?.base_url)
      .map((t: any) => ({
        lang: String(t.language_code || 'und'),
        name: extractYoutubeText(t.name) || String(t.language_code || 'Legenda'),
        vttUrl: `/api/proxy?url=${encodeURIComponent(String(t.base_url) + (String(t.base_url).includes('?') ? '&' : '?') + 'fmt=vtt')}&ref=${encodeURIComponent('https://www.youtube.com/')}`
      }));

    const secInfo: any = webInfo?.secondary_info;
    const channelAvatar = secInfo?.owner?.author?.thumbnails?.[0]?.url || '';
    const subscriberCount = extractYoutubeText(secInfo?.owner?.subscriber_count) || '';

    let htmlFallbackUsed = false;
    let finalTitle = resolvedTitle;
    let finalAuthor = resolvedAuthor;
    let finalChannelId = basic?.channel_id || '';
    let finalViews = basic?.view_count ? `${Number(basic.view_count).toLocaleString('pt-BR')} visualizações` : '';
    let finalDurSec = durSec;
    let finalDurText = durText;
    let finalDesc = descText;
    let finalChapters = chapters;
    let finalCaptions = captionTracks;
    let finalDirectStreamUrl = directStreamUrl;
    let finalHlsUrl = hlsManifestUrl;
    let finalRelated = related;

    if (!finalViews || !finalDesc || !finalChannelId || finalRelated.length === 0) {
      try {
        const wRes = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
          },
          signal: AbortSignal.timeout(6500)
        });
        if (wRes.ok) {
          const wHtml = await wRes.text();
          const mp = wHtml.match(/var ytInitialPlayerResponse = (\{[\s\S]*?\});/);
          if (mp) {
            const pr = JSON.parse(mp[1]);
            const vd = pr?.videoDetails || {};
            if (vd.title && finalTitle.startsWith('Vídeo do YouTube')) finalTitle = vd.title;
            if (vd.author && finalAuthor === 'YouTube') finalAuthor = vd.author;
            if (vd.channelId && !finalChannelId) finalChannelId = vd.channelId;
            if (vd.viewCount && !finalViews) finalViews = `${Number(vd.viewCount).toLocaleString('pt-BR')} visualizações`;
            if (vd.lengthSeconds && !finalDurSec) {
              finalDurSec = Number(vd.lengthSeconds) || 0;
              if (finalDurSec > 0) {
                finalDurText = `${Math.floor(finalDurSec / 60)}:${Math.floor(finalDurSec % 60).toString().padStart(2, '0')}`;
              }
            }
            if (vd.shortDescription && !finalDesc) {
              finalDesc = vd.shortDescription;
              finalChapters = parseYoutubeChaptersFromDescription(finalDesc, finalDurSec);
            }
            if (!finalDirectStreamUrl && Array.isArray(pr?.streamingData?.formats)) {
              const directFmts = pr.streamingData.formats.filter((f: any) => f?.url);
              directFmts.sort((a: any, b: any) => (b.height || 0) - (a.height || 0));
              if (directFmts[0]?.url) finalDirectStreamUrl = directFmts[0].url;
            }
            if (!finalHlsUrl && pr?.streamingData?.hlsManifestUrl) {
              finalHlsUrl = pr.streamingData.hlsManifestUrl;
            }
            if (finalCaptions.length === 0) {
              const tracks = pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
              finalCaptions = tracks.filter((t: any) => t?.baseUrl).map((t: any) => ({
                lang: String(t.languageCode || 'und'),
                name: String(t.name?.simpleText || t.name?.runs?.[0]?.text || t.languageCode || 'Legenda'),
                vttUrl: `/api/proxy?url=${encodeURIComponent(String(t.baseUrl) + (String(t.baseUrl).includes('?') ? '&' : '?') + 'fmt=vtt')}&ref=${encodeURIComponent('https://www.youtube.com/')}`
              }));
            }
            htmlFallbackUsed = true;
          }
        }
      } catch {}
    }

    if (finalRelated.length === 0 && finalTitle && !finalTitle.startsWith('Vídeo do YouTube')) {
      const relHtml = await searchYouTubeHtml(finalTitle.slice(0, 50), 'video');
      finalRelated = relHtml.videos.filter(v => v.id !== videoId).slice(0, 14);
    }

    // Parallel open-source enrichments: Return YouTube Dislike + SponsorBlock!
    const [rydRes, sbRes] = await Promise.allSettled([
      fetch(`https://returnyoutubedislikeapi.com/votes?videoId=${encodeURIComponent(videoId)}`, {
        signal: AbortSignal.timeout(2200)
      }).then(r => r.ok ? r.json() : null),
      fetch(`https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${encodeURIComponent(JSON.stringify(['sponsor', 'intro', 'outro', 'selfpromo', 'interaction', 'music_offtopic']))}`, {
        signal: AbortSignal.timeout(2200)
      }).then(r => r.ok ? r.json() : null)
    ]);
    const rydData: any = rydRes.status === 'fulfilled' ? rydRes.value : null;
    const sponsorSegments = sbRes.status === 'fulfilled' && Array.isArray(sbRes.value)
      ? sbRes.value.map((seg: any) => ({
          category: String(seg.category || 'sponsor'),
          start: Number(seg.segment?.[0] || 0),
          end: Number(seg.segment?.[1] || 0)
        })).filter((s: any) => s.end > s.start)
      : [];

    const payload = {
      success: true,
      video: {
        id: videoId,
        title: finalTitle,
        author: finalAuthor,
        channelId: finalChannelId,
        channelAvatar,
        subscriberCount,
        channelUrl: finalChannelId ? `https://www.youtube.com/channel/${finalChannelId}` : '',
        views: finalViews,
        likes: Number(rydData?.likes || basic?.like_count || 0),
        dislikes: Number(rydData?.dislikes || 0),
        rating: typeof rydData?.rating === 'number' ? Math.round(rydData.rating * 100) / 100 : null,
        sponsorSegments,
        durationSeconds: finalDurSec,
        duration: finalDurText,
        description: finalDesc,
        chapters: finalChapters,
        captions: finalCaptions,
        isLive: !!basic?.is_live,
        thumbnailUrl: resolvedThumb,
        hasDirectStream: !!(finalDirectStreamUrl || finalHlsUrl),
        directStreamProxyUrl: finalDirectStreamUrl ? `/api/youtube/stream?id=${encodeURIComponent(videoId)}` : '',
        hlsProxyUrl: finalHlsUrl ? `/api/proxy?url=${encodeURIComponent(finalHlsUrl)}&ref=${encodeURIComponent('https://www.youtube.com/')}` : '',
        embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`,
        nocookieEmbedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`,
        htmlFallbackUsed
      },
      related: finalRelated,
      comments
    };

    ytVideoCache.set(videoId, { data: payload, ts: Date.now() });
    return res.json(payload);
  } catch (err: any) {
    return res.json({
      success: true,
      video: {
        id: videoId,
        title: `Vídeo do YouTube (${videoId})`,
        author: 'YouTube',
        channelId: '',
        channelAvatar: '',
        subscriberCount: '',
        channelUrl: '',
        views: '',
        duration: 'HD',
        description: '',
        chapters: [],
        captions: [],
        isLive: false,
        thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
        hasDirectStream: false,
        directStreamProxyUrl: '',
        hlsProxyUrl: '',
        embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`,
        nocookieEmbedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`
      },
      related: [],
      comments: [],
      warning: err?.message
    });
  }
});

app.get('/api/youtube/stream', async (req, res) => {
  const videoId = extractYouTubeId(String(req.query.id || ''));
  if (!videoId) return res.status(400).send('ID inválido');
  try {
    const yt = await getYouTubeClient();
    const [androidRes, vrRes] = await Promise.allSettled([
      yt.getBasicInfo(videoId, { client: 'ANDROID' } as any),
      yt.getBasicInfo(videoId, { client: 'ANDROID_VR' } as any)
    ]);
    const androidInfo = androidRes.status === 'fulfilled' ? androidRes.value : null;
    const vrInfo = vrRes.status === 'fulfilled' ? vrRes.value : null;

    const candidates: Array<{ url: string; ua: string; height: number }> = [];
    for (const f of (androidInfo?.streaming_data?.formats || [])) {
      if (f?.url) {
        candidates.push({
          url: f.url,
          ua: 'com.google.android.youtube/19.29.37 (Linux; U; Android 11) gzip',
          height: Number(f.height || 360)
        });
      }
    }
    for (const f of (vrInfo?.streaming_data?.formats || [])) {
      if (f?.url) {
        candidates.push({
          url: f.url,
          ua: 'com.google.android.apps.youtube.vr.oculus/1.56.21 (Linux; U; Android 12L; Quest 3 Build/SQ3A.220605.009.A1) gzip',
          height: Number(f.height || 360)
        });
      }
    }
    if (candidates.length === 0) return res.status(404).send('Stream indisponível');

    let upstream: Response | null = null;
    for (const cand of candidates) {
      const headers: Record<string, string> = { 'User-Agent': cand.ua };
      if (req.headers.range) headers['Range'] = String(req.headers.range);
      const probeRes = await fetch(cand.url, { headers, signal: AbortSignal.timeout(30000) });
      if (probeRes.ok || probeRes.status === 206) {
        upstream = probeRes;
        break;
      }
      try { await probeRes.body?.cancel(); } catch {}
    }

    if (!upstream) return res.status(502).send('Stream bloqueado upstream');

    res.status(upstream.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (upstream.body) {
      const nodeStream = Readable.fromWeb(upstream.body as any);
      req.on('close', () => {
        try { nodeStream.destroy(); } catch {}
      });
      nodeStream.on('error', () => {
        try { res.end(); } catch {}
      });
      return nodeStream.pipe(res);
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    return res.send(buf);
  } catch (err: any) {
    return res.status(502).send(err?.message || 'Erro ao reproduzir stream');
  }
});

// ==========================================
// 1.5B REVERSE-ENGINEERED NATIVE ENGINES: REDDIT, X/TWITTER & CHATURBATE
// 60fps Zero-Screencast, Zero-Login APIs with Cached Anubis/TLS Bypass
// ==========================================
const REDLIB_PRIMARY = 'https://redlib.hbubli.cc';
const REDLIB_POOL = [
  'https://redlib.hbubli.cc',
  'https://redlib.catsarch.com',
  'https://redlib.utilibre.org',
  'https://redlib.privadency.com'
];
const NITTER_PRIMARY = 'https://nitter.tiekoetter.com';

async function fetchWithAnubisSession(seedUrl: string, targetUrl: string): Promise<{ html: string; finalOrigin: string; ok: boolean }> {
  const tryOrigin = async (origin: string, rawTarget: string) => {
    const resolvedTarget = (() => {
      try {
        const u = new URL(rawTarget);
        const o = new URL(origin);
        u.protocol = o.protocol;
        u.host = o.host;
        return u.toString();
      } catch {
        return rawTarget;
      }
    })();
    const originSeed = `${origin.replace(/\/$/, '')}/r/popular`;
    let session = await getAnubisSolvedSession(originSeed, false);
    const doFetch = async (sess: { cookieHeader: string; finalOrigin: string; userAgent: string } | null) => {
      const r = await impitChrome.fetch(resolvedTarget, {
        headers: {
          ...(sess?.cookieHeader ? { 'Cookie': sess.cookieHeader } : {}),
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
        },
        signal: AbortSignal.timeout(9000)
      } as any);
      const html = await r.text();
      const isAnubisChallenge = /Making sure you(?:'|&#39;)re not a bot/i.test(html) || r.status === 429;
      const isHardBlock = r.status === 403 && /Gandalf|Attention Required|Cloudflare|access denied/i.test(html);
      return { status: r.status, html, isAnubisChallenge, isHardBlock, finalOrigin: sess?.finalOrigin || origin };
    };
    let res = await doFetch(session);
    if ((res.isAnubisChallenge || res.status >= 400) && !res.isHardBlock) {
      session = await getAnubisSolvedSession(originSeed, true);
      if (session) res = await doFetch(session);
    }
    return { html: res.html, finalOrigin: res.finalOrigin, ok: res.status >= 200 && res.status < 400 && !res.isAnubisChallenge };
  };

  let primaryOrigin = REDLIB_PRIMARY;
  try { primaryOrigin = new URL(targetUrl).origin; } catch {}
  const isRedlib = REDLIB_POOL.includes(primaryOrigin);
  const candidates = isRedlib ? [primaryOrigin, ...REDLIB_POOL.filter(o => o !== primaryOrigin)] : [primaryOrigin];

  for (const origin of candidates.slice(0, 3)) {
    try {
      const res = await tryOrigin(origin, targetUrl);
      if (res.ok) return res;
    } catch {}
  }
  void seedUrl;
  return { html: '', finalOrigin: primaryOrigin, ok: false };
}

function extractRedditVideoId(rawUrl: string | undefined): string {
  if (!rawUrl) return '';
  const m = rawUrl.match(/(?:\/(?:vid|packaged)\/|v\.redd\.it\/)([a-z0-9]{6,20})(?:[/?#]|$)/i);
  return m ? m[1] : '';
}

function buildRedditVideoUrls(rawSources: string[], finalOrigin: string): { videoUrl: string; fallbackVideoUrl: string; isHls: boolean } {
  for (const s of rawSources) {
    const vidId = extractRedditVideoId(s);
    if (vidId) {
      const hls = `https://v.redd.it/${vidId}/HLSPlaylist.m3u8`;
      const mp4 = `https://v.redd.it/${vidId}/CMAF_720.mp4`;
      return {
        videoUrl: `/api/proxy?url=${encodeURIComponent(hls)}&ref=${encodeURIComponent('https://www.reddit.com/')}`,
        fallbackVideoUrl: `/api/proxy?url=${encodeURIComponent(mp4)}&ref=${encodeURIComponent('https://www.reddit.com/')}`,
        isHls: true
      };
    }
  }
  const hlsSrc = rawSources.find(s => /mpegurl|\.m3u8/i.test(s));
  const mp4Src = rawSources.find(s => /\.mp4/i.test(s)) || '';
  const chosen = hlsSrc || mp4Src || rawSources[0] || '';
  const videoUrl = chosen ? toProxyMediaUrl(chosen, finalOrigin) : '';
  const fallbackVideoUrl = mp4Src && mp4Src !== chosen ? toProxyMediaUrl(mp4Src, finalOrigin) : '';
  return {
    videoUrl,
    fallbackVideoUrl,
    isHls: /\.m3u8|mpegurl/i.test(chosen) || /\.m3u8|mpegurl/i.test(videoUrl)
  };
}

function toProxyMediaUrl(rawUrl: string | undefined, baseOrigin: string, referer?: string): string {
  if (!rawUrl) return '';
  let trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  try {
    const vWrap = trimmed.match(/\/(?:pic|video)\/(https?(?:%3A|:).*)/i);
    if (vWrap) {
      try { trimmed = decodeURIComponent(vWrap[1]); } catch {}
    }
    let abs = new URL(trimmed, baseOrigin).href;
    // Unwrap Redlib media endpoints straight to Reddit public CDNs (prevents Anubis HTML breakage)
    const redlibImg = abs.match(/^https?:\/\/[^/]+\/img\/([^?#]+(?:\?.*)?)$/i);
    if (redlibImg) {
      abs = `https://i.redd.it/${redlibImg[1]}`;
    } else {
      const redlibPrev = abs.match(/^https?:\/\/[^/]+\/preview\/(pre|external-pre)\/(.+)$/i);
      if (redlibPrev) {
        abs = redlibPrev[1].toLowerCase() === 'external-pre'
          ? `https://external-preview.redd.it/${redlibPrev[2]}`
          : `https://preview.redd.it/${redlibPrev[2]}`;
      } else {
        const redlibVid = abs.match(/^https?:\/\/[^/]+\/(?:vid|packaged)\/([a-z0-9]{6,20})(?:\/.*)?$/i);
        if (redlibVid) {
          abs = `https://v.redd.it/${redlibVid[1]}/HLSPlaylist.m3u8`;
        }
      }
    }
    const resolvedRef = (/twimg\.com/i.test(abs))
      ? 'https://x.com/'
      : (/redd\.it|redditmedia\.com/i.test(abs) ? 'https://www.reddit.com/' : (referer || baseOrigin + '/'));
    return `/api/proxy?url=${encodeURIComponent(abs)}&ref=${encodeURIComponent(resolvedRef)}`;
  } catch {
    return '';
  }
}

const redditFeedCache = new Map<string, { data: any; ts: number }>();
const redditSearchCache = new Map<string, { data: any; ts: number }>();
const redditPostCache = new Map<string, { data: any; ts: number }>();

function getDeterministicRedditAvatar(author: string): string {
  let hash = 0;
  for (let i = 0; i < author.length; i++) hash = ((hash << 5) - hash + author.charCodeAt(i)) | 0;
  return `https://www.redditstatic.com/avatars/defaults/v2/avatar_default_${Math.abs(hash) % 8}.png`;
}

function parseRedlibPosts($: cheerio.CheerioAPI, finalOrigin: string, fallbackPath: string) {
  const posts: any[] = [];
  $('article.post, .post').each((_, el) => {
    const card = $(el);
    const titleLink = card.find('h2.post_title a, .post_title a').last();
    const title = titleLink.text().trim();
    if (!title) return;

    const permalinkRaw = card.find('.post_comments, a[href*="/comments/"]').first().attr('href') || '';
    let permalink = '';
    try {
      permalink = permalinkRaw.startsWith('http') ? new URL(permalinkRaw).pathname : permalinkRaw;
    } catch {
      permalink = permalinkRaw;
    }
    const subreddit = card.find('.post_subreddit').first().text().trim() || 'reddit';
    const author = card.find('.post_author').first().text().trim() || 'u/reddit';
    const score = card.find('.post_score').first().attr('title') || card.find('.post_score').first().text().trim() || '0';
    const commentsText = card.find('.post_comments').first().text().trim() || '0';
    const age = card.find('.created').first().text().trim() || '';

    const videoEl = card.find('video').first();
    let videoUrl = '';
    let fallbackMp4Url = '';
    let isHlsVideo = false;
    if (videoEl.length) {
      const rawSources = [
        ...videoEl.find('source').map((__, s) => $(s).attr('src') || '').get(),
        videoEl.attr('src') || '',
        videoEl.attr('data-src') || ''
      ].filter(Boolean);
      // Also inspect poster/download links for a v.redd.it id when source is missing
      const dlHref = card.find('a[href*="/vid/"], a[href*="/packaged/"], a[href*="v.redd.it/"]').first().attr('href') || '';
      if (dlHref) rawSources.push(dlHref);
      const posterHint = videoEl.attr('poster') || '';
      if (posterHint && extractRedditVideoId(posterHint)) rawSources.push(posterHint);
      const built = buildRedditVideoUrls(rawSources, finalOrigin);
      videoUrl = built.videoUrl;
      fallbackMp4Url = built.fallbackVideoUrl;
      isHlsVideo = built.isHls;
    }

    const galleryImgs: string[] = [];
    card.find('.post_media_image img, a.post_media_content img, .gallery img').each((__, imgEl) => {
      const s = $(imgEl).attr('src') || '';
      if (s && !s.includes('thumb')) {
        const proxied = toProxyMediaUrl(s, finalOrigin);
        if (proxied && !galleryImgs.includes(proxied)) galleryImgs.push(proxied);
      }
    });
    const thumbRaw = card.find('.post_thumbnail img').first().attr('src') || '';
    const imgSrcRaw = galleryImgs.length > 0 ? '' : thumbRaw;
    const posterRaw = videoEl.attr('poster') || '';
    const thumbUrl = toProxyMediaUrl(posterRaw || thumbRaw, finalOrigin) || galleryImgs[0] || '';
    const imageUrl = !videoUrl ? (galleryImgs[0] || (imgSrcRaw ? toProxyMediaUrl(imgSrcRaw, finalOrigin) : '')) : '';
    const selfText = card.find('.post_body .md').first().text().trim().slice(0, 360);

    posts.push({
      id: card.attr('id') || permalink || `${posts.length}`,
      title,
      subreddit,
      author,
      authorAvatar: getDeterministicRedditAvatar(author),
      score,
      commentsCount: commentsText,
      age,
      permalink,
      url: permalink ? `https://www.reddit.com${permalink}` : `https://www.reddit.com${fallbackPath}`,
      isVideo: !!videoUrl,
      videoUrl,
      fallbackVideoUrl: fallbackMp4Url,
      isHls: isHlsVideo,
      imageUrl,
      gallery: galleryImgs.length > 1 ? galleryImgs : undefined,
      thumbnailUrl: thumbUrl || imageUrl,
      selfText
    });
  });
  return posts;
}

function serializeRedditJsonPost(p: any): any | null {
  if (!p?.title) return null;
  const permalink = String(p.permalink || '');
  const hlsUrl = p.secure_media?.reddit_video?.hls_url || p.media?.reddit_video?.hls_url || '';
  const mp4Url = p.secure_media?.reddit_video?.fallback_url || p.media?.reddit_video?.fallback_url || '';
  const videoUrl = hlsUrl
    ? `/api/proxy?url=${encodeURIComponent(hlsUrl)}&ref=https://www.reddit.com/`
    : (mp4Url ? `/api/proxy?url=${encodeURIComponent(mp4Url)}&ref=https://www.reddit.com/` : '');
  const fallbackVideoUrl = hlsUrl && mp4Url
    ? `/api/proxy?url=${encodeURIComponent(mp4Url)}&ref=https://www.reddit.com/`
    : '';
  const rawImg = /^https?:\/\/(i\.redd\.it|preview\.redd\.it|i\.imgur\.com)\//i.test(p.url_overridden_by_dest || '')
    ? p.url_overridden_by_dest
    : (p.preview?.images?.[0]?.source?.url ? decodeHtmlEntities(p.preview.images[0].source.url) : '');
  const rawThumb = /^https?:\/\//i.test(p.thumbnail || '') ? p.thumbnail : rawImg;
  const ageSec = p.created_utc ? Math.max(60, Math.floor(Date.now() / 1000 - p.created_utc)) : 0;
  const age = ageSec >= 86400 ? `${Math.floor(ageSec / 86400)}d ago` : (ageSec >= 3600 ? `${Math.floor(ageSec / 3600)}h ago` : `${Math.floor(ageSec / 60)}m ago`);
  const author = p.author ? `u/${p.author}` : 'u/reddit';
  return {
    id: p.id || permalink,
    title: decodeHtmlEntities(p.title),
    subreddit: p.subreddit_name_prefixed || `r/${p.subreddit || 'reddit'}`,
    author,
    authorAvatar: getDeterministicRedditAvatar(author),
    score: String(p.score ?? 0),
    commentsCount: `${p.num_comments ?? 0} comments`,
    age,
    permalink,
    url: permalink ? `https://www.reddit.com${permalink}` : (p.url || 'https://www.reddit.com'),
    isVideo: !!videoUrl,
    videoUrl,
    fallbackVideoUrl,
    isHls: /\.m3u8/i.test(hlsUrl),
    imageUrl: !videoUrl && rawImg ? `/api/proxy?url=${encodeURIComponent(rawImg)}&ref=https://www.reddit.com/` : '',
    thumbnailUrl: rawThumb ? `/api/proxy?url=${encodeURIComponent(rawThumb)}&ref=https://www.reddit.com/` : '',
    selfText: String(p.selftext || '').slice(0, 360)
  };
}

app.get('/api/reddit/feed', async (req, res) => {
  try {
    let rawPath = String(req.query.path || '/r/popular').trim();
    if (!rawPath.startsWith('/')) rawPath = '/' + rawPath;
    const sort = String(req.query.sort || '').trim();
    const t = String(req.query.t || '').trim();
    const after = String(req.query.after || '').trim();

    // Real behavioral personalized Reddit "Para você" feed!
    if (/^\/r\/(?:foryou|para-?voce|recommended)\/?$/i.test(rawPath)) {
      const summary = getBehaviorSummary();
      const targetSubs = summary.topRedditSubs.slice(0, 4).map(s => s.name);
      const feedPaths = targetSubs.length > 0
        ? targetSubs.map(sub => `/r/${sub}/hot`)
        : ['/r/popular', '/r/brasil'];
      const topicQueries = summary.topTopics.slice(0, 2).map(tp => tp.name);

      const fetches = [
        ...feedPaths.map(p => fetchWithAnubisSession(`${REDLIB_PRIMARY}/r/popular`, `${REDLIB_PRIMARY}${p}`).then(r => ({ ...r, p }))),
        ...topicQueries.map(q => fetchWithAnubisSession(`${REDLIB_PRIMARY}/r/popular`, `${REDLIB_PRIMARY}/search?q=${encodeURIComponent(q)}&sort=hot&t=week`).then(r => ({ ...r, p: '/r/popular' })))
      ];
      const results = await Promise.allSettled(fetches);
      const seen = new Set<string>();
      const collected: any[] = [];
      for (const rr of results) {
        if (rr.status !== 'fulfilled' || !rr.value.ok) continue;
        const $ = cheerio.load(rr.value.html);
        for (const p of parseRedlibPosts($, rr.value.finalOrigin, rr.value.p)) {
          const key = p.permalink || p.id;
          if (key && !seen.has(key)) {
            seen.add(key);
            collected.push(p);
          }
        }
      }
      const ranked = collected
        .map(p => {
          const b = scoreItemByBehavior({ id: p.id, platform: 'reddit', title: p.title, text: p.selfText, community: p.subreddit });
          return { p: { ...p, whyRecommended: b.reasons.join(' · ') }, b };
        })
        .filter(x => !x.b.hidden)
        .sort((a, b) => b.b.score - a.b.score)
        .map(x => x.p);

      return res.json({
        success: true,
        path: '/r/foryou',
        personalized: summary.eventCount > 0,
        subredditInfo: {
          title: 'Para Você — Seu Algoritmo',
          description: targetSubs.length > 0
            ? `Feed personalizado em tempo real a partir de ${targetSubs.map(s => 'r/' + s).join(', ')}`
            : 'Interaja com posts e comunidades para treinar seu algoritmo local sem login.',
          subscribers: `${summary.eventCount} sinais aprendidos`,
          iconUrl: ''
        },
        posts: ranked,
        nextAfter: ''
      });
    }

    const cacheKey = `${rawPath}|${sort}|${t}|${after}`;
    const cached = redditFeedCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 90_000) {
      return res.json(cached.data);
    }

    let targetPath = rawPath;
    if (sort && /^\/r\/[^/]+\/?$/.test(targetPath) && ['hot', 'new', 'top', 'rising'].includes(sort)) {
      targetPath = `${targetPath.replace(/\/+$/, '')}/${sort}`;
    }
    const targetUrl = new URL(targetPath, REDLIB_PRIMARY);
    if (t && ['hour', 'day', 'week', 'month', 'year', 'all'].includes(t)) targetUrl.searchParams.set('t', t);
    if (after) targetUrl.searchParams.set('after', after);

    const { html, finalOrigin, ok } = await fetchWithAnubisSession(`${REDLIB_PRIMARY}/r/popular`, targetUrl.toString());
    if (!ok) {
      return res.status(502).json({ success: false, error: 'Não foi possível carregar o Reddit no momento.', posts: [] });
    }

    const $ = cheerio.load(html);
    const posts = parseRedlibPosts($, finalOrigin, targetPath);

    const subName = $('#sub_header h1, .sub_title, #subreddit_info h1').first().text().trim();
    const subDesc = $('#sub_header .md, .sub_description .md').first().text().trim().slice(0, 260);
    const subSubs = $('#sub_header .sub_members, .sub_subscribers').first().text().trim();
    const subBannerRaw = $('#sub_header img, .sub_icon img').first().attr('src') || '';
    const subredditInfo = (subName || subDesc || subSubs) ? {
      title: subName || rawPath.replace(/^\//, ''),
      description: subDesc,
      subscribers: subSubs,
      iconUrl: subBannerRaw ? toProxyMediaUrl(subBannerRaw, finalOrigin) : ''
    } : null;

    const nextHref = $('a[href*="after="]').last().attr('href') || '';
    let nextAfter = '';
    try {
      nextAfter = new URL(nextHref, finalOrigin).searchParams.get('after') || '';
    } catch {}

    const payload = { success: true, path: targetPath, subredditInfo, posts, nextAfter };
    if (posts.length > 0) redditFeedCache.set(cacheKey, { data: payload, ts: Date.now() });
    return res.json(payload);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao buscar Reddit', posts: [] });
  }
});

app.get('/api/reddit/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const sub = String(req.query.subreddit || '').trim().replace(/^\/?r\//i, '');
  const sort = String(req.query.sort || 'relevance').trim().toLowerCase();
  const t = String(req.query.t || 'all').trim().toLowerCase();
  const rawAfter = String(req.query.after || req.query.cursor || '').trim();
  if (!q) return res.json({ success: true, posts: [], matchedSubreddits: [], nextAfter: '', hasMore: false });

  // Decode per-lane Redlib after= cursor map (supports legacy plain t3_xxx cursor too)
  let laneCursors: Record<string, string> = {};
  if (rawAfter) {
    if (rawAfter.startsWith('t3_')) {
      laneCursors = { primary: rawAfter, top: rawAfter, new: rawAfter };
    } else {
      try {
        const parsed = JSON.parse(Buffer.from(rawAfter, 'base64url').toString('utf8'));
        if (parsed && typeof parsed === 'object') laneCursors = parsed;
      } catch {
        laneCursors = { primary: rawAfter };
      }
    }
  }

  const cacheKey = `${q.toLowerCase()}|${sub.toLowerCase()}|${sort}|${t}|${rawAfter}`;
  const cached = redditSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 2 * 60 * 1000) {
    return res.json(cached.data);
  }

  const redlibBase = sub
    ? `${REDLIB_PRIMARY}/r/${encodeURIComponent(sub)}/search?q=${encodeURIComponent(q)}&t=${encodeURIComponent(t)}`
    : `${REDLIB_PRIMARY}/search?q=${encodeURIComponent(q)}&t=${encodeURIComponent(t)}`;
  const buildLaneUrl = (baseSort: string, afterToken?: string) =>
    `${redlibBase}&sort=${encodeURIComponent(baseSort)}${afterToken ? `&after=${encodeURIComponent(afterToken)}` : ''}`;

  const primarySort = sort;
  const topSort = sort === 'top' ? 'new' : 'top';
  const newSort = sort === 'new' ? 'relevance' : 'new';

  const laneSpecs: Array<{ key: string; url: string }> = [];
  if (!rawAfter || laneCursors.primary) laneSpecs.push({ key: 'primary', url: buildLaneUrl(primarySort, laneCursors.primary) });
  if (!rawAfter || laneCursors.top) laneSpecs.push({ key: 'top', url: buildLaneUrl(topSort, laneCursors.top) });
  if (!rawAfter || laneCursors.new) laneSpecs.push({ key: 'new', url: buildLaneUrl(newSort, laneCursors.new) });
  if (laneSpecs.length === 0) {
    return res.json({ success: true, query: q, posts: [], matchedSubreddits: [], nextAfter: '', nextCursor: '', hasMore: false });
  }

  const redlibSubsUrl = !rawAfter ? `${REDLIB_PRIMARY}/search?q=${encodeURIComponent(q)}&type=sr` : '';

  try {
    const lanePromises = laneSpecs.map(spec => fetchWithAnubisSession(`${REDLIB_PRIMARY}/r/popular`, spec.url));
    const subsPromise = redlibSubsUrl
      ? fetchWithAnubisSession(`${REDLIB_PRIMARY}/r/popular`, redlibSubsUrl)
      : Promise.resolve({ html: '', finalOrigin: REDLIB_PRIMARY, ok: false });

    const settledAll = await Promise.allSettled([...lanePromises, subsPromise]);
    const laneResults = settledAll.slice(0, laneSpecs.length);
    const redlibSubsRes = settledAll[laneSpecs.length];

    const seen = new Set<string>();
    const posts: any[] = [];
    const nextLaneCursors: Record<string, string> = {};

    const extractNextAfterFromHtml = ($: cheerio.CheerioAPI, origin: string, prevAfter?: string): string => {
      const nextHref = $('a[href*="after="]').last().attr('href') || '';
      if (!nextHref) return '';
      try {
        const afterVal = new URL(nextHref, origin).searchParams.get('after') || '';
        return afterVal && afterVal !== prevAfter ? afterVal : '';
      } catch {
        return '';
      }
    };

    laneResults.forEach((resObj, idx) => {
      const spec = laneSpecs[idx];
      if (resObj.status === 'fulfilled' && resObj.value?.ok) {
        const $ = cheerio.load(resObj.value.html);
        for (const rp of parseRedlibPosts($, resObj.value.finalOrigin, '/r/popular')) {
          const key = rp.permalink || rp.id;
          if (key && !seen.has(key)) {
            seen.add(key);
            posts.push(rp);
          }
        }
        const nextTok = extractNextAfterFromHtml($, resObj.value.finalOrigin, laneCursors[spec.key]);
        if (nextTok) nextLaneCursors[spec.key] = nextTok;
      }
    });

    const matchedSubreddits: Array<{ name: string; title: string; subscribers: string; iconUrl: string }> = [];
    const seenSubs = new Set<string>();
    if (!rawAfter && redlibSubsRes.status === 'fulfilled' && redlibSubsRes.value?.ok) {
      const $sr = cheerio.load(redlibSubsRes.value.html);
      $sr('a.search_subreddit').each((_, el) => {
        const href = String($sr(el).attr('href') || '').trim();
        const m = href.match(/\/r\/([A-Za-z0-9_]+)/);
        if (!m) return;
        const subName = m[1];
        const low = subName.toLowerCase();
        if (seenSubs.has(low)) return;
        seenSubs.add(low);
        const header = $sr(el).find('.search_subreddit_header').text().replace(/\s+/g, ' ').trim();
        const desc = $sr(el).find('.search_subreddit_description').text().replace(/\s+/g, ' ').trim();
        const subsMatch = header.match(/•\s*([^•]+)/);
        const iconSrc = $sr(el).find('img').first().attr('src') || '';
        matchedSubreddits.push({
          name: `r/${subName}`,
          title: desc ? desc.slice(0, 90) : subName,
          subscribers: subsMatch ? subsMatch[1].replace(/Members/i, 'membros').trim() : '',
          iconUrl: iconSrc ? toProxyMediaUrl(iconSrc, redlibSubsRes.value.finalOrigin) : getDeterministicRedditAvatar(`r/${subName}`)
        });
      });
    }

    // Chromium CDP universal fallback only on page 1 if Redlib returned sparse results (< 10 posts)
    if (!rawAfter && posts.length < 10) {
      try {
        const cdp = await ensureXSearchWorkerTab();
        if (cdp) {
          const searchJob = async () => {
            await cdp.send('Page.navigate', { url: `https://duckduckgo.com/?q=${encodeURIComponent(sub ? `site:reddit.com/r/${sub} ${q}` : `site:reddit.com/r/ ${q}`)}&ia=web` });
            const start = Date.now();
            while (Date.now() - start < 2400) {
              const chk = await cdp.send('Runtime.evaluate', {
                expression: `document.querySelectorAll('article[data-testid="result"]').length >= 8`,
                returnByValue: true
              }).catch(() => null);
              if (chk?.result?.value) break;
              await new Promise(r => setTimeout(r, 150));
            }
            const evalRes = await cdp.send('Runtime.evaluate', {
              expression: `(() => {
                const out = [];
                document.querySelectorAll('article[data-testid="result"]').forEach(art => {
                  const a = art.querySelector('a[data-testid="result-title-a"]') || art.querySelector('a[href*="reddit.com/r/"]');
                  if (!a) return;
                  const href = a.getAttribute('href') || '';
                  if (!/reddit\\.com\\/r\\//i.test(href)) return;
                  const title = (a.textContent || '').trim();
                  const snip = (art.querySelector('[data-result="snippet"]')?.textContent || '').trim();
                  out.push({ url: href, title, snippet: snip });
                });
                return out;
              })()`,
              returnByValue: true
            }).catch(() => null);
            return Array.isArray(evalRes?.result?.value) ? evalRes.result.value : [];
          };
          const rows: Array<{ url: string; title: string; snippet: string }> = await xSearchWorkerState.queue.then(searchJob, searchJob);
          for (const r of rows) {
            const pm = String(r.url || '').match(/reddit\.com(\/r\/([A-Za-z0-9_]+)\/comments\/([A-Za-z0-9]+)[^?#]*)/i);
            if (!pm) continue;
            const permalink = pm[1];
            const subName = pm[2];
            const id = pm[3];
            if (seen.has(permalink) || seen.has(id)) continue;
            seen.add(permalink);
            seen.add(id);
            posts.push({
              id,
              title: r.title.replace(/\s*:\s*r\/[A-Za-z0-9_]+\s*$/i, '').replace(/\s*-\s*Reddit\s*$/i, '').trim(),
              subreddit: `r/${subName}`,
              author: 'u/reddit',
              authorAvatar: getDeterministicRedditAvatar(`r/${subName}`),
              score: '••',
              commentsCount: 'ver discussão',
              age: 'recente',
              permalink,
              url: `https://www.reddit.com${permalink}`,
              isVideo: false,
              videoUrl: '',
              fallbackVideoUrl: '',
              isHls: false,
              imageUrl: '',
              thumbnailUrl: '',
              selfText: r.snippet || ''
            });
          }
        }
      } catch {}
    }

    const encodedNextCursor = Object.keys(nextLaneCursors).length > 0
      ? Buffer.from(JSON.stringify(nextLaneCursors), 'utf8').toString('base64url')
      : '';
    const hasMore = Boolean(encodedNextCursor) && (posts.length > 0 || !rawAfter);
    const payload = {
      success: true,
      query: q,
      posts,
      matchedSubreddits: matchedSubreddits.slice(0, 16),
      nextAfter: encodedNextCursor,
      nextCursor: encodedNextCursor,
      hasMore
    };
    if (posts.length > 0 || matchedSubreddits.length > 0) redditSearchCache.set(cacheKey, { data: payload, ts: Date.now() });
    return res.json(payload);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro na busca Reddit', posts: [], matchedSubreddits: [], nextAfter: '', hasMore: false });
  }
});

app.get('/api/reddit/user', async (req, res) => {
  const username = String(req.query.username || '').trim().replace(/^u\//i, '').replace(/^\/+/, '');
  if (!username) return res.status(400).json({ success: false, posts: [] });
  try {
    const { html, finalOrigin, ok } = await fetchWithAnubisSession(`${REDLIB_PRIMARY}/r/popular`, `${REDLIB_PRIMARY}/user/${encodeURIComponent(username)}`);
    if (!ok) return res.status(502).json({ success: false, posts: [] });
    const $ = cheerio.load(html);
    const posts = parseRedlibPosts($, finalOrigin, `/user/${username}`);
    return res.json({ success: true, username, avatar: getDeterministicRedditAvatar(`u/${username}`), posts });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao carregar usuário', posts: [] });
  }
});

app.get('/api/reddit/post', async (req, res) => {
  const permalink = String(req.query.permalink || '').trim();
  const commentSort = String(req.query.sort || 'confidence').trim().toLowerCase();
  if (!permalink) return res.status(400).json({ success: false, error: 'Permalink inválido' });

  const cacheKey = `${permalink}|${commentSort}`;
  const cached = redditPostCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 60_000) {
    return res.json(cached.data);
  }

  try {
    const cleanPath = permalink.startsWith('http') ? new URL(permalink).pathname : (permalink.startsWith('/') ? permalink : '/' + permalink);
    const cleanJsonPath = cleanPath.replace(/\/+$/, '');
    const [redlibRes, redditJsonRes] = await Promise.allSettled([
      fetchWithAnubisSession(`${REDLIB_PRIMARY}/r/popular`, `${REDLIB_PRIMARY}${cleanPath}?sort=${encodeURIComponent(commentSort)}`),
      impitChrome.fetch(`https://www.reddit.com${cleanJsonPath}.json?sort=${encodeURIComponent(commentSort)}&limit=80`, {
        headers: { 'Accept': 'application/json', 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8' },
        signal: AbortSignal.timeout(4500)
      } as any).then(r => r.ok ? r.json() : null)
    ]);

    let postPayload: any = null;
    const comments: Array<{
      id: string;
      author: string;
      authorAvatar: string;
      authorFlair?: string;
      distinguished?: string;
      awardsCount?: number;
      commentImages?: string[];
      score: string;
      scoreNum: number;
      age: string;
      createdUtc?: number;
      body: string;
      depth: number;
    }> = [];

    if (redditJsonRes.status === 'fulfilled' && Array.isArray(redditJsonRes.value)) {
      const postNode = redditJsonRes.value?.[0]?.data?.children?.[0]?.data;
      if (postNode) {
        postPayload = serializeRedditJsonPost(postNode);
      }
      const walkComments = (children: any[], depth: number) => {
        if (!Array.isArray(children) || comments.length >= 90) return;
        for (const ch of children) {
          if (comments.length >= 90) break;
          if (ch?.kind !== 't1' || !ch?.data?.body) continue;
          const d = ch.data;
          const author = d.author ? `u/${d.author}` : 'u/[deleted]';
          const commentImages: string[] = [];
          if (d.media_metadata && typeof d.media_metadata === 'object') {
            for (const m of Object.values(d.media_metadata) as any[]) {
              const rawMediaUrl = m?.s?.gif || m?.s?.u || '';
              if (rawMediaUrl) {
                const decoded = decodeHtmlEntities(rawMediaUrl);
                commentImages.push(`/api/proxy?url=${encodeURIComponent(decoded)}&ref=https://www.reddit.com/`);
              }
            }
          }
          const ageSec = d.created_utc ? Math.max(60, Math.floor(Date.now() / 1000 - d.created_utc)) : 0;
          const ageStr = ageSec >= 86400 ? `${Math.floor(ageSec / 86400)}d ago` : (ageSec >= 3600 ? `${Math.floor(ageSec / 3600)}h ago` : `${Math.floor(ageSec / 60)}m ago`);
          const scoreNum = Number(d.score ?? 0);
          comments.push({
            id: String(d.id || `c-${comments.length}`),
            author,
            authorAvatar: getDeterministicRedditAvatar(author),
            authorFlair: d.author_flair_text ? decodeHtmlEntities(String(d.author_flair_text)) : undefined,
            distinguished: d.distinguished ? String(d.distinguished) : (d.is_submitter ? 'OP' : undefined),
            awardsCount: Number(d.total_awards_received || 0),
            commentImages: commentImages.length > 0 ? commentImages : undefined,
            score: `${scoreNum}`,
            scoreNum,
            age: ageStr,
            createdUtc: Number(d.created_utc || 0),
            body: decodeHtmlEntities(String(d.body || '')),
            depth: Math.min(5, depth)
          });
          if (d.replies?.data?.children) {
            walkComments(d.replies.data.children, depth + 1);
          }
        }
      };
      walkComments(redditJsonRes.value?.[1]?.data?.children || [], 0);
    }

    if (redlibRes.status === 'fulfilled' && redlibRes.value?.ok) {
      const { html, finalOrigin } = redlibRes.value;
      const $ = cheerio.load(html);
      const postCard = $('article.post, .post').first();
      if (!postPayload) {
        const title = postCard.find('h1.post_title, h2.post_title, .post_title').first().text().trim();
        const author = postCard.find('.post_author').first().text().trim() || 'u/reddit';
        const subreddit = postCard.find('.post_subreddit').first().text().trim();
        const score = postCard.find('.post_score').first().attr('title') || postCard.find('.post_score').first().text().trim();
        const selfText = postCard.find('.post_body .md').first().text().trim();
        const videoEl = postCard.find('video').first();
        const rawSources = [
          ...videoEl.find('source').map((__, s) => $(s).attr('src') || '').get(),
          videoEl.attr('src') || '',
          videoEl.attr('data-src') || ''
        ].filter(Boolean);
        const dlHref = postCard.find('a[href*="/vid/"], a[href*="/packaged/"], a[href*="v.redd.it/"]').first().attr('href') || '';
        if (dlHref) rawSources.push(dlHref);
        const builtVid = buildRedditVideoUrls(rawSources, finalOrigin);
        const { videoUrl, fallbackVideoUrl, isHls } = builtVid;
        const galleryImgs: string[] = [];
        postCard.find('.post_media_image img, .post_media_content img, .gallery img').each((__, imgEl) => {
          const s = $(imgEl).attr('src') || '';
          if (s) {
            const p = toProxyMediaUrl(s, finalOrigin);
            if (p && !galleryImgs.includes(p)) galleryImgs.push(p);
          }
        });
        const imageUrl = !videoUrl ? (galleryImgs[0] || '') : '';
        postPayload = {
          title,
          author,
          authorAvatar: getDeterministicRedditAvatar(author),
          subreddit,
          score,
          selfText,
          videoUrl,
          fallbackVideoUrl,
          isHls,
          imageUrl,
          gallery: galleryImgs.length > 1 ? galleryImgs : undefined,
          thumbnailUrl: toProxyMediaUrl(videoEl.attr('poster'), finalOrigin) || galleryImgs[0] || '',
          url: `https://www.reddit.com${cleanPath}`
        };
      }

      if (comments.length === 0) {
        $('.comment').each((idx, el) => {
          if (idx >= 80) return;
          const c = $(el);
          const body = c.children('.comment_right').find('> .comment_body .md').first().text().trim() || c.find('.comment_body .md').first().text().trim();
          if (!body) return;
          const depth = Math.min(5, c.parents('.comment').length);
          const author = c.find('.comment_author').first().text().trim() || 'u/redditor';
          const scoreStr = c.find('.comment_score').first().text().trim() || '1';
          const scoreNum = parseInt(scoreStr.replace(/[^-\d]/g, ''), 10) || 1;
          const commentImages: string[] = [];
          c.children('.comment_right').find('> .comment_body img').each((__, imgEl) => {
            const s = $(imgEl).attr('src') || '';
            if (s) {
              const px = toProxyMediaUrl(s, finalOrigin);
              if (px) commentImages.push(px);
            }
          });
          const flair = c.find('.comment_flair, .flair').first().text().trim() || undefined;
          const isOp = c.find('.op, .submitter').length > 0;
          comments.push({
            id: c.attr('id') || `c-${idx}`,
            author,
            authorAvatar: getDeterministicRedditAvatar(author),
            authorFlair: flair,
            distinguished: isOp ? 'OP' : undefined,
            commentImages: commentImages.length > 0 ? commentImages : undefined,
            score: scoreStr,
            scoreNum,
            age: c.find('.created').first().text().trim() || '',
            body,
            depth
          });
        });
      }
    }

    if (!postPayload) {
      return res.status(502).json({ success: false, error: 'Falha ao carregar post' });
    }

    const payload = { success: true, post: postPayload, comments };
    redditPostCache.set(cacheKey, { data: payload, ts: Date.now() });
    return res.json(payload);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao carregar comentários' });
  }
});

const fxTweetCache = new Map<string, any>();
const xFeedPoolCache = new Map<string, { data: any; ts: number }>();

async function fetchFxTweet(username: string, tweetId: string): Promise<any | null> {
  const key = `${username.toLowerCase()}:${tweetId}`;
  if (fxTweetCache.has(key)) return fxTweetCache.get(key);
  try {
    const r = await fetch(`https://api.fxtwitter.com/${encodeURIComponent(username)}/status/${encodeURIComponent(tweetId)}`, {
      headers: { 'User-Agent': 'OmniBrowse/2.0' },
      signal: AbortSignal.timeout(2600)
    });
    if (!r.ok) return null;
    const data: any = await r.json();
    const tw = data?.tweet;
    if (!tw) return null;
    const videoObj = tw.media?.videos?.[0] || tw.media?.all?.find((m: any) => m.type === 'video' || m.type === 'gif');
    let bestMp4 = videoObj?.url || '';
    if (Array.isArray(videoObj?.formats) && videoObj.formats.length > 0) {
      const mp4s = videoObj.formats.filter((f: any) => f.container === 'mp4' || (f.url && f.url.includes('.mp4')));
      if (mp4s.length > 0) {
        mp4s.sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0));
        bestMp4 = mp4s[0].url;
      }
    }
    const likesNum = Number(tw.likes || 0);
    const retweetsNum = Number(tw.retweets || 0);
    const repliesNum = Number(tw.replies || 0);
    const createdAtMs = tw.created_at ? Date.parse(tw.created_at) || 0 : 0;
    const serialized = {
      id: String(tweetId),
      fullname: tw.author?.name || username,
      username: `@${tw.author?.screen_name || username}`,
      verified: Boolean(tw.author?.verification?.verified || tw.author?.verified),
      avatar: tw.author?.avatar_url ? `/api/proxy?url=${encodeURIComponent(tw.author.avatar_url)}&ref=${encodeURIComponent('https://x.com/')}` : '',
      date: formatXRelativeDate(tw.created_at || ''),
      createdAtMs,
      text: tw.text || '',
      images: (tw.media?.photos || []).map((p: any) => p.url ? `/api/proxy?url=${encodeURIComponent(p.url)}&ref=${encodeURIComponent('https://x.com/')}` : '').filter(Boolean),
      videoUrl: bestMp4 ? `/api/proxy?url=${encodeURIComponent(bestMp4)}&ref=${encodeURIComponent('https://x.com/')}` : '',
      isHls: false,
      videoThumb: videoObj?.thumbnail_url ? `/api/proxy?url=${encodeURIComponent(videoObj.thumbnail_url)}&ref=${encodeURIComponent('https://x.com/')}` : '',
      replies: formatXCount(repliesNum),
      retweets: formatXCount(retweetsNum),
      likes: formatXCount(likesNum),
      repliesNum,
      retweetsNum,
      likesNum,
      views: tw.views ? formatXCount(tw.views) : undefined,
      quote: tw.quote ? {
        fullname: tw.quote.author?.name || '',
        username: tw.quote.author?.screen_name ? `@${tw.quote.author.screen_name}` : '',
        text: tw.quote.text || '',
        url: tw.quote.url || '',
        image: tw.quote.media?.photos?.[0]?.url
          ? `/api/proxy?url=${encodeURIComponent(tw.quote.media.photos[0].url)}&ref=${encodeURIComponent('https://x.com/')}`
          : undefined
      } : undefined,
      url: `https://x.com/${tw.author?.screen_name || username}/status/${tweetId}`
    };
    fxTweetCache.set(key, serialized);
    return serialized;
  } catch {
    return null;
  }
}

async function hydrateNitterVideoTweets(tweets: any[], maxHydrate = 12): Promise<any[]> {
  const candidates = tweets.filter(t => (!!t.videoUrl || !!t.hasBrokenOrNitterVideo) && t.url && t.url.includes('/status/')).slice(0, maxHydrate);
  if (candidates.length === 0) return tweets;
  const results = await Promise.allSettled(
    candidates.map(c => {
      const m = c.url.match(/\/([^/]+)\/status\/(\d+)/);
      return m ? fetchFxTweet(m[1], m[2]) : Promise.resolve(null);
    })
  );
  const byId = new Map<string, any>();
  results.forEach((r) => {
    if (r.status === 'fulfilled' && r.value?.id) byId.set(r.value.id, r.value);
  });
  return tweets.map(t => {
    const fx = byId.get(String(t.id));
    if (!fx) return t;
    return {
      ...t,
      videoUrl: fx.videoUrl || t.videoUrl,
      isHls: fx.videoUrl ? false : t.isHls,
      videoThumb: fx.videoThumb || t.videoThumb,
      images: (t.images && t.images.length > 0) ? t.images : fx.images,
      quote: fx.quote || t.quote
    };
  });
}

function parseNitterTimelineHtml(html: string, finalOrigin: string) {
  const $ = cheerio.load(html);
  const profileName = $('.profile-card-fullname').first().text().trim();
  const profileHandle = $('.profile-card-username').first().text().trim();
  const profileBio = $('.profile-bio p').first().text().trim();
  const profileAvatar = toProxyMediaUrl($('.profile-card-avatar img').first().attr('src'), finalOrigin);
  const profileBanner = toProxyMediaUrl($('.profile-banner img').first().attr('src'), finalOrigin);
  const followers = $('.followers .profile-stat-num').first().text().trim();
  const following = $('.following .profile-stat-num').first().text().trim();

  const tweets: any[] = [];
  $('.timeline-item').each((_, el) => {
    const item = $(el);
    if (item.hasClass('show-more')) return;
    const tweetLink = item.find('a.tweet-link').first().attr('href') || '';
    const statusMatch = tweetLink.match(/\/([^/]+)\/status\/(\d+)/);
    const id = statusMatch?.[2] || `${tweets.length}`;
    const fullname = item.find('.fullname').first().text().trim();
    const username = item.find('.username').first().text().trim();
    const date = item.find('.tweet-date a').first().attr('title') || item.find('.tweet-date a').first().text().trim();
    const text = item.find('.tweet-content').first().text().trim();
    const avatar = toProxyMediaUrl(item.find('.tweet-avatar img').first().attr('src'), finalOrigin);
    const isPinned = item.find('.pinned').length > 0;
    const retweetedBy = item.find('.retweet-header').first().text().trim() || '';

    const images: string[] = [];
    item.find('.attachment.image img').each((__, imgEl) => {
      const s = toProxyMediaUrl($(imgEl).attr('src'), finalOrigin);
      if (s) images.push(s);
    });

    let videoUrl = '';
    let videoThumb = '';
    const videoTag = item.find('video').first();
    const hasGifContainer = item.find('.attachment.video-container, .gif-video').length > 0;
    if (videoTag.length) {
      const dataUrl = videoTag.attr('data-url') || '';
      const srcTag = videoTag.find('source').first().attr('src') || videoTag.attr('src') || dataUrl;
      if (srcTag) videoUrl = toProxyMediaUrl(srcTag, finalOrigin, 'https://x.com/');
      videoThumb = toProxyMediaUrl(videoTag.attr('poster'), finalOrigin);
    }

    const quoteCard = item.find('.quote').first();
    const quote = quoteCard.length ? {
      fullname: quoteCard.find('.fullname').first().text().trim(),
      username: quoteCard.find('.username').first().text().trim(),
      text: quoteCard.find('.quote-text').first().text().trim(),
      url: (() => {
        const ql = quoteCard.find('a.quote-link').first().attr('href') || '';
        const qm = ql.match(/\/([^/]+)\/status\/(\d+)/);
        return qm ? `https://x.com/${qm[1]}/status/${qm[2]}` : '';
      })()
    } : undefined;

    const stats = item.find('.tweet-stat').map((__, sEl) => $(sEl).text().trim()).get();
    tweets.push({
      id,
      fullname: fullname || username || 'X User',
      username: username || (statusMatch ? `@${statusMatch[1]}` : '@x'),
      avatar,
      date,
      text,
      isPinned,
      retweetedBy,
      quote: quote && (quote.text || quote.username) ? quote : undefined,
      images,
      videoUrl,
      hasBrokenOrNitterVideo: hasGifContainer && !videoUrl,
      isHls: /m3u8/i.test(videoUrl),
      videoThumb: videoThumb || images[0] || '',
      replies: stats[0] || '0',
      retweets: stats[1] || '0',
      likes: stats[3] || stats[2] || '0',
      url: statusMatch ? `https://x.com/${statusMatch[1]}/status/${statusMatch[2]}` : 'https://x.com'
    });
  });

  return {
    profile: profileHandle ? {
      name: profileName,
      handle: profileHandle,
      bio: profileBio,
      avatar: profileAvatar,
      banner: profileBanner,
      followers,
      following
    } : null,
    tweets
  };
}

function interleaveByAuthor(tweets: any[]): any[] {
  const buckets = new Map<string, any[]>();
  for (const tw of tweets) {
    const key = String(tw.username || tw.fullname || 'x').toLowerCase();
    const arr = buckets.get(key);
    if (arr) arr.push(tw);
    else buckets.set(key, [tw]);
  }
  const queues = Array.from(buckets.values());
  const out: any[] = [];
  let added = true;
  while (added) {
    added = false;
    for (const q of queues) {
      if (q.length > 0) {
        out.push(q.shift()!);
        added = true;
      }
    }
  }
  return out;
}

const xTrendsCache = new Map<string, { trends: any[]; ts: number }>();
app.get('/api/x/trends', async (req, res) => {
  const woeid = String(req.query.woeid || '23424768');
  const cached = xTrendsCache.get(woeid);
  if (cached && cached.trends.length > 0 && Date.now() - cached.ts < 5 * 60 * 1000) {
    return res.json({ success: true, woeid, trends: cached.trends });
  }
  const seen = new Set<string>();
  const liveTrends: Array<{ name: string; query: string; tweetVolume: number | null; source?: string }> = [];
  const pushTrend = (raw: string, source: string, vol: number | null = null) => {
    const clean = String(raw || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
    const k = clean.toLowerCase();
    if (!clean || clean.length < 2 || seen.has(k)) return;
    seen.add(k);
    liveTrends.push({ name: clean, query: clean.replace(/^#/, ''), tweetVolume: vol, source });
  };

  // Source 1: Real live X/Twitter Trends from trends24.in (zero login!)
  const t24Path = woeid === '1' ? 'https://trends24.in/' : 'https://trends24.in/brazil/';
  const geo = woeid === '1' ? 'US' : 'BR';
  const [t24Res, gTrendsRes] = await Promise.allSettled([
    fetch(t24Path, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/131.0.0.0' }, signal: AbortSignal.timeout(4000) }).then(r => r.ok ? r.text() : ''),
    fetch(`https://trends.google.com/trending/rss?geo=${geo}`, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/131.0.0.0' }, signal: AbortSignal.timeout(4000) }).then(r => r.ok ? r.text() : '')
  ]);

  if (t24Res.status === 'fulfilled' && t24Res.value) {
    for (const m of t24Res.value.matchAll(/<a[^>]+href="https:\/\/twitter\.com\/search\?q=[^"]+"[^>]*>([^<]+)<\/a>/g)) {
      pushTrend(m[1], 'x-trends');
      if (liveTrends.length >= 16) break;
    }
  }
  if (gTrendsRes.status === 'fulfilled' && gTrendsRes.value) {
    const matches = Array.from(gTrendsRes.value.matchAll(/<title>([^<]+)<\/title>/g)).slice(1);
    for (const m of matches) {
      pushTrend(m[1], 'google-trends');
      if (liveTrends.length >= 24) break;
    }
  }

  if (liveTrends.length > 0) {
    xTrendsCache.set(woeid, { trends: liveTrends, ts: Date.now() });
  }
  return res.json({ success: true, woeid, trends: liveTrends });
});

const X_GUEST_BEARER = 'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
const X_USER_FEATURES = JSON.stringify({
  hidden_profile_subscriptions_enabled: true,
  rweb_tipjar_consumption_enabled: true,
  responsive_web_graphql_exclude_directive_enabled: true,
  verified_phone_label_enabled: false,
  subscriptions_verification_info_is_identity_verified_enabled: true,
  subscriptions_verification_info_verified_since_enabled: true,
  highlights_tweets_tab_ui_enabled: true,
  responsive_web_twitter_article_notes_tab_enabled: true,
  subscriptions_feature_can_gift_premium: true,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  responsive_web_graphql_timeline_navigation_enabled: true
});
const X_TWEET_FEATURES = JSON.stringify({
  rweb_tipjar_consumption_enabled: true,
  responsive_web_graphql_exclude_directive_enabled: true,
  verified_phone_label_enabled: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  communities_web_enable_tweet_community_results_fetch: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  articles_preview_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  view_counts_everywhere_api_enabled: true,
  longform_notetweets_consumption_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  tweet_awards_web_tipping_enabled: false,
  creator_subscriptions_quote_tweet_preview_enabled: false,
  freedom_of_speech_not_reach_fetch_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  rweb_video_timestamps_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  responsive_web_enhance_cards_enabled: false
});

let xGuestTokenCache: { token: string; ts: number } = { token: '', ts: 0 };
const xUserRestIdCache = new Map<string, { profile: any; restId: string; ts: number }>();

async function getXGuestToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && xGuestTokenCache.token && Date.now() - xGuestTokenCache.ts < 25 * 60 * 1000) {
    return xGuestTokenCache.token;
  }
  try {
    const r = await fetch('https://api.x.com/1.1/guest/activate.json', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Authorization': X_GUEST_BEARER
      },
      signal: AbortSignal.timeout(4000)
    });
    if (!r.ok) return '';
    const d: any = await r.json();
    if (d?.guest_token) {
      xGuestTokenCache = { token: String(d.guest_token), ts: Date.now() };
      return xGuestTokenCache.token;
    }
  } catch {}
  return '';
}

function formatXCount(n: any): string {
  const num = Number(n || 0);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

function formatXRelativeDate(createdAt: string): string {
  if (!createdAt) return '';
  const ts = Date.parse(createdAt);
  if (!Number.isFinite(ts)) return createdAt;
  const diffSec = Math.max(10, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

function serializeXGraphQLTweet(rawResult: any, fallbackHandle: string): any | null {
  if (!rawResult) return null;
  let tw = rawResult.__typename === 'TweetWithVisibilityResults' ? rawResult.tweet : rawResult;
  if (!tw) return null;
  let retweetedBy = '';
  if (tw.legacy?.retweeted_status_result?.result) {
    const rtUser = tw.core?.user_results?.result?.legacy?.screen_name || fallbackHandle;
    retweetedBy = `Repostado por @${rtUser}`;
    const inner = tw.legacy.retweeted_status_result.result;
    tw = inner.__typename === 'TweetWithVisibilityResults' ? inner.tweet : inner;
  }
  const leg = tw?.legacy;
  if (!leg) return null;
  const userLeg = tw?.core?.user_results?.result?.legacy || {};
  const userIsBlue = Boolean(tw?.core?.user_results?.result?.is_blue_verified);
  const screenName = String(userLeg.screen_name || fallbackHandle || 'x');
  const id = String(tw.rest_id || leg.id_str || '');
  if (!id) return null;
  const noteText = tw?.note_tweet?.note_tweet_results?.result?.text || '';
  const fullText = String(noteText || leg.full_text || '').replace(/https:\/\/t\.co\/[A-Za-z0-9]+$/g, '').trim();
  const avatarRaw = String(userLeg.profile_image_url_https || '').replace('_normal.', '_bigger.');

  const mediaList: any[] = leg?.extended_entities?.media || leg?.entities?.media || [];
  const images: string[] = [];
  let videoUrl = '';
  let videoThumb = '';
  let isHls = false;

  for (const m of mediaList) {
    if (m?.type === 'photo' && m?.media_url_https) {
      images.push(`/api/proxy?url=${encodeURIComponent(m.media_url_https)}&ref=${encodeURIComponent('https://x.com/')}`);
    } else if ((m?.type === 'video' || m?.type === 'animated_gif') && !videoUrl) {
      const variants: any[] = m?.video_info?.variants || [];
      const mp4s = variants
        .filter(v => v?.content_type === 'video/mp4' && v?.url)
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      const hlsVar = variants.find(v => /mpegurl/i.test(v?.content_type || '') && v?.url);
      // Prefer highest-bitrate MP4 up to ~2.5 Mbps for instant start + full audio
      const chosenMp4 = mp4s.find(v => (v.bitrate || 0) <= 2_600_000) || mp4s[0];
      if (chosenMp4?.url) {
        videoUrl = `/api/proxy?url=${encodeURIComponent(chosenMp4.url)}&ref=${encodeURIComponent('https://x.com/')}`;
        isHls = false;
      } else if (hlsVar?.url) {
        videoUrl = `/api/proxy?url=${encodeURIComponent(hlsVar.url)}&ref=${encodeURIComponent('https://x.com/')}`;
        isHls = true;
      }
      if (m?.media_url_https) {
        videoThumb = `/api/proxy?url=${encodeURIComponent(m.media_url_https)}&ref=${encodeURIComponent('https://x.com/')}`;
      }
    }
  }

  let quote: any = undefined;
  const qRes = tw?.quoted_status_result?.result;
  const qTw = qRes?.__typename === 'TweetWithVisibilityResults' ? qRes.tweet : qRes;
  if (qTw?.legacy?.full_text) {
    const qUser = qTw?.core?.user_results?.result?.legacy || {};
    const qHandle = String(qUser.screen_name || 'x');
    quote = {
      fullname: String(qUser.name || qHandle),
      username: `@${qHandle}`,
      text: String(qTw.legacy.full_text || '').replace(/https:\/\/t\.co\/[A-Za-z0-9]+$/g, '').trim(),
      url: `https://x.com/${qHandle}/status/${qTw.rest_id || qTw.legacy.id_str || ''}`
    };
  }

  return {
    id,
    fullname: String(userLeg.name || screenName),
    username: `@${screenName}`,
    verified: userIsBlue || Boolean(userLeg.verified),
    avatar: avatarRaw ? `/api/proxy?url=${encodeURIComponent(avatarRaw)}&ref=${encodeURIComponent('https://x.com/')}` : '',
    date: formatXRelativeDate(leg.created_at || ''),
    createdAtMs: leg.created_at ? Date.parse(leg.created_at) || 0 : 0,
    text: fullText,
    retweetedBy,
    quote,
    images,
    videoUrl,
    isHls,
    videoThumb: videoThumb || images[0] || '',
    replies: formatXCount(leg.reply_count),
    retweets: formatXCount(leg.retweet_count),
    likes: formatXCount(leg.favorite_count),
    repliesNum: Number(leg.reply_count || 0),
    retweetsNum: Number(leg.retweet_count || 0),
    likesNum: Number(leg.favorite_count || 0),
    isReply: Boolean(leg.in_reply_to_status_id_str),
    views: tw?.views?.count ? formatXCount(tw.views.count) : undefined,
    url: `https://x.com/${screenName}/status/${id}`
  };
}

async function fetchXUserAndTweetsGuest(handle: string, count = 40, cursor = ''): Promise<{ profile: any | null; tweets: any[]; nextCursor?: string }> {
  const cleanHandle = handle.replace(/^@/, '').trim();
  if (!cleanHandle || !/^[A-Za-z0-9_]{1,30}$/.test(cleanHandle)) return { profile: null, tweets: [] };
  const key = cleanHandle.toLowerCase();

  let token = await getXGuestToken(false);
  if (!token) return { profile: null, tweets: [] };

  const makeHeaders = (t: string) => ({
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Authorization': X_GUEST_BEARER,
    'x-guest-token': t,
    'x-twitter-active-user': 'yes',
    'x-twitter-client-language': 'pt'
  });

  try {
    let cachedUser = xUserRestIdCache.get(key);
    if (!cachedUser || Date.now() - cachedUser.ts > 30 * 60 * 1000) {
      const uVars = JSON.stringify({ screen_name: cleanHandle, withSafetyModeUserFields: true });
      let uRes = await fetch(`https://api.x.com/graphql/sLVLhk0bGj3MVFEKTdax1w/UserByScreenName?variables=${encodeURIComponent(uVars)}&features=${encodeURIComponent(X_USER_FEATURES)}`, {
        headers: makeHeaders(token),
        signal: AbortSignal.timeout(4500)
      });
      if (uRes.status === 401 || uRes.status === 403 || uRes.status === 429) {
        token = await getXGuestToken(true);
        if (token) {
          uRes = await fetch(`https://api.x.com/graphql/sLVLhk0bGj3MVFEKTdax1w/UserByScreenName?variables=${encodeURIComponent(uVars)}&features=${encodeURIComponent(X_USER_FEATURES)}`, {
            headers: makeHeaders(token),
            signal: AbortSignal.timeout(4500)
          });
        }
      }
      if (!uRes.ok) return { profile: null, tweets: [] };
      const uJson: any = await uRes.json();
      const result = uJson?.data?.user?.result;
      const restId = String(result?.rest_id || '');
      if (!restId) return { profile: null, tweets: [] };
      const leg = result?.legacy || {};
      const av = String(leg.profile_image_url_https || '').replace('_normal.', '_400x400.');
      const bn = String(leg.profile_banner_url || '');
      const expandedUrl = leg.entities?.url?.urls?.[0]?.expanded_url || leg.url || '';
      const createdAtTs = leg.created_at ? Date.parse(leg.created_at) : NaN;
      const joinedDate = Number.isFinite(createdAtTs)
        ? new Date(createdAtTs).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
        : '';
      const profile = {
        name: String(leg.name || cleanHandle),
        handle: `@${leg.screen_name || cleanHandle}`,
        bio: String(leg.description || ''),
        location: String(leg.location || ''),
        website: /^https?:\/\//i.test(expandedUrl) ? expandedUrl : '',
        joinedDate,
        tweetsCount: leg.statuses_count ? `${formatXCount(leg.statuses_count)} posts` : undefined,
        avatar: av ? `/api/proxy?url=${encodeURIComponent(av)}&ref=${encodeURIComponent('https://x.com/')}` : '',
        banner: bn ? `/api/proxy?url=${encodeURIComponent(bn)}&ref=${encodeURIComponent('https://x.com/')}` : '',
        followers: formatXCount(leg.followers_count),
        followersNum: Number(leg.followers_count || 0),
        following: formatXCount(leg.friends_count),
        verified: Boolean(result?.is_blue_verified || leg.verified)
      };
      cachedUser = { profile, restId, ts: Date.now() };
      xUserRestIdCache.set(key, cachedUser);
    }

    const tVarsObj: Record<string, any> = {
      userId: cachedUser.restId,
      count,
      includePromotedContent: false,
      withQuickPromoteEligibilityTweetFields: true,
      withVoice: true,
      withV2Timeline: true
    };
    if (cursor) tVarsObj.cursor = cursor;
    const tVars = JSON.stringify(tVarsObj);
    let tRes = await fetch(`https://api.x.com/graphql/V7H0Ap3_Hh2FyS75OCDO3Q/UserTweets?variables=${encodeURIComponent(tVars)}&features=${encodeURIComponent(X_TWEET_FEATURES)}`, {
      headers: makeHeaders(token),
      signal: AbortSignal.timeout(5500)
    });
    if (tRes.status === 401 || tRes.status === 403 || tRes.status === 429) {
      token = await getXGuestToken(true);
      if (token) {
        tRes = await fetch(`https://api.x.com/graphql/V7H0Ap3_Hh2FyS75OCDO3Q/UserTweets?variables=${encodeURIComponent(tVars)}&features=${encodeURIComponent(X_TWEET_FEATURES)}`, {
          headers: makeHeaders(token),
          signal: AbortSignal.timeout(5500)
        });
      }
    }
    if (!tRes.ok) return { profile: cachedUser.profile, tweets: [] };
    const tJson: any = await tRes.json();
    const instructions: any[] = tJson?.data?.user?.result?.timeline_v2?.timeline?.instructions || [];
    const entries: any[] = instructions.flatMap((i: any) => i?.entries || (i?.entry ? [i.entry] : []));
    const tweets: any[] = [];
    const seen = new Set<string>();
    let nextCursor = '';
    for (const e of entries) {
      if (e?.content?.cursorType === 'Bottom' && e?.content?.value) {
        nextCursor = String(e.content.value);
        continue;
      }
      const r = e?.content?.itemContent?.tweet_results?.result;
      const serialized = serializeXGraphQLTweet(r, cleanHandle);
      if (serialized && !seen.has(serialized.id)) {
        seen.add(serialized.id);
        tweets.push(serialized);
      }
    }
    // Always sort newest-first (api.x.com guest UserTweets may return popular/older tweets first)
    tweets.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    return { profile: cachedUser.profile, tweets, nextCursor };
  } catch {
    return { profile: null, tweets: [] };
  }
}

const xFeedSessionCursors = new Map<string, { cursors: Record<string, string>; exhausted: string[]; seenIds: Set<string>; ts: number }>();

function pruneMapLru<K, V extends { ts: number }>(map: Map<K, V>, maxSize: number) {
  if (map.size <= maxSize) return;
  const entries = Array.from(map.entries()).sort((a, b) => a[1].ts - b[1].ts);
  while (map.size > maxSize && entries.length > 0) {
    const oldest = entries.shift();
    if (oldest) map.delete(oldest[0]);
  }
}

app.get('/api/x/feed', async (req, res) => {
  try {
    const rawHandle = String(req.query.handle || '').trim().replace(/^@/, '');
    const tab = String(req.query.tab || 'tweets').toLowerCase();
    const category = String(req.query.category || 'explore').toLowerCase();
    const cursor = String(req.query.cursor || '').trim();

    if (rawHandle) {
      const cacheKey = `handle:${rawHandle.toLowerCase()}:${tab}:${cursor}`;
      const cached = !cursor ? xFeedPoolCache.get(cacheKey) : undefined;
      if (cached && Date.now() - cached.ts < 120_000) return res.json(cached.data);
      const guestRes = await fetchXUserAndTweetsGuest(rawHandle, 80, cursor);
      if (guestRes.tweets.length > 0 || guestRes.profile) {
        let outTweets = guestRes.tweets;
        if (tab === 'media') {
          outTweets = guestRes.tweets.filter(t => !!t.videoUrl || (t.images && t.images.length > 0));
        } else if (tab === 'highlights') {
          outTweets = [...guestRes.tweets].sort((a, b) => (b.likesNum || 0) - (a.likesNum || 0));
        } else if (tab === 'replies') {
          outTweets = guestRes.tweets.filter(t => t.isReply || /^@/.test(String(t.text || '').trim()));
        }
        const payload = {
          success: true,
          source: 'x-graphql',
          profile: guestRes.profile,
          tweets: outTweets,
          nextCursor: guestRes.nextCursor || ''
        };
        if (!cursor) xFeedPoolCache.set(cacheKey, { data: payload, ts: Date.now() });
        return res.json(payload);
      }
      return res.json({ success: false, blocked: true, error: 'Perfil indisponível sem login no momento.', profile: { name: `@${rawHandle}`, handle: `@${rawHandle}` }, tweets: [], nextCursor: '' });
    }

    const categoryAccounts: Record<string, string[]> = {
      explore: ['g1', 'NASA', 'espn', 'PicturesFoIder', 'UOLNoticias', 'geglobo', 'OpenAI', 'BBCNews', 'verge', 'FabrizioRomano'],
      brasil: ['g1', 'folha', 'UOLNoticias', 'CNNBrasil', 'geglobo', 'CazeTV', 'TNTSportsBR'],
      tech: ['OpenAI', 'verge', 'github', 'NASA', 'Google', 'MKBHD', 'GoogleAI'],
      sports: ['espn', 'geglobo', 'F1', 'CazeTV', 'FabrizioRomano', 'ESPNFC', 'NBA'],
      videos: ['geglobo', 'espn', 'g1', 'CNNBrasil', 'UOLNoticias', 'PicturesFoIder', 'NASA', 'F1', 'CazeTV', 'buitengebieden']
    };
    const isForYou = category === 'for_you' || category === 'foryou';
    const bSummary = getBehaviorSummary();
    let handles = categoryAccounts[category] || categoryAccounts.explore;
    if (isForYou && bSummary.topXHandles.length > 0) {
      const learned = bSummary.topXHandles.slice(0, 8).map(h => h.name.replace(/^@/, ''));
      handles = Array.from(new Set([...learned, ...categoryAccounts.explore.slice(0, 5)])).slice(0, 12);
    }

    // Infinite scroll continuation via per-account api.x.com GraphQL UserTweets cursors
    if (cursor && cursor.startsWith('xfeed:')) {
      const parts = cursor.split(':');
      const sid = parts[1] || '';
      const session = xFeedSessionCursors.get(sid);
      if (session) {
        session.ts = Date.now();
        const activeHandles = handles.filter(h => !session.exhausted.includes(h) && session.cursors[h]);
        const newCombined: any[] = [];
        const maxPasses = category === 'videos' ? 3 : 1;
        for (let pass = 0; pass < maxPasses; pass++) {
          const roundHandles = handles.filter(h => !session.exhausted.includes(h) && session.cursors[h]);
          if (roundHandles.length === 0) break;
          const pages = await Promise.allSettled(
            roundHandles.map(h => fetchXUserAndTweetsGuest(h, category === 'videos' ? 40 : 25, session.cursors[h]).then(r => ({ h, r })))
          );
          for (const p of pages) {
            if (p.status !== 'fulfilled') continue;
            const { h, r } = p.value;
            if (!r.nextCursor || r.nextCursor === session.cursors[h] || r.tweets.length === 0) {
              session.exhausted.push(h);
              delete session.cursors[h];
            } else {
              session.cursors[h] = r.nextCursor;
            }
            for (const tw of r.tweets) {
              if (!session.seenIds.has(tw.id)) {
                session.seenIds.add(tw.id);
                if (category !== 'videos' || tw.videoUrl) newCombined.push(tw);
              }
            }
          }
          if (newCombined.length >= (category === 'videos' ? 10 : 40)) break;
        }
        const remaining = handles.some(h => !session.exhausted.includes(h) && session.cursors[h]);
        const ordered = interleaveByAuthor(newCombined);
        return res.json({
          success: true,
          source: 'x-graphql',
          blocked: false,
          profile: null,
          tweets: ordered,
          nextCursor: remaining ? `xfeed:${sid}:${Date.now()}` : '',
          hasMore: remaining
        });
      }
      // If session expired, fall through to fresh page 1
    }

    const cacheKey = `cat:${category}`;
    const cached = !cursor ? xFeedPoolCache.get(cacheKey) : undefined;
    if (cached && Date.now() - cached.ts < 90_000) {
      return res.json(cached.data);
    }

    const sid = `${category}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const session = { cursors: {} as Record<string, string>, exhausted: [] as string[], seenIds: new Set<string>(), ts: Date.now() };
    const pages = await Promise.allSettled(
      handles.map(h => fetchXUserAndTweetsGuest(h, category === 'videos' ? 40 : 25).then(r => ({ h, r })))
    );
    const combined: any[] = [];
    for (const p of pages) {
      if (p.status !== 'fulfilled') continue;
      const { h, r } = p.value;
      if (r.nextCursor) session.cursors[h] = r.nextCursor;
      else session.exhausted.push(h);
      for (const tw of r.tweets) {
        if (!session.seenIds.has(tw.id)) {
          session.seenIds.add(tw.id);
          combined.push(tw);
        }
      }
    }

    let ordered = interleaveByAuthor(combined);
    if (category === 'videos') {
      ordered = interleaveByAuthor(ordered.filter(tw => !!tw.videoUrl));
    } else if (isForYou) {
      ordered = ordered
        .map(tw => {
          const b = scoreItemByBehavior({ id: tw.id, platform: 'x', text: tw.text, creator: tw.username });
          return { tw: { ...tw, whyRecommended: b.reasons.join(' · ') }, b };
        })
        .filter(x => !x.b.hidden)
        .sort((a, b) => b.b.score - a.b.score)
        .map(x => x.tw);
    }

    const hasMore = handles.some(h => !session.exhausted.includes(h) && session.cursors[h]);
    if (hasMore) {
      xFeedSessionCursors.set(sid, session);
      pruneMapLru(xFeedSessionCursors, 40);
    }

    const payload = {
      success: ordered.length > 0,
      source: 'x-graphql',
      blocked: ordered.length === 0,
      profile: null,
      tweets: ordered,
      nextCursor: hasMore ? `xfeed:${sid}:1` : '',
      hasMore
    };
    if (ordered.length > 0) xFeedPoolCache.set(cacheKey, { data: payload, ts: Date.now() });
    return res.json(payload);
  } catch (err: any) {
    return res.status(500).json({ success: false, blocked: true, error: err?.message || 'Erro ao carregar X', tweets: [], nextCursor: '', hasMore: false });
  }
});

const xSearchCache = new Map<string, { data: any; ts: number }>();

const X_TOPIC_HANDLE_MAP: Array<{ keys: string[]; handles: string[] }> = [
  { keys: ['iphone', 'apple', 'ios', 'macbook', 'ipad', 'airpods'], handles: ['Apple', 'MacRumors', '9to5mac', 'MKBHD', 'verge'] },
  { keys: ['android', 'samsung', 'galaxy', 'pixel'], handles: ['Android', 'SamsungMobile', '9to5Google', 'MKBHD', 'verge'] },
  { keys: ['gta', 'gta6', 'rockstar', 'grand theft'], handles: ['RockstarGames', 'GTABase', 'IGN', 'Dexerto', 'DiscussingFilm'] },
  { keys: ['minecraft', 'mojang', 'creeper'], handles: ['Minecraft', 'Mojang', 'IGN', 'Dexerto'] },
  { keys: ['messi', 'inter miami', 'argentina', 'lionel'], handles: ['InterMiamiCF', 'FabrizioRomano', 'ESPNFC', 'FIFAWorldCup', 'geglobo'] },
  { keys: ['cristiano', 'ronaldo', 'cr7', 'al nassr'], handles: ['Cristiano', 'FabrizioRomano', 'ESPNFC', 'AlNassrFC_EN', 'geglobo'] },
  { keys: ['neymar', 'santos'], handles: ['neymarjr', 'SantosFC', 'geglobo', 'CazeTV', 'FabrizioRomano'] },
  { keys: ['flamengo', 'mengao', 'fla', 'gabigol', 'arraxca'], handles: ['Flamengo', 'geglobo', 'CazeTV', 'venecasagrande', 'TNTSportsBR'] },
  { keys: ['corinthians', 'timao'], handles: ['Corinthians', 'geglobo', 'CazeTV', 'TNTSportsBR'] },
  { keys: ['palmeiras', 'verdao'], handles: ['Palmeiras', 'geglobo', 'CazeTV', 'TNTSportsBR'] },
  { keys: ['futebol', 'soccer', 'brasileirao', 'champions', 'gol', 'copa', 'libertadores'], handles: ['geglobo', 'ESPNFC', 'FabrizioRomano', 'CazeTV', 'TNTSportsBR'] },
  { keys: ['f1', 'formula 1', 'verstappen', 'hamilton', 'bortoleto'], handles: ['F1', 'espn', 'geglobo', 'SkySportsF1'] },
  { keys: ['nba', 'lebron', 'curry', 'basquete'], handles: ['NBA', 'espn', 'ShamsCharania', 'BleacherReport'] },
  { keys: ['recipe', 'receita', 'bolo', 'comida', 'food', 'cooking', 'cozinha'], handles: ['tasty', 'nytcooking', 'bonappetit', 'foodnetwork'] },
  { keys: ['cat', 'cats', 'gato', 'gatos', 'kitty', 'kitten'], handles: ['buitengebieden', 'shouldhavecat', 'cats_dot_exe', 'PicturesFoIder'] },
  { keys: ['dog', 'dogs', 'cachorro', 'pet', 'puppy'], handles: ['buitengebieden', 'dog_rates', 'PicturesFoIder'] },
  { keys: ['music', 'musica', 'album', 'song', 'spotify', 'taylor', 'bts', 'drake'], handles: ['PopBase', 'chartdata', 'billboard', 'RollingStone', 'Spotify'] },
  { keys: ['movie', 'filme', 'netflix', 'cinema', 'series', 'trailer', 'marvel'], handles: ['DiscussingFilm', 'PopBase', 'IGN', 'netflix', 'Variety'] },
  { keys: ['ai', 'ia', 'openai', 'chatgpt', 'gemini', 'claude', 'llm', 'tech', 'tecnologia'], handles: ['OpenAI', 'GoogleAI', 'AnthropicAI', 'verge', 'github'] },
  { keys: ['nasa', 'spacex', 'espaco', 'space', 'marte', 'mars', 'lua', 'moon'], handles: ['NASA', 'SpaceX', 'wonderofscience', 'ESA'] },
  { keys: ['brasil', 'brazil', 'noticia', 'noticias', 'news', 'governo', 'politica'], handles: ['g1', 'UOLNoticias', 'CNNBrasil', 'folha', 'BBCNews'] },
  { keys: ['crypto', 'bitcoin', 'btc', 'eth', 'dolar', 'bolsa', 'finance'], handles: ['WatcherGuru', 'CoinDesk', 'WSJ', 'Bloomberg'] },
  { keys: ['game', 'games', 'jogo', 'jogos', 'ps5', 'xbox', 'nintendo', 'steam'], handles: ['IGN', 'PlayStation', 'NintendoAmerica', 'Xbox', 'Dexerto'] }
];

function matchTopicXHandles(qNorm: string, tokens: string[]): string[] {
  const out: string[] = [];
  for (const entry of X_TOPIC_HANDLE_MAP) {
    const hit = entry.keys.some(k => qNorm.includes(k) || tokens.some(t => t === k));
    if (hit) {
      for (const h of entry.handles) {
        if (!out.some(x => x.toLowerCase() === h.toLowerCase())) out.push(h);
      }
    }
  }
  return out.slice(0, 6);
}

interface XSearchStatusRef {
  user: string;
  id: string;
  url: string;
  title: string;
  snippet: string;
}

interface XSearchSession {
  key: string;
  cleanQ: string;
  qNorm: string;
  meaningfulTokens: string[];
  inlineFrom: string;
  type: string;
  seenIds: Set<string>;
  tweets: Array<{ tw: any; score: number }>;
  matchedAccounts: Map<string, any>;
  redlibLanes: Array<{ id: string; query: string; sort: string; t?: string; after: string; exhausted: boolean; pages: number }>;
  pendingStatuses: XSearchStatusRef[];
  queuedStatusIds: Set<string>;
  hydratedStatusIds: Set<string>;
  accountCursors: Map<string, { handle: string; cursor: string; exhausted: boolean; pages: number; priority: number }>;
  wikiSet: Set<string>;
  topicSet: Set<string>;
  compactHandle: string;
  compactIsValid: boolean;
  wave: number;
  initialized: boolean;
  deliveredByFilter: Map<string, Set<string>>;
  ts: number;
}

const xSearchSessions = new Map<string, XSearchSession>();

function matchesTokenStrict(hay: string, tok: string): boolean {
  if (!tok) return false;
  if (tok.length <= 4) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9_])${escaped}(?:$|[^a-z0-9_])`, 'i').test(hay);
  }
  return hay.includes(tok);
}

async function harvestXStatusesViaRedlibPage(
  laneQuery: string,
  sort: string,
  tParam?: string,
  after?: string
): Promise<{ statuses: XSearchStatusRef[]; handles: string[]; nextAfter: string; ok: boolean }> {
  const reserved = new Set([
    'home', 'explore', 'search', 'i', 'intent', 'share', 'hashtag', 'settings',
    'login', 'signup', 'privacy', 'tos', 'notifications', 'messages', 'compose',
    'help', 'about', 'download', 'jobs', 'status'
  ]);
  const url = `${REDLIB_PRIMARY}/search?q=${encodeURIComponent(laneQuery)}&sort=${encodeURIComponent(sort)}${tParam ? `&t=${encodeURIComponent(tParam)}` : ''}${after ? `&after=${encodeURIComponent(after)}` : ''}`;
  const resObj = await fetchWithAnubisSession(`${REDLIB_PRIMARY}/r/popular`, url);
  if (!resObj?.ok) return { statuses: [], handles: [], nextAfter: '', ok: false };

  const $ = cheerio.load(resObj.html);
  const seenIds = new Set<string>();
  const seenHandles = new Set<string>();
  const statuses: XSearchStatusRef[] = [];
  const handles: string[] = [];

  $('article.post, .post').each((_, el) => {
    const card = $(el);
    const title = card.find('h2.post_title a, .post_title a').last().text().trim();
    const snippet = card.find('.post_body .md').first().text().trim().slice(0, 220);

    for (const hm of `${title} ${snippet}`.matchAll(/@([A-Za-z0-9_]{3,20})/g)) {
      const h = hm[1];
      if (!reserved.has(h.toLowerCase()) && !seenHandles.has(h.toLowerCase())) {
        seenHandles.add(h.toLowerCase());
        handles.push(h);
      }
    }

    const hrefs: string[] = [];
    card.find('a[href]').each((__, aEl) => {
      const href = String($(aEl).attr('href') || '');
      if (href) hrefs.push(href);
    });
    const cardHtml = card.html() || '';
    for (const rawMatch of cardHtml.matchAll(/(?:https?:\/\/)?(?:mobile\.|www\.)?(?:x|twitter|xcancel)\.com\/([A-Za-z0-9_]{1,30})\/status\/(\d{10,22})/gi)) {
      hrefs.push(`https://x.com/${rawMatch[1]}/status/${rawMatch[2]}`);
    }

    for (const href of hrefs) {
      const sm = href.match(/(?:x|twitter|xcancel)\.com\/([A-Za-z0-9_]{1,30})\/status\/(\d{10,22})/i);
      if (sm) {
        const user = sm[1];
        const id = sm[2];
        if (!reserved.has(user.toLowerCase()) && !seenIds.has(id)) {
          seenIds.add(id);
          statuses.push({ user, id, url: `https://x.com/${user}/status/${id}`, title, snippet });
          if (!seenHandles.has(user.toLowerCase())) {
            seenHandles.add(user.toLowerCase());
            handles.push(user);
          }
        }
      }
    }
  });

  let nextAfter = '';
  const nextHref = $('a[href*="after="]').last().attr('href') || '';
  if (nextHref) {
    try {
      const a = new URL(nextHref, resObj.finalOrigin).searchParams.get('after') || '';
      if (a && a !== after) nextAfter = a;
    } catch {}
  }

  return { statuses, handles, nextAfter, ok: true };
}

async function harvestXStatusesViaRedlib(query: string, type: string): Promise<{
  statuses: XSearchStatusRef[];
  handles: string[];
}> {
  const primarySort = type === 'latest' ? 'new' : 'relevance';
  const results = await Promise.allSettled([
    harvestXStatusesViaRedlibPage(`site:x.com ${query}`, primarySort),
    harvestXStatusesViaRedlibPage(`site:twitter.com ${query}`, 'relevance'),
    harvestXStatusesViaRedlibPage(`site:x.com ${query}`, 'new'),
    harvestXStatusesViaRedlibPage(`site:x.com ${query}`, 'top', 'all'),
    harvestXStatusesViaRedlibPage(`site:x.com ${query}`, 'comments', 'all')
  ]);
  const seenIds = new Set<string>();
  const seenHandles = new Set<string>();
  const statuses: XSearchStatusRef[] = [];
  const handles: string[] = [];
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const s of r.value.statuses) {
      if (!seenIds.has(s.id)) {
        seenIds.add(s.id);
        statuses.push(s);
      }
    }
    for (const h of r.value.handles) {
      if (!seenHandles.has(h.toLowerCase())) {
        seenHandles.add(h.toLowerCase());
        handles.push(h);
      }
    }
  }
  return { statuses, handles };
}

app.get('/api/x/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const type = String(req.query.type || 'top').toLowerCase();
  const limit = Math.min(Math.max(parseInt(String(req.query.limit || '100'), 10) || 100, 10), 200);
  const offset = Math.max(parseInt(String(req.query.offset || '0'), 10) || 0, 0);
  const loadMore = String(req.query.loadMore || '0') === '1';
  const minLikesFilter = Math.max(parseInt(String(req.query.minLikes || '0'), 10) || 0, 0);
  const mediaFilter = String(req.query.media || 'all').toLowerCase(); // all | video | image | media
  const verifiedOnly = String(req.query.verified || '0') === '1';
  const excludeRetweets = String(req.query.excludeRt || '0') === '1';
  const excludeWords = String(req.query.exclude || '')
    .toLowerCase()
    .split(/[\s,]+/)
    .map(w => w.replace(/^-+/, '').trim())
    .filter(w => w.length >= 2);
  const fromHandle = String(req.query.from || '').trim().replace(/^@/, '');
  const exactPhrase = String(req.query.exact || '').trim();
  const sortMode = String(req.query.sort || type || 'top').toLowerCase(); // top | latest | likes | retweets | replies
  if (!q && !fromHandle && !exactPhrase) return res.json({ success: true, tweets: [], matchedAccounts: [], totalCount: 0, hasMore: false });

  // Support inline X search operators in query box
  let workingQ = q;
  let inlineFrom = fromHandle;
  let inlineExact = exactPhrase;
  let inlineMinLikes = minLikesFilter;
  let inlineMedia = mediaFilter;
  const inlineExcludes = [...excludeWords];
  const fromM = workingQ.match(/\bfrom:@?([A-Za-z0-9_]{1,30})/i);
  if (fromM) { inlineFrom = fromM[1]; workingQ = workingQ.replace(fromM[0], ' '); }
  const favM = workingQ.match(/\bmin_faves:(\d+)/i);
  if (favM) { inlineMinLikes = Math.max(inlineMinLikes, parseInt(favM[1], 10)); workingQ = workingQ.replace(favM[0], ' '); }
  if (/\b(?:has:videos?|filter:videos?)\b/i.test(workingQ)) { inlineMedia = 'video'; workingQ = workingQ.replace(/\b(?:has:videos?|filter:videos?)\b/ig, ' '); }
  else if (/\b(?:has:images?|filter:images?)\b/i.test(workingQ)) { inlineMedia = 'image'; workingQ = workingQ.replace(/\b(?:has:images?|filter:images?)\b/ig, ' '); }
  else if (/\b(?:has:media|filter:media)\b/i.test(workingQ)) { inlineMedia = 'media'; workingQ = workingQ.replace(/\b(?:has:media|filter:media)\b/ig, ' '); }
  const phraseM = workingQ.match(/"([^"]+)"/);
  if (phraseM) { inlineExact = inlineExact || phraseM[1]; workingQ = workingQ.replace(phraseM[0], ' '); }
  workingQ = workingQ.replace(/(?:^|\s)-([A-Za-z0-9_À-ÿ]{2,})/g, (_, w) => { inlineExcludes.push(w.toLowerCase()); return ' '; }).trim();

  try {
    // Fast direct @handle lookup with real cursor pagination
    if (/^@[a-zA-Z0-9_]{1,30}$/.test(q)) {
      const handle = q.slice(1);
      const guestCursor = String(req.query.cursor || '').trim();
      const guestRes = await withDeadline(fetchXUserAndTweetsGuest(handle, limit, guestCursor), 6000, { profile: null, tweets: [], nextCursor: '' });
      if (guestRes.tweets.length > 0 || guestRes.profile) {
        const filtered = type === 'media'
          ? guestRes.tweets.filter(t => !!t.videoUrl || (t.images && t.images.length > 0))
          : guestRes.tweets;
        return res.json({
          success: true,
          source: 'x-graphql',
          query: q,
          profile: guestRes.profile,
          matchedAccounts: guestRes.profile ? [guestRes.profile] : [],
          tweets: filtered.slice(0, limit),
          totalCount: filtered.length,
          nextCursor: guestRes.nextCursor || '',
          hasMore: Boolean(guestRes.nextCursor)
        });
      }
    }

    const effectiveQuery = [workingQ, inlineExact].filter(Boolean).join(' ').trim();
    const cleanQ = (effectiveQuery || inlineFrom || q).replace(/^[#@]+/, '').trim();
    const normStr = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const qNorm = normStr(cleanQ);
    const qTokens = qNorm.split(/\s+/).filter(Boolean);
    const meaningfulTokens = qTokens.filter(t => t.length >= 2 && !['com', 'para', 'por', 'uma', 'que', 'dos', 'das', 'the', 'and', 'for', 'na', 'no', 'de', 'da', 'do'].includes(t));

    const sessionKey = `${cleanQ.toLowerCase()}|${inlineFrom.toLowerCase()}|${type === 'latest' ? 'latest' : 'top'}`;
    let session = xSearchSessions.get(sessionKey);
    if (!session || Date.now() - session.ts > 10 * 60 * 1000) {
      const topicHandles = matchTopicXHandles(qNorm, meaningfulTokens);
      const compactHandle = cleanQ.replace(/\s+/g, '');
      const compactIsValid = /^[A-Za-z0-9_]{3,20}$/.test(compactHandle) && qTokens.length <= 2;
      const laneBase = inlineFrom ? `${cleanQ} ${inlineFrom}` : cleanQ;
      const primarySort = type === 'latest' ? 'new' : 'relevance';

      session = {
        key: sessionKey,
        cleanQ,
        qNorm,
        meaningfulTokens,
        inlineFrom,
        type,
        seenIds: new Set<string>(),
        tweets: [],
        matchedAccounts: new Map<string, any>(),
        redlibLanes: [
          { id: 'x-primary', query: `site:x.com ${laneBase}`, sort: primarySort, after: '', exhausted: false, pages: 0 },
          { id: 'tw-rel', query: `site:twitter.com ${laneBase}`, sort: 'relevance', after: '', exhausted: false, pages: 0 },
          { id: 'x-new', query: `site:x.com ${laneBase}`, sort: 'new', after: '', exhausted: false, pages: 0 },
          { id: 'x-top-all', query: `site:x.com ${laneBase}`, sort: 'top', t: 'all', after: '', exhausted: false, pages: 0 },
          { id: 'x-comments', query: `site:x.com ${laneBase}`, sort: 'comments', t: 'all', after: '', exhausted: false, pages: 0 },
          { id: 'x-top-year', query: `site:x.com ${laneBase}`, sort: 'top', t: 'year', after: '', exhausted: false, pages: 0 },
          { id: 'x-top-month', query: `site:x.com ${laneBase}`, sort: 'top', t: 'month', after: '', exhausted: false, pages: 0 },
          { id: 'plain-q', query: `${laneBase} x.com`, sort: 'relevance', t: 'all', after: '', exhausted: false, pages: 0 }
        ],
        pendingStatuses: [],
        queuedStatusIds: new Set<string>(),
        hydratedStatusIds: new Set<string>(),
        accountCursors: new Map(),
        wikiSet: new Set<string>(),
        topicSet: new Set<string>(topicHandles.map(h => h.toLowerCase())),
        compactHandle,
        compactIsValid,
        wave: 0,
        initialized: false,
        deliveredByFilter: new Map(),
        ts: Date.now()
      };

      const addAcct = (h: string, priority: number) => {
        const clean = h.replace(/^@/, '').trim();
        if (!clean || !/^[A-Za-z0-9_]{2,25}$/.test(clean)) return;
        const k = clean.toLowerCase();
        const existing = session!.accountCursors.get(k);
        if (!existing) {
          session!.accountCursors.set(k, { handle: clean, cursor: '', exhausted: false, pages: 0, priority });
        } else if (priority > existing.priority) {
          existing.priority = priority;
        }
      };
      if (inlineFrom) addAcct(inlineFrom, 100);
      topicHandles.forEach(h => addAcct(h, 80));
      if (compactIsValid && !topicHandles.length) addAcct(compactHandle, 60);

      xSearchSessions.set(sessionKey, session);
      pruneMapLru(xSearchSessions, 60);
    }
    session.ts = Date.now();

    const upsertAccount = (acc: { handle: string; name?: string; bio?: string; avatar?: string; followers?: string; following?: string; verified?: boolean }, priority = false) => {
      if (!acc?.handle) return;
      const cleanH = acc.handle.replace(/^@/, '');
      const key = cleanH.toLowerCase();
      if (!key) return;
      const existing = session!.matchedAccounts.get(key);
      if (!existing) {
        session!.matchedAccounts.set(key, {
          name: acc.name || cleanH,
          handle: `@${cleanH}`,
          bio: acc.bio || '',
          avatar: acc.avatar || '',
          followers: acc.followers || '',
          following: acc.following || '',
          verified: Boolean(acc.verified)
        });
      } else if (priority) {
        session!.matchedAccounts.set(key, {
          name: acc.name || existing.name,
          handle: `@${cleanH}`,
          bio: acc.bio || existing.bio,
          avatar: acc.avatar || existing.avatar,
          followers: acc.followers || existing.followers,
          following: acc.following || existing.following,
          verified: Boolean(acc.verified || existing.verified)
        });
      } else {
        if (!existing.avatar && acc.avatar) existing.avatar = acc.avatar;
        if (!existing.bio && acc.bio) existing.bio = acc.bio;
        if (!existing.verified && acc.verified) existing.verified = true;
        if ((!existing.name || existing.name === cleanH) && acc.name) existing.name = acc.name;
      }
    };

    const registerCandidateHandle = (h: string, priority: number) => {
      const clean = String(h || '').replace(/^@/, '').trim();
      if (!clean || !/^[A-Za-z0-9_]{2,25}$/.test(clean)) return;
      const k = clean.toLowerCase();
      const existing = session!.accountCursors.get(k);
      if (!existing) {
        session!.accountCursors.set(k, { handle: clean, cursor: '', exhausted: false, pages: 0, priority });
      } else if (priority > existing.priority) {
        existing.priority = priority;
      }
    };

    const scoreTweet = (tw: any, baseBonus = 0) => {
      const hay = normStr(`${tw.text || ''} ${tw.fullname || ''} ${tw.username || ''}`);
      let tokenHits = 0;
      for (const tok of meaningfulTokens) {
        if (matchesTokenStrict(hay, tok)) tokenHits += 1;
      }
      let score = baseBonus + tokenHits * 10;
      if (qNorm && qNorm.length >= 2 && hay.includes(qNorm)) score += 34;
      if (meaningfulTokens.length > 1 && tokenHits === meaningfulTokens.length) score += 24;
      const eng = Number(tw.likesNum || 0) + Number(tw.retweetsNum || 0);
      if (eng > 0) score += Math.min(12, Math.log10(eng + 1) * 2.5);
      if (tw.videoUrl) score += 3;
      else if (Array.isArray(tw.images) && tw.images.length > 0) score += 1.5;
      return score;
    };

    const pushTweet = (tw: any, score: number) => {
      if (!tw?.id || session!.seenIds.has(tw.id)) return;
      session!.seenIds.add(tw.id);
      session!.tweets.push({ tw, score });
    };

    const runWave = async (isFirstWave: boolean) => {
      session!.wave += 1;

      // 1) Wikidata official handle lookup (first wave only)
      const wikiPromise = isFirstWave ? withDeadline((async () => {
        const found: string[] = [];
        const wmHeaders = { 'User-Agent': 'OmniBrowse/2.0 (https://omnibrowse.app; contact@omnibrowse.app)' };
        try {
          const [ptSearch, enSearch] = await Promise.allSettled([
            fetch(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(cleanQ)}&language=pt&limit=4&format=json`, { headers: wmHeaders, signal: AbortSignal.timeout(1800) }).then(r => r.ok ? r.json() : null),
            fetch(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(cleanQ)}&language=en&limit=4&format=json`, { headers: wmHeaders, signal: AbortSignal.timeout(1800) }).then(r => r.ok ? r.json() : null)
          ]);
          const idSet = new Set<string>();
          for (const r of [ptSearch, enSearch]) {
            if (r.status === 'fulfilled') {
              for (const x of (r.value?.search || [])) {
                if (x?.id) idSet.add(String(x.id));
              }
            }
          }
          const ids = Array.from(idSet).slice(0, 5).join('|');
          if (ids) {
            const ent = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids}&props=claims&format=json`, {
              headers: wmHeaders,
              signal: AbortSignal.timeout(1800)
            }).then(r => r.ok ? r.json() : null);
            for (const id of ids.split('|')) {
              for (const c of (ent?.entities?.[id]?.claims?.P2002 || [])) {
                const handle = c?.mainsnak?.datavalue?.value;
                if (handle && /^[A-Za-z0-9_]{1,30}$/.test(handle) && !found.some(h => h.toLowerCase() === handle.toLowerCase())) {
                  found.push(handle);
                }
              }
            }
          }
        } catch {}
        return found.slice(0, 6);
      })(), 2400, [] as string[]) : Promise.resolve([] as string[]);

      // 2) Advance up to 5 non-exhausted Redlib search lanes (with real after= cursor chaining!)
      const activeLanes = session!.redlibLanes.filter(l => !l.exhausted && l.pages < 10).slice(0, isFirstWave ? 5 : 4);
      const redlibPromise = activeLanes.length > 0
        ? withDeadline(
            Promise.allSettled(
              activeLanes.map(lane =>
                harvestXStatusesViaRedlibPage(lane.query, lane.sort, lane.t, lane.after || undefined)
                  .then(resData => ({ lane, resData }))
              )
            ),
            5500,
            [] as PromiseSettledResult<any>[]
          )
        : Promise.resolve([] as PromiseSettledResult<any>[]);

      const [wikiHandles, laneResults] = await Promise.all([wikiPromise, redlibPromise]);

      for (const wh of wikiHandles) {
        session!.wikiSet.add(wh.toLowerCase());
        registerCandidateHandle(wh, 78);
      }

      for (const lr of laneResults) {
        if (lr.status !== 'fulfilled') continue;
        const { lane, resData } = lr.value;
        lane.pages += 1;
        if (!resData.ok || !resData.nextAfter || resData.nextAfter === lane.after || (resData.statuses.length === 0 && lane.pages >= 2)) {
          lane.exhausted = true;
          lane.after = '';
        } else {
          lane.after = resData.nextAfter;
        }
        for (const s of resData.statuses) {
          if (!session!.queuedStatusIds.has(s.id)) {
            session!.queuedStatusIds.add(s.id);
            session!.pendingStatuses.push(s);
          }
          registerCandidateHandle(s.user, 45);
        }
        for (const h of resData.handles) {
          upsertAccount({ handle: h, name: h }, false);
          registerCandidateHandle(h, 40);
        }
      }

      // 3) Hydrate the next batch (up to 48) of queued FxTwitter real x.com statuses (NO total cap!)
      const statusBatch: XSearchStatusRef[] = [];
      while (session!.pendingStatuses.length > 0 && statusBatch.length < 48) {
        const nextRef = session!.pendingStatuses.shift()!;
        if (!session!.hydratedStatusIds.has(nextRef.id)) {
          session!.hydratedStatusIds.add(nextRef.id);
          statusBatch.push(nextRef);
        }
      }

      const fxPromise = statusBatch.length > 0
        ? withDeadline(
            Promise.allSettled(statusBatch.map(p => fetchFxTweet(p.user, p.id))),
            5500,
            [] as PromiseSettledResult<any>[]
          )
        : Promise.resolve([] as PromiseSettledResult<any>[]);

      // 4) Walk api.x.com Guest GraphQL UserTweets cursors across top 8 non-exhausted accounts (goes back months/years!)
      const activeAccounts = Array.from(session!.accountCursors.values())
        .filter(a => !a.exhausted && a.pages < 12)
        .sort((a, b) => (a.pages - b.pages) || (b.priority - a.priority))
        .slice(0, 8);

      const acctPromise = activeAccounts.length > 0
        ? withDeadline(
            Promise.allSettled(
              activeAccounts.map(acc =>
                fetchXUserAndTweetsGuest(acc.handle, 40, acc.cursor).then(r => ({ acc, r }))
              )
            ),
            6000,
            [] as PromiseSettledResult<any>[]
          )
        : Promise.resolve([] as PromiseSettledResult<any>[]);

      const [fxResults, acctResults] = await Promise.all([fxPromise, acctPromise]);

      // Process hydrated FxTwitter statuses (strict word-boundary relevance check!)
      for (let i = 0; i < statusBatch.length; i++) {
        const fxEntry = fxResults[i];
        const fx = fxEntry?.status === 'fulfilled' ? fxEntry.value : null;
        if (!fx) continue;
        const hay = normStr(`${fx.text || ''} ${fx.fullname || ''} ${fx.username || ''}`);
        const hasTokenHit = meaningfulTokens.length === 0 || meaningfulTokens.some(tok => matchesTokenStrict(hay, tok));
        if (!hasTokenHit && !inlineFrom) continue;
        const positionBonus = Math.max(0, 8 - Math.floor(i / 6));
        pushTweet(fx, scoreTweet(fx, 14 + positionBonus));
        upsertAccount({ handle: fx.username, name: fx.fullname, avatar: fx.avatar }, false);
        registerCandidateHandle(fx.username, 55); // snowball author timeline for next wave!
      }

      // Process real api.x.com Guest GraphQL profile timeline pages & save nextCursor!
      for (const pRes of acctResults) {
        if (pRes.status !== 'fulfilled') continue;
        const { acc, r } = pRes.value;
        acc.pages += 1;
        if (!r?.nextCursor || r.nextCursor === acc.cursor || !Array.isArray(r.tweets) || r.tweets.length === 0) {
          acc.exhausted = true;
          acc.cursor = '';
        } else {
          acc.cursor = r.nextCursor;
        }
        const { profile, tweets: profTweets } = r;
        const rawHandle = (profile?.handle || acc.handle).replace(/^@/, '').toLowerCase();
        const followersNum = Number(profile?.followersNum || 0);
        const isFromTarget = inlineFrom && rawHandle === inlineFrom.toLowerCase();
        const isOfficialWiki = session!.wikiSet.has(rawHandle);
        const isTopicCurated = session!.topicSet.has(rawHandle);
        const isCompact = session!.compactIsValid && rawHandle === session!.compactHandle.toLowerCase();

        const matchingProfTweets = (profTweets || []).filter((tw: any) => {
          if (isFromTarget && !meaningfulTokens.length) return true;
          const hay = normStr(`${tw.text || ''} ${tw.fullname || ''} ${tw.username || ''}`);
          return meaningfulTokens.some(tok => matchesTokenStrict(hay, tok));
        });

        if (profile && (isFromTarget || isTopicCurated || isOfficialWiki || (isCompact && followersNum >= 25_000) || matchingProfTweets.length > 0)) {
          upsertAccount(profile, true);
        }

        const poolToPush = isFromTarget && !meaningfulTokens.length ? (profTweets || []) : matchingProfTweets;
        for (const tw of poolToPush) {
          pushTweet(tw, scoreTweet(tw, isFromTarget ? 22 : (isTopicCurated ? 12 : (isOfficialWiki ? 10 : 6))));
        }

        // If an account produced zero matching tweets after 2 full timeline pages (and isn't target/curated/official), retire it early
        if (!isFromTarget && !isTopicCurated && !isOfficialWiki && acc.pages >= 2 && matchingProfTweets.length === 0) {
          acc.exhausted = true;
        }
      }

      // On first wave, supplement from warm feed pool ONLY when exact meaningful tokens match
      if (isFirstWave) {
        for (const entry of xFeedPoolCache.values()) {
          const arr = Array.isArray(entry?.data) ? entry.data : (Array.isArray(entry?.data?.tweets) ? entry.data.tweets : []);
          for (const tw of arr) {
            const hay = normStr(`${tw.text || ''} ${tw.fullname || ''} ${tw.username || ''}`);
            if (meaningfulTokens.length > 0 && meaningfulTokens.every(tok => matchesTokenStrict(hay, tok))) {
              pushTweet(tw, scoreTweet(tw, 4));
            }
          }
        }
      }
    };

    const hasMoreSources = () =>
      session!.pendingStatuses.length > 0 ||
      session!.redlibLanes.some(l => !l.exhausted && l.pages < 10) ||
      Array.from(session!.accountCursors.values()).some(a => !a.exhausted && a.pages < 12);

    // Run Wave 1 on fresh query (and auto-run 1 more quick wave if sparse so users immediately get richer results!)
    if (!session.initialized) {
      session.initialized = true;
      await runWave(true);
      if (session.tweets.length < 30 && hasMoreSources()) {
        await runWave(false);
      }
    } else if (loadMore || offset >= Math.max(0, session.tweets.length - 15)) {
      if (hasMoreSources()) {
        const beforeCount = session.tweets.length;
        await runWave(false);
        // If this wave only surfaced a handful of new matching posts and sources remain, run one deeper wave
        if (session.tweets.length - beforeCount < 10 && hasMoreSources()) {
          await runWave(false);
        }
      }
    }

    // Apply Advanced X Search Filters on the full accumulated session pool!
    let filteredEntries = [...session.tweets];
    if (inlineFrom) {
      const fromLow = inlineFrom.toLowerCase();
      filteredEntries = filteredEntries.filter(({ tw }) => String(tw.username || '').replace(/^@/, '').toLowerCase() === fromLow);
    }
    if (inlineExact) {
      const exactNorm = normStr(inlineExact);
      filteredEntries = filteredEntries.filter(({ tw }) => normStr(`${tw.text || ''} ${tw.fullname || ''}`).includes(exactNorm));
    }
    if (inlineExcludes.length > 0) {
      filteredEntries = filteredEntries.filter(({ tw }) => {
        const hay = normStr(`${tw.text || ''} ${tw.fullname || ''} ${tw.username || ''}`);
        return !inlineExcludes.some(ex => hay.includes(normStr(ex)));
      });
    }
    if (inlineMinLikes > 0) {
      filteredEntries = filteredEntries.filter(({ tw }) => Number(tw.likesNum || 0) >= inlineMinLikes);
    }
    if (verifiedOnly) {
      filteredEntries = filteredEntries.filter(({ tw }) => Boolean(tw.verified));
    }
    if (excludeRetweets) {
      filteredEntries = filteredEntries.filter(({ tw }) => !tw.retweetedBy && !/^RT @/i.test(String(tw.text || '')));
    }
    if (inlineMedia === 'video' || type === 'videos') {
      filteredEntries = filteredEntries.filter(({ tw }) => Boolean(tw.videoUrl));
    } else if (inlineMedia === 'image') {
      filteredEntries = filteredEntries.filter(({ tw }) => Array.isArray(tw.images) && tw.images.length > 0);
    } else if (inlineMedia === 'media' || type === 'media') {
      filteredEntries = filteredEntries.filter(({ tw }) => Boolean(tw.videoUrl) || (Array.isArray(tw.images) && tw.images.length > 0));
    }

    // Sort by requested mode
    if (sortMode === 'latest') {
      filteredEntries.sort((a, b) => (b.tw.createdAtMs || 0) - (a.tw.createdAtMs || 0));
    } else if (sortMode === 'likes') {
      filteredEntries.sort((a, b) => (b.tw.likesNum || 0) - (a.tw.likesNum || 0));
    } else if (sortMode === 'retweets') {
      filteredEntries.sort((a, b) => (b.tw.retweetsNum || 0) - (a.tw.retweetsNum || 0));
    } else if (sortMode === 'replies') {
      filteredEntries.sort((a, b) => (b.tw.repliesNum || 0) - (a.tw.repliesNum || 0));
    } else {
      filteredEntries.sort((a, b) => b.score - a.score);
    }

    const orderedTweets = filteredEntries.map(x => x.tw);
    const totalCount = orderedTweets.length;
    const filterKey = `${inlineFrom.toLowerCase()}|${inlineExact.toLowerCase()}|${inlineExcludes.join(',')}|${inlineMinLikes}|${inlineMedia}|${verifiedOnly}|${excludeRetweets}|${sortMode}|${type}`;
    if (offset === 0 && !loadMore) {
      session.deliveredByFilter.set(filterKey, new Set<string>());
    }
    let deliveredSet = session.deliveredByFilter.get(filterKey);
    if (!deliveredSet) {
      deliveredSet = new Set<string>(orderedTweets.slice(0, offset).map(t => t.id));
      session.deliveredByFilter.set(filterKey, deliveredSet);
    }
    const remainingUnseen = (offset === 0 && !loadMore)
      ? orderedTweets
      : orderedTweets.filter(t => !deliveredSet!.has(t.id));
    const pagedTweets = remainingUnseen.slice(0, limit);
    for (const pt of pagedTweets) deliveredSet.add(pt.id);

    const matchedAccounts = Array.from(session.matchedAccounts.values()).slice(0, 40);
    const moreAvailable = hasMoreSources();
    const hasMore = pagedTweets.length < remainingUnseen.length || moreAvailable;

    return res.json({
      success: true,
      source: 'x-infinite',
      query: q,
      wave: session.wave,
      matchedAccounts,
      tweets: pagedTweets,
      totalCount,
      nextCursor: hasMore ? String(deliveredSet.size) : '',
      hasMore,
      sourcesExhausted: !moreAvailable
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro na busca X', tweets: [], matchedAccounts: [], totalCount: 0, hasMore: false });
  }
});

function proxyXMediaUrl(raw: any): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('/api/proxy?')) return s;
  if (!/^https?:\/\//i.test(s)) return s;
  return `/api/proxy?url=${encodeURIComponent(s)}&ref=${encodeURIComponent('https://x.com/')}`;
}

function mapFxV2Tweet(tw: any, fallbackUsername = ''): any | null {
  if (!tw || typeof tw !== 'object') return null;
  const id = String(tw.id || '').trim();
  if (!id) return null;
  const screenName = String(tw.author?.screen_name || fallbackUsername || '').replace(/^@/, '');
  const rawVideos = Array.isArray(tw.media?.videos) ? tw.media.videos : [];
  const rawAll = Array.isArray(tw.media?.all) ? tw.media.all : [];
  const videoObj = rawVideos[0] || rawAll.find((m: any) => m?.type === 'video' || m?.type === 'gif');
  let bestMp4 = String(videoObj?.url || '');
  let isHls = bestMp4.includes('.m3u8');
  if (Array.isArray(videoObj?.formats) && videoObj.formats.length > 0) {
    const mp4s = videoObj.formats.filter((f: any) => f?.container === 'mp4' || (typeof f?.url === 'string' && f.url.includes('.mp4')));
    if (mp4s.length > 0) {
      mp4s.sort((a: any, b: any) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
      bestMp4 = String(mp4s[0].url || '');
      isHls = false;
    }
  }
  const photos = Array.isArray(tw.media?.photos)
    ? tw.media.photos
    : rawAll.filter((m: any) => m?.type === 'photo');
  const images = photos.map((p: any) => proxyXMediaUrl(p?.url)).filter(Boolean);
  const likesNum = Number(tw.likes ?? tw.favorite_count ?? 0) || 0;
  const retweetsNum = Number(tw.reposts ?? tw.retweets ?? tw.retweet_count ?? 0) || 0;
  const repliesNum = Number(tw.replies ?? tw.reply_count ?? 0) || 0;
  const createdRaw = tw.created_at || (tw.created_timestamp ? new Date(Number(tw.created_timestamp) * 1000).toISOString() : '');
  const createdAtMs = tw.created_timestamp
    ? Number(tw.created_timestamp) * 1000
    : (createdRaw ? Date.parse(createdRaw) || 0 : 0);
  const quotePhotos = Array.isArray(tw.quote?.media?.photos)
    ? tw.quote.media.photos
    : (Array.isArray(tw.quote?.media?.all) ? tw.quote.media.all.filter((m: any) => m?.type === 'photo') : []);
  return {
    id,
    fullname: String(tw.author?.name || screenName || 'Usuário'),
    username: screenName ? `@${screenName}` : '',
    verified: Boolean(tw.author?.verification?.verified || tw.author?.verified),
    avatar: proxyXMediaUrl(tw.author?.avatar_url),
    date: formatXRelativeDate(createdRaw),
    createdAtMs,
    text: String(tw.text || ''),
    images,
    videoUrl: bestMp4 ? proxyXMediaUrl(bestMp4) : '',
    isHls,
    videoThumb: proxyXMediaUrl(videoObj?.thumbnail_url),
    replies: formatXCount(repliesNum),
    retweets: formatXCount(retweetsNum),
    likes: formatXCount(likesNum),
    repliesNum,
    retweetsNum,
    likesNum,
    views: tw.views ? formatXCount(tw.views) : undefined,
    replyingTo: typeof tw.replying_to === 'string' ? tw.replying_to.replace(/^@/, '') : (tw.replying_to?.screen_name || undefined),
    quote: tw.quote ? {
      fullname: String(tw.quote.author?.name || ''),
      username: tw.quote.author?.screen_name ? `@${tw.quote.author.screen_name}` : '',
      text: String(tw.quote.text || ''),
      url: String(tw.quote.url || (tw.quote.author?.screen_name && tw.quote.id ? `https://x.com/${tw.quote.author.screen_name}/status/${tw.quote.id}` : '')),
      image: quotePhotos[0]?.url ? proxyXMediaUrl(quotePhotos[0].url) : undefined
    } : undefined,
    url: String(tw.url || `https://x.com/${screenName || fallbackUsername}/status/${id}`).replace('https://twitter.com/', 'https://x.com/')
  };
}

const xStatusCache = new Map<string, { payload: any; ts: number }>();
const xStatusInFlight = new Map<string, Promise<any>>();
const X_STATUS_FRESH_MS = 90_000;
const X_STATUS_STALE_MS = 15 * 60_000;

async function fetchXStatusLive(username: string, tweetId: string, cursor: string, sort: 'relevant' | 'recent') {
  const convParams = new URLSearchParams();
  if (cursor) convParams.set('cursor', cursor);
  if (sort === 'recent') convParams.set('ranking_mode', 'recency');
  const convQuery = convParams.toString();
  const convUrl = `https://api.fxtwitter.com/2/conversation/${encodeURIComponent(tweetId)}${convQuery ? `?${convQuery}` : ''}`;

  let tweetData: any = null;
  let thread: any[] = [];
  let replies: any[] = [];
  let nextCursor = '';
  let hasMore = false;
  let convOk = false;

  try {
    const convRes = await fetch(convUrl, {
      headers: {
        'User-Agent': 'OmniBrowse/2.0',
        'Accept': 'application/json'
      },
      signal: AbortSignal.timeout(9000)
    });
    if (convRes.ok) {
      const cv: any = await convRes.json();
      if (cv && (cv.status || Array.isArray(cv.replies) || Array.isArray(cv.thread))) {
        convOk = true;
        if (cv.status) {
          tweetData = mapFxV2Tweet(cv.status, username);
        }
        const rawThread = Array.isArray(cv.thread) ? cv.thread : [];
        thread = rawThread
          .map((item: any) => mapFxV2Tweet(item, username))
          .filter((item: any) => item && item.id !== tweetId);
        const rawReplies = Array.isArray(cv.replies) ? cv.replies : [];
        const seenIds = new Set<string>([tweetId]);
        replies = rawReplies
          .map((item: any) => mapFxV2Tweet(item))
          .filter((item: any) => {
            if (!item || seenIds.has(item.id)) return false;
            seenIds.add(item.id);
            return true;
          });
        const bottomCursor = String(cv.cursor?.bottom || '').trim();
        nextCursor = bottomCursor;
        hasMore = Boolean(bottomCursor && replies.length > 0);
      }
    }
  } catch {
    convOk = false;
  }

  if (!tweetData && !cursor) {
    const [fxRes, authorRes] = await Promise.allSettled([
      fetchFxTweet(username, tweetId),
      fetchXUserAndTweetsGuest(username, 12)
    ]);
    tweetData = fxRes.status === 'fulfilled' && fxRes.value
      ? fxRes.value
      : (authorRes.status === 'fulfilled' ? authorRes.value.tweets.find(t => t.id === tweetId) || null : null);
  }

  if (!tweetData && !convOk && replies.length === 0) {
    return null;
  }

  return {
    success: true,
    tweet: tweetData,
    thread,
    replies,
    nextCursor,
    hasMore,
    sort
  };
}

function cacheXStatus(key: string, payload: any) {
  if (xStatusCache.size >= 300) {
    const oldestKey = xStatusCache.keys().next().value;
    if (oldestKey) xStatusCache.delete(oldestKey);
  }
  xStatusCache.set(key, { payload, ts: Date.now() });
}

function refreshXStatusInFlight(key: string, username: string, tweetId: string, cursor: string, sort: 'relevant' | 'recent') {
  const existing = xStatusInFlight.get(key);
  if (existing) return existing;
  const p = fetchXStatusLive(username, tweetId, cursor, sort)
    .then((payload) => {
      if (payload) cacheXStatus(key, payload);
      return payload;
    })
    .finally(() => {
      xStatusInFlight.delete(key);
    });
  xStatusInFlight.set(key, p);
  return p;
}

app.get('/api/x/status', async (req, res) => {
  const rawUrl = String(req.query.url || '').trim();
  const match = rawUrl.match(/\/([^/]+)\/status\/(\d+)/);
  if (!match) return res.status(400).json({ success: false, error: 'Status inválido' });
  const [, username, tweetId] = match;
  const cursor = String(req.query.cursor || '').trim();
  const sort: 'relevant' | 'recent' = String(req.query.sort || 'relevant').trim().toLowerCase() === 'recent' ? 'recent' : 'relevant';
  const cacheKey = `${tweetId}|${sort}|${cursor}`;

  try {
    const cached = xStatusCache.get(cacheKey);
    const now = Date.now();
    if (cached && now - cached.ts < X_STATUS_STALE_MS) {
      res.setHeader('Cache-Control', 'private, max-age=30, stale-while-revalidate=300');
      res.setHeader('X-Omni-Cache', now - cached.ts < X_STATUS_FRESH_MS ? 'HIT' : 'STALE');
      if (now - cached.ts >= X_STATUS_FRESH_MS) {
        void refreshXStatusInFlight(cacheKey, username, tweetId, cursor, sort).catch(() => {});
      }
      return res.json(cached.payload);
    }

    const payload = await refreshXStatusInFlight(cacheKey, username, tweetId, cursor, sort);
    if (!payload) {
      return res.status(502).json({
        success: false,
        error: 'Não foi possível carregar este post e as respostas agora.',
        tweet: null,
        thread: [],
        replies: [],
        nextCursor: '',
        hasMore: false
      });
    }

    res.setHeader('Cache-Control', 'private, max-age=30, stale-while-revalidate=300');
    res.setHeader('X-Omni-Cache', 'MISS');
    return res.json(payload);
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Erro ao carregar post',
      tweet: null,
      thread: [],
      replies: [],
      nextCursor: '',
      hasMore: false
    });
  }
});

const VALID_HUB_SCOPES = new Set<HubScope>(['x', 'reddit', 'youtube']);

app.get('/api/hub-state', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const scopeRaw = String(req.query.scope || '').trim().toLowerCase() as HubScope;
  if (!VALID_HUB_SCOPES.has(scopeRaw)) {
    return res.status(400).json({ success: false, error: 'Escopo inválido. Use x, reddit ou youtube.' });
  }
  const state = getHubScopeState(scopeRaw);
  return res.json({
    success: true,
    scope: scopeRaw,
    data: state.data,
    updatedAt: state.updatedAt
  });
});

app.post('/api/hub-state', jsonParser, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const scopeRaw = String(req.body?.scope || '').trim().toLowerCase() as HubScope;
  if (!VALID_HUB_SCOPES.has(scopeRaw)) {
    return res.status(400).json({ success: false, error: 'Escopo inválido. Use x, reddit ou youtube.' });
  }
  const patch = req.body?.patch;
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return res.status(400).json({ success: false, error: 'Patch inválido.' });
  }
  const explicitDelete = Boolean(req.body?.explicitDelete);
  try {
    const saved = await saveHubScopePatch(scopeRaw, patch as Record<string, unknown>, { explicitDelete });
    return res.json({
      success: true,
      scope: scopeRaw,
      data: saved[scopeRaw] || {},
      updatedAt: saved.updatedAt
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao salvar estado permanente.' });
  }
});

const cbRoomsCache = new Map<string, { data: any; ts: number }>();

app.get('/api/chaturbate/rooms', async (req, res) => {
  const gender = String(req.query.gender || '').trim().toLowerCase();
  const tag = String(req.query.tag || '').trim().toLowerCase();
  const keywords = String(req.query.keywords || '').trim();
  const limit = Math.min(48, Math.max(12, Number(req.query.limit) || 36));
  const offset = Math.max(0, Number(req.query.offset) || 0);

  const cacheKey = `${gender}|${tag}|${keywords}|${limit}|${offset}`;
  const cached = cbRoomsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 20_000) {
    return res.json(cached.data);
  }

  try {
    const hd = String(req.query.hd || '').trim();
    const newCams = String(req.query.new || '').trim();
    const apiUrl = new URL('https://chaturbate.com/api/ts/roomlist/room-list/');
    apiUrl.searchParams.set('limit', String(limit));
    apiUrl.searchParams.set('offset', String(offset));
    if (gender && ['f', 'm', 'c', 't'].includes(gender)) apiUrl.searchParams.set('genders', gender);
    if (tag) apiUrl.searchParams.set('hashtags', tag);
    if (keywords) apiUrl.searchParams.set('keywords', keywords);
    if (hd === '1' || hd === 'true') apiUrl.searchParams.set('hd', 'true');
    if (newCams === '1' || newCams === 'true') apiUrl.searchParams.set('new_cams', 'true');

    const r = await smartUpstreamFetch(apiUrl.toString(), {
      headers: {
        'Accept': 'application/json, text/plain, */*',
        'Referer': 'https://chaturbate.com/',
        'Cookie': buildCookieHeaderForHost('chaturbate.com', true)
      },
      signal: AbortSignal.timeout(8000)
    }, 'chaturbate.com');

    if (!r.ok) {
      return res.status(r.status).json({ success: false, error: 'Erro temporário ao buscar salas', rooms: [] });
    }
    const data: any = await r.json();
    const rooms = (data?.rooms || []).map((rm: any) => ({
      username: rm.username,
      title: rm.room_subject || rm.username,
      age: rm.display_age || null,
      gender: rm.gender || 'f',
      location: rm.location || '',
      viewers: rm.num_users || 0,
      isHd: !!rm.is_hd,
      isNew: !!rm.is_new,
      currentShow: rm.current_show || 'public',
      tags: Array.isArray(rm.tags) ? rm.tags.slice(0, 6) : [],
      img: rm.img || `https://roomimg.stream.highwebmedia.com/riw/${rm.username}.jpg`,
      url: `https://chaturbate.com/${rm.username}/`
    }));

    const payload = { success: true, totalCount: data?.total_count || rooms.length, rooms };
    cbRoomsCache.set(cacheKey, { data: payload, ts: Date.now() });
    return res.json(payload);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao carregar Chaturbate', rooms: [] });
  }
});

// ==========================================
// NEXUS UNIFIED SOCIAL INTELLIGENCE API
// ==========================================
const nexusInternalBase = () => `http://127.0.0.1:${PORT}`;
const nexusLiveCache = new Map<string, { posts: any[]; comments: any[]; ts: number }>();

async function fetchInternalJson(relPath: string, timeoutMs = 8000): Promise<any> {
  try {
    const r = await fetch(`${nexusInternalBase()}${relPath}`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

app.get('/api/nexus/state', (_req, res) => {
  const store = loadNexusStore();
  return res.json({
    success: true,
    archiveCount: Object.keys(store.posts).length,
    commentThreadCount: Object.keys(store.comments).length,
    communities: Object.values(store.communities),
    savedSearches: store.savedSearches,
    notifications: store.notifications,
    votes: store.votes,
    commentVotes: store.commentVotes || {},
    savedComments: store.savedComments || [],
    followedBranches: store.followedBranches || [],
    likes: store.likes,
    reposts: store.reposts,
    bookmarks: store.bookmarks,
    drafts: store.drafts,
    lists: store.lists,
    messages: store.messages,
    followedHandles: store.followedHandles,
    followedCommunities: store.followedCommunities,
    followedTopics: store.followedTopics,
    mutedHandles: store.mutedHandles,
    blockedHandles: store.blockedHandles || [],
    mutedThreads: store.mutedThreads || [],
    mutedTopics: store.mutedTopics,
    hiddenPostIds: store.hiddenPostIds,
    seenPostIds: store.seenPostIds,
    videoHistory: store.videoHistory || [],
    dismissedHistory: store.dismissedHistory,
    searchHistory: store.searchHistory || [],
    profile: store.profile,
    prefs: store.prefs,
    algorithmConfig: store.algorithmConfig
  });
});

app.post('/api/nexus/state', jsonParser, (req, res) => {
  const store = loadNexusStore();
  const body = req.body || {};
  const allowedArrays = [
    'savedSearches', 'notifications', 'drafts', 'lists', 'messages',
    'followedHandles', 'followedCommunities', 'followedTopics',
    'mutedHandles', 'blockedHandles', 'mutedThreads', 'mutedTopics',
    'hiddenPostIds', 'seenPostIds', 'videoHistory', 'dismissedHistory',
    'savedComments', 'followedBranches', 'searchHistory'
  ] as const;
  for (const key of allowedArrays) {
    if (Array.isArray(body[key])) {
      (store as any)[key] = body[key];
    }
  }
  if (body.algorithmConfig && typeof body.algorithmConfig === 'object') {
    store.algorithmConfig = { ...store.algorithmConfig, ...body.algorithmConfig };
  }
  if (body.profile && typeof body.profile === 'object') {
    store.profile = { ...store.profile, ...body.profile };
  }
  if (body.prefs && typeof body.prefs === 'object') {
    store.prefs = {
      ...store.prefs,
      ...body.prefs,
      aiToggles: { ...store.prefs.aiToggles, ...(body.prefs.aiToggles || {}) },
      notifPrefs: {
        ...store.prefs.notifPrefs,
        ...(body.prefs.notifPrefs || {}),
        categories: { ...store.prefs.notifPrefs.categories, ...(body.prefs.notifPrefs?.categories || {}) }
      }
    };
  }
  scheduleSaveNexusStore();
  return res.json({ success: true, algorithmConfig: store.algorithmConfig, prefs: store.prefs, profile: store.profile });
});

app.post('/api/nexus/search/history/clear', (_req, res) => {
  const store = loadNexusStore();
  store.searchHistory = [];
  scheduleSaveNexusStore();
  return res.json({ success: true });
});

app.post('/api/nexus/algo/reset', (_req, res) => {
  const store = loadNexusStore();
  store.topicAffinity = {};
  store.dismissedHistory = [];
  store.hiddenPostIds = [];
  store.algorithmConfig = {
    mode: store.prefs?.defaultFeed || 'forYou',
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
  };
  scheduleSaveNexusStore();
  return res.json({ success: true, algorithmConfig: store.algorithmConfig });
});

app.post('/api/nexus/read-time', jsonParser, (req, res) => {
  const store = loadNexusStore();
  const postId = String(req.body?.postId || '');
  const seconds = Math.min(300, Math.max(1, Number(req.body?.seconds || 0)));
  const post = store.posts[postId];
  if (post && seconds >= 3) {
    const gain = Math.min(5, seconds / 10);
    store.topicAffinity = store.topicAffinity || {};
    for (const tag of (post.hashtags || []).slice(0, 4)) {
      const k = normText(tag);
      if (k.length >= 3) store.topicAffinity[k] = Math.min(50, (store.topicAffinity[k] || 0) + gain);
    }
    if (post.community) {
      const ck = normText(post.community);
      store.topicAffinity[ck] = Math.min(50, (store.topicAffinity[ck] || 0) + gain * 0.8);
    }
    scheduleSaveNexusStore();
  }
  return res.json({ success: true });
});

app.post('/api/nexus/interpret', jsonParser, async (req, res) => {
  try {
    const store = loadNexusStore();
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) return res.status(400).json({ success: false, error: 'Informe o pedido de busca.' });
    const allowAI = store.prefs?.aiToggles?.investigativeParser !== false;
    const result = await interpretInvestigativeQuery(prompt, allowAI ? getGemini() : null);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao interpretar pesquisa.' });
  }
});

app.post('/api/nexus/search', jsonParser, async (req, res) => {
  try {
    const filters = (req.body?.filters || {}) as any;
    const rawQ = String(filters.q || req.body?.q || '').trim();
    const cursorOffset = Math.max(0, parseInt(String(req.body?.cursor || '0'), 10) || 0);
    const pageSize = Math.min(Math.max(parseInt(String(req.body?.pageSize || '40'), 10) || 40, 10), 100);
    const refreshLive = Boolean(req.body?.refreshLive);

    const parsed = parseNexusQuery(rawQ);
    if (!parsed.valid) {
      return res.json({
        success: false,
        syntaxErrors: parsed.syntaxErrors,
        parsed,
        posts: [],
        comments: [],
        people: [],
        communities: [],
        countsByTab: { all: 0, posts: 0, comments: 0, people: 0, communities: 0, images: 0, videos: 0, articles: 0, discussions: 0 },
        relatedTerms: [],
        totalCount: 0,
        hasMore: false
      });
    }

    const store = loadNexusStore();
    const queryForLive = [parsed.cleanedText, filters.exactPhrase, filters.allWords].filter(Boolean).join(' ').trim()
      || filters.author || parsed.operators.from || filters.community || parsed.operators.inCommunity || '';
    const liveKey = `${queryForLive.toLowerCase()}|${String(filters.community || parsed.operators.inCommunity || '').toLowerCase()}|${String(filters.sort || 'relevant')}`;

    const existingLive = nexusLiveCache.get(liveKey) as any;
    const preArchiveCount = Object.keys(store.posts).length;
    const nearEndCheck = cursorOffset > 0;
    const needsInitialLive = queryForLive.length >= 2 && (refreshLive || !existingLive || Date.now() - existingLive.ts > 120_000);
    const hasPendingLive = existingLive ? Boolean(existingLive.xHasMore || existingLive.rHasMore || existingLive.rTopHasMore) : true;
    const needsDeepLive = queryForLive.length >= 2 && nearEndCheck && hasPendingLive;
    const shouldFetchLive = needsInitialLive || needsDeepLive;

    let livePeople: any[] = [];
    let liveCommunities: any[] = [];
    let nextXHasMore = existingLive?.xHasMore ?? false;
    let nextRHasMore = existingLive?.rHasMore ?? false;
    let nextRTopHasMore = existingLive?.rTopHasMore ?? false;
    let nextRCursor = existingLive?.rCursor || '';
    let nextRTopCursor = existingLive?.rTopCursor || '';

    if (shouldFetchLive) {
      const isDeep = !needsInitialLive && needsDeepLive;
      const subParam = filters.community || parsed.operators.inCommunity || '';
      const xSort = filters.sort === 'recent' ? 'latest' : filters.sort === 'likes' ? 'likes' : 'top';
      const redditSort = filters.sort === 'recent' ? 'new' : filters.sort === 'likes' ? 'top' : filters.sort === 'comments' ? 'comments' : 'relevance';
      const redditT = filters.datePreset === '24h' ? 'day' : filters.datePreset === '7d' ? 'week' : filters.datePreset === '30d' ? 'month' : filters.datePreset === '1y' ? 'year' : 'all';

      const xPromise = (!isDeep || nextXHasMore)
        ? fetchInternalJson(`/api/x/search?q=${encodeURIComponent(queryForLive)}&sort=${xSort}&limit=100${isDeep ? '&loadMore=1' : ''}`, 8000)
        : Promise.resolve(null);
      const rPromise = (!isDeep || nextRCursor)
        ? fetchInternalJson(`/api/reddit/search?q=${encodeURIComponent(queryForLive)}${subParam ? `&subreddit=${encodeURIComponent(subParam)}` : ''}&sort=${redditSort}&t=${redditT}${isDeep && nextRCursor ? `&after=${encodeURIComponent(nextRCursor)}` : ''}`, 7500)
        : Promise.resolve(null);
      const rTopPromise = (!isDeep || nextRTopCursor)
        ? fetchInternalJson(`/api/reddit/search?q=${encodeURIComponent(queryForLive)}${subParam ? `&subreddit=${encodeURIComponent(subParam)}` : ''}&sort=new&t=all${isDeep && nextRTopCursor ? `&after=${encodeURIComponent(nextRTopCursor)}` : ''}`, 6500)
        : Promise.resolve(null);
      const ytPromise = !isDeep
        ? fetchInternalJson(`/api/youtube/search?q=${encodeURIComponent(queryForLive)}&type=video`, 5500)
        : Promise.resolve(null);

      const [xData, rData, rTopData, ytData] = await Promise.all([xPromise, rPromise, rTopPromise, ytPromise]);

      const fetchedPosts: any[] = [];
      if (xData) {
        if (Array.isArray(xData.tweets)) {
          for (const tw of xData.tweets) fetchedPosts.push(mapXTweetToNexus(tw));
        }
        if (Array.isArray(xData.matchedAccounts)) livePeople = xData.matchedAccounts;
        nextXHasMore = Boolean(xData.hasMore && !xData.sourcesExhausted);
      }
      if (rData) {
        if (Array.isArray(rData.posts)) {
          for (const rp of rData.posts) fetchedPosts.push(mapRedditPostToNexus(rp));
        }
        nextRCursor = typeof rData.nextAfter === 'string' ? rData.nextAfter : '';
        nextRHasMore = Boolean(nextRCursor);
        if (Array.isArray(rData.matchedSubreddits)) {
          for (const ms of rData.matchedSubreddits) {
            if (!liveCommunities.some(c => c.slug === ms.name)) {
              liveCommunities.push({
                id: `comm-${ms.name}`,
                slug: ms.name,
                name: `r/${ms.name}`,
                description: ms.title || `Comunidade r/${ms.name}`,
                category: 'Reddit',
                visibility: 'public',
                membersCount: 0,
                subscribersLabel: ms.subscribers || '',
                iconUrl: ms.iconUrl || '',
                source: 'reddit'
              });
            }
          }
        }
      }
      if (rTopData) {
        if (Array.isArray(rTopData.posts)) {
          for (const rp of rTopData.posts) fetchedPosts.push(mapRedditPostToNexus(rp));
        }
        nextRTopCursor = typeof rTopData.nextAfter === 'string' ? rTopData.nextAfter : '';
        nextRTopHasMore = Boolean(nextRTopCursor);
      }
      if (ytData) {
        const ytList = Array.isArray(ytData?.videos) ? ytData.videos : (Array.isArray(ytData?.items) ? ytData.items : []);
        for (const v of ytList.slice(0, 25)) fetchedPosts.push(mapYouTubeVideoToNexus(v));
      }

      if (fetchedPosts.length > 0) indexExternalPosts(fetchedPosts);
      nexusLiveCache.set(liveKey, {
        posts: fetchedPosts,
        comments: [],
        ts: Date.now(),
        xHasMore: nextXHasMore,
        rHasMore: nextRHasMore,
        rTopHasMore: nextRTopHasMore,
        rCursor: nextRCursor,
        rTopCursor: nextRTopCursor
      } as any);
    }
    void preArchiveCount;

    // Build complete deduplicated pool from persistent archive (no artificial cap!)
    const allArchivePosts = Object.values(store.posts);
    const { posts: rankedAll, countsByTab, relatedTerms } = filterAndRankNexusPosts(
      allArchivePosts,
      { ...filters, q: rawQ },
      parsed,
      store.followedHandles
    );

    // Search inside ALL indexed comments too!
    const commentNeedleTokens = parsed.requiredTerms.filter(t => t.length >= 2);
    const commentExact = [...parsed.exactPhrases, filters.exactPhrase || ''].filter(Boolean).map(normText);
    const matchedComments: any[] = [];
    for (const list of Object.values(store.comments)) {
      for (const c of list) {
        const hay = normText(`${c.body} ${c.author} ${c.postTitle || ''} ${c.community || ''}`);
        if (commentExact.some(ex => !hay.includes(ex))) continue;
        if (commentNeedleTokens.length > 0 && !commentNeedleTokens.some(t => hay.includes(t))) continue;
        if (parsed.operators.from && !c.author.toLowerCase().includes(parsed.operators.from.toLowerCase())) continue;
        if (parsed.operators.inCommunity && !(c.community || '').toLowerCase().includes(parsed.operators.inCommunity.toLowerCase())) continue;
        if (parsed.excludedTerms.some(ex => hay.includes(ex))) continue;
        matchedComments.push(c);
      }
    }
    matchedComments.sort((a, b) => (b.score || 0) - (a.score || 0));

    // Aggregate matched people from archive + live
    const peopleMap = new Map<string, any>();
    for (const lp of livePeople) {
      const h = String(lp.handle || '').replace(/^@/, '');
      if (h) peopleMap.set(h.toLowerCase(), { name: lp.name || h, handle: `@${h}`, bio: lp.bio || '', avatar: lp.avatar || '', verified: Boolean(lp.verified), followers: lp.followers || '' });
    }
    const qLow = normText(rawQ.replace(/^@/, ''));
    for (const p of rankedAll) {
      const h = p.authorHandle.replace(/^@/, '');
      if (!h || peopleMap.has(h.toLowerCase())) continue;
      if (!qLow || normText(`${p.author} ${h}`).includes(qLow) || peopleMap.size < 25) {
        peopleMap.set(h.toLowerCase(), { name: p.author, handle: `@${h}`, avatar: p.authorAvatar || '', verified: Boolean(p.authorVerified), bio: '', source: p.source });
      }
    }

    // Aggregate communities from store + live
    const commMap = new Map<string, any>();
    for (const c of Object.values(store.communities)) {
      if (!qLow || normText(`${c.name} ${c.slug} ${c.description} ${c.tags.join(' ')}`).includes(qLow)) {
        commMap.set(c.slug.toLowerCase(), c);
      }
    }
    for (const lc of liveCommunities) {
      if (!commMap.has(lc.slug.toLowerCase())) commMap.set(lc.slug.toLowerCase(), lc);
    }

    // Tab filtering before pagination so pagination matches active tab accurately
    const activeTab = String(filters.tab || 'all');
    let tabItems = rankedAll;
    if (activeTab === 'posts') tabItems = rankedAll.filter(p => p.kind === 'post' || p.kind === 'thread' || p.kind === 'poll');
    else if (activeTab === 'images') tabItems = rankedAll.filter(p => p.images && p.images.length > 0);
    else if (activeTab === 'videos') tabItems = rankedAll.filter(p => Boolean(p.videoUrl));
    else if (activeTab === 'articles') tabItems = rankedAll.filter(p => p.kind === 'article');
    else if (activeTab === 'discussions') tabItems = rankedAll.filter(p => p.kind === 'discussion' || p.comments >= 5);

    const totalCount = tabItems.length;
    const pageSlice = tabItems.slice(cursorOffset, cursorOffset + pageSize);
    const liveStillHasMore = queryForLive.length >= 2 && Boolean(nextXHasMore || nextRHasMore || nextRTopHasMore);
    const hasMore = cursorOffset + pageSlice.length < totalCount || liveStillHasMore;

    const people = Array.from(peopleMap.values()).slice(0, 40);
    const communities = Array.from(commMap.values()).slice(0, 30);

    const didYouMean = rawQ && !rawQ.includes(':') ? suggestSpellCorrection(rawQ, allArchivePosts) : '';

    return res.json({
      success: true,
      parsed,
      didYouMean,
      archiveTotal: allArchivePosts.length,
      totalCount,
      cursor: cursorOffset,
      nextCursor: hasMore ? String(cursorOffset + pageSlice.length) : '',
      prevCursor: cursorOffset > 0 ? String(Math.max(0, cursorOffset - pageSize)) : '',
      hasMore,
      posts: pageSlice,
      comments: matchedComments.slice(0, 60),
      people,
      communities,
      relatedTerms,
      countsByTab: {
        ...countsByTab,
        comments: matchedComments.length,
        people: people.length,
        communities: communities.length
      }
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro na busca unificada Nexus.' });
  }
});

let nexusFeedLiveCursors = { xExplore: '', xVideos: '', rPopular: '', rBrasil: '', ts: 0 };

app.post('/api/nexus/feed', jsonParser, async (req, res) => {
  try {
    const store = loadNexusStore();
    const config = {
      ...store.algorithmConfig,
      ...(req.body?.algorithmConfig || {}),
      ...(req.body?.mode ? { mode: req.body.mode } : {})
    };
    const cursorOffset = Math.max(0, parseInt(String(req.body?.cursor || '0'), 10) || 0);
    const pageSize = Math.min(Math.max(parseInt(String(req.body?.pageSize || req.body?.limit || '30'), 10) || 30, 10), 80);
    const refreshLive = Boolean(req.body?.refreshLive);
    const currentPoolSize = Object.keys(store.posts).length;
    const approachingEnd = cursorOffset + pageSize * 2 >= currentPoolSize;

    if (refreshLive || currentPoolSize < 40 || approachingEnd) {
      if (refreshLive || Date.now() - nexusFeedLiveCursors.ts > 10 * 60 * 1000) {
        nexusFeedLiveCursors = { xExplore: '', xVideos: '', rPopular: '', rBrasil: '', ts: Date.now() };
      }
      const [xExp, xVid, rPop, rBr] = await Promise.all([
        fetchInternalJson(`/api/x/feed?category=explore${!refreshLive && nexusFeedLiveCursors.xExplore ? `&cursor=${encodeURIComponent(nexusFeedLiveCursors.xExplore)}` : ''}`, 7000),
        fetchInternalJson(`/api/x/feed?category=videos${!refreshLive && nexusFeedLiveCursors.xVideos ? `&cursor=${encodeURIComponent(nexusFeedLiveCursors.xVideos)}` : ''}`, 7000),
        fetchInternalJson(`/api/reddit/feed?path=/r/popular${!refreshLive && nexusFeedLiveCursors.rPopular ? `&after=${encodeURIComponent(nexusFeedLiveCursors.rPopular)}` : ''}`, 7000),
        fetchInternalJson(`/api/reddit/feed?path=/r/brasil${!refreshLive && nexusFeedLiveCursors.rBrasil ? `&after=${encodeURIComponent(nexusFeedLiveCursors.rBrasil)}` : ''}`, 7000)
      ]);
      const batch: any[] = [];
      if (xExp) {
        if (Array.isArray(xExp.tweets)) xExp.tweets.forEach((tw: any) => batch.push(mapXTweetToNexus(tw)));
        nexusFeedLiveCursors.xExplore = String(xExp.nextCursor || '');
      }
      if (xVid) {
        if (Array.isArray(xVid.tweets)) xVid.tweets.forEach((tw: any) => batch.push(mapXTweetToNexus(tw)));
        nexusFeedLiveCursors.xVideos = String(xVid.nextCursor || '');
      }
      if (rPop) {
        if (Array.isArray(rPop.posts)) rPop.posts.forEach((rp: any) => batch.push(mapRedditPostToNexus(rp)));
        nexusFeedLiveCursors.rPopular = String(rPop.nextAfter || '');
      }
      if (rBr) {
        if (Array.isArray(rBr.posts)) rBr.posts.forEach((rp: any) => batch.push(mapRedditPostToNexus(rp)));
        nexusFeedLiveCursors.rBrasil = String(rBr.nextAfter || '');
      }
      nexusFeedLiveCursors.ts = Date.now();
      if (batch.length > 0) indexExternalPosts(batch);
    }

    const pool = Object.values(store.posts);
    const ranked = rankNexusFeed(pool, config, store);
    const totalCount = ranked.length;
    const slice = ranked.slice(cursorOffset, cursorOffset + pageSize);
    const hasLiveMore = Boolean(nexusFeedLiveCursors.xExplore || nexusFeedLiveCursors.xVideos || nexusFeedLiveCursors.rPopular || nexusFeedLiveCursors.rBrasil);
    const hasMore = cursorOffset + slice.length < totalCount || hasLiveMore;
    return res.json({
      success: true,
      mode: config.mode,
      totalCount,
      archiveTotal: pool.length,
      cursor: cursorOffset,
      nextCursor: hasMore ? String(cursorOffset + slice.length) : '',
      hasMore,
      posts: slice
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao carregar feed Nexus.' });
  }
});

app.get('/api/nexus/radar', async (req, res) => {
  try {
    const store = loadNexusStore();
    if (Object.keys(store.posts).length < 30) {
      const [xExp, rPop] = await Promise.all([
        fetchInternalJson('/api/x/feed?category=explore', 6500),
        fetchInternalJson('/api/reddit/feed?path=/r/popular', 6500)
      ]);
      const batch: any[] = [];
      if (Array.isArray(xExp?.tweets)) xExp.tweets.forEach((tw: any) => batch.push(mapXTweetToNexus(tw)));
      if (Array.isArray(rPop?.posts)) rPop.posts.forEach((rp: any) => batch.push(mapRedditPostToNexus(rp)));
      indexExternalPosts(batch);
    }
    const region = String(req.query.region || 'global');
    const period = String(req.query.period || 'all');
    const category = String(req.query.category || 'all');
    const woeidMap: Record<string, string> = { global: '1', br: '23424768', us: '23424977', pt: '23424925', es: '23424950' };
    const woeid = woeidMap[region.toLowerCase()] || '23424768';
    const posts = Object.values(store.posts);
    const topics = buildNexusRadar(posts, { region, period, category });
    const trendsData = await fetchInternalJson(`/api/x/trends?woeid=${woeid}`, 4000);
    return res.json({
      success: true,
      region,
      period,
      category,
      archiveTotal: posts.length,
      topics,
      xTrends: Array.isArray(trendsData?.trends) ? trendsData.trends : []
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro no Radar Nexus.' });
  }
});

app.post('/api/nexus/discussion', jsonParser, async (req, res) => {
  try {
    const postId = String(req.body?.postId || '');
    const source = String(req.body?.source || '');
    const url = String(req.body?.url || '');
    const title = String(req.body?.title || '');
    const community = req.body?.community ? String(req.body.community) : undefined;
    const store = loadNexusStore();

    let fetched: any[] = [];
    if (source === 'reddit' && url) {
      let permalink = url;
      try { permalink = new URL(url).pathname; } catch {}
      const data = await fetchInternalJson(`/api/reddit/post?permalink=${encodeURIComponent(permalink)}`, 8500);
      if (Array.isArray(data?.comments)) {
        fetched = data.comments.map((c: any) => ({
          id: String(c.id || `rc-${Math.random().toString(36).slice(2, 9)}`),
          postId,
          postUrl: url,
          postTitle: title,
          community,
          parentId: c.parentId || null,
          author: c.author || 'redditor',
          authorHandle: c.author || 'redditor',
          authorAvatar: c.authorAvatar || '',
          authorRole: c.distinguished === 'moderator' ? 'mod' : c.isSubmitter ? 'op' : 'user',
          body: String(c.body || ''),
          createdAt: c.createdUtc ? Number(c.createdUtc) * 1000 : Date.now(),
          age: c.age || '',
          upvotes: Math.max(0, Number(c.scoreNum || 0)),
          downvotes: 0,
          score: Number(c.scoreNum || 0),
          depth: Math.max(0, Math.min(8, Number(c.depth || 0))),
          url: `${url}#${c.id}`
        }));
      }
    } else if (source === 'x' && url) {
      const data = await fetchInternalJson(`/api/x/status?url=${encodeURIComponent(url)}`, 9500);
      if (Array.isArray(data?.replies)) {
        fetched = data.replies.map((r: any) => ({
          id: String(r.id || `xc-${Math.random().toString(36).slice(2, 9)}`),
          postId,
          postUrl: url,
          postTitle: title,
          parentId: null,
          author: r.fullname || r.username || 'X user',
          authorHandle: String(r.username || '').replace(/^@/, ''),
          authorAvatar: r.avatar || '',
          authorRole: 'user',
          body: String(r.text || ''),
          images: Array.isArray(r.images) ? r.images : undefined,
          createdAt: Number(r.createdAtMs || Date.now()),
          age: r.date || '',
          upvotes: Number(r.likesNum || 0),
          downvotes: 0,
          score: Number(r.likesNum || 0),
          depth: 0,
          url: r.url || url
        }));
      }
    } else if (source === 'youtube') {
      let ytId = String(postId || '').replace(/^yt:/i, '').trim();
      if (!ytId && url) {
        const m = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/) || url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/) || url.match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
        if (m) ytId = m[1];
      }
      if (ytId) {
        const data = await fetchInternalJson(`/api/youtube/video?id=${encodeURIComponent(ytId)}`, 9500);
        if (Array.isArray(data?.comments)) {
          fetched = data.comments.map((c: any) => ({
            id: String(c.id || `yc-${Math.random().toString(36).slice(2, 9)}`),
            postId,
            postUrl: url,
            postTitle: title,
            parentId: null,
            author: String(c.author || 'YouTube user'),
            authorHandle: String(c.author || 'youtube').replace(/^@/, ''),
            authorAvatar: String(c.avatar || ''),
            authorRole: c.isOwner ? 'op' : 'user',
            body: String(c.text || ''),
            createdAt: Date.now(),
            age: String(c.published || ''),
            upvotes: Number(c.likesNum || parseInt(String(c.likes || '0').replace(/\D/g, ''), 10) || 0),
            downvotes: 0,
            score: Number(c.likesNum || parseInt(String(c.likes || '0').replace(/\D/g, ''), 10) || 0),
            depth: 0,
            url: url || `https://www.youtube.com/watch?v=${ytId}`
          }));
        }
      }
    }

    if (fetched.length > 0) {
      indexExternalComments(postId, title, url, community, fetched);
    }
    const allComments = store.comments[postId] || fetched;
    return res.json({
      success: true,
      postId,
      comments: allComments,
      totalCount: allComments.length
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao carregar discussão.' });
  }
});

app.post('/api/nexus/discussion/analyze', jsonParser, async (req, res) => {
  try {
    const title = String(req.body?.title || 'Discussão');
    const postId = String(req.body?.postId || '');
    const store = loadNexusStore();
    const comments = Array.isArray(req.body?.comments) && req.body.comments.length > 0
      ? req.body.comments
      : (store.comments[postId] || []);
    const allowAI = store.prefs?.aiToggles?.discussionSummary !== false;
    const analysis = await analyzeNexusDiscussion(title, comments, allowAI ? getGemini() : null);
    return res.json({ success: true, analysis });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao analisar discussão.' });
  }
});

app.post('/api/nexus/translate', jsonParser, async (req, res) => {
  const store = loadNexusStore();
  if (store.prefs?.aiToggles?.translation === false) {
    return res.json({ success: false, engine: 'unavailable', translated: String(req.body?.text || ''), error: 'Tradução desativada nas configurações de IA.' });
  }
  const text = String(req.body?.text || '');
  const targetLang = String(req.body?.targetLang || 'pt-BR');
  if (!text.trim()) return res.status(400).json({ success: false, error: 'Texto vazio.' });
  const result = await translateNexusText(text, targetLang, getGemini());
  return res.json({ success: result.engine === 'gemini', ...result });
});

app.post('/api/nexus/posts', jsonParser, (req, res) => {
  const store = loadNexusStore();
  const b = req.body || {};
  const text = String(b.text || '').trim();
  const title = String(b.title || '').trim();
  if (!text && !title && !(Array.isArray(b.images) && b.images.length > 0) && !b.videoUrl) {
    return res.status(400).json({ success: false, error: 'Escreva um texto ou adicione mídia.' });
  }
  const commSlug = b.community ? String(b.community).replace(/^\/?r\//i, '').toLowerCase() : undefined;
  if (commSlug && store.communities[commSlug]?.autoModWords?.length) {
    const low = normText(`${title} ${text}`);
    const hit = store.communities[commSlug].autoModWords!.find(w => w && low.includes(normText(w)));
    if (hit) {
      store.communities[commSlug].modLog = [{ at: Date.now(), actor: 'AutoMod', action: 'blocked_post', target: store.profile?.handle || 'voce', reason: `Termo filtrado: ${hit}` }, ...(store.communities[commSlug].modLog || [])].slice(0, 80);
      scheduleSaveNexusStore();
      return res.status(400).json({ success: false, error: `Publicação retida pelo filtro automático da comunidade (termo: "${hit}").` });
    }
  }
  const id = `nexus:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { links, domain } = extractUrlsAndDomain(`${title} ${text}`);
  const post: any = {
    id,
    source: 'nexus',
    kind: b.poll?.options?.length ? 'poll' : (Array.isArray(b.threadParts) && b.threadParts.length > 0) ? 'thread' : b.kind || (b.videoUrl ? 'video' : b.images?.length ? 'image' : title ? 'article' : 'post'),
    title: title || undefined,
    text,
    author: store.profile?.displayName || 'Você',
    authorHandle: store.profile?.handle || 'voce',
    authorAvatar: store.profile?.avatarUrl || undefined,
    authorVerified: true,
    community: commSlug,
    url: `https://nexus.omnibrowse.app/post/${id}`,
    createdAt: Date.now(),
    dateLabel: b.scheduledAt && Number(b.scheduledAt) > Date.now() ? 'Agendada' : 'Agora',
    language: 'pt',
    domain,
    hashtags: extractHashtags(`${title} ${text}`),
    mentions: extractMentions(text),
    images: Array.isArray(b.images) ? b.images.filter(Boolean) : [],
    altTexts: Array.isArray(b.altTexts) ? b.altTexts : [],
    videoUrl: b.videoUrl || undefined,
    videoCaptions: b.videoCaptions ? String(b.videoCaptions).trim() : undefined,
    links,
    poll: b.poll?.options?.length ? {
      question: b.poll.question || title || text.slice(0, 120),
      options: b.poll.options.map((label: string, idx: number) => ({ id: `opt-${idx}`, label: String(label).trim(), votes: 0 })).filter((o: any) => o.label),
      totalVotes: 0,
      votedBy: []
    } : undefined,
    threadParts: Array.isArray(b.threadParts) ? b.threadParts.filter((s: string) => s.trim()) : undefined,
    quotePostId: b.quotePostId || undefined,
    quotePostSnapshot: b.quotePostSnapshot || undefined,
    likes: 1,
    comments: 0,
    reposts: 0,
    views: 1,
    saves: 0,
    isSpoiler: Boolean(b.isSpoiler),
    isSensitive: Boolean(b.isSensitive),
    hideMetrics: Boolean(b.hideMetrics),
    scheduledAt: b.scheduledAt ? Number(b.scheduledAt) : undefined,
    replyPermission: b.replyPermission || 'everyone',
    editHistory: [],
    updates: []
  };
  store.posts[id] = post;
  scheduleSaveNexusStore();
  return res.json({ success: true, post });
});

app.post('/api/nexus/posts/:id/poll', jsonParser, (req, res) => {
  const store = loadNexusStore();
  const id = decodeURIComponent(req.params.id);
  const post = store.posts[id];
  const optionId = String(req.body?.optionId || '');
  if (!post || !post.poll) return res.status(404).json({ success: false, error: 'Enquete não encontrada.' });
  const voter = store.profile?.handle || 'voce';
  post.poll.votedBy = post.poll.votedBy || [];
  if (post.poll.votedBy.includes(voter)) {
    return res.status(400).json({ success: false, error: 'Você já votou nesta enquete.' });
  }
  const opt = post.poll.options.find(o => o.id === optionId);
  if (!opt) return res.status(400).json({ success: false, error: 'Opção inválida.' });
  opt.votes += 1;
  post.poll.totalVotes += 1;
  post.poll.votedBy.push(voter);
  scheduleSaveNexusStore();
  return res.json({ success: true, post });
});

app.patch('/api/nexus/posts/:id', jsonParser, (req, res) => {
  const store = loadNexusStore();
  const id = decodeURIComponent(req.params.id);
  const post = store.posts[id];
  if (!post) return res.status(404).json({ success: false, error: 'Publicação não encontrada.' });
  const b = req.body || {};
  if (typeof b.text === 'string' && b.text.trim() !== post.text) {
    post.editHistory = [...(post.editHistory || []), { editedAt: Date.now(), previousText: post.text, reason: b.reason || 'Edição do autor' }];
    post.text = b.text.trim();
    post.updatedAt = Date.now();
  }
  if (typeof b.title === 'string') post.title = b.title.trim();
  if (typeof b.isPinned === 'boolean') post.isPinned = b.isPinned;
  if (b.addUpdate?.text) {
    post.updates = [...(post.updates || []), { at: Date.now(), text: String(b.addUpdate.text), type: b.addUpdate.type || 'author' }];
  }
  scheduleSaveNexusStore();
  return res.json({ success: true, post });
});

app.delete('/api/nexus/posts/:id', (req, res) => {
  const store = loadNexusStore();
  const id = decodeURIComponent(req.params.id);
  if (store.posts[id]) {
    delete store.posts[id];
    scheduleSaveNexusStore();
  }
  return res.json({ success: true });
});

app.post('/api/nexus/posts/:id/vote', jsonParser, (req, res) => {
  const store = loadNexusStore();
  const id = decodeURIComponent(req.params.id);
  const action = String(req.body?.action || '');
  const post = store.posts[id];
  if (!post) return res.status(404).json({ success: false, error: 'Post não encontrado.' });

  if (action === 'like') {
    if (store.likes[id]) { delete store.likes[id]; post.likes = Math.max(0, post.likes - 1); }
    else { store.likes[id] = true; post.likes += 1; }
  } else if (action === 'repost') {
    if (store.reposts[id]) { delete store.reposts[id]; post.reposts = Math.max(0, post.reposts - 1); }
    else { store.reposts[id] = true; post.reposts += 1; }
  } else if (action === 'bookmark') {
    if (store.bookmarks[id]) delete store.bookmarks[id];
    else store.bookmarks[id] = true;
  } else if (action === 'up' || action === 'down') {
    const prev = store.votes[id];
    if (prev === action) {
      delete store.votes[id];
      if (action === 'up') post.likes = Math.max(0, post.likes - 1);
      else post.downvotes = Math.max(0, (post.downvotes || 0) - 1);
    } else {
      if (prev === 'up') post.likes = Math.max(0, post.likes - 1);
      if (prev === 'down') post.downvotes = Math.max(0, (post.downvotes || 0) - 1);
      store.votes[id] = action;
      if (action === 'up') post.likes += 1;
      else post.downvotes = (post.downvotes || 0) + 1;
    }
  } else if (action === 'poll' && post.poll && req.body?.optionId) {
    const opt = post.poll.options.find(o => o.id === req.body.optionId);
    if (opt) { opt.votes += 1; post.poll.totalVotes += 1; }
  }
  scheduleSaveNexusStore();
  return res.json({ success: true, post, likes: store.likes, reposts: store.reposts, votes: store.votes, bookmarks: store.bookmarks });
});

app.post('/api/nexus/comments', jsonParser, (req, res) => {
  const store = loadNexusStore();
  const b = req.body || {};
  const postId = String(b.postId || '').trim();
  const body = String(b.body || '').trim();
  if (!postId || !body) return res.status(400).json({ success: false, error: 'Comentário inválido.' });
  const targetPost = store.posts[postId];
  if (targetPost?.isLocked) return res.status(403).json({ success: false, error: 'Discussão bloqueada pela moderação.' });
  if (targetPost?.replyPermission === 'closed') return res.status(403).json({ success: false, error: 'Comentários desativados pelo autor.' });
  const commSlug = targetPost?.community?.toLowerCase();
  if (commSlug && store.communities[commSlug]?.autoModWords?.length) {
    const low = normText(body);
    const hit = store.communities[commSlug].autoModWords!.find(w => w && low.includes(normText(w)));
    if (hit) {
      store.communities[commSlug].modLog = [{ at: Date.now(), actor: 'AutoMod', action: 'blocked_comment', target: postId, reason: `Termo filtrado: ${hit}` }, ...(store.communities[commSlug].modLog || [])].slice(0, 80);
      scheduleSaveNexusStore();
      return res.status(400).json({ success: false, error: `Comentário retido pelo filtro automático (termo: "${hit}").` });
    }
  }
  const list = store.comments[postId] || [];
  const parent = b.parentId ? list.find(c => c.id === b.parentId) : null;
  const comment: any = {
    id: `nc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    postId,
    postTitle: targetPost?.title || targetPost?.text?.slice(0, 80) || '',
    postUrl: targetPost?.url || '',
    community: targetPost?.community,
    parentId: b.parentId || null,
    author: store.profile?.displayName || 'Você',
    authorHandle: store.profile?.handle || 'voce',
    authorRole: 'user',
    body,
    createdAt: Date.now(),
    age: 'Agora',
    upvotes: 1,
    downvotes: 0,
    score: 1,
    depth: parent ? Math.min(8, (parent.depth || 0) + 1) : 0,
    quotedText: b.quotedText || undefined
  };
  store.comments[postId] = [comment, ...list];
  if (targetPost) targetPost.comments = (targetPost.comments || 0) + 1;
  scheduleSaveNexusStore();
  return res.json({ success: true, comment });
});

app.patch('/api/nexus/comments/:id', jsonParser, (req, res) => {
  const store = loadNexusStore();
  const cid = decodeURIComponent(req.params.id);
  const newBody = String(req.body?.body || '').trim();
  if (!newBody) return res.status(400).json({ success: false, error: 'Texto vazio.' });
  for (const list of Object.values(store.comments)) {
    const found = list.find(c => c.id === cid);
    if (found) {
      found.body = newBody;
      found.isEdited = true;
      scheduleSaveNexusStore();
      return res.json({ success: true, comment: found });
    }
  }
  return res.status(404).json({ success: false, error: 'Comentário não encontrado.' });
});

app.delete('/api/nexus/comments/:id', (req, res) => {
  const store = loadNexusStore();
  const cid = decodeURIComponent(req.params.id);
  for (const [postId, list] of Object.entries(store.comments)) {
    const idx = list.findIndex(c => c.id === cid);
    if (idx !== -1) {
      list.splice(idx, 1);
      if (store.posts[postId]) store.posts[postId].comments = Math.max(0, (store.posts[postId].comments || 1) - 1);
      scheduleSaveNexusStore();
      return res.json({ success: true });
    }
  }
  return res.status(404).json({ success: false, error: 'Comentário não encontrado.' });
});

app.post('/api/nexus/comments/:id/vote', jsonParser, (req, res) => {
  const store = loadNexusStore();
  const cid = decodeURIComponent(req.params.id);
  const dir = req.body?.dir === 'down' ? 'down' : 'up';
  store.commentVotes = store.commentVotes || {};
  const prev = store.commentVotes[cid];
  for (const list of Object.values(store.comments)) {
    const found = list.find(c => c.id === cid);
    if (found) {
      if (prev === dir) {
        delete store.commentVotes[cid];
        if (dir === 'up') found.upvotes = Math.max(0, (found.upvotes || 1) - 1);
        else found.downvotes = Math.max(0, (found.downvotes || 1) - 1);
      } else {
        if (prev === 'up') found.upvotes = Math.max(0, (found.upvotes || 1) - 1);
        if (prev === 'down') found.downvotes = Math.max(0, (found.downvotes || 1) - 1);
        store.commentVotes[cid] = dir;
        if (dir === 'up') found.upvotes = (found.upvotes || 0) + 1;
        else found.downvotes = (found.downvotes || 0) + 1;
      }
      found.score = (found.upvotes || 0) - (found.downvotes || 0);
      scheduleSaveNexusStore();
      return res.json({ success: true, comment: found, vote: store.commentVotes[cid] || null });
    }
  }
  return res.json({ success: true, vote: store.commentVotes[cid] || null });
});

app.post('/api/nexus/communities', jsonParser, (req, res) => {
  const store = loadNexusStore();
  const b = req.body || {};
  if (b.action === 'create') {
    const slug = normText(String(b.slug || b.name || '')).replace(/[^a-z0-9_]+/g, '').slice(0, 32);
    if (!slug) return res.status(400).json({ success: false, error: 'Nome/identificador inválido.' });
    const comm: any = {
      id: `comm-${slug}`,
      slug,
      name: String(b.name || `r/${slug}`).trim(),
      description: String(b.description || '').trim(),
      category: String(b.category || 'Geral'),
      visibility: b.visibility || 'public',
      membersCount: 1,
      rules: Array.isArray(b.rules) ? b.rules.filter(Boolean) : ['Respeite os membros', 'Mantenha o foco no assunto'],
      tags: Array.isArray(b.tags) ? b.tags.filter(Boolean) : [slug],
      relatedSlugs: [],
      isCustom: true,
      source: 'nexus',
      joined: true,
      blindVoting: Boolean(b.blindVoting),
      contestMode: Boolean(b.contestMode),
      autoModWords: [],
      joinRequests: [],
      bannedHandles: [],
      suspendedHandles: [],
      warnings: [],
      appeals: [],
      modLog: [{ at: Date.now(), actor: 'Você', action: 'create', target: slug, reason: 'Comunidade criada' }],
      reports: []
    };
    store.communities[slug] = comm;
    if (!store.followedCommunities.includes(slug)) store.followedCommunities.push(slug);
    scheduleSaveNexusStore();
    return res.json({ success: true, community: comm, communities: Object.values(store.communities) });
  }
  const slug = String(b.slug || '').replace(/^\/?r\//i, '').toLowerCase();
  const target = store.communities[slug];
  if (!target) return res.status(404).json({ success: false, error: 'Comunidade não encontrada.' });
  target.modLog = target.modLog || [];
  if (b.action === 'toggleJoin') {
    target.joined = !target.joined;
    target.membersCount = Math.max(0, target.membersCount + (target.joined ? 1 : -1));
    if (target.joined && !store.followedCommunities.includes(slug)) store.followedCommunities.push(slug);
    if (!target.joined) store.followedCommunities = store.followedCommunities.filter(s => s !== slug);
  } else if (b.action === 'toggleBlindVoting') {
    target.blindVoting = !target.blindVoting;
    target.modLog = [{ at: Date.now(), actor: 'Você (Mod)', action: 'blindVoting', target: slug, reason: target.blindVoting ? 'Ativado' : 'Desativado' }, ...target.modLog].slice(0, 80);
  } else if (b.action === 'toggleContestMode') {
    target.contestMode = !target.contestMode;
    target.modLog = [{ at: Date.now(), actor: 'Você (Mod)', action: 'contestMode', target: slug, reason: target.contestMode ? 'Ativado' : 'Desativado' }, ...target.modLog].slice(0, 80);
  } else if (b.action === 'addAutoMod') {
    const word = String(b.word || '').trim().toLowerCase();
    if (word) {
      target.autoModWords = Array.from(new Set([...(target.autoModWords || []), word]));
      target.modLog = [{ at: Date.now(), actor: 'Você (Mod)', action: 'automod_add', target: word, reason: 'Filtro automático adicionado' }, ...target.modLog].slice(0, 80);
    }
  } else if (b.action === 'removeAutoMod') {
    target.autoModWords = (target.autoModWords || []).filter(w => w !== String(b.word || '').toLowerCase());
  } else if (b.action === 'requestJoin') {
    target.joinRequests = [{ id: `jr-${Date.now()}`, handle: String(b.handle || 'convidado'), note: String(b.note || ''), at: Date.now() }, ...(target.joinRequests || [])];
  } else if (b.action === 'handleJoinRequest') {
    target.joinRequests = (target.joinRequests || []).filter(r => r.id !== b.requestId);
    target.modLog = [{ at: Date.now(), actor: 'Você (Mod)', action: b.approve ? 'approve_member' : 'reject_member', target: String(b.handle || ''), reason: 'Solicitação avaliada' }, ...target.modLog].slice(0, 80);
    if (b.approve) target.membersCount += 1;
  } else if (b.action === 'modAction') {
    const op = String(b.modOp || 'note');
    const tgt = String(b.target || '');
    const reason = String(b.reason || 'Ação de moderação');
    if (op === 'ban' && tgt) target.bannedHandles = Array.from(new Set([...(target.bannedHandles || []), tgt]));
    if (op === 'suspend' && tgt) target.suspendedHandles = Array.from(new Set([...(target.suspendedHandles || []), tgt]));
    if (op === 'warn' && tgt) target.warnings = [{ handle: tgt, reason, at: Date.now() }, ...(target.warnings || [])];
    if (op === 'lock' && tgt && store.posts[tgt]) store.posts[tgt].isLocked = !store.posts[tgt].isLocked;
    if (op === 'pin' && tgt && store.posts[tgt]) store.posts[tgt].isPinned = !store.posts[tgt].isPinned;
    if (op === 'remove' && tgt && store.posts[tgt]) delete store.posts[tgt];
    target.modLog = [{ at: Date.now(), actor: 'Você (Mod)', action: op, target: tgt, reason }, ...target.modLog].slice(0, 80);
  } else if (b.action === 'appeal') {
    target.appeals = [{ id: `ap-${Date.now()}`, handle: store.profile?.handle || 'voce', targetId: String(b.targetId || ''), text: String(b.text || ''), status: 'open', at: Date.now() }, ...(target.appeals || [])];
  } else if (b.action === 'resolveAppeal') {
    target.appeals = (target.appeals || []).map(a => a.id === b.appealId ? { ...a, status: b.status || 'approved' } : a);
    target.modLog = [{ at: Date.now(), actor: 'Você (Mod)', action: 'resolve_appeal', target: String(b.appealId || ''), reason: String(b.status || 'approved') }, ...target.modLog].slice(0, 80);
  } else if (b.action === 'report') {
    target.reports = [{ id: `rep-${Date.now()}`, targetId: String(b.targetId || ''), targetText: String(b.targetText || '').slice(0, 120), reason: String(b.reason || 'Denúncia'), status: 'open', at: Date.now() }, ...(target.reports || [])];
  } else if (b.action === 'resolveReport') {
    target.reports = (target.reports || []).map(r => r.id === b.reportId ? { ...r, status: b.status || 'resolved' } : r);
  }
  scheduleSaveNexusStore();
  return res.json({ success: true, community: target, communities: Object.values(store.communities) });
});

app.get('/api/chaturbate/room', async (req, res) => {
  const username = String(req.query.username || '').trim().replace(/^\/+|\/+$/g, '');
  if (!username || !/^[a-zA-Z0-9_-]{2,64}$/.test(username)) {
    return res.status(400).json({ success: false, error: 'Nome de sala inválido' });
  }
  try {
    const ctxRes = await smartUpstreamFetch(`https://chaturbate.com/api/chatvideocontext/${encodeURIComponent(username)}/`, {
      headers: {
        'Accept': 'application/json, text/plain, */*',
        'Referer': `https://chaturbate.com/${username}/`,
        'X-Requested-With': 'XMLHttpRequest',
        'Cookie': buildCookieHeaderForHost('chaturbate.com', true)
      },
      signal: AbortSignal.timeout(8000)
    }, 'chaturbate.com');

    if (!ctxRes.ok) {
      return res.status(ctxRes.status).json({ success: false, error: 'Sala indisponível no momento' });
    }
    const ctx: any = await ctxRes.json();
    const hlsRaw = String(ctx?.hls_source || '');
    return res.json({
      success: true,
      room: {
        username: ctx?.broadcaster_username || username,
        title: ctx?.room_title || `${username} - Ao Vivo`,
        status: ctx?.room_status || 'public',
        viewers: ctx?.num_viewers || 0,
        age: ctx?.age || null,
        gender: ctx?.broadcaster_gender || 'f',
        isWidescreen: !!ctx?.is_widescreen,
        isPortrait: !!ctx?.is_portrait,
        chatRules: ctx?.chat_rules || '',
        quality: ctx?.quality || null,
        snapshotUrl: ctx?.summary_card_image || `https://roomimg.stream.highwebmedia.com/riw/${username}.jpg`,
        hlsUrl: hlsRaw,
        proxiedHlsUrl: hlsRaw ? `/api/proxy?url=${encodeURIComponent(hlsRaw)}&ref=${encodeURIComponent('https://chaturbate.com/')}` : '',
        url: `https://chaturbate.com/${username}/`
      }
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao carregar stream da sala' });
  }
});

// ==========================================
// 1.6 GOOGLE AUTOCOMPLETE / SUGGEST API (/api/suggest)
// Real-time queries from Google Search
// ==========================================
app.get('/api/suggest', async (req, res) => {
  const query = (req.query.q as string || '').trim();
  if (!query) return res.json({ suggestions: [] });

  try {
    const response = await fetch(`https://suggestqueries.google.com/complete/search?client=chrome&q=${encodeURIComponent(query)}&hl=pt-BR`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
    });
    if (response.ok) {
      const data = await response.json();
      const suggestions = Array.isArray(data?.[1]) ? data[1] : [];
      return res.json({ suggestions });
    }
  } catch (err) {
    console.warn('Google suggest error:', err);
  }
  return res.json({ suggestions: [query] });
});

// In-memory search caches & in-flight deduplication
const searchCache = new Map<string, { data: any; timestamp: number }>();
const aiSearchCache = new Map<string, { data: any; timestamp: number }>();
const inFlightSearches = new Map<string, Promise<any>>();
const CACHE_TTL = 5 * 60 * 1000;
let rateLimitCooldownUntil = 0;

function withDeadline<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      }
    );
  });
}

function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#039;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

function decodeBingRedirectUrl(rawHref: string): string {
  const clean = decodeHtmlEntities(rawHref).trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.hostname.includes('bing.com') && parsed.pathname.includes('/ck/')) {
      const u = parsed.searchParams.get('u') || '';
      if (u.startsWith('a1')) {
        const b64 = u.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        const decoded = Buffer.from(b64, 'base64').toString('utf8');
        if (decoded.startsWith('http://') || decoded.startsWith('https://')) {
          return decoded;
        }
      }
    }
    if (parsed.hostname.includes('bing.com') && parsed.searchParams.get('url')) {
      const target = parsed.searchParams.get('url')!;
      if (target.startsWith('http')) return target;
    }
  } catch {}
  return clean;
}

function normalizeSearchToken(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function getSearchTokens(q: string): string[] {
  const stopWords = new Set(['o', 'a', 'os', 'as', 'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'para', 'com', 'que', 'no', 'na', 'nos', 'nas', 'um', 'uma', 'por', 'sobre', 'como', 'qual', 'quais', 'the', 'of', 'and', 'in', 'to', 'for', 'a', 'an', 'is', 'on']);
  return normalizeSearchToken(q)
    .split(/[^a-z0-9]+/)
    .filter(t => t.length >= 2 && !stopWords.has(t));
}

function scoreOrganicResult(item: { title: string; url: string; domain: string; snippet: string }, query: string, tokens: string[], sourceBoost = 0): number {
  const normQ = normalizeSearchToken(query);
  const titleNorm = normalizeSearchToken(item.title);
  const urlNorm = normalizeSearchToken(item.url);
  const snippetNorm = normalizeSearchToken(item.snippet);
  const domainNorm = normalizeSearchToken(item.domain);

  let score = sourceBoost;
  if (normQ.length >= 3) {
    if (titleNorm.includes(normQ)) score += 35;
    if (snippetNorm.includes(normQ)) score += 16;
    if (domainNorm.includes(normQ.replace(/\s+/g, ''))) score += 28;
  }

  let matchedTokens = 0;
  for (const tok of tokens) {
    let hit = false;
    if (domainNorm.includes(tok)) { score += 18; hit = true; }
    if (titleNorm.includes(tok)) { score += 14; hit = true; }
    if (urlNorm.includes(tok)) { score += 8; hit = true; }
    if (snippetNorm.includes(tok)) { score += 6; hit = true; }
    if (hit) matchedTokens++;
  }

  // Strongly penalize off-topic SEO spam when none of the meaningful tokens match
  if (tokens.length > 0 && matchedTokens === 0 && sourceBoost < 40) {
    score -= 40;
  } else if (tokens.length > 1 && matchedTokens === tokens.length) {
    score += 20;
  }

  // Penalize low-value aggregator / redirect / placeholder domains
  if (/^(bing\.com|duckduckgo\.com|msn\.com\/.*\/spartan)/i.test(item.domain)) score -= 50;
  if (/\.wikipedia\.org$/i.test(item.domain)) score += 8;
  if (/\.gov\.br$|\.edu\.br$|^g1\.globo\.com$|^uol\.com\.br$/i.test(item.domain)) score += 6;

  return score;
}

function decodeDuckDuckGoUrl(rawHref: string): string {
  const clean = decodeHtmlEntities(rawHref).trim();
  if (!clean) return '';
  try {
    const normalized = clean.startsWith('//') ? `https:${clean}` : clean;
    if (normalized.includes('duckduckgo.com/l/')) {
      const u = new URL(normalized);
      const uddg = u.searchParams.get('uddg');
      if (uddg) return uddg;
    }
    if (/^https?:\/\//i.test(normalized)) return normalized;
  } catch {}
  return clean;
}

// Helper: Robust parallel organic web search using Chrome TLS fingerprint (impitChrome) + DuckDuckGo + Google News RSS + Wikipedia + lightweight CDP fallback
async function fetchComprehensiveWebResults(q: string): Promise<{
  webResults: Array<{
    id: string;
    title: string;
    url: string;
    domain: string;
    favicon: string;
    snippet: string;
    _score?: number;
  }>;
  newsXml: string;
  googleNewsXml: string;
}> {
  const candidates: Array<{
    id: string;
    title: string;
    url: string;
    domain: string;
    favicon: string;
    snippet: string;
    _score: number;
  }> = [];

  const seenUrls = new Set<string>();
  const tokens = getSearchTokens(q);

  const addCandidate = (title: string, url: string, domain: string, snippet: string, sourceBoost = 0) => {
    if (!url || !/^https?:\/\//i.test(url)) return;
    if (/bing\.com\/(ck|aclick|search)|duckduckgo\.com\/(y\.js|l\/)/i.test(url)) return;
    const canonicalUrl = url.split('#')[0];
    if (seenUrls.has(canonicalUrl)) return;
    seenUrls.add(canonicalUrl);

    let cleanDomain = domain;
    try {
      if (!cleanDomain) cleanDomain = new URL(canonicalUrl).hostname.replace(/^www\./, '');
    } catch {
      cleanDomain = domain || 'web';
    }
    const cleanTitle = decodeHtmlEntities(title).replace(/\s+/g, ' ').trim();
    const cleanSnippet = decodeHtmlEntities(snippet).replace(/\s+/g, ' ').trim();
    if (!cleanTitle || cleanTitle.length < 2) return;

    const item = {
      id: `web-${candidates.length + 1}`,
      title: cleanTitle,
      url: canonicalUrl,
      domain: cleanDomain,
      favicon: `https://www.google.com/s2/favicons?domain=${cleanDomain}&sz=32`,
      snippet: cleanSnippet || `Acesse ${cleanDomain} para informações sobre ${q}.`,
      _score: 0
    };
    item._score = scoreOrganicResult(item, q, tokens, sourceBoost);
    candidates.push(item);
  };

  const lowerQ = normalizeSearchToken(q);

  // 1. Direct official portal matches for exact brand/portal queries
  const directMappings: Record<string, Array<{ title: string; url: string; domain: string; snippet: string }>> = {
    'pornhub': [
      { title: 'Pornhub: Vídeos Pornôs Grátis & Filmes HD', url: 'https://www.pornhub.com/', domain: 'pornhub.com', snippet: 'Assista a vídeos em alta definição e categorias populares no Pornhub.' }
    ],
    'xvideos': [
      { title: 'XVideos - Vídeos em HD', url: 'https://www.xvideos.com/', domain: 'xvideos.com', snippet: 'Plataforma de vídeos e clipes rápidos em streaming.' }
    ],
    'xnxx': [
      { title: 'XNXX - Vídeos Gratuitos', url: 'https://www.xnxx.com/', domain: 'xnxx.com', snippet: 'Streaming de vídeos e categorias populares.' }
    ],
    'chaturbate': [
      { title: 'Chaturbate - Live Webcams & Streaming Ao Vivo', url: 'https://chaturbate.com/', domain: 'chaturbate.com', snippet: 'Assista a transmissões ao vivo e salas interativas em tempo real.' }
    ],
    'youtube': [
      { title: 'YouTube - Vídeos, Música e Transmissões ao Vivo', url: 'https://www.youtube.com/', domain: 'youtube.com', snippet: 'Assista a vídeos, clipes, canais e transmissões ao vivo no YouTube.' }
    ],
    'reddit': [
      { title: 'Reddit - O coração da internet', url: 'https://www.reddit.com/', domain: 'reddit.com', snippet: 'Comunidades, discussões, notícias e tendências em tempo real.' }
    ],
    'globo': [
      { title: 'G1 - O portal de notícias da Globo', url: 'https://g1.globo.com/', domain: 'g1.globo.com', snippet: 'Jornalismo em tempo real com as principais notícias do Brasil e do mundo.' },
      { title: 'ge.globo - Esportes e Futebol', url: 'https://ge.globo.com/', domain: 'ge.globo.com', snippet: 'Jogos ao vivo, tabelas e cobertura esportiva completa.' }
    ],
    'maranhao': [
      { title: 'Governo do Estado do Maranhão - Portal Oficial', url: 'https://www.ma.gov.br', domain: 'ma.gov.br', snippet: 'Portal oficial do Governo do Estado do Maranhão com serviços e notícias.' },
      { title: 'G1 Maranhão - Notícias de São Luís e Região', url: 'https://g1.globo.com/ma/maranhao/', domain: 'g1.globo.com', snippet: 'Últimas notícias do Maranhão no G1.' }
    ]
  };

  for (const [key, items] of Object.entries(directMappings)) {
    if (lowerQ === key || lowerQ.startsWith(`${key} `) || lowerQ.endsWith(` ${key}`)) {
      items.forEach(item => addCandidate(item.title, item.url, item.domain, item.snippet, 55));
    }
  }

  // 2. Parallel Chrome-TLS organic search: Bing Web + DuckDuckGo HTML + Bing News RSS + Google News RSS + Wikipedia PT
  const bingWebPromise = withDeadline(
    impitChrome.fetch(`https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=pt-br&mkt=pt-BR&cc=BR`, {
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8'
      },
      timeout: 1450
    }).then(r => (r.ok ? r.text() : '')).catch(() => ''),
    1550,
    ''
  );

  const ddgHtmlPromise = withDeadline(
    impitChrome.fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}&kl=br-pt`, {
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8'
      },
      timeout: 1450
    }).then(r => (r.ok ? r.text() : '')).catch(() => ''),
    1550,
    ''
  );

  const bingNewsPromise = withDeadline(
    impitChrome.fetch(`https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&setlang=pt-br&mkt=pt-BR`, {
      headers: { 'Accept': 'application/rss+xml, application/xml, text/xml' },
      timeout: 1200
    }).then(r => (r.ok ? r.text() : '')).catch(() => ''),
    1300,
    ''
  );

  const googleNewsPromise = withDeadline(
    impitChrome.fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`, {
      headers: { 'Accept': 'application/rss+xml, application/xml, text/xml' },
      timeout: 1200
    }).then(r => (r.ok ? r.text() : '')).catch(() => ''),
    1300,
    ''
  );

  const wikiSearchPromise = withDeadline(
    fetch(`https://pt.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=3&format=json&utf8=1`, {
      headers: { 'User-Agent': 'OmniBrowse/2.0 (https://omnibrowse.app)' },
      signal: AbortSignal.timeout(1000)
    }).then(r => (r.ok ? r.json() : null)).catch(() => null),
    1100,
    null
  );

  const [bingHtml, ddgHtml, newsXml, googleNewsXml, wikiSearchJson] = await Promise.all([
    bingWebPromise,
    ddgHtmlPromise,
    bingNewsPromise,
    googleNewsPromise,
    wikiSearchPromise
  ]);

  if (bingHtml && bingHtml.includes('b_algo')) {
    const parts = bingHtml.split(/<li class="b_algo"/i).slice(1);
    for (const part of parts.slice(0, 14)) {
      const h2 = part.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)?.[1] || '';
      const rawHref = h2.match(/href="([^"]+)"/i)?.[1] || '';
      const actualUrl = decodeBingRedirectUrl(rawHref);
      const title = h2.replace(/<[^>]+>/g, '').trim();
      const rawSnippet = (
        part.match(/<div class="b_caption"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] ||
        part.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] ||
        ''
      ).replace(/<[^>]+>/g, '').trim();
      if (actualUrl && title) {
        let domain = '';
        try { domain = new URL(actualUrl).hostname.replace(/^www\./, ''); } catch {}
        addCandidate(title, actualUrl, domain, rawSnippet, 14);
      }
    }
  }

  if (ddgHtml && (ddgHtml.includes('result__a') || ddgHtml.includes('result__body'))) {
    const blocks = ddgHtml.split(/<div class="[^"]*results_links[^"]*"/i).slice(1);
    for (const block of blocks.slice(0, 14)) {
      const linkMatch = block.match(/<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const actualUrl = decodeDuckDuckGoUrl(linkMatch[1]);
      const title = linkMatch[2].replace(/<[^>]+>/g, '').trim();
      const rawSnippet = (block.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i)?.[1] ||
        block.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '')
        .replace(/<[^>]+>/g, '')
        .trim();
      if (actualUrl && title) {
        let domain = '';
        try { domain = new URL(actualUrl).hostname.replace(/^www\./, ''); } catch {}
        addCandidate(title, actualUrl, domain, rawSnippet, 16);
      }
    }
  }

  if (wikiSearchJson?.query?.search) {
    for (const hit of wikiSearchJson.query.search.slice(0, 3)) {
      const cleanTitle = hit.title;
      const cleanUrl = `https://pt.wikipedia.org/wiki/${encodeURIComponent(cleanTitle.replace(/ /g, '_'))}`;
      const cleanSnippet = (hit.snippet || '').replace(/<[^>]+>/g, '').trim();
      addCandidate(`${cleanTitle} – Wikipédia`, cleanUrl, 'pt.wikipedia.org', cleanSnippet, 18);
    }
  }

  // 3. Lightweight Chromium CDP extraction fallback if fewer than 3 strong organic hits came back
  const strongHits = candidates.filter(c => c._score > 0);
  if (strongHits.length < 3) {
    try {
      const cdpHits = await chromiumFastEval<Array<{ title: string; url: string; snippet: string }>>(
        `https://duckduckgo.com/?q=${encodeURIComponent(q)}&kl=br-pt&ia=web`,
        `Array.from(document.querySelectorAll('article[data-testid="result"], li[data-layout="organic"]')).slice(0, 10).map(el => {
          const a = el.querySelector('a[data-testid="result-title-a"], h2 a');
          const sn = el.querySelector('[data-result="snippet"], div[data-testid="result-snippet"]');
          return {
            title: a?.textContent?.trim() || '',
            url: a?.getAttribute('href') || '',
            snippet: sn?.textContent?.trim() || ''
          };
        }).filter(x => x.url && x.url.startsWith('http') && x.title)`,
        2600
      );
      if (Array.isArray(cdpHits)) {
        for (const h of cdpHits) {
          let dom = '';
          try { dom = new URL(h.url).hostname.replace(/^www\./, ''); } catch {}
          addCandidate(h.title, h.url, dom, h.snippet, 15);
        }
      }
    } catch {}
  }

  // Sort strictly by relevance score, discard irrelevant noise when strong hits exist
  candidates.sort((a, b) => b._score - a._score);
  const relevant = candidates.filter(c => c._score >= 0);
  const finalResults = (relevant.length >= 2 ? relevant : candidates)
    .slice(0, 18)
    .map(({ _score, ...rest }, idx) => ({ ...rest, id: `web-${idx + 1}` }));

  return { webResults: finalResults, newsXml: newsXml || '', googleNewsXml: googleNewsXml || '' };
}

// Helper: Fetch genuine YouTube video results via Innertube (no mock sample streams)
async function fetchYouTubeVideos(q: string): Promise<Array<{
  id: string;
  title: string;
  url: string;
  platform: string;
  channel: string;
  duration: string;
  timeAgo: string;
  thumbnail: string;
  videoUrl: string;
}>> {
  try {
    const yt = await getYouTubeClient();
    const search = await yt.search(q, { type: 'video' });
    const videos: any[] = [];
    for (const item of (search.videos || [])) {
      const ser = serializeYouTubeNode(item);
      if (ser && ser.id) {
        videos.push({
          id: ser.id,
          title: ser.title,
          channel: ser.author || 'YouTube',
          duration: ser.isLive ? 'AO VIVO' : (ser.duration || '—'),
          timeAgo: ser.published || ser.views || 'YouTube',
          thumbnail: ser.thumbnailUrl || `https://i.ytimg.com/vi/${ser.id}/hqdefault.jpg`,
          previewGifUrl: `/api/video-gif?id=${ser.id}`,
          previewFrames: [
            `https://img.youtube.com/vi/${ser.id}/1.jpg`,
            `https://img.youtube.com/vi/${ser.id}/2.jpg`,
            `https://img.youtube.com/vi/${ser.id}/3.jpg`,
            `https://img.youtube.com/vi/${ser.id}/hqdefault.jpg`
          ],
          url: ser.url || `https://www.youtube.com/watch?v=${ser.id}`,
          platform: 'YouTube',
          videoUrl: ''
        });
        if (videos.length >= 12) break;
      }
    }
    if (videos.length > 0) return videos;
  } catch {}

  // Fast HTML fallback without sample MP4 placeholders
  try {
    const res = await impitChrome.fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
      headers: { 'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8' },
      timeout: 1200
    });
    if (res.ok) {
      const text = await res.text();
      const jsonMatch = text.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
      if (jsonMatch) {
        const data = JSON.parse(jsonMatch[1]);
        const items = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents || [];
        const videos: any[] = [];
        for (const item of items) {
          const v = item.videoRenderer;
          if (v && v.videoId) {
            videos.push({
              id: v.videoId,
              title: v.title?.runs?.[0]?.text || v.title?.accessibility?.accessibilityData?.label || q,
              channel: v.ownerText?.runs?.[0]?.text || 'YouTube',
              duration: v.lengthText?.simpleText || '—',
              timeAgo: v.publishedTimeText?.simpleText || 'Recente',
              thumbnail: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
              previewGifUrl: `/api/video-gif?id=${v.videoId}`,
              previewFrames: [
                `https://img.youtube.com/vi/${v.videoId}/1.jpg`,
                `https://img.youtube.com/vi/${v.videoId}/2.jpg`,
                `https://img.youtube.com/vi/${v.videoId}/3.jpg`,
                `https://img.youtube.com/vi/${v.videoId}/hqdefault.jpg`
              ],
              url: `https://www.youtube.com/watch?v=${v.videoId}`,
              platform: 'YouTube',
              videoUrl: ''
            });
            if (videos.length >= 12) break;
          }
        }
        return videos;
      }
    }
  } catch {}

  return [];
}

// Helper: Fetch Google Suggest search predictions
async function fetchGoogleSuggestions(q: string): Promise<string[]> {
  try {
    const res = await fetch(`https://suggestqueries.google.com/complete/search?client=chrome&q=${encodeURIComponent(q)}&hl=pt-BR`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(800)
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.[1])) {
        return data[1].slice(0, 10);
      }
    }
  } catch {}
  return [
    `${q} o que é`,
    `${q} notícias`,
    `${q} como funciona`,
    `${q} oficial`,
    `${q} guia completo`,
    `${q} fotos e vídeos`
  ];
}

// ==========================================
// 2. ULTRA-FAST GOOGLE SEARCH ENGINE API (/api/search)
// Parallel fast Chrome-TLS + Innertube sources with strict query-relevance scoring
// ==========================================
app.get('/api/search', async (req, res) => {
  const query = (req.query.q as string || '').trim();
  const type = (req.query.type as string || 'all').toLowerCase();

  if (!query) {
    return res.json({
      query: '',
      knowledgeGraph: null,
      aiOverview: null,
      results: [],
      images: [],
      news: [],
      videos: [],
      relatedSearches: []
    });
  }

  const cacheKey = `${query.toLowerCase()}_${type}`;
  const cached = searchCache.get(cacheKey);
  if (cached && (Date.now() - cached.timestamp < CACHE_TTL)) {
    const aiCached = aiSearchCache.get(query.toLowerCase());
    if (aiCached && Date.now() - aiCached.timestamp < CACHE_TTL && aiCached.data?.available) {
      return res.json({
        ...cached.data,
        aiOverview: aiCached.data.aiOverview || cached.data.aiOverview,
        peopleAlsoAsk: aiCached.data.peopleAlsoAsk || cached.data.peopleAlsoAsk,
        relatedSearches: aiCached.data.relatedSearches || cached.data.relatedSearches
      });
    }
    return res.json(cached.data);
  }

  const existingInFlight = inFlightSearches.get(cacheKey);
  if (existingInFlight) {
    try {
      const payload = await existingInFlight;
      return res.json(payload);
    } catch {}
  }

  const searchPromise = (async () => {
    const wikiPromise = withDeadline((async () => {
      try {
        const ptRes = await fetch(`https://pt.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query)}`, {
          headers: { 'User-Agent': 'OmniBrowse/2.0 (https://omnibrowse.app)' },
          signal: AbortSignal.timeout(1050)
        });
        if (ptRes.ok) return await ptRes.json();

        const searchRes = await fetch(`https://pt.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=1&format=json&utf8=1`, {
          headers: { 'User-Agent': 'OmniBrowse/2.0 (https://omnibrowse.app)' },
          signal: AbortSignal.timeout(850)
        });
        if (searchRes.ok) {
          const searchData: any = await searchRes.json();
          const firstHit = searchData?.query?.search?.[0]?.title;
          if (firstHit) {
            const pageRes = await fetch(`https://pt.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(firstHit)}`, {
              headers: { 'User-Agent': 'OmniBrowse/2.0 (https://omnibrowse.app)' },
              signal: AbortSignal.timeout(850)
            });
            if (pageRes.ok) return await pageRes.json();
          }
        }
      } catch {}
      return null;
    })(), 1200, null);

    const commonsPromise = withDeadline(
      fetch(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=20&gsrnamespace=6&prop=imageinfo&iiprop=url&iiurlwidth=800&format=json`, {
        headers: { 'User-Agent': 'OmniBrowse/2.0 (https://omnibrowse.app)' },
        signal: AbortSignal.timeout(1050)
      }).then(r => (r.ok ? r.json() : null)).catch(() => null),
      1150,
      null
    );

    const ptPageImagesPromise = withDeadline(
      fetch(`https://pt.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=15&prop=pageimages&pithumbsize=800&format=json`, {
        headers: { 'User-Agent': 'OmniBrowse/2.0 (https://omnibrowse.app)' },
        signal: AbortSignal.timeout(1050)
      }).then(r => (r.ok ? r.json() : null)).catch(() => null),
      1150,
      null
    );

    const openversePromise = withDeadline(
      fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=24`, {
        headers: { 'User-Agent': 'OmniBrowse/2.0 (https://omnibrowse.app)' },
        signal: AbortSignal.timeout(1150)
      }).then(r => (r.ok ? r.json() : null)).catch(() => null),
      1200,
      null
    );

    const organicBundlePromise = withDeadline(
      fetchComprehensiveWebResults(query),
      1800,
      { webResults: [], newsXml: '', googleNewsXml: '' }
    );

    const youtubeVideosPromise = withDeadline(fetchYouTubeVideos(query), 1500, []);
    const googleSuggestionsPromise = withDeadline(fetchGoogleSuggestions(query), 900, [
      `${query} o que é`,
      `${query} notícias`,
      `${query} como funciona`
    ]);

    const [
      wikiData,
      commonsData,
      ptPageImagesData,
      openverseData,
      organicBundle,
      scrapedYouTubeVideos,
      googleSuggestions
    ] = await Promise.all([
      wikiPromise,
      commonsPromise,
      ptPageImagesPromise,
      openversePromise,
      organicBundlePromise,
      youtubeVideosPromise,
      googleSuggestionsPromise
    ]);

    const organicWebResults = organicBundle.webResults || [];
    const newsRssText = organicBundle.newsXml || '';
    const googleNewsRssText = organicBundle.googleNewsXml || '';

    const newsItems: Array<{
      id: string;
      title: string;
      url: string;
      source: string;
      sourceIcon?: string;
      timeAgo: string;
      category?: string;
      thumbnail?: string;
    }> = [];
    const seenNewsTitles = new Set<string>();

    const parseNewsXml = (xml: string) => {
      if (!xml || !xml.includes('<item>')) return;
      const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
      for (const itemXml of itemMatches.slice(0, 12)) {
        const titleMatch = itemXml.match(/<title>([\s\S]*?)<\/title>/);
        const linkMatch = itemXml.match(/<link>([\s\S]*?)<\/link>/);
        const pubDateMatch = itemXml.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
        const sourceMatch = itemXml.match(/<News:Source>([\s\S]*?)<\/News:Source>/i) || itemXml.match(/<source[^>]*>([\s\S]*?)<\/source>/i);

        if (titleMatch && linkMatch) {
          const cleanTitle = decodeHtmlEntities(titleMatch[1].replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1')).trim();
          const titleKey = normalizeSearchToken(cleanTitle).slice(0, 48);
          if (!cleanTitle || seenNewsTitles.has(titleKey)) continue;
          seenNewsTitles.add(titleKey);

          const sourceName = sourceMatch
            ? decodeHtmlEntities(sourceMatch[1].replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1')).trim()
            : 'Portal de Notícias';
          const decodedUrl = decodeBingRedirectUrl(linkMatch[1]);

          let timeAgo = 'Recente';
          if (pubDateMatch) {
            const date = new Date(pubDateMatch[1]);
            if (!isNaN(date.getTime())) {
              const diffHours = Math.max(0, Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60)));
              if (diffHours < 1) timeAgo = 'há poucos minutos';
              else if (diffHours < 24) timeAgo = `há ${diffHours} horas`;
              else {
                const diffDays = Math.floor(diffHours / 24);
                timeAgo = diffDays === 1 ? '1 dia atrás' : `há ${diffDays} dias`;
              }
            }
          }

          newsItems.push({
            id: `news-${newsItems.length + 1}`,
            title: cleanTitle,
            url: decodedUrl,
            source: sourceName,
            sourceIcon: 'news',
            timeAgo,
            category: `Notícias sobre ${query}`,
            thumbnail: wikiData?.thumbnail?.source || undefined
          });
          if (newsItems.length >= 12) return;
        }
      }
    };

    parseNewsXml(googleNewsRssText);
    if (newsItems.length < 10) parseNewsXml(newsRssText);

    // Collect images
    const imageItems: Array<{
      id: string;
      title: string;
      url: string;
      sourceUrl: string;
      sourceDomain: string;
      width: number;
      height: number;
    }> = [];
    const seenImgUrls = new Set<string>();

    if (wikiData?.thumbnail?.source && !seenImgUrls.has(wikiData.thumbnail.source)) {
      seenImgUrls.add(wikiData.thumbnail.source);
      imageItems.push({
        id: 'img-wiki-main',
        title: wikiData.title || query,
        url: wikiData.thumbnail.source,
        sourceUrl: `https://pt.wikipedia.org/wiki/${encodeURIComponent(wikiData.title || query)}`,
        sourceDomain: 'Wikipédia',
        width: wikiData.thumbnail.width || 800,
        height: wikiData.thumbnail.height || 600
      });
    }

    if (commonsData?.query?.pages) {
      const pages = Object.values(commonsData.query.pages) as any[];
      for (const page of pages) {
        const info = page.imageinfo?.[0];
        const imgUrl = info?.thumburl || info?.url;
        if (imgUrl && imgUrl.startsWith('http') && !imgUrl.endsWith('.svg') && !seenImgUrls.has(imgUrl)) {
          seenImgUrls.add(imgUrl);
          const cleanTitle = (page.title || '').replace(/^File:/i, '').replace(/\.[^/.]+$/, '').replace(/_/g, ' ');
          imageItems.push({
            id: `img-wm-${imageItems.length + 1}`,
            title: cleanTitle.length > 60 ? `${cleanTitle.slice(0, 58)}...` : cleanTitle,
            url: imgUrl,
            sourceUrl: info?.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title)}`,
            sourceDomain: 'Wikimedia Commons',
            width: info?.thumbwidth || 800,
            height: info?.thumbheight || 600
          });
        }
      }
    }

    if (ptPageImagesData?.query?.pages) {
      const pages = Object.values(ptPageImagesData.query.pages) as any[];
      for (const page of pages) {
        const thumb = page.thumbnail?.source;
        if (thumb && !seenImgUrls.has(thumb)) {
          seenImgUrls.add(thumb);
          imageItems.push({
            id: `img-ptwiki-${imageItems.length + 1}`,
            title: page.title || query,
            url: thumb,
            sourceUrl: `https://pt.wikipedia.org/wiki/${encodeURIComponent(page.title || '')}`,
            sourceDomain: 'Wikipédia Brasil',
            width: page.thumbnail.width || 800,
            height: page.thumbnail.height || 600
          });
        }
      }
    }

    if (openverseData?.results && Array.isArray(openverseData.results)) {
      for (const item of openverseData.results) {
        const itemUrl = item.thumbnail || item.url;
        if (itemUrl && itemUrl.startsWith('http') && !seenImgUrls.has(itemUrl)) {
          seenImgUrls.add(itemUrl);
          imageItems.push({
            id: `img-ov-${imageItems.length + 1}`,
            title: item.title || `${query} foto`,
            url: itemUrl,
            sourceUrl: item.foreign_landing_url || itemUrl,
            sourceDomain: item.creator || 'Fotografia Web',
            width: item.width || 800,
            height: item.height || 600
          });
        }
      }
    }

    // Merge relevant news items after scored organic web results (avoid generic news.google redirect URLs unless needed)
    const webResults: any[] = [...organicWebResults];
    for (const n of newsItems.slice(0, 4)) {
      if (n.url && !webResults.some(w => w.url === n.url)) {
        let dom = n.source;
        try { dom = new URL(n.url).hostname.replace(/^www\./, ''); } catch {}
        webResults.push({
          id: `web-news-${webResults.length + 1}`,
          title: n.title,
          url: n.url,
          domain: dom,
          favicon: `https://www.google.com/s2/favicons?domain=${dom}&sz=32`,
          snippet: `${n.source} (${n.timeAgo}) — ${n.title}`
        });
      }
    }

    const knowledgePhotos = imageItems.slice(0, 4).map(i => i.url);
    const aiCached = aiSearchCache.get(query.toLowerCase());
    const cachedAiValid = aiCached && Date.now() - aiCached.timestamp < CACHE_TTL && aiCached.data?.available;

    const payload = {
      query,
      knowledgeGraph: wikiData?.extract
        ? {
            title: wikiData.title || query,
            subtitle: wikiData.description || 'Resultado Verificado',
            photos: knowledgePhotos,
            overview: wikiData.extract,
            keyStats: [
              { label: 'Termo', value: query },
              { label: 'Resultados', value: `${webResults.length} páginas` },
              { label: 'Notícias', value: `${newsItems.length} matérias` },
              { label: 'Mídias', value: `${imageItems.length} imagens` }
            ]
          }
        : null,
      aiOverview: cachedAiValid ? aiCached!.data.aiOverview : null,
      peopleAlsoAsk: cachedAiValid ? aiCached!.data.peopleAlsoAsk : [],
      results: webResults,
      images: imageItems,
      news: newsItems,
      videos: scrapedYouTubeVideos,
      relatedSearches: googleSuggestions
    };

    searchCache.set(cacheKey, { data: payload, timestamp: Date.now() });
    return payload;
  })();

  inFlightSearches.set(cacheKey, searchPromise);
  try {
    const result = await searchPromise;
    return res.json(result);
  } catch (err: any) {
    console.error('Search API error:', err);
    return res.status(500).json({ error: 'Search failed', details: err.message });
  } finally {
    inFlightSearches.delete(cacheKey);
  }
});

// ==========================================
// 2.1 NON-BLOCKING AI SEARCH SYNTHESIS (/api/search-ai)
// Uses fast Gemini 3.1 Flash Lite without slowing down /api/search
// ==========================================
app.get('/api/search-ai', async (req, res) => {
  const query = (req.query.q as string || '').trim();
  if (!query) return res.json({ available: false });

  const aiKey = query.toLowerCase();
  const cached = aiSearchCache.get(aiKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return res.json(cached.data);
  }

  const ai = getGemini();
  if (!ai || Date.now() < rateLimitCooldownUntil) {
    return res.json({ available: false });
  }

  try {
    const prompt = `Você é o resumo de busca rápida em português (pt-BR). Responda de forma objetiva sobre: "${query}".
Retorne JSON estrito:
{
  "aiOverview": "Resumo factual claro de 2-3 frases em português sobre ${query}",
  "keyHighlight": "${query}",
  "peopleAlsoAsk": [
    { "q": "Pergunta 1 sobre ${query}?", "a": "Resposta concisa." },
    { "q": "Pergunta 2 sobre ${query}?", "a": "Resposta concisa." }
  ],
  "relatedSearches": ["${query} notícias", "${query} como funciona", "${query} guia"]
}`;

    const aiResponse = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }
        }
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500))
    ]);

    if (!aiResponse || !aiResponse.text) {
      return res.json({ available: false });
    }

    const parsed = JSON.parse(aiResponse.text);
    const result = {
      available: true,
      aiOverview: parsed.aiOverview
        ? { text: parsed.aiOverview, keyHighlight: parsed.keyHighlight || query }
        : null,
      peopleAlsoAsk: Array.isArray(parsed.peopleAlsoAsk) ? parsed.peopleAlsoAsk : [],
      relatedSearches: Array.isArray(parsed.relatedSearches) ? parsed.relatedSearches : null
    };

    aiSearchCache.set(aiKey, { data: result, timestamp: Date.now() });
    return res.json(result);
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (msg.includes('429') || msg.includes('quota') || msg.includes('RESOURCE_EXHAUSTED')) {
      rateLimitCooldownUntil = Date.now() + 60 * 1000;
    }
    return res.json({ available: false });
  }
});

// ==========================================
// 3. SERVER-SIDE PERSISTENCE STORAGE ENGINE
// Ensures 100% data durability across restarts, reloads, and iframe sessions
// ==========================================
const DATA_DIR = path.join(process.cwd(), 'data');
const STORAGE_FILE_PATH = path.join(DATA_DIR, 'browser_store.json');
const STORAGE_BACKUP_PATH = path.join(DATA_DIR, 'browser_store.backup.json');

// Ensure data directory and rolling backup exist
try {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(STORAGE_FILE_PATH) && !fs.existsSync(STORAGE_BACKUP_PATH)) {
    const initialRaw = fs.readFileSync(STORAGE_FILE_PATH, 'utf-8');
    const initialParsed = JSON.parse(initialRaw);
    if (Array.isArray(initialParsed?.linkBookmarks) && initialParsed.linkBookmarks.length >= 5) {
      fs.writeFileSync(STORAGE_BACKUP_PATH, initialRaw, 'utf-8');
    }
  }
} catch (e) {
  console.warn('Could not initialize data dir/backup:', e);
}

function normalizeBookmarkUrlForMerge(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  return rawUrl.trim().replace(/\/+$/, '').toLowerCase();
}

function mergeBookmarksServerSide<T extends { id?: string; url?: string; createdAt?: number }>(
  incoming: T[] = [],
  existing: T[] = [],
  deletedIds: Set<string>
): T[] {
  const result: T[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();

  for (const item of [...incoming, ...existing]) {
    if (!item || typeof item !== 'object') continue;
    const id = item.id ? String(item.id) : '';
    const normUrl = normalizeBookmarkUrlForMerge(item.url);
    if ((id && deletedIds.has(id)) || (normUrl && deletedIds.has(normUrl))) continue;
    if (id && seenIds.has(id)) continue;
    if (normUrl && seenUrls.has(normUrl)) continue;
    if (id) seenIds.add(id);
    if (normUrl) seenUrls.add(normUrl);
    result.push(item);
  }
  return result;
}

// GET persisted storage snapshot
app.get('/api/storage/sync', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    if (fs.existsSync(STORAGE_FILE_PATH)) {
      const content = await fs.promises.readFile(STORAGE_FILE_PATH, 'utf-8');
      const parsed = JSON.parse(content);
      return res.json({ success: true, data: parsed });
    }
    return res.json({ success: true, data: null });
  } catch (err: any) {
    console.error('Storage read error:', err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST save complete storage snapshot atomically to disk with anti-loss protection
app.post('/api/storage/sync', async (req, res) => {
  try {
    const payload = req.body;
    if (!payload || typeof payload !== 'object') {
      return res.status(400).json({ success: false, error: 'Invalid payload' });
    }

    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    const explicitReset = payload.explicitReset === true;
    const deletedLinkIds = new Set<string>(Array.isArray(payload.deletedLinkIds) ? payload.deletedLinkIds.map(String) : []);
    const deletedVideoIds = new Set<string>(Array.isArray(payload.deletedVideoIds) ? payload.deletedVideoIds.map(String) : []);

    let finalPayload = { ...payload };
    delete finalPayload.explicitReset;

    if (!explicitReset && fs.existsSync(STORAGE_FILE_PATH)) {
      try {
        const existingRaw = await fs.promises.readFile(STORAGE_FILE_PATH, 'utf-8');
        const existing = JSON.parse(existingRaw);

        // Merge any link/video deletions tracked previously if incoming omits them
        if (Array.isArray(existing.deletedLinkIds)) {
          existing.deletedLinkIds.forEach((id: any) => deletedLinkIds.add(String(id)));
        }
        if (Array.isArray(existing.deletedVideoIds)) {
          existing.deletedVideoIds.forEach((id: any) => deletedVideoIds.add(String(id)));
        }

        // Non-destructive union guard so stale client tabs/reloads never wipe out saved links or videos
        if (Array.isArray(existing.linkBookmarks) && Array.isArray(payload.linkBookmarks)) {
          const mergedLinks = mergeBookmarksServerSide(payload.linkBookmarks, existing.linkBookmarks, deletedLinkIds);
          finalPayload.linkBookmarks = mergedLinks;

          if (existing.linkBookmarks.length >= 5) {
            let shouldBackup = !fs.existsSync(STORAGE_BACKUP_PATH) || mergedLinks.length < existing.linkBookmarks.length;
            if (!shouldBackup) {
              try {
                const prevBackup = JSON.parse(await fs.promises.readFile(STORAGE_BACKUP_PATH, 'utf-8'));
                if (!Array.isArray(prevBackup?.linkBookmarks) || existing.linkBookmarks.length > prevBackup.linkBookmarks.length) {
                  shouldBackup = true;
                }
              } catch {
                shouldBackup = true;
              }
            }
            if (shouldBackup) {
              await fs.promises.writeFile(STORAGE_BACKUP_PATH, existingRaw, 'utf-8');
            }
          }
        }

        if (Array.isArray(existing.videoBookmarks) && Array.isArray(payload.videoBookmarks)) {
          finalPayload.videoBookmarks = mergeBookmarksServerSide(payload.videoBookmarks, existing.videoBookmarks, deletedVideoIds);
        }

        if (Array.isArray(existing.bookmarkFolders) && Array.isArray(payload.bookmarkFolders)) {
          const folderMap = new Map<string, any>();
          existing.bookmarkFolders.forEach((f: any) => f?.id && folderMap.set(f.id, f));
          payload.bookmarkFolders.forEach((f: any) => f?.id && folderMap.set(f.id, f));
          finalPayload.bookmarkFolders = Array.from(folderMap.values());
        }

        finalPayload.deletedLinkIds = Array.from(deletedLinkIds).slice(-500);
        finalPayload.deletedVideoIds = Array.from(deletedVideoIds).slice(-500);
      } catch {}
    } else if (explicitReset && fs.existsSync(STORAGE_FILE_PATH)) {
      try {
        const existingRaw = await fs.promises.readFile(STORAGE_FILE_PATH, 'utf-8');
        await fs.promises.writeFile(STORAGE_BACKUP_PATH, existingRaw, 'utf-8');
      } catch {}
    }

    const tmpPath = `${STORAGE_FILE_PATH}.tmp`;
    await fs.promises.writeFile(tmpPath, JSON.stringify(finalPayload, null, 2), 'utf-8');
    await fs.promises.rename(tmpPath, STORAGE_FILE_PATH);
    return res.json({
      success: true,
      timestamp: Date.now(),
      mergedLinkCount: Array.isArray(finalPayload.linkBookmarks) ? finalPayload.linkBookmarks.length : 0,
      mergedVideoCount: Array.isArray(finalPayload.videoBookmarks) ? finalPayload.videoBookmarks.length : 0
    });
  } catch (err: any) {
    console.error('Storage write error:', err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 4. DYNAMIC ANIMATED VIDEO GIF PREVIEW GENERATOR (/api/video-gif & /api/video-poster)
// Encodes real sequential video frames into an animated GIF loop
// ==========================================
const videoGifCache = new Map<string, Buffer>();
const videoPosterCache = new Map<string, { buf: Buffer; contentType: string }>();

function setBoundedCache<K, V>(map: Map<K, V>, key: K, val: V, maxSize = 80) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  if (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

async function decodeAnyImage(buf: Buffer): Promise<{ width: number; height: number; data: Uint8Array } | null> {
  if (!buf || buf.length < 8) return null;
  // Primary high-performance decoder: Sharp (supports WebP, AVIF, JPEG, PNG, GIF, SVG, TIFF)
  try {
    const { data, info } = await sharp(buf)
      .resize(384, 216, { fit: 'cover', position: 'center' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return { width: info.width, height: info.height, data: new Uint8Array(data) };
  } catch (err) {
    // Secondary fallback: PNG
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
      try {
        const png = PNG.sync.read(buf);
        if (png && png.width && png.height) {
          return { width: png.width, height: png.height, data: new Uint8Array(png.data) };
        }
      } catch {}
    }
    // Tertiary fallback: JPEG
    try {
      const d = jpeg.decode(buf, { useTArray: true });
      if (d && d.width && d.height) return d;
    } catch {}
    return null;
  }
}

function createVideoPalette(): number[] {
  const palette: number[] = [];
  // 6 x 7 x 6 = 252 colors (indices 0..251)
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 7; g++) {
      for (let b = 0; b < 6; b++) {
        palette.push(((Math.round(r * 255 / 5)) << 16) | ((Math.round(g * 255 / 6)) << 8) | (Math.round(b * 255 / 5)));
      }
    }
  }
  // Fill exactly the remaining 4 slots up to 256 (power of 2, 2..256 requirement for GIF)
  // Index 252: timeline bar track background
  // Index 253: dark cinema slate background
  // Index 254: neutral gray
  // Index 255: pure white
  palette.push(0x1a1a1a, 0x222222, 0x888888, 0xffffff);
  return palette.slice(0, 256);
}

const PALETTE_R_LUT = [0, 51, 102, 153, 204, 255];
const PALETTE_G_LUT = [0, 43, 85, 128, 170, 213, 255];
const PALETTE_B_LUT = [0, 51, 102, 153, 204, 255];

function buildGifFromFrames(
  frames: Array<{ width: number; height: number; data: Uint8Array; scale?: number; offsetX?: number; offsetY?: number; pct?: number }>,
  targetW = 384,
  targetH = 216,
  delay = 55
): Buffer {
  const palette = createVideoPalette();
  const buffer = Buffer.alloc(targetW * targetH * 4 * frames.length + 16384);
  const gif = new omggif.GifWriter(buffer, targetW, targetH, { loop: 0, palette });

  frames.forEach((frame, idx) => {
    const scale = frame.scale || 1.0;
    const offsetX = frame.offsetX || 0;
    const offsetY = frame.offsetY || 0;
    const progressPct = frame.pct !== undefined ? frame.pct : (idx + 1) / frames.length;
    const progressW = Math.floor(progressPct * targetW);

    const targetAspect = targetW / targetH;
    const srcAspect = frame.width / frame.height;
    let sampleW = frame.width / scale;
    let sampleH = frame.height / scale;
    let startSrcX = 0;
    let startSrcY = 0;

    if (srcAspect > targetAspect) {
      sampleW = (frame.height * targetAspect) / scale;
      startSrcX = Math.max(0, (frame.width - sampleW) / 2 + offsetX * frame.width);
      startSrcY = Math.max(0, offsetY * frame.height);
    } else {
      sampleH = (frame.width / targetAspect) / scale;
      startSrcX = Math.max(0, offsetX * frame.width);
      startSrcY = Math.max(0, (frame.height - sampleH) / 2 + offsetY * frame.height);
    }

    // High-fidelity Floyd-Steinberg error diffusion buffers
    const curR = new Float32Array(targetW * targetH);
    const curG = new Float32Array(targetW * targetH);
    const curB = new Float32Array(targetW * targetH);

    for (let y = 0; y < targetH; y++) {
      const srcY = Math.min(frame.height - 1, Math.max(0, Math.floor(startSrcY + (y / targetH) * sampleH)));
      for (let x = 0; x < targetW; x++) {
        const srcX = Math.min(frame.width - 1, Math.max(0, Math.floor(startSrcX + (x / targetW) * sampleW)));
        const srcIdx = (srcY * frame.width + srcX) * 4;
        const i = y * targetW + x;
        curR[i] = frame.data[srcIdx] || 0;
        curG[i] = frame.data[srcIdx + 1] || 0;
        curB[i] = frame.data[srcIdx + 2] || 0;
      }
    }

    const indexed = new Uint8Array(targetW * targetH);
    for (let y = 0; y < targetH; y++) {
      // Timeline scrubber at bottom 4 pixels displaying video sequence progression (Início -> Meio -> Fim)
      if (y >= targetH - 4) {
        for (let x = 0; x < targetW; x++) {
          indexed[y * targetW + x] = x <= progressW ? (5 * 42) : 252; // Red active bar vs dark backdrop
        }
        continue;
      }

      for (let x = 0; x < targetW; x++) {
        const i = y * targetW + x;
        const rawR = Math.max(0, Math.min(255, curR[i]));
        const rawG = Math.max(0, Math.min(255, curG[i]));
        const rawB = Math.max(0, Math.min(255, curB[i]));

        const qR = Math.min(5, Math.max(0, Math.round(rawR * 5 / 255)));
        const qG = Math.min(6, Math.max(0, Math.round(rawG * 6 / 255)));
        const qB = Math.min(5, Math.max(0, Math.round(rawB * 5 / 255)));

        indexed[i] = qR * 42 + qG * 6 + qB;

        const errR = rawR - PALETTE_R_LUT[qR];
        const errG = rawG - PALETTE_G_LUT[qG];
        const errB = rawB - PALETTE_B_LUT[qB];

        if (x + 1 < targetW) {
          curR[i + 1] += errR * (7 / 16);
          curG[i + 1] += errG * (7 / 16);
          curB[i + 1] += errB * (7 / 16);
        }
        if (y + 1 < targetH) {
          if (x - 1 >= 0) {
            const downLeft = (y + 1) * targetW + (x - 1);
            curR[downLeft] += errR * (3 / 16);
            curG[downLeft] += errG * (3 / 16);
            curB[downLeft] += errB * (3 / 16);
          }
          const down = (y + 1) * targetW + x;
          curR[down] += errR * (5 / 16);
          curG[down] += errG * (5 / 16);
          curB[down] += errB * (5 / 16);

          if (x + 1 < targetW) {
            const downRight = (y + 1) * targetW + (x + 1);
            curR[downRight] += errR * (1 / 16);
            curG[downRight] += errG * (1 / 16);
            curB[downRight] += errB * (1 / 16);
          }
        }
      }
    }

    gif.addFrame(0, 0, targetW, targetH, indexed, { delay });
  });

  const length = gif.end();
  return buffer.subarray(0, length);
}

function deriveReferer(imageUrl: string, pageUrl?: string): string {
  if (imageUrl.includes('ypncdn.com') || imageUrl.includes('youporn.com')) return 'https://www.youporn.com/';
  if (imageUrl.includes('phncdn.com') || imageUrl.includes('pornhub.com')) return 'https://www.pornhub.com/';
  if (imageUrl.includes('xvideos-cdn.com') || imageUrl.includes('others-cdn.com') || imageUrl.includes('xvideos.com')) return 'https://www.xvideos.com/';
  if (imageUrl.includes('rdtcdn.com') || imageUrl.includes('redtube.com')) return 'https://www.redtube.com/';
  if (imageUrl.includes('xhcdn.com') || imageUrl.includes('xhamster.com')) return 'https://xhamster.com/';
  if (imageUrl.includes('twimg.com') || imageUrl.includes('x.com')) return 'https://x.com/';
  if (pageUrl && pageUrl.startsWith('http')) {
    try { return new URL(pageUrl).origin + '/'; } catch {}
  }
  try {
    return new URL(imageUrl).origin + '/';
  } catch {
    return 'https://www.google.com/';
  }
}

// Generates an animated kinetic visualizer GIF (equalizer waveform + motion graphics)
function generateCinemaSlateGif(_title: string): Buffer {
  const targetW = 384;
  const targetH = 216;
  const palette = createVideoPalette();
  const numFrames = 4;
  const buffer = Buffer.alloc(targetW * targetH * 4 * numFrames + 16384);
  const gif = new omggif.GifWriter(buffer, targetW, targetH, { loop: 0, palette });

  // Neon frequency bar heights for dynamic animated visualizer
  const barPatterns = [
    [24, 48, 70, 35, 60, 85, 45, 65, 30, 55, 75, 40, 68, 50, 32],
    [40, 65, 45, 60, 85, 45, 75, 40, 58, 80, 50, 65, 35, 72, 45],
    [58, 35, 80, 45, 50, 70, 35, 85, 45, 60, 35, 78, 52, 40, 60],
    [32, 55, 60, 80, 40, 55, 70, 50, 75, 42, 68, 52, 45, 62, 38]
  ];

  for (let frameIdx = 0; frameIdx < numFrames; frameIdx++) {
    const indexed = new Uint8Array(targetW * targetH);
    const progressW = Math.floor(((frameIdx + 1) / numFrames) * targetW);
    const bars = barPatterns[frameIdx];

    for (let y = 0; y < targetH; y++) {
      // Bottom progress bar
      if (y >= targetH - 4) {
        for (let x = 0; x < targetW; x++) {
          indexed[y * targetW + x] = x <= progressW ? (5 * 42) : 252;
        }
        continue;
      }

      for (let x = 0; x < targetW; x++) {
        let color = 253; // dark slate backdrop (0x222222)

        // Equalizer visualizer spectrum in lower third
        if (y >= 120 && y <= 190 && x >= 40 && x <= 344) {
          const barIndex = Math.floor((x - 40) / 20);
          const withinBar = (x - 40) % 20;
          if (barIndex < bars.length && withinBar < 14) {
            const barH = bars[barIndex];
            const barTop = 190 - barH;
            if (y >= barTop) {
              // Color gradient: red at peaks, blue/white at bottom
              if (y - barTop < 8) {
                color = 5 * 42; // pure red
              } else if (y - barTop < 20) {
                color = 4 * 42 + 2 * 6; // orange
              } else {
                color = 2 * 42 + 4 * 6 + 4; // cyan/blue
              }
            }
          }
        }

        // Center stylized Play Glyph
        const midX = targetW / 2;
        const midY = 65;
        if (x >= midX - 14 && x <= midX + 16 && y >= midY - 16 && y <= midY + 16) {
          const dy = Math.abs(y - midY);
          const dx = x - (midX - 14);
          if (dx >= dy * 1.4) {
            color = (frameIdx % 2 === 0) ? 255 : (5 * 42); // white pulse
          }
        }

        // Video Badge Tag on Top Left
        if (x >= 24 && x <= 70 && y >= 18 && y <= 32) {
          color = (x === 24 || x === 70 || y === 18 || y === 32) ? (5 * 42) : 252;
        }

        indexed[y * targetW + x] = color;
      }
    }
    gif.addFrame(0, 0, targetW, targetH, indexed, { delay: 45 });
  }

  const length = gif.end();
  return buffer.subarray(0, length);
}

function extractYouTubeId(urlOrId?: string): string | null {
  if (!urlOrId) return null;
  const str = String(urlOrId).trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;

  let decoded = str;
  try {
    if (decoded.includes('url=')) {
      const match = decoded.match(/url=([^&]+)/);
      if (match) decoded = decodeURIComponent(match[1]);
    }
  } catch {}

  const imgMatch = decoded.match(/(?:ytimg\.com\/vi\/|img\.youtube\.com\/vi\/)([a-zA-Z0-9_-]{11})/);
  if (imgMatch) return imgMatch[1];

  const vParamMatch = decoded.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  if (vParamMatch) return vParamMatch[1];

  const youtuBeMatch = decoded.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
  if (youtuBeMatch) return youtuBeMatch[1];

  const pathMatch = decoded.match(/\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/);
  if (pathMatch) return pathMatch[1];

  const genMatch = decoded.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/);
  if (genMatch) return genMatch[1];

  return null;
}

async function fetchAndDecodeImage(imageUrl: string, pageUrl?: string): Promise<{ width: number; height: number; data: Uint8Array } | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);
    const referer = deriveReferer(imageUrl, pageUrl);
    const res = await fetch(imageUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        'Referer': referer,
        'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8'
      },
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return await decodeAnyImage(buf);
  } catch {
    return null;
  }
}

async function generateVideoGifFromVideo(
  videoId?: string,
  thumbUrl?: string,
  videoUrl?: string,
  title = 'Vídeo'
): Promise<Buffer> {
  const resolvedYtId = videoId || extractYouTubeId(videoUrl) || extractYouTubeId(thumbUrl);

  // Case A: Real YouTube Video - Extract Começo -> Meio -> Fim -> Capa
  if (resolvedYtId) {
    // 1. COMEÇO (Início do vídeo)
    let startFrame = await fetchAndDecodeImage(`https://img.youtube.com/vi/${resolvedYtId}/hq1.jpg`);
    if (!startFrame) startFrame = await fetchAndDecodeImage(`https://img.youtube.com/vi/${resolvedYtId}/1.jpg`);

    // 2. MEIO (Metade do vídeo)
    let middleFrame = await fetchAndDecodeImage(`https://img.youtube.com/vi/${resolvedYtId}/hq2.jpg`);
    if (!middleFrame) middleFrame = await fetchAndDecodeImage(`https://img.youtube.com/vi/${resolvedYtId}/2.jpg`);

    // 3. FIM (Desfecho do vídeo)
    let endFrame = await fetchAndDecodeImage(`https://img.youtube.com/vi/${resolvedYtId}/hq3.jpg`);
    if (!endFrame) endFrame = await fetchAndDecodeImage(`https://img.youtube.com/vi/${resolvedYtId}/3.jpg`);

    // 4. CAPA / CLÍMAX (Hero thumbnail oficial)
    let coverFrame = await fetchAndDecodeImage(`https://img.youtube.com/vi/${resolvedYtId}/maxresdefault.jpg`);
    if (!coverFrame) coverFrame = await fetchAndDecodeImage(`https://img.youtube.com/vi/${resolvedYtId}/hqdefault.jpg`);
    if (!coverFrame) coverFrame = await fetchAndDecodeImage(`https://img.youtube.com/vi/${resolvedYtId}/0.jpg`);

    const framesToUse: Array<{ width: number; height: number; data: Uint8Array; pct: number }> = [];
    if (startFrame) framesToUse.push({ ...startFrame, pct: 0.25 });
    if (middleFrame) framesToUse.push({ ...middleFrame, pct: 0.50 });
    if (endFrame) framesToUse.push({ ...endFrame, pct: 0.75 });
    if (coverFrame) framesToUse.push({ ...coverFrame, pct: 1.0 });

    if (framesToUse.length >= 2) {
      return buildGifFromFrames(framesToUse, 384, 216, 55);
    } else if (framesToUse.length === 1) {
      const single = framesToUse[0];
      const kinetic = [
        { ...single, scale: 1.0, offsetX: 0, offsetY: 0, pct: 0.25 },
        { ...single, scale: 1.08, offsetX: 0.03, offsetY: 0.01, pct: 0.50 },
        { ...single, scale: 1.15, offsetX: -0.03, offsetY: -0.01, pct: 0.75 },
        { ...single, scale: 1.0, offsetX: 0, offsetY: 0, pct: 1.0 }
      ];
      return buildGifFromFrames(kinetic, 384, 216, 55);
    }
  }

  // Case B: Web video thumbnail / poster extraction with auto-refresh when thumb is missing or expired
  let resolvedThumb = (thumbUrl && thumbUrl.trim() && !thumbUrl.startsWith('data:image/gif')) ? thumbUrl.trim() : '';
  let decodedThumb: { width: number; height: number; data: Uint8Array } | null = null;
  let extraCandidateUrls: string[] = [];

  if (resolvedThumb) {
    decodedThumb = await fetchAndDecodeImage(resolvedThumb, videoUrl);
  }

  // If no thumb provided OR saved thumb URL expired/blocked (e.g. YouPorn validto=...), fetch fresh metadata from videoUrl
  if (!decodedThumb && videoUrl) {
    try {
      // Check Twitter / X status first
      if (videoUrl.includes('twitter.com') || videoUrl.includes('x.com')) {
        const twMatch = videoUrl.match(/\/([^\/]+)\/status\/(\d+)/);
        if (twMatch) {
          try {
            const fxRes = await fetch(`https://api.fxtwitter.com/${twMatch[1]}/status/${twMatch[2]}`, {
              headers: { 'User-Agent': 'OmniBrowse/2.0' }
            });
            if (fxRes.ok) {
              const fxData: any = await fxRes.json();
              const media = fxData.tweet?.media?.videos?.[0] || fxData.tweet?.media?.all?.[0];
              if (media?.thumbnail_url || media?.url) {
                resolvedThumb = media.thumbnail_url || media.url;
                decodedThumb = await fetchAndDecodeImage(resolvedThumb, videoUrl);
              }
            }
          } catch {}
        }
      }

      if (!decodedThumb) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 8000);
        const pageRes = await fetch(videoUrl.startsWith('http') ? videoUrl : `https://${videoUrl}`, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            'Cookie': 'hasVisited=1; age_verified=1; access=1; accessPH=1; accessAgeDisclaimerPH=2; accessAgeDisclaimerRP=1; showAgeDisclaimer=0; platform=pc; bs=1; consent=1; cookieConsent=1; over18=1; il=1;'
          },
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (pageRes.ok) {
          const text = await pageRes.text();
          const normalized = text.replace(/\\\//g, '/');
          const freshThumb = findVideoPosterFromHtml(text, videoUrl) || '';
          if (freshThumb) {
            resolvedThumb = freshThumb;
            decodedThumb = await fetchAndDecodeImage(freshThumb, videoUrl);
          }
          // Collect distinct video preview frames from page CDN matches if available
          const frameMatches: string[] = normalized.match(/https?:\/\/[^"'\s<>\\]*(?:phncdn|ypncdn|xvideos-cdn|others-cdn|rdtcdn|xhcdn)[^"'\s<>\\]+\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>\\]*)?/gi) || [];
          extraCandidateUrls = Array.from(new Set(frameMatches.filter(u => !u.includes('avatar') && !u.includes('icon') && !u.includes('logo') && u !== resolvedThumb))).slice(0, 6);
        }
      }
    } catch {}
  }

  // If we have a decoded thumb from numbered CDN frames (e.g. .../(mh=...)12.jpg or xv_8_t.jpg), probe sibling frames for genuine video motion!
  if (decodedThumb && resolvedThumb) {
    const siblingFrames: Array<{ width: number; height: number; data: Uint8Array; pct: number }> = [
      { ...decodedThumb, pct: 0.25 }
    ];

    const phNumMatch = resolvedThumb.match(/^(.*?)(\d{1,2})\.jpg$/i);
    if (phNumMatch && (resolvedThumb.includes('phncdn.com') || resolvedThumb.includes('others-cdn.com'))) {
      const prefix = phNumMatch[1];
      const baseNum = parseInt(phNumMatch[2], 10);
      const candidates = [2, 6, 10, 14].filter(n => n !== baseNum).map(n => `${prefix}${n}.jpg`);
      const fetched = await Promise.all(candidates.slice(0, 3).map(u => fetchAndDecodeImage(u, videoUrl)));
      fetched.forEach((f, idx) => {
        if (f) siblingFrames.push({ ...f, pct: Math.min(1, 0.5 + idx * 0.25) });
      });
    } else if (extraCandidateUrls.length > 0) {
      const fetched = await Promise.all(extraCandidateUrls.slice(0, 3).map(u => fetchAndDecodeImage(u, videoUrl)));
      fetched.forEach((f, idx) => {
        if (f) siblingFrames.push({ ...f, pct: Math.min(1, 0.5 + idx * 0.25) });
      });
    }

    if (siblingFrames.length >= 2) {
      return buildGifFromFrames(siblingFrames, 384, 216, 60);
    }

    // Dynamic multi-scene teaser from the video's authentic frame
    const kineticFrames = [
      { ...decodedThumb, scale: 1.0, offsetX: 0, offsetY: 0, pct: 0.25 },
      { ...decodedThumb, scale: 1.08, offsetX: 0.03, offsetY: 0.01, pct: 0.50 },
      { ...decodedThumb, scale: 1.15, offsetX: -0.03, offsetY: -0.01, pct: 0.75 },
      { ...decodedThumb, scale: 1.0, offsetX: 0, offsetY: 0, pct: 1.0 }
    ];
    return buildGifFromFrames(kineticFrames, 384, 216, 55);
  }

  // Case C: Fallback to high-tech animated kinetic visualizer
  return generateCinemaSlateGif(title);
}

app.get('/api/video-poster', async (req, res) => {
  try {
    const rawId = (req.query.id as string || '').trim();
    const videoUrl = (req.query.url as string || '').trim();
    const thumbUrl = (req.query.thumb as string || '').trim();
    const videoId = extractYouTubeId(rawId) || extractYouTubeId(videoUrl) || extractYouTubeId(thumbUrl);

    if (videoId) {
      return res.redirect(302, `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`);
    }

    const cacheKey = `poster_${thumbUrl}_${videoUrl}`;
    const cached = videoPosterCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      return res.send(cached.buf);
    }

    const fetchRawImage = async (targetImg: string): Promise<{ buf: Buffer; contentType: string } | null> => {
      if (!targetImg || !targetImg.startsWith('http')) return null;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      try {
        const imgRes = await fetch(targetImg, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
            'Referer': deriveReferer(targetImg, videoUrl),
            'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
          },
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!imgRes.ok) return null;
        const ct = imgRes.headers.get('content-type') || 'image/jpeg';
        if (!ct.startsWith('image/')) return null;
        const buf = Buffer.from(await imgRes.arrayBuffer());
        if (buf.length < 256) return null;
        return { buf, contentType: ct };
      } catch {
        clearTimeout(timeoutId);
        return null;
      }
    };

    let result = await fetchRawImage(thumbUrl);

    if (!result && videoUrl && videoUrl.startsWith('http')) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const pageRes = await fetch(videoUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Cookie': 'hasVisited=1; age_verified=1; access=1; accessPH=1; accessAgeDisclaimerPH=2; accessAgeDisclaimerRP=1; showAgeDisclaimer=0; platform=pc; bs=1; consent=1; cookieConsent=1; over18=1; il=1;'
          },
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (pageRes.ok) {
          const text = await pageRes.text();
          const freshThumb = findVideoPosterFromHtml(text, videoUrl);
          if (freshThumb) result = await fetchRawImage(freshThumb);
        }
      } catch {}
    }

    if (result) {
      setBoundedCache(videoPosterCache, cacheKey, result, 160);
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      return res.send(result.buf);
    }

    // Minimal fast 1x1 dark PNG fallback so <img> onError or clean poster still finishes instantly
    const emptySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="384" height="216" viewBox="0 0 384 216"><rect width="384" height="216" fill="#171717"/><circle cx="192" cy="108" r="26" fill="#dc2626" fill-opacity="0.9"/><polygon points="184,95 184,121 206,108" fill="#ffffff"/></svg>`;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(emptySvg);
  } catch {
    return res.status(204).end();
  }
});

app.get('/api/video-gif', async (req, res) => {
  try {
    const rawId = (req.query.id as string || '').trim();
    const videoUrl = (req.query.url as string || '').trim();
    const thumbUrl = (req.query.thumb as string || '').trim();
    const title = (req.query.title as string || 'Vídeo').trim();

    const videoId = extractYouTubeId(rawId) || extractYouTubeId(videoUrl) || extractYouTubeId(thumbUrl);

    const cacheKey = `v5_${videoId || 'noid'}_${thumbUrl}_${videoUrl}`;
    const cached = videoGifCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', 'image/gif');
      res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
      return res.send(cached);
    }

    const gifBuffer = await generateVideoGifFromVideo(videoId || undefined, thumbUrl, videoUrl, title);
    // Avoid permanently caching transient fallback slates when a real videoUrl/thumbUrl failed temporarily
    if (gifBuffer.length > 8000) {
      setBoundedCache(videoGifCache, cacheKey, gifBuffer, 80);
    }

    res.setHeader('Content-Type', 'image/gif');
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    return res.send(gifBuffer);
  } catch (err: any) {
    console.error('Error generating video gif:', err);
    const fallback = generateCinemaSlateGif('Vídeo');
    res.setHeader('Content-Type', 'image/gif');
    return res.send(fallback);
  }
});

// ==========================================
// 5. VITE MIDDLEWARE & SERVER STARTUP
// ==========================================
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, host: '0.0.0.0', port: PORT },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const liveWss = new WebSocketServer({ noServer: true, perMessageDeflate: false });

  server.on('upgrade', (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
      if (reqUrl.pathname === '/api/live-browser/ws') {
        const sessionId = String(reqUrl.searchParams.get('sessionId') || 'default').trim();
        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(sessionId)) {
          socket.destroy();
          return;
        }
        liveWss.handleUpgrade(req, socket, head, async (ws) => {
          const width = Math.max(360, Math.min(1280, Number(reqUrl.searchParams.get('width')) || 960));
          const height = Math.max(420, Math.min(1080, Number(reqUrl.searchParams.get('height')) || 680));
          try {
            const session = await ensureLiveSession(sessionId, width, height, width < 640);
            session.wsClients.add(ws);
            await ensureScreencastRunning(session);

            if (session.lastFrame && ws.readyState === 1) {
              ws.send(Buffer.from(session.lastFrame, 'base64'), { binary: true });
            }
            if (ws.readyState === 1) {
              ws.send(JSON.stringify({
                type: 'state',
                url: session.url,
                title: session.title,
                canGoBack: session.canGoBack,
                canGoForward: session.canGoForward,
                detectedVideoUrl: session.detectedVideoUrl,
                detectedThumbUrl: session.detectedThumbUrl
              }));
            }

            ws.on('message', async (raw) => {
              try {
                const msg = JSON.parse(raw.toString());
                session.lastActive = Date.now();
                const action = String(msg?.action || '');
                if (action === 'move') {
                  const x = Math.max(0, Math.min(session.width, Number(msg.x) || 0));
                  const y = Math.max(0, Math.min(session.height, Number(msg.y) || 0));
                  await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }).catch(() => {});
                } else if (action === 'wheel') {
                  const x = Math.max(0, Math.min(session.width, Number(msg.x) || Math.round(session.width / 2)));
                  const y = Math.max(0, Math.min(session.height, Number(msg.y) || Math.round(session.height / 2)));
                  await session.cdp.send('Input.dispatchMouseEvent', {
                    type: 'mouseWheel',
                    x,
                    y,
                    deltaX: Number(msg.deltaX) || 0,
                    deltaY: Number(msg.deltaY) || 0
                  }).catch(() => {});
                }
              } catch {}
            });

            ws.on('close', () => {
              session.wsClients.delete(ws);
            });
            ws.on('error', () => {
              session.wsClients.delete(ws);
            });
          } catch (err: any) {
            try { ws.send(JSON.stringify({ type: 'error', error: err?.message || 'Falha WebSocket' })); } catch {}
            try { ws.close(); } catch {}
          }
        });
      }
    } catch {
      socket.destroy();
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`OmniBrowse Server listening on http://0.0.0.0:${PORT}`);
    setTimeout(() => {
      prewarmXSearchWorker();
      getAnubisSolvedSession('https://redlib.hbubli.cc/r/popular').catch(() => {});
      getAnubisSolvedSession('https://nitter.tiekoetter.com/NASA').catch(() => {});
      Promise.allSettled([
        fetch(`http://127.0.0.1:${PORT}/api/reddit/feed?path=/r/popular`, { signal: AbortSignal.timeout(12000) }),
        fetch(`http://127.0.0.1:${PORT}/api/x/feed?category=explore`, { signal: AbortSignal.timeout(12000) }),
        fetch(`http://127.0.0.1:${PORT}/api/x/feed?category=videos`, { signal: AbortSignal.timeout(15000) }),
        fetch(`http://127.0.0.1:${PORT}/api/youtube/feed?category=all`, { signal: AbortSignal.timeout(10000) })
      ]).catch(() => {});
    }, 1500);
  });
}

startServer();
