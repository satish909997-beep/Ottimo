import { useEffect, useRef, useState } from 'react';
import { Settings2 } from 'lucide-react';

export interface ColumnDef {
  key: string;
  label: string;
  group: string;
  defaultWidth?: number;
  sticky?: boolean;
}

export interface ColumnGroupDef {
  id: string;
  label: string;
  color: string;
}

export interface TableViewPrefs {
  hidden: Record<string, boolean>;
  widths: Record<string, number>;
  freezeCount: number;
}

export function loadTablePrefs(storageKey: string, defaultFreeze: number): TableViewPrefs {
  try {
    const raw = localStorage.getItem(`od_view_${storageKey}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TableViewPrefs>;
      return {
        hidden: parsed.hidden || {},
        widths: parsed.widths || {},
        freezeCount:
          typeof parsed.freezeCount === 'number' ? parsed.freezeCount : defaultFreeze,
      };
    }
  } catch {
    // Ignore storage failures
  }
  return { hidden: {}, widths: {}, freezeCount: defaultFreeze };
}

export function saveTablePrefs(storageKey: string, prefs: TableViewPrefs): void {
  try {
    localStorage.setItem(`od_view_${storageKey}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage failures
  }
}

export function ColumnsControl({
  columns,
  groups,
  maxFreeze,
  prefs,
  onChange,
  onReset,
}: {
  columns: ColumnDef[];
  groups: ColumnGroupDef[];
  maxFreeze: number;
  prefs: TableViewPrefs;
  onChange: (next: TableViewPrefs) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  function toggleGroup(groupId: string) {
    const groupCols = columns.filter((c) => c.group === groupId);
    const anyHidden = groupCols.some((c) => prefs.hidden[c.key]);
    const nextHidden = { ...prefs.hidden };
    groupCols.forEach((c) => {
      if (anyHidden) delete nextHidden[c.key];
      else nextHidden[c.key] = true;
    });
    onChange({ ...prefs, hidden: nextHidden });
  }

  function toggleCol(colKey: string) {
    const nextHidden = { ...prefs.hidden };
    if (nextHidden[colKey]) delete nextHidden[colKey];
    else nextHidden[colKey] = true;
    onChange({ ...prefs, hidden: nextHidden });
  }

  return (
    <div className="flex items-center gap-1.5 flex-wrap" ref={popRef}>
      {groups.map((g) => {
        const gCols = columns.filter((c) => c.group === g.id);
        const visibleCount = gCols.filter((c) => !prefs.hidden[c.key]).length;
        const allOn = visibleCount === gCols.length;
        const allOff = visibleCount === 0;
        return (
          <button
            key={g.id}
            type="button"
            onClick={() => toggleGroup(g.id)}
            title={`Toggle ${g.label} columns`}
            className="px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
            style={
              allOn
                ? { backgroundColor: g.color, borderColor: g.color, color: '#fff' }
                : allOff
                ? {
                    backgroundColor: '#f1f5f9',
                    borderColor: '#cbd5e1',
                    color: '#64748b',
                    textDecoration: 'line-through',
                  }
                : { backgroundColor: '#fff', borderColor: g.color, color: g.color }
            }
          >
            {g.label} {visibleCount}/{gCols.length}
          </button>
        );
      })}

      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-600 hover:bg-slate-700 text-white text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Settings2 className="w-3.5 h-3.5" />
          Columns
        </button>

        {open && (
          <div className="absolute right-0 top-full mt-1.5 z-50 w-72 max-h-[70vh] overflow-auto bg-white border border-slate-200 rounded-xl shadow-xl p-3.5">
            <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-800">Freeze left columns</span>
              <select
                value={prefs.freezeCount}
                onChange={(e) =>
                  onChange({ ...prefs, freezeCount: Number(e.target.value) || 0 })
                }
                className="px-2 py-1 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:border-violet-600"
              >
                {Array.from({ length: maxFreeze + 1 }).map((_, idx) => (
                  <option key={idx} value={idx}>
                    {idx === 0 ? 'None' : idx}
                  </option>
                ))}
              </select>
            </div>

            {groups.map((g) => {
              const gCols = columns.filter((c) => c.group === g.id);
              return (
                <div key={g.id} className="mb-3 last:mb-0">
                  <div
                    className="text-[11px] font-bold uppercase tracking-wider mb-1.5"
                    style={{ color: g.color }}
                  >
                    {g.label}
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                    {gCols.map((c) => (
                      <label
                        key={c.key}
                        className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none"
                      >
                        <input
                          type="checkbox"
                          checked={!prefs.hidden[c.key]}
                          onChange={() => toggleCol(c.key)}
                          className="accent-violet-700 rounded cursor-pointer"
                        />
                        <span className="truncate">{c.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}

            <div className="flex items-center gap-2 pt-3 mt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => onChange({ ...prefs, hidden: {} })}
                className="flex-1 py-1.5 px-3 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Show All
              </button>
              <button
                type="button"
                onClick={() => {
                  onReset();
                  setOpen(false);
                }}
                className="flex-1 py-1.5 px-3 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Reset View
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
