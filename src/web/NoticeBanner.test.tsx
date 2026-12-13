// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeNotices, NOTICES_HEADER } from '../notices/notices';
import { api } from './api';
import { NoticeBanner } from './NoticeBanner';
import { dismissAllNotices } from './notices';
import { describeError } from './root';
import { data } from 'react-router';
import { isRouteErrorResponse } from 'react-router';

afterEach(() => {
  cleanup();
  act(() => dismissAllNotices());
  vi.unstubAllGlobals();
});

const answer = (notices: unknown[], status = 200) =>
  new Response('{"id":"con_1"}', {
    status,
    headers: {
      'Content-Type': 'application/json',
      [NOTICES_HEADER]: encodeNotices(notices as never),
    },
  });

describe('notices of any API answer are shown on the page', () => {
  it('shows what was not finished and why, keeps the technical detail folded, and can be dismissed', async () => {
    vi.stubGlobal('fetch', async () =>
      answer([
        {
          level: 'warning',
          title: 'Nickel final pricing line not built',
          cause: 'Hedgile made more database calls in this one action than Cloudflare allows.',
          technical: 'Too many subrequests by single Worker invocation.',
        },
      ])
    );
    render(<NoticeBanner />);
    expect(screen.queryByRole('alert')).toBeNull();

    await act(async () => {
      const r = await api.put('/contracts/con_1', {});
      expect(r.ok).toBe(true);
    });

    const banner = screen.getByRole('alert', { name: 'Not finished' });
    expect(banner.textContent).toContain('Nickel final pricing line not built');
    expect(banner.textContent).toContain('more database calls');
    expect(screen.getByText('Technical detail')).toBeTruthy();

    fireEvent.click(
      screen.getByRole('button', { name: 'Dismiss: Nickel final pricing line not built' })
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('the same notice twice is shown once; an answer without notices adds nothing', async () => {
    const notice = {
      level: 'warning',
      title: 'Contract value (waterfall) not updated',
      cause: 'x',
    };
    const responses = [answer([notice]), answer([notice]), new Response('{}', { status: 200 })];
    vi.stubGlobal('fetch', async () => responses.shift());
    render(<NoticeBanner />);
    await act(async () => {
      await api.post('/lots', {});
      await api.post('/lots', {});
      await api.get('/session');
    });
    expect(screen.getAllByText('Contract value (waterfall) not updated')).toHaveLength(1);
  });
});

describe('the error page names a known cause of a failed request', () => {
  it('shows the message the API gave with its 500', () => {
    const thrown = data('The database could not be reached. Try again in a moment.', {
      status: 500,
    });
    const error = { status: 500, statusText: '', internal: false, data: thrown.data };
    expect(isRouteErrorResponse(error)).toBe(true);
    expect(describeError(error).detail).toBe(
      'The database could not be reached. Try again in a moment.'
    );
  });
});
