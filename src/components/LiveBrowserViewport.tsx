import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  Keyboard,
  Send,
  Maximize,
  Minimize,
  Play,
  Star,
  X,
  Lock,
  Shield,
  Film,
  Loader2
} from 'lucide-react';
import { VideoBookmark } from '../types';
import { VideoMetadata } from '../services/videoService';

interface FocusedInputInfo {
  isInput: boolean;
  tagName?: string;
  inputType?: string;
  placeholder?: string;
  value?: string;
  isContentEditable?: boolean;
}

interface LiveBrowserViewportProps {
  sessionId: string;
  url: string;
  title: string;
  isAppFullscreen?: boolean;
  isVideoBookmarked?: boolean;
  isLinkBookmarked?: boolean;
  isXSite?: boolean;
  onSetAppFullscreen?: (active: boolean) => void;
  onUrlChange?: (url: string, title?: string) => void;
  onBookmarkVideo?: (meta: VideoMetadata, ts?: number) => void;
  onBookmarkLink?: (url: string, title: string) => void;
  onPlayVideoModal?: (video: VideoBookmark) => void;
  onExitRealMode?: () => void;
}

export const LiveBrowserViewport: React.FC<LiveBrowserViewportProps> = ({
  sessionId,
  url,
  title,
  isAppFullscreen = false,
  isVideoBookmarked = false,
  isLinkBookmarked = false,
  isXSite = false,
  onSetAppFullscreen,
  onUrlChange,
  onBookmarkVideo,
  onBookmarkLink,
  onPlayVideoModal,
  onExitRealMode
}) => {
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [liveUrl, setLiveUrl] = useState<string>(url);
  const [liveTitle, setLiveTitle] = useState<string>(title);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string>('Iniciando navegador real no app...');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [detectedVideoUrl, setDetectedVideoUrl] = useState<string | null>(null);
  const [detectedThumbUrl, setDetectedThumbUrl] = useState<string>('');
  const [focusedInput, setFocusedInput] = useState<FocusedInputInfo | null>(null);
  const [showKeyboardBar, setShowKeyboardBar] = useState(false);
  const [inputDraft, setInputDraft] = useState('');
  const [inlineVideoOpen, setInlineVideoOpen] = useState(false);
  const [localFullscreen, setLocalFullscreen] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pendingBlobRef = useRef<Blob | null>(null);
  const decodingRef = useRef<boolean>(false);
  const hasFirstFrameRef = useRef<boolean>(false);
  const lastMoveSentAtRef = useRef<number>(0);
  const keyboardInputRef = useRef<HTMLInputElement>(null);
  const inlineVideoRef = useRef<HTMLVideoElement>(null);
  const lastNavigatedPropUrlRef = useRef<string>('');
  const liveUrlRef = useRef<string>(url);
  const latestViewportSizeRef = useRef<{ width: number; height: number }>({ width: 960, height: 680 });
  const inputQueueRef = useRef<Promise<any>>(Promise.resolve());
  const lastFocusedSignatureRef = useRef<string>('');
  const draftSyncTimerRef = useRef<any>(null);
  const lastTouchEndAtRef = useRef<number>(0);
  const wheelAccRef = useRef<{ x: number; y: number; dx: number; dy: number; timer: any }>({ x: 200, y: 200, dx: 0, dy: 0, timer: null });

  const onUrlChangeRef = useRef(onUrlChange);
  onUrlChangeRef.current = onUrlChange;
  const onSetAppFullscreenRef = useRef(onSetAppFullscreen);
  onSetAppFullscreenRef.current = onSetAppFullscreen;

  const touchStateRef = useRef<{
    startX: number;
    startY: number;
    lastY: number;
    lastX: number;
    moved: boolean;
    active: boolean;
  }>({ startX: 0, startY: 0, lastY: 0, lastX: 0, moved: false, active: false });

  const isFullscreen = isAppFullscreen || localFullscreen;

  const getStageSize = useCallback(() => {
    const el = stageRef.current;
    if (!el) return { width: 960, height: 680 };
    const rect = el.getBoundingClientRect();
    const w = Math.max(360, Math.min(1280, Math.round(rect.width)));
    const h = Math.max(420, Math.min(1080, Math.round(rect.height)));
    latestViewportSizeRef.current = { width: w, height: h };
    return { width: w, height: h };
  }, []);

  // Hardware-accelerated Blob -> ImageBitmap -> Canvas frame pipeline (zero <img> base64 decode jank)
  const paintNextBlob = useCallback(() => {
    if (decodingRef.current || !pendingBlobRef.current) return;
    const blob = pendingBlobRef.current;
    pendingBlobRef.current = null;
    decodingRef.current = true;

    const finishPaint = (drawable: CanvasImageSource, w: number, h: number) => {
      const canvas = canvasRef.current;
      if (canvas && w > 0 && h > 0) {
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx) {
          ctx.drawImage(drawable, 0, 0, w, h);
        }
      }
      if (!hasFirstFrameRef.current) {
        hasFirstFrameRef.current = true;
        setHasFirstFrame(true);
      }
      setIsLoading(false);
      setErrorMessage(null);
      decodingRef.current = false;
      if (pendingBlobRef.current) {
        requestAnimationFrame(paintNextBlob);
      }
    };

    if (typeof createImageBitmap === 'function') {
      createImageBitmap(blob)
        .then((bitmap) => {
          finishPaint(bitmap, bitmap.width, bitmap.height);
          try { bitmap.close(); } catch {}
        })
        .catch(() => {
          decodingRef.current = false;
        });
    } else {
      const objUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        finishPaint(img, img.naturalWidth || 960, img.naturalHeight || 680);
        URL.revokeObjectURL(objUrl);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        decodingRef.current = false;
      };
      img.src = objUrl;
    }
  }, []);

  const enqueueBinaryFrame = useCallback((blob: Blob) => {
    pendingBlobRef.current = blob;
    if (!decodingRef.current) {
      requestAnimationFrame(paintNextBlob);
    }
  }, [paintNextBlob]);

  const applyServerState = useCallback((msg: any) => {
    if (msg.url && msg.url !== 'about:blank') {
      liveUrlRef.current = msg.url;
      setLiveUrl(msg.url);
      if (msg.url !== lastNavigatedPropUrlRef.current) {
        lastNavigatedPropUrlRef.current = msg.url;
        onUrlChangeRef.current?.(msg.url, msg.title);
      }
    }
    if (msg.title) setLiveTitle(msg.title);
    if (typeof msg.canGoBack === 'boolean') setCanGoBack(msg.canGoBack);
    if (typeof msg.canGoForward === 'boolean') setCanGoForward(msg.canGoForward);
    if (msg.detectedVideoUrl !== undefined) {
      setDetectedVideoUrl(msg.detectedVideoUrl || null);
    }
    if (msg.detectedThumbUrl !== undefined) {
      setDetectedThumbUrl(msg.detectedThumbUrl || '');
    }
    if (msg.focusedInput) {
      setFocusedInput(msg.focusedInput);
    }
  }, []);

  const executeInput = useCallback(async (payload: Record<string, any>) => {
    // Fast-path: send high-frequency pointer/scroll events directly over open WebSocket
    const ws = wsRef.current;
    if (
      ws &&
      ws.readyState === WebSocket.OPEN &&
      (payload.action === 'wheel' || payload.action === 'move')
    ) {
      try {
        ws.send(JSON.stringify({ sessionId, ...payload }));
        return null;
      } catch {}
    }

    try {
      const res = await fetch('/api/live-browser/input', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, ...payload })
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data.focusedInput) {
        setFocusedInput(data.focusedInput);
        if (data.focusedInput.isInput) {
          setShowKeyboardBar(true);
          const sig = `${data.focusedInput.tagName || ''}:${data.focusedInput.inputType || ''}:${data.focusedInput.placeholder || ''}`;
          if (payload.action === 'click' || sig !== lastFocusedSignatureRef.current) {
            lastFocusedSignatureRef.current = sig;
            if (typeof data.focusedInput.value === 'string') {
              setInputDraft(data.focusedInput.value);
            }
          }
        }
      }
      if (data.detectedVideoUrl !== undefined) {
        setDetectedVideoUrl(data.detectedVideoUrl || null);
      }
      if (data.url && data.url !== liveUrlRef.current && data.url !== 'about:blank') {
        liveUrlRef.current = data.url;
        setLiveUrl(data.url);
        lastNavigatedPropUrlRef.current = data.url;
        onUrlChangeRef.current?.(data.url, data.title);
      }
      return data;
    } catch {
      return null;
    }
  }, [sessionId]);

  const sendInput = useCallback((payload: Record<string, any>) => {
    if (payload.action === 'wheel' || payload.action === 'move') {
      return executeInput(payload);
    }
    const next = inputQueueRef.current.then(() => executeInput(payload), () => executeInput(payload));
    inputQueueRef.current = next;
    return next;
  }, [executeInput]);

  // Connect via low-latency binary WebSocket with automatic SSE fallback
  useEffect(() => {
    let disposed = false;
    let es: EventSource | null = null;
    let wsOpened = false;
    let reconnectTimer: any = null;
    const { width, height } = getStageSize();

    const startSseFallback = () => {
      if (disposed || es) return;
      es = new EventSource(
        `/api/live-browser/stream?sessionId=${encodeURIComponent(sessionId)}&width=${width}&height=${height}`
      );
      es.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'frame' && msg.frame) {
            const binaryStr = atob(msg.frame);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
            enqueueBinaryFrame(new Blob([bytes], { type: 'image/jpeg' }));
          } else if (msg.type === 'state') {
            applyServerState(msg);
          } else if (msg.type === 'error') {
            setErrorMessage(msg.error || 'Erro ao carregar sessão real.');
            setIsLoading(false);
          }
        } catch {}
      };
    };

    const connectWs = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/api/live-browser/ws?sessionId=${encodeURIComponent(sessionId)}&width=${width}&height=${height}`;
      try {
        const ws = new WebSocket(wsUrl);
        ws.binaryType = 'blob';
        wsRef.current = ws;

        ws.onopen = () => {
          wsOpened = true;
          if (es) {
            es.close();
            es = null;
          }
        };

        ws.onmessage = (ev) => {
          if (ev.data instanceof Blob) {
            enqueueBinaryFrame(ev.data);
            return;
          }
          try {
            const msg = JSON.parse(String(ev.data));
            if (msg.type === 'state') {
              applyServerState(msg);
            } else if (msg.type === 'error') {
              setErrorMessage(msg.error || 'Erro ao carregar sessão real.');
              setIsLoading(false);
            }
          } catch {}
        };

        ws.onerror = () => {
          if (!wsOpened && !disposed) {
            startSseFallback();
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) wsRef.current = null;
          if (disposed) return;
          if (!wsOpened) {
            startSseFallback();
          } else {
            reconnectTimer = setTimeout(connectWs, 1200);
          }
        };
      } catch {
        startSseFallback();
      }
    };

    connectWs();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        try { wsRef.current.close(); } catch {}
        wsRef.current = null;
      }
      if (es) {
        es.close();
        es = null;
      }
      if (draftSyncTimerRef.current) clearTimeout(draftSyncTimerRef.current);
      if (wheelAccRef.current.timer) clearTimeout(wheelAccRef.current.timer);
    };
  }, [sessionId, getStageSize, enqueueBinaryFrame, applyServerState]);

  // Navigate only when external `url` prop truly changes to a different destination
  useEffect(() => {
    if (!url || url === 'about:home' || url === 'about:blank') return;
    if (url === lastNavigatedPropUrlRef.current) return;
    lastNavigatedPropUrlRef.current = url;
    liveUrlRef.current = url;

    const { width, height } = getStageSize();
    setIsLoading(true);
    setErrorMessage(null);
    setStatusMessage(isXSite ? 'Conectando ao X (Twitter) integrado...' : 'Carregando navegador real...');

    fetch('/api/live-browser/navigate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        url,
        width,
        height,
        mobile: width < 640
      })
    })
      .then(r => r.json())
      .then(data => {
        if (!data.success) {
          setErrorMessage(data.error || 'Falha ao iniciar página');
          setIsLoading(false);
          return;
        }
        if (data.url && data.url !== 'about:blank') {
          liveUrlRef.current = data.url;
          setLiveUrl(data.url);
          lastNavigatedPropUrlRef.current = data.url;
          onUrlChangeRef.current?.(data.url, data.title);
        }
        if (data.title) setLiveTitle(data.title);
        if (data.detectedVideoUrl) setDetectedVideoUrl(data.detectedVideoUrl);
        if (data.detectedThumbUrl) setDetectedThumbUrl(data.detectedThumbUrl);
        setIsLoading(false);
      })
      .catch((err) => {
        setErrorMessage(err?.message || 'Erro de conexão com o motor integrado.');
        setIsLoading(false);
      });
  }, [sessionId, url, isXSite, getStageSize]);

  // Keep Chromium viewport matched on genuine container resize
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let timer: any = null;
    let lastW = latestViewportSizeRef.current.width;
    let lastH = latestViewportSizeRef.current.height;
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const { width, height } = getStageSize();
        if (Math.abs(width - lastW) >= 6 || Math.abs(height - lastH) >= 6) {
          lastW = width;
          lastH = height;
          sendInput({ action: 'resize', width, height, mobile: width < 640 });
        }
      }, 240);
    });
    ro.observe(el);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, [getStageSize, sendInput]);

  const mapCoords = (clientX: number, clientY: number) => {
    const target = canvasRef.current || stageRef.current;
    if (!target) return { x: 100, y: 100 };
    const rect = target.getBoundingClientRect();
    const { width, height } = latestViewportSizeRef.current;
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const relY = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    return {
      x: Math.round(relX * width),
      y: Math.round(relY * height)
    };
  };

  const queueWheelDelta = useCallback((x: number, y: number, deltaX: number, deltaY: number) => {
    const acc = wheelAccRef.current;
    acc.x = x;
    acc.y = y;
    acc.dx += deltaX;
    acc.dy += deltaY;
    if (!acc.timer) {
      acc.timer = setTimeout(() => {
        const sendDx = Math.round(acc.dx);
        const sendDy = Math.round(acc.dy);
        const sx = acc.x;
        const sy = acc.y;
        acc.dx = 0;
        acc.dy = 0;
        acc.timer = null;
        if (sendDx !== 0 || sendDy !== 0) {
          executeInput({ action: 'wheel', x: sx, y: sy, deltaX: sendDx, deltaY: sendDy });
        }
      }, 24);
    }
  }, [executeInput]);

  const handleMouseClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - lastTouchEndAtRef.current < 500) return;
    if (!showKeyboardBar) {
      stageRef.current?.focus();
    }
    const { x, y } = mapCoords(e.clientX, e.clientY);
    sendInput({ action: 'click', x, y });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const now = Date.now();
    if (now - lastMoveSentAtRef.current < 45) return;
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    lastMoveSentAtRef.current = now;
    const { x, y } = mapCoords(e.clientX, e.clientY);
    executeInput({ action: 'move', x, y });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const { x, y } = mapCoords(e.clientX, e.clientY);
    queueWheelDelta(x, y, e.deltaX, e.deltaY);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStateRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      lastX: t.clientX,
      lastY: t.clientY,
      moved: false,
      active: true
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStateRef.current.active || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - touchStateRef.current.lastX;
    const dy = t.clientY - touchStateRef.current.lastY;
    const totalDist = Math.hypot(t.clientX - touchStateRef.current.startX, t.clientY - touchStateRef.current.startY);
    if (totalDist > 8) {
      touchStateRef.current.moved = true;
    }
    touchStateRef.current.lastX = t.clientX;
    touchStateRef.current.lastY = t.clientY;
    if (touchStateRef.current.moved) {
      const { x, y } = mapCoords(t.clientX, t.clientY);
      queueWheelDelta(x, y, -dx * 1.4, -dy * 1.6);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStateRef.current.active) return;
    lastTouchEndAtRef.current = Date.now();
    const wasMoved = touchStateRef.current.moved;
    touchStateRef.current.active = false;
    if (!wasMoved) {
      const t = e.changedTouches[0];
      if (t) {
        const { x, y } = mapCoords(t.clientX, t.clientY);
        sendInput({ action: 'click', x, y });
      }
    }
  };

  const handleStageKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return;
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Enter' || e.key === 'Tab' || e.key === 'Escape' || e.key.startsWith('Arrow')) {
      e.preventDefault();
      sendInput({ action: 'key', key: e.key });
    } else if (e.key.length === 1) {
      e.preventDefault();
      sendInput({ action: 'type', text: e.key });
    }
  };

  const handleStagePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const txt = e.clipboardData?.getData('text');
    if (txt) {
      e.preventDefault();
      sendInput({ action: 'type', text: txt });
    }
  };

  const handleDraftChange = (val: string) => {
    setInputDraft(val);
    if (draftSyncTimerRef.current) clearTimeout(draftSyncTimerRef.current);
    draftSyncTimerRef.current = setTimeout(() => {
      draftSyncTimerRef.current = null;
      sendInput({ action: 'setValue', text: val });
    }, 85);
  };

  const handleSendKeyboardSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (draftSyncTimerRef.current) {
      clearTimeout(draftSyncTimerRef.current);
      draftSyncTimerRef.current = null;
    }
    sendInput({ action: 'setValue', text: inputDraft, pressEnter: true });
    setInputDraft('');
    lastFocusedSignatureRef.current = '';
    setShowKeyboardBar(false);
  };

  const toggleInlineVideoFullscreen = () => {
    const next = !isFullscreen;
    setLocalFullscreen(next);
    onSetAppFullscreenRef.current?.(next);
    const vid = inlineVideoRef.current as any;
    if (next && vid) {
      if (vid.webkitEnterFullscreen) {
        try { vid.webkitEnterFullscreen(); } catch {}
      } else if (vid.requestFullscreen) {
        vid.requestFullscreen().catch(() => {});
      }
    }
  };

  const handleOpenVideoPlayer = () => {
    if (detectedVideoUrl) {
      setInlineVideoOpen(true);
    } else if (onPlayVideoModal) {
      onPlayVideoModal({
        id: `live-vid-${Date.now()}`,
        type: 'video',
        url: liveUrl,
        title: liveTitle || 'Vídeo',
        thumbnailUrl: detectedThumbUrl,
        channelOrAuthor: isXSite ? 'X (Twitter)' : liveTitle,
        tags: ['Vídeo', isXSite ? 'X' : 'Web'],
        createdAt: Date.now()
      });
    }
  };

  return (
    <div className="w-full h-full flex flex-col bg-[#000000] text-neutral-100 relative overflow-hidden">
      {!isFullscreen && (
        <div className="h-11 px-3 border-b border-neutral-800 bg-[#0d0f12] flex items-center justify-between gap-2 shrink-0 select-none">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              onClick={() => sendInput({ action: 'back' })}
              disabled={!canGoBack}
              className={`p-1.5 rounded-lg transition-colors ${canGoBack ? 'hover:bg-neutral-800 text-neutral-200' : 'text-neutral-600 cursor-not-allowed'}`}
              title="Voltar dentro da página"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => sendInput({ action: 'forward' })}
              disabled={!canGoForward}
              className={`p-1.5 rounded-lg transition-colors ${canGoForward ? 'hover:bg-neutral-800 text-neutral-200' : 'text-neutral-600 cursor-not-allowed'}`}
              title="Avançar"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                setIsLoading(true);
                sendInput({ action: 'reload' });
              }}
              className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-300 transition-colors"
              title="Recarregar"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-sky-400' : ''}`} />
            </button>

            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs text-neutral-300 max-w-xs truncate">
              <Lock className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="truncate">{liveUrl}</span>
            </div>

            {isXSite && (
              <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[11px] font-semibold">
                <Shield className="w-3 h-3" />
                X Integrado (Sem Redirecionamento)
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {detectedVideoUrl && (
              <button
                onClick={handleOpenVideoPlayer}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-md transition-colors"
                title="Assistir vídeo detectado com áudio e tela cheia"
              >
                <Play className="w-3.5 h-3.5 fill-white" />
                <span>Assistir Vídeo</span>
              </button>
            )}

            <button
              onClick={() => {
                const next = !showKeyboardBar;
                setShowKeyboardBar(next);
                if (next) {
                  setTimeout(() => keyboardInputRef.current?.focus(), 0);
                }
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                showKeyboardBar || focusedInput?.isInput
                  ? 'bg-sky-600 text-white shadow-md'
                  : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-200'
              }`}
              title="Abrir barra de digitação (útil para login, senha e código SMS)"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>Digitar</span>
            </button>

            {detectedVideoUrl && onBookmarkVideo && (
              <button
                onClick={() => onBookmarkVideo({
                  isVideo: true,
                  type: isXSite ? 'x' : 'generic_video',
                  title: liveTitle || 'Vídeo salvo',
                  url: liveUrl,
                  thumbnailUrl: detectedThumbUrl,
                  previewGifUrl: `/api/video-gif?url=${encodeURIComponent(liveUrl)}&thumb=${encodeURIComponent(detectedThumbUrl)}&title=${encodeURIComponent(liveTitle || 'Vídeo salvo')}`,
                  previewFrames: detectedThumbUrl ? [detectedThumbUrl] : [],
                  channelOrAuthor: isXSite ? 'X (Twitter)' : liveTitle,
                  duration: '0:45',
                  resolution: '1080p'
                })}
                className={`p-1.5 rounded-lg transition-colors ${
                  isVideoBookmarked ? 'bg-red-600 text-white' : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300'
                }`}
                title="Favoritar Vídeo"
              >
                <Film className="w-3.5 h-3.5" />
              </button>
            )}

            {onBookmarkLink && (
              <button
                onClick={() => onBookmarkLink(liveUrl, liveTitle || liveUrl)}
                className={`p-1.5 rounded-lg transition-colors ${
                  isLinkBookmarked ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40' : 'hover:bg-neutral-800 text-neutral-400 hover:text-amber-400'
                }`}
                title="Favoritar Página"
              >
                <Star className={`w-3.5 h-3.5 ${isLinkBookmarked ? 'fill-amber-400' : ''}`} />
              </button>
            )}

            {!isXSite && onExitRealMode && (
              <button
                onClick={onExitRealMode}
                className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-medium transition-colors"
                title="Voltar ao modo padrão"
              >
                Modo Padrão
              </button>
            )}
          </div>
        </div>
      )}

      <div
        ref={stageRef}
        tabIndex={0}
        onClick={handleMouseClick}
        onMouseMove={handleMouseMove}
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onKeyDown={handleStageKeyDown}
        onPaste={handleStagePaste}
        className="flex-1 w-full h-full relative bg-black flex items-center justify-center overflow-hidden outline-none cursor-pointer touch-none"
      >
        {!isFullscreen && showKeyboardBar && (
          <form
            onSubmit={handleSendKeyboardSubmit}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            className="absolute bottom-0 left-0 right-0 z-30 px-2.5 py-2 bg-neutral-900/95 backdrop-blur-md border-t border-sky-500/50 flex items-center gap-1.5 shadow-2xl"
          >
            <Keyboard className="w-4 h-4 text-sky-400 shrink-0" />
            <input
              ref={keyboardInputRef}
              type={focusedInput?.inputType === 'password' ? 'password' : 'text'}
              value={inputDraft}
              onChange={(e) => handleDraftChange(e.target.value)}
              placeholder={
                focusedInput?.placeholder
                  ? `Digitar em: ${focusedInput.placeholder}`
                  : 'Toque aqui para digitar telefone, e-mail, senha ou SMS...'
              }
              autoFocus
              className="flex-1 min-w-0 bg-neutral-950 border border-neutral-700 rounded-xl px-3 py-1.5 text-sm text-white placeholder-neutral-400 focus:outline-none focus:border-sky-500"
            />
            <button
              type="button"
              onClick={() => {
                if (draftSyncTimerRef.current) {
                  clearTimeout(draftSyncTimerRef.current);
                  draftSyncTimerRef.current = null;
                }
                const nextVal = inputDraft.slice(0, -1);
                setInputDraft(nextVal);
                sendInput({ action: 'setValue', text: nextVal });
              }}
              className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-300 font-medium shrink-0"
            >
              Apagar
            </button>
            <button
              type="submit"
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Enviar</span>
            </button>
            <button
              type="button"
              onClick={() => setShowKeyboardBar(false)}
              className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        )}

        <canvas
          ref={canvasRef}
          aria-label={liveTitle || 'Navegador integrado'}
          className={`w-full h-full select-none pointer-events-none ${hasFirstFrame ? 'block' : 'hidden'}`}
        />

        {!hasFirstFrame && (
          <div className="flex flex-col items-center justify-center gap-3 p-6 text-center select-none">
            {errorMessage ? (
              <>
                <p className="text-sm text-red-400 font-semibold max-w-md">{errorMessage}</p>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    lastNavigatedPropUrlRef.current = '';
                    setIsLoading(true);
                    sendInput({ action: 'reload' });
                  }}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold"
                >
                  Tentar Novamente
                </button>
              </>
            ) : (
              <>
                <Loader2 className="w-8 h-8 text-sky-400 animate-spin" />
                <p className="text-sm font-semibold text-neutral-200">{statusMessage}</p>
                <p className="text-xs text-neutral-400 max-w-sm">
                  Login, SMS, postagens e vídeos funcionam totalmente dentro do aplicativo sem redirecionamento externo.
                </p>
              </>
            )}
          </div>
        )}

        {!isFullscreen && hasFirstFrame && detectedVideoUrl && !inlineVideoOpen && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              setInlineVideoOpen(true);
            }}
            className="absolute bottom-4 right-4 z-20 flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-red-600/95 hover:bg-red-500 text-white text-xs font-bold shadow-2xl border border-white/20 backdrop-blur-md transition-transform hover:scale-105"
          >
            <Play className="w-4 h-4 fill-white" />
            <span>Reproduzir Vídeo com Áudio &amp; Tela Cheia</span>
          </button>
        )}
      </div>

      {inlineVideoOpen && detectedVideoUrl && (
        <div
          className={
            isFullscreen
              ? 'fixed inset-0 z-[2147483647] bg-black flex items-center justify-center'
              : 'fixed inset-0 z-50 bg-black/95 flex flex-col items-center justify-center p-3 sm:p-6'
          }
          onClick={(e) => e.stopPropagation()}
        >
          <div className={isFullscreen ? 'w-screen h-[100dvh] relative bg-black flex items-center justify-center' : 'w-full max-w-4xl bg-neutral-950 border border-neutral-800 rounded-2xl overflow-hidden shadow-2xl'}>
            {!isFullscreen && (
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-neutral-800 bg-neutral-950">
                <span className="text-xs font-bold text-neutral-200 truncate">
                  {liveTitle || 'Reprodutor Nativo Integrado'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={toggleInlineVideoFullscreen}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
                  >
                    <Maximize className="w-3.5 h-3.5" />
                    <span>Tela Cheia</span>
                  </button>
                  <button
                    onClick={() => setInlineVideoOpen(false)}
                    className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {isFullscreen && (
              <button
                onClick={toggleInlineVideoFullscreen}
                className="fixed top-3 right-3 z-[2147483647] flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 hover:bg-black text-white border border-white/25 text-xs font-semibold shadow-2xl"
              >
                <Minimize className="w-3.5 h-3.5" />
                <span>Sair Tela Cheia</span>
              </button>
            )}

            <div className={isFullscreen ? 'w-screen h-[100dvh] bg-black' : 'w-full aspect-video bg-black'}>
              <video
                ref={inlineVideoRef}
                src={`/api/proxy?url=${encodeURIComponent(detectedVideoUrl)}`}
                controls
                autoPlay
                playsInline
                className="w-full h-full object-contain bg-black"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
