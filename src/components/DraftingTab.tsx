import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckSquare,
  Download,
  ExternalLink,
  History,
  LayoutGrid,
  List,
  Pencil,
  Printer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ActiveSession,
  AttachmentStage,
  DesignItem,
  DRAWING_STATUS_OPTIONS,
  DrawingStatus,
  FEEDBACK_OPTIONS,
  FeedbackLog,
  FeedbackValue,
  Inquiry,
  PortalUser,
  PRIORITY_OPTIONS,
  ProductionStatus,
} from '../types';
import {
  exportToXlsx,
  formatDateDisplay,
  getYearMonth,
  isSafeUrl,
  monthLabel,
  parseErrorMessage,
} from '../lib/helpers';
import {
  addDrawingRevision,
  fetchFeedbackLogs,
  removeLatestDrawingRevision,
  updateDesignItem,
} from '../lib/firestoreService';
import {
  ColumnDef,
  ColumnGroupDef,
  ColumnsControl,
  loadTablePrefs,
  saveTablePrefs,
  TableViewPrefs,
} from './ColumnsControl';
import { ConfirmState } from './ConfirmModal';
import { FeedbackLogModal } from './FeedbackLogModal';
import { LinkAttachmentModal } from './LinkAttachmentModal';

const CHART_COLORS = [
  '#2563eb',
  '#7c3aed',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#06b6d4',
  '#6366f1',
];

const DRAFTING_GROUPS: ColumnGroupDef[] = [
  { id: 'info', label: 'Item Info', color: '#475569' },
  { id: 'docs', label: 'Documents', color: '#7c3aed' },
  { id: 'designer', label: 'Designer Data', color: '#ea580c' },
  { id: 'drafting', label: 'Drafting Work', color: '#2563eb' },
];

const DRAFTING_COLUMNS: ColumnDef[] = [
  { key: 'select', label: 'Sel', group: 'info', defaultWidth: 38, sticky: true },
  { key: 'sno', label: 'S.No', group: 'info', defaultWidth: 54, sticky: true },
  { key: 'projectCode', label: 'Code', group: 'info', defaultWidth: 88, sticky: true },
  { key: 'clientName', label: 'Client', group: 'info', defaultWidth: 145, sticky: true },
  { key: 'area', label: 'Area', group: 'info', defaultWidth: 105 },
  { key: 'item', label: 'Item', group: 'info', defaultWidth: 155 },
  { key: 'qty', label: 'Qty', group: 'info', defaultWidth: 52 },
  { key: 'boqPi', label: 'BOQ / PI', group: 'docs', defaultWidth: 104 },
  { key: 'priority', label: 'Priority', group: 'designer', defaultWidth: 80 },
  { key: 'finishes', label: 'Finishes', group: 'designer', defaultWidth: 102 },
  { key: 'holdStatus', label: 'Hold', group: 'designer', defaultWidth: 78 },
  { key: 'designer', label: 'Lead', group: 'designer', defaultWidth: 96 },
  { key: 'itemDispatchDate', label: 'Dispatch', group: 'designer', defaultWidth: 96 },
  { key: 'designerCheck', label: 'Des. Check', group: 'designer', defaultWidth: 86 },
  { key: 'assignTo', label: 'Assign To', group: 'drafting', defaultWidth: 122 },
  { key: 'startDate', label: 'Start Date', group: 'drafting', defaultWidth: 92 },
  { key: 'drawingStatus', label: 'Drawing Status', group: 'drafting', defaultWidth: 122 },
  { key: 'drawingFile', label: 'Drawing File', group: 'drafting', defaultWidth: 185 },
  { key: 'feedback', label: 'Feedback', group: 'drafting', defaultWidth: 96 },
  { key: 'checkedBy', label: 'Checked By', group: 'drafting', defaultWidth: 120 },
  { key: 'sentToProduction', label: 'Production', group: 'drafting', defaultWidth: 142 },
  { key: 'drawingNo', label: 'Drawing No', group: 'drafting', defaultWidth: 112 },
  { key: 'jobCard', label: 'Job Card', group: 'drafting', defaultWidth: 92 },
  { key: 'action', label: 'Edit', group: 'drafting', defaultWidth: 58 },
];

type SortDir = 'asc' | 'desc';

function canSendProduction(it: DesignItem): boolean {
  return (
    it.drawingStatus === 'Completed' &&
    it.holdStatus !== 'On Hold' &&
    Boolean(it.designerCheck) &&
    Boolean(it.checkedBy)
  );
}

function productionLockReason(it: DesignItem): string {
  const missing: string[] = [];
  if (it.drawingStatus !== 'Completed') missing.push('Drawing Status = Completed');
  if (it.holdStatus === 'On Hold') missing.push('Hold = Active');
  if (!it.checkedBy) missing.push('Checked By');
  if (!it.designerCheck) missing.push('Designer Check');
  return missing.length ? `Needs: ${missing.join(', ')}` : 'Ready to send to production';
}

export function DraftingTab({
  session,
  inquiries,
  designItems,
  portalUsers,
  loading,
  notify,
  askConfirm,
  onOpenJobCard,
}: {
  session: ActiveSession;
  inquiries: Inquiry[];
  designItems: DesignItem[];
  portalUsers: PortalUser[];
  loading: boolean;
  notify: (msg: string, isError?: boolean) => void;
  askConfirm: (state: Omit<ConfirmState, 'open'>) => void;
  onOpenJobCard: (item: DesignItem) => void;
}) {
  const canManageDrafting = session.isSuperAdmin || session.draftAdmin;
  const canSeeAll = session.isAdmin || session.fullAccess || session.draftAdmin;

  const [subTab, setSubTab] = useState<'tracker' | 'dashboard'>('tracker');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>(() => {
    try {
      return localStorage.getItem('od_drafting_view') === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const [prefs, setPrefs] = useState<TableViewPrefs>(() => loadTablePrefs('drafting', 4));

  // Filters
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [assignFilter, setAssignFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [feedbackFilter, setFeedbackFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [dateField, setDateField] = useState<'dispatchDate' | 'itemDispatchDate' | 'startDate' | 'endDate'>('dispatchDate');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Dashboard filters
  const [dashAssign, setDashAssign] = useState('');
  const [dashClient, setDashClient] = useState('');
  const [dashMonth, setDashMonth] = useState('');

  // Sort & Pagination
  const [sortKey, setSortKey] = useState<'sno' | 'clientName' | 'item' | 'assignTo' | 'drawingStatus' | 'itemDispatchDate'>('sno');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [pageSize, setPageSize] = useState<number>(50);
  const [page, setPage] = useState<number>(1);

  // Bulk Selection (Admin / Draft Admin)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkAssign, setBulkAssign] = useState('');
  const [bulkCheckedBy, setBulkCheckedBy] = useState('');
  const [bulkProd, setBulkProd] = useState<'' | ProductionStatus>('');
  const [bulkBusy, setBulkBusy] = useState(false);

  // Modals
  const [attachTarget, setAttachTarget] = useState<DesignItem | null>(null);
  const [historyTarget, setHistoryTarget] = useState<DesignItem | null>(null);
  const [feedbackLogOpen, setFeedbackLogOpen] = useState(false);
  const [feedbackLogs, setFeedbackLogs] = useState<FeedbackLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const [editTarget, setEditTarget] = useState<DesignItem | null>(null);
  const [editForm, setEditForm] = useState({
    assignTo: '',
    drawingStatus: 'Not Started' as DrawingStatus,
    feedback: '' as FeedbackValue,
    checkedBy: '',
    sentToProduction: 'Select' as ProductionStatus,
    remark: '',
    comments: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const inquiryByCode = useMemo(() => {
    const map: Record<string, Inquiry> = {};
    inquiries.forEach((inq) => {
      if (inq.projectCode) map[inq.projectCode] = inq;
    });
    return map;
  }, [inquiries]);

  const draftingUsers = useMemo(() => {
    return portalUsers.filter((u) => u.drafting && !u.disabled).map((u) => u.name);
  }, [portalUsers]);

  const checkerOptions = useMemo(() => {
    return Array.from(
      new Set(
        portalUsers
          .filter((u) => (u.draftAdmin || u.fullAccess || u.drafting) && !u.disabled)
          .map((u) => u.name)
      )
    ).sort();
  }, [portalUsers]);

  const scopedItems = useMemo(() => {
    if (canSeeAll) return designItems;
    const me = session.name.trim().toLowerCase();
    return designItems.filter((it) => (it.assignTo || '').trim().toLowerCase() === me);
  }, [designItems, canSeeAll, session.name]);

  const projectsList = useMemo(() => {
    return Array.from(new Set(scopedItems.map((i) => i.projectCode).filter(Boolean))).sort();
  }, [scopedItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopedItems.filter((it) => {
      if (projectFilter && it.projectCode !== projectFilter) return false;
      if (assignFilter === '__unassigned__' && it.assignTo) return false;
      if (assignFilter && assignFilter !== '__unassigned__' && it.assignTo !== assignFilter) return false;
      if (statusFilter && it.drawingStatus !== statusFilter) return false;
      if (feedbackFilter === '__none__' && it.feedback) return false;
      if (feedbackFilter && feedbackFilter !== '__none__' && it.feedback !== feedbackFilter) return false;
      if (priorityFilter && it.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${it.sno} ${it.projectCode} ${it.clientName} ${it.area} ${it.item} ${it.assignTo} ${it.drawingNo} ${it.checkedBy}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (dateFrom || dateTo) {
        const dv = (it[dateField] || '').slice(0, 10);
        if (!dv) return false;
        if (dateFrom && dv < dateFrom) return false;
        if (dateTo && dv > dateTo) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'sno') cmp = (a.sno || 0) - (b.sno || 0);
      else cmp = String(a[sortKey] || '').localeCompare(String(b[sortKey] || ''));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [
    scopedItems,
    projectFilter,
    assignFilter,
    statusFilter,
    feedbackFilter,
    priorityFilter,
    search,
    dateField,
    dateFrom,
    dateTo,
    sortKey,
    sortDir,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  const visibleCols = useMemo(
    () =>
      DRAFTING_COLUMNS.filter((c) => {
        if (c.key === 'select' && !canManageDrafting) return false;
        return !prefs.hidden[c.key];
      }),
    [prefs.hidden, canManageDrafting]
  );

  const stickyOffsets = useMemo(() => {
    const offsets: Record<string, number> = {};
    let acc = 0;
    visibleCols.forEach((c, idx) => {
      if (idx < prefs.freezeCount) {
        offsets[c.key] = acc;
        acc += prefs.widths[c.key] ?? c.defaultWidth ?? 120;
      }
    });
    return offsets;
  }, [visibleCols, prefs.freezeCount, prefs.widths]);

  function updatePrefs(next: TableViewPrefs) {
    setPrefs(next);
    saveTablePrefs('drafting', next);
  }

  function startResize(e: React.MouseEvent, colKey: string, initialWidth: number) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    function onMove(ev: MouseEvent) {
      const nextW = Math.max(46, Math.min(420, initialWidth + (ev.clientX - startX)));
      updatePrefs({ ...prefs, widths: { ...prefs.widths, [colKey]: nextW } });
    }
    function onUp() {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  function toggleSort(key: typeof sortKey) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(key === 'sno' ? 'desc' : 'asc');
    }
  }

  function clearFilters() {
    setSearch('');
    setProjectFilter('');
    setAssignFilter('');
    setStatusFilter('');
    setFeedbackFilter('');
    setPriorityFilter('');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  }

  async function openFeedbackLogs() {
    setFeedbackLogOpen(true);
    setLoadingLogs(true);
    try {
      const logs = await fetchFeedbackLogs(150);
      setFeedbackLogs(logs);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setLoadingLogs(false);
    }
  }

  async function quickUpdate(
    item: DesignItem,
    changes: Partial<DesignItem>,
    keys: (keyof DesignItem)[],
    label: string
  ) {
    try {
      const res = await updateDesignItem(item, changes, session.name, keys);
      if (changes.sentToProduction === 'Sent to Production' && res.drawingNo) {
        notify(`Sent #${item.sno} to Production — ${res.drawingNo}`);
      } else {
        notify(label);
      }
    } catch (err) {
      notify(parseErrorMessage(err), true);
    }
  }

  async function applyBulkUpdate() {
    if (!selectedIds.size || !canManageDrafting) return;
    if (!bulkAssign && !bulkCheckedBy && !bulkProd) {
      notify('Choose at least one bulk field.', true);
      return;
    }
    setBulkBusy(true);
    let updated = 0;
    let skipped = 0;
    try {
      const targets = designItems.filter((it) => selectedIds.has(it.id));
      for (const it of targets) {
        const changes: Partial<DesignItem> = {};
        const keys: (keyof DesignItem)[] = [];
        if (bulkAssign) {
          changes.assignTo = bulkAssign === '__clear__' ? '' : bulkAssign;
          keys.push('assignTo', 'startDwg', 'startDate');
        }
        if (bulkCheckedBy) {
          const val = bulkCheckedBy === '__clear__' ? '' : bulkCheckedBy;
          changes.checkedBy = val;
          keys.push('checkedBy');
          if (it.checkedBy && !val && session.isSuperAdmin) {
            changes.designerCheck = false;
            keys.push('designerCheck');
          }
        }
        if (bulkProd === 'Sent to Production') {
          const effectiveCheckedBy =
            bulkCheckedBy === '__clear__' ? '' : bulkCheckedBy || it.checkedBy;
          const mock = { ...it, checkedBy: effectiveCheckedBy };
          if (canSendProduction(mock)) {
            changes.sentToProduction = 'Sent to Production';
            keys.push('sentToProduction', 'endDate', 'drawingNo', 'jobCardLink');
          } else {
            skipped++;
          }
        } else if (bulkProd === 'Select') {
          changes.sentToProduction = 'Select';
          keys.push('sentToProduction', 'endDate');
        }
        if (!keys.length) continue;
        await updateDesignItem(it, changes, session.name, keys);
        updated++;
      }
      setBulkAssign('');
      setBulkCheckedBy('');
      setBulkProd('');
      setSelectedIds(new Set());
      notify(
        skipped
          ? `Updated ${updated} item(s). ${skipped} skipped for Production (requirements incomplete).`
          : `Updated ${updated} item(s).`
      );
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setBulkBusy(false);
    }
  }

  function openEdit(it: DesignItem) {
    setEditTarget(it);
    setEditForm({
      assignTo: it.assignTo || '',
      drawingStatus: it.drawingStatus || 'Not Started',
      feedback: it.feedback || '',
      checkedBy: it.checkedBy || '',
      sentToProduction: it.sentToProduction || 'Select',
      remark: it.remark || '',
      comments: it.comments || '',
    });
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      const changes: Partial<DesignItem> = {
        drawingStatus: editForm.drawingStatus,
        feedback: editForm.feedback,
        remark: editForm.remark,
        comments: editForm.comments,
      };
      const keys: (keyof DesignItem)[] = [
        'drawingStatus',
        'feedback',
        'feedbackDate',
        'remark',
        'comments',
      ];
      if (canManageDrafting) {
        changes.assignTo = editForm.assignTo;
        changes.checkedBy = editForm.checkedBy;
        keys.push('assignTo', 'startDwg', 'startDate', 'checkedBy');
        if (editTarget.checkedBy && !editForm.checkedBy && session.isSuperAdmin) {
          changes.designerCheck = false;
          keys.push('designerCheck');
        }
      }
      if (editForm.sentToProduction !== editTarget.sentToProduction) {
        changes.sentToProduction = editForm.sentToProduction;
        keys.push('sentToProduction', 'endDate', 'drawingNo', 'jobCardLink');
      }
      await updateDesignItem(editTarget, changes, session.name, keys);
      setEditTarget(null);
      notify(`Saved #${editTarget.sno}`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSavingEdit(false);
    }
  }

  function handleExport() {
    exportToXlsx('Ottimo_Drafting_Work', [
      {
        name: 'Drafting',
        rows: filteredItems.map((it) => ({
          'S.No': it.sno,
          'Project Code': it.projectCode,
          Client: it.clientName,
          Area: it.area,
          Item: it.item,
          Qty: it.qty ?? '',
          Priority: it.priority,
          Finishes: it.finishes,
          Hold: it.holdStatus,
          'Project Lead': it.designer,
          'Assign To': it.assignTo,
          'Start Date': formatDateDisplay(it.startDate),
          'Drawing Status': it.drawingStatus,
          'Drawing Stage': it.attachmentStage,
          'Drawing Link': it.attachmentUrl,
          Feedback: it.feedback,
          'Checked By': it.checkedBy,
          'Designer Check': it.designerCheck ? 'Yes' : 'No',
          Production: it.sentToProduction,
          'Drawing No': it.drawingNo,
          'End Date': formatDateDisplay(it.endDate),
          Remark: it.remark,
          Comments: it.comments,
        })),
      },
    ]);
  }

  // Dashboard stats
  const dashItems = useMemo(() => {
    return scopedItems.filter((it) => {
      if (dashAssign && it.assignTo !== dashAssign) return false;
      if (dashClient && it.clientName !== dashClient) return false;
      if (dashMonth) {
        const ym = getYearMonth(it.startDate || it.dispatchDate || it.itemDispatchDate);
        if (ym !== dashMonth) return false;
      }
      return true;
    });
  }, [scopedItems, dashAssign, dashClient, dashMonth]);

  const dashMonths = useMemo(() => {
    const s = new Set<string>();
    scopedItems.forEach((it) => {
      const ym = getYearMonth(it.startDate || it.dispatchDate || it.itemDispatchDate);
      if (ym) s.add(ym);
    });
    return Array.from(s).sort().reverse();
  }, [scopedItems]);

  const dashClients = useMemo(() => {
    return Array.from(new Set(scopedItems.map((it) => it.clientName).filter(Boolean))).sort();
  }, [scopedItems]);

  const dashStats = useMemo(() => {
    const total = dashItems.length;
    const completed = dashItems.filter((i) => i.drawingStatus === 'Completed').length;
    const inProgress = dashItems.filter((i) => i.drawingStatus === 'In Progress').length;
    const feedbackGiven = dashItems.filter((i) => Boolean(i.feedback)).length;
    const sentProd = dashItems.filter((i) => i.sentToProduction === 'Sent to Production').length;

    const countBy = (fn: (it: DesignItem) => string) => {
      const m: Record<string, number> = {};
      dashItems.forEach((it) => {
        const k = fn(it) || 'Unassigned';
        m[k] = (m[k] || 0) + 1;
      });
      return Object.entries(m)
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value);
    };

    const monthMap: Record<string, number> = {};
    dashItems.forEach((it) => {
      const ym = getYearMonth(it.startDate || it.dispatchDate || it.itemDispatchDate);
      if (ym) monthMap[ym] = (monthMap[ym] || 0) + 1;
    });

    return {
      total,
      completed,
      inProgress,
      feedbackGiven,
      sentProd,
      byAssign: countBy((i) => i.assignTo || 'Unassigned'),
      byClient: countBy((i) => i.clientName || 'Unknown')
        .slice(0, 10)
        .map((x) => ({ name: x.name.length > 18 ? `${x.name.slice(0, 16)}…` : x.name, value: x.value })),
      byStatus: countBy((i) => i.drawingStatus),
      byFeedback: countBy((i) => i.feedback || 'Pending'),
      byProd: countBy((i) => (i.sentToProduction === 'Sent to Production' ? 'Sent' : 'Not Sent')),
      byChecked: countBy((i) => i.checkedBy || 'Pending'),
      monthData: Object.entries(monthMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([ym, value]) => ({ name: monthLabel(ym), value })),
    };
  }, [dashItems]);

  const activeHistoryItem = useMemo(() => {
    if (!historyTarget) return null;
    return designItems.find((d) => d.id === historyTarget.id) || historyTarget;
  }, [historyTarget, designItems]);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 p-3.5 overflow-hidden bg-slate-50">
      {/* Sub-navigation + Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center gap-3 shadow-xs shrink-0">
        <div className="inline-flex bg-slate-100 rounded-lg p-1 shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('tracker')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap ${
              subTab === 'tracker' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Work Tracker
          </button>
          <button
            type="button"
            onClick={() => setSubTab('dashboard')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap ${
              subTab === 'dashboard' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Dashboard
          </button>
        </div>

        {subTab === 'tracker' ? (
          <div className="flex flex-wrap items-end gap-2 flex-1 min-w-0">
            <label className="flex flex-col gap-0.5 min-w-[150px] flex-1 max-w-[210px]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                Search
                <span className="bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded font-mono tabular-nums">
                  {filteredItems.length}
                </span>
              </span>
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Client / item / code / dwg"
                className="h-8 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Project</span>
              <select
                value={projectFilter}
                onChange={(e) => {
                  setProjectFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All ({scopedItems.length})</option>
                {projectsList.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Assign To</span>
              <select
                value={assignFilter}
                onChange={(e) => {
                  setAssignFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All</option>
                <option value="__unassigned__">Unassigned</option>
                {draftingUsers.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Status</span>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All</option>
                {DRAWING_STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Feedback</span>
              <select
                value={feedbackFilter}
                onChange={(e) => {
                  setFeedbackFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All</option>
                <option value="__none__">Pending</option>
                {FEEDBACK_OPTIONS.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Priority</span>
              <select
                value={priorityFilter}
                onChange={(e) => {
                  setPriorityFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All</option>
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Date</span>
              <select
                value={dateField}
                onChange={(e) =>
                  setDateField(e.target.value as 'dispatchDate' | 'itemDispatchDate' | 'startDate' | 'endDate')
                }
                className="h-8 px-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="dispatchDate">Handover</option>
                <option value="itemDispatchDate">Dispatch</option>
                <option value="startDate">Start</option>
                <option value="endDate">End</option>
              </select>
            </label>

            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              aria-label="Date from"
              className="h-8 px-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              aria-label="Date to"
              className="h-8 px-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            />
            <button
              type="button"
              onClick={clearFilters}
              className="h-8 px-3 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              Clear
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-2.5 flex-1">
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Assign To</span>
              <select
                value={dashAssign}
                onChange={(e) => setDashAssign(e.target.value)}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All Draftsmen</option>
                {draftingUsers.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Client</span>
              <select
                value={dashClient}
                onChange={(e) => setDashClient(e.target.value)}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All Clients</option>
                {dashClients.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Month</span>
              <select
                value={dashMonth}
                onChange={(e) => setDashMonth(e.target.value)}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All Months</option>
                {dashMonths.map((ym) => (
                  <option key={ym} value={ym}>{monthLabel(ym)}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                setDashAssign('');
                setDashClient('');
                setDashMonth('');
              }}
              className="h-8 px-3 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="h-8 ml-auto inline-flex items-center gap-1.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
          </div>
        )}
      </div>

      {subTab === 'tracker' ? (
        <div className="flex-1 min-h-0 flex flex-col bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-sm font-bold text-slate-900 tabular-nums">
                Drafting Queue ({filteredItems.length})
              </h2>
              {canManageDrafting && selectedIds.size > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1">
                  <span className="text-[11px] font-bold text-blue-800 flex items-center gap-1 tabular-nums">
                    <CheckSquare className="w-3.5 h-3.5" />
                    {selectedIds.size} selected
                  </span>
                  <select
                    value={bulkAssign}
                    onChange={(e) => setBulkAssign(e.target.value)}
                    className="h-6 px-1.5 text-[11px] border border-blue-200 rounded bg-white"
                  >
                    <option value="">Assign To…</option>
                    <option value="__clear__">(Unassign)</option>
                    {draftingUsers.map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                  <select
                    value={bulkCheckedBy}
                    onChange={(e) => setBulkCheckedBy(e.target.value)}
                    className="h-6 px-1.5 text-[11px] border border-blue-200 rounded bg-white"
                  >
                    <option value="">Checked By…</option>
                    <option value="__clear__">(Clear)</option>
                    {checkerOptions.map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                  <select
                    value={bulkProd}
                    onChange={(e) => setBulkProd(e.target.value as '' | ProductionStatus)}
                    className="h-6 px-1.5 text-[11px] border border-blue-200 rounded bg-white"
                  >
                    <option value="">Production…</option>
                    <option value="Sent to Production">Send to Production</option>
                    <option value="Select">Revert to Pending</option>
                  </select>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={applyBulkUpdate}
                    className="h-6 px-2.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {bulkBusy ? 'Applying…' : 'Apply'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="h-6 px-1.5 text-[11px] text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex border border-slate-200 rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('list');
                    localStorage.setItem('od_drafting_view', 'list');
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    viewMode === 'list' ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  List View
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('grid');
                    localStorage.setItem('od_drafting_view', 'grid');
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    viewMode === 'grid' ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  Expand View
                </button>
              </div>

              {viewMode === 'list' && (
                <ColumnsControl
                  columns={DRAFTING_COLUMNS}
                  groups={DRAFTING_GROUPS}
                  maxFreeze={4}
                  prefs={prefs}
                  onChange={updatePrefs}
                  onReset={() => updatePrefs({ hidden: {}, widths: {}, freezeCount: 4 })}
                />
              )}

              <button
                type="button"
                onClick={openFeedbackLogs}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-violet-700 hover:bg-violet-800 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                <History className="w-3.5 h-3.5" />
                Feedback Logs
              </button>

              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export Excel
              </button>
            </div>
          </div>

          {loading ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
              Loading drafting queue…
            </div>
          ) : !filteredItems.length ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <p className="text-sm font-semibold text-slate-700">No drafting items found</p>
              <p className="text-xs text-slate-500 mt-1">
                Items added by the Designer team will appear here automatically.
              </p>
            </div>
          ) : viewMode === 'list' ? (
            <div className="flex-1 min-h-0 overflow-auto data-scroll">
              <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
                <thead className="sticky top-0 z-20">
                  <tr>
                    {visibleCols.map((c, idx) => {
                      const isSticky = idx < prefs.freezeCount;
                      const w = prefs.widths[c.key] ?? c.defaultWidth ?? 120;
                      const sortable = ['sno', 'clientName', 'item', 'assignTo', 'drawingStatus', 'itemDispatchDate'].includes(c.key);
                      const headBg =
                        c.group === 'docs'
                          ? 'bg-violet-50 text-violet-900 border-b-violet-200'
                          : c.group === 'designer'
                          ? 'bg-orange-50 text-orange-900 border-b-orange-200'
                          : c.group === 'drafting'
                          ? 'bg-blue-50 text-blue-900 border-b-blue-200'
                          : 'bg-slate-100 text-slate-700 border-b-slate-200';
                      return (
                        <th
                          key={c.key}
                          style={{
                            width: w,
                            minWidth: w,
                            maxWidth: w,
                            ...(isSticky ? { left: stickyOffsets[c.key] } : {}),
                          }}
                          className={`relative px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wider border-b border-r border-slate-200 select-none ${headBg} ${
                            isSticky ? 'sticky z-30' : ''
                          } ${idx === prefs.freezeCount - 1 ? 'shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)]' : ''}`}
                        >
                          {c.key === 'select' ? (
                            <input
                              type="checkbox"
                              checked={pageItems.length > 0 && pageItems.every((it) => selectedIds.has(it.id))}
                              onChange={() => {
                                const allSel = pageItems.every((it) => selectedIds.has(it.id));
                                setSelectedIds((prev) => {
                                  const next = new Set(prev);
                                  pageItems.forEach((it) => (allSel ? next.delete(it.id) : next.add(it.id)));
                                  return next;
                                });
                              }}
                              className="accent-blue-600 cursor-pointer"
                            />
                          ) : sortable ? (
                            <button
                              type="button"
                              onClick={() => toggleSort(c.key as typeof sortKey)}
                              className="flex items-center gap-1 cursor-pointer w-full text-left"
                            >
                              <span className="truncate">{c.label}</span>
                              {sortKey === c.key && (
                                <span className="text-[9px]">{sortDir === 'asc' ? '▲' : '▼'}</span>
                              )}
                            </button>
                          ) : (
                            <span className="truncate block">{c.label}</span>
                          )}
                          <span className="col-resizer" onMouseDown={(e) => startResize(e, c.key, w)} />
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((it) => {
                    const isSel = selectedIds.has(it.id);
                    const inq = inquiryByCode[it.projectCode];
                    const readyProd = canSendProduction(it);
                    const isSent = it.sentToProduction === 'Sent to Production';
                    const hist = it.attachmentHistory || [];
                    return (
                      <tr
                        key={it.id}
                        className={`group ${
                          it.holdStatus === 'On Hold'
                            ? 'bg-red-50/40'
                            : isSent
                            ? 'bg-emerald-50/35'
                            : isSel
                            ? 'bg-blue-50/50'
                            : 'bg-white hover:bg-slate-50/80'
                        }`}
                      >
                        {visibleCols.map((c, idx) => {
                          const isSticky = idx < prefs.freezeCount;
                          const w = prefs.widths[c.key] ?? c.defaultWidth ?? 120;
                          const stickyCls = isSticky
                            ? `sticky z-10 ${
                                it.holdStatus === 'On Hold'
                                  ? 'bg-red-50'
                                  : isSent
                                  ? 'bg-emerald-50'
                                  : isSel
                                  ? 'bg-blue-50'
                                  : 'bg-white group-hover:bg-slate-50'
                              }`
                            : '';
                          const shadowCls =
                            idx === prefs.freezeCount - 1
                              ? 'shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)]'
                              : '';
                          const cellProps = {
                            style: {
                              width: w,
                              minWidth: w,
                              maxWidth: w,
                              ...(isSticky ? { left: stickyOffsets[c.key] } : {}),
                            },
                            className: `px-2 py-1.5 border-b border-r border-slate-100 align-middle ${stickyCls} ${shadowCls}`,
                          };

                          switch (c.key) {
                            case 'select':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <input
                                    type="checkbox"
                                    checked={isSel}
                                    onChange={() =>
                                      setSelectedIds((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(it.id)) next.delete(it.id);
                                        else next.add(it.id);
                                        return next;
                                      })
                                    }
                                    className="accent-blue-600 cursor-pointer"
                                  />
                                </td>
                              );
                            case 'sno':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span className="font-mono font-semibold text-slate-700 tabular-nums">
                                    {it.sno}
                                  </span>
                                </td>
                              );
                            case 'projectCode':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span className="font-mono text-[11px] font-bold text-indigo-800 bg-indigo-50 px-1.5 py-0.5 rounded">
                                    {it.projectCode}
                                  </span>
                                </td>
                              );
                            case 'clientName':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <div className="font-medium text-slate-800 truncate" title={it.clientName}>
                                    {it.clientName}
                                  </div>
                                </td>
                              );
                            case 'area':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <div className="text-slate-600 truncate">{it.area || '-'}</div>
                                </td>
                              );
                            case 'item':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <div className="font-semibold text-slate-900 truncate" title={it.item}>
                                    {it.item}
                                  </div>
                                </td>
                              );
                            case 'qty':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span className="tabular-nums font-medium">{it.qty ?? '-'}</span>
                                </td>
                              );
                            case 'boqPi':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                                    {inq?.boqAttachmentUrl && isSafeUrl(inq.boqAttachmentUrl) ? (
                                      <a
                                        href={inq.boqAttachmentUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 hover:bg-violet-200"
                                      >
                                        BOQ
                                      </a>
                                    ) : (
                                      <span className="text-slate-300">BOQ</span>
                                    )}
                                    {inq?.piAttachmentUrl && isSafeUrl(inq.piAttachmentUrl) ? (
                                      <a
                                        href={inq.piAttachmentUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 hover:bg-indigo-200"
                                      >
                                        PI
                                      </a>
                                    ) : (
                                      <span className="text-slate-300">PI</span>
                                    )}
                                  </div>
                                </td>
                              );
                            case 'priority':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      it.priority === 'High'
                                        ? 'bg-red-100 text-red-700'
                                        : it.priority === 'Low'
                                        ? 'bg-slate-100 text-slate-600'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {it.priority}
                                  </span>
                                </td>
                              );
                            case 'finishes':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span
                                    className={`text-[10px] font-semibold ${
                                      it.finishes === 'Selected' ? 'text-emerald-700' : 'text-slate-400'
                                    }`}
                                  >
                                    {it.finishes}
                                  </span>
                                </td>
                              );
                            case 'holdStatus':
                              return (
                                <td key={c.key} {...cellProps}>
                                  {it.holdStatus === 'On Hold' ? (
                                    <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold">
                                      On Hold
                                    </span>
                                  ) : (
                                    <span className="text-slate-500 text-[10px]">Active</span>
                                  )}
                                </td>
                              );
                            case 'designer':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span className="text-slate-700 truncate block">{it.designer || '-'}</span>
                                </td>
                              );
                            case 'itemDispatchDate':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span className="tabular-nums text-slate-600">
                                    {formatDateDisplay(it.itemDispatchDate) || '-'}
                                  </span>
                                </td>
                              );
                            case 'designerCheck':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      it.designerCheck
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-slate-100 text-slate-400'
                                    }`}
                                  >
                                    {it.designerCheck ? 'Checked' : 'Pending'}
                                  </span>
                                </td>
                              );
                            case 'assignTo':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <select
                                    disabled={!canManageDrafting}
                                    value={it.assignTo || ''}
                                    onChange={(e) =>
                                      quickUpdate(
                                        it,
                                        { assignTo: e.target.value },
                                        ['assignTo', 'startDwg', 'startDate'],
                                        `Assigned #${it.sno}`
                                      )
                                    }
                                    className="w-full h-6 px-1 text-[11px] border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-600 cursor-pointer disabled:cursor-not-allowed"
                                  >
                                    <option value="">Unassigned</option>
                                    {draftingUsers.map((n) => (
                                      <option key={n} value={n}>{n}</option>
                                    ))}
                                  </select>
                                </td>
                              );
                            case 'startDate':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span className="tabular-nums text-slate-600">
                                    {formatDateDisplay(it.startDate) || '-'}
                                  </span>
                                </td>
                              );
                            case 'drawingStatus':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <select
                                    value={it.drawingStatus}
                                    onChange={(e) =>
                                      quickUpdate(
                                        it,
                                        { drawingStatus: e.target.value as DrawingStatus },
                                        ['drawingStatus'],
                                        `Drawing status updated for #${it.sno}`
                                      )
                                    }
                                    className={`w-full h-6 px-1 text-[11px] font-semibold border rounded cursor-pointer ${
                                      it.drawingStatus === 'Completed'
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : it.drawingStatus === 'In Progress'
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : 'bg-slate-50 text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    {DRAWING_STATUS_OPTIONS.map((s) => (
                                      <option key={s} value={s}>{s}</option>
                                    ))}
                                  </select>
                                </td>
                              );
                            case 'drawingFile':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <div className="flex items-center gap-1 flex-wrap">
                                    {it.attachmentUrl && isSafeUrl(it.attachmentUrl) && (
                                      <a
                                        href={it.attachmentUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-blue-700 hover:underline mr-0.5"
                                        title={it.attachmentName}
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                        {it.attachmentStage || 'View'}
                                      </a>
                                    )}
                                    {(!it.attachmentUrl || canManageDrafting) && (
                                      <button
                                        type="button"
                                        onClick={() => setAttachTarget(it)}
                                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-800 text-white text-[10px] font-semibold cursor-pointer"
                                      >
                                        <Upload className="w-2.5 h-2.5" />
                                        {it.attachmentUrl ? 'Replace' : 'Upload'}
                                      </button>
                                    )}
                                    {canManageDrafting && hist.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          askConfirm({
                                            title: `Remove latest drawing revision?`,
                                            message: `Remove "${hist[hist.length - 1]?.stage}" from Item #${it.sno}?`,
                                            confirmText: 'Remove',
                                            onConfirm: async () => {
                                              try {
                                                await removeLatestDrawingRevision(it, session.name);
                                                notify(`Removed latest revision for #${it.sno}`);
                                              } catch (err) {
                                                notify(parseErrorMessage(err), true);
                                              }
                                            },
                                          })
                                        }
                                        className="p-0.5 rounded text-red-500 hover:bg-red-50 cursor-pointer"
                                        title="Delete latest revision"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    )}
                                    {hist.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setHistoryTarget(it)}
                                        className="px-1.5 py-0.5 rounded bg-violet-100 hover:bg-violet-200 text-violet-800 text-[10px] font-semibold cursor-pointer tabular-nums"
                                        title="Revision history"
                                      >
                                        Hist ({hist.length})
                                      </button>
                                    )}
                                  </div>
                                </td>
                              );
                            case 'feedback':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <select
                                    value={it.feedback || ''}
                                    onChange={(e) =>
                                      quickUpdate(
                                        it,
                                        { feedback: e.target.value as FeedbackValue },
                                        ['feedback', 'feedbackDate'],
                                        `Feedback logged for #${it.sno}`
                                      )
                                    }
                                    className={`w-full h-6 px-1 text-[11px] font-semibold border rounded cursor-pointer ${
                                      it.feedback === 'APPROVED'
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : it.feedback
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : 'bg-white text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    <option value="">Pending</option>
                                    {FEEDBACK_OPTIONS.map((f) => (
                                      <option key={f} value={f}>{f}</option>
                                    ))}
                                  </select>
                                </td>
                              );
                            case 'checkedBy':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <select
                                    disabled={!canManageDrafting}
                                    value={it.checkedBy || ''}
                                    onChange={(e) => {
                                      const nextVal = e.target.value;
                                      const changes: Partial<DesignItem> = { checkedBy: nextVal };
                                      const keys: (keyof DesignItem)[] = ['checkedBy'];
                                      if (it.checkedBy && !nextVal && session.isSuperAdmin) {
                                        changes.designerCheck = false;
                                        keys.push('designerCheck');
                                      }
                                      quickUpdate(it, changes, keys, `Checked By updated for #${it.sno}`);
                                    }}
                                    className="w-full h-6 px-1 text-[11px] border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-600 cursor-pointer disabled:cursor-not-allowed"
                                  >
                                    <option value="">Select…</option>
                                    {checkerOptions.map((n) => (
                                      <option key={n} value={n}>{n}</option>
                                    ))}
                                  </select>
                                </td>
                              );
                            case 'sentToProduction':
                              return (
                                <td key={c.key} {...cellProps} title={productionLockReason(it)}>
                                  <select
                                    disabled={!isSent && !readyProd}
                                    value={it.sentToProduction}
                                    onChange={(e) =>
                                      quickUpdate(
                                        it,
                                        { sentToProduction: e.target.value as ProductionStatus },
                                        ['sentToProduction', 'endDate', 'drawingNo', 'jobCardLink'],
                                        `Production status updated for #${it.sno}`
                                      )
                                    }
                                    className={`w-full h-6 px-1 text-[11px] font-semibold border rounded cursor-pointer disabled:cursor-not-allowed ${
                                      isSent
                                        ? 'bg-emerald-600 text-white border-emerald-700'
                                        : readyProd
                                        ? 'bg-blue-50 text-blue-800 border-blue-200'
                                        : 'bg-slate-50 text-slate-400 border-slate-200'
                                    }`}
                                  >
                                    <option value="Select">Select</option>
                                    <option value="Sent to Production">Sent to Production</option>
                                  </select>
                                </td>
                              );
                            case 'drawingNo':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span className="font-mono text-[11px] font-semibold text-slate-800">
                                    {it.drawingNo || '-'}
                                  </span>
                                </td>
                              );
                            case 'jobCard':
                              return (
                                <td key={c.key} {...cellProps}>
                                  {isSent ? (
                                    <button
                                      type="button"
                                      onClick={() => onOpenJobCard(it)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-violet-700 hover:bg-violet-800 text-white text-[10px] font-semibold cursor-pointer"
                                    >
                                      <Printer className="w-3 h-3" />
                                      Job Card
                                    </button>
                                  ) : (
                                    <span className="text-slate-300">-</span>
                                  )}
                                </td>
                              );
                            case 'action':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <button
                                    type="button"
                                    onClick={() => openEdit(it)}
                                    className="p-1 rounded hover:bg-slate-100 text-slate-600 hover:text-blue-700 cursor-pointer"
                                    title="Edit drafting details"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              );
                            default:
                              return <td key={c.key} {...cellProps}>-</td>;
                          }
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-auto p-3.5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 content-start">
              {pageItems.map((it) => {
                const isSent = it.sentToProduction === 'Sent to Production';
                return (
                  <div
                    key={it.id}
                    className="border border-slate-200 rounded-xl p-3.5 bg-white hover:border-blue-300 transition-colors flex flex-col gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span className="font-mono text-[10px] font-bold text-indigo-800 bg-indigo-50 px-1.5 py-0.5 rounded">
                            {it.projectCode}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">#{it.sno}</span>
                          {it.drawingNo && (
                            <span className="font-mono text-[10px] font-semibold text-emerald-700">
                              {it.drawingNo}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 truncate">{it.item}</h3>
                        <p className="text-xs text-slate-500 truncate">
                          {it.clientName} {it.area ? `· ${it.area}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openEdit(it)}
                        className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        {it.assignTo || 'Unassigned'}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                        {it.drawingStatus}
                      </span>
                      {it.feedback && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800">
                          {it.feedback}
                        </span>
                      )}
                      {isSent && (
                        <span className="px-2 py-0.5 rounded bg-emerald-600 text-white">
                          Sent to Production
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setAttachTarget(it)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-700 text-white font-semibold cursor-pointer"
                      >
                        <Upload className="w-3 h-3" />
                        {it.attachmentUrl ? 'Replace Dwg' : 'Upload Dwg'}
                      </button>
                      {isSent && (
                        <button
                          type="button"
                          onClick={() => onOpenJobCard(it)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-violet-700 text-white font-semibold cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          Job Card
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredItems.length > 0 && (
            <div className="px-3.5 py-2 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 shrink-0">
              <div className="flex items-center gap-2 tabular-nums">
                <span>
                  Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredItems.length)} of{' '}
                  {filteredItems.length}
                </span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="h-7 px-1.5 border border-slate-200 rounded bg-white text-xs"
                >
                  {[25, 50, 100, 200, 500].map((n) => (
                    <option key={n} value={n}>{n} / page</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  Prev
                </button>
                <span className="px-2 font-mono tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* DRAFTING DASHBOARD */
        <div className="flex-1 min-h-0 overflow-auto space-y-3.5 pr-0.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Total Items', value: dashStats.total, color: 'text-indigo-700' },
              { label: 'Completed', value: dashStats.completed, color: 'text-emerald-700' },
              { label: 'In Progress', value: dashStats.inProgress, color: 'text-amber-700' },
              { label: 'Feedback Given', value: dashStats.feedbackGiven, color: 'text-violet-700' },
              { label: 'Sent to Production', value: dashStats.sentProd, color: 'text-blue-700' },
            ].map((k) => (
              <div key={k.label} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs text-center">
                <div className={`text-2xl font-bold tabular-nums ${k.color}`}>{k.value}</div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mt-1">
                  {k.label}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3">
                Client Wise Items (Top 10)
              </h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dashStats.byClient} margin={{ left: -12, right: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-18} textAnchor="end" height={54} />
                    <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="value" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3">
                Month-wise Trend
              </h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={dashStats.monthData} margin={{ left: -12, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                    <Tooltip />
                    <Line type="monotone" dataKey="value" stroke="#2563eb" strokeWidth={2.5} dot={{ r: 3.5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {[
              { title: 'Assign To Wise', data: dashStats.byAssign },
              { title: 'Drawing Status', data: dashStats.byStatus },
              { title: 'Feedback', data: dashStats.byFeedback },
              { title: 'Sent to Production', data: dashStats.byProd },
              { title: 'Checked By', data: dashStats.byChecked },
            ].map((chart) => (
              <div key={chart.title} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                  {chart.title}
                </h3>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={chart.data} dataKey="value" nameKey="name" innerRadius={40} outerRadius={70} paddingAngle={2}>
                        {chart.data.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Upload / Replace Drawing Link Modal */}
      <LinkAttachmentModal
        open={Boolean(attachTarget)}
        title={`Drawing Link — #${attachTarget?.sno ?? ''} ${attachTarget?.item ?? ''}`}
        initialName={attachTarget?.attachmentName || ''}
        initialUrl=""
        showStage
        defaultStage={
          attachTarget?.attachmentHistory?.length
            ? (`V${Math.min(5, attachTarget.attachmentHistory.length)}` as AttachmentStage)
            : 'Original'
        }
        onSave={async ({ name, url, stage }) => {
          if (!attachTarget) return;
          await addDrawingRevision(
            attachTarget,
            {
              name,
              url,
              stage,
              timestamp: new Date().toISOString(),
            },
            session.name
          );
          notify(`Saved drawing (${stage}) for #${attachTarget.sno}`);
        }}
        onClose={() => setAttachTarget(null)}
      />

      {/* Revision History Modal */}
      {activeHistoryItem && (
        <div
          className="fixed inset-0 z-[140] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHistoryTarget(null);
          }}
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Drawing Revision History — #{activeHistoryItem.sno}
              </h3>
              <button
                type="button"
                onClick={() => setHistoryTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-slate-100 max-h-80 overflow-auto">
              {[...(activeHistoryItem.attachmentHistory || [])].reverse().map((rev, i) => (
                <div key={i} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 font-mono text-[10px] font-bold">
                        {rev.stage}
                      </span>
                      <span className="font-semibold text-slate-800 truncate">{rev.name}</span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                      {rev.timestamp ? new Date(rev.timestamp).toLocaleString('en-IN') : '-'}
                    </p>
                  </div>
                  {isSafeUrl(rev.url) && (
                    <a
                      href={rev.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold shrink-0"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Feedback Audit Logs Modal */}
      <FeedbackLogModal
        open={feedbackLogOpen}
        logs={feedbackLogs}
        loading={loadingLogs}
        onClose={() => setFeedbackLogOpen(false)}
      />

      {/* Edit Drafting Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingEdit) setEditTarget(null);
          }}
        >
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-lg p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Drafting Details — #{editTarget.sno} ({editTarget.projectCode})
                </h3>
                <p className="text-[11px] text-slate-500">{editTarget.item}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Assign To</span>
                <select
                  disabled={!canManageDrafting}
                  value={editForm.assignTo}
                  onChange={(e) => setEditForm({ ...editForm, assignTo: e.target.value })}
                  className="h-9 px-2 border border-slate-200 rounded-lg bg-white disabled:bg-slate-50"
                >
                  <option value="">Unassigned</option>
                  {draftingUsers.map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Drawing Status</span>
                <select
                  value={editForm.drawingStatus}
                  onChange={(e) => setEditForm({ ...editForm, drawingStatus: e.target.value as DrawingStatus })}
                  className="h-9 px-2 border border-slate-200 rounded-lg bg-white"
                >
                  {DRAWING_STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Feedback</span>
                <select
                  value={editForm.feedback}
                  onChange={(e) => setEditForm({ ...editForm, feedback: e.target.value as FeedbackValue })}
                  className="h-9 px-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Pending</option>
                  {FEEDBACK_OPTIONS.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Checked By</span>
                <select
                  disabled={!canManageDrafting}
                  value={editForm.checkedBy}
                  onChange={(e) => setEditForm({ ...editForm, checkedBy: e.target.value })}
                  className="h-9 px-2 border border-slate-200 rounded-lg bg-white disabled:bg-slate-50"
                >
                  <option value="">Select…</option>
                  {checkerOptions.map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>

              <label className="col-span-2 flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">
                  Sent to Production ({productionLockReason({ ...editTarget, drawingStatus: editForm.drawingStatus, checkedBy: editForm.checkedBy })})
                </span>
                <select
                  value={editForm.sentToProduction}
                  onChange={(e) =>
                    setEditForm({ ...editForm, sentToProduction: e.target.value as ProductionStatus })
                  }
                  className="h-9 px-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Select">Select</option>
                  <option value="Sent to Production">Sent to Production</option>
                </select>
              </label>

              <label className="col-span-2 flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Remark</span>
                <textarea
                  rows={2}
                  value={editForm.remark}
                  onChange={(e) => setEditForm({ ...editForm, remark: e.target.value })}
                  className="p-2.5 border border-slate-200 rounded-lg resize-none"
                />
              </label>

              <label className="col-span-2 flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Comments</span>
                <textarea
                  rows={2}
                  value={editForm.comments}
                  onChange={(e) => setEditForm({ ...editForm, comments: e.target.value })}
                  className="p-2.5 border border-slate-200 rounded-lg resize-none"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingEdit ? 'Saving…' : 'Save Details'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
