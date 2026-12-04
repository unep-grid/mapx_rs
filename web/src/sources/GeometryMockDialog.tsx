// SPDX-License-Identifier: GPL-3.0-or-later
// Mock geometry editor dialog (GeoJSON) implementing `GeometryEditorProps`.
// Validates the full end-to-end geometry pipeline (geometry lock, developer
// ACL, PostGIS ST_GeomFromGeoJSON/ST_Multi, live WS broadcast); M6 will swap
// in the interactive map Draw tool behind the same `GeometryEditorProps`.
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { GeometryEditorProps, SourceFeatureResponse } from './types';

const SAMPLE_POINT = {
  type: 'Point',
  coordinates: [6.1432, 46.2044],
};

const SAMPLE_POLYGON = {
  type: 'Polygon',
  coordinates: [
    [
      [6.1, 46.15],
      [6.2, 46.15],
      [6.2, 46.25],
      [6.1, 46.25],
      [6.1, 46.15],
    ],
  ],
};

export function GeometryMockDialog({
  open,
  projectId,
  sourceId,
  gid,
  geomSimpleType,
  onSave,
  onCancel,
}: GeometryEditorProps) {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetch(
      `/api/projects/${encodeURIComponent(projectId)}/sources/${encodeURIComponent(sourceId)}/features/${gid}`,
      { credentials: 'same-origin' },
    )
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as SourceFeatureResponse;
      })
      .then((feat) => {
        if (cancelled) return;
        setText(feat.geom ? JSON.stringify(feat.geom, null, 2) : '');
        setError(null);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : 'Failed to load feature');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, projectId, sourceId, gid]);

  async function handleSave() {
    setError(null);
    const trimmed = text.trim();
    let parsed: Record<string, unknown> | null = null;
    if (trimmed !== '') {
      try {
        const obj: unknown = JSON.parse(trimmed);
        if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
          setError('GeoJSON must be a JSON object (Geometry or Feature), or empty to clear.');
          return;
        }
        parsed = obj as Record<string, unknown>;
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : 'Invalid JSON');
        return;
      }
    }
    setSaving(true);
    try {
      await onSave(parsed);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to save geometry');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && onCancel()}>
      <DialogContent className="max-w-xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>
            Edit geometry — {sourceId} #{gid}
          </DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          <p className="text-small text-muted-foreground">
            Temporary GeoJSON editor (mock for M6 Draw tool). Lock scope:{' '}
            <code className="text-foreground">geometry</code>
            {geomSimpleType ? ` · ${geomSimpleType}` : ''}. Leave empty to clear geometry.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => setText(JSON.stringify(SAMPLE_POINT, null, 2))}
              disabled={loading || saving}>
              Sample Point (Geneva)
            </Button>
            <Button
              type="button"
              onClick={() => setText(JSON.stringify(SAMPLE_POLYGON, null, 2))}
              disabled={loading || saving}>
              Sample Polygon
            </Button>
            <Button type="button" onClick={() => setText('')} disabled={loading || saving}>
              Clear
            </Button>
          </div>
          <textarea
            aria-label="GeoJSON geometry"
            className="min-h-56 w-full rounded-sm border border-border bg-background p-2 font-mono text-small text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            value={loading ? 'Loading feature…' : text}
            onChange={(e) => setText(e.target.value)}
            disabled={loading || saving}
            spellCheck={false}
          />
          {error && (
            <p role="alert" className="text-small text-destructive">
              {error}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => void handleSave()}
            disabled={loading || saving}>
            {saving ? 'Saving…' : 'Save geometry'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
