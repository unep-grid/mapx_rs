// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useContext } from 'react';
import type * as React from 'react';

import { Slider } from '@/components/ui/slider';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { I18nContext } from '@/i18n/context';
import type { Language } from '@/i18n/languages';

import { AppProviders } from './app-providers';

function WithLanguage({ language, children }: { language: Language; children: React.ReactNode }) {
  const base = useContext(I18nContext);
  return (
    <I18nContext value={{ ...base, language, requestedLanguage: language }}>
      <AppProviders>{children}</AppProviders>
    </I18nContext>
  );
}

function Example() {
  return (
    <>
      <Tabs defaultValue="a">
        <TabsList aria-label="Panels">
          <TabsTrigger value="a">First</TabsTrigger>
          <TabsTrigger value="b">Second</TabsTrigger>
          <TabsTrigger value="c">Third</TabsTrigger>
        </TabsList>
      </Tabs>
      <Slider aria-label="Opacity" defaultValue={[50]} step={10} />
    </>
  );
}

describe('AppProviders reading direction', () => {
  it.each([
    ['en', 'ArrowRight', '60'],
    ['ar', 'ArrowLeft', '60'],
    ['fa', 'ArrowLeft', '60'],
  ] as const)('%s: %s moves forward in tabs and up in a slider', async (language, key, value) => {
    render(
      <WithLanguage language={language}>
        <Example />
      </WithLanguage>,
    );
    const first = screen.getByRole('tab', { name: 'First' });
    first.focus();
    fireEvent.keyDown(first, { key });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Second' })).toHaveFocus());
    const thumb = screen.getByRole('slider', { name: 'Opacity' });
    fireEvent.keyDown(thumb, { key });
    expect(thumb).toHaveAttribute('aria-valuenow', value);
  });
});
