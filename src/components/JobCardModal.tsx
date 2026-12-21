import { Printer, X } from 'lucide-react';
import { DesignItem } from '../types';
import { formatDateDisplay } from '../lib/helpers';

export function JobCardModal({
  item,
  companyName,
  onClose,
}: {
  item: DesignItem | null;
  companyName: string;
  onClose: () => void;
}) {
  if (!item) return null;
  const orderDate = item.endDate
    ? formatDateDisplay(item.endDate)
    : new Date().toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });

  return (
    <div
      className="fixed inset-0 z-[140] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <h3 className="text-sm font-bold text-slate-900">
            Job Card — {item.drawingNo || `Item #${item.sno}`}
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="overflow-auto p-6" id="job-card-print-area">
          <div className="text-center mb-5">
            <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
              {companyName}
            </p>
            <h2 className="text-2xl font-bold tracking-wide text-slate-900 mt-1">
              JOB CARD
            </h2>
          </div>

          <table className="w-full border-collapse border border-slate-800 text-sm mb-4">
            <tbody>
              <tr>
                <td className="border border-slate-800 px-3 py-2 font-bold bg-slate-100 w-[18%]">
                  CLIENT NAME
                </td>
                <td className="border border-slate-800 px-3 py-2 w-[32%]">
                  {item.clientName}
                </td>
                <td className="border border-slate-800 px-3 py-2 font-bold bg-slate-100 w-[18%]">
                  ITEM
                </td>
                <td className="border border-slate-800 px-3 py-2 w-[32%]">
                  {item.item} {item.area ? `(${item.area})` : ''}
                </td>
              </tr>
              <tr>
                <td className="border border-slate-800 px-3 py-2 font-bold bg-slate-100">
                  DRAWING NO.
                </td>
                <td className="border border-slate-800 px-3 py-2 font-mono font-semibold">
                  {item.drawingNo || '-'}
                </td>
                <td className="border border-slate-800 px-3 py-2 font-bold bg-slate-100">
                  FINISH
                </td>
                <td className="border border-slate-800 px-3 py-2">
                  {item.finishes === 'Selected' ? 'As per selection' : item.finishes}
                </td>
              </tr>
              <tr>
                <td className="border border-slate-800 px-3 py-2 font-bold bg-slate-100">
                  PROJECT CODE
                </td>
                <td className="border border-slate-800 px-3 py-2 font-mono">
                  {item.projectCode}
                </td>
                <td className="border border-slate-800 px-3 py-2 font-bold bg-slate-100">
                  QUANTITY
                </td>
                <td className="border border-slate-800 px-3 py-2 tabular-nums">
                  {item.qty ?? ''}
                </td>
              </tr>
            </tbody>
          </table>

          <table className="w-1/2 border-collapse border border-slate-800 text-sm mb-5">
            <tbody>
              <tr>
                <td className="border border-slate-800 px-3 py-2 font-bold bg-slate-100 w-1/2">
                  DATE OF ORDER
                </td>
                <td className="border border-slate-800 px-3 py-2 tabular-nums">
                  {orderDate}
                </td>
              </tr>
              <tr>
                <td className="border border-slate-800 px-3 py-2 font-bold bg-slate-100">
                  DELIVERY DATE
                </td>
                <td className="border border-slate-800 px-3 py-2 tabular-nums">
                  {item.itemDispatchDate ? formatDateDisplay(item.itemDispatchDate) : ''}
                </td>
              </tr>
            </tbody>
          </table>

          <div className="text-sm font-bold text-slate-900 mb-2">MATERIAL LIST</div>
          <table className="w-full border-collapse border border-slate-800 text-xs">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-800 px-2 py-2 w-[8%] text-left">SR.NO.</th>
                <th className="border border-slate-800 px-2 py-2 w-[34%] text-left">MATERIAL</th>
                <th className="border border-slate-800 px-2 py-2 w-[16%] text-left">QUANTITY</th>
                <th className="border border-slate-800 px-2 py-2 w-[20%] text-left">MAKE</th>
                <th className="border border-slate-800 px-2 py-2 w-[22%] text-left">ISSUED ON</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 18 }).map((_, idx) => (
                <tr key={idx} className="h-7">
                  <td className="border border-slate-800 px-2 tabular-nums">{idx + 1}</td>
                  <td className="border border-slate-800 px-2" />
                  <td className="border border-slate-800 px-2" />
                  <td className="border border-slate-800 px-2" />
                  <td className="border border-slate-800 px-2" />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
