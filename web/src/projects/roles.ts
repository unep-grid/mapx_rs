// SPDX-License-Identifier: GPL-3.0-or-later
import type { MessageKey } from '@/i18n/translate';

import type { ProjectRole } from './api';

/** Role names of the legacy dictionary; root reads as administrator (board 08). */
export const ROLE_LABEL: Record<ProjectRole, MessageKey> = {
  admin: 'admin',
  publisher: 'publisher',
  member: 'member',
  guest: 'app_role_guest',
};
