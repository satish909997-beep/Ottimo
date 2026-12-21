import { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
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
  Download,
  ExternalLink,
  LayoutGrid,
  List,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ActiveSession,
  DesignItem,
  Inquiry,
  InquiryStatus,
  PortalUser,
  STATUS_OPTIONS,
} from '../types';
import {
  exportToXlsx,
  formatDateDisplay,
  getYearMonth,
  isSafeUrl,
  isValidPhone,
  monthLabel,
  normalizePhone,
  parseErrorMessage,
} from '../lib/helpers';
import {
  addInquiry,
  deleteInquiryCascade,
  updateInquiry,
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
import { LinkAttachmentModal } from './LinkAttachmentModal';

const CHART_COLORS = [
  '#2563eb',
  '#7c3aed',
  '#ec4899',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#06b6d4',
  '#6366f1',
];

const SALES_GROUPS: ColumnGroupDef[] = [
  { id: 'fixed', label: 'Fixed', color: '#475569' },
  { id: 'details', label: 'Details', color: '#2563eb' },
];

const SALES_COLUMNS: ColumnDef[] = [
  { key: 'sNo', label: 'P.No', group: 'fixed', defaultWidth: 58, sticky: true },
  { key: 'clientName', label: 'Client', group: 'fixed', defaultWidth: 165, sticky: true },
  { key: 'projectCode', label: 'Project Code', group: 'fixed', defaultWidth: 118, sticky: true },
  { key: 'boqSharedDesign', label: 'Project Handler', group: 'details', defaultWidth: 135 },
  { key: 'boqFile', label: 'BOQ File', group: 'details', defaultWidth: 120 },
  { key: 'piFile', label: 'PI File', group: 'details', defaultWidth: 120 },
  { key: 'contactNumber', label: 'Contact', group: 'details', defaultWidth: 112 },
  { key: 'pocName', label: 'POC Name', group: 'details', defaultWidth: 140 },
  { key: 'pocNumber', label: 'POC Contact', group: 'details', defaultWidth: 112 },
  { key: 'email', label: 'Email', group: 'details', defaultWidth: 170 },
  { key: 'leadSource', label: 'Lead Source', group: 'details', defaultWidth: 125 },
  { key: 'submitter', label: 'Submitter', group: 'details', defaultWidth: 105 },
  { key: 'status', label: 'Status', group: 'details', defaultWidth: 128 },
  { key: 'entryDate', label: 'Entry Date', group: 'details', defaultWidth: 100 },
  { key: 'action', label: 'Action', group: 'details', defaultWidth: 120 },
];

function statusStyle(status: InquiryStatus): string {
  switch (status) {
    case 'Won':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'Lost':
      return 'bg-red-100 text-red-800 border-red-200';
    case 'Prospect':
      return 'bg-blue-100 text-blue-800 border-blue-200';
    case 'Follow Up 1':
    case 'Follow Up 2':
    case 'Follow Up 3':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export function SalesTab({
  session,
  inquiries,
  designItems,
  portalUsers,
  leadSources,
  loading,
  notify,
  askConfirm,
}: {
  session: ActiveSession;
  inquiries: Inquiry[];
  designItems: DesignItem[];
  portalUsers: PortalUser[];
  leadSources: string[];
  loading: boolean;
  notify: (msg: string, isError?: boolean) => void;
  askConfirm: (state: Omit<ConfirmState, 'open'>) => void;
}) {
  const isSalesLite = !session.isAdmin && !session.sales;
  const canDelete = session.canDeleteInquiries;

  const [subTab, setSubTab] = useState<'tracker' | 'dashboard'>('tracker');
  const [viewMode, setViewMode] = useState<'list' | 'board'>(() => {
    try {
      return localStorage.getItem('od_sales_view') === 'board' ? 'board' : 'list';
    } catch {
      return 'list';
    }
  });
  const [prefs, setPrefs] = useState<TableViewPrefs>(() =>
    loadTablePrefs('sales', 3)
  );

  // Filters (Work Tracker)
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [submitterFilter, setSubmitterFilter] = useState('');
  const [leadFilter, setLeadFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');

  // Filters (Dashboard)
  const [dashMonth, setDashMonth] = useState('');
  const [dashSubmitter, setDashSubmitter] = useState('');
  const [dashLead, setDashLead] = useState('');
  const [dashStatus, setDashStatus] = useState('');

  // Modals
  const [newOpen, setNewOpen] = useState(false);
  const [editItem, setEditItem] = useState<Inquiry | null>(null);
  const [attachTarget, setAttachTarget] = useState<{
    inquiry: Inquiry;
    kind: 'boq' | 'pi';
  } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropStatus, setDropStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Form states for New Inquiry
  const [nf, setNf] = useState({
    clientName: '',
    contactNumber: '',
    email: '',
    leadSource: '',
    submitter: '',
    pocName: '',
    pocNumber: '',
  });

  // Form states for Edit Inquiry
  const [ef, setEf] = useState({
    clientName: '',
    contactNumber: '',
    email: '',
    leadSource: '',
    submitter: '',
    status: '' as InquiryStatus,
    boqSharedDesign: '',
    pocName: '',
    pocNumber: '',
    boqAttachmentUrl: '',
    boqAttachmentName: '',
    piAttachmentUrl: '',
    piAttachmentName: '',
  });

  function updatePrefs(next: TableViewPrefs) {
    setPrefs(next);
    saveTablePrefs('sales', next);
  }

  function changeViewMode(m: 'list' | 'board') {
    setViewMode(m);
    try {
      localStorage.setItem('od_sales_view', m);
    } catch {
      // ignore
    }
  }

  // Dropdown options from Users & Settings
  const submitterOptions = useMemo(() => {
    const set = new Set<string>();
    portalUsers.filter((u) => u.sales || u.fullAccess).forEach((u) => set.add(u.name));
    inquiries.forEach((i) => i.submitter && set.add(i.submitter));
    return Array.from(set).sort();
  }, [portalUsers, inquiries]);

  const designerOptions = useMemo(() => {
    const set = new Set<string>();
    portalUsers.filter((u) => u.designer || u.fullAccess).forEach((u) => set.add(u.name));
    inquiries.forEach((i) => i.boqSharedDesign && set.add(i.boqSharedDesign));
    return Array.from(set).sort();
  }, [portalUsers, inquiries]);

  const availableMonths = useMemo(() => {
    const s = new Set<string>();
    inquiries.forEach((r) => {
      const ym = getYearMonth(r.entryDate);
      if (ym) s.add(ym);
    });
    return Array.from(s).sort().reverse();
  }, [inquiries]);

  // Progress counts per projectCode (shown next to OT### badge in table)
  const projectProgressMap = useMemo(() => {
    const map: Record<string, { total: number; done: number }> = {};
    designItems.forEach((d) => {
      if (!d.projectCode) return;
      if (!map[d.projectCode]) map[d.projectCode] = { total: 0, done: 0 };
      map[d.projectCode].total += 1;
      if (d.drawingStatus === 'Completed' || d.sentToProduction === 'Sent to Production') {
        map[d.projectCode].done += 1;
      }
    });
    return map;
  }, [designItems]);

  // Scope inquiries to current user role (matching original GAS scoping)
  const scopedInquiries = useMemo(() => {
    const sorted = [...inquiries].sort((a, b) => b.sNo - a.sNo);
    if (session.isAdmin) return sorted;
    const me = session.name.trim().toLowerCase();
    const assignedCodes = new Set(
      designItems
        .filter(
          (d) =>
            session.draftAdmin ||
            d.assignTo.trim().toLowerCase() === me ||
            d.designer.trim().toLowerCase() === me
        )
        .map((d) => d.projectCode)
    );
    return sorted.filter((r) => {
      const isSub = session.sales && r.submitter.trim().toLowerCase() === me;
      const isDes = session.designer && r.boqSharedDesign.trim().toLowerCase() === me;
      const isDraft = session.drafting && r.projectCode && assignedCodes.has(r.projectCode);
      return isSub || isDes || isDraft;
    });
  }, [inquiries, designItems, session]);

  const filteredInquiries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedInquiries.filter((r) => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (submitterFilter && r.submitter !== submitterFilter) return false;
      if (leadFilter && r.leadSource !== leadFilter) return false;
      if (monthFilter && getYearMonth(r.entryDate) !== monthFilter) return false;
      if (q) {
        const hay = `${r.clientName} ${r.contactNumber} ${r.email} ${r.projectCode} ${r.pocName} ${r.pocNumber}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedInquiries, search, statusFilter, submitterFilter, leadFilter, monthFilter]);

  // Facet counts for tracker filters
  function facetCount(
    skip: 'status' | 'submitter' | 'lead' | 'month' | 'search',
    key?: string,
    val?: string
  ): number {
    const q = search.trim().toLowerCase();
    return scopedInquiries.filter((r) => {
      if (skip !== 'status' && statusFilter && r.status !== statusFilter) return false;
      if (skip !== 'submitter' && submitterFilter && r.submitter !== submitterFilter) return false;
      if (skip !== 'lead' && leadFilter && r.leadSource !== leadFilter) return false;
      if (skip !== 'month' && monthFilter && getYearMonth(r.entryDate) !== monthFilter) return false;
      if (skip !== 'search' && q) {
        const hay = `${r.clientName} ${r.contactNumber} ${r.email} ${r.projectCode} ${r.pocName} ${r.pocNumber}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (key === 'status' && val !== undefined) return r.status === val;
      if (key === 'submitter' && val !== undefined) return r.submitter === val;
      if (key === 'lead' && val !== undefined) return r.leadSource === val;
      if (key === 'month' && val !== undefined) return getYearMonth(r.entryDate) === val;
      return true;
    }).length;
  }

  // Dashboard stats
  const dashRows = useMemo(() => {
    return scopedInquiries.filter((r) => {
      if (dashMonth && getYearMonth(r.entryDate) !== dashMonth) return false;
      if (dashSubmitter && r.submitter !== dashSubmitter) return false;
      if (dashLead && r.leadSource !== dashLead) return false;
      if (dashStatus && r.status !== dashStatus) return false;
      return true;
    });
  }, [scopedInquiries, dashMonth, dashSubmitter, dashLead, dashStatus]);

  const dashStats = useMemo(() => {
    const byStatus: Record<string, number> = {};
    const bySubmitter: Record<string, number> = {};
    const byLead: Record<string, number> = {};
    const trend: Record<string, { total: number; won: number; lost: number }> = {};
    let won = 0;
    let lost = 0;
    let inProgress = 0;
    let boqFinalized = 0;
    let piShared = 0;
    let handlerAssigned = 0;

    dashRows.forEach((r) => {
      if (r.status === 'Won') {
        won++;
        if (r.boqAttachmentUrl) boqFinalized++;
        if (r.piAttachmentUrl) piShared++;
        if (r.boqSharedDesign) handlerAssigned++;
      } else if (r.status === 'Lost') {
        lost++;
      } else {
        inProgress++;
      }
      const stKey = r.status || 'Not set';
      byStatus[stKey] = (byStatus[stKey] || 0) + 1;
      const subKey = r.submitter || 'Blank';
      bySubmitter[subKey] = (bySubmitter[subKey] || 0) + 1;
      const ldKey = r.leadSource || 'Blank';
      byLead[ldKey] = (byLead[ldKey] || 0) + 1;

      const ym = getYearMonth(r.entryDate);
      if (ym) {
        if (!trend[ym]) trend[ym] = { total: 0, won: 0, lost: 0 };
        trend[ym].total++;
        if (r.status === 'Won') trend[ym].won++;
        if (r.status === 'Lost') trend[ym].lost++;
      }
    });

    const conversion = dashRows.length ? ((won / dashRows.length) * 100).toFixed(1) : '0.0';
    return {
      total: dashRows.length,
      won,
      lost,
      inProgress,
      conversion,
      boqFinalized,
      piShared,
      handlerAssigned,
      byStatus: Object.entries(byStatus).map(([name, value]) => ({ name, value })),
      bySubmitter: Object.entries(bySubmitter).map(([name, value]) => ({ name, value })),
      byLead: Object.entries(byLead).map(([name, value]) => ({ name, value })),
      trend: Object.keys(trend)
        .sort()
        .map((ym) => ({ month: monthLabel(ym), ...trend[ym] })),
    };
  }, [dashRows]);

  // Visible columns list & sticky left offsets
  const visibleColumns = useMemo(() => {
    const allowedKeys = isSalesLite
      ? new Set(['sNo', 'clientName', 'projectCode', 'boqSharedDesign', 'boqFile', 'piFile', 'entryDate'])
      : null;
    return SALES_COLUMNS.filter(
      (c) => !prefs.hidden[c.key] && (!allowedKeys || allowedKeys.has(c.key))
    );
  }, [prefs.hidden, isSalesLite]);

  const stickyLeftMap = useMemo(() => {
    const map: Record<string, number> = {};
    let left = 0;
    visibleColumns.forEach((col, i) => {
      if (i < prefs.freezeCount) {
        map[col.key] = left;
        left += prefs.widths[col.key] || col.defaultWidth || 110;
      }
    });
    return map;
  }, [visibleColumns, prefs.freezeCount, prefs.widths]);

  function openNewModal() {
    const defaultSub =
      !session.isAdmin && session.sales ? session.name : submitterOptions[0] || '';
    setNf({
      clientName: '',
      contactNumber: '',
      email: '',
      leadSource: '',
      submitter: defaultSub,
      pocName: '',
      pocNumber: '',
    });
    setNewOpen(true);
  }

  function openEditModal(r: Inquiry) {
    setEditItem(r);
    setEf({
      clientName: r.clientName,
      contactNumber: r.contactNumber,
      email: r.email || '',
      leadSource: r.leadSource || '',
      submitter: r.submitter || '',
      status: r.status,
      boqSharedDesign: r.boqSharedDesign || '',
      pocName: r.pocName || '',
      pocNumber: r.pocNumber || '',
      boqAttachmentUrl: r.boqAttachmentUrl || '',
      boqAttachmentName: r.boqAttachmentName || '',
      piAttachmentUrl: r.piAttachmentUrl || '',
      piAttachmentName: r.piAttachmentName || '',
    });
  }

  async function handleCreateInquiry(e: React.FormEvent) {
    e.preventDefault();
    if (!nf.clientName.trim()) {
      notify('Client Name is required', true);
      return;
    }
    if (!isValidPhone(nf.contactNumber)) {
      notify('Contact Number must be exactly 10 digits', true);
      return;
    }
    if (nf.pocNumber.trim() && !isValidPhone(nf.pocNumber)) {
      notify('POC Contact Number must be exactly 10 digits', true);
      return;
    }
    setSaving(true);
    try {
      const submitterVal =
        !session.isAdmin && session.sales ? session.name : nf.submitter || session.name;
      const res = await addInquiry({
        ...nf,
        submitter: submitterVal,
        contactNumber: normalizePhone(nf.contactNumber),
        pocNumber: nf.pocNumber.trim() ? normalizePhone(nf.pocNumber) : '',
      });
      notify(`Inquiry saved (P.No ${res.sNo})`);
      setNewOpen(false);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editItem) return;
    if (!ef.clientName.trim()) {
      notify('Client Name cannot be empty', true);
      return;
    }
    if (!isValidPhone(ef.contactNumber)) {
      notify('Contact Number must be exactly 10 digits', true);
      return;
    }
    if (ef.pocNumber.trim() && !isValidPhone(ef.pocNumber)) {
      notify('POC Contact Number must be exactly 10 digits', true);
      return;
    }
    setSaving(true);
    try {
      const res = await updateInquiry(editItem, ef);
      notify(
        res.projectCode && !editItem.projectCode
          ? `Updated — Assigned ${res.projectCode}`
          : 'Inquiry updated'
      );
      setEditItem(null);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSaving(false);
    }
  }

  async function quickStatusChange(r: Inquiry, status: InquiryStatus) {
    if (r.status === status) return;
    try {
      const res = await updateInquiry(r, { status });
      notify(
        res.projectCode && !r.projectCode
          ? `Status → ${status} · Assigned ${res.projectCode}`
          : `Status → ${status || 'Not set'}`
      );
    } catch (err) {
      notify(parseErrorMessage(err), true);
    }
  }

  async function quickHandlerChange(r: Inquiry, boqSharedDesign: string) {
    if (r.boqSharedDesign === boqSharedDesign) return;
    try {
      await updateInquiry(r, { boqSharedDesign });
      notify(`Project Handler → ${boqSharedDesign || 'Not set'}`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    }
  }

  function handleDeleteInquiry(r: Inquiry) {
    askConfirm({
      title: `Delete Inquiry #${r.sNo}?`,
      message: `This will permanently delete "${r.clientName}"${
        r.projectCode ? ` and all linked Designer/Drafting items under ${r.projectCode}` : ''
      }.`,
      confirmText: 'Yes, Delete',
      tone: 'danger',
      onConfirm: async () => {
        try {
          const removed = await deleteInquiryCascade(r);
          notify(
            removed
              ? `Deleted inquiry (${removed} design item(s) removed)`
              : 'Inquiry deleted'
          );
          if (editItem?.id === r.id) setEditItem(null);
        } catch (err) {
          notify(parseErrorMessage(err), true);
        }
      },
    });
  }

  function handleExportSales() {
    if (!filteredInquiries.length) {
      notify('No inquiries to export', true);
      return;
    }
    exportToXlsx('Sales_Inquiries', [
      {
        name: 'Inquiries',
        rows: filteredInquiries.map((r) => ({
          'P.No': r.sNo,
          Client: r.clientName,
          'Project Code': r.projectCode || '',
          'Project Handler': r.boqSharedDesign || '',
          'BOQ File': r.boqAttachmentUrl || '',
          'PI File': r.piAttachmentUrl || '',
          Contact: r.contactNumber,
          'POC Name': r.pocName || '',
          'POC Contact': r.pocNumber || '',
          Email: r.email || '',
          'Lead Source': r.leadSource || '',
          Submitter: r.submitter || '',
          Status: r.status || '',
          'Entry Date': formatDateDisplay(r.entryDate),
        })),
      },
    ]);
    notify(`Exported ${filteredInquiries.length} inquiries`);
  }

  function handleExportSalesDashboard() {
    exportToXlsx('Sales_Dashboard', [
      {
        name: 'Summary',
        rows: [
          { Metric: 'Total Inquiries', Value: dashStats.total },
          { Metric: 'Won', Value: dashStats.won },
          { Metric: 'Lost', Value: dashStats.lost },
          { Metric: 'In Progress', Value: dashStats.inProgress },
          { Metric: 'Conversion %', Value: dashStats.conversion },
          { Metric: 'Project Handler Assigned', Value: dashStats.handlerAssigned },
          { Metric: 'BOQ Finalized', Value: dashStats.boqFinalized },
          { Metric: 'PI Shared', Value: dashStats.piShared },
        ],
      },
      { name: 'By Status', rows: dashStats.byStatus },
      { name: 'By Submitter', rows: dashStats.bySubmitter },
      { name: 'By Lead Source', rows: dashStats.byLead },
      { name: 'Monthly Trend', rows: dashStats.trend },
    ]);
  }

  // Column resize drag
  function startResize(e: React.MouseEvent, colKey: string, currentWidth: number) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    function onMove(ev: MouseEvent) {
      const w = Math.max(48, Math.round(currentWidth + ev.clientX - startX));
      setPrefs((prev) => ({
        ...prev,
        widths: { ...prev.widths, [colKey]: w },
      }));
    }
    function onUp() {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      setPrefs((prev) => {
        saveTablePrefs('sales', prev);
        return prev;
      });
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  function renderCell(r: Inquiry, colKey: string) {
    switch (colKey) {
      case 'sNo':
        return <span className="font-mono font-medium text-slate-700 tabular-nums">{r.sNo}</span>;
      case 'clientName':
        return <span className="font-medium text-slate-900 leading-snug">{r.clientName}</span>;
      case 'projectCode': {
        if (!r.projectCode) return <span className="text-slate-400">-</span>;
        const prog = projectProgressMap[r.projectCode];
        const allDone = prog && prog.total > 0 && prog.done === prog.total;
        const someDone = prog && prog.done > 0 && prog.done < prog.total;
        return (
          <div className="flex items-center gap-1.5 font-mono text-xs">
            <span className="font-semibold text-slate-800">{r.projectCode}</span>
            {prog ? (
              <span
                title={`${prog.done} of ${prog.total} design items completed`}
                className="inline-flex items-center gap-1 text-[10px] text-slate-500 tabular-nums"
              >
                <span
                  className={`w-2 h-2 rounded-full inline-block ${
                    allDone
                      ? 'bg-emerald-500'
                      : someDone
                      ? 'bg-amber-400'
                      : 'bg-slate-300'
                  }`}
                />
                {prog.done}/{prog.total}
              </span>
            ) : null}
          </div>
        );
      }
      case 'boqSharedDesign':
        if (r.status === 'Won' && !isSalesLite) {
          return (
            <select
              value={r.boqSharedDesign || ''}
              onChange={(e) => quickHandlerChange(r, e.target.value)}
              className={`w-full px-2 py-1 rounded-md text-xs font-semibold border focus:outline-none focus:border-violet-600 cursor-pointer ${
                r.boqSharedDesign
                  ? 'bg-white border-slate-200 text-slate-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              <option value="">Select</option>
              {designerOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          );
        }
        return <span className="text-slate-700">{r.boqSharedDesign || ''}</span>;
      case 'boqFile':
      case 'piFile': {
        const isBoq = colKey === 'boqFile';
        const url = isBoq ? r.boqAttachmentUrl : r.piAttachmentUrl;
        const safe = isSafeUrl(url);
        return (
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            {safe ? (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 hover:underline font-medium inline-flex items-center gap-0.5"
              >
                View
                <ExternalLink className="w-3 h-3" />
              </a>
            ) : (
              <span className="text-slate-400">-</span>
            )}
            {r.status === 'Won' && !isSalesLite && (
              <button
                type="button"
                onClick={() => setAttachTarget({ inquiry: r, kind: isBoq ? 'boq' : 'pi' })}
                className="px-2 py-0.5 rounded bg-slate-600 hover:bg-slate-700 text-white text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-2.5 h-2.5" />
                {safe ? 'Replace' : 'Upload'}
              </button>
            )}
          </div>
        );
      }
      case 'contactNumber':
        return <span className="font-mono tabular-nums text-slate-700">{r.contactNumber}</span>;
      case 'pocName':
        return <span className="text-slate-700">{r.pocName || ''}</span>;
      case 'pocNumber':
        return <span className="font-mono tabular-nums text-slate-700">{r.pocNumber || ''}</span>;
      case 'email':
        return (
          <span className="text-slate-600 truncate block" title={r.email}>
            {r.email || ''}
          </span>
        );
      case 'leadSource':
        return <span className="text-slate-700">{r.leadSource || ''}</span>;
      case 'submitter':
        return <span className="text-slate-700">{r.submitter || ''}</span>;
      case 'status':
        return (
          <select
            value={r.status}
            onChange={(e) => quickStatusChange(r, e.target.value as InquiryStatus)}
            className={`w-full px-2 py-1 rounded-md text-xs font-semibold border cursor-pointer focus:outline-none focus:ring-2 focus:ring-violet-500/30 ${statusStyle(
              r.status
            )}`}
          >
            <option value="">Not set</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        );
      case 'entryDate':
        return (
          <span className="text-slate-500 tabular-nums whitespace-nowrap">
            {formatDateDisplay(r.entryDate)}
          </span>
        );
      case 'action':
        return (
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <button
              type="button"
              onClick={() => openEditModal(r)}
              className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer"
            >
              Edit
            </button>
            {canDelete && (
              <button
                type="button"
                onClick={() => handleDeleteInquiry(r)}
                className="px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                title="Delete inquiry"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      default:
        return null;
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5 p-3">
      {/* Top Toolbar Card */}
      <div className="shrink-0 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-end gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-center shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('tracker')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'tracker'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Work Tracker
          </button>
          {!isSalesLite && (
            <button
              type="button"
              onClick={() => setSubTab('dashboard')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'dashboard'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Dashboard
            </button>
          )}
        </div>

        {subTab === 'tracker' ? (
          <div className="flex flex-wrap items-end gap-2.5 flex-1 min-w-0">
            <div className="flex flex-col gap-1 flex-[2] min-w-[200px] max-w-[320px]">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                Search
                <span className="px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold tabular-nums">
                  {facetCount('search')}
                </span>
              </label>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name / phone / email / project code"
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-violet-600 bg-white"
              />
            </div>

            {!isSalesLite && (
              <>
                <div className="flex flex-col gap-1 min-w-[130px] flex-1 max-w-[180px]">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    Status
                    <span
                      className={`px-1.5 rounded text-[10px] font-bold tabular-nums ${
                        statusFilter
                          ? 'bg-violet-700 text-white'
                          : 'bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      {facetCount('status', statusFilter ? 'status' : undefined, statusFilter)}
                    </span>
                  </label>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-violet-600"
                  >
                    <option value="">All Status ({facetCount('status')})</option>
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s} ({facetCount('status', 'status', s)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1 min-w-[130px] flex-1 max-w-[180px]">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    Submitter
                    <span
                      className={`px-1.5 rounded text-[10px] font-bold tabular-nums ${
                        submitterFilter
                          ? 'bg-violet-700 text-white'
                          : 'bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      {facetCount(
                        'submitter',
                        submitterFilter ? 'submitter' : undefined,
                        submitterFilter
                      )}
                    </span>
                  </label>
                  <select
                    value={submitterFilter}
                    onChange={(e) => setSubmitterFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-violet-600"
                  >
                    <option value="">All Submitter ({facetCount('submitter')})</option>
                    {submitterOptions.map((s) => (
                      <option key={s} value={s}>
                        {s} ({facetCount('submitter', 'submitter', s)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1 min-w-[130px] flex-1 max-w-[180px]">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    Lead Source
                    <span
                      className={`px-1.5 rounded text-[10px] font-bold tabular-nums ${
                        leadFilter
                          ? 'bg-violet-700 text-white'
                          : 'bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      {facetCount('lead', leadFilter ? 'lead' : undefined, leadFilter)}
                    </span>
                  </label>
                  <select
                    value={leadFilter}
                    onChange={(e) => setLeadFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-violet-600"
                  >
                    <option value="">All Lead Source ({facetCount('lead')})</option>
                    {leadSources.map((s) => (
                      <option key={s} value={s}>
                        {s} ({facetCount('lead', 'lead', s)})
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <div className="flex flex-col gap-1 min-w-[130px] flex-1 max-w-[180px]">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                Month
                <span
                  className={`px-1.5 rounded text-[10px] font-bold tabular-nums ${
                    monthFilter
                      ? 'bg-violet-700 text-white'
                      : 'bg-indigo-50 text-indigo-700'
                  }`}
                >
                  {facetCount('month', monthFilter ? 'month' : undefined, monthFilter)}
                </span>
              </label>
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-violet-600"
              >
                <option value="">All Months ({facetCount('month')})</option>
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)} ({facetCount('month', 'month', m)})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatusFilter('');
                setSubmitterFilter('');
                setLeadFilter('');
                setMonthFilter('');
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Clear
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-2.5 flex-1">
            <select
              value={dashMonth}
              onChange={(e) => setDashMonth(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="">All Months</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
            <select
              value={dashSubmitter}
              onChange={(e) => setDashSubmitter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="">All Submitters</option>
              {submitterOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={dashLead}
              onChange={(e) => setDashLead(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="">All Lead Sources</option>
              {leadSources.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={dashStatus}
              onChange={(e) => setDashStatus(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="">All Status</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setDashMonth('');
                setDashSubmitter('');
                setDashLead('');
                setDashStatus('');
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={handleExportSalesDashboard}
              className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
          </div>
        )}
      </div>

      {/* Content */}
      {subTab === 'tracker' ? (
        <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
          <div className="shrink-0 px-3.5 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 tabular-nums">
              Inquiries ({filteredInquiries.length})
            </h2>
            <div className="flex items-center gap-2 flex-wrap">
              {!isSalesLite && (
                <>
                  <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden bg-white">
                    <button
                      type="button"
                      onClick={() => changeViewMode('list')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                        viewMode === 'list'
                          ? 'bg-gradient-to-r from-blue-600 to-violet-700 text-white'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                      List View
                    </button>
                    <button
                      type="button"
                      onClick={() => changeViewMode('board')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                        viewMode === 'board'
                          ? 'bg-gradient-to-r from-blue-600 to-violet-700 text-white'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      Expand View
                    </button>
                  </div>

                  {viewMode === 'list' && (
                    <ColumnsControl
                      columns={SALES_COLUMNS}
                      groups={SALES_GROUPS}
                      maxFreeze={3}
                      prefs={prefs}
                      onChange={updatePrefs}
                      onReset={() => updatePrefs({ hidden: {}, widths: {}, freezeCount: 3 })}
                    />
                  )}

                  <button
                    type="button"
                    onClick={openNewModal}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Inquiry
                  </button>
                  <button
                    type="button"
                    onClick={handleExportSales}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-slate-600 hover:bg-slate-700 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Excel
                  </button>
                </>
              )}
            </div>
          </div>

          {loading ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
              Loading inquiries...
            </div>
          ) : viewMode === 'board' && !isSalesLite ? (
            <div className="flex-1 min-h-0 overflow-auto p-3 data-scroll">
              <div className="flex gap-3 items-start min-w-max">
                {(['' as InquiryStatus, ...STATUS_OPTIONS]).map((colStatus) => {
                  const colRows = filteredInquiries.filter((r) => r.status === colStatus);
                  const isOver = dropStatus === colStatus;
                  return (
                    <div
                      key={colStatus || 'none'}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDropStatus(colStatus);
                      }}
                      onDragLeave={() => setDropStatus(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDropStatus(null);
                        const id = e.dataTransfer.getData('text/plain') || dragId;
                        setDragId(null);
                        const target = inquiries.find((x) => x.id === id);
                        if (target) quickStatusChange(target, colStatus);
                      }}
                      className={`w-[248px] shrink-0 rounded-xl border-2 transition-colors ${
                        isOver
                          ? 'bg-indigo-50 border-violet-500'
                          : 'bg-slate-100/80 border-transparent'
                      }`}
                    >
                      <div
                        className={`px-3 py-2 rounded-t-lg flex items-center justify-between text-[11px] font-bold uppercase tracking-wider border-b ${statusStyle(
                          colStatus
                        )}`}
                      >
                        <span>{colStatus || 'New / Not set'}</span>
                        <span className="bg-white/80 px-2 py-0.5 rounded-full tabular-nums">
                          {colRows.length}
                        </span>
                      </div>
                      <div className="p-2 flex flex-col gap-2 max-h-[calc(100vh-280px)] overflow-y-auto data-scroll">
                        {colRows.length ? (
                          colRows.map((r) => (
                            <div
                              key={r.id}
                              draggable
                              onDragStart={(e) => {
                                setDragId(r.id);
                                e.dataTransfer.setData('text/plain', r.id);
                              }}
                              onDragEnd={() => {
                                setDragId(null);
                                setDropStatus(null);
                              }}
                              className="bg-white rounded-lg border border-slate-200 p-2.5 shadow-sm hover:shadow cursor-grab active:cursor-grabbing"
                            >
                              <div className="text-xs font-bold text-slate-900 leading-snug mb-1">
                                <span className="font-mono text-slate-400 mr-1">#{r.sNo}</span>
                                {r.clientName}
                              </div>
                              {r.projectCode && (
                                <div className="text-[11px] font-mono font-semibold text-violet-700 mb-0.5">
                                  {r.projectCode}
                                </div>
                              )}
                              <div className="text-[11px] text-slate-600 tabular-nums">
                                {r.contactNumber}
                              </div>
                              {r.leadSource && (
                                <div className="text-[11px] text-slate-500">
                                  Lead: {r.leadSource}
                                </div>
                              )}
                              {r.boqSharedDesign && (
                                <div className="text-[11px] text-slate-600">
                                  Handler: {r.boqSharedDesign}
                                </div>
                              )}
                              <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100">
                                <span className="text-[10px] text-slate-400 tabular-nums">
                                  {formatDateDisplay(r.entryDate)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(r)}
                                  className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-semibold cursor-pointer"
                                >
                                  Edit
                                </button>
                              </div>
                            </div>
                          ))
                        ) : (
                          <div className="py-6 text-center text-[11px] text-slate-400 border border-dashed border-slate-300 rounded-lg">
                            Drop inquiry here
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-auto data-scroll">
              <table className="border-separate border-spacing-0 text-xs w-max min-w-full">
                <thead>
                  <tr>
                    {visibleColumns.map((col, idx) => {
                      const isSticky = idx < prefs.freezeCount;
                      const w = prefs.widths[col.key] || col.defaultWidth || 110;
                      const isLastSticky = isSticky && idx === prefs.freezeCount - 1;
                      return (
                        <th
                          key={col.key}
                          style={{
                            width: w,
                            minWidth: w,
                            maxWidth: w,
                            left: isSticky ? stickyLeftMap[col.key] : undefined,
                            position: 'sticky',
                            top: 0,
                            zIndex: isSticky ? 25 : 15,
                          }}
                          className={`px-2.5 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200 select-none ${
                            isSticky ? 'bg-slate-100' : 'bg-slate-50'
                          } ${isLastSticky ? 'border-r border-slate-300 shadow-[4px_0_8px_rgba(0,0,0,0.06)]' : ''}`}
                        >
                          <span className="truncate block pr-1">{col.label}</span>
                          <span
                            className="col-resizer"
                            title="Drag to resize"
                            onMouseDown={(e) => startResize(e, col.key, w)}
                          />
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {!filteredInquiries.length ? (
                    <tr>
                      <td
                        colSpan={visibleColumns.length}
                        className="py-16 text-center text-sm text-slate-500"
                      >
                        <p className="mb-3">No inquiries match your current filters.</p>
                        {!isSalesLite && (
                          <button
                            type="button"
                            onClick={openNewModal}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                            Create First Inquiry
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredInquiries.map((r) => (
                      <tr key={r.id} className="group hover:bg-slate-50">
                        {visibleColumns.map((col, idx) => {
                          const isSticky = idx < prefs.freezeCount;
                          const w = prefs.widths[col.key] || col.defaultWidth || 110;
                          const isLastSticky = isSticky && idx === prefs.freezeCount - 1;
                          return (
                            <td
                              key={col.key}
                              style={{
                                width: w,
                                minWidth: w,
                                maxWidth: w,
                                left: isSticky ? stickyLeftMap[col.key] : undefined,
                                position: isSticky ? 'sticky' : undefined,
                                zIndex: isSticky ? 10 : undefined,
                              }}
                              className={`px-2.5 py-2 border-b border-slate-100 align-middle ${
                                isSticky ? 'bg-slate-50/95 group-hover:bg-slate-100' : ''
                              } ${
                                isLastSticky
                                  ? 'border-r border-slate-200 shadow-[4px_0_8px_rgba(0,0,0,0.04)]'
                                  : ''
                              }`}
                            >
                              {renderCell(r, col.key)}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* SALES DASHBOARD */
        <div className="flex-1 min-h-0 overflow-auto space-y-3 data-scroll pr-1">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Total Inquiries', value: dashStats.total },
              { label: 'Won', value: dashStats.won },
              { label: 'Lost', value: dashStats.lost },
              { label: 'In Progress', value: dashStats.inProgress },
              { label: 'Conversion Rate', value: `${dashStats.conversion}%` },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="bg-white border border-slate-200 rounded-xl p-4 text-center"
              >
                <div className="text-2xl font-extrabold text-violet-800 tabular-nums">
                  {kpi.value}
                </div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mt-1">
                  {kpi.label}
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <h3 className="text-sm font-bold text-slate-900 mb-3">
              Won Leads — Post-Won Progress
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { label: 'Project Handler Assigned', value: dashStats.handlerAssigned },
                { label: 'BOQ Finalized', value: dashStats.boqFinalized },
                { label: 'PI Shared', value: dashStats.piShared },
              ].map((s) => (
                <div
                  key={s.label}
                  className="bg-indigo-50/70 border border-indigo-100 rounded-xl p-4 text-center"
                >
                  <div className="text-2xl font-extrabold text-indigo-800 tabular-nums">
                    {s.value}
                  </div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 mt-1">
                    {s.label}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pb-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 h-72 flex flex-col">
              <h4 className="text-xs font-bold text-slate-700 mb-2">By Status</h4>
              <div className="flex-1 min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={dashStats.byStatus}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={45}
                      outerRadius={78}
                    >
                      {dashStats.byStatus.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 h-72 flex flex-col">
              <h4 className="text-xs font-bold text-slate-700 mb-2">By Submitter</h4>
              <div className="flex-1 min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dashStats.bySubmitter}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="value" fill="#2563eb" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 h-72 flex flex-col">
              <h4 className="text-xs font-bold text-slate-700 mb-2">By Lead Source</h4>
              <div className="flex-1 min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={dashStats.byLead}
                      dataKey="value"
                      nameKey="name"
                      outerRadius={78}
                    >
                      {dashStats.byLead.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 h-72 flex flex-col">
              <h4 className="text-xs font-bold text-slate-700 mb-2">Monthly Trend</h4>
              <div className="flex-1 min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={dashStats.trend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="monotone" dataKey="total" name="Total" stroke="#2563eb" strokeWidth={2} />
                    <Line type="monotone" dataKey="won" name="Won" stroke="#10b981" strokeWidth={2} />
                    <Line type="monotone" dataKey="lost" name="Lost" stroke="#ef4444" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* NEW INQUIRY MODAL */}
      {newOpen && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setNewOpen(false);
          }}
        >
          <form
            onSubmit={handleCreateInquiry}
            className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">New Inquiry</h3>
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Client Name *
                </label>
                <input
                  required
                  value={nf.clientName}
                  onChange={(e) => setNf({ ...nf, clientName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-violet-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Contact Number * (10 digits)
                </label>
                <input
                  required
                  inputMode="numeric"
                  maxLength={13}
                  value={nf.contactNumber}
                  onChange={(e) =>
                    setNf({ ...nf, contactNumber: e.target.value.replace(/\D/g, '') })
                  }
                  placeholder="10-digit mobile number"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-violet-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={nf.email}
                  onChange={(e) => setNf({ ...nf, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-violet-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Lead Source
                </label>
                <select
                  value={nf.leadSource}
                  onChange={(e) => setNf({ ...nf, leadSource: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-violet-600"
                >
                  <option value="">-- Select --</option>
                  {leadSources.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Submitter
                </label>
                <select
                  disabled={!session.isAdmin && session.sales}
                  value={nf.submitter}
                  onChange={(e) => setNf({ ...nf, submitter: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-violet-600 disabled:bg-slate-100"
                >
                  <option value="">-- Select --</option>
                  {!submitterOptions.includes(session.name) && (
                    <option value={session.name}>{session.name}</option>
                  )}
                  {submitterOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100">
              <h4 className="text-xs font-bold text-slate-800 mb-3">
                Point of Contact (optional)
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    POC Name
                  </label>
                  <input
                    value={nf.pocName}
                    onChange={(e) => setNf({ ...nf, pocName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-violet-600"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    POC Contact (10 digits)
                  </label>
                  <input
                    inputMode="numeric"
                    maxLength={13}
                    value={nf.pocNumber}
                    onChange={(e) =>
                      setNf({ ...nf, pocNumber: e.target.value.replace(/\D/g, '') })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-violet-600"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Inquiry'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT INQUIRY MODAL */}
      {editItem && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setEditItem(null);
          }}
        >
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                Update Inquiry #{editItem.sNo}
              </h3>
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Client Name *
                </label>
                <input
                  required
                  value={ef.clientName}
                  onChange={(e) => setEf({ ...ef, clientName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-violet-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Contact Number *
                </label>
                <input
                  required
                  inputMode="numeric"
                  value={ef.contactNumber}
                  onChange={(e) =>
                    setEf({ ...ef, contactNumber: e.target.value.replace(/\D/g, '') })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-violet-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={ef.email}
                  onChange={(e) => setEf({ ...ef, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-violet-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Lead Source
                </label>
                <select
                  value={ef.leadSource}
                  onChange={(e) => setEf({ ...ef, leadSource: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">-- Select --</option>
                  {leadSources.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Submitter
                </label>
                <select
                  value={ef.submitter}
                  onChange={(e) => setEf({ ...ef, submitter: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">-- Select --</option>
                  {submitterOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Status
                </label>
                <select
                  value={ef.status}
                  onChange={(e) => setEf({ ...ef, status: e.target.value as InquiryStatus })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Not set</option>
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  POC Name
                </label>
                <input
                  value={ef.pocName}
                  onChange={(e) => setEf({ ...ef, pocName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  POC Contact
                </label>
                <input
                  inputMode="numeric"
                  value={ef.pocNumber}
                  onChange={(e) =>
                    setEf({ ...ef, pocNumber: e.target.value.replace(/\D/g, '') })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                />
              </div>
            </div>

            {ef.status === 'Lost' && (
              <div className="mt-4 px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                Status is <b>Lost</b> — workflow ends here.
              </div>
            )}

            {ef.status === 'Won' && (
              <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Project Handler
                  </label>
                  <select
                    value={ef.boqSharedDesign}
                    onChange={(e) => setEf({ ...ef, boqSharedDesign: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">-- Select --</option>
                    {designerOptions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Project Code
                  </label>
                  <input
                    readOnly
                    value={editItem.projectCode || 'Auto-assigned on save'}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 font-mono text-slate-600"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    BOQ File URL
                  </label>
                  <input
                    type="url"
                    value={ef.boqAttachmentUrl}
                    onChange={(e) => setEf({ ...ef, boqAttachmentUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    PI File URL
                  </label>
                  <input
                    type="url"
                    value={ef.piAttachmentUrl}
                    onChange={(e) => setEf({ ...ef, piAttachmentUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 mt-6">
              <div>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => handleDeleteInquiry(editItem)}
                    className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Delete Inquiry
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditItem(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Updating...' : 'Update Inquiry'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* QUICK BOQ / PI LINK MODAL */}
      <LinkAttachmentModal
        open={!!attachTarget}
        title={
          attachTarget?.kind === 'boq'
            ? `BOQ File — ${attachTarget.inquiry.clientName}`
            : `PI File — ${attachTarget?.inquiry.clientName || ''}`
        }
        initialName={
          attachTarget?.kind === 'boq'
            ? attachTarget.inquiry.boqAttachmentName
            : attachTarget?.inquiry.piAttachmentName
        }
        initialUrl={
          attachTarget?.kind === 'boq'
            ? attachTarget.inquiry.boqAttachmentUrl
            : attachTarget?.inquiry.piAttachmentUrl
        }
        onClose={() => setAttachTarget(null)}
        onSave={async ({ name, url }) => {
          if (!attachTarget) return;
          const patch =
            attachTarget.kind === 'boq'
              ? { boqAttachmentUrl: url, boqAttachmentName: name }
              : { piAttachmentUrl: url, piAttachmentName: name };
          await updateInquiry(attachTarget.inquiry, patch);
          notify(`${attachTarget.kind === 'boq' ? 'BOQ' : 'PI'} link saved`);
        }}
      />
    </div>
  );
}
