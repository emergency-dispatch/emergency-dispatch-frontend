import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, CirclePlay, ImageOff, Maximize2, X } from 'lucide-react';
import type { IncidentMedia } from '../../../types/incident';
import { useTranslation } from '../../../i18n';

interface IncidentMediaGalleryProps {
  media: IncidentMedia[];
  title: string;
  /** Panel thẩm định: rộng hết cột nhưng cao tối đa ~1/3 màn hình (màn thấp vẫn thấy phần dưới); bấm ảnh để xem lớn. */
  compact?: boolean;
  /**
   * Cột ảnh riêng (drawer ca AI đã điều phối, màn rộng): khung cao hơn, ảnh hiện đủ khung (không cắt) trên nền tối —
   * ảnh là căn cứ chính để Operator đối chiếu với quyết định của AI.
   */
  tall?: boolean;
}

/**
 * Toàn bộ ảnh/video người báo gửi kèm: khung xem chính + dải ảnh thu nhỏ khi có nhiều hơn 1 tệp.
 * Nơi dùng đặt `key` theo id sự cố để mở sự cố khác thì quay về tệp đầu tiên.
 */
export const IncidentMediaGallery: React.FC<IncidentMediaGalleryProps> = ({ media, title, compact = false, tall = false }) => {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  // Xem ảnh cỡ lớn (khung nhỏ khó nhìn chi tiết).
  const [zoomed, setZoomed] = useState(false);
  // Kích thước gốc của ảnh đang phóng to — ảnh nhỏ được kéo vừa màn hình nên báo cho Operator biết vì sao ảnh mờ.
  const [natural, setNatural] = useState<{ url: string; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!zoomed) return;
    // Bắt ở pha capture + chặn lan: Esc chỉ đóng ảnh phóng to, không đóng luôn drawer / modal chứa gallery.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setZoomed(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [zoomed]);

  const current = media[Math.min(index, media.length - 1)];
  const hasMany = media.length > 1;
  const step = (delta: number) => setIndex((i) => (i + delta + media.length) % media.length);

  return (
    <div className="space-y-2">
      <div
        className={`relative rounded-xl overflow-hidden ${
          tall
            ? 'aspect-video xl:aspect-auto xl:h-[min(56vh,640px)] bg-slate-900'
            : compact
              ? 'aspect-video max-h-[34vh] bg-slate-100'
              : 'aspect-video bg-slate-100'
        }`}
      >
        {!current ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-slate-400">
            <ImageOff className="w-8 h-8 text-slate-300" />
            <span className="text-xs">{t('incidents.media.none')}</span>
          </div>
        ) : current.type === 'video' ? (
          <video
            key={current.url}
            src={current.url}
            controls
            className={`w-full h-full bg-black ${tall ? 'object-contain' : 'object-cover'}`}
          />
        ) : (
          <button
            type="button"
            onClick={() => setZoomed(true)}
            aria-label={t('incidents.media.zoom')}
            title={t('incidents.media.zoom')}
            className="group block w-full h-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-400"
          >
            <img
              src={current.url}
              alt={`${title} (${index + 1}/${media.length})`}
              className={`w-full h-full ${tall ? 'object-contain' : 'object-cover'}`}
            />
            <span className="absolute bottom-1.5 right-1.5 p-1 rounded-md bg-black/50 text-white opacity-80 group-hover:opacity-100">
              <Maximize2 className="w-3.5 h-3.5" />
            </span>
          </button>
        )}

        {hasMany && (
          <>
            <button
              onClick={() => step(-1)}
              className={`absolute top-1/2 -translate-y-1/2 rounded-full bg-black/50 text-white hover:bg-black/70 ${compact ? 'left-1 p-1' : 'left-2 p-1.5'}`}
              aria-label={t('incidents.media.previous')}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => step(1)}
              className={`absolute top-1/2 -translate-y-1/2 rounded-full bg-black/50 text-white hover:bg-black/70 ${compact ? 'right-1 p-1' : 'right-2 p-1.5'}`}
              aria-label={t('incidents.media.next')}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-mono-data">
              {index + 1}/{media.length}
            </span>
          </>
        )}
      </div>

      {hasMany && (
        <div className={`flex overflow-x-auto pb-1 ${compact ? 'gap-1.5' : 'gap-2'}`}>
          {media.map((item, i) => (
            <button
              key={item.url}
              onClick={() => setIndex(i)}
              className={`relative shrink-0 rounded-md overflow-hidden border-2 transition-colors ${compact ? 'w-10 h-8' : 'w-16 h-12'} ${
                i === index ? 'border-red-500' : 'border-transparent opacity-70 hover:opacity-100'
              }`}
              aria-label={t('incidents.media.view', { index: i + 1 })}
            >
              {item.type === 'video' ? (
                <>
                  <video src={item.url} preload="metadata" muted className="w-full h-full object-cover bg-black" />
                  <CirclePlay className="absolute inset-0 m-auto w-4 h-4 text-white drop-shadow" />
                </>
              ) : (
                <img src={item.url} alt="" className="w-full h-full object-cover" />
              )}
            </button>
          ))}
        </div>
      )}

      {zoomed &&
        current &&
        current.type !== 'video' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={() => setZoomed(false)}
            // Trên mọi drawer / modal / thông báo của Operator (cao nhất z-[10000]): người dùng chủ động mở xem ảnh.
            className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/85 p-6 cursor-zoom-out"
          >
            {/* Luôn kéo vừa khung (kể cả ảnh nhỏ hơn màn hình), giữ tỉ lệ. */}
            <img
              src={current.url}
              alt={title}
              onLoad={(e) =>
                setNatural({ url: current.url, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
              }
              className="w-full h-full object-contain"
            />
            {natural?.url === current.url &&
              natural.w < window.innerWidth * 0.6 &&
              natural.h < window.innerHeight * 0.6 && (
                <p className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 max-w-[90vw] px-3 py-1.5 rounded-full bg-black/70 text-white/90 text-xs text-center">
                  {t('incidents.media.lowRes', { w: natural.w, h: natural.h })}
                </p>
              )}
            <button
              type="button"
              onClick={() => setZoomed(false)}
              aria-label={t('incidents.media.close')}
              className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25"
            >
              <X className="w-5 h-5" />
            </button>
          </div>,
          document.body
        )}
    </div>
  );
};
