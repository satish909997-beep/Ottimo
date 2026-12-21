import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  DatabaseBackup,
  Eye,
  FileSpreadsheet,
  KeyRound,
  Plus,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AppSettings, PortalUser } from '../types';
import {
  createPortalUser,
  deletePortalUser,
  importDesignItemsFromRows,
  importInquiriesFromRows,
  resetPortalUserPassword,
  restorePreviousDataFromFirestore,
  updateAppSettings,
  updatePortalUser,
} from '../lib/firestoreService';
import { parseErrorMessage, parseSpreadsheetFile } from '../lib/helpers';
import { ConfirmState } from './ConfirmModal';

type AccessFilter =
  | ''
  | 'sales'
  | 'designer'
  | 'drafting'
  | 'fullAccess'
  | 'draftAdmin'
  | 'canDeleteInquiries'
  | 'active'
  | 'disabled';

function generateUserPassword(userId: string): string {
  const prefix = (userId || 'User').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'User';
  const rand = new Uint16Array(1);
  crypto.getRandomValues(rand);
  const num = 1000 + (rand[0] % 9000);
  return `${prefix}@${num}`;
}

export function UsersSettingsTab({
  portalUsers,
  settings,
  notify,
  askConfirm,
  onViewAs,
}: {
  portalUsers: PortalUser[];
  settings: AppSettings;
  notify: (msg: string, isError?: boolean) => void;
  askConfirm: (state: Omit<ConfirmState, 'open'>) => void;
  onViewAs: (user: PortalUser) => void;
  currentAdminName: string;
}) {
  const [subTab, setSubTab] = useState<'users' | 'settings'>('users');
  const [search, setSearch] = useState('');
  const [accessFilter, setAccessFilter] = useState<AccessFilter>('');

  // Add User modal (matching original GAS format)
  const [addOpen, setAddOpen] = useState(false);
  const [newUserId, setNewUserId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newSales, setNewSales] = useState(false);
  const [newDesigner, setNewDesigner] = useState(false);
  const [newDrafting, setNewDrafting] = useState(false);
  const [newFull, setNewFull] = useState(false);
  const [newDraftAdmin, setNewDraftAdmin] = useState(false);
  const [newCanDelete, setNewCanDelete] = useState(false);
  const [savingAdd, setSavingAdd] = useState(false);

  // Reset Password modal
  const [resetTarget, setResetTarget] = useState<PortalUser | null>(null);
  const [resetPw, setResetPw] = useState('');
  const [savingReset, setSavingReset] = useState(false);

  // One-time credential display after Create or Reset
  const [createdCreds, setCreatedCreds] = useState<{
    title: string;
    userId: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Control & Migration state
  const [companyName, setCompanyName] = useState(settings.companyName);
  useEffect(() => {
    setCompanyName(settings.companyName);
  }, [settings.companyName]);
  const [newLeadSource, setNewLeadSource] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [importingSales, setImportingSales] = useState(false);
  const [importingDesign, setImportingDesign] = useState(false);
  const [restoringPrev, setRestoringPrev] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState('');
  const [importSalesMsg, setImportSalesMsg] = useState('');
  const [importDesignMsg, setImportDesignMsg] = useState('');
  const importSalesRef = useRef<HTMLInputElement>(null);
  const importDesignRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => {
    const c = {
      all: portalUsers.length,
      sales: 0,
      designer: 0,
      drafting: 0,
      fullAccess: 0,
      draftAdmin: 0,
      canDeleteInquiries: 0,
      active: 0,
      disabled: 0,
    };
    portalUsers.forEach((u) => {
      if (u.sales) c.sales++;
      if (u.designer) c.designer++;
      if (u.drafting) c.drafting++;
      if (u.fullAccess) c.fullAccess++;
      if (u.draftAdmin) c.draftAdmin++;
      if (u.canDeleteInquiries) c.canDeleteInquiries++;
      if (u.disabled) c.disabled++;
      else c.active++;
    });
    return c;
  }, [portalUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...portalUsers]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((u) => {
        if (q && !u.name.toLowerCase().includes(q)) return false;
        if (accessFilter === 'active') return !u.disabled;
        if (accessFilter === 'disabled') return u.disabled;
        if (accessFilter && !u[accessFilter]) return false;
        return true;
      });
  }, [portalUsers, search, accessFilter]);

  async function toggleFlag(
    user: PortalUser,
    key: 'sales' | 'designer' | 'drafting' | 'fullAccess' | 'draftAdmin' | 'canDeleteInquiries' | 'disabled',
    val: boolean
  ) {
    try {
      await updatePortalUser(user.id, { [key]: val });
      notify(`Updated ${user.name}.`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    const cleanId = newUserId.trim();
    if (!cleanId) {
      notify('User ID is required.', true);
      return;
    }
    if (newPassword.length < 4) {
      notify('Password must be at least 4 characters.', true);
      return;
    }
    setSavingAdd(true);
    try {
      await createPortalUser({
        name: cleanId,
        password: newPassword,
        sales: newSales,
        designer: newDesigner,
        drafting: newDrafting,
        fullAccess: newFull,
        draftAdmin: newDrafting && newDraftAdmin,
        canDeleteInquiries: newCanDelete,
      });
      const savedPw = newPassword;
      setAddOpen(false);
      setNewUserId('');
      setNewPassword('');
      setNewSales(false);
      setNewDesigner(false);
      setNewDrafting(false);
      setNewFull(false);
      setNewDraftAdmin(false);
      setNewCanDelete(false);
      setCopiedCreds(false);
      setCreatedCreds({
        title: 'User Created — Save Credentials',
        userId: cleanId,
        password: savedPw,
      });
      notify(`Created user ${cleanId}.`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSavingAdd(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPw.length < 4) {
      notify('Password must be at least 4 characters.', true);
      return;
    }
    setSavingReset(true);
    try {
      await resetPortalUserPassword(resetTarget.id, resetPw);
      const savedName = resetTarget.name;
      const savedPw = resetPw;
      setResetTarget(null);
      setResetPw('');
      setCopiedCreds(false);
      setCreatedCreds({
        title: 'Password Reset — Save Credentials',
        userId: savedName,
        password: savedPw,
      });
      notify(`Password reset for ${savedName}.`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSavingReset(false);
    }
  }

  async function handleCopyCreds() {
    if (!createdCreds) return;
    const text = `User ID: ${createdCreds.userId}\nPassword: ${createdCreds.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      notify('Credentials copied.');
    } catch {
      notify('Select and copy manually.', true);
    }
  }

  async function handleSaveCompanyName() {
    if (!companyName.trim()) return;
    setSavingSettings(true);
    try {
      await updateAppSettings({ companyName: companyName.trim() });
      notify('Company name saved.');
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleAddLeadSource(e: React.FormEvent) {
    e.preventDefault();
    const val = newLeadSource.trim();
    if (!val) return;
    if (settings.leadSources.some((s) => s.toLowerCase() === val.toLowerCase())) {
      notify('Lead source already exists.', true);
      return;
    }
    setSavingSettings(true);
    try {
      await updateAppSettings({ leadSources: [...settings.leadSources, val] });
      setNewLeadSource('');
      notify(`Added lead source "${val}".`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleRemoveLeadSource(src: string) {
    setSavingSettings(true);
    try {
      await updateAppSettings({
        leadSources: settings.leadSources.filter((s) => s !== src),
      });
      notify(`Removed "${src}".`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleImportSales(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setImportingSales(true);
    setImportSalesMsg('');
    try {
      const rows = await parseSpreadsheetFile(file);
      if (!rows.length) {
        notify('Spreadsheet is empty.', true);
        return;
      }
      const imported = await importInquiriesFromRows(rows);
      setImportSalesMsg(`Imported ${imported} inquiry row(s) out of ${rows.length} found.`);
      notify(`Imported ${imported} inquiries.`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setImportingSales(false);
    }
  }

  async function handleImportDesign(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setImportingDesign(true);
    setImportDesignMsg('');
    try {
      const rows = await parseSpreadsheetFile(file);
      if (!rows.length) {
        notify('Spreadsheet is empty.', true);
        return;
      }
      const imported = await importDesignItemsFromRows(rows);
      setImportDesignMsg(`Imported ${imported} design item(s) out of ${rows.length} found.`);
      notify(`Imported ${imported} design items.`);
    } catch (err) {
      notify(parseErrorMessage(err), true);
    } finally {
      setImportingDesign(false);
    }
  }

  async function handleRestorePreviousVersion() {
    setRestoringPrev(true);
    setRestoreMsg('');
    try {
      const res = await restorePreviousDataFromFirestore();
      const total = res.inquiriesAdded + res.designItemsAdded;
      setRestoreMsg(
        total > 0
          ? `Restored ${res.inquiriesAdded} inquiry/project(s), ${res.designItemsAdded} design item(s), and ${res.feedbackLogsAdded} log(s).`
          : 'All records from the previous version are already synced here.'
      );
      notify(
        total > 0
          ? `Restored ${res.inquiriesAdded} project(s) and ${res.designItemsAdded} item(s).`
          : 'No new records found to restore.'
      );
    } catch (err) {
      const msg = parseErrorMessage(err);
      if (!msg.includes('popup-closed-by-user')) {
        notify(msg, true);
      }
    } finally {
      setRestoringPrev(false);
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 p-3.5 overflow-hidden bg-slate-50">
      {/* Top Bar */}
      <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs shrink-0">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="inline-flex bg-slate-100 rounded-lg p-1">
            <button
              type="button"
              onClick={() => setSubTab('users')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                subTab === 'users' ? 'bg-violet-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              User Management
            </button>
            <button
              type="button"
              onClick={() => setSubTab('settings')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                subTab === 'settings' ? 'bg-violet-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Control & Migration
            </button>
          </div>
          <p className="text-xs text-slate-500 hidden md:block">
            {subTab === 'users'
              ? 'Create users, reset passwords and choose which section each user can open. Disable or Delete blocks login immediately.'
              : 'Manage company name, lead sources, and import existing Google Sheet records.'}
          </p>
        </div>

        {subTab === 'users' && (
          <button
            type="button"
            onClick={() => {
              setNewUserId('');
              setNewPassword('');
              setNewSales(false);
              setNewDesigner(false);
              setNewDrafting(false);
              setNewFull(false);
              setNewDraftAdmin(false);
              setNewCanDelete(false);
              setAddOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add User
          </button>
        )}
      </div>

      {subTab === 'users' ? (
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          {/* Filters */}
          <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-end gap-3 shadow-xs shrink-0">
            <label className="flex flex-col gap-0.5 min-w-[200px] flex-1 max-w-[280px]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                Search
                <span className="bg-violet-50 text-violet-700 px-1.5 py-0.5 rounded font-mono tabular-nums">
                  {filteredUsers.length}
                </span>
              </span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="User ID"
                className="h-8 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Access
              </span>
              <select
                value={accessFilter}
                onChange={(e) => setAccessFilter(e.target.value as AccessFilter)}
                className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">All Users ({counts.all})</option>
                <option value="sales">Sales ({counts.sales})</option>
                <option value="designer">Designer ({counts.designer})</option>
                <option value="drafting">Drafting ({counts.drafting})</option>
                <option value="fullAccess">Full Access ({counts.fullAccess})</option>
                <option value="draftAdmin">Drafting Admin ({counts.draftAdmin})</option>
                <option value="canDeleteInquiries">Can Delete ({counts.canDeleteInquiries})</option>
                <option value="active">Active ({counts.active})</option>
                <option value="disabled">Disabled ({counts.disabled})</option>
              </select>
            </label>

            <button
              type="button"
              onClick={() => {
                setSearch('');
                setAccessFilter('');
              }}
              className="h-8 px-3 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              Clear
            </button>
          </div>

          {/* 6 KPI cards matching original layout */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 shrink-0">
            {[
              { label: 'Total Users', value: counts.all + 1, color: 'text-indigo-700' },
              { label: 'Sales', value: counts.sales, color: 'text-blue-700' },
              { label: 'Designers', value: counts.designer, color: 'text-emerald-700' },
              { label: 'Drafting', value: counts.drafting, color: 'text-violet-700' },
              { label: 'Full Access', value: counts.fullAccess + 1, color: 'text-indigo-700' },
              { label: 'Disabled', value: counts.disabled, color: 'text-slate-600' },
            ].map((k) => (
              <div
                key={k.label}
                className="bg-white rounded-xl border border-slate-200 px-3 py-3 text-center shadow-xs"
              >
                <div className={`text-2xl font-bold tabular-nums ${k.color}`}>{k.value}</div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mt-0.5">
                  {k.label}
                </div>
              </div>
            ))}
          </div>

          {/* RBAC Matrix Table */}
          <div className="flex-1 min-h-0 bg-white rounded-xl border border-slate-200 shadow-xs overflow-auto data-scroll">
            <table className="w-full min-w-[920px] border-collapse text-xs">
              <thead className="bg-slate-100 sticky top-0 z-10 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-600 w-10">#</th>
                  <th className="px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-600">User ID</th>
                  <th className="px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-600">Password</th>
                  <th className="px-2 py-2.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-600">Sales</th>
                  <th className="px-2 py-2.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-600">Designer</th>
                  <th className="px-2 py-2.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-600">Drafting</th>
                  <th className="px-2 py-2.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-600">Full Access</th>
                  <th className="px-2 py-2.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-600">Drafting Admin</th>
                  <th className="px-2 py-2.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-600">Can Delete</th>
                  <th className="px-3 py-2.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-600">Status</th>
                  <th className="px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {/* Admin pinned row */}
                <tr className="bg-violet-50/40">
                  <td className="px-3 py-2.5 text-violet-700">
                    <Star className="w-3.5 h-3.5 fill-violet-700" />
                  </td>
                  <td className="px-3 py-2.5 font-bold text-slate-900">
                    Admin <span className="text-slate-400 font-medium">(you)</span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-400">—</td>
                  {Array.from({ length: 6 }).map((_, i) => (
                    <td key={i} className="px-2 py-2.5 text-center">
                      <input type="checkbox" checked disabled className="accent-slate-400" />
                    </td>
                  ))}
                  <td className="px-3 py-2.5 text-center">
                    <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                      Full Access
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-400">—</td>
                </tr>

                {filteredUsers.map((u, idx) => (
                  <tr key={u.id} className={u.disabled ? 'bg-slate-50 opacity-70' : 'hover:bg-slate-50'}>
                    <td className="px-3 py-2 font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                    <td className="px-3 py-2 font-bold text-slate-900">{u.name}</td>
                    <td className="px-3 py-2">
                      <span className="font-mono tracking-widest text-slate-500 text-xs">
                        {u.hasPassword ? '••••••••' : 'Not set'}
                      </span>
                    </td>
                    {(['sales', 'designer', 'drafting', 'fullAccess', 'draftAdmin', 'canDeleteInquiries'] as const).map(
                      (flag) => {
                        const disabledBox = flag === 'draftAdmin' && !u.drafting;
                        return (
                          <td key={flag} className="px-2 py-2 text-center">
                            <input
                              type="checkbox"
                              checked={Boolean(u[flag])}
                              disabled={disabledBox}
                              onChange={(e) => toggleFlag(u, flag, e.target.checked)}
                              className="w-4 h-4 accent-blue-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                            />
                          </td>
                        );
                      }
                    )}
                    <td className="px-3 py-2 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          u.disabled
                            ? 'bg-red-100 text-red-700'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {u.disabled ? 'Disabled' : 'Active'}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onViewAs(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-violet-700 hover:bg-violet-800 text-white text-[11px] font-semibold cursor-pointer"
                          title={`Preview portal as ${u.name}`}
                        >
                          <Eye className="w-3 h-3" />
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(u);
                            setResetPw(generateUserPassword(u.name));
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-600 hover:bg-slate-700 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3" />
                          Reset PW
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleFlag(u, 'disabled', !u.disabled)}
                          className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                            u.disabled
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'bg-amber-500 hover:bg-amber-600 text-white'
                          }`}
                        >
                          {u.disabled ? 'Enable' : 'Disable'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            askConfirm({
                              title: `Delete ${u.name}?`,
                              message: `Remove "${u.name}" from portal users? They will immediately lose login access.`,
                              confirmText: 'Delete',
                              onConfirm: async () => {
                                try {
                                  await deletePortalUser(u.id);
                                  notify(`Deleted user ${u.name}.`);
                                } catch (err) {
                                  notify(parseErrorMessage(err), true);
                                }
                              },
                            })
                          }
                          className="px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {!filteredUsers.length && (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-slate-500">
                      No users added yet. Click &ldquo;+ Add User&rdquo; to create team accounts.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* CONTROL & MIGRATION */
        <div className="flex-1 min-h-0 overflow-auto space-y-4 pr-0.5">
          <div className="bg-violet-50 rounded-xl border border-violet-200 p-5 shadow-xs space-y-3 max-w-2xl">
            <div className="flex items-center gap-2">
              <DatabaseBackup className="w-4 h-4 text-violet-700" />
              <h3 className="text-sm font-bold text-slate-900">
                Restore Data from Previous Version
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Projects added before switching to User ID + Password login are still saved in the previous cloud database. Click below once and confirm with your Admin Google account to copy all projects, design items, and logs into this version. Normal team logins continue using User ID + Password.
            </p>
            <button
              type="button"
              disabled={restoringPrev}
              onClick={handleRestorePreviousVersion}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <DatabaseBackup className="w-3.5 h-3.5" />
              {restoringPrev ? 'Restoring…' : 'Restore Previous Projects'}
            </button>
            {restoreMsg && (
              <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                {restoreMsg}
              </p>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3 max-w-2xl">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-violet-700" />
              <h3 className="text-sm font-bold text-slate-900">Company Identity</h3>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="flex-1 h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-violet-600"
              />
              <button
                type="button"
                disabled={savingSettings}
                onClick={handleSaveCompanyName}
                className="px-4 py-2 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Save Name
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3 max-w-2xl">
            <h3 className="text-sm font-bold text-slate-900">
              Lead Sources ({settings.leadSources.length})
            </h3>
            <p className="text-xs text-slate-500">
              Replaces the Google Sheet Control tab. Changes sync to the Sales form immediately.
            </p>
            <form onSubmit={handleAddLeadSource} className="flex gap-2">
              <input
                type="text"
                value={newLeadSource}
                onChange={(e) => setNewLeadSource(e.target.value)}
                placeholder="Add new lead source (e.g. LinkedIn)"
                className="flex-1 h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-violet-600"
              />
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </form>
            <div className="flex flex-wrap gap-2 pt-1">
              {settings.leadSources.map((src) => (
                <span
                  key={src}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-medium text-slate-800"
                >
                  {src}
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => handleRemoveLeadSource(src)}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label={`Remove ${src}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4 max-w-2xl">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Migrate Previous Data from Google Sheet (.xlsx / .csv)
              </h3>
            </div>

            <div className="space-y-2 pb-3 border-b border-slate-100">
              <p className="text-xs font-semibold text-slate-800">1. Sales Inquiries (MASTER sheet)</p>
              <p className="text-xs text-slate-500">
                Upload your exported <span className="font-mono">MASTER</span> sheet with columns like{' '}
                <span className="font-mono">CLIENT NAME</span>, <span className="font-mono">CONTACT NUMBER</span>,{' '}
                <span className="font-mono">EMAIL</span>, <span className="font-mono">Status</span>,{' '}
                <span className="font-mono">Project CODE</span>, and <span className="font-mono">Submitter</span>.
              </p>
              <button
                type="button"
                disabled={importingSales}
                onClick={() => importSalesRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {importingSales ? 'Importing…' : 'Upload MASTER Sheet (.xlsx / .csv)'}
              </button>
              <input
                ref={importSalesRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportSales}
                className="hidden"
              />
              {importSalesMsg && (
                <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  {importSalesMsg}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-800">2. Designer & Drafting Items (Desiner sheet)</p>
              <p className="text-xs text-slate-500">
                Upload your exported <span className="font-mono">Desiner</span> sheet with columns like{' '}
                <span className="font-mono">Project Code</span>, <span className="font-mono">Client</span>,{' '}
                <span className="font-mono">Area</span>, <span className="font-mono">Item</span>,{' '}
                <span className="font-mono">Qty</span>, <span className="font-mono">Assign To</span>, and{' '}
                <span className="font-mono">Drawing Status</span>.
              </p>
              <button
                type="button"
                disabled={importingDesign}
                onClick={() => importDesignRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {importingDesign ? 'Importing…' : 'Upload Design Items Sheet (.xlsx / .csv)'}
              </button>
              <input
                ref={importDesignRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportDesign}
                className="hidden"
              />
              {importDesignMsg && (
                <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  {importDesignMsg}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add User Modal — Exact GAS format */}
      {addOpen && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingAdd) setAddOpen(false);
          }}
        >
          <form
            onSubmit={handleCreateUser}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl p-6 space-y-5"
          >
            <h3 className="text-lg font-bold text-slate-900">Add User</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  User ID *
                </span>
                <input
                  type="text"
                  required
                  value={newUserId}
                  onChange={(e) => setNewUserId(e.target.value)}
                  placeholder="Tannu"
                  className="h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </label>

              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Password *
                </span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Tannu@2620"
                    className="flex-1 min-w-0 h-10 px-3 text-sm border border-blue-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                  <button
                    type="button"
                    onClick={() => setNewPassword(generateUserPassword(newUserId))}
                    className="h-10 px-3.5 rounded-lg bg-slate-600 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    Generate
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <span className="w-1 h-4 rounded-full bg-violet-700 inline-block" />
                Access
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-sm text-slate-800">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newSales}
                    onChange={(e) => setNewSales(e.target.checked)}
                    className="w-4 h-4 accent-blue-600 cursor-pointer"
                  />
                  <span>Sales (Submitter)</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newDesigner}
                    onChange={(e) => setNewDesigner(e.target.checked)}
                    className="w-4 h-4 accent-blue-600 cursor-pointer"
                  />
                  <span>Designer</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newDrafting}
                    onChange={(e) => {
                      setNewDrafting(e.target.checked);
                      if (!e.target.checked) setNewDraftAdmin(false);
                    }}
                    className="w-4 h-4 accent-blue-600 cursor-pointer"
                  />
                  <span>Drafting (Assign To)</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newFull}
                    onChange={(e) => setNewFull(e.target.checked)}
                    className="accent-blue-600 cursor-pointer"
                  />
                  <span>Full Access</span>
                </label>
                <label className={`inline-flex items-center gap-1.5 ${newDrafting ? 'cursor-pointer' : 'opacity-40 cursor-not-allowed'}`}>
                  <input
                    type="checkbox"
                    disabled={!newDrafting}
                    checked={newDraftAdmin}
                    onChange={(e) => setNewDraftAdmin(e.target.checked)}
                    className="accent-blue-600 cursor-pointer"
                  />
                  <span>Drafting Admin</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newCanDelete}
                    onChange={(e) => setNewCanDelete(e.target.checked)}
                    className="accent-blue-600 cursor-pointer"
                  />
                  <span>Can Delete Inquiries</span>
                </label>
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={savingAdd}
                className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {savingAdd ? 'Creating…' : 'Create User'}
              </button>
              <button
                type="button"
                disabled={savingAdd}
                onClick={() => setAddOpen(false)}
                className="px-5 py-2.5 rounded-lg bg-slate-600 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-[135] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingReset) setResetTarget(null);
          }}
        >
          <form
            onSubmit={handleResetPassword}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">
              Reset Password — {resetTarget.name}
            </h3>
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                New Password *
              </span>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={resetPw}
                  onChange={(e) => setResetPw(e.target.value)}
                  className="flex-1 h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setResetPw(generateUserPassword(resetTarget.name))}
                  className="h-10 px-3 rounded-lg bg-slate-600 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Generate
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Saving immediately signs out this user from any active session.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={savingReset}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {savingReset ? 'Updating…' : 'Update Password'}
              </button>
              <button
                type="button"
                disabled={savingReset}
                onClick={() => setResetTarget(null)}
                className="px-4 py-2 rounded-lg bg-slate-600 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* One-time Credentials Copy Modal */}
      {createdCreds && (
        <div
          className="fixed inset-0 z-[145] bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setCreatedCreds(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-slate-900">{createdCreds.title}</h3>
            <p className="text-xs text-slate-500">
              For security, passwords are stored encrypted and cannot be viewed again after closing this box.
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">User ID:</span>
                <span className="font-mono font-bold text-slate-900">{createdCreds.userId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Password:</span>
                <span className="font-mono font-bold text-blue-700">{createdCreds.password}</span>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCopyCreds}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCreds ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => setCreatedCreds(null)}
                className="flex-1 py-2 rounded-lg bg-slate-600 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
