import { useMemo, useRef, useState } from 'react';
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
  FileSpreadsheet,
  ImagePlus,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ActiveSession,
  DesignItem,
  FinishesStatus,
  FINISHES_OPTIONS,
  HOLD_OPTIONS,
  HoldStatus,
  Inquiry,
  ItemImageEntry,
  PortalUser,
  PRIORITY_OPTIONS,
  PriorityLevel,
} from '../types';
import {
  exportToXlsx,
  formatDateDisplay,
  generateTempId,
  getYearMonth,
  isSafeUrl,
  monthLabel,
  parseErrorMessage,
  parseSpreadsheetFile,
  todayISO,
} from '../lib/helpers';
import {
  addDesignItemsBulk,
  deleteDesignItem,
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

const DESIGNER_GROUPS: ColumnGroupDef[] = [
  { id: 'info', label: 'Item Info', color: '#475569' },
  { id: 'designer', label: 'Designer', color: '#059669' },
  { id: 'docs', label: 'Status & Docs', color: '#7c3aed' },
];

const DESIGNER_COLUMNS: ColumnDef[] = [
  { key: 'select', label: 'Sel', group: 'info', defaultWidth: 38, sticky: true },
  { key: 'sno', label: 'S.No', group: 'info', defaultWidth: 56, sticky: true },
  { key: 'projectCode', label: 'Project Code', group: 'info', defaultWidth: 96, sticky: true },
  { key: 'clientName', label: 'Client', group: 'info', defaultWidth: 150, sticky: true },
  { key: 'area', label: 'Area', group: 'info', defaultWidth: 110 },
  { key: 'item', label: 'Item', group: 'info', defaultWidth: 165 },
  { key: 'qty', label: 'Qty', group: 'info', defaultWidth: 58 },
  { key: 'designer', label: 'Project Lead', group: 'info', defaultWidth: 105 },
  { key: 'dispatchDate', label: 'Handover Date', group: 'info', defaultWidth: 108 },
  { key: 'itemImages', label: 'Item Images', group: 'designer', defaultWidth: 148 },
  { key: 'itemDispatchDate', label: 'Item Dispatch', group: 'designer', defaultWidth: 132 },
  { key: 'priority', label: 'Priority', group: 'designer', defaultWidth: 100 },
  { key: 'finishes', label: 'Finishes', group: 'designer', defaultWidth: 122 },
  { key: 'holdStatus', label: 'Hold', group: 'designer', defaultWidth: 98 },
  { key: 'designerCheck', label: 'Designer Check', group: 'designer', defaultWidth: 132 },
  { key: 'checkedBy', label: 'Checked By', group: 'docs', defaultWidth: 105 },
  { key: 'drawingStatus', label: 'Drawing Status', group: 'docs', defaultWidth: 118 },
  { key: 'attachment', label: 'Drawing', group: 'docs', defaultWidth: 120 },
  { key: 'sentToProduction', label: 'Production', group: 'docs', defaultWidth: 125 },
  { key: 'action', label: 'Action', group: 'docs', defaultWidth: 88 },
];

type SortDir = 'asc' | 'desc';

interface BulkRow {
  id: string;
  area: string;
  item: string;
  qty: string;
  priority: PriorityLevel;
  itemDispatchDate: string;
}

function emptyBulkRow(): BulkRow {
  return {
    id: generateTempId('row'),
    area: '',
    item: '',
    qty: '1',
    priority: 'Medium',
    itemDispatchDate: '',
  };
}

function drawingStatusBadge(status: string): string {
  if (status === 'Completed') return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  if (status === 'In Progress') return 'bg-amber-100 text-amber-800 border-amber-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

function prioritySelectStyle(p: PriorityLevel): string {
  if (p === 'High') return 'bg-red-50 text-red-700 border-red-200';
  if (p === 'Low') return 'bg-slate-50 text-slate-600 border-slate-200';
  return 'bg-amber-50 text-amber-800 border-amber-200';
}

export function DesignerTab({
  session,
  inquiries,
  designItems,
  portalUsers,
  loading,
  notify,
  askConfirm,
}: {
  session: ActiveSession;
  inquiries: Inquiry[];
  designItems: DesignItem[];
  portalUsers: PortalUser[];
  loading: boolean;
  notify: (msg: string, isError?: boolean) => void;
  askConfirm: (state: Omit<ConfirmState, 'open'>) => void;
}) {
  const [subTab, setSubTab] = useState<'tracker' | 'dashboard'>('tracker');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>(() => {
    try {
      return localStorage.getItem('od_designer_view') === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const [prefs, setPrefs] = useState<TableViewPrefs>(() => loadTablePrefs('designer', 4));

  // Filters
  const [projectFilter, setProjectFilter] = useState('');
  const [search, setSearch] = useState('');
  const [dateField, setDateField] = useState<'dispatchDate' | 'itemDispatchDate'>('dispatchDate');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Dashboard filters
  const [dashProject, setDashProject] = useState('');
  const [dashClient, setDashClient] = useState('');
  const [dashMonth, setDashMonth] = useState('');

  // Sort & Pagination
  const [sortKey, setSortKey] = useState<'sno' | 'clientName' | 'item' | 'priority' | 'itemDispatchDate' | 'drawingStatus'>('sno');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [pageSize, setPageSize] = useState<number>(50);
  const [page, setPage] = useState<number>(1);

  // Selection & Bulk Actions
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkPriority, setBulkPriority] = useState<'' | PriorityLevel>('');
  const [bulkFinishes, setBulkFinishes] = useState<'' | FinishesStatus>('');
  const [bulkHold, setBulkHold] = useState<'' | HoldStatus>('');
  const [bulkCheck, setBulkCheck] = useState<'' | 'yes' | 'no'>('');
  const [bulkBusy, setBulkBusy] = useState(false);

  // Modals
  const [addOpen, setAddOpen] = useState(false);
  const [selectedProjCode, setSelectedProjCode] = useState('');
  const [handoverDate, setHandoverDate] = useState(todayISO());
  const [bulkRows, setBulkRows] = useState<BulkRow[]>([emptyBulkRow()]);
  const [savingAdd, setSavingAdd] = useState(false);
  const importFileRef = useRef<HTMLInputElement>(null);

  const [editTarget, setEditTarget] = useState<DesignItem | null>(null);
  const [editForm, setEditForm] = useState({
    area: '',
    item: '',
    qty: '',
    dispatchDate: '',
    itemDispatchDate: '',
    priority: 'Medium' as PriorityLevel,
    finishes: 'Not Selected' as FinishesStatus,
    holdStatus: 'Active' as HoldStatus,
    remark: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const [imageTarget, setImageTarget] = useState<DesignItem | null>(null);
  const [newImgName, setNewImgName] = useState('');
  const [newImgUrl, setNewImgUrl] = useState('');
  const [savingImg, setSavingImg] = useState(false);
  const [previewImg, setPreviewImg] = useState<ItemImageEntry | null>(null);

  const canSeeAll = session.isAdmin || session.fullAccess || session.draftAdmin;

  const wonProjects = useMemo(() => {
    return inquiries
      .filter((inq) => inq.status === 'Won' && inq.projectCode)
      .sort((a, b) => a.projectCode.localeCompare(b.projectCode));
  }, [inquiries]);

  const designerOptions = useMemo(() => {
    return portalUsers.filter((u) => u.designer && !u.disabled).map((u) => u.name);
  }, [portalUsers]);

  // Role-scoped rows
  const scopedItems = useMemo(() => {
    if (canSeeAll) return designItems;
    const me = session.name.trim().toLowerCase();
    return designItems.filter((it) => (it.designer || '').trim().toLowerCase() === me);
  }, [designItems, canSeeAll, session.name]);

  const projectCounts = useMemo(() => {
    const map: Record<string, number> = {};
    scopedItems.forEach((it) => {
      map[it.projectCode] = (map[it.projectCode] || 0) + 1;
    });
    return map;
  }, [scopedItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopedItems.filter((it) => {
      if (projectFilter && it.projectCode !== projectFilter) return false;
      if (q) {
        const hay = `${it.sno} ${it.projectCode} ${it.clientName} ${it.area} ${it.item} ${it.designer} ${it.drawingNo}`.toLowerCase();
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

    const pRank: Record<string, number> = { High: 3, Medium: 2, Low: 1 };
    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'sno') cmp = (a.sno || 0) - (b.sno || 0);
      else if (sortKey === 'priority') cmp = (pRank[a.priority] || 0) - (pRank[b.priority] || 0);
      else cmp = String(a[sortKey] || '').localeCompare(String(b[sortKey] || ''));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [scopedItems, projectFilter, search, dateField, dateFrom, dateTo, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  // Column visibility & sticky offsets
  const visibleCols = useMemo(
    () => DESIGNER_COLUMNS.filter((c) => !prefs.hidden[c.key]),
    [prefs.hidden]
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
    saveTablePrefs('designer', next);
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
    setProjectFilter('');
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectPage() {
    const allSelected = pageItems.length > 0 && pageItems.every((it) => selectedIds.has(it.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      pageItems.forEach((it) => {
        if (allSelected) next.delete(it.id);
        else next.add(it.id);
      });
      return next;
    });
  }

  async function quickUpdate(item: DesignItem, changes: Partial<DesignItem>, keys: (keyof DesignItem)[], label: string) {
    try {
      await updateDesignItem(item, changes, session.name, keys);
      notify(label);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    }
  }

  async function applyBulkUpdate() {
    if (!selectedIds.size) return;
    if (!bulkPriority && !bulkFinishes && !bulkHold && !bulkCheck) {
      notify('Choose at least one field to update.', true);
      return;
    }
    setBulkBusy(true);
    let updated = 0;
    let skippedCheck = 0;
    try {
      const targets = designItems.filter((it) => selectedIds.has(it.id));
      for (const it of targets) {
        const changes: Partial<DesignItem> = {};
        const keys: (keyof DesignItem)[] = [];
        if (bulkPriority) {
          changes.priority = bulkPriority;
          keys.push('priority');
        }
        if (bulkFinishes) {
          changes.finishes = bulkFinishes;
          keys.push('finishes');
        }
        if (bulkHold) {
          changes.holdStatus = bulkHold;
          keys.push('holdStatus');
        }
        if (bulkCheck === 'yes') {
          if (it.checkedBy) {
            changes.designerCheck = true;
            keys.push('designerCheck');
          } else {
            skippedCheck++;
          }
        } else if (bulkCheck === 'no') {
          changes.designerCheck = false;
          keys.push('designerCheck');
        }
        if (!keys.length) continue;
        await updateDesignItem(it, changes, session.name, keys);
        updated++;
      }
      setBulkPriority('');
      setBulkFinishes('');
      setBulkHold('');
      setBulkCheck('');
      setSelectedIds(new Set());
      const msg = skippedCheck
        ? `Updated ${updated} items (${skippedCheck} skipped Designer Check: awaiting drafting check).`
        : `Updated ${updated} items.`;
      notify(msg);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setBulkBusy(false);
    }
  }

  function downloadTemplate() {
    exportToXlsx('Ottimo_Design_Items_Template', [
      {
        name: 'Items',
        rows: [
          {
            Area: 'Living Room',
            Item: 'Lounge Chair',
            Qty: 2,
            Priority: 'Medium',
            'Item Dispatch Date': todayISO(),
          },
        ],
      },
    ]);
  }

  async function handleImportSheet(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const rows = await parseSpreadsheetFile(file);
      const parsed: BulkRow[] = rows
        .map((r) => {
          const item = String(r['Item'] ?? r['ITEM'] ?? r['item'] ?? '').trim();
          if (!item) return null;
          const pRaw = String(r['Priority'] ?? r['PRIORITY'] ?? r['priority'] ?? 'Medium').trim();
          const priority: PriorityLevel = PRIORITY_OPTIONS.includes(pRaw as PriorityLevel)
            ? (pRaw as PriorityLevel)
            : 'Medium';
          return {
            id: generateTempId('imp'),
            area: String(r['Area'] ?? r['AREA'] ?? r['area'] ?? '').trim(),
            item,
            qty: String(r['Qty'] ?? r['QTY'] ?? r['qty'] ?? r['Quantity'] ?? '1').trim(),
            priority,
            itemDispatchDate: String(
              r['Item Dispatch Date'] ?? r['itemDispatchDate'] ?? r['Dispatch Date'] ?? ''
            ).trim().slice(0, 10),
          };
        })
        .filter((x): x is BulkRow => x !== null);
      if (!parsed.length) {
        notify('No valid rows found (need an "Item" column).', true);
        return;
      }
      setBulkRows(parsed);
      notify(`Loaded ${parsed.length} items from spreadsheet.`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    }
  }

  async function handleSaveBulkAdd(e: React.FormEvent) {
    e.preventDefault();
    const proj = wonProjects.find((p) => p.projectCode === selectedProjCode);
    if (!proj) {
      notify('Please select a Won project.', true);
      return;
    }
    const validRows = bulkRows.filter((r) => r.item.trim().length > 0);
    if (!validRows.length) {
      notify('Add at least one item name.', true);
      return;
    }
    setSavingAdd(true);
    try {
      const lead = proj.boqSharedDesign || (designerOptions.includes(session.name) ? session.name : session.name);
      const count = await addDesignItemsBulk(
        proj.projectCode,
        proj.clientName,
        lead,
        handoverDate,
        validRows.map((r) => ({
          area: r.area,
          item: r.item,
          qty: r.qty,
          priority: r.priority,
          itemDispatchDate: r.itemDispatchDate,
        }))
      );
      setAddOpen(false);
      setBulkRows([emptyBulkRow()]);
      notify(`Added ${count} item(s) to ${proj.projectCode}.`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSavingAdd(false);
    }
  }

  function openEdit(it: DesignItem) {
    setEditTarget(it);
    setEditForm({
      area: it.area || '',
      item: it.item || '',
      qty: it.qty === null || it.qty === undefined ? '' : String(it.qty),
      dispatchDate: it.dispatchDate || '',
      itemDispatchDate: it.itemDispatchDate || '',
      priority: it.priority || 'Medium',
      finishes: it.finishes || 'Not Selected',
      holdStatus: it.holdStatus || 'Active',
      remark: it.remark || '',
    });
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    if (!editForm.item.trim()) {
      notify('Item name is required.', true);
      return;
    }
    setSavingEdit(true);
    try {
      await updateDesignItem(
        editTarget,
        {
          area: editForm.area,
          item: editForm.item,
          qty: editForm.qty === '' ? null : Number(editForm.qty),
          dispatchDate: editForm.dispatchDate,
          itemDispatchDate: editForm.itemDispatchDate,
          priority: editForm.priority,
          finishes: editForm.finishes,
          holdStatus: editForm.holdStatus,
          remark: editForm.remark,
        },
        session.name,
        ['area', 'item', 'qty', 'dispatchDate', 'itemDispatchDate', 'priority', 'finishes', 'holdStatus', 'remark']
      );
      setEditTarget(null);
      notify(`Updated #${editTarget.sno}`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleAddImage(e: React.FormEvent) {
    e.preventDefault();
    if (!imageTarget) return;
    const cur = imageTarget.itemImages || [];
    if (cur.length >= 5) {
      notify('Maximum 5 images allowed per item.', true);
      return;
    }
    if (!isSafeUrl(newImgUrl)) {
      notify('Enter a valid https:// or http:// image link.', true);
      return;
    }
    setSavingImg(true);
    try {
      const next: ItemImageEntry[] = [
        ...cur,
        {
          id: generateTempId('img'),
          name: newImgName.trim() || `Image ${cur.length + 1}`,
          url: newImgUrl.trim(),
        },
      ];
      await updateDesignItem(imageTarget, { itemImages: next }, session.name, ['itemImages']);
      setImageTarget({ ...imageTarget, itemImages: next });
      setNewImgName('');
      setNewImgUrl('');
      notify('Image link added.');
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSavingImg(false);
    }
  }

  async function handleDeleteImage(imgId: string) {
    if (!imageTarget) return;
    const next = (imageTarget.itemImages || []).filter((x) => x.id !== imgId);
    setSavingImg(true);
    try {
      await updateDesignItem(imageTarget, { itemImages: next }, session.name, ['itemImages']);
      setImageTarget({ ...imageTarget, itemImages: next });
      notify('Image removed.');
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSavingImg(false);
    }
  }

  function handleExport() {
    exportToXlsx('Ottimo_Designer_Items', [
      {
        name: 'Designer Items',
        rows: filteredItems.map((it) => ({
          'S.No': it.sno,
          'Project Code': it.projectCode,
          Client: it.clientName,
          Area: it.area,
          Item: it.item,
          Qty: it.qty ?? '',
          'Project Lead': it.designer,
          'Handover Date': formatDateDisplay(it.dispatchDate),
          'Item Dispatch Date': formatDateDisplay(it.itemDispatchDate),
          Priority: it.priority,
          Finishes: it.finishes,
          Hold: it.holdStatus,
          'Checked By': it.checkedBy,
          'Designer Check': it.designerCheck ? 'Yes' : 'No',
          'Drawing Status': it.drawingStatus,
          'Drawing No': it.drawingNo,
          Production: it.sentToProduction,
          Remark: it.remark,
        })),
      },
    ]);
  }

  // Dashboard metrics
  const dashItems = useMemo(() => {
    return scopedItems.filter((it) => {
      if (dashProject && it.projectCode !== dashProject) return false;
      if (dashClient && it.clientName !== dashClient) return false;
      if (dashMonth) {
        const ym = getYearMonth(it.dispatchDate || it.itemDispatchDate);
        if (ym !== dashMonth) return false;
      }
      return true;
    });
  }, [scopedItems, dashProject, dashClient, dashMonth]);

  const dashMonths = useMemo(() => {
    const s = new Set<string>();
    scopedItems.forEach((it) => {
      const ym = getYearMonth(it.dispatchDate || it.itemDispatchDate);
      if (ym) s.add(ym);
    });
    return Array.from(s).sort().reverse();
  }, [scopedItems]);

  const dashClients = useMemo(() => {
    return Array.from(new Set(scopedItems.map((it) => it.clientName).filter(Boolean))).sort();
  }, [scopedItems]);

  const dashStats = useMemo(() => {
    const total = dashItems.length;
    const finishesSel = dashItems.filter((i) => i.finishes === 'Selected').length;
    const finishesPend = total - finishesSel;
    const dwgDone = dashItems.filter((i) => i.drawingStatus === 'Completed').length;
    const onHold = dashItems.filter((i) => i.holdStatus === 'On Hold').length;

    const byClientMap: Record<string, number> = {};
    const finishesMap: Record<string, number> = { Selected: 0, 'Not Selected': 0 };
    const statusMap: Record<string, number> = { 'Not Started': 0, 'In Progress': 0, Completed: 0 };
    const prioMap: Record<string, number> = { High: 0, Medium: 0, Low: 0 };
    const monthMap: Record<string, number> = {};

    dashItems.forEach((it) => {
      byClientMap[it.clientName || 'Unknown'] = (byClientMap[it.clientName || 'Unknown'] || 0) + 1;
      finishesMap[it.finishes] = (finishesMap[it.finishes] || 0) + 1;
      statusMap[it.drawingStatus] = (statusMap[it.drawingStatus] || 0) + 1;
      prioMap[it.priority] = (prioMap[it.priority] || 0) + 1;
      const ym = getYearMonth(it.dispatchDate || it.itemDispatchDate);
      if (ym) monthMap[ym] = (monthMap[ym] || 0) + 1;
    });

    const toArr = (m: Record<string, number>) =>
      Object.entries(m)
        .map(([name, value]) => ({ name, value }))
        .filter((x) => x.value > 0);

    return {
      total,
      finishesSel,
      finishesPend,
      dwgDone,
      onHold,
      byClient: Object.entries(byClientMap)
        .map(([name, value]) => ({ name: name.length > 18 ? `${name.slice(0, 16)}…` : name, value }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 10),
      finishesData: toArr(finishesMap),
      statusData: toArr(statusMap),
      prioData: toArr(prioMap),
      monthData: Object.entries(monthMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([ym, value]) => ({ name: monthLabel(ym), value })),
    };
  }, [dashItems]);

  const activeImageItem = useMemo(() => {
    if (!imageTarget) return null;
    return designItems.find((d) => d.id === imageTarget.id) || imageTarget;
  }, [imageTarget, designItems]);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 p-3.5 overflow-hidden bg-slate-50">
      {/* Sub-navigation + Filters */}
      <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center gap-3 shadow-xs shrink-0">
        <div className="inline-flex bg-slate-100 rounded-lg p-1 shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('tracker')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'tracker'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Add Items
          </button>
          <button
            type="button"
            onClick={() => setSubTab('dashboard')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'dashboard'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Dashboard
          </button>
        </div>

        {subTab === 'tracker' ? (
          <div className="flex flex-wrap items-end gap-2.5 flex-1 min-w-0">
            <label className="flex flex-col gap-0.5 min-w-[170px] flex-1 max-w-[240px]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                Search
                <span className="bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-mono tabular-nums">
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
                placeholder="Client / item / area / code"
                className="h-8 px-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 bg-white"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Project
              </span>
              <select
                value={projectFilter}
                onChange={(e) => {
                  setProjectFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-emerald-600 max-w-[210px]"
              >
                <option value="">All Projects ({scopedItems.length})</option>
                {wonProjects.map((p) => (
                  <option key={p.id} value={p.projectCode}>
                    {p.projectCode} — {p.clientName} ({projectCounts[p.projectCode] || 0})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Date Field
              </span>
              <select
                value={dateField}
                onChange={(e) => setDateField(e.target.value as 'dispatchDate' | 'itemDispatchDate')}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-emerald-600"
              >
                <option value="dispatchDate">Handover Date</option>
                <option value="itemDispatchDate">Item Dispatch</option>
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                From
              </span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-emerald-600"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                To
              </span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-emerald-600"
              />
            </label>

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
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Project
              </span>
              <select
                value={dashProject}
                onChange={(e) => setDashProject(e.target.value)}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All Projects</option>
                {wonProjects.map((p) => (
                  <option key={p.id} value={p.projectCode}>
                    {p.projectCode} — {p.clientName}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Client
              </span>
              <select
                value={dashClient}
                onChange={(e) => setDashClient(e.target.value)}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All Clients</option>
                {dashClients.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Month
              </span>
              <select
                value={dashMonth}
                onChange={(e) => setDashMonth(e.target.value)}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All Months</option>
                {dashMonths.map((ym) => (
                  <option key={ym} value={ym}>
                    {monthLabel(ym)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                setDashProject('');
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
              className="h-8 ml-auto inline-flex items-center gap-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
          </div>
        )}
      </div>

      {subTab === 'tracker' ? (
        <div className="flex-1 min-h-0 flex flex-col bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          {/* Action bar */}
          <div className="px-3.5 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5">
              <h2 className="text-sm font-bold text-slate-900 tabular-nums">
                Design Items ({filteredItems.length})
              </h2>
              {selectedIds.size > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                  <span className="text-[11px] font-bold text-emerald-800 flex items-center gap-1 tabular-nums">
                    <CheckSquare className="w-3.5 h-3.5" />
                    {selectedIds.size} selected
                  </span>
                  <select
                    value={bulkPriority}
                    onChange={(e) => setBulkPriority(e.target.value as '' | PriorityLevel)}
                    className="h-6 px-1.5 text-[11px] border border-emerald-200 rounded bg-white"
                  >
                    <option value="">Priority…</option>
                    {PRIORITY_OPTIONS.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                  <select
                    value={bulkFinishes}
                    onChange={(e) => setBulkFinishes(e.target.value as '' | FinishesStatus)}
                    className="h-6 px-1.5 text-[11px] border border-emerald-200 rounded bg-white"
                  >
                    <option value="">Finishes…</option>
                    {FINISHES_OPTIONS.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                  <select
                    value={bulkHold}
                    onChange={(e) => setBulkHold(e.target.value as '' | HoldStatus)}
                    className="h-6 px-1.5 text-[11px] border border-emerald-200 rounded bg-white"
                  >
                    <option value="">Hold…</option>
                    {HOLD_OPTIONS.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                  <select
                    value={bulkCheck}
                    onChange={(e) => setBulkCheck(e.target.value as '' | 'yes' | 'no')}
                    className="h-6 px-1.5 text-[11px] border border-emerald-200 rounded bg-white"
                  >
                    <option value="">Designer Check…</option>
                    <option value="yes">Mark Checked</option>
                    <option value="no">Clear Check</option>
                  </select>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={applyBulkUpdate}
                    className="h-6 px-2.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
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
                    localStorage.setItem('od_designer_view', 'list');
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  List View
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('grid');
                    localStorage.setItem('od_designer_view', 'grid');
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  Expand View
                </button>
              </div>

              {viewMode === 'list' && (
                <ColumnsControl
                  columns={DESIGNER_COLUMNS}
                  groups={DESIGNER_GROUPS}
                  maxFreeze={4}
                  prefs={prefs}
                  onChange={updatePrefs}
                  onReset={() => updatePrefs({ hidden: {}, widths: {}, freezeCount: 4 })}
                />
              )}

              <button
                type="button"
                onClick={() => {
                  setSelectedProjCode(projectFilter || wonProjects[0]?.projectCode || '');
                  setHandoverDate(todayISO());
                  setBulkRows([emptyBulkRow()]);
                  setAddOpen(true);
                }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Items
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

          {/* Body */}
          {loading ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
              Loading design items…
            </div>
          ) : !filteredItems.length ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <p className="text-sm font-semibold text-slate-700">No design items found</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                {wonProjects.length
                  ? 'Click "+ Add Items" to add BOQ items for any Won project, or adjust your filters.'
                  : 'Mark a Sales inquiry as Won first to generate a project code (OT###) and add design items.'}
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
                      const sortable = ['sno', 'clientName', 'item', 'priority', 'itemDispatchDate', 'drawingStatus'].includes(c.key);
                      const headBg =
                        c.group === 'designer'
                          ? 'bg-emerald-50 text-emerald-900 border-b-emerald-200'
                          : c.group === 'docs'
                          ? 'bg-violet-50 text-violet-900 border-b-violet-200'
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
                              onChange={toggleSelectPage}
                              className="accent-emerald-600 cursor-pointer"
                              aria-label="Select page items"
                            />
                          ) : sortable ? (
                            <button
                              type="button"
                              onClick={() => toggleSort(c.key as typeof sortKey)}
                              className="flex items-center gap-1 hover:text-slate-950 cursor-pointer w-full text-left"
                            >
                              <span className="truncate">{c.label}</span>
                              {sortKey === c.key && (
                                <span className="text-[9px]">{sortDir === 'asc' ? '▲' : '▼'}</span>
                              )}
                            </button>
                          ) : (
                            <span className="truncate block">{c.label}</span>
                          )}
                          <span
                            className="col-resizer"
                            onMouseDown={(e) => startResize(e, c.key, w)}
                          />
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((it) => {
                    const isSel = selectedIds.has(it.id);
                    const imgs = it.itemImages || [];
                    return (
                      <tr
                        key={it.id}
                        className={`group ${
                          it.holdStatus === 'On Hold'
                            ? 'bg-amber-50/40'
                            : isSel
                            ? 'bg-emerald-50/50'
                            : 'bg-white hover:bg-slate-50/80'
                        }`}
                      >
                        {visibleCols.map((c, idx) => {
                          const isSticky = idx < prefs.freezeCount;
                          const w = prefs.widths[c.key] ?? c.defaultWidth ?? 120;
                          const stickyCls = isSticky
                            ? `sticky z-10 ${
                                it.holdStatus === 'On Hold'
                                  ? 'bg-amber-50'
                                  : isSel
                                  ? 'bg-emerald-50'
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
                                    onChange={() => toggleSelect(it.id)}
                                    className="accent-emerald-600 cursor-pointer"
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
                                  <div className="text-slate-600 truncate" title={it.area}>
                                    {it.area || '-'}
                                  </div>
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
                                  <span className="tabular-nums font-medium text-slate-700">
                                    {it.qty ?? '-'}
                                  </span>
                                </td>
                              );
                            case 'designer':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span className="text-slate-700 truncate block">{it.designer || '-'}</span>
                                </td>
                              );
                            case 'dispatchDate':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span className="tabular-nums text-slate-600">
                                    {formatDateDisplay(it.dispatchDate) || '-'}
                                  </span>
                                </td>
                              );
                            case 'itemImages':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <div className="flex items-center gap-1">
                                    {imgs.slice(0, 3).map((img) => (
                                      <button
                                        key={img.id}
                                        type="button"
                                        onClick={() => setPreviewImg(img)}
                                        className="w-6 h-6 rounded border border-slate-200 overflow-hidden bg-slate-100 shrink-0 cursor-pointer hover:border-emerald-500"
                                        title={img.name}
                                      >
                                        <img
                                          src={img.url}
                                          alt={img.name}
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-cover"
                                        />
                                      </button>
                                    ))}
                                    {imgs.length > 3 && (
                                      <span className="text-[10px] font-mono text-slate-500">
                                        +{imgs.length - 3}
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setImageTarget(it);
                                        setNewImgName('');
                                        setNewImgUrl('');
                                      }}
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[10px] font-semibold cursor-pointer ml-auto shrink-0"
                                    >
                                      <ImagePlus className="w-3 h-3" />
                                      {imgs.length}/5
                                    </button>
                                  </div>
                                </td>
                              );
                            case 'itemDispatchDate':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <input
                                    type="date"
                                    value={it.itemDispatchDate || ''}
                                    onChange={(e) =>
                                      quickUpdate(
                                        it,
                                        { itemDispatchDate: e.target.value },
                                        ['itemDispatchDate'],
                                        `Dispatch date saved for #${it.sno}`
                                      )
                                    }
                                    className="w-full h-6 px-1 text-[11px] border border-slate-200 rounded bg-white focus:outline-none focus:border-emerald-600 tabular-nums"
                                  />
                                </td>
                              );
                            case 'priority':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <select
                                    value={it.priority}
                                    onChange={(e) =>
                                      quickUpdate(
                                        it,
                                        { priority: e.target.value as PriorityLevel },
                                        ['priority'],
                                        `Priority updated for #${it.sno}`
                                      )
                                    }
                                    className={`w-full h-6 px-1 text-[11px] font-semibold border rounded cursor-pointer ${prioritySelectStyle(
                                      it.priority
                                    )}`}
                                  >
                                    {PRIORITY_OPTIONS.map((p) => (
                                      <option key={p} value={p}>{p}</option>
                                    ))}
                                  </select>
                                </td>
                              );
                            case 'finishes':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <select
                                    value={it.finishes}
                                    onChange={(e) =>
                                      quickUpdate(
                                        it,
                                        { finishes: e.target.value as FinishesStatus },
                                        ['finishes'],
                                        `Finishes updated for #${it.sno}`
                                      )
                                    }
                                    className={`w-full h-6 px-1 text-[11px] font-semibold border rounded cursor-pointer ${
                                      it.finishes === 'Selected'
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : 'bg-slate-50 text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    {FINISHES_OPTIONS.map((f) => (
                                      <option key={f} value={f}>{f}</option>
                                    ))}
                                  </select>
                                </td>
                              );
                            case 'holdStatus':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <select
                                    value={it.holdStatus}
                                    onChange={(e) =>
                                      quickUpdate(
                                        it,
                                        { holdStatus: e.target.value as HoldStatus },
                                        ['holdStatus'],
                                        `Hold status updated for #${it.sno}`
                                      )
                                    }
                                    className={`w-full h-6 px-1 text-[11px] font-semibold border rounded cursor-pointer ${
                                      it.holdStatus === 'On Hold'
                                        ? 'bg-red-50 text-red-700 border-red-200'
                                        : 'bg-white text-slate-700 border-slate-200'
                                    }`}
                                  >
                                    {HOLD_OPTIONS.map((h) => (
                                      <option key={h} value={h}>{h}</option>
                                    ))}
                                  </select>
                                </td>
                              );
                            case 'designerCheck':
                              return (
                                <td key={c.key} {...cellProps}>
                                  {it.checkedBy ? (
                                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                                      <input
                                        type="checkbox"
                                        checked={!!it.designerCheck}
                                        onChange={(e) =>
                                          quickUpdate(
                                            it,
                                            { designerCheck: e.target.checked },
                                            ['designerCheck'],
                                            e.target.checked
                                              ? `Designer checked #${it.sno}`
                                              : `Designer check cleared for #${it.sno}`
                                          )
                                        }
                                        className="accent-emerald-600 w-3.5 h-3.5 cursor-pointer"
                                      />
                                      <span
                                        className={`text-[11px] font-semibold ${
                                          it.designerCheck ? 'text-emerald-700' : 'text-slate-600'
                                        }`}
                                      >
                                        {it.designerCheck ? 'Checked' : 'Mark Check'}
                                      </span>
                                    </label>
                                  ) : (
                                    <span className="text-[10px] font-medium text-slate-400 italic">
                                      Awaiting drafting
                                    </span>
                                  )}
                                </td>
                              );
                            case 'checkedBy':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span className="text-slate-700 truncate block">
                                    {it.checkedBy || '-'}
                                  </span>
                                </td>
                              );
                            case 'drawingStatus':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <span
                                    className={`inline-block px-2 py-0.5 rounded border text-[10px] font-semibold ${drawingStatusBadge(
                                      it.drawingStatus
                                    )}`}
                                  >
                                    {it.drawingStatus}
                                  </span>
                                </td>
                              );
                            case 'attachment':
                              return (
                                <td key={c.key} {...cellProps}>
                                  {it.attachmentUrl && isSafeUrl(it.attachmentUrl) ? (
                                    <a
                                      href={it.attachmentUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700 hover:underline"
                                    >
                                      <ExternalLink className="w-3 h-3 shrink-0" />
                                      <span className="truncate max-w-[60px]">View</span>
                                      {it.attachmentStage && (
                                        <span className="px-1 rounded bg-violet-100 text-violet-800 text-[9px] font-mono">
                                          {it.attachmentStage}
                                        </span>
                                      )}
                                    </a>
                                  ) : (
                                    <span className="text-slate-400">-</span>
                                  )}
                                </td>
                              );
                            case 'sentToProduction':
                              return (
                                <td key={c.key} {...cellProps}>
                                  {it.sentToProduction === 'Sent to Production' ? (
                                    <span className="inline-block px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold">
                                      Sent
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">-</span>
                                  )}
                                </td>
                              );
                            case 'action':
                              return (
                                <td key={c.key} {...cellProps}>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => openEdit(it)}
                                      className="p-1 rounded hover:bg-slate-100 text-slate-600 hover:text-violet-700 cursor-pointer"
                                      title="Edit item"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        askConfirm({
                                          title: `Delete Item #${it.sno}?`,
                                          message: `Remove "${it.item}" from ${it.projectCode}? This cannot be undone.`,
                                          confirmText: 'Delete',
                                          onConfirm: async () => {
                                            try {
                                              await deleteDesignItem(it.id);
                                              notify(`Deleted #${it.sno}`);
                                            } catch (err) {
                                              notify(parseErrorMessage(err), true);
                                            }
                                          },
                                        })
                                      }
                                      className="p-1 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 cursor-pointer"
                                      title="Delete item"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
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
              {pageItems.map((it) => (
                <div
                  key={it.id}
                  className="border border-slate-200 rounded-xl p-3.5 bg-white hover:border-emerald-300 transition-colors flex flex-col gap-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="font-mono text-[10px] font-bold text-indigo-800 bg-indigo-50 px-1.5 py-0.5 rounded">
                          {it.projectCode}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">#{it.sno}</span>
                        {it.holdStatus === 'On Hold' && (
                          <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold">
                            On Hold
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 truncate">{it.item}</h3>
                      <p className="text-xs text-slate-500 truncate">
                        {it.clientName} {it.area ? `· ${it.area}` : ''} {it.qty ? `· Qty ${it.qty}` : ''}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${drawingStatusBadge(
                        it.drawingStatus
                      )}`}
                    >
                      {it.drawingStatus}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <select
                      value={it.priority}
                      onChange={(e) =>
                        quickUpdate(it, { priority: e.target.value as PriorityLevel }, ['priority'], `Priority updated for #${it.sno}`)
                      }
                      className={`h-7 px-2 font-semibold border rounded ${prioritySelectStyle(it.priority)}`}
                    >
                      {PRIORITY_OPTIONS.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                    <select
                      value={it.finishes}
                      onChange={(e) =>
                        quickUpdate(it, { finishes: e.target.value as FinishesStatus }, ['finishes'], `Finishes updated for #${it.sno}`)
                      }
                      className="h-7 px-2 font-semibold border border-slate-200 rounded bg-white"
                    >
                      {FINISHES_OPTIONS.map((f) => (
                        <option key={f} value={f}>{f}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setImageTarget(it)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 text-emerald-800 font-semibold cursor-pointer"
                      >
                        <ImagePlus className="w-3 h-3" />
                        {(it.itemImages || []).length}/5
                      </button>
                      {it.checkedBy ? (
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!!it.designerCheck}
                            onChange={(e) =>
                              quickUpdate(it, { designerCheck: e.target.checked }, ['designerCheck'], `Designer check updated`)
                            }
                            className="accent-emerald-600"
                          />
                          <span className="font-semibold text-slate-700">Check</span>
                        </label>
                      ) : (
                        <span className="text-slate-400 italic text-[10px]">Awaiting drafting</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(it)}
                        className="p-1 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          askConfirm({
                            title: `Delete Item #${it.sno}?`,
                            message: `Remove "${it.item}" from ${it.projectCode}?`,
                            confirmText: 'Delete',
                            onConfirm: async () => {
                              try {
                                await deleteDesignItem(it.id);
                                notify(`Deleted #${it.sno}`);
                              } catch (err) {
                                notify(parseErrorMessage(err), true);
                              }
                            },
                          })
                        }
                        className="p-1 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Pagination */}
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
        /* DESIGNER DASHBOARD */
        <div className="flex-1 min-h-0 overflow-auto space-y-3.5 pr-0.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Total Items', value: dashStats.total, color: 'text-indigo-700' },
              { label: 'Finishes Selected', value: dashStats.finishesSel, color: 'text-emerald-700' },
              { label: 'Finishes Pending', value: dashStats.finishesPend, color: 'text-amber-700' },
              { label: 'Drawing Completed', value: dashStats.dwgDone, color: 'text-violet-700' },
              { label: 'On Hold', value: dashStats.onHold, color: 'text-red-600' },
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
                Items by Client (Top 10)
              </h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dashStats.byClient} margin={{ left: -12, right: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-18} textAnchor="end" height={54} />
                    <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="value" fill="#059669" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3">
                Month-wise Handover Trend
              </h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={dashStats.monthData} margin={{ left: -12, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                    <Tooltip />
                    <Line type="monotone" dataKey="value" stroke="#7c3aed" strokeWidth={2.5} dot={{ r: 3.5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {[
              { title: 'Finishes Status', data: dashStats.finishesData },
              { title: 'Drawing Status', data: dashStats.statusData },
              { title: 'Priority Split', data: dashStats.prioData },
            ].map((chart) => (
              <div key={chart.title} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                  {chart.title}
                </h3>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={chart.data} dataKey="value" nameKey="name" innerRadius={42} outerRadius={72} paddingAngle={2}>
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

      {/* Bulk Add Items Modal */}
      {addOpen && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingAdd) setAddOpen(false);
          }}
        >
          <form
            onSubmit={handleSaveBulkAdd}
            className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Add Design Items (Bulk)</h3>
                <p className="text-[11px] text-slate-500">
                  Add rows manually or import directly from an Excel/CSV sheet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-auto flex-1 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Won Project *
                  </span>
                  <select
                    required
                    value={selectedProjCode}
                    onChange={(e) => setSelectedProjCode(e.target.value)}
                    className="h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Select Won project…</option>
                    {wonProjects.map((p) => (
                      <option key={p.id} value={p.projectCode}>
                        {p.projectCode} — {p.clientName}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Project Handover Date
                  </span>
                  <input
                    type="date"
                    value={handoverDate}
                    onChange={(e) => setHandoverDate(e.target.value)}
                    className="h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-emerald-600"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={downloadTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Download Template
                </button>
                <button
                  type="button"
                  onClick={() => importFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import CSV / Excel
                </button>
                <input
                  ref={importFileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportSheet}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => setBulkRows((prev) => [...prev, emptyBulkRow()])}
                  className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Row
                </button>
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-slate-500 w-[18%]">Area</th>
                      <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-slate-500 w-[34%]">Item Name *</th>
                      <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-slate-500 w-[10%]">Qty</th>
                      <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-slate-500 w-[14%]">Priority</th>
                      <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-slate-500 w-[18%]">Item Dispatch</th>
                      <th className="px-2 py-2 w-[6%]" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bulkRows.map((row) => (
                      <tr key={row.id}>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.area}
                            onChange={(e) =>
                              setBulkRows((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, area: e.target.value } : r))
                              )
                            }
                            placeholder="Living Room"
                            className="w-full h-8 px-2 border border-slate-200 rounded text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.item}
                            onChange={(e) =>
                              setBulkRows((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, item: e.target.value } : r))
                              )
                            }
                            placeholder="Sofa / Dining Table"
                            className="w-full h-8 px-2 border border-slate-200 rounded text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={row.qty}
                            onChange={(e) =>
                              setBulkRows((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, qty: e.target.value } : r))
                              )
                            }
                            className="w-full h-8 px-2 border border-slate-200 rounded text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-1.5">
                          <select
                            value={row.priority}
                            onChange={(e) =>
                              setBulkRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, priority: e.target.value as PriorityLevel } : r
                                )
                              )
                            }
                            className="w-full h-8 px-1.5 border border-slate-200 rounded text-xs bg-white"
                          >
                            {PRIORITY_OPTIONS.map((p) => (
                              <option key={p} value={p}>{p}</option>
                            ))}
                          </select>
                        </td>
                        <td className="p-1.5">
                          <input
                            type="date"
                            value={row.itemDispatchDate}
                            onChange={(e) =>
                              setBulkRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, itemDispatchDate: e.target.value } : r
                                )
                              )
                            }
                            className="w-full h-8 px-1.5 border border-slate-200 rounded text-xs"
                          />
                        </td>
                        <td className="p-1.5 text-center">
                          {bulkRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setBulkRows((prev) => prev.filter((r) => r.id !== row.id))}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAdd}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingAdd ? 'Saving…' : `Save ${bulkRows.filter((r) => r.item.trim()).length} Item(s)`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Item Modal */}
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
              <h3 className="text-sm font-bold text-slate-900">
                Edit Item #{editTarget.sno} ({editTarget.projectCode})
              </h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="col-span-2 flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Item Name *</span>
                <input
                  type="text"
                  required
                  value={editForm.item}
                  onChange={(e) => setEditForm({ ...editForm, item: e.target.value })}
                  className="h-9 px-3 border border-slate-200 rounded-lg"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Area</span>
                <input
                  type="text"
                  value={editForm.area}
                  onChange={(e) => setEditForm({ ...editForm, area: e.target.value })}
                  className="h-9 px-3 border border-slate-200 rounded-lg"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Quantity</span>
                <input
                  type="number"
                  step="any"
                  value={editForm.qty}
                  onChange={(e) => setEditForm({ ...editForm, qty: e.target.value })}
                  className="h-9 px-3 border border-slate-200 rounded-lg tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Handover Date</span>
                <input
                  type="date"
                  value={editForm.dispatchDate}
                  onChange={(e) => setEditForm({ ...editForm, dispatchDate: e.target.value })}
                  className="h-9 px-3 border border-slate-200 rounded-lg"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Item Dispatch Date</span>
                <input
                  type="date"
                  value={editForm.itemDispatchDate}
                  onChange={(e) => setEditForm({ ...editForm, itemDispatchDate: e.target.value })}
                  className="h-9 px-3 border border-slate-200 rounded-lg"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Priority</span>
                <select
                  value={editForm.priority}
                  onChange={(e) => setEditForm({ ...editForm, priority: e.target.value as PriorityLevel })}
                  className="h-9 px-2 border border-slate-200 rounded-lg bg-white"
                >
                  {PRIORITY_OPTIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Finishes</span>
                <select
                  value={editForm.finishes}
                  onChange={(e) => setEditForm({ ...editForm, finishes: e.target.value as FinishesStatus })}
                  className="h-9 px-2 border border-slate-200 rounded-lg bg-white"
                >
                  {FINISHES_OPTIONS.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-500 uppercase text-[10px]">Hold Status</span>
                <select
                  value={editForm.holdStatus}
                  onChange={(e) => setEditForm({ ...editForm, holdStatus: e.target.value as HoldStatus })}
                  className="h-9 px-2 border border-slate-200 rounded-lg bg-white"
                >
                  {HOLD_OPTIONS.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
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
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Item Images Modal */}
      {activeImageItem && (
        <div
          className="fixed inset-0 z-[135] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingImg) setImageTarget(null);
          }}
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Reference Images — #{activeImageItem.sno} {activeImageItem.item}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Up to 5 HTTPS image links per item ({(activeImageItem.itemImages || []).length}/5)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImageTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(activeImageItem.itemImages || []).length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {(activeImageItem.itemImages || []).map((img) => (
                  <div
                    key={img.id}
                    className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50 flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewImg(img)}
                      className="h-24 w-full bg-slate-100 overflow-hidden cursor-pointer"
                    >
                      <img
                        src={img.url}
                        alt={img.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <div className="px-2 py-1 flex items-center justify-between gap-1 text-[10px]">
                      <span className="truncate font-medium text-slate-700">{img.name}</span>
                      <button
                        type="button"
                        disabled={savingImg}
                        onClick={() => handleDeleteImage(img.id)}
                        className="text-red-500 hover:text-red-700 cursor-pointer shrink-0"
                        title="Remove image"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-6 text-xs text-slate-500 bg-slate-50 rounded-lg border border-dashed border-slate-200">
                No images added yet.
              </div>
            )}

            {(activeImageItem.itemImages || []).length < 5 && (
              <form onSubmit={handleAddImage} className="space-y-2.5 pt-2 border-t border-slate-100">
                <input
                  type="text"
                  value={newImgName}
                  onChange={(e) => setNewImgName(e.target.value)}
                  placeholder="Label (e.g. Front Elevation)"
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                />
                <input
                  type="url"
                  required
                  value={newImgUrl}
                  onChange={(e) => setNewImgUrl(e.target.value)}
                  placeholder="https://... direct image URL"
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingImg}
                    className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {savingImg ? 'Adding…' : 'Add Image Link'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Full Image Preview */}
      {previewImg && (
        <div
          className="fixed inset-0 z-[160] bg-slate-950/85 flex items-center justify-center p-6"
          onClick={() => setPreviewImg(null)}
        >
          <div className="relative max-w-3xl max-h-[88vh] flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <img
              src={previewImg.url}
              alt={previewImg.name}
              referrerPolicy="no-referrer"
              className="max-h-[78vh] max-w-full rounded-lg shadow-2xl object-contain bg-white"
            />
            <div className="flex items-center gap-3 text-white text-xs">
              <span className="font-semibold">{previewImg.name}</span>
              <a
                href={previewImg.url}
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-violet-300"
              >
                Open original
              </a>
              <button
                type="button"
                onClick={() => setPreviewImg(null)}
                className="px-3 py-1 rounded bg-white/15 hover:bg-white/25 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
