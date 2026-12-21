/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActiveSession,
  AppSettings,
  DesignItem,
  Inquiry,
  PortalTab,
  PortalUser,
} from './types';
import { apiFetch, setAuthToken, setUnauthorizedHandler } from './lib/apiClient';
import {
  DEFAULT_SETTINGS,
  fetchBootstrap,
  setDataRefreshListener,
} from './lib/firestoreService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { PortalHeader } from './components/PortalHeader';
import { SalesTab } from './components/SalesTab';
import { DesignerTab } from './components/DesignerTab';
import { DraftingTab } from './components/DraftingTab';
import { UsersSettingsTab } from './components/UsersSettingsTab';
import { ToastBanner, ToastItem } from './components/Toast';
import { ConfirmModal, ConfirmState } from './components/ConfirmModal';
import { JobCardModal } from './components/JobCardModal';

function computeAllowedTabs(session: ActiveSession): PortalTab[] {
  if (!session.authorized || session.disabled) return [];
  const tabs: PortalTab[] = [];
  if (session.isSuperAdmin || session.fullAccess) {
    tabs.push('sales', 'designer', 'drafting');
    if (session.isSuperAdmin) tabs.push('users');
    return tabs;
  }
  if (session.sales) tabs.push('sales');
  if (session.designer) tabs.push('designer');
  if (session.drafting) tabs.push('drafting');
  return tabs;
}

function buildEffectiveSession(
  base: ActiveSession,
  viewingAs: PortalUser | null
): ActiveSession {
  if (!viewingAs || !base.isSuperAdmin) return base;
  return {
    uid: base.uid,
    email: '',
    name: viewingAs.name,
    isSuperAdmin: false,
    isAdmin: viewingAs.fullAccess,
    fullAccess: viewingAs.fullAccess,
    sales: viewingAs.sales,
    designer: viewingAs.designer,
    drafting: viewingAs.drafting,
    draftAdmin: viewingAs.draftAdmin,
    canDeleteInquiries: viewingAs.canDeleteInquiries,
    viewingAs,
    authorized:
      !viewingAs.disabled &&
      (viewingAs.sales || viewingAs.designer || viewingAs.drafting || viewingAs.fullAccess),
    disabled: viewingAs.disabled,
  };
}

function PortalApp() {
  const [bootReady, setBootReady] = useState(false);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [baseSession, setBaseSession] = useState<ActiveSession | null>(null);
  const [viewingAs, setViewingAs] = useState<PortalUser | null>(null);
  const [activeTab, setActiveTab] = useState<PortalTab>('sales');

  // Portal data loaded from Express /api/bootstrap
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [portalUsers, setPortalUsers] = useState<PortalUser[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [designItems, setDesignItems] = useState<DesignItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  // UI overlays
  const [toast, setToast] = useState<ToastItem | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [jobCardItem, setJobCardItem] = useState<DesignItem | null>(null);

  const notify = useCallback((message: string, isError = false) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), message, isError });
    toastTimerRef.current = window.setTimeout(() => setToast(null), isError ? 5200 : 3200);
  }, []);

  const askConfirm = useCallback((state: Omit<ConfirmState, 'open'>) => {
    setConfirmState({ ...state, open: true });
  }, []);

  // Load auth status on boot (no Google Sign-In)
  useEffect(() => {
    apiFetch<{ companyName: string; needsAdminSetup: boolean }>('/api/auth/status')
      .then((res) => {
        if (res.companyName) {
          setSettings((prev) => ({ ...prev, companyName: res.companyName }));
        }
        setNeedsAdminSetup(Boolean(res.needsAdminSetup));
      })
      .catch(() => {
        // Fallback silently; login screen handles retries
      })
      .finally(() => setBootReady(true));
  }, []);

  // Handle server 401 by returning smoothly to login screen
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setBaseSession(null);
      setViewingAs(null);
      setPortalUsers([]);
      setInquiries([]);
      setDesignItems([]);
      notify('Session expired. Please sign in again.', true);
    });
    return () => setUnauthorizedHandler(null);
  }, [notify]);

  const loadData = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoadingData(true);
    try {
      const data = await fetchBootstrap();
      setSettings(data.settings);
      setPortalUsers(data.portalUsers);
      setInquiries(data.inquiries);
      setDesignItems(data.designItems);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load portal data.', true);
    } finally {
      if (showSpinner) setLoadingData(false);
    }
  }, [notify]);

  // Register global mutation refresh listener + lightweight background sync
  useEffect(() => {
    if (!baseSession) {
      setDataRefreshListener(null);
      return;
    }
    loadData(true);
    setDataRefreshListener(() => {
      loadData(false);
    });
    const timer = window.setInterval(() => {
      loadData(false);
    }, 20000);
    return () => {
      setDataRefreshListener(null);
      window.clearInterval(timer);
    };
  }, [baseSession, loadData]);

  const effectiveSession = useMemo(() => {
    if (!baseSession) return null;
    return buildEffectiveSession(baseSession, viewingAs);
  }, [baseSession, viewingAs]);

  const allowedTabs = useMemo(
    () => (effectiveSession ? computeAllowedTabs(effectiveSession) : []),
    [effectiveSession]
  );

  useEffect(() => {
    if (allowedTabs.length > 0 && !allowedTabs.includes(activeTab)) {
      setActiveTab(allowedTabs[0]);
    }
  }, [allowedTabs, activeTab]);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    }
    setAuthToken(null);
    setViewingAs(null);
    setBaseSession(null);
    setPortalUsers([]);
    setInquiries([]);
    setDesignItems([]);
  }

  function handleViewAs(user: PortalUser) {
    if (user.disabled) {
      notify(`${user.name} is disabled and cannot access the portal.`, true);
      return;
    }
    const hasAny = user.fullAccess || user.sales || user.designer || user.drafting;
    if (!hasAny) {
      notify(`${user.name} has no section permissions ticked yet.`, true);
      return;
    }
    setViewingAs(user);
    notify(`Viewing portal as ${user.name}`);
  }

  if (!bootReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div
            className="w-12 h-12 rounded-full flex items-center justify-center text-white font-bold shadow"
            style={{
              fontFamily: 'var(--font-display)',
              background: 'linear-gradient(135deg, #2563eb 0%, #6d28d9 100%)',
            }}
          >
            OD
          </div>
          <p className="text-xs font-semibold text-slate-500">Loading portal…</p>
        </div>
      </div>
    );
  }

  if (!baseSession || !effectiveSession) {
    return (
      <LoginScreen
        companyName={settings.companyName}
        needsAdminSetup={needsAdminSetup}
        onAdminSetupComplete={() => setNeedsAdminSetup(false)}
        onAuthenticated={(session) => {
          setBaseSession(session);
          setActiveTab(computeAllowedTabs(session)[0] || 'sales');
        }}
      />
    );
  }

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden bg-slate-50">
      <PortalHeader
        companyName={settings.companyName}
        session={effectiveSession}
        allowedTabs={allowedTabs}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onExitViewAs={() => {
          setViewingAs(null);
          setActiveTab('users');
        }}
        onLogout={handleLogout}
      />

      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeTab === 'sales' && (
          <SalesTab
            session={effectiveSession}
            inquiries={inquiries}
            designItems={designItems}
            portalUsers={portalUsers}
            leadSources={settings.leadSources}
            loading={loadingData}
            notify={notify}
            askConfirm={askConfirm}
          />
        )}

        {activeTab === 'designer' && (
          <DesignerTab
            session={effectiveSession}
            inquiries={inquiries}
            designItems={designItems}
            portalUsers={portalUsers}
            loading={loadingData}
            notify={notify}
            askConfirm={askConfirm}
          />
        )}

        {activeTab === 'drafting' && (
          <DraftingTab
            session={effectiveSession}
            inquiries={inquiries}
            designItems={designItems}
            portalUsers={portalUsers}
            loading={loadingData}
            notify={notify}
            askConfirm={askConfirm}
            onOpenJobCard={(it) => setJobCardItem(it)}
          />
        )}

        {activeTab === 'users' && baseSession.isSuperAdmin && !viewingAs && (
          <UsersSettingsTab
            portalUsers={portalUsers}
            settings={settings}
            notify={notify}
            askConfirm={askConfirm}
            onViewAs={handleViewAs}
            currentAdminName={baseSession.name}
          />
        )}
      </main>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      <ConfirmModal
        state={
          confirmState
            ? {
                ...confirmState,
                onConfirm: async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmState.onConfirm();
                  } finally {
                    setConfirmBusy(false);
                  }
                },
              }
            : null
        }
        busy={confirmBusy}
        onClose={() => setConfirmState(null)}
      />

      <JobCardModal
        item={jobCardItem}
        companyName={settings.companyName}
        onClose={() => setJobCardItem(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PortalApp />
    </ErrorBoundary>
  );
}
