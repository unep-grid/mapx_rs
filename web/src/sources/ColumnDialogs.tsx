// SPDX-License-Identifier: GPL-3.0-or-later
// Dialogs for column schema operations (add, rename, duplicate) and geometry
// validation/repair in the multi-user source table editor. Built exclusively
// from /gallery components.
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import type { GeomValidationReport } from './ws-client';

const SQL_COLUMN_TYPES = [
  { value: 'text', label: 'Text (text)' },
  { value: 'integer', label: 'Integer (integer)' },
  { value: 'bigint', label: 'Big integer (bigint)' },
  { value: 'double precision', label: 'Float (double precision)' },
  { value: 'numeric', label: 'Numeric (numeric)' },
  { value: 'boolean', label: 'Boolean (boolean)' },
  { value: 'date', label: 'Date (date)' },
  { value: 'timestamptz', label: 'Timestamp (timestamptz)' },
  { value: 'jsonb', label: 'JSON (jsonb)' },
] as const;

const COL_NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;

export function AddColumnDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (column: string, pgType: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [pgType, setPgType] = useState('text');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = name.trim().toLowerCase();
    if (!COL_NAME_RE.test(cleaned)) {
      setError('Use lowercase letters, digits, and underscores (starting with a letter).');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSubmit(cleaned, pgType);
      setName('');
      setPgType('text');
      onOpenChange(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to add column');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-w-md" aria-describedby={undefined}>
        <form onSubmit={(e) => void handleSubmit(e)}>
          <DialogHeader>
            <DialogTitle>Add column</DialogTitle>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-small">
              <span className="font-medium">Column name</span>
              <Input
                autoFocus
                placeholder="e.g. notes_2026"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={saving}
              />
            </label>
            <div className="flex flex-col gap-1 text-small">
              <span className="font-medium">Data type</span>
              <Select value={pgType} onValueChange={setPgType} disabled={saving}>
                <SelectTrigger aria-label="Column data type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SQL_COLUMN_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {error && (
              <p role="alert" className="text-small text-destructive">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving || !name.trim()}>
              {saving ? 'Adding…' : 'Add column'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ColumnNameDialog({
  open,
  mode,
  sourceColumn,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  mode: 'rename' | 'duplicate';
  sourceColumn: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (targetName: string) => Promise<void>;
}) {
  const [target, setTarget] = useState(
    mode === 'duplicate' ? `${sourceColumn}_copy` : sourceColumn,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = target.trim().toLowerCase();
    if (!COL_NAME_RE.test(cleaned)) {
      setError('Use lowercase letters, digits, and underscores (starting with a letter).');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSubmit(cleaned);
      onOpenChange(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-w-md" aria-describedby={undefined}>
        <form onSubmit={(e) => void handleSubmit(e)}>
          <DialogHeader>
            <DialogTitle>
              {mode === 'rename'
                ? `Rename column "${sourceColumn}"`
                : `Duplicate "${sourceColumn}"`}
            </DialogTitle>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-small">
              <span className="font-medium">New column name</span>
              <Input
                autoFocus
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                disabled={saving}
              />
            </label>
            {error && (
              <p role="alert" className="text-small text-destructive">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving || !target.trim()}>
              {saving ? 'Applying…' : mode === 'rename' ? 'Rename' : 'Duplicate'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function GeomValidationDialog({
  open,
  report,
  canRepair,
  repairing,
  onRepair,
  onOpenChange,
}: {
  open: boolean;
  report: GeomValidationReport | null;
  canRepair: boolean;
  repairing: boolean;
  onRepair: () => Promise<void>;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !repairing && onOpenChange(next)}>
      <DialogContent className="max-w-lg" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Geometry validation</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3 text-small">
          {report ? (
            <>
              <div className="grid grid-cols-2 gap-2 rounded-sm border border-border bg-muted/40 p-3">
                <div>Total rows: {report.total}</div>
                <div>Valid: {report.valid}</div>
                <div className={report.invalid > 0 ? 'font-semibold text-destructive' : ''}>
                  Invalid: {report.invalid}
                </div>
                <div>
                  Null / Empty: {report.nullCount} / {report.emptyCount}
                </div>
              </div>
              {report.samples.length > 0 && (
                <div className="max-h-48 overflow-auto rounded-sm border border-border p-2">
                  <ul className="flex flex-col gap-1 font-mono text-meta">
                    {report.samples.map((s) => (
                      <li key={s.gid}>
                        #{s.gid}: {s.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <p className="text-muted-foreground">Validating geometries…</p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)} disabled={repairing}>
            Close
          </Button>
          {report && report.invalid > 0 && canRepair && (
            <Button
              type="button"
              variant="primary"
              disabled={repairing}
              onClick={() => void onRepair()}>
              {repairing ? 'Repairing…' : `Repair ${report.invalid} invalid`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
