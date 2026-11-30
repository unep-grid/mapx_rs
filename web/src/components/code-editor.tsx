// SPDX-License-Identifier: GPL-3.0-or-later
// A code editor (CodeMirror 6, MIT; legacy used Monaco) for the windows
// that edit code: line numbers, JavaScript highlighting, search, folding,
// bracket matching, undo history. Coloured by the MapX tokens; named for
// assistive technologies by `label`. The document follows `value` when it
// changes from outside (a read again); typing reports through `onChange`.
// Loaded only by the windows that use it (its own chunk).
import { javascript } from '@codemirror/lang-javascript';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';

const theme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--mx_ui_text)',
    backgroundColor: 'var(--mx_ui_background)',
    fontSize: '13px',
  },
  '&.cm-focused': { outline: '2px solid var(--mx_ui_input_accent)', outlineOffset: '-2px' },
  '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
  '.cm-content': { caretColor: 'var(--mx_ui_text)' },
  '.cm-gutters': {
    backgroundColor: 'var(--mx_ui_background_faded)',
    color: 'var(--mx_ui_text_faded)',
    border: 'none',
  },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--mx_ui_background_faded)' },
});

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
          theme,
          EditorState.readOnly.of(readOnly),
          EditorView.contentAttributes.of({ 'aria-label': label }),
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
    // The editor is made once; `value` follows below, `label` and `readOnly` are fixed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A value from outside (another read): the document follows, the cursor stays in range.
  useEffect(() => {
    const editor = view.current;
    if (!editor || editor.state.doc.toString() === value) return;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
  }, [value]);

  return <div ref={host} data-slot="code-editor" className="h-full min-h-0 overflow-hidden" />;
}
