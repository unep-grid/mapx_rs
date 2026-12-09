#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Check the SPDX header of every tracked or new source file (docs/licensing.md).
# The header sits on line 1, or line 2 after a shebang (scripts) or
# <!doctype html> (HTML). Prints offending files; exit 1 if any.
set -u
cd "$(dirname "$0")/.." || exit 2

files=$(git ls-files --cached --others --exclude-standard -- \
  '*.rs' '*.ts' '*.tsx' '*.mts' '*.cts' '*.js' '*.jsx' '*.mjs' '*.cjs' \
  '*.css' '*.sql' '*.sh' '*.toml' '*.yml' '*.yaml' '*.html' \
  'Dockerfile' '*/Dockerfile') || { echo "git ls-files failed"; exit 2; }
[ -n "$files" ] || { echo "no source files found"; exit 2; }

bad=0
while IFS= read -r f; do
  case "$f" in
    (web/src/components/ui/* | web/src/mapx-style/*) id='MIT' ;;
    (*) id='GPL-3.0-or-later' ;;
  esac
  prologue=''
  case "$f" in
    (*.rs | *.ts | *.tsx | *.mts | *.cts | *.js | *.jsx | *.mjs | *.cjs) want="// SPDX-License-Identifier: $id" ;;
    (*.css) want="/* SPDX-License-Identifier: $id */" ;;
    (*.sql) want="-- SPDX-License-Identifier: $id" ;;
    (*.sh) want="# SPDX-License-Identifier: $id"; prologue='#!' ;;
    (*.html) want="<!-- SPDX-License-Identifier: $id -->"; prologue='<!doctype' ;;
    (*) want="# SPDX-License-Identifier: $id" ;;
  esac
  IFS= read -r line <"$f" || line=''
  if [ -n "$prologue" ]; then
    case "$line" in
      ("$prologue"*) { IFS= read -r _; IFS= read -r line; } <"$f" || line='' ;;
    esac
  fi
  [ "$line" = "$want" ] || { echo "$f"; bad=1; }
done <<LIST
$files
LIST
exit "$bad"
