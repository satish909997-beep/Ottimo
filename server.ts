import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, 'data');
const DB_PATH = path.resolve(DATA_DIR, 'db.json');
const DIST_DIR = path.resolve(__dirname, 'dist');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const DEFAULT_LEAD_SOURCES = [
  'Word Of Mouth',
  'Instagram',
  'Website',
  'Architect Referral',
  'Walk-in',
  'Exhibition',
  'Phone Call',
];

const VALID_INQUIRY_STATUSES = [
  '',
  'Prospect',
  'Follow Up 1',
  'Follow Up 2',
  'Follow Up 3',
  'Won',
  'Lost',
];

const VALID_DRAWING_STATUSES = ['Not Started', 'In Progress', 'Completed'];
const VALID_PRIORITIES = ['High', 'Medium', 'Low'];
const VALID_HOLDS = ['Active', 'On Hold'];
const VALID_FINISHES = ['Not Selected', 'Selected'];
const VALID_FEEDBACKS = ['', 'APPROVED', 'R4', 'R3', 'R2', 'R1'];
const VALID_PRODUCTION = ['Select', 'Sent to Production'];
const VALID_STAGES = ['Original', 'V1', 'V2', 'V3', 'V4', 'V5'];
const PHONE_REGEX = /^[0-9]{10}$/;

interface StoredAdminAuth {
  salt: string;
  hash: string;
  claimedAt: string;
}

interface StoredUser {
  id: string;
  name: string;
  passwordSalt: string;
  passwordHash: string;
  sales: boolean;
  designer: boolean;
  drafting: boolean;
  fullAccess: boolean;
  draftAdmin: boolean;
  canDeleteInquiries: boolean;
  disabled: boolean;
  createdAt: string;
  updatedAt: string;
}

interface StoredSettings {
  companyName: string;
  leadSources: string[];
  nextInquirySno: number;
  nextDesignSno: number;
  updatedAt: string;
}

interface AttachmentHistoryEntry {
  name: string;
  url: string;
  stage: string;
  timestamp: string;
}

interface ItemImageEntry {
  id: string;
  name: string;
  url: string;
}

interface StoredInquiry {
  id: string;
  sNo: number;
  clientName: string;
  contactNumber: string;
  email: string;
  leadSource: string;
  submitter: string;
  status: string;
  boqFinalization: 'Yes' | 'No';
  boqAttachmentUrl: string;
  boqAttachmentName: string;
  piShared: 'Yes' | 'No';
  piAttachmentUrl: string;
  piAttachmentName: string;
  boqSharedDesign: string;
  projectCode: string;
  pocName: string;
  pocNumber: string;
  entryDate: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredDesignItem {
  id: string;
  sno: number;
  projectCode: string;
  clientName: string;
  dispatchDate: string;
  area: string;
  item: string;
  qty: number | null;
  finishes: string;
  startDwg: 'Not Started' | 'Start';
  assignTo: string;
  drawingStatus: string;
  feedback: string;
  checkedBy: string;
  startDate: string;
  endDate: string;
  sentToProduction: string;
  remark: string;
  designer: string;
  feedbackDate: string;
  drawingNo: string;
  jobCardLink: string;
  comments: string;
  priority: string;
  itemDispatchDate: string;
  holdStatus: string;
  designerCheck: boolean;
  attachmentUrl: string;
  attachmentName: string;
  attachmentStage: string;
  attachmentHistory: AttachmentHistoryEntry[];
  itemImages: ItemImageEntry[];
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredFeedbackLog {
  id: string;
  itemId: string;
  sno: number;
  clientName: string;
  item: string;
  oldFeedback: string;
  newFeedback: string;
  changedBy: string;
  createdByUid: string;
  createdAt: string;
}

interface DatabaseSchema {
  adminAuth: StoredAdminAuth | null;
  settings: StoredSettings;
  users: StoredUser[];
  inquiries: StoredInquiry[];
  designItems: StoredDesignItem[];
  feedbackLogs: StoredFeedbackLog[];
}

interface SessionUser {
  uid: string;
  name: string;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  fullAccess: boolean;
  sales: boolean;
  designer: boolean;
  drafting: boolean;
  draftAdmin: boolean;
  canDeleteInquiries: boolean;
}

interface SessionRecord {
  user: SessionUser;
  expiresAt: number;
}

interface AuthedRequest extends Request {
  session?: SessionUser;
  token?: string;
}

// Ephemeral in-memory session store (no cookies, Bearer token in client JS memory)
const sessions = new Map<string, SessionRecord>();

// Simple in-memory login rate limiter (per IP + username key)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 20) return false;
  entry.count += 1;
  return true;
}

function clearRateLimit(key: string): void {
  loginAttempts.delete(key);
}

// Hash / verify passwords with per-user salt and scrypt
function hashPassword(plain: string): Promise<{ salt: string; hash: string }> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(plain, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve({ salt, hash: derivedKey.toString('hex') });
    });
  });
}

function verifyPasswordHash(plain: string, salt: string, expectedHex: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!plain || !salt || !expectedHex) {
      resolve(false);
      return;
    }
    crypto.scrypt(plain, salt, 64, (err, derivedKey) => {
      if (err) {
        resolve(false);
        return;
      }
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      if (expectedBuf.length !== derivedKey.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(derivedKey, expectedBuf));
    });
  });
}

function safeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function makeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'id';
  return `${cleanPrefix}_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
}

function normalizePhone(v: unknown): string {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

function isSafeUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function cleanStr(v: unknown, maxLen: number): string {
  return typeof v === 'string' ? v.trim().slice(0, maxLen) : '';
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function makeProjectCode(sNo: number): string {
  return `OT${String(Number(sNo) || 0).padStart(3, '0')}`;
}

function makeDrawingNo(sno: number): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `BS/${yy}/${mm}/${String(Number(sno) || 0).padStart(2, '0')}`;
}

function createEmptyDb(): DatabaseSchema {
  return {
    adminAuth: null,
    settings: {
      companyName: 'Ottimo Disegni LLP',
      leadSources: [...DEFAULT_LEAD_SOURCES],
      nextInquirySno: 1,
      nextDesignSno: 1,
      updatedAt: new Date().toISOString(),
    },
    users: [],
    inquiries: [],
    designItems: [],
    feedbackLogs: [],
  };
}

let dbCache: DatabaseSchema = createEmptyDb();
let writeQueue: Promise<void> = Promise.resolve();

async function initDb(): Promise<void> {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = await fsp.readFile(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
      dbCache = {
        adminAuth: parsed.adminAuth || null,
        settings: {
          companyName: parsed.settings?.companyName || 'Ottimo Disegni LLP',
          leadSources: Array.isArray(parsed.settings?.leadSources)
            ? parsed.settings.leadSources
            : [...DEFAULT_LEAD_SOURCES],
          nextInquirySno: Number(parsed.settings?.nextInquirySno ?? 1) || 1,
          nextDesignSno: Number(parsed.settings?.nextDesignSno ?? 1) || 1,
          updatedAt: parsed.settings?.updatedAt || new Date().toISOString(),
        },
        users: Array.isArray(parsed.users) ? parsed.users : [],
        inquiries: Array.isArray(parsed.inquiries) ? parsed.inquiries : [],
        designItems: Array.isArray(parsed.designItems) ? parsed.designItems : [],
        feedbackLogs: Array.isArray(parsed.feedbackLogs) ? parsed.feedbackLogs : [],
      };
    } catch {
      dbCache = createEmptyDb();
    }
  } else {
    dbCache = createEmptyDb();
    await persistDb();
  }
}

function persistDb(): Promise<void> {
  writeQueue = writeQueue.then(async () => {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    const tmpPath = path.resolve(DATA_DIR, `db.${crypto.randomBytes(4).toString('hex')}.tmp`);
    await fsp.writeFile(tmpPath, JSON.stringify(dbCache, null, 2), 'utf8');
    await fsp.rename(tmpPath, DB_PATH);
  });
  return writeQueue;
}

function sanitizeUser(u: StoredUser) {
  return {
    id: u.id,
    name: u.name,
    sales: u.sales,
    designer: u.designer,
    drafting: u.drafting,
    fullAccess: u.fullAccess,
    draftAdmin: u.draftAdmin,
    canDeleteInquiries: u.canDeleteInquiries,
    disabled: u.disabled,
    hasPassword: Boolean(u.passwordHash),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function revokeUserSessions(uid: string): void {
  for (const [token, rec] of sessions.entries()) {
    if (rec.user.uid === uid) {
      sessions.delete(token);
    }
  }
}

function issueSession(user: SessionUser): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    user,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [token, rec] of sessions.entries()) {
    if (rec.expiresAt <= now) sessions.delete(token);
  }
}

function hasAdminEnvPasscode(): boolean {
  return Boolean((process.env.ADMIN_PASSCODE || '').trim());
}

function needsAdminSetup(): boolean {
  return !hasAdminEnvPasscode() && !dbCache.adminAuth;
}

function buildSessionFromStoredUser(u: StoredUser): SessionUser {
  return {
    uid: u.id,
    name: u.name,
    isSuperAdmin: false,
    isAdmin: u.fullAccess,
    fullAccess: u.fullAccess,
    sales: u.sales,
    designer: u.designer,
    drafting: u.drafting,
    draftAdmin: u.draftAdmin,
    canDeleteInquiries: u.canDeleteInquiries,
  };
}

// ============ MIDDLEWARE ============
function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  pruneExpiredSessions();
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice(7).trim();
  const record = sessions.get(token);
  if (!record || record.expiresAt <= Date.now()) {
    if (token) sessions.delete(token);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  // Refresh live role flags for non-admin users so permission changes apply immediately
  if (!record.user.isSuperAdmin) {
    const liveUser = dbCache.users.find((u) => u.id === record.user.uid);
    if (!liveUser || liveUser.disabled) {
      sessions.delete(token);
      res.status(401).json({ error: 'Account disabled or removed.' });
      return;
    }
    record.user = buildSessionFromStoredUser(liveUser);
  }
  req.session = record.user;
  req.token = token;
  next();
}

function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.session?.isSuperAdmin) {
    res.status(403).json({ error: 'Admin access required.' });
    return;
  }
  next();
}

function canReadSales(s: SessionUser): boolean {
  return s.isSuperAdmin || s.fullAccess || s.sales || s.designer || s.drafting;
}

function canWriteSales(s: SessionUser): boolean {
  return s.isSuperAdmin || s.fullAccess || s.sales;
}

function canReadDesign(s: SessionUser): boolean {
  return s.isSuperAdmin || s.fullAccess || s.designer || s.drafting;
}

function canCreateDesign(s: SessionUser): boolean {
  return s.isSuperAdmin || s.fullAccess || s.designer;
}

function canDeleteDesign(s: SessionUser): boolean {
  return s.isSuperAdmin || s.fullAccess || s.designer || s.canDeleteInquiries;
}

function canManageDrafting(s: SessionUser): boolean {
  return s.isSuperAdmin || s.draftAdmin;
}

function validateProductionTransition(next: StoredDesignItem, prev: StoredDesignItem): string | null {
  if (next.sentToProduction === 'Sent to Production' && prev.sentToProduction !== 'Sent to Production') {
    if (next.drawingStatus !== 'Completed') {
      return 'Drawing Status must be Completed before sending to production.';
    }
    if (next.holdStatus === 'On Hold') {
      return 'Item is On Hold and cannot be sent to production.';
    }
    if (!next.designerCheck || !next.checkedBy) {
      return 'Both Designer Check and Checked By are required before sending to production.';
    }
  }
  return null;
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

// Security headers (allow iframe embedding in AI Studio preview)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ============ AUTH ROUTES ============
app.get('/api/auth/status', (_req, res) => {
  res.json({
    companyName: dbCache.settings.companyName,
    needsAdminSetup: needsAdminSetup(),
    hasEnvAdmin: hasAdminEnvPasscode(),
  });
});

app.post('/api/auth/setup-admin', async (req, res) => {
  if (!needsAdminSetup()) {
    res.status(409).json({ error: 'Admin password is already configured.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const confirm = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Admin password must be between 6 and 128 characters.' });
    return;
  }
  if (password !== confirm) {
    res.status(400).json({ error: 'Passwords do not match.' });
    return;
  }
  const { salt, hash } = await hashPassword(password);
  dbCache.adminAuth = {
    salt,
    hash,
    claimedAt: new Date().toISOString(),
  };
  await persistDb();

  const adminUser: SessionUser = {
    uid: 'admin',
    name: 'Admin',
    isSuperAdmin: true,
    isAdmin: true,
    fullAccess: true,
    sales: true,
    designer: true,
    drafting: true,
    draftAdmin: true,
    canDeleteInquiries: true,
  };
  const token = issueSession(adminUser);
  res.json({ token, user: adminUser });
});

app.post('/api/auth/login', async (req, res) => {
  const userId = cleanStr(req.body?.userId, 80);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!userId || !password) {
    res.status(400).json({ error: 'Enter both User ID and Password.' });
    return;
  }

  const rateKey = `${req.ip || 'unknown'}:${userId.toLowerCase()}`;
  if (!checkRateLimit(rateKey)) {
    res.status(429).json({ error: 'Too many login attempts. Please try again in 15 minutes.' });
    return;
  }

  // Built-in Admin account ("admin")
  if (userId.toLowerCase() === 'admin') {
    const envPass = (process.env.ADMIN_PASSCODE || '').trim();
    let ok = false;
    if (envPass) {
      ok = safeEqualStrings(password, envPass);
    } else if (dbCache.adminAuth) {
      ok = await verifyPasswordHash(password, dbCache.adminAuth.salt, dbCache.adminAuth.hash);
    } else {
      res.status(403).json({
        error: 'Admin password not set yet. Complete the first-run Admin Setup below.',
        needsAdminSetup: true,
      });
      return;
    }

    if (!ok) {
      res.status(401).json({ error: 'Invalid User ID or Password.' });
      return;
    }

    clearRateLimit(rateKey);
    const adminUser: SessionUser = {
      uid: 'admin',
      name: 'Admin',
      isSuperAdmin: true,
      isAdmin: true,
      fullAccess: true,
      sales: true,
      designer: true,
      drafting: true,
      draftAdmin: true,
      canDeleteInquiries: true,
    };
    const token = issueSession(adminUser);
    res.json({ token, user: adminUser });
    return;
  }

  // Regular team member login by User ID (matches name case-insensitively)
  const stored = dbCache.users.find(
    (u) => u.name.trim().toLowerCase() === userId.toLowerCase()
  );
  if (!stored || !stored.passwordHash) {
    res.status(401).json({ error: 'Invalid User ID or Password.' });
    return;
  }
  if (stored.disabled) {
    res.status(403).json({ error: 'Your account is disabled. Please contact Admin.' });
    return;
  }
  const ok = await verifyPasswordHash(password, stored.passwordSalt, stored.passwordHash);
  if (!ok) {
    res.status(401).json({ error: 'Invalid User ID or Password.' });
    return;
  }
  const hasAnyRole = stored.fullAccess || stored.sales || stored.designer || stored.drafting;
  if (!hasAnyRole) {
    res.status(403).json({ error: 'No section access assigned yet. Ask Admin to tick your access.' });
    return;
  }

  clearRateLimit(rateKey);
  const sessionUser = buildSessionFromStoredUser(stored);
  const token = issueSession(sessionUser);
  res.json({ token, user: sessionUser });
});

app.post('/api/auth/logout', (req: AuthedRequest, res) => {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    sessions.delete(header.slice(7).trim());
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.session });
});

// ============ BOOTSTRAP ============
app.get('/api/bootstrap', requireAuth, (req: AuthedRequest, res) => {
  const s = req.session!;
  res.json({
    settings: dbCache.settings,
    portalUsers: dbCache.users.map(sanitizeUser),
    inquiries: canReadSales(s) ? dbCache.inquiries : [],
    designItems: canReadDesign(s) ? dbCache.designItems : [],
  });
});

// ============ SETTINGS ============
app.put('/api/settings', requireAuth, requireSuperAdmin, async (req, res) => {
  const companyName =
    req.body?.companyName !== undefined
      ? cleanStr(req.body.companyName, 100)
      : dbCache.settings.companyName;
  const leadSources = Array.isArray(req.body?.leadSources)
    ? req.body.leadSources
        .map((x: unknown) => cleanStr(x, 80))
        .filter((x: string) => x.length > 0)
        .slice(0, 60)
    : dbCache.settings.leadSources;

  if (!companyName) {
    res.status(400).json({ error: 'Company name cannot be empty.' });
    return;
  }

  dbCache.settings = {
    ...dbCache.settings,
    companyName,
    leadSources,
    updatedAt: new Date().toISOString(),
  };
  await persistDb();
  res.json({ settings: dbCache.settings });
});

// ============ USERS (ADMIN ONLY) ============
app.get('/api/users', requireAuth, (req: AuthedRequest, res) => {
  res.json({ users: dbCache.users.map(sanitizeUser) });
});

app.post('/api/users', requireAuth, requireSuperAdmin, async (req, res) => {
  const name = cleanStr(req.body?.name, 80);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!name) {
    res.status(400).json({ error: 'User ID is required.' });
    return;
  }
  if (name.toLowerCase() === 'admin') {
    res.status(400).json({ error: '"Admin" is reserved for the built-in admin account.' });
    return;
  }
  if (dbCache.users.some((u) => u.name.trim().toLowerCase() === name.toLowerCase())) {
    res.status(409).json({ error: `User ID "${name}" already exists.` });
    return;
  }
  if (password.length < 4 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 4 characters.' });
    return;
  }

  const { salt, hash } = await hashPassword(password);
  const now = new Date().toISOString();
  const drafting = Boolean(req.body?.drafting);
  const newUser: StoredUser = {
    id: makeId('usr'),
    name,
    passwordSalt: salt,
    passwordHash: hash,
    sales: Boolean(req.body?.sales),
    designer: Boolean(req.body?.designer),
    drafting,
    fullAccess: Boolean(req.body?.fullAccess),
    draftAdmin: drafting && Boolean(req.body?.draftAdmin),
    canDeleteInquiries: Boolean(req.body?.canDeleteInquiries),
    disabled: false,
    createdAt: now,
    updatedAt: now,
  };
  dbCache.users.push(newUser);
  await persistDb();
  res.status(201).json({ user: sanitizeUser(newUser) });
});

app.patch('/api/users/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  const user = dbCache.users.find((u) => u.id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  if (req.body?.name !== undefined) {
    const nextName = cleanStr(req.body.name, 80);
    if (!nextName) {
      res.status(400).json({ error: 'User ID cannot be empty.' });
      return;
    }
    if (nextName.toLowerCase() === 'admin') {
      res.status(400).json({ error: '"Admin" is reserved.' });
      return;
    }
    const conflict = dbCache.users.some(
      (u) => u.id !== user.id && u.name.trim().toLowerCase() === nextName.toLowerCase()
    );
    if (conflict) {
      res.status(409).json({ error: `User ID "${nextName}" is already taken.` });
      return;
    }
    user.name = nextName;
  }

  if (req.body?.sales !== undefined) user.sales = Boolean(req.body.sales);
  if (req.body?.designer !== undefined) user.designer = Boolean(req.body.designer);
  if (req.body?.drafting !== undefined) user.drafting = Boolean(req.body.drafting);
  if (req.body?.fullAccess !== undefined) user.fullAccess = Boolean(req.body.fullAccess);
  if (req.body?.draftAdmin !== undefined) user.draftAdmin = Boolean(req.body.draftAdmin);
  if (!user.drafting) user.draftAdmin = false;
  if (req.body?.canDeleteInquiries !== undefined) {
    user.canDeleteInquiries = Boolean(req.body.canDeleteInquiries);
  }
  if (req.body?.disabled !== undefined) {
    user.disabled = Boolean(req.body.disabled);
    if (user.disabled) revokeUserSessions(user.id);
  }
  user.updatedAt = new Date().toISOString();
  await persistDb();
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/users/:id/reset-password', requireAuth, requireSuperAdmin, async (req, res) => {
  const user = dbCache.users.find((u) => u.id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 4 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 4 characters.' });
    return;
  }
  const { salt, hash } = await hashPassword(password);
  user.passwordSalt = salt;
  user.passwordHash = hash;
  user.updatedAt = new Date().toISOString();
  revokeUserSessions(user.id);
  await persistDb();
  res.json({ ok: true, user: sanitizeUser(user) });
});

app.delete('/api/users/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  const idx = dbCache.users.findIndex((u) => u.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const [removed] = dbCache.users.splice(idx, 1);
  revokeUserSessions(removed.id);
  await persistDb();
  res.json({ ok: true });
});

// ============ INQUIRIES (SALES) ============
app.get('/api/inquiries', requireAuth, (req: AuthedRequest, res) => {
  if (!canReadSales(req.session!)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  res.json({ inquiries: dbCache.inquiries });
});

app.post('/api/inquiries', requireAuth, async (req: AuthedRequest, res) => {
  const s = req.session!;
  if (!canWriteSales(s)) {
    res.status(403).json({ error: 'Sales permission required.' });
    return;
  }
  const clientName = cleanStr(req.body?.clientName, 200);
  const contactNumber = normalizePhone(req.body?.contactNumber);
  if (!clientName) {
    res.status(400).json({ error: 'Client Name is required.' });
    return;
  }
  if (!PHONE_REGEX.test(contactNumber)) {
    res.status(400).json({ error: 'Contact Number must be 10 digits.' });
    return;
  }
  const pocRaw = cleanStr(req.body?.pocNumber, 30);
  const pocNumber = pocRaw ? normalizePhone(pocRaw) : '';
  if (pocNumber && !PHONE_REGEX.test(pocNumber)) {
    res.status(400).json({ error: 'POC Number must be 10 digits.' });
    return;
  }

  const statusRaw = cleanStr(req.body?.status, 30);
  const status = VALID_INQUIRY_STATUSES.includes(statusRaw) ? statusRaw : '';
  const sNo = dbCache.settings.nextInquirySno;
  dbCache.settings.nextInquirySno = sNo + 1;
  dbCache.settings.updatedAt = new Date().toISOString();

  const now = new Date().toISOString();
  const inq: StoredInquiry = {
    id: makeId('inq'),
    sNo,
    clientName,
    contactNumber,
    email: cleanStr(req.body?.email, 120),
    leadSource: cleanStr(req.body?.leadSource, 100),
    submitter: cleanStr(req.body?.submitter, 80) || s.name,
    status,
    boqFinalization: 'No',
    boqAttachmentUrl: '',
    boqAttachmentName: '',
    piShared: 'No',
    piAttachmentUrl: '',
    piAttachmentName: '',
    boqSharedDesign: cleanStr(req.body?.boqSharedDesign, 80),
    projectCode: status === 'Won' ? makeProjectCode(sNo) : '',
    pocName: cleanStr(req.body?.pocName, 160),
    pocNumber,
    entryDate: cleanStr(req.body?.entryDate, 40) || now,
    createdByUid: s.uid,
    createdAt: now,
    updatedAt: now,
  };
  dbCache.inquiries.push(inq);
  await persistDb();
  res.status(201).json({ inquiry: inq });
});

app.patch('/api/inquiries/:id', requireAuth, async (req: AuthedRequest, res) => {
  const s = req.session!;
  if (!canWriteSales(s)) {
    res.status(403).json({ error: 'Sales permission required.' });
    return;
  }
  const inq = dbCache.inquiries.find((i) => i.id === req.params.id);
  if (!inq) {
    res.status(404).json({ error: 'Inquiry not found.' });
    return;
  }

  if (req.body?.clientName !== undefined) {
    const val = cleanStr(req.body.clientName, 200);
    if (!val) {
      res.status(400).json({ error: 'Client Name cannot be empty.' });
      return;
    }
    inq.clientName = val;
  }
  if (req.body?.contactNumber !== undefined) {
    const phone = normalizePhone(req.body.contactNumber);
    if (!PHONE_REGEX.test(phone)) {
      res.status(400).json({ error: 'Contact Number must be 10 digits.' });
      return;
    }
    inq.contactNumber = phone;
  }
  if (req.body?.pocNumber !== undefined) {
    const raw = cleanStr(req.body.pocNumber, 30);
    const phone = raw ? normalizePhone(raw) : '';
    if (phone && !PHONE_REGEX.test(phone)) {
      res.status(400).json({ error: 'POC Number must be 10 digits.' });
      return;
    }
    inq.pocNumber = phone;
  }
  if (req.body?.email !== undefined) inq.email = cleanStr(req.body.email, 120);
  if (req.body?.leadSource !== undefined) inq.leadSource = cleanStr(req.body.leadSource, 100);
  if (req.body?.submitter !== undefined) inq.submitter = cleanStr(req.body.submitter, 80);
  if (req.body?.pocName !== undefined) inq.pocName = cleanStr(req.body.pocName, 160);
  if (req.body?.boqSharedDesign !== undefined) {
    inq.boqSharedDesign = cleanStr(req.body.boqSharedDesign, 80);
  }
  if (req.body?.boqAttachmentUrl !== undefined) {
    if (!isSafeUrl(req.body.boqAttachmentUrl)) {
      res.status(400).json({ error: 'BOQ URL must start with https:// or http://' });
      return;
    }
    inq.boqAttachmentUrl = cleanStr(req.body.boqAttachmentUrl, 2000);
    inq.boqFinalization = inq.boqAttachmentUrl ? 'Yes' : 'No';
  }
  if (req.body?.boqAttachmentName !== undefined) {
    inq.boqAttachmentName = cleanStr(req.body.boqAttachmentName, 255);
  }
  if (req.body?.piAttachmentUrl !== undefined) {
    if (!isSafeUrl(req.body.piAttachmentUrl)) {
      res.status(400).json({ error: 'PI URL must start with https:// or http://' });
      return;
    }
    inq.piAttachmentUrl = cleanStr(req.body.piAttachmentUrl, 2000);
    inq.piShared = inq.piAttachmentUrl ? 'Yes' : 'No';
  }
  if (req.body?.piAttachmentName !== undefined) {
    inq.piAttachmentName = cleanStr(req.body.piAttachmentName, 255);
  }
  if (req.body?.status !== undefined) {
    const statusRaw = cleanStr(req.body.status, 30);
    if (!VALID_INQUIRY_STATUSES.includes(statusRaw)) {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }
    inq.status = statusRaw;
    if (statusRaw === 'Won' && !inq.projectCode) {
      inq.projectCode = makeProjectCode(inq.sNo);
    }
  }
  if (req.body?.projectCode !== undefined && s.isSuperAdmin) {
    inq.projectCode = cleanStr(req.body.projectCode, 20);
  }
  inq.updatedAt = new Date().toISOString();
  await persistDb();
  res.json({ inquiry: inq });
});

app.delete('/api/inquiries/:id', requireAuth, async (req: AuthedRequest, res) => {
  const s = req.session!;
  if (!(s.isSuperAdmin || s.canDeleteInquiries)) {
    res.status(403).json({ error: 'Delete inquiry permission required.' });
    return;
  }
  const idx = dbCache.inquiries.findIndex((i) => i.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Inquiry not found.' });
    return;
  }
  const [removed] = dbCache.inquiries.splice(idx, 1);
  let removedDesignItems = 0;
  if (removed.projectCode) {
    const before = dbCache.designItems.length;
    dbCache.designItems = dbCache.designItems.filter((d) => d.projectCode !== removed.projectCode);
    removedDesignItems = before - dbCache.designItems.length;
  }
  await persistDb();
  res.json({ ok: true, removedDesignItems });
});

app.post('/api/inquiries/import', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) {
    res.status(400).json({ error: 'No rows provided.' });
    return;
  }
  const s = req.session!;
  let imported = 0;
  const now = new Date().toISOString();

  for (const r of rows.slice(0, 2000)) {
    const clientName = cleanStr(
      r['CLIENT NAME'] ?? r['Client'] ?? r['clientName'] ?? r['CLIENT'] ?? '',
      200
    );
    const contactNumber = normalizePhone(
      r['CONTACT NUMBER'] ?? r['Contact'] ?? r['contactNumber'] ?? r['CONTACT'] ?? ''
    );
    if (!clientName || !PHONE_REGEX.test(contactNumber)) continue;

    const statusRaw = cleanStr(r['Status'] ?? r['STATUS'] ?? r['status'] ?? '', 30);
    const status = VALID_INQUIRY_STATUSES.includes(statusRaw) ? statusRaw : '';
    const pocRaw = normalizePhone(
      r['Point of Contact Number'] ?? r['POC Contact'] ?? r['pocNumber'] ?? ''
    );

    const sNo = dbCache.settings.nextInquirySno;
    dbCache.settings.nextInquirySno = sNo + 1;

    const explicitCode = cleanStr(
      r['Project CODE'] ?? r['Project Code'] ?? r['projectCode'] ?? '',
      20
    );
    const boqUrl = cleanStr(r['BOQ URL'] ?? r['boqAttachmentUrl'] ?? '', 2000);
    const piUrl = cleanStr(r['PI URL'] ?? r['piAttachmentUrl'] ?? '', 2000);
    const validBoq = boqUrl && isSafeUrl(boqUrl) ? boqUrl : '';
    const validPi = piUrl && isSafeUrl(piUrl) ? piUrl : '';

    dbCache.inquiries.push({
      id: makeId('inq'),
      sNo,
      clientName,
      contactNumber,
      email: cleanStr(r['EMAIL'] ?? r['Email'] ?? r['email'] ?? '', 120),
      leadSource: cleanStr(r['lead source'] ?? r['Lead Source'] ?? r['leadSource'] ?? '', 100),
      submitter: cleanStr(r['Submitter'] ?? r['SUBMITTER'] ?? r['submitter'] ?? s.name, 80),
      status,
      boqFinalization: validBoq ? 'Yes' : 'No',
      boqAttachmentUrl: validBoq,
      boqAttachmentName: cleanStr(r['BOQ Name'] ?? r['boqAttachmentName'] ?? (validBoq ? 'BOQ File' : ''), 255),
      piShared: validPi ? 'Yes' : 'No',
      piAttachmentUrl: validPi,
      piAttachmentName: cleanStr(r['PI Name'] ?? r['piAttachmentName'] ?? (validPi ? 'PI File' : ''), 255),
      boqSharedDesign: cleanStr(
        r['boq shared with design team'] ?? r['Project Handler'] ?? r['boqSharedDesign'] ?? '',
        80
      ),
      projectCode: explicitCode || (status === 'Won' ? makeProjectCode(sNo) : ''),
      pocName: cleanStr(r['Point of Contact Name'] ?? r['POC Name'] ?? r['pocName'] ?? '', 160),
      pocNumber: PHONE_REGEX.test(pocRaw) ? pocRaw : '',
      entryDate: cleanStr(r['Entry Date'] ?? r['entryDate'] ?? now, 40) || now,
      createdByUid: s.uid,
      createdAt: now,
      updatedAt: now,
    });
    imported++;
  }

  dbCache.settings.updatedAt = now;
  await persistDb();
  res.json({ imported });
});

// ============ DESIGN / DRAFTING ITEMS ============
app.get('/api/design-items', requireAuth, (req: AuthedRequest, res) => {
  if (!canReadDesign(req.session!)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  res.json({ designItems: dbCache.designItems });
});

app.post('/api/design-items/bulk', requireAuth, async (req: AuthedRequest, res) => {
  const s = req.session!;
  if (!canCreateDesign(s)) {
    res.status(403).json({ error: 'Designer permission required.' });
    return;
  }
  const projectCode = cleanStr(req.body?.projectCode, 20);
  const clientName = cleanStr(req.body?.clientName, 200);
  const designer = cleanStr(req.body?.designer, 80) || s.name;
  const dispatchDate = cleanStr(req.body?.dispatchDate, 20);
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!projectCode || !items.length) {
    res.status(400).json({ error: 'Project code and at least one item are required.' });
    return;
  }

  const now = new Date().toISOString();
  let count = 0;
  for (const it of items.slice(0, 500)) {
    const itemName = cleanStr(it?.item, 200);
    if (!itemName) continue;
    const sno = dbCache.settings.nextDesignSno;
    dbCache.settings.nextDesignSno = sno + 1;
    const qtyNum = it?.qty === '' || it?.qty === null || it?.qty === undefined ? null : Number(it.qty);
    const priorityRaw = cleanStr(it?.priority, 20);
    dbCache.designItems.push({
      id: makeId('ditem'),
      sno,
      projectCode,
      clientName,
      dispatchDate,
      area: cleanStr(it?.area, 120),
      item: itemName,
      qty: qtyNum !== null && Number.isFinite(qtyNum) ? qtyNum : null,
      finishes: 'Not Selected',
      startDwg: 'Not Started',
      assignTo: '',
      drawingStatus: 'Not Started',
      feedback: '',
      checkedBy: '',
      startDate: '',
      endDate: '',
      sentToProduction: 'Select',
      remark: '',
      designer,
      feedbackDate: '',
      drawingNo: '',
      jobCardLink: '',
      comments: '',
      priority: VALID_PRIORITIES.includes(priorityRaw) ? priorityRaw : 'Medium',
      itemDispatchDate: cleanStr(it?.itemDispatchDate, 20),
      holdStatus: 'Active',
      designerCheck: false,
      attachmentUrl: '',
      attachmentName: '',
      attachmentStage: '',
      attachmentHistory: [],
      itemImages: [],
      createdByUid: s.uid,
      createdAt: now,
      updatedAt: now,
    });
    count++;
  }
  dbCache.settings.updatedAt = now;
  await persistDb();
  res.status(201).json({ count });
});

app.post('/api/design-items/import', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) {
    res.status(400).json({ error: 'No rows provided.' });
    return;
  }
  const s = req.session!;
  const now = new Date().toISOString();
  let imported = 0;

  for (const r of rows.slice(0, 3000)) {
    const itemName = cleanStr(r['Item'] ?? r['ITEM'] ?? r['item'] ?? '', 200);
    const projectCode = cleanStr(r['Project Code'] ?? r['Project CODE'] ?? r['projectCode'] ?? '', 20);
    if (!itemName || !projectCode) continue;

    const sno = dbCache.settings.nextDesignSno;
    dbCache.settings.nextDesignSno = sno + 1;
    const qtyRaw = r['Qty'] ?? r['QTY'] ?? r['qty'] ?? r['Quantity'];
    const qtyNum = qtyRaw === '' || qtyRaw === null || qtyRaw === undefined ? null : Number(qtyRaw);
    const priorityRaw = cleanStr(r['Priority'] ?? r['PRIORITY'] ?? r['priority'] ?? 'Medium', 20);
    const finishesRaw = cleanStr(r['Finishes'] ?? r['FINISHES'] ?? r['finishes'] ?? 'Not Selected', 20);
    const holdRaw = cleanStr(r['Hold'] ?? r['holdStatus'] ?? 'Active', 20);
    const dwgStatusRaw = cleanStr(r['Drawing Status'] ?? r['drawingStatus'] ?? 'Not Started', 20);
    const fbRaw = cleanStr(r['Feedback'] ?? r['feedback'] ?? '', 20);
    const prodRaw = cleanStr(r['Sent to Production'] ?? r['Production'] ?? r['sentToProduction'] ?? 'Select', 30);
    const assignTo = cleanStr(r['Assign To'] ?? r['assignTo'] ?? '', 80);
    const desCheckRaw = String(r['Designer Check'] ?? r['designerCheck'] ?? '').toLowerCase();
    const dwgUrl = cleanStr(r['Drawing Link'] ?? r['attachmentUrl'] ?? '', 2000);
    const validDwgUrl = dwgUrl && isSafeUrl(dwgUrl) ? dwgUrl : '';

    dbCache.designItems.push({
      id: makeId('ditem'),
      sno,
      projectCode,
      clientName: cleanStr(r['Client'] ?? r['CLIENT NAME'] ?? r['clientName'] ?? '', 200),
      dispatchDate: cleanStr(r['Handover Date'] ?? r['dispatchDate'] ?? '', 20),
      area: cleanStr(r['Area'] ?? r['AREA'] ?? r['area'] ?? '', 120),
      item: itemName,
      qty: qtyNum !== null && Number.isFinite(qtyNum) ? qtyNum : null,
      finishes: VALID_FINISHES.includes(finishesRaw) ? finishesRaw : 'Not Selected',
      startDwg: assignTo ? 'Start' : 'Not Started',
      assignTo,
      drawingStatus: VALID_DRAWING_STATUSES.includes(dwgStatusRaw) ? dwgStatusRaw : 'Not Started',
      feedback: VALID_FEEDBACKS.includes(fbRaw) ? fbRaw : '',
      checkedBy: cleanStr(r['Checked By'] ?? r['checkedBy'] ?? '', 80),
      startDate: cleanStr(r['Start Date'] ?? r['startDate'] ?? '', 20),
      endDate: cleanStr(r['End Date'] ?? r['endDate'] ?? '', 20),
      sentToProduction: VALID_PRODUCTION.includes(prodRaw) ? prodRaw : 'Select',
      remark: cleanStr(r['Remark'] ?? r['remark'] ?? '', 500),
      designer: cleanStr(r['Project Lead'] ?? r['Designer'] ?? r['designer'] ?? s.name, 80),
      feedbackDate: cleanStr(r['Feedback Date'] ?? r['feedbackDate'] ?? '', 40),
      drawingNo: cleanStr(r['Drawing No'] ?? r['drawingNo'] ?? '', 40),
      jobCardLink: '',
      comments: cleanStr(r['Comments'] ?? r['comments'] ?? '', 1000),
      priority: VALID_PRIORITIES.includes(priorityRaw) ? priorityRaw : 'Medium',
      itemDispatchDate: cleanStr(r['Item Dispatch Date'] ?? r['itemDispatchDate'] ?? '', 20),
      holdStatus: VALID_HOLDS.includes(holdRaw) ? holdRaw : 'Active',
      designerCheck: desCheckRaw === 'yes' || desCheckRaw === 'true' || desCheckRaw === '1',
      attachmentUrl: validDwgUrl,
      attachmentName: cleanStr(r['Drawing Name'] ?? r['attachmentName'] ?? (validDwgUrl ? 'Drawing' : ''), 255),
      attachmentStage: cleanStr(r['Drawing Stage'] ?? r['attachmentStage'] ?? (validDwgUrl ? 'Original' : ''), 20),
      attachmentHistory: validDwgUrl
        ? [
            {
              name: cleanStr(r['Drawing Name'] ?? 'Drawing', 255),
              url: validDwgUrl,
              stage: 'Original',
              timestamp: now,
            },
          ]
        : [],
      itemImages: [],
      createdByUid: s.uid,
      createdAt: now,
      updatedAt: now,
    });
    imported++;
  }

  dbCache.settings.updatedAt = now;
  await persistDb();
  res.json({ imported });
});

app.patch('/api/design-items/:id', requireAuth, async (req: AuthedRequest, res) => {
  const s = req.session!;
  if (!canReadDesign(s)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const idx = dbCache.designItems.findIndex((i) => i.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Design item not found.' });
    return;
  }
  const prev = dbCache.designItems[idx];
  const next: StoredDesignItem = {
    ...prev,
    attachmentHistory: [...(prev.attachmentHistory || [])],
    itemImages: [...(prev.itemImages || [])],
  };

  const b = req.body || {};
  const isDes = s.isSuperAdmin || s.fullAccess || s.designer;
  const isDrf = s.isSuperAdmin || s.fullAccess || s.drafting;
  const isDrfAdm = canManageDrafting(s);

  // Designer-editable fields
  if (isDes) {
    if (b.dispatchDate !== undefined) next.dispatchDate = cleanStr(b.dispatchDate, 20);
    if (b.area !== undefined) next.area = cleanStr(b.area, 120);
    if (b.item !== undefined) {
      const val = cleanStr(b.item, 200);
      if (!val) {
        res.status(400).json({ error: 'Item name cannot be empty.' });
        return;
      }
      next.item = val;
    }
    if (b.qty !== undefined) {
      const num = b.qty === null || b.qty === '' ? null : Number(b.qty);
      next.qty = num !== null && Number.isFinite(num) ? num : null;
    }
    if (b.finishes !== undefined && VALID_FINISHES.includes(b.finishes)) next.finishes = b.finishes;
    if (b.priority !== undefined && VALID_PRIORITIES.includes(b.priority)) next.priority = b.priority;
    if (b.itemDispatchDate !== undefined) next.itemDispatchDate = cleanStr(b.itemDispatchDate, 20);
    if (b.holdStatus !== undefined && VALID_HOLDS.includes(b.holdStatus)) next.holdStatus = b.holdStatus;
    if (b.designerCheck !== undefined) {
      const val = Boolean(b.designerCheck);
      if (val && !prev.checkedBy && !s.isSuperAdmin) {
        res.status(400).json({ error: 'Drafting Team must set Checked By before Designer Check.' });
        return;
      }
      next.designerCheck = val;
    }
    if (Array.isArray(b.itemImages)) {
      const validImgs: ItemImageEntry[] = [];
      for (const img of b.itemImages.slice(0, 5)) {
        if (!img?.url || !isSafeUrl(img.url)) continue;
        validImgs.push({
          id: cleanStr(img.id, 60) || makeId('img'),
          name: cleanStr(img.name, 120) || 'Image',
          url: cleanStr(img.url, 2000),
        });
      }
      next.itemImages = validImgs;
    }
  }

  // Drafting Admin fields
  if (isDrfAdm) {
    if (b.assignTo !== undefined) {
      next.assignTo = cleanStr(b.assignTo, 80);
      next.startDwg = next.assignTo ? 'Start' : 'Not Started';
      if (next.assignTo && !prev.assignTo) next.startDate = todayISO();
      else if (!next.assignTo) next.startDate = '';
    }
    if (b.checkedBy !== undefined) {
      next.checkedBy = cleanStr(b.checkedBy, 80);
      if (prev.checkedBy && !next.checkedBy) {
        next.designerCheck = false;
      }
    }
  }

  // Drafting / Designer shared notes & Drafting status
  if (isDrf || isDes) {
    if (b.remark !== undefined) next.remark = cleanStr(b.remark, 500);
    if (b.comments !== undefined) next.comments = cleanStr(b.comments, 1000);
  }

  let feedbackChanged = false;
  if (isDrf) {
    if (b.drawingStatus !== undefined && VALID_DRAWING_STATUSES.includes(b.drawingStatus)) {
      next.drawingStatus = b.drawingStatus;
    }
    if (b.feedback !== undefined && VALID_FEEDBACKS.includes(b.feedback)) {
      if (b.feedback !== prev.feedback) {
        feedbackChanged = true;
        next.feedback = b.feedback;
        next.feedbackDate = b.feedback ? new Date().toISOString() : '';
      }
    }
    if (b.sentToProduction !== undefined && VALID_PRODUCTION.includes(b.sentToProduction)) {
      next.sentToProduction = b.sentToProduction;
      const errMsg = validateProductionTransition(next, prev);
      if (errMsg) {
        res.status(400).json({ error: errMsg });
        return;
      }
      if (next.sentToProduction === 'Sent to Production' && prev.sentToProduction !== 'Sent to Production') {
        next.endDate = next.endDate || todayISO();
        if (!next.drawingNo) next.drawingNo = makeDrawingNo(next.sno);
        next.jobCardLink = `jobcard:${next.id}`;
      } else if (next.sentToProduction !== 'Sent to Production') {
        next.endDate = '';
      }
    }
  }

  next.updatedAt = new Date().toISOString();
  dbCache.designItems[idx] = next;

  if (feedbackChanged) {
    dbCache.feedbackLogs.unshift({
      id: makeId('flog'),
      itemId: next.id,
      sno: next.sno,
      clientName: next.clientName,
      item: next.item,
      oldFeedback: prev.feedback || '-',
      newFeedback: next.feedback || '-',
      changedBy: s.name,
      createdByUid: s.uid,
      createdAt: new Date().toISOString(),
    });
    if (dbCache.feedbackLogs.length > 500) {
      dbCache.feedbackLogs = dbCache.feedbackLogs.slice(0, 500);
    }
  }

  await persistDb();
  res.json({ item: next });
});

app.post('/api/design-items/:id/revisions', requireAuth, async (req: AuthedRequest, res) => {
  const s = req.session!;
  if (!(s.isSuperAdmin || s.fullAccess || s.drafting)) {
    res.status(403).json({ error: 'Drafting permission required.' });
    return;
  }
  const item = dbCache.designItems.find((i) => i.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Design item not found.' });
    return;
  }
  if (item.attachmentUrl && !canManageDrafting(s)) {
    res.status(403).json({ error: 'Only Admin or Drafting Admin can replace existing drawings.' });
    return;
  }
  const url = cleanStr(req.body?.url, 2000);
  if (!url || !isSafeUrl(url)) {
    res.status(400).json({ error: 'Please provide a valid https:// or http:// link.' });
    return;
  }
  const stageRaw = cleanStr(req.body?.stage, 20);
  const stage = VALID_STAGES.includes(stageRaw) ? stageRaw : 'Original';
  const entry: AttachmentHistoryEntry = {
    name: cleanStr(req.body?.name, 255) || 'Drawing',
    url,
    stage,
    timestamp: new Date().toISOString(),
  };
  item.attachmentHistory = [...(item.attachmentHistory || []), entry].slice(-20);
  item.attachmentUrl = entry.url;
  item.attachmentName = entry.name;
  item.attachmentStage = entry.stage;
  if (item.sentToProduction !== 'Sent to Production') {
    item.drawingStatus = 'Completed';
  }
  item.updatedAt = new Date().toISOString();
  await persistDb();
  res.json({ item });
});

app.delete('/api/design-items/:id/revisions/latest', requireAuth, async (req: AuthedRequest, res) => {
  const s = req.session!;
  if (!canManageDrafting(s)) {
    res.status(403).json({ error: 'Only Admin or Drafting Admin can remove drawing revisions.' });
    return;
  }
  const item = dbCache.designItems.find((i) => i.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Design item not found.' });
    return;
  }
  const hist = [...(item.attachmentHistory || [])];
  hist.pop();
  const prev = hist.length ? hist[hist.length - 1] : null;
  item.attachmentHistory = hist;
  item.attachmentUrl = prev?.url || '';
  item.attachmentName = prev?.name || '';
  item.attachmentStage = prev?.stage || '';
  item.updatedAt = new Date().toISOString();
  await persistDb();
  res.json({ item });
});

app.delete('/api/design-items/:id', requireAuth, async (req: AuthedRequest, res) => {
  const s = req.session!;
  if (!canDeleteDesign(s)) {
    res.status(403).json({ error: 'Delete permission required.' });
    return;
  }
  const idx = dbCache.designItems.findIndex((i) => i.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Design item not found.' });
    return;
  }
  dbCache.designItems.splice(idx, 1);
  await persistDb();
  res.json({ ok: true });
});

app.get('/api/feedback-logs', requireAuth, (req: AuthedRequest, res) => {
  if (!canReadDesign(req.session!)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const max = Math.min(300, Math.max(10, Number(req.query.limit || 150)));
  res.json({ logs: dbCache.feedbackLogs.slice(0, max) });
});

app.post('/api/migrate/from-firestore', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  const s = req.session!;
  const now = new Date().toISOString();
  const body = req.body || {};

  let inquiriesAdded = 0;
  let designItemsAdded = 0;
  let feedbackLogsAdded = 0;

  // Merge settings (leadSources & companyName)
  if (body.settings && typeof body.settings === 'object') {
    const incomingSources = Array.isArray(body.settings.leadSources)
      ? body.settings.leadSources
          .map((x: unknown) => cleanStr(x, 80))
          .filter((x: string) => x.length > 0)
      : [];
    const existingSet = new Set(dbCache.settings.leadSources.map((x) => x.toLowerCase()));
    incomingSources.forEach((src: string) => {
      if (!existingSet.has(src.toLowerCase()) && dbCache.settings.leadSources.length < 60) {
        dbCache.settings.leadSources.push(src);
        existingSet.add(src.toLowerCase());
      }
    });
  }

  // Merge inquiries (deduplicate by id)
  const existingInqIds = new Set(dbCache.inquiries.map((i) => i.id));
  const rawInquiries = Array.isArray(body.inquiries) ? body.inquiries.slice(0, 2000) : [];
  let maxInqSno = dbCache.settings.nextInquirySno - 1;
  for (const r of rawInquiries) {
    if (!r || typeof r !== 'object') continue;
    const id = cleanStr(r.id, 128) || makeId('inq');
    if (existingInqIds.has(id)) continue;
    const clientName = cleanStr(r.clientName, 200);
    const contactNumber = normalizePhone(r.contactNumber);
    if (!clientName || !PHONE_REGEX.test(contactNumber)) continue;

    const sNo = Number(r.sNo) >= 1 ? Math.floor(Number(r.sNo)) : maxInqSno + 1;
    if (sNo > maxInqSno) maxInqSno = sNo;
    const statusRaw = cleanStr(r.status, 30);
    const status = VALID_INQUIRY_STATUSES.includes(statusRaw) ? statusRaw : '';
    const boqUrl = cleanStr(r.boqAttachmentUrl, 2000);
    const piUrl = cleanStr(r.piAttachmentUrl, 2000);
    const validBoq = boqUrl && isSafeUrl(boqUrl) ? boqUrl : '';
    const validPi = piUrl && isSafeUrl(piUrl) ? piUrl : '';
    const pocRaw = cleanStr(r.pocNumber, 30);
    const pocNumber = pocRaw ? normalizePhone(pocRaw) : '';

    dbCache.inquiries.push({
      id,
      sNo,
      clientName,
      contactNumber,
      email: cleanStr(r.email, 120),
      leadSource: cleanStr(r.leadSource, 100),
      submitter: cleanStr(r.submitter, 80) || s.name,
      status,
      boqFinalization: validBoq ? 'Yes' : 'No',
      boqAttachmentUrl: validBoq,
      boqAttachmentName: cleanStr(r.boqAttachmentName, 255),
      piShared: validPi ? 'Yes' : 'No',
      piAttachmentUrl: validPi,
      piAttachmentName: cleanStr(r.piAttachmentName, 255),
      boqSharedDesign: cleanStr(r.boqSharedDesign, 80),
      projectCode: cleanStr(r.projectCode, 20) || (status === 'Won' ? makeProjectCode(sNo) : ''),
      pocName: cleanStr(r.pocName, 160),
      pocNumber: PHONE_REGEX.test(pocNumber) ? pocNumber : '',
      entryDate: cleanStr(r.entryDate, 40) || now,
      createdByUid: s.uid,
      createdAt: now,
      updatedAt: now,
    });
    existingInqIds.add(id);
    inquiriesAdded++;
  }
  if (maxInqSno + 1 > dbCache.settings.nextInquirySno) {
    dbCache.settings.nextInquirySno = maxInqSno + 1;
  }

  // Merge designItems (deduplicate by id)
  const existingItemIds = new Set(dbCache.designItems.map((d) => d.id));
  const rawItems = Array.isArray(body.designItems) ? body.designItems.slice(0, 3000) : [];
  let maxDesignSno = dbCache.settings.nextDesignSno - 1;
  for (const r of rawItems) {
    if (!r || typeof r !== 'object') continue;
    const id = cleanStr(r.id, 128) || makeId('ditem');
    if (existingItemIds.has(id)) continue;
    const itemName = cleanStr(r.item, 200);
    const projectCode = cleanStr(r.projectCode, 20);
    if (!itemName || !projectCode) continue;

    const sno = Number(r.sno) >= 1 ? Math.floor(Number(r.sno)) : maxDesignSno + 1;
    if (sno > maxDesignSno) maxDesignSno = sno;
    const qtyNum = r.qty === null || r.qty === '' || r.qty === undefined ? null : Number(r.qty);
    const priorityRaw = cleanStr(r.priority, 20);
    const finishesRaw = cleanStr(r.finishes, 20);
    const holdRaw = cleanStr(r.holdStatus, 20);
    const dwgStatusRaw = cleanStr(r.drawingStatus, 20);
    const fbRaw = cleanStr(r.feedback, 20);
    const prodRaw = cleanStr(r.sentToProduction, 30);
    const assignTo = cleanStr(r.assignTo, 80);
    const attUrl = cleanStr(r.attachmentUrl, 2000);
    const validAttUrl = attUrl && isSafeUrl(attUrl) ? attUrl : '';

    const history: AttachmentHistoryEntry[] = [];
    if (Array.isArray(r.attachmentHistory)) {
      for (const h of r.attachmentHistory.slice(-20)) {
        if (!h?.url || !isSafeUrl(h.url)) continue;
        history.push({
          name: cleanStr(h.name, 255) || 'Drawing',
          url: cleanStr(h.url, 2000),
          stage: VALID_STAGES.includes(h.stage) ? h.stage : 'Original',
          timestamp: cleanStr(h.timestamp, 40) || now,
        });
      }
    }

    const images: ItemImageEntry[] = [];
    if (Array.isArray(r.itemImages)) {
      for (const img of r.itemImages.slice(0, 5)) {
        if (!img?.url || !isSafeUrl(img.url)) continue;
        images.push({
          id: cleanStr(img.id, 60) || makeId('img'),
          name: cleanStr(img.name, 120) || 'Image',
          url: cleanStr(img.url, 2000),
        });
      }
    }

    dbCache.designItems.push({
      id,
      sno,
      projectCode,
      clientName: cleanStr(r.clientName, 200),
      dispatchDate: cleanStr(r.dispatchDate, 20),
      area: cleanStr(r.area, 120),
      item: itemName,
      qty: qtyNum !== null && Number.isFinite(qtyNum) ? qtyNum : null,
      finishes: VALID_FINISHES.includes(finishesRaw) ? finishesRaw : 'Not Selected',
      startDwg: assignTo ? 'Start' : 'Not Started',
      assignTo,
      drawingStatus: VALID_DRAWING_STATUSES.includes(dwgStatusRaw) ? dwgStatusRaw : 'Not Started',
      feedback: VALID_FEEDBACKS.includes(fbRaw) ? fbRaw : '',
      checkedBy: cleanStr(r.checkedBy, 80),
      startDate: cleanStr(r.startDate, 20),
      endDate: cleanStr(r.endDate, 20),
      sentToProduction: VALID_PRODUCTION.includes(prodRaw) ? prodRaw : 'Select',
      remark: cleanStr(r.remark, 500),
      designer: cleanStr(r.designer, 80),
      feedbackDate: cleanStr(r.feedbackDate, 40),
      drawingNo: cleanStr(r.drawingNo, 40),
      jobCardLink: cleanStr(r.jobCardLink, 2000),
      comments: cleanStr(r.comments, 1000),
      priority: VALID_PRIORITIES.includes(priorityRaw) ? priorityRaw : 'Medium',
      itemDispatchDate: cleanStr(r.itemDispatchDate, 20),
      holdStatus: VALID_HOLDS.includes(holdRaw) ? holdRaw : 'Active',
      designerCheck: Boolean(r.designerCheck),
      attachmentUrl: validAttUrl,
      attachmentName: cleanStr(r.attachmentName, 255),
      attachmentStage: cleanStr(r.attachmentStage, 20),
      attachmentHistory: history,
      itemImages: images,
      createdByUid: s.uid,
      createdAt: now,
      updatedAt: now,
    });
    existingItemIds.add(id);
    designItemsAdded++;
  }
  if (maxDesignSno + 1 > dbCache.settings.nextDesignSno) {
    dbCache.settings.nextDesignSno = maxDesignSno + 1;
  }

  // Merge feedbackLogs (deduplicate by id)
  const existingLogIds = new Set(dbCache.feedbackLogs.map((l) => l.id));
  const rawLogs = Array.isArray(body.feedbackLogs) ? body.feedbackLogs.slice(0, 500) : [];
  for (const r of rawLogs) {
    if (!r || typeof r !== 'object') continue;
    const id = cleanStr(r.id, 128) || makeId('flog');
    if (existingLogIds.has(id)) continue;
    dbCache.feedbackLogs.push({
      id,
      itemId: cleanStr(r.itemId, 128),
      sno: Number(r.sno) || 0,
      clientName: cleanStr(r.clientName, 200),
      item: cleanStr(r.item, 200),
      oldFeedback: cleanStr(r.oldFeedback, 40) || '-',
      newFeedback: cleanStr(r.newFeedback, 40) || '-',
      changedBy: cleanStr(r.changedBy, 80) || 'Admin',
      createdByUid: s.uid,
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : now,
    });
    existingLogIds.add(id);
    feedbackLogsAdded++;
  }

  dbCache.settings.updatedAt = now;
  await persistDb();
  res.json({ inquiriesAdded, designItemsAdded, feedbackLogsAdded });
});

// Unknown API routes return JSON 404
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ============ FRONTEND MOUNT ============
async function startServer(): Promise<void> {
  await initDb();

  const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(DIST_DIR);
  const useViteDev = process.env.NODE_ENV !== 'production';

  if (useViteDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (isProd) {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ottimo Disegni Portal running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
