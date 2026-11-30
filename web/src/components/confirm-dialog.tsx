// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * ConfirmDialog: clean modal confirmation built on Dialog. Replaces inline
 * confirmation banners (such as unsaved-changes bars or inline table prompts)
 * with a consistent modal experience and left-aligned footer actions.
 */
import { useRef } from 'react';
import type * as React from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description: React.ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  /** When true, styles the confirm action as destructive and focuses Cancel first. */
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  cancelLabel,
  confirmLabel,
  destructive = false,
  busy = false,
  onConfirm,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent
        role="alertdialog"
        onOpenAutoFocus={(e) => {
          if (destructive) {
            e.preventDefault();
            cancelRef.current?.focus();
          }
        }}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{description}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <p className="text-body text-foreground">{description}</p>
        </DialogBody>
        <DialogFooter>
          <Button ref={cancelRef} type="button" disabled={busy} onClick={() => onOpenChange(false)}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'primary'}
            disabled={busy}
            onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
