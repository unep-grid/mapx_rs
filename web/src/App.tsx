// SPDX-License-Identifier: GPL-3.0-or-later
import { Button } from '@/components/ui/button';

export function App() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-4">
      <h1 className="text-2xl font-semibold">MapX</h1>
      <Button type="button">Get started</Button>
    </main>
  );
}
