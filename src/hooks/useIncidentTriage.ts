import { useEffect, useMemo, useRef, useState } from 'react';
import { useDispatchStore } from '../context/DispatchContext';
import { showToast } from '../components/admin/common/toastStore';
import type {
  BlockDuration,
  IncidentCategory,
  OperatorCancellationCode,
  SeverityLevel,
  TrafficJamDecision,
} from '../types/incident';
import { useTranslation } from '../i18n';

/**
 * Thẩm định một ca trong drawer của Hàng đợi: duyệt, hủy (kèm chặn số), chuyển trạm.
 * Không giữ khóa mềm (bỏ 2026-11-26: mỗi trạm một Operator mỗi ca làm, không có chuyện hai người làm trùng). Hệ quả: mở ca
 * không chặn AI tự điều phối nữa — AI điều xong thì ca rời panel (`vanished`). Ca còn bị người khác giữ khóa (bản cũ / app
 * khác) thì drawer chỉ xem, vì backend vẫn trả 409.
 * Rời ca (đóng drawer, mở ca khác qua thông báo) khi đang nhập dở thì hỏi lại (`requestLeave`).
 */
export function useIncidentTriage({ onApproved }: { onApproved: (incidentId: string) => void }) {
  const { incidents, stations, approveIncident, rejectIncident, transferIncident, incidentGoneReason } = useDispatchStore();
  const { t } = useTranslation();
  const [openId, setOpenId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  /** Việc đang chờ Operator đồng ý rời ca đang nhập dở. */
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);

  // Ref: đọc được giá trị mới nhất trong hàm bất đồng bộ và lúc unmount.
  const openIdRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const submittingRef = useRef(false);

  const incident = useMemo(
    () => (openId ? incidents.find((i) => i.id === openId && i.status === 'pending') ?? null : null),
    [openId, incidents]
  );

  const moveTo = (id: string | null) => {
    openIdRef.current = id;
    dirtyRef.current = false;
    setOpenId(id);
    setActionError(null);
    setPendingLeave(null);
  };

  const open = (id: string) => {
    if (openIdRef.current === id) return;
    moveTo(id);
  };

  const close = () => moveTo(null);

  /** Rời ca đang mở rồi làm `action`; đang nhập dở thì chờ Operator đồng ý. Không mở ca nào → làm luôn. */
  const requestLeave = (action: () => void) => {
    if (submittingRef.current) return;
    if (!openIdRef.current) {
      action();
    } else if (dirtyRef.current) {
      setPendingLeave(() => action);
    } else {
      close();
      action();
    }
  };

  const confirmLeave = () => {
    const action = pendingLeave;
    close();
    action?.();
  };

  // Mã ca lần cuối còn thấy: ca bị hủy / gộp / chuyển trạm thì store đã gỡ, không còn để lấy mã.
  const lastCodeRef = useRef<{ id: string; code: string } | null>(null);
  if (incident) lastCodeRef.current = { id: incident.id, code: incident.code };

  /** Câu báo đúng trạng thái mới của ca (trước đây một câu liệt kê mọi khả năng). */
  const goneMessage = (id: string) => {
    const now = incidents.find((i) => i.id === id);
    const code = now?.code || (lastCodeRef.current?.id === id ? lastCodeRef.current.code : '') || '—';
    if (now?.status === 'approved') {
      return now.autoDispatch?.state === 'Dispatched'
        ? t('liveMap.triage.goneAutoDispatched', { code })
        : t('liveMap.triage.goneApproved', { code });
    }
    if (now?.status === 'completed') return t('liveMap.triage.goneCompleted', { code });
    const reason = incidentGoneReason(id);
    if (reason === 'cancelled') return t('liveMap.triage.goneCancelled', { code });
    if (reason === 'linked') return t('liveMap.triage.goneLinked', { code });
    if (reason === 'transferred') return t('liveMap.triage.goneTransferred', { code });
    return t('liveMap.triage.gone', { code });
  };

  // Ca không còn chờ thẩm định (người dân hủy, người khác xử lý, bị gộp, AI điều) → đóng drawer, về danh sách.
  const vanished = !!openId && !incident;
  useEffect(() => {
    if (!vanished || submitting) return;
    const message = goneMessage(openId!);
    moveTo(null);
    showToast(message, { kind: 'info', long: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vanished, submitting]);

  const submit = async (
    id: string,
    run: () => Promise<{ ok: boolean; message?: string }>,
    fallback: string,
    onDone: () => void
  ) => {
    submittingRef.current = true;
    setSubmitting(true);
    setActionError(null);
    const result = await run();
    submittingRef.current = false;
    setSubmitting(false);
    if (openIdRef.current !== id) return;
    if (!result.ok) {
      setActionError(result.message ?? fallback);
      return;
    }
    onDone();
  };

  const approve = (
    id: string,
    severity: SeverityLevel,
    overrideReason: string | undefined,
    category: IncidentCategory | undefined,
    trafficJam: TrafficJamDecision | undefined,
    incidentTypeCode: string | undefined,
    createTrafficHotspot = false
  ) =>
    submit(
      id,
      () => approveIncident(id, severity, overrideReason, category, trafficJam, incidentTypeCode, createTrafficHotspot),
      t('incidents.page.approveFailed'),
      () => {
        close();
        onApproved(id);
      }
    );

  const reject = (
    id: string,
    reason: string,
    blockDuration: BlockDuration | null,
    reasonCode: OperatorCancellationCode
  ) => submit(id, () => rejectIncident(id, reason, blockDuration, reasonCode), t('incidents.page.rejectFailed'), () =>
      moveTo(null)
    );

  const transfer = (id: string, stationId: string, reason: string) =>
    submit(id, () => transferIncident(id, stationId, reason), t('incidents.page.transferFailed'), () =>
      moveTo(null)
    );

  // Trạm nhận được: mọi trạm đang hoạt động trừ trạm đang phụ trách sự cố.
  const transferStations = useMemo(
    () => stations.filter((st) => st.id !== incident?.responsibleStationId),
    [stations, incident?.responsibleStationId]
  );

  return {
    openId,
    incident,
    submitting,
    actionError,
    transferStations,
    open,
    close,
    requestLeave,
    leavePending: !!pendingLeave,
    confirmLeave,
    cancelLeave: () => setPendingLeave(null),
    isDirty: () => dirtyRef.current,
    setDirty: (dirty: boolean) => {
      dirtyRef.current = dirty;
    },
    approve,
    reject,
    transfer,
  };
}
