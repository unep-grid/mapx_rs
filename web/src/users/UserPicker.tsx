// SPDX-License-Identifier: GPL-3.0-or-later
// The user picker (D-24): members of a project chosen in the library search
// browser, searched on the server (thousands), told apart by their role.
import { useMemo } from 'react';

import { panelIcons } from '@/components/icons';
import { SearchPicker } from '@/components/picker-field';
import type { SearchPage, SearchRequest, SearchResolver } from '@/components/search-browser';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';

import { MEMBER_ROLES, type MemberFacets, type MemberItem, type MemberRole } from './search';

const ROLE_LABEL: Record<MemberRole, MessageKey> = {
  member: 'project_role_member',
  publisher: 'project_role_publisher',
  admin: 'project_role_admin',
};

export interface UserPickerProps {
  label: string;
  value: readonly MemberItem[];
  onChange: (value: MemberItem[]) => void;
  /**
   * The search of the list to choose in (members of a project); the same
   * function while the list is the same.
   */
  search: (
    request: SearchRequest,
    signal: AbortSignal,
  ) => Promise<SearchPage<MemberItem, MemberFacets>>;
  hint?: string;
  error?: string;
  disabled?: boolean;
  /** The caller may not search the members: the chosen ones are only removed. */
  removeOnly?: boolean;
}

/** A form field that picks members in the search browser. */
export function UserPicker({
  label,
  value,
  onChange,
  search,
  hint,
  error,
  disabled,
  removeOnly,
}: UserPickerProps) {
  const { t } = useI18n();
  const resolver = useMemo<SearchResolver<MemberItem, MemberFacets>>(
    () => ({
      search,
      row: (u) => ({
        id: u.id,
        title: u.email ?? t('app_view_edit_user', { id: u.id }),
        icon: panelIcons.login,
        meta: u.role ? [t(ROLE_LABEL[u.role])] : [],
      }),
      filters: (f) => [
        {
          kind: 'select',
          id: 'role',
          label: t('app_user_filter_role'),
          options: MEMBER_ROLES.map((r) => ({
            value: r,
            label: t(ROLE_LABEL[r]),
            count: f?.roles[r] ?? 0,
          })),
        },
      ],
    }),
    [search, t],
  );
  return (
    <SearchPicker
      multiple
      label={label}
      resolver={resolver}
      value={value}
      onChange={onChange}
      windowTitle={t('app_user_select')}
      searchPlaceholder={t('app_view_edit_search_members')}
      hint={hint}
      error={error}
      disabled={disabled}
      removeOnly={removeOnly}
    />
  );
}
