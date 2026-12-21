import { CheckCircle2, AlertCircle, X } from 'lucide-react';

export interface ToastItem {
  id: number;
  message: string;
  isError?: boolean;
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: ToastItem | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  return (
    <div
      role="status"
      className={`fixed top-4 right-4 z-[200] flex items-center gap-2.5 px-4 py-2.5 rounded-lg text-sm font-semibold shadow-lg transition-all ${
        toast.isError
          ? 'bg-red-600 text-white'
          : 'bg-slate-900 text-white'
      }`}
    >
      {toast.isError ? (
        <AlertCircle className="w-4 h-4 shrink-0" />
      ) : (
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
      )}
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="ml-1 opacity-75 hover:opacity-100 cursor-pointer"
        aria-label="Dismiss notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
