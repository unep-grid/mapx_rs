// SPDX-License-Identifier: GPL-3.0-or-later
// A code editor (CodeMirror 6, MIT; legacy used Monaco) for the windows
// that edit code: line numbers, JavaScript highlighting, search, folding,
// bracket matching, undo history. Coloured by the MapX tokens (code-editor.css); named for
// assistive technologies by `label`. The document follows `value` when it
// changes from outside (a read again); typing reports through `onChange`.
// Loaded only by the windows that use it (its own chunk).
import { javascript } from '@codemirror/lang-javascript';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';

import './code-editor.css';

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** The accessible name of the editing area. */
  label: string;
  readOnly?: boolean;
}

export function CodeEditor({ value, onChange, label, readOnly = false }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const report = useRef(onChange);
  // Reconfigured in place when the props change (the document and selection stay).
  const access = useRef(new Compartment());
  const name = useRef(new Compartment());
  // The latest callback, for the editor made once.
  useEffect(() => {
    report.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          javascript(),
          access.current.of(EditorState.readOnly.of(readOnly)),
          name.current.of(EditorView.contentAttributes.of({ 'aria-label': label })),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) report.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
    // The editor is made once; `value`, `label` and `readOnly` follow below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    view.current?.dispatch({
      effects: [
        access.current.reconfigure(EditorState.readOnly.of(readOnly)),
        name.current.reconfigure(EditorView.contentAttributes.of({ 'aria-label': label })),
      ],
    });
  }, [readOnly, label]);

  // A value from outside (another read): the document follows, the cursor stays in range.
  useEffect(() => {
    const editor = view.current;
    if (!editor || editor.state.doc.toString() === value) return;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
  }, [value]);

  return (
    <div
      ref={host}
      data-slot="code-editor"
      className="mx-code-editor h-full min-h-0 overflow-hidden"
    />
  );
}
