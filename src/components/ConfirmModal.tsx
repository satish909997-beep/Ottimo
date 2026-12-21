import { AlertTriangle, Trash2, X } from 'lucide-react';

export interface ConfirmState {
  open: boolean;
  title: string;
  message: string;
  confirmText?: string;
  tone?: 'danger' | 'warn';
  onConfirm: () => void | Promise<void>;
}

export function ConfirmModal({
  state,
  busy,
  onClose,
}: {
  state: ConfirmState | null;
  busy?: boolean;
  onClose: () => void;
}) {
  if (!state || !state.open) return null;
  const isDanger = state.tone !== 'warn';

  return (
    <div
      className="fixed inset-0 z-[150] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-md p-6 text-center relative">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="absolute top-3 right-3 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>
        <div
          className={`w-12 h-12 rounded-full mx-auto mb-3.5 flex items-center justify-center ${
            isDanger ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-600'
          }`}
        >
          {isDanger ? <Trash2 className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
        </div>
        <h3 className="text-base font-bold text-slate-900 mb-1.5">{state.title}</h3>
        <p className="text-sm text-slate-600 leading-relaxed mb-6">{state.message}</p>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              await state.onConfirm();
              onClose();
            }}
            className={`px-4 py-2 rounded-lg text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 ${
              isDanger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-violet-700 hover:bg-violet-800'
            }`}
          >
            {busy ? 'Working...' : state.confirmText || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}
