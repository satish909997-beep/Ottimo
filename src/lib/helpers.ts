import * as XLSX from 'xlsx';
import { PHONE_REGEX } from '../types';

export function normalizePhone(v: string | number | undefined | null): string {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

export function isValidPhone(v: string | number | undefined | null): boolean {
  return PHONE_REGEX.test(normalizePhone(v));
}

export function isSafeUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'doc';
  return `${cleanPrefix}_${Date.now().toString(36)}_${rand}`;
}

export function makeProjectCode(sNo: number): string {
  return `OT${String(Number(sNo) || 0).padStart(3, '0')}`;
}

export function makeDrawingNo(sno: number): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `BS/${yy}/${mm}/${String(Number(sno) || 0).padStart(2, '0')}`;
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatDateDisplay(v: string | undefined | null): string {
  if (!v) return '';
  const s = String(v).trim();
  // YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    return `${iso[3].padStart(2, '0')}/${iso[2].padStart(2, '0')}/${iso[1]}`;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

export function toInputDate(v: string | undefined | null): string {
  if (!v) return '';
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getYearMonth(v: string | undefined | null): string {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(ym: string): string {
  if (!ym || !ym.includes('-')) return ym;
  const [y, m] = ym.split('-');
  const d = new Date(Number(y), Number(m) - 1, 1);
  if (Number.isNaN(d.getTime())) return ym;
  return d.toLocaleString('en-IN', { month: 'short', year: 'numeric' });
}

export function exportToXlsx(
  fileName: string,
  sheets: { name: string; rows: Record<string, string | number | boolean | null | undefined>[] }[]
): void {
  const wb = XLSX.utils.book_new();
  sheets.forEach((sheet) => {
    const safeName = sheet.name.slice(0, 31).replace(/[:\\/?*\[\]]/g, ' ');
    const ws = XLSX.utils.json_to_sheet(sheet.rows.length ? sheet.rows : [{ Info: 'No rows' }]);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  });
  XLSX.writeFile(wb, `${fileName}_${todayISO()}.xlsx`);
}

export async function parseSpreadsheetFile(file: File): Promise<Record<string, unknown>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], {
    defval: '',
    raw: false,
  });
}

export function generateTempId(prefix = 'img'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function parseErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && parsed.error) {
      if (parsed.error.includes('Quota exceeded')) {
        return 'Database daily quota exceeded. It resets at midnight Pacific.';
      }
      if (parsed.error.includes('Missing or insufficient permissions')) {
        return 'You do not have permission for this action.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error string
  }
  return raw || 'Something went wrong';
}
