import {
  ArrowLeft,
  BarChart3,
  LayoutGrid,
  LogOut,
  PenTool,
  Users,
} from 'lucide-react';
import { ActiveSession, PortalTab } from '../types';

export function PortalHeader({
  companyName,
  session,
  allowedTabs,
  activeTab,
  onSelectTab,
  onExitViewAs,
  onLogout,
}: {
  companyName: string;
  session: ActiveSession;
  allowedTabs: PortalTab[];
  activeTab: PortalTab;
  onSelectTab: (tab: PortalTab) => void;
  onExitViewAs: () => void;
  onLogout: () => void;
}) {
  const dateStr = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const roleSummary = session.viewingAs
    ? `Viewing as ${session.viewingAs.name}`
    : session.isSuperAdmin
    ? 'Admin'
    : [
        session.sales ? 'Sales' : '',
        session.designer ? 'Designer' : '',
        session.drafting ? 'Drafting' : '',
        session.fullAccess ? 'Full Access' : '',
      ]
        .filter(Boolean)
        .join(' / ') || 'Member';

  const avatarInitial = (
    (session.viewingAs?.name || session.name || 'U').trim().charAt(0) || 'U'
  ).toUpperCase();

  const tabMeta: Record<PortalTab, { label: string; icon: React.ReactNode }> = {
    sales: { label: 'Sales Team', icon: <BarChart3 className="w-4 h-4 shrink-0" /> },
    designer: { label: 'Designer', icon: <PenTool className="w-4 h-4 shrink-0" /> },
    drafting: { label: 'Drafting Team', icon: <LayoutGrid className="w-4 h-4 shrink-0" /> },
    users: { label: 'Users & Settings', icon: <Users className="w-4 h-4 shrink-0" /> },
  };

  return (
    <div className="shrink-0">
      <header className="corp-header-bg text-white px-5 h-[58px] flex items-center justify-between gap-4 shadow-md">
        <div className="flex items-center gap-3 min-w-0 shrink-0">
          <div
            className="w-9 h-9 rounded-full bg-white text-violet-900 flex items-center justify-center text-sm font-bold shadow shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            OD
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-bold leading-tight whitespace-nowrap truncate">
              {companyName}
            </div>
            <div className="text-[10px] tracking-wider uppercase text-violet-200 whitespace-nowrap hidden sm:block">
              Inquiry to Production · Sales · Designer · Drafting
            </div>
          </div>
        </div>

        <div className="hidden xl:flex items-center gap-1.5 text-[11px] font-semibold">
          {['Inquiry', 'Design', 'Drafting', 'Production'].map((step, i) => (
            <div key={step} className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 bg-white/10 border border-white/20 rounded-full pl-1 pr-2.5 py-0.5 whitespace-nowrap">
                <span className="w-[18px] h-[18px] rounded-full bg-white text-violet-900 text-[10px] font-bold inline-flex items-center justify-center">
                  {i + 1}
                </span>
                {step}
              </span>
              {i < 3 && <span className="text-violet-300 text-[10px]" aria-hidden="true">▸</span>}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {session.viewingAs && (
            <button
              type="button"
              onClick={onExitViewAs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-900 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Admin
            </button>
          )}
          <span className="hidden md:inline-block text-[11px] font-medium text-indigo-100 bg-white/10 border border-white/15 px-3 py-1 rounded-full whitespace-nowrap">
            {dateStr}
          </span>
          <div className="flex items-center gap-2 bg-white/15 border border-white/20 rounded-full pl-1 pr-3 py-0.5">
            <span className="w-6 h-6 rounded-full bg-gradient-to-br from-violet-300 to-fuchsia-400 text-slate-950 text-[11px] font-bold flex items-center justify-center shrink-0">
              {avatarInitial}
            </span>
            <span className="text-[11px] font-semibold whitespace-nowrap max-w-[160px] truncate">
              {session.name} · {roleSummary}
            </span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
        </div>
      </header>

      <nav className="bg-white border-b border-slate-200 px-4 flex items-center gap-1 overflow-x-auto">
        {allowedTabs.map((tab) => {
          const active = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => onSelectTab(tab)}
              className={`flex items-center gap-2 px-4 py-2.5 text-[13px] font-semibold whitespace-nowrap shrink-0 border-b-[3px] transition-colors cursor-pointer ${
                active
                  ? 'border-violet-700 text-violet-900 bg-violet-50/60'
                  : 'border-transparent text-slate-600 hover:text-violet-800 hover:bg-slate-50'
              }`}
            >
              {tabMeta[tab].icon}
              <span>{tabMeta[tab].label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
