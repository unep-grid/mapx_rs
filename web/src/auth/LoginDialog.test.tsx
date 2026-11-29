// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { LoginButton } from './LoginButton';
import { type Result, type Session, SessionContext, type SessionState } from './session';

function fakeSession(initial: SessionState = { status: 'signed_out' }) {
  let state = initial;
  const listeners = new Set<() => void>();
  const set = (s: SessionState) => {
    state = s;
    for (const l of listeners) l();
  };
  const session = {
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    getSnapshot: () => state,
    refresh: vi.fn(async () => {}),
    requestCode: vi.fn(async (): Promise<Result> => ({ ok: true })),
    signIn: vi.fn(async (email: string): Promise<Result> => {
      set({ status: 'signed_in', user: { id: 1, email, language: 'en' } });
      return { ok: true };
    }),
    signOut: vi.fn(async (): Promise<Result> => {
      set({ status: 'signed_out' });
      return { ok: true };
    }),
  } satisfies Session;
  return session;
}

function setup(session = fakeSession()) {
  render(
    <SessionContext value={session}>
      <LoginButton />
    </SessionContext>,
  );
  return session;
}

const email = () => screen.getByLabelText('Email');
const code = () => screen.getByLabelText('Insert the single usage password');

describe('LoginDialog', () => {
  it('asks for the email, then the code, and signs in', async () => {
    const s = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    const dialog = await screen.findByRole('dialog', { name: 'Log in' });
    expect(email()).toHaveFocus();
    fireEvent.change(email(), { target: { value: 'ada@example.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(code()).toHaveFocus());
    expect(s.requestCode).toHaveBeenCalledWith('ada@example.org', 'en');
    expect(dialog).toHaveTextContent('ada@example.org');
    const logIn = screen.getByRole('button', { name: 'Log in' });
    expect(logIn).toBeDisabled();
    fireEvent.change(code(), { target: { value: 'gbb 28e kz4 cl8 kho' } });
    expect(code()).toHaveValue('GBB-28E-KZ4-C18-KH0');
    expect(logIn).toBeEnabled();
    fireEvent.click(logIn);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(s.signIn).toHaveBeenCalledWith('ada@example.org', 'GBB-28E-KZ4-C18-KH0', 'en');
    expect(screen.getByRole('button', { name: 'User status: ada@example.org' })).toHaveTextContent(
      'ada@example.org',
    );
  });

  it('shows refusals in the dialog and marks the field', async () => {
    const s = setup();
    s.requestCode.mockResolvedValueOnce({ ok: false, error: 'email_invalid' });
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    fireEvent.submit(await screen.findByLabelText('Email'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid email address.');
    expect(email()).toHaveAttribute('aria-invalid', 'true');
    expect(email()).toHaveAccessibleDescription(/Enter a valid email address/);

    fireEvent.change(email(), { target: { value: 'a@x.org' } });
    fireEvent.submit(email());
    await waitFor(() => expect(code()).toBeInTheDocument());
    s.signIn.mockResolvedValueOnce({ ok: false, error: 'code_invalid' });
    fireEvent.change(code(), { target: { value: 'GBB-28E-KZ4-C18-KH1' } });
    fireEvent.submit(code());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This code is not valid, or it has expired.',
    );
    expect(code()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('goes back to the email step and can send a new code', async () => {
    const s = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'a@x.org' } });
    fireEvent.submit(email());
    await waitFor(() => expect(code()).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    await waitFor(() => expect(s.requestCode).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: 'Use another email' }));
    await waitFor(() => expect(email()).toHaveFocus());
    expect(email()).toHaveValue('a@x.org');
  });

  it('shows the user status with Log out when signed in', async () => {
    const s = setup(
      fakeSession({
        status: 'signed_in',
        user: { id: 1, email: 'ada@example.org', language: null },
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'User status: ada@example.org' }));
    const dialog = await screen.findByRole('dialog', { name: 'User status' });
    expect(dialog).toHaveTextContent('Signed in as ada@example.org');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Log out' })));
    expect(s.signOut).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Login' })).toBeInTheDocument();
  });

  it('returns focus to the login button when closed', async () => {
    setup();
    const opener = screen.getByRole('button', { name: 'Login' });
    fireEvent.click(opener);
    await screen.findByRole('dialog');
    fireEvent.keyDown(email(), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
  });

  it('binds the code step to the address the code was sent to, and reads localized digits', async () => {
    const s = setup();
    let release: (r: Result) => void = () => {};
    s.requestCode.mockImplementationOnce(() => new Promise<Result>((r) => (release = r)));
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'first@x.org' } });
    fireEvent.submit(email());
    expect(email()).toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    await act(async () => release({ ok: true }));
    await waitFor(() => expect(code()).toBeInTheDocument());
    expect(screen.getByRole('dialog')).toHaveTextContent('first@x.org');
    fireEvent.change(code(), { target: { value: 'gbb28e٠١٢c18kh0' } });
    expect(code()).toHaveValue('GBB-28E-012-C18-KH0');
    fireEvent.submit(code());
    await waitFor(() =>
      expect(s.signIn).toHaveBeenCalledWith('first@x.org', 'GBB-28E-012-C18-KH0', 'en'),
    );
  });

  it('keeps the dialog open with a message when signing out fails', async () => {
    const s = setup(
      fakeSession({
        status: 'signed_in',
        user: { id: 1, email: 'ada@example.org', language: null },
      }),
    );
    s.signOut.mockResolvedValueOnce({ ok: false, error: 'unavailable' });
    fireEvent.click(screen.getByRole('button', { name: 'User status: ada@example.org' }));
    await screen.findByRole('dialog', { name: 'User status' });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Log out' })));
    expect(screen.getByText(/^Log out did not go through\./)).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('dialog', { name: 'User status' })).toBeInTheDocument();
  });

  it('describes the dialog with its hint', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    expect(await screen.findByRole('dialog')).toHaveAccessibleDescription(
      'Please enter your email to receive a single usage secure password',
    );
  });

  it('has no axe violations in either step', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    await screen.findByRole('dialog');
    expect(await axeViolations()).toEqual([]);
    fireEvent.change(email(), { target: { value: 'a@x.org' } });
    fireEvent.submit(email());
    await waitFor(() => expect(code()).toBeInTheDocument());
    expect(await axeViolations()).toEqual([]);
  });
});
