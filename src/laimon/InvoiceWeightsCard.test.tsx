// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvoiceWeightsCard } from './InvoiceWeightsCard';
import type { DraftFields } from './kinds';
import { fixtureResponse } from './specimens';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const fields = fixtureResponse('provisional_invoice') as DraftFields;

function setup(over: Partial<{ disabled: boolean }> = {}) {
  const onSaved = vi.fn();
  render(<InvoiceWeightsCard draftId="drf_1" fields={fields} onSaved={onSaved} {...over} />);
  return { onSaved };
}

describe('the weights card on the invoice draft page', () => {
  it('AC4 shows the weight lines, totals and contained metals read from the draft', () => {
    setup();
    const types = screen.getAllByLabelText('Container type') as HTMLInputElement[];
    expect(types.map((i) => i.value)).toEqual(['HH containers', 'QNVU/RNOU containers']);
    expect((screen.getAllByLabelText('Wet weight') as HTMLInputElement[])[1]!.value).toBe(
      '1826.87200'
    );
    expect((screen.getByLabelText('Total wet weight (WMT)') as HTMLInputElement).value).toBe(
      '1826.87200'
    );
    expect((screen.getByLabelText('Moisture (% H2O)') as HTMLInputElement).value).toBe('48.00');
    expect((screen.getByLabelText('Dry weight (DMT)') as HTMLInputElement).value).toBe('949.97344');
    expect((screen.getAllByLabelText('Element') as HTMLInputElement[]).map((i) => i.value)).toEqual(
      ['Ni', 'Co']
    );
    expect(
      (screen.getAllByLabelText('Quantity unit') as HTMLInputElement[]).map((i) => i.value)
    ).toEqual(['MT', 'lb']);
  });

  it('AC4 saves only the edited fields through the hand-edit route', async () => {
    const fetchMock = vi.fn(async () => new Response('{"changed":["dmt"]}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { onSaved } = setup();
    fireEvent.change(screen.getByLabelText('Dry weight (DMT)'), { target: { value: '950.00000' } });
    fireEvent.change((screen.getAllByLabelText('Contained quantity') as HTMLInputElement[])[1]!, {
      target: { value: '52,358.32336' },
    });
    fireEvent.click(screen.getByText('Save weights'));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/laimon/drafts/drf_1/fields');
    expect(JSON.parse(init.body as string)).toEqual({ values: { dmt: '950.00000' } });
  });

  it('AC4 adds and removes lines, written as one line per row', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    setup();
    fireEvent.click(screen.getByText('Remove weight line 1'));
    fireEvent.click(screen.getByText('+ Add contained metal'));
    const rows = screen.getAllByLabelText('Element') as HTMLInputElement[];
    fireEvent.change(rows[2]!, { target: { value: 'Fe' } });
    fireEvent.change((screen.getAllByLabelText('Grade (%)') as HTMLInputElement[])[2]!, {
      target: { value: '0.40' },
    });
    fireEvent.change((screen.getAllByLabelText('Contained quantity') as HTMLInputElement[])[2]!, {
      target: { value: '4.2' },
    });
    fireEvent.change((screen.getAllByLabelText('Quantity unit') as HTMLInputElement[])[2]!, {
      target: { value: 'MT' },
    });
    fireEvent.click(screen.getByText('Save weights'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const body = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string
    );
    expect(body.values.weightLines).toBe('QNVU/RNOU containers | WMT | 1826.87200');
    expect(body.values.containedMetals).toBe(
      'Ni | 38.70 | 367.63972 | MT\nCo | 2.50 | 52358.32336 | lb\nFe | 0.40 | 4.2 | MT'
    );
  });

  it('AC4 refuses a figure that is not a number and sends nothing', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    setup();
    fireEvent.change(screen.getByLabelText('Total wet weight (WMT)'), {
      target: { value: 'many' },
    });
    fireEvent.click(screen.getByText('Save weights'));
    expect(screen.getByRole('alert').textContent).toMatch(/totalWmt: "many" is not a number/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('AC4 is read-only once the draft is closed', () => {
    setup({ disabled: true });
    expect((screen.getByLabelText('Dry weight (DMT)') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByText('Save weights') as HTMLButtonElement).disabled).toBe(true);
  });
});
