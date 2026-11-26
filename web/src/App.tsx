// SPDX-License-Identifier: GPL-3.0-or-later
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/context';
import { LanguageSwitcher } from '@/i18n/LanguageSwitcher';

export function App() {
  const { t } = useI18n();
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-4">
      <LanguageSwitcher />
      <h1 className="text-2xl font-semibold">{t('brand')}</h1>
      <Button type="button">{t('app_get_started')}</Button>
    </main>
  );
}
