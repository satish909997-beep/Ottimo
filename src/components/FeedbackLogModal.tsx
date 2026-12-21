import { History, X } from 'lucide-react';
import { FeedbackLog } from '../types';

export function FeedbackLogModal({
  open,
  logs,
  loading,
  onClose,
}: {
  open: boolean;
  logs: FeedbackLog[];
  loading: boolean;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[140] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-violet-700" />
            <h3 className="text-sm font-bold text-slate-900">Design Feedback Audit Log</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-auto flex-1">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading feedback logs...</div>
          ) : !logs.length ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No feedback changes logged yet.
            </div>
          ) : (
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5 text-left font-bold text-slate-600">Date</th>
                  <th className="px-3 py-2.5 text-left font-bold text-slate-600">Item #</th>
                  <th className="px-3 py-2.5 text-left font-bold text-slate-600">Client</th>
                  <th className="px-3 py-2.5 text-left font-bold text-slate-600">Item</th>
                  <th className="px-3 py-2.5 text-left font-bold text-slate-600">Change</th>
                  <th className="px-3 py-2.5 text-left font-bold text-slate-600">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => {
                  const rawTs = log.createdAt;
                  const dt =
                    typeof rawTs === 'string'
                      ? new Date(rawTs).toLocaleString('en-IN')
                      : (rawTs as { seconds?: number } | undefined)?.seconds
                      ? new Date(((rawTs as { seconds: number }).seconds) * 1000).toLocaleString('en-IN')
                      : '-';
                  return (
                    <tr key={log.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap tabular-nums">
                        {dt}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-800">
                        #{log.sno}
                      </td>
                      <td className="px-3 py-2 text-slate-800">{log.clientName}</td>
                      <td className="px-3 py-2 text-slate-700">{log.item}</td>
                      <td className="px-3 py-2 whitespace-nowrap font-medium text-slate-800">
                        <span className="text-slate-500">{log.oldFeedback || '-'}</span>
                        <span className="mx-1.5 text-slate-400">→</span>
                        <span className="text-violet-700 font-semibold">{log.newFeedback || '-'}</span>
                      </td>
                      <td className="px-3 py-2 text-slate-600">{log.changedBy}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
