import {
  AppSettings,
  AttachmentHistoryEntry,
  DesignItem,
  FeedbackLog,
  Inquiry,
  PortalUser,
} from '../types';
import { apiFetch } from './apiClient';

export const DEFAULT_LEAD_SOURCES = [
  'Word Of Mouth',
  'Instagram',
  'Website',
  'Architect Referral',
  'Walk-in',
  'Exhibition',
  'Phone Call',
];

export const DEFAULT_SETTINGS: AppSettings = {
  companyName: 'Ottimo Disegni LLP',
  leadSources: DEFAULT_LEAD_SOURCES,
  nextInquirySno: 1,
  nextDesignSno: 1,
};

// Lightweight pub/sub so App refreshes data immediately after every mutation
let refreshListener: (() => void) | null = null;
export function setDataRefreshListener(fn: (() => void) | null): void {
  refreshListener = fn;
}
function notifyDataChanged(): void {
  if (refreshListener) refreshListener();
}

export async function fetchBootstrap(): Promise<{
  settings: AppSettings;
  portalUsers: PortalUser[];
  inquiries: Inquiry[];
  designItems: DesignItem[];
}> {
  return apiFetch('/api/bootstrap');
}

// ============ SETTINGS / CONTROL ============
export async function updateAppSettings(
  updates: Partial<Pick<AppSettings, 'companyName' | 'leadSources'>>
): Promise<void> {
  await apiFetch('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(updates),
  });
  notifyDataChanged();
}

// ============ PORTAL USERS ============
export async function createPortalUser(input: {
  name: string;
  password: string;
  sales: boolean;
  designer: boolean;
  drafting: boolean;
  fullAccess?: boolean;
  draftAdmin?: boolean;
  canDeleteInquiries?: boolean;
}): Promise<PortalUser> {
  const res = await apiFetch<{ user: PortalUser }>('/api/users', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  notifyDataChanged();
  return res.user;
}

export async function updatePortalUser(
  userId: string,
  changes: Partial<Omit<PortalUser, 'id' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  await apiFetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  });
  notifyDataChanged();
}

export async function resetPortalUserPassword(
  userId: string,
  password: string
): Promise<void> {
  await apiFetch(`/api/users/${encodeURIComponent(userId)}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
  notifyDataChanged();
}

export async function deletePortalUser(userId: string): Promise<void> {
  await apiFetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
  notifyDataChanged();
}

// ============ INQUIRIES (SALES) ============
export async function addInquiry(input: {
  clientName: string;
  contactNumber: string;
  email: string;
  leadSource: string;
  submitter: string;
  pocName: string;
  pocNumber: string;
  status?: Inquiry['status'];
  entryDate?: string;
}): Promise<{ id: string; sNo: number }> {
  const res = await apiFetch<{ inquiry: Inquiry }>('/api/inquiries', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  notifyDataChanged();
  return { id: res.inquiry.id, sNo: res.inquiry.sNo };
}

export async function updateInquiry(
  inquiry: Inquiry,
  changes: Partial<
    Pick<
      Inquiry,
      | 'clientName'
      | 'contactNumber'
      | 'email'
      | 'leadSource'
      | 'submitter'
      | 'status'
      | 'boqAttachmentUrl'
      | 'boqAttachmentName'
      | 'piAttachmentUrl'
      | 'piAttachmentName'
      | 'boqSharedDesign'
      | 'pocName'
      | 'pocNumber'
    >
  >
): Promise<{ projectCode: string }> {
  const res = await apiFetch<{ inquiry: Inquiry }>(
    `/api/inquiries/${encodeURIComponent(inquiry.id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(changes),
    }
  );
  notifyDataChanged();
  return { projectCode: res.inquiry.projectCode };
}

export async function deleteInquiryCascade(inquiry: Inquiry): Promise<number> {
  const res = await apiFetch<{ ok: boolean; removedDesignItems: number }>(
    `/api/inquiries/${encodeURIComponent(inquiry.id)}`,
    { method: 'DELETE' }
  );
  notifyDataChanged();
  return res.removedDesignItems || 0;
}

// ============ DESIGN / DRAFTING ITEMS ============
export async function addDesignItemsBulk(
  projectCode: string,
  clientName: string,
  designer: string,
  dispatchDate: string,
  items: {
    area: string;
    item: string;
    qty: string | number;
    priority: DesignItem['priority'];
    itemDispatchDate: string;
  }[]
): Promise<number> {
  const res = await apiFetch<{ count: number }>('/api/design-items/bulk', {
    method: 'POST',
    body: JSON.stringify({ projectCode, clientName, designer, dispatchDate, items }),
  });
  notifyDataChanged();
  return res.count;
}

export async function updateDesignItem(
  item: DesignItem,
  changes: Partial<DesignItem>,
  _changedBy: string,
  allowedKeys?: (keyof DesignItem)[]
): Promise<{ drawingNo: string; sentToProduction: string }> {
  const body: Record<string, unknown> = {};
  if (allowedKeys && allowedKeys.length > 0) {
    allowedKeys.forEach((k) => {
      if (k in changes) body[k] = changes[k];
    });
  } else {
    Object.assign(body, changes);
  }
  const res = await apiFetch<{ item: DesignItem }>(
    `/api/design-items/${encodeURIComponent(item.id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    }
  );
  notifyDataChanged();
  return {
    drawingNo: res.item.drawingNo,
    sentToProduction: res.item.sentToProduction,
  };
}

export async function addDrawingRevision(
  item: DesignItem,
  entry: AttachmentHistoryEntry,
  _changedBy: string
): Promise<void> {
  await apiFetch(`/api/design-items/${encodeURIComponent(item.id)}/revisions`, {
    method: 'POST',
    body: JSON.stringify({
      name: entry.name,
      url: entry.url,
      stage: entry.stage,
    }),
  });
  notifyDataChanged();
}

export async function removeLatestDrawingRevision(
  item: DesignItem,
  _changedBy: string
): Promise<void> {
  await apiFetch(`/api/design-items/${encodeURIComponent(item.id)}/revisions/latest`, {
    method: 'DELETE',
  });
  notifyDataChanged();
}

export async function deleteDesignItem(itemId: string): Promise<void> {
  await apiFetch(`/api/design-items/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  });
  notifyDataChanged();
}

export async function fetchFeedbackLogs(maxItems = 150): Promise<FeedbackLog[]> {
  const res = await apiFetch<{ logs: FeedbackLog[] }>(
    `/api/feedback-logs?limit=${encodeURIComponent(String(maxItems))}`
  );
  return res.logs || [];
}

// ============ CSV/EXCEL MIGRATION HELPERS ============
export async function importInquiriesFromRows(
  rows: Record<string, unknown>[]
): Promise<number> {
  const res = await apiFetch<{ imported: number }>('/api/inquiries/import', {
    method: 'POST',
    body: JSON.stringify({ rows }),
  });
  notifyDataChanged();
  return res.imported;
}

export async function importDesignItemsFromRows(
  rows: Record<string, unknown>[]
): Promise<number> {
  const res = await apiFetch<{ imported: number }>('/api/design-items/import', {
    method: 'POST',
    body: JSON.stringify({ rows }),
  });
  notifyDataChanged();
  return res.imported;
}

export async function restorePreviousDataFromFirestore(): Promise<{
  inquiriesAdded: number;
  designItemsAdded: number;
  feedbackLogsAdded: number;
}> {
  const [{ signInWithPopup, signOut }, { collection, doc, getDoc, getDocs }, fb] =
    await Promise.all([
      import('firebase/auth'),
      import('firebase/firestore'),
      import('./firebase'),
    ]);

  try {
    await signInWithPopup(fb.auth, fb.googleProvider);

    const [settingsSnap, inqSnap, designSnap, logSnap] = await Promise.all([
      getDoc(doc(fb.db, 'settings', 'control')),
      getDocs(collection(fb.db, 'inquiries')),
      getDocs(collection(fb.db, 'designItems')),
      getDocs(collection(fb.db, 'feedbackLogs')),
    ]);

    const settings = settingsSnap.exists() ? settingsSnap.data() : null;
    const inquiries = inqSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const designItems = designSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const feedbackLogs = logSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const rawTs = data.createdAt as { seconds?: number } | undefined;
      return {
        id: d.id,
        ...data,
        createdAt: rawTs?.seconds
          ? new Date(rawTs.seconds * 1000).toISOString()
          : new Date().toISOString(),
      };
    });

    const result = await apiFetch<{
      inquiriesAdded: number;
      designItemsAdded: number;
      feedbackLogsAdded: number;
    }>('/api/migrate/from-firestore', {
      method: 'POST',
      body: JSON.stringify({ settings, inquiries, designItems, feedbackLogs }),
    });

    notifyDataChanged();
    return result;
  } finally {
    await signOut(fb.auth).catch(() => {});
  }
}
