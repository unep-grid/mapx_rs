// SPDX-License-Identifier: GPL-3.0-or-later
import { EditorView } from '@codemirror/view';
import { act, render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { CodeEditor } from './code-editor';

const editorOf = () => {
  const el = document.querySelector<HTMLElement>('.cm-editor');
  const view = el ? EditorView.findFromDOM(el) : null;
  if (!view) throw new Error('no editor');
  return view;
};

describe('CodeEditor', () => {
  it('shows the code, named, and reports edits', async () => {
    const onChange = vi.fn();
    render(<CodeEditor value="return {};" onChange={onChange} label="Your script" />);
    const area = screen.getByRole('textbox', { name: 'Your script' });
    expect(area).toHaveTextContent('return {};');
    act(() => editorOf().dispatch({ changes: { from: 0, insert: '// a\n' } }));
    expect(onChange).toHaveBeenLastCalledWith('// a\nreturn {};');
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('follows a value from outside, and can be read-only', () => {
    const onChange = vi.fn();
    const { rerender } = render(<CodeEditor value="a" onChange={onChange} label="Code" readOnly />);
    rerender(<CodeEditor value="b" onChange={onChange} label="Code" readOnly />);
    expect(editorOf().state.doc.toString()).toBe('b');
    expect(editorOf().state.readOnly).toBe(true);
  });
});
