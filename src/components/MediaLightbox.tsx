import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Download,
  ImageOff
} from 'lucide-react';

export interface MediaLightboxProps {
  images: string[];
  initialIndex?: number;
  caption?: string;
  onClose: () => void;
}

export const MediaLightbox: React.FC<MediaLightboxProps> = ({
  images,
  initialIndex = 0,
  caption,
  onClose
}) => {
  const safeImages = images.filter(Boolean);
  const [index, setIndex] = useState<number>(Math.min(Math.max(0, initialIndex), Math.max(0, safeImages.length - 1)));
  const [scale, setScale] = useState<number>(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [imgError, setImgError] = useState<boolean>(false);

  const dragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const currentUrl = safeImages[index] || '';

  const resetZoom = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  const zoomBy = useCallback((delta: number) => {
    setScale(prev => {
      const next = Math.min(5, Math.max(1, Number((prev + delta).toFixed(2))));
      if (next === 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const goPrev = useCallback(() => {
    if (safeImages.length <= 1) return;
    setIndex(i => (i - 1 + safeImages.length) % safeImages.length);
    setImgError(false);
    resetZoom();
  }, [safeImages.length, resetZoom]);

  const goNext = useCallback(() => {
    if (safeImages.length <= 1) return;
    setIndex(i => (i + 1) % safeImages.length);
    setImgError(false);
    resetZoom();
  }, [safeImages.length, resetZoom]);

  useEffect(() => {
    setImgError(false);
    resetZoom();
  }, [index, currentUrl, resetZoom]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        zoomBy(0.5);
      } else if (e.key === '-') {
        e.preventDefault();
        zoomBy(-0.5);
      } else if (e.key === '0') {
        e.preventDefault();
        resetZoom();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, goPrev, goNext, zoomBy, resetZoom]);

  if (safeImages.length === 0) return null;

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    e.stopPropagation();
    zoomBy(e.deltaY < 0 ? 0.35 : -0.35);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (scale > 1.05) {
      resetZoom();
    } else {
      setScale(2.5);
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (scale <= 1) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, origX: offset.x, origY: offset.y };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current) return;
    e.stopPropagation();
    setOffset({
      x: dragStartRef.current.origX + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.origY + (e.clientY - dragStartRef.current.y)
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging) return;
    e.stopPropagation();
    setIsDragging(false);
    dragStartRef.current = null;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Visualizador de imagem em tela cheia"
      className="fixed inset-0 z-[120] bg-[#050505]/96 backdrop-blur-md flex flex-col select-none"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onWheel={handleWheel}
    >
      {/* Top Action Bar */}
      <div
        className="shrink-0 h-14 px-4 sm:px-6 flex items-center justify-between gap-4 border-b border-white/10 bg-black/50"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 min-w-0 text-xs text-zinc-300">
          {safeImages.length > 1 && (
            <span className="font-semibold tabular-nums text-white whitespace-nowrap shrink-0">
              {index + 1} / {safeImages.length}
            </span>
          )}
          {caption && (
            <span className="truncate max-w-[40vw] text-zinc-400">{caption}</span>
          )}
          <span className="text-zinc-500 tabular-nums whitespace-nowrap shrink-0">
            {Math.round(scale * 100)}%
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => zoomBy(-0.5)}
            disabled={scale <= 1}
            title="Diminuir zoom (-)"
            className="w-9 h-9 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] disabled:opacity-35 text-white flex items-center justify-center transition-colors"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(0.5)}
            disabled={scale >= 5}
            title="Aumentar zoom (+)"
            className="w-9 h-9 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] disabled:opacity-35 text-white flex items-center justify-center transition-colors"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          {scale > 1 && (
            <button
              type="button"
              onClick={resetZoom}
              title="Resetar zoom (0)"
              className="w-9 h-9 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-white flex items-center justify-center transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          <a
            href={currentUrl}
            target="_blank"
            rel="noreferrer"
            title="Abrir imagem original"
            className="w-9 h-9 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-white flex items-center justify-center transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
          </a>
          <a
            href={currentUrl}
            download
            target="_blank"
            rel="noreferrer"
            title="Baixar imagem"
            className="hidden sm:flex w-9 h-9 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-white items-center justify-center transition-colors"
          >
            <Download className="w-4 h-4" />
          </a>
          <button
            type="button"
            onClick={onClose}
            title="Fechar (Esc)"
            className="ml-1 w-9 h-9 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Viewport */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden p-3 sm:p-6">
        {safeImages.length > 1 && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); goPrev(); }}
            title="Anterior (←)"
            className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-black/75 hover:bg-black border border-white/15 text-white flex items-center justify-center transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {imgError ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col items-center justify-center gap-3 p-8 rounded-2xl bg-zinc-900 border border-white/10 text-zinc-300"
          >
            <ImageOff className="w-10 h-10 text-zinc-500" />
            <p className="text-sm font-medium">Não foi possível carregar esta imagem em alta resolução.</p>
            <a
              href={currentUrl}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white"
            >
              Abrir link original
            </a>
          </div>
        ) : (
          <img
            src={currentUrl}
            alt={caption || `Imagem ${index + 1}`}
            referrerPolicy="no-referrer"
            draggable={false}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={handleDoubleClick}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onError={() => setImgError(true)}
            style={{
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
              transition: isDragging ? 'none' : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
              cursor: scale > 1 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in'
            }}
            className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
          />
        )}

        {safeImages.length > 1 && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); goNext(); }}
            title="Próxima (→)"
            className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-black/75 hover:bg-black border border-white/15 text-white flex items-center justify-center transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Thumbnail Strip for Galleries */}
      {safeImages.length > 1 && (
        <div
          className="shrink-0 py-3 px-4 flex items-center justify-center gap-2 overflow-x-auto border-t border-white/10 bg-black/60"
          onClick={(e) => e.stopPropagation()}
        >
          {safeImages.map((src, i) => (
            <button
              key={`${src}-${i}`}
              type="button"
              onClick={() => setIndex(i)}
              className={`w-14 h-10 rounded-lg overflow-hidden border transition-all shrink-0 ${
                i === index ? 'border-white scale-105 opacity-100' : 'border-white/15 opacity-55 hover:opacity-90'
              }`}
            >
              <img src={src} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
