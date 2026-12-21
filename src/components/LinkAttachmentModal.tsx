import { useEffect, useState } from 'react';
import { Link2, X } from 'lucide-react';
import { AttachmentStage, STAGE_OPTIONS } from '../types';
import { isSafeUrl } from '../lib/helpers';

export function LinkAttachmentModal({
  open,
  title,
  initialName,
  initialUrl,
  showStage,
  defaultStage,
  onSave,
  onClose,
}: {
  open: boolean;
  title: string;
  initialName?: string;
  initialUrl?: string;
  showStage?: boolean;
  defaultStage?: AttachmentStage;
  onSave: (data: { name: string; url: string; stage: AttachmentStage }) => Promise<void> | void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName || '');
  const [url, setUrl] = useState(initialUrl || '');
  const [stage, setStage] = useState<AttachmentStage>(defaultStage || 'Original');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(initialName || '');
      setUrl(initialUrl || '');
      setStage(defaultStage || 'Original');
      setError('');
    }
  }, [open, initialName, initialUrl, defaultStage]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanUrl = url.trim();
    if (!isSafeUrl(cleanUrl)) {
      setError('Please enter a valid https:// or http:// link.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      await onSave({
        name: name.trim() || 'Attachment',
        url: cleanUrl,
        stage,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save link');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[140] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-md p-5"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-violet-700" />
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              File Label
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. BOQ Final Rev 1.pdf"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-violet-600"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              File URL (Drive / Dropbox / Web Link) *
            </label>
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://drive.google.com/..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-violet-600"
            />
          </div>
          {showStage && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Revision Tag
              </label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as AttachmentStage)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-violet-600"
              >
                {STAGE_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}
          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 mt-5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Attachment'}
          </button>
        </div>
      </form>
    </div>
  );
}
