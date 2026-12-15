import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react';
import { useTranslation } from '../../../i18n';

export interface CompareMedia {
  url: string;
  video: boolean;
}

export interface CompareSide {
  label: string;
  /** Lớp màu chấm chú thích — khớp ghim bản đồ / tiêu đề cột bảng đối chiếu (đỏ = gốc, xanh = báo cáo). */
  dotClass: string;
  items: CompareMedia[];
}

interface PhotoCompareViewerProps {
  left: CompareSide;
  right: CompareSide;
  /** Ảnh mở sẵn ở mỗi bên (ảnh Operator vừa bấm). */
  startLeft?: number;
  startRight?: number;
  onClose: () => void;
}

const Pane: React.FC<{ side: CompareSide; start: number }> = ({ side, start }) => {
  const { t } = useTranslation();
  const [index, setIndex] = useState(Math.min(start, Math.max(0, side.items.length - 1)));
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const item = side.items[index];
  const many = side.items.length > 1;
  const step = (delta: number) => setIndex((i) => (i + delta + side.items.length) % side.items.length);

  return (
    <section className="min-h-0 flex flex-col rounded-xl bg-slate-900/70 overflow-hidden" aria-label={side.label}>
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 text-white">
        <p className="min-w-0 flex items-center gap-2 text-sm font-semibold">
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${side.dotClass}`} aria-hidden="true" />
          <span className="truncate">{side.label}</span>
          {many && (
            <span className="font-mono-data text-xs font-normal text-slate-300">
              {index + 1}/{side.items.length}
            </span>
          )}
        </p>
      </div>
      <div className="relative flex-1 min-h-[30vh] flex items-center justify-center p-3">
        {!item ? (
          <p className="text-sm text-slate-400">{t('incidents.linked.noPhotos')}</p>
        ) : failed.has(item.url) ? (
          <div className="flex flex-col items-center gap-2 text-slate-400">
            <ImageOff className="w-8 h-8" />
            <span className="text-sm">{t('incidents.linked.photoCompare.failed')}</span>
          </div>
        ) : item.video ? (
          <video key={item.url} src={item.url} controls className="absolute inset-0 w-full h-full object-contain p-3" />
        ) : (
          <img
            key={item.url}
            src={item.url}
            alt={side.label}
            onError={() => setFailed((prev) => new Set(prev).add(item.url))}
            // Phủ khít khung của bên mình (kể cả ảnh nhỏ được phóng lên) → hai ảnh luôn hiện to như nhau để so.
            className="absolute inset-0 w-full h-full object-contain p-3"
          />
        )}
        {many && (
          <>
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label={t('incidents.linked.photoCompare.prev', { side: side.label })}
              className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40 text-white hover:bg-black/60"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label={t('incidents.linked.photoCompare.next', { side: side.label })}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40 text-white hover:bg-black/60"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}
      </div>
    </section>
  );
};

/**
 * BR-07: xem ảnh sự cố gốc và ảnh báo cáo trùng cạnh nhau (màn hẹp xếp trên / dưới), mỗi bên chuyển ảnh riêng
 * để Operator đặt đúng cặp ảnh so sánh. Esc đóng (chặn Esc lan ra để không đóng luôn drawer / hộp thoại phía sau).
 */
export const PhotoCompareViewer: React.FC<PhotoCompareViewerProps> = ({
  left,
  right,
  startLeft = 0,
  startRight = 0,
  onClose,
}) => {
  const { t } = useTranslation();

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    // Pha capture ở document: chạy trước listener Esc của drawer / trang.
    document.addEventListener('keydown', handleKey, true);
    return () => document.removeEventListener('keydown', handleKey, true);
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('incidents.linked.photoCompare.title')}
      className="fixed inset-0 z-[10050] flex flex-col bg-slate-950/90"
      // Portal vẫn nổi bọt theo cây React → chặn để cú bấm đóng khung không lọt ra drawer / hộp thoại phía sau.
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 text-white">
        <p className="text-sm font-semibold">{t('incidents.linked.photoCompare.title')}</p>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('incidents.linked.photoCompare.close')}
          className="p-2 rounded-lg text-slate-200 hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <div
        className="flex-1 min-h-0 grid grid-rows-2 md:grid-rows-1 md:grid-cols-2 gap-3 px-4 pb-4"
        onClick={(e) => e.stopPropagation()}
      >
        <Pane side={left} start={startLeft} />
        <Pane side={right} start={startRight} />
      </div>
    </div>,
    document.body
  );
};
