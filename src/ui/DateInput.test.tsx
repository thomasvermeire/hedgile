// @vitest-environment jsdom
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DateInput } from './DateInput';
import { Field } from './Field';

afterEach(cleanup);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx$/.test(entry) && !/\.test\.tsx$/.test(entry) ? [path] : [];
  });
}

const posted = (name: string) =>
  document.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`)?.value;

describe('dates are typed and shown as 08 Dec 2026', () => {
  it('AC1: no form uses a native date input, and a date field shows dd Mon yyyy', () => {
    const native = sourceFiles(join(process.cwd(), 'src')).filter((file) =>
      /<input[^>]*type="date"/.test(readFileSync(file, 'utf8'))
    );
    expect(native).toEqual([]);
    render(
      <Field label="Delivery date" name="deliveryDate" type="date" defaultValue="2018-11-18" />
    );
    const input = screen.getByLabelText('Delivery date');
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveValue('18 Nov 2018');
  });

  it('AC2: 18 Nov 2018 and 2018-11-18 are accepted; anything else asks for a date', () => {
    render(<DateInput id="d" name="d" />);
    const input = document.getElementById('d') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '18 Nov 2018' } });
    expect(posted('d')).toBe('2018-11-18');
    fireEvent.change(input, { target: { value: '2018-11-19' } });
    expect(posted('d')).toBe('2018-11-19');
    fireEvent.blur(input);
    expect(input).toHaveValue('19 Nov 2018');
    expect(screen.queryByText('Enter a date such as 08 Dec 2026')).toBeNull();
    fireEvent.change(input, { target: { value: '12/11/2018' } });
    expect(posted('d')).toBe('');
    expect(screen.getByText('Enter a date such as 08 Dec 2026')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('AC3: the form posts the ISO date under the field name, nothing else', () => {
    render(
      <form aria-label="f">
        <Field label="Issued" name="issuedDate" type="date" defaultValue="2026-12-08" />
      </form>
    );
    const form = screen.getByRole('form', { name: 'f' }) as HTMLFormElement;
    expect(screen.getByLabelText('Issued')).toHaveValue('08 Dec 2026');
    expect([...new FormData(form).entries()]).toEqual([['issuedDate', '2026-12-08']]);
  });
});
