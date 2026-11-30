// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { type ViewBadge, ViewBadgeIcon, ViewBadges } from './view-badge';

const LABELS: Record<ViewBadge, string> = {
  public: 'Public',
  shared: 'Shared',
  temporary: 'Temporary',
  local: 'Local',
  metadata: 'Metadata',
  issue: 'Metadata issue',
  editable: 'Editable',
  restricted: 'Restricted',
  stats: 'Stats',
};

describe('ViewBadgeIcon & ViewBadges', () => {
  it('renders a standalone static badge with its accessible name', async () => {
    const { container } = render(<ViewBadgeIcon badge="public" label="Public" />);
    expect(screen.getByText('Public')).toBeInTheDocument();
    expect(container.querySelector('[data-badge="public"]')).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('renders an actionable badge as a button and stops propagation', async () => {
    const onParent = vi.fn();
    const onIssue = vi.fn();
    render(
      <div onClick={onParent}>
        <ViewBadges badges={['public', 'issue']} labels={LABELS} onBadge={{ issue: onIssue }} />
      </div>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Metadata issue' }));
    expect(onIssue).toHaveBeenCalledTimes(1);
    expect(onParent).not.toHaveBeenCalled();
    expect(await axeViolations()).toEqual([]);
  });

  it('renders nothing when the badge list is empty', () => {
    const { container } = render(<ViewBadges badges={[]} labels={LABELS} />);
    expect(container.firstChild).toBeNull();
  });
});
