// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { decodeSearchConfig, requestExample, SearchApiDialog } from './SearchApiDialog';

const CONFIG = {
  url: 'http://search.example',
  key: 'k123',
  index: 'views_{language}',
  languages: ['en', 'fr'],
};

describe('SearchApiDialog', () => {
  it('decodes the configuration and writes a request for the language', () => {
    expect(decodeSearchConfig({ ...CONFIG, primaryKey: 'view_id' })).toEqual(CONFIG);
    expect(decodeSearchConfig({ url: 'x' })).toBeNull();
    expect(requestExample(CONFIG, 'fr')).toContain(
      "'http://search.example/indexes/views_fr/search'",
    );
    expect(requestExample(CONFIG, 'zz')).toContain('views_en');
  });

  it('shows the host, the search-only key and the index, then a request example', async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify(CONFIG)));
    render(<SearchApiDialog open onOpenChange={() => {}} fetchFn={fetchFn} />);
    expect(await screen.findByLabelText('Search engine API key')).toHaveValue('k123');
    expect(screen.getByLabelText('Search engine API host')).toHaveValue('http://search.example');
    expect(screen.getByText(/Bearer k123/)).toBeInTheDocument();
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/search/config',
      expect.objectContaining({ credentials: 'same-origin' }),
    );
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('says when the search engine is not available', async () => {
    render(
      <SearchApiDialog
        open
        onOpenChange={() => {}}
        fetchFn={vi.fn(async () => new Response('{}', { status: 503 }))}
      />,
    );
    expect(await screen.findByText('The search engine is not available.')).toBeInTheDocument();
  });
});
