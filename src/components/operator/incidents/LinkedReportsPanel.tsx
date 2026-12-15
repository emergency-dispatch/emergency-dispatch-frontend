import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CopyCheck,
  Loader2,
  RefreshCw,
  Split,
  Columns2,
  Video,
} from 'lucide-react';
import { getApiErrorMessage } from '../../../services/apiClient';
import { incidentService } from '../../../services/incidentService';
import { MAPBOX_ACCESS_TOKEN } from '../../../services/mapboxService';
import { formatDateTime, isAudioMediaUrl } from '../../../utils/incidentFormat';
import type { Incident, LinkedReportDto } from '../../../types/incident';
import { showToast } from '../../admin/common/toastStore';
import { PhotoCompareViewer } from './PhotoCompareViewer';
import i18n, { dateLocale, useTranslation } from '../../../i18n';
import {
  compareLinkedReport,
  loadMergeRadius,
  staticCompareMapUrl,
  type KnownCategory,
  type LinkedReportComparison,
} from './linkedReportCompare';

// Số ảnh thu nhỏ mỗi bên; phần còn lại gộp vào "+N".
const MAX_THUMBS = 4;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|avi)(\?|$)/i;
// Chữ ở cột Đối chiếu: lệch → màu hổ phách (cùng màu nhãn "Cần kiểm tra"), còn lại chữ thường.
const CMP_WARN = 'text-amber-700 font-semibold';
const CMP_PLAIN = 'text-slate-600';
// Thanh quyết định ghim đáy vùng cuộn (drawer / hộp thoại / Hồ sơ ca): nút và hộp hỏi lại luôn trong tầm nhìn,
// không phải kéo xuống cuối bảng. Nền đặc + bóng trên để tách khỏi nội dung cuộn phía dưới.
const STICKY_BAR = 'sticky bottom-0 z-10 shadow-[0_-10px_20px_-14px_rgba(15,23,42,0.35)]';

type PendingAction = { reportId: string; kind: 'unlink' | 'confirm' };
type Thumb = { url: string; video: boolean };

interface LinkedReportsPanelProps {
  /** Sự cố gốc — cột bên trái của bảng đối chiếu. Chỗ dùng gắn `key={parent.id}` để đổi sự cố thì bỏ thao tác đang dở. */
  parent: Incident;
  /**
   * linkedReportCount của sự cố gốc — đổi khi backend gom thêm / tách / xác nhận trùng
   * (đẩy qua ReceiveIncidentUpdate) → tải lại danh sách.
   */
  linkedReportCount: number;
  /** Operator khác đang giữ ca → chỉ xem. */
  readOnly?: boolean;
  /**
   * Tách báo cáo qua store (`useDispatchStore().unlinkLinkedReport`) để người vừa tách không bị bật popup
   * "tin báo mới". Không truyền → gọi thẳng API.
   */
  onUnlink?: (reportId: string, reason?: string) => Promise<{ ok: boolean; message?: string }>;
  /**
   * Vừa tách / xác nhận xong và không còn báo cáo nào đang gộp → nơi dùng đưa Operator về việc chính
   * (drawer quay về tab Thẩm định, hộp thoại Live Map đóng).
   */
  onAllHandled?: () => void;
}

const categoryLabel = (c: KnownCategory | null): string => (c ? i18n.t(`enums.category.${c}`) : '—');
const meters = (m: number) => Math.round(m).toLocaleString(dateLocale());

// Ảnh đầu mỗi bên phủ hết bề ngang cột (đủ lớn để so bằng mắt), ảnh sau xếp hàng nhỏ bên dưới.
// Bấm ảnh → khung so sánh hai bên ngay trong app (PhotoCompareViewer), không mở tab Cloudinary.
const ThumbStrip: React.FC<{ items: Thumb[]; onOpen: (index: number) => void }> = ({ items, onOpen }) => {
  const { t } = useTranslation();
  if (items.length === 0) {
    return (
      <div className="w-full aspect-[4/3] rounded-lg border border-dashed border-slate-200 bg-slate-50 flex items-center justify-center">
        <p className="text-xs text-slate-400">{t('incidents.linked.noPhotos')}</p>
      </div>
    );
  }
  const media = (item: Thumb, iconClass: string) =>
    item.video ? (
      <Video className={`${iconClass} text-slate-400`} />
    ) : (
      <img src={item.url} alt="" className="w-full h-full object-cover" loading="lazy" />
    );
  const [first, ...rest] = items;
  const extra = items.length - MAX_THUMBS;
  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => onOpen(0)}
        className="block w-full aspect-[4/3] rounded-lg overflow-hidden border border-slate-200 bg-slate-100 cursor-zoom-in hover:ring-2 hover:ring-slate-300"
        title={t('incidents.linked.openMedia')}
        aria-label={t('incidents.linked.openMedia')}
      >
        <span className="w-full h-full flex items-center justify-center">{media(first, 'w-6 h-6')}</span>
      </button>
      {rest.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {rest.slice(0, MAX_THUMBS - 1).map((item, i) => (
            <button
              key={item.url}
              type="button"
              onClick={() => onOpen(i + 1)}
              className="w-12 h-9 rounded-md overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center shrink-0 cursor-zoom-in hover:ring-2 hover:ring-slate-300"
              title={t('incidents.linked.openMedia')}
              aria-label={t('incidents.linked.openMedia')}
            >
              {media(item, 'w-4 h-4')}
            </button>
          ))}
          {extra > 0 && (
            <button
              type="button"
              onClick={() => onOpen(MAX_THUMBS)}
              className="w-12 h-9 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center text-xs font-semibold text-slate-500 shrink-0 hover:bg-slate-100"
              title={t('incidents.linked.openMedia')}
            >
              +{extra}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

/** Bản đồ tĩnh hai ghim; không có token Mapbox / ảnh lỗi → ẩn, khoảng cách vẫn có ở bảng. */
const CompareMap: React.FC<{ parent: Incident; report: LinkedReportDto }> = ({ parent, report }) => {
  const { t } = useTranslation();
  const url = staticCompareMapUrl(
    MAPBOX_ACCESS_TOKEN,
    { lat: parent.lat, lng: parent.lng },
    { lat: report.latitude, lng: report.longitude },
    report.distanceMeters ?? null
  );
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!url || failedUrl === url) return null;
  return (
    <figure className="m-0 rounded-xl border border-slate-200 overflow-hidden bg-slate-100">
      <img
        src={url}
        alt={t('incidents.linked.map.alt')}
        className="w-full h-40 object-cover"
        loading="lazy"
        onError={() => setFailedUrl(url)}
      />
      <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 border-t border-slate-200 bg-white text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-red-700" aria-hidden="true" />
          {t('incidents.linked.map.parent')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-blue-700" aria-hidden="true" />
          {t('incidents.linked.map.report')}
        </span>
      </figcaption>
    </figure>
  );
};

/** Khung kết luận: lệch ở đâu (cùng quy tắc `isOutlier` của backend) hoặc không thấy điểm lệch. */
const VerdictBox: React.FC<{
  report: LinkedReportDto;
  cmp: LinkedReportComparison;
  radiusMeters: number | null;
}> = ({ report, cmp, radiusMeters }) => {
  const { t } = useTranslation();
  if (report.status !== 'Linked') {
    return (
      <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
        {t('incidents.linked.verdict.done')}
      </p>
    );
  }
  if (cmp.reasons.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-700">
        <p className="text-[13px] font-semibold">{t('incidents.linked.verdict.matchTitle')}</p>
        <p className="text-xs mt-0.5 leading-relaxed">{t('incidents.linked.verdict.matchBody')}</p>
      </div>
    );
  }
  const distance = report.distanceMeters != null ? meters(report.distanceMeters) : '—';
  const lines = cmp.reasons.map((reason) => {
    switch (reason) {
      case 'type':
        return t('incidents.linked.verdict.type', {
          report: categoryLabel(cmp.reportedType),
          parent: categoryLabel(cmp.parentType),
        });
      case 'ai':
        return t('incidents.linked.verdict.ai', {
          report: categoryLabel(cmp.quickType),
          parent: categoryLabel(cmp.parentType),
        });
      case 'far':
        return radiusMeters != null
          ? t('incidents.linked.verdict.far', { meters: distance, radius: meters(radiusMeters) })
          : t('incidents.linked.verdict.farNoRadius', { meters: distance });
      default:
        return t('incidents.linked.verdict.flagged');
    }
  });
  return (
    <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-900">
      <p className="flex items-center gap-1.5 text-[13px] font-semibold">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        {t('incidents.linked.verdict.checkTitle')}
      </p>
      <ul className="mt-1 space-y-0.5 text-xs leading-relaxed list-disc pl-5">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="text-xs mt-1 leading-relaxed">{t('incidents.linked.verdict.checkHint')}</p>
    </div>
  );
};

/**
 * Hỏi lại trước khi Tách ra / Xác nhận trùng: popup giữa màn hình (trên cả drawer / hộp thoại), không bắt Operator
 * kéo xuống cuối panel. Bấm nền / Esc = quay lại (trừ khi đang gửi); Esc chặn ở pha capture để không đóng drawer phía sau.
 */
const DecisionDialog: React.FC<{
  kind: PendingAction['kind'];
  reporterName: string;
  note: string;
  onNoteChange: (value: string) => void;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: () => void;
}> = ({ kind, reporterName, note, onNoteChange, busy, error, onCancel, onSubmit }) => {
  const { t } = useTranslation();
  const unlink = kind === 'unlink';
  const title = t(unlink ? 'incidents.linked.unlinkDialogTitle' : 'incidents.linked.confirmDialogTitle', { name: reporterName });

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (!busy) onCancel();
    };
    document.addEventListener('keydown', handleKey, true);
    return () => document.removeEventListener('keydown', handleKey, true);
  }, [busy, onCancel]);

  return createPortal(
    <div
      className="fixed inset-0 z-[1600] flex items-center justify-center bg-black/40 p-4"
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        if (!busy) onCancel();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <span
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
              unlink ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {unlink ? <Split className="w-4 h-4" /> : <CopyCheck className="w-4 h-4" />}
          </span>
          <div className="space-y-1 min-w-0">
            <p className="text-sm font-bold text-slate-900">{title}</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t(unlink ? 'incidents.linked.unlinkPrompt' : 'incidents.linked.confirmPrompt')}
            </p>
          </div>
        </div>
        <textarea
          value={note}
          onChange={(e) => onNoteChange(e.target.value)}
          rows={3}
          maxLength={500}
          autoFocus
          placeholder={t(unlink ? 'incidents.linked.unlinkPlaceholder' : 'incidents.linked.confirmPlaceholder')}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
        />
        {error && (
          <p role="alert" className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs disabled:opacity-50"
          >
            {t('incidents.linked.back')}
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={busy}
            className={`inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-white font-bold text-xs disabled:opacity-60 ${
              unlink ? 'bg-blue-600 hover:bg-blue-500' : 'bg-slate-700 hover:bg-slate-600'
            }`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {t(unlink ? 'incidents.linked.unlinkConfirm' : 'incidents.linked.confirmConfirm')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

/**
 * BR-07 — báo cáo trùng backend đã tự gom vào sự cố gốc (cùng chỗ, cùng lúc, cùng loại).
 * Operator đối chiếu từng báo cáo với sự cố gốc (người báo, giờ, vị trí, loại, ảnh, mô tả) rồi quyết định:
 * "Tách ra" khi gom nhầm (báo cáo thành SOS mới trong hàng đợi), "Xác nhận trùng" để đóng hẳn báo cáo.
 * Không bắt buộc thao tác: sự cố gốc hoàn thành → báo cáo tự đóng; sự cố gốc bị hủy → báo cáo quay lại hàng đợi.
 */
export const LinkedReportsPanel: React.FC<LinkedReportsPanelProps> = ({
  parent,
  linkedReportCount,
  readOnly = false,
  onUnlink,
  onAllHandled,
}) => {
  const { t } = useTranslation();
  const [reports, setReports] = useState<LinkedReportDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [radiusMeters, setRadiusMeters] = useState<number | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  // Khung so sánh ảnh: ảnh mở sẵn mỗi bên (bên Operator vừa bấm mở đúng ảnh đó, bên kia ảnh đầu).
  const [photoCompare, setPhotoCompare] = useState<{ left: number; right: number } | null>(null);

  useEffect(() => {
    let alive = true;
    loadMergeRadius().then((r) => {
      if (alive) setRadiusMeters(r);
    });
    return () => {
      alive = false;
    };
  }, []);

  /** Tải danh sách; trả danh sách mới (null nếu lỗi) để submit biết còn báo cáo đang gộp không. */
  const load = useCallback(async (): Promise<LinkedReportDto[] | null> => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await incidentService.getLinkedReports(parent.id);
      setReports(list);
      return list;
    } catch (err) {
      setLoadError(getApiErrorMessage(err, i18n.t('incidents.linked.loadFailed')));
      return null;
    } finally {
      setLoading(false);
    }
  }, [parent.id]);

  useEffect(() => {
    load();
  }, [load, linkedReportCount]);

  const pendingReports = reports.filter((r) => r.status === 'Linked');
  const activeCount = pendingReports.length;
  // Báo cáo đang xem: giữ lựa chọn nếu còn trong danh sách; không thì báo cáo đầu tiên còn chờ xử lý.
  const selected =
    reports.find((r) => r.incidentId === selectedId) ?? pendingReports[0] ?? reports[0] ?? null;
  const pendingIndex = selected ? pendingReports.findIndex((r) => r.incidentId === selected.incidentId) : -1;

  const select = (id: string) => {
    setSelectedId(id);
    setPending(null);
    setNote('');
    setActionError(null);
  };

  const step = (delta: number) => {
    if (pendingReports.length === 0) return;
    const from = pendingIndex < 0 ? 0 : pendingIndex;
    const next = (from + delta + pendingReports.length) % pendingReports.length;
    select(pendingReports[next].incidentId);
  };

  const startAction = (action: PendingAction) => {
    setPending(action);
    setNote('');
    setActionError(null);
  };

  const submit = async () => {
    if (!pending) return;
    const { reportId, kind } = pending;
    setBusyId(reportId);
    setActionError(null);
    let done = false;
    try {
      if (kind === 'unlink') {
        if (onUnlink) {
          const result = await onUnlink(reportId, note.trim());
          if (!result.ok) throw new Error(result.message || t('incidents.linked.actionFailed'));
        } else {
          await incidentService.unlinkReport(reportId, note.trim());
        }
      } else {
        await incidentService.confirmDuplicate(reportId, note.trim());
      }
      setPending(null);
      setNote('');
      done = true;
      showToast(t(kind === 'unlink' ? 'incidents.linked.unlinkDone' : 'incidents.linked.confirmDone'));
    } catch (err) {
      // 400 = báo cáo đã được tách / xác nhận ở nơi khác → tải lại cho khớp.
      setActionError(getApiErrorMessage(err, t('incidents.linked.actionFailed')));
    } finally {
      setBusyId(null);
    }
    const list = await load();
    if (!done || !list) return;
    const next = list.find((r) => r.status === 'Linked');
    // Còn báo cáo chờ → tự chuyển sang báo cáo kế tiếp; hết → không để Operator kẹt ở danh sách đã xử lý xong.
    if (next) setSelectedId(next.incidentId);
    else onAllHandled?.();
  };

  const cmp = selected ? compareLinkedReport(parent, selected, radiusMeters) : null;
  const selectedReportId = selected?.incidentId ?? null;
  // Thẻ đang chọn nằm ngoài khung cuộn (bấm ‹ ›, tự sang báo cáo kế tiếp) → cuộn ngang tới, không cuộn cả trang.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || !selectedReportId) return;
    const card = strip.querySelector<HTMLElement>(`[data-report-id="${selectedReportId}"]`);
    if (!card) return;
    const left = card.offsetLeft - strip.offsetLeft;
    if (left < strip.scrollLeft || left + card.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo?.({ left: Math.max(0, left - 8), behavior: 'smooth' });
    }
  }, [selectedReportId]);
  // Popup hỏi lại chỉ mở khi báo cáo đang chọn vẫn còn gộp (Operator khác vừa xử lý → tự đóng, lỗi hiện ở đầu panel).
  const dialogOpen = !!pending && !!selected && pending.reportId === selected.incidentId && selected.status === 'Linked';
  const parentPhotos: Thumb[] = parent.media.map((m) => ({ url: m.url, video: m.type === 'video' }));
  const reportPhotos: Thumb[] = (selected?.mediaUrls ?? [])
    .filter((u) => Boolean(u) && !isAudioMediaUrl(u))
    .map((url) => ({ url, video: VIDEO_EXT.test(url) }));

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900">
            {t('incidents.linked.heading', { count: loading && reports.length === 0 ? linkedReportCount : activeCount })}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{t('incidents.linked.help')}</p>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          {t('incidents.linked.reload')}
        </button>
      </div>

      {readOnly && (
        <p className="text-[11px] text-slate-500 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5">
          {t('incidents.linked.readOnly')}
        </p>
      )}

      {actionError && !dialogOpen && (
        <p role="alert" className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
          {actionError}
        </p>
      )}

      {loadError ? (
        <p className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
          {loadError}
        </p>
      ) : loading && reports.length === 0 ? (
        <p className="flex items-center gap-1.5 text-xs text-slate-500 py-4">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          {t('incidents.linked.loading')}
        </p>
      ) : !selected || !cmp ? (
        <p className="text-xs text-slate-500 py-4 text-center">{t('incidents.linked.empty')}</p>
      ) : (
        <>
          {/* Chọn báo cáo: mỗi thẻ tóm tắt khoảng cách / thời gian và có lệch không. */}
          {reports.length > 1 && (
            // Một hàng cuộn ngang: nhiều người báo cũng không đẩy phần đối chiếu xuống dưới.
            <div
              ref={stripRef}
              className="flex gap-2 overflow-x-auto pb-1.5 -mb-1.5 snap-x"
              aria-label={t('incidents.linked.selectorLabel')}
            >
              {reports.map((report) => {
                const isLinked = report.status === 'Linked';
                const isSelected = report.incidentId === selected.incidentId;
                const itemCmp = compareLinkedReport(parent, report, radiusMeters);
                const needsCheck = isLinked && itemCmp.reasons.length > 0;
                const frame = isSelected
                  ? 'border-2 border-blue-700 bg-blue-50'
                  : needsCheck
                    ? 'border border-amber-300 bg-amber-50/60 hover:bg-amber-50'
                    : 'border border-slate-200 bg-white hover:bg-slate-50';
                return (
                  <button
                    key={report.incidentId}
                    data-report-id={report.incidentId}
                    type="button"
                    onClick={() => select(report.incidentId)}
                    aria-pressed={isSelected}
                    className={`w-[200px] shrink-0 snap-start text-left rounded-lg px-3 py-2 ${frame} ${isLinked ? '' : 'opacity-60'}`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {report.reporterName || t('incidents.linked.anonymous')}
                      </span>
                      <span className="text-[10px] font-mono-data text-slate-500 shrink-0">
                        {new Date(report.reportedAt).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </span>
                    <span className="block text-[11px] text-slate-600 mt-0.5">
                      {report.distanceMeters != null
                        ? t('incidents.linked.cmp.distance', { meters: meters(report.distanceMeters) })
                        : '—'}
                    </span>
                    <span
                      className={`block text-[11px] mt-0.5 font-semibold ${
                        !isLinked ? 'text-slate-500' : needsCheck ? 'text-amber-700' : 'text-slate-600'
                      }`}
                    >
                      {!isLinked
                        ? t('incidents.linked.confirmedBadge')
                        : needsCheck
                          ? t('incidents.linked.outlier')
                          : t('incidents.linked.verdict.matchTitle')}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Đang xem báo cáo nào + chuyển qua lại giữa các báo cáo còn chờ. */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <p className="text-[11px] font-mono-data uppercase tracking-widest text-slate-500">
                {t('incidents.linked.compareKicker', { code: parent.code || '—' })}
              </p>
              <p className="text-[15px] font-bold text-slate-900 truncate">
                {t('incidents.linked.reportOf', { name: selected.reporterName || t('incidents.linked.anonymous') })}
              </p>
            </div>
            {activeCount > 1 && pendingIndex >= 0 && (
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px] text-slate-500">
                  {t('incidents.linked.pendingOf', { index: pendingIndex + 1, count: activeCount })}
                </span>
                <button
                  type="button"
                  onClick={() => step(-1)}
                  aria-label={t('incidents.linked.prev')}
                  className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => step(1)}
                  aria-label={t('incidents.linked.next')}
                  className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <VerdictBox report={selected} cmp={cmp} radiusMeters={radiusMeters} />

          {/* Bản đồ hai ghim + ảnh hai bên. */}
          <div className="grid gap-3 sm:grid-cols-2">
            <CompareMap key={selected.incidentId} parent={parent} report={selected} />
            <div className="rounded-xl border border-slate-200 p-3 grid grid-cols-2 gap-3 content-start">
              <div className="col-span-2 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-slate-700">{t('incidents.linked.photoCompare.heading')}</p>
                {(parentPhotos.length > 0 || reportPhotos.length > 0) && (
                  <button
                    type="button"
                    onClick={() => setPhotoCompare({ left: 0, right: 0 })}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <Columns2 className="w-3 h-3" />
                    {t('incidents.linked.photoCompare.open')}
                  </button>
                )}
              </div>
              <div className="min-w-0 space-y-1.5">
                <p className="text-[11px] text-slate-600">
                  {t('incidents.linked.photosParent', { count: parentPhotos.length })}
                </p>
                <ThumbStrip items={parentPhotos} onOpen={(index) => setPhotoCompare({ left: index, right: 0 })} />
              </div>
              <div className="min-w-0 space-y-1.5">
                <p className="text-[11px] text-slate-600">
                  {t('incidents.linked.photosReport', { count: reportPhotos.length })}
                </p>
                <ThumbStrip items={reportPhotos} onOpen={(index) => setPhotoCompare({ left: 0, right: index })} />
              </div>
            </div>
          </div>

          {/* Bảng đối chiếu từng tiêu chí. */}
          <div className="rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full min-w-[520px] text-xs text-slate-700">
              <thead className="bg-slate-50 text-[11px] text-left">
                <tr>
                  <th scope="col" className="w-[18%] px-3 py-2 font-semibold text-slate-500">
                    {t('incidents.linked.col.criteria')}
                  </th>
                  <th scope="col" className="w-[31%] px-3 py-2 font-semibold text-red-700">
                    {t('incidents.linked.col.parent')}
                  </th>
                  <th scope="col" className="w-[31%] px-3 py-2 font-semibold text-blue-700">
                    {t('incidents.linked.col.report')}
                  </th>
                  <th scope="col" className="w-[20%] px-3 py-2 font-semibold text-slate-500">
                    {t('incidents.linked.col.compare')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 align-top">
                <tr>
                  <th scope="row" className="px-3 py-2.5 text-left font-medium text-slate-500">
                    {t('incidents.linked.row.reporter')}
                  </th>
                  <td className="px-3 py-2.5">
                    <p className="font-semibold text-slate-900">{parent.reporterName || t('incidents.linked.anonymous')}</p>
                    {parent.reporterPhone && parent.reporterPhone !== '—' && (
                      <p className="font-mono-data text-[11px] text-slate-500 mt-0.5">{parent.reporterPhone}</p>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="font-semibold text-slate-900">{selected.reporterName || t('incidents.linked.anonymous')}</p>
                    {selected.maskedReporterPhone && (
                      <p className="font-mono-data text-[11px] text-slate-500 mt-0.5">{selected.maskedReporterPhone}</p>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-slate-400">—</td>
                </tr>
                <tr>
                  <th scope="row" className="px-3 py-2.5 text-left font-medium text-slate-500">
                    {t('incidents.linked.row.time')}
                  </th>
                  <td className="px-3 py-2.5 font-mono-data text-[11px]">{formatDateTime(parent.createdAt)}</td>
                  <td className="px-3 py-2.5 font-mono-data text-[11px]">{formatDateTime(selected.reportedAt)}</td>
                  <td className={`px-3 py-2.5 ${CMP_PLAIN}`}>
                    {cmp.minutesAfter === 0
                      ? t('incidents.linked.cmp.sameTime')
                      : cmp.minutesAfter > 0
                        ? t('incidents.linked.cmp.after', { count: cmp.minutesAfter })
                        : t('incidents.linked.cmp.before', { count: -cmp.minutesAfter })}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="px-3 py-2.5 text-left font-medium text-slate-500">
                    {t('incidents.linked.row.location')}
                  </th>
                  <td className="px-3 py-2.5 leading-relaxed break-words">{parent.area || '—'}</td>
                  <td className="px-3 py-2.5 leading-relaxed break-words">{selected.locationAddress || '—'}</td>
                  <td className={`px-3 py-2.5 ${cmp.far ? CMP_WARN : CMP_PLAIN}`}>
                    {selected.distanceMeters != null
                      ? t('incidents.linked.cmp.distance', { meters: meters(selected.distanceMeters) })
                      : '—'}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="px-3 py-2.5 text-left font-medium text-slate-500">
                    {t('incidents.linked.row.type')}
                  </th>
                  <td className="px-3 py-2.5">
                    <p>{categoryLabel(cmp.parentType)}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {parent.status !== 'pending'
                        ? t('incidents.linked.source.confirmed')
                        : cmp.parentType
                          ? t('incidents.linked.source.ai')
                          : t('incidents.linked.source.unknown')}
                    </p>
                  </td>
                  <td className="px-3 py-2.5">
                    <p>{categoryLabel(cmp.reportedType)}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{t('incidents.linked.source.reporter')}</p>
                  </td>
                  <td className={`px-3 py-2.5 ${cmp.typeMatch === false ? CMP_WARN : CMP_PLAIN}`}>
                    {cmp.typeMatch == null
                      ? t('incidents.linked.cmp.unknown')
                      : cmp.typeMatch
                        ? t('incidents.linked.cmp.match')
                        : t('incidents.linked.cmp.mismatch')}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="px-3 py-2.5 text-left font-medium text-slate-500">
                    {t('incidents.linked.row.ai')}
                  </th>
                  <td className="px-3 py-2.5">
                    <p>
                      {parent.aiPending
                        ? t('incidents.linked.source.aiPending')
                        : categoryLabel(parent.aiVerdict?.category ?? null)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{t('incidents.linked.source.aiParent')}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <p>{categoryLabel(cmp.quickType)}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{t('incidents.linked.source.aiReport')}</p>
                  </td>
                  <td className={`px-3 py-2.5 ${cmp.aiMatch === false ? CMP_WARN : CMP_PLAIN}`}>
                    {cmp.aiMatch == null
                      ? t('incidents.linked.cmp.unknown')
                      : cmp.aiMatch
                        ? t('incidents.linked.cmp.match')
                        : t('incidents.linked.cmp.mismatch')}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="px-3 py-2.5 text-left font-medium text-slate-500">
                    {t('incidents.linked.row.description')}
                  </th>
                  <td className="px-3 py-2.5 leading-relaxed break-words whitespace-pre-line">{parent.description || '—'}</td>
                  <td className="px-3 py-2.5 leading-relaxed break-words whitespace-pre-line">{selected.description || '—'}</td>
                  <td className="px-3 py-2.5 text-slate-400">—</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Quyết định cho báo cáo đang xem. */}
          {selected.status === 'Linked' && !readOnly && (
            <div className={`${STICKY_BAR} flex items-center justify-between gap-3 flex-wrap rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5`}>
              <p className="text-[11px] text-slate-500 flex-1 min-w-[180px]">
                {activeCount > 1 ? t('incidents.linked.nextHint') : t('incidents.linked.help')}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => startAction({ reportId: selected.incidentId, kind: 'unlink' })}
                  disabled={!!busyId}
                  title={t('incidents.linked.unlinkTitle')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-blue-200 bg-white text-xs font-bold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                >
                  <Split className="w-3.5 h-3.5" />
                  {t('incidents.linked.unlink')}
                </button>
                <button
                  onClick={() => startAction({ reportId: selected.incidentId, kind: 'confirm' })}
                  disabled={!!busyId}
                  title={t('incidents.linked.confirmTitle')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-slate-700 text-xs font-bold text-white hover:bg-slate-600 disabled:opacity-50"
                >
                  <CopyCheck className="w-3.5 h-3.5" />
                  {t('incidents.linked.confirm')}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {dialogOpen && pending && selected && (
        <DecisionDialog
          kind={pending.kind}
          reporterName={selected.reporterName || t('incidents.linked.anonymous')}
          note={note}
          onNoteChange={setNote}
          busy={busyId === selected.incidentId}
          error={actionError}
          onCancel={() => {
            setPending(null);
            setActionError(null);
          }}
          onSubmit={submit}
        />
      )}

      {photoCompare && selected && (
        <PhotoCompareViewer
          key={selected.incidentId}
          left={{ label: t('incidents.linked.map.parent'), dotClass: 'bg-red-700', items: parentPhotos }}
          right={{
            label: t('incidents.linked.reportOf', { name: selected.reporterName || t('incidents.linked.anonymous') }),
            dotClass: 'bg-blue-700',
            items: reportPhotos,
          }}
          startLeft={photoCompare.left}
          startRight={photoCompare.right}
          onClose={() => setPhotoCompare(null)}
        />
      )}
    </div>
  );
};
