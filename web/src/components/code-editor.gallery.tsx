// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';

import { CodeEditor } from './code-editor';

function EditorExample() {
  // #region editor
  const [code, setCode] = useState('function onInit(el) {\n  el.innerText = "Hello MapX";\n}\n');
  return (
    <div className="h-48">
      <CodeEditor label="Your script" value={code} onChange={setCode} />
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'code-editor',
  name: 'Code editor',
  group: 'Forms',
  status: 'stable',
  file: 'components/code-editor.tsx',
  purpose: 'Edit code or JSON: CodeMirror 6, themed by the MapX tokens.',
  use: ['Custom code views, story JSON, style JSON: in their own window.'],
  dontUse: ['Plain text: use TextField multiline.'],
  a11y: [
    'A named textbox (label); Tab moves focus out (no tab trap), Escape then Tab too.',
    'Read only: readOnly, still selectable.',
  ],
  tokens: ['code-editor.css: background, foreground, ring, muted'],
  decision: {
    choice: 'CodeMirror 6, themed only through code-editor.css with the MapX tokens.',
    why: 'One editor for every code and JSON field; colours come from the theme, never inline. It reads the whole document on each change: very large texts belong in a worker-backed view, not here.',
  },
  exports: ['CodeEditorProps', 'CodeEditor'],
  examples: [{ id: 'editor', title: 'A script', render: () => <EditorExample /> }],
});
