// SPDX-License-Identifier: GPL-3.0-or-later
// Plain text of legacy HTML (view abstracts, source notes): MapX 1 stored
// some texts as HTML (`<br>`, `<b>`, links). Parsed in an inert document
// (DOMParser: no script runs, nothing loads), line breaks kept, tags gone.
// Never inserted as HTML.

const BLOCK = /^(?:p|div|li|h[1-6]|tr|ul|ol|table|blockquote|section)$/i;

export function htmlToText(input: string): string {
  if (!/[<&]/.test(input)) return input;
  const doc = new DOMParser().parseFromString(`<body>${input}</body>`, 'text/html');
  let out = '';
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent ?? '';
      return;
    }
    if (!(node instanceof Element)) return;
    if (/^(?:script|style|template)$/i.test(node.tagName)) return;
    if (node.tagName === 'BR') {
      out += '\n';
      return;
    }
    const block = BLOCK.test(node.tagName);
    if (block && out && !out.endsWith('\n')) out += '\n';
    for (const child of node.childNodes) walk(child);
    if (block && !out.endsWith('\n')) out += '\n';
  };
  walk(doc.body);
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
