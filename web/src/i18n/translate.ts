// SPDX-License-Identifier: GPL-3.0-or-later
// Typed translation keys and lookup. English is the base bundle: its keys are
// the only valid keys, and every other bundle falls back to it key by key.
import enBundle from './locales/en.json';

export const en: Readonly<typeof enBundle> = enBundle;

export type MessageKey = keyof typeof enBundle;
/** A language bundle: any subset of the English keys. */
export type Messages = Partial<Record<MessageKey, string>>;
export type Params = Record<string, string | number>;

const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;

/** Text of `key` in `messages`, else English; `{{name}}` filled from params. */
export function translate(key: MessageKey, messages: Messages, params?: Params): string {
  const text: string = messages[key] ?? en[key] ?? key;
  if (!params) return text;
  return text.replace(PLACEHOLDER, (whole, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : whole,
  );
}

/** Whether a key from outside (an API value) is a known message key. */
export function isMessageKey(key: string): key is MessageKey {
  return Object.hasOwn(en, key);
}
