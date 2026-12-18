import React from 'react';
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X, BellRing } from 'lucide-react';

export type StaffToastType = 'success' | 'warning' | 'error' | 'info';

export interface StaffToastMessage {
  id: string;
  type: StaffToastType;
  title: string;
  message: string;
  timestamp?: string;
}

interface StaffToastContainerProps {
  toasts: StaffToastMessage[];
  onDismiss: (id: string) => void;
}

const TOAST_ICONS: Record<StaffToastType, React.FC<{ className?: string }>> = {
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
  info: Info,
};

const TOAST_STYLES: Record<
  StaffToastType,
  {
    bg: string;
    border: string;
    iconColor: string;
    badgeBg: string;
    badgeText: string;
  }
> = {
  success: {
    bg: 'bg-white',
    border: 'border-emerald-500 shadow-emerald-500/10',
    iconColor: 'text-emerald-600',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
  },
  warning: {
    bg: 'bg-white',
    border: 'border-red-500 shadow-red-500/15',
    iconColor: 'text-red-600',
    badgeBg: 'bg-red-50',
    badgeText: 'text-red-700',
  },
  error: {
    bg: 'bg-white',
    border: 'border-rose-500 shadow-rose-500/15',
    iconColor: 'text-rose-600',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
  },
  info: {
    bg: 'bg-white',
    border: 'border-blue-500 shadow-blue-500/10',
    iconColor: 'text-blue-600',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
  },
};

export const StaffToastContainer: React.FC<StaffToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-3 right-3 z-[10001] flex flex-col gap-1.5 w-72 max-w-[calc(100vw-1.5rem)] pointer-events-none select-none">
      {toasts.map((toast) => {
        const Icon = TOAST_ICONS[toast.type] || BellRing;
        const style = TOAST_STYLES[toast.type] || TOAST_STYLES.info;

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-2 px-2.5 py-2 rounded-xl border ${style.border} ${style.bg} shadow-md backdrop-blur-md transition-all duration-200 animate-slideInRight`}
          >
            <div className={`p-1 rounded-lg ${style.badgeBg} ${style.iconColor} shrink-0 mt-0.5`}>
              <Icon className="w-3.5 h-3.5" />
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-1.5">
                <h4 className="text-xs font-bold text-slate-900 leading-tight truncate">
                  {toast.title}
                </h4>
                {toast.timestamp && (
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">{toast.timestamp}</span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5 leading-snug line-clamp-2 break-words">
                {toast.message}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
              aria-label="Đóng thông báo"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

