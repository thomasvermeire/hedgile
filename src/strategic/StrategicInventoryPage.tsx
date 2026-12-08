import { useState, type FormEvent } from 'react';
import { PostingDateField } from '../ui/PostingDateField';
import { api, type FieldErrors } from '../web/api';
import type { BuildPreview, EligibleLot, MemoDraft, MemoSource, StrategicBuild } from './strategic';

interface Props {
  companies: Array<{ id: string; name: string }>;
  metals: string[];
  builds: StrategicBuild[];
  testMode: boolean;
}

/** Hedging > Strategic Inventory: pick the lots, see the totals and the auditor notice, book the build-up. */
export function StrategicInventoryPage({ companies, metals, builds: initial, testMode }: Props) {
  const [builds, setBuilds] = useState(initial);
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? '');
  const [metal, setMetal] = useState(metals[0] ?? '');
  const [lots, setLots] = useState<EligibleLot[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<BuildPreview | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [booked, setBooked] = useState<string | null>(null);
  const [memo, setMemo] = useState('');
  const [drafted, setDrafted] = useState<MemoDraft | null>(null);
  const [drafting, setDrafting] = useState(false);

  /** laimon / rules while the text is the draft as written; user once it is edited; none when empty. */
  const memoSource: MemoSource =
    memo.trim() === '' ? 'none' : drafted && memo === drafted.memo ? drafted.source : 'user';

  async function draftMemo() {
    setDrafting(true);
    setErrors({});
    const result = await api.post<MemoDraft>('/strategic-inventory/memo', {
      companyId,
      metal,
      lotIds: selected,
    });
    setDrafting(false);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setDrafted(result.data);
    setMemo(result.data.memo);
  }

  const error = (name: string) =>
    errors[name] ? (
      <p className="field__error" role="alert">
        {errors[name]}
      </p>
    ) : null;

  async function loadLots(event: FormEvent) {
    event.preventDefault();
    setErrors({});
    setBooked(null);
    setPreview(null);
    setSelected([]);
    setAcknowledged(false);
    const result = await api
      .get<{ lots: EligibleLot[] }>(
        `/strategic-inventory/lots?companyId=${encodeURIComponent(companyId)}&metal=${encodeURIComponent(metal)}`
      )
      .catch(() => null);
    setLots(result?.lots ?? []);
  }

  async function select(ids: string[]) {
    setSelected(ids);
    setAcknowledged(false);
    setPreview(null);
    setDrafted(null);
    setMemo('');
    if (ids.length === 0) return;
    const result = await api.post<BuildPreview>('/strategic-inventory/preview', {
      companyId,
      metal,
      lotIds: ids,
    });
    if (result.ok) setPreview(result.data);
    else setErrors(result.errors);
  }

  const toggle = (id: string) =>
    void select(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const postingDate = form.get('postingDate');
    setErrors({});
    const result = await api.post<{ build: StrategicBuild }>('/strategic-inventory/builds', {
      companyId,
      metal,
      lotIds: selected,
      auditorNoticeAcknowledged: acknowledged,
      memo,
      memoSource,
      ...(typeof postingDate === 'string' && postingDate ? { postingDate } : {}),
    });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    const build = result.data.build;
    setBuilds((all) => [build, ...all]);
    setBooked(build.number);
    setLots((all) => (all ?? []).filter((l) => !selected.includes(l.lotId)));
    setSelected([]);
    setPreview(null);
    setAcknowledged(false);
    setDrafted(null);
    setMemo('');
  }

  return (
    <>
      <title>Strategic Inventory · Hedgile</title>
      <p className="breadcrumb">Process / Hedging</p>
      <h1>Strategic Inventory</h1>
      <p className="muted">
        Move purchased lots that are final in quantity and price out of the hedged position into the
        strategic inventory. The auditor must approve every build-up.
      </p>

      <form className="valuation-form" onSubmit={loadLots} aria-label="Choose company and metal">
        <div className="field">
          <label htmlFor="si-company">Company</label>
          <select id="si-company" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {error('companyId')}
        </div>
        <div className="field">
          <label htmlFor="si-metal">Metal</label>
          <select id="si-metal" value={metal} onChange={(e) => setMetal(e.target.value)}>
            {metals.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          {error('metal')}
        </div>
        <button type="submit" className="button button--primary">
          Show eligible lots
        </button>
      </form>

      {lots !== null &&
        (lots.length === 0 ? (
          <div className="empty-state">
            <p>
              No eligible lots: only purchased lots that are final in quantity and price and not yet
              strategic are listed.
            </p>
          </div>
        ) : (
          <div className="price-table">
            <table aria-label="Eligible lots">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">Select</span>
                  </th>
                  <th scope="col">Lot</th>
                  <th scope="col">Contract</th>
                  <th scope="col">Delivery date</th>
                  <th scope="col">Metal (kg)</th>
                  <th scope="col">Price (USD/kg)</th>
                  <th scope="col">Value (USD)</th>
                </tr>
              </thead>
              <tbody>
                {lots.map((lot) => (
                  <tr key={lot.lotId}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select lot ${lot.lotNumber}`}
                        checked={selected.includes(lot.lotId)}
                        onChange={() => toggle(lot.lotId)}
                      />
                    </td>
                    <td>{lot.lotNumber}</td>
                    <td>{lot.contractNumber}</td>
                    <td>{lot.deliveryDate}</td>
                    <td>{lot.metalKg}</td>
                    <td>{Number(lot.unitPrice).toFixed(4)}</td>
                    <td>{lot.valueUsd}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      {error('lotIds')}

      {preview && (
        <form className="valuation-form" onSubmit={confirm} aria-label="Confirm the build-up">
          <h2>Confirm the build-up</h2>
          <p>
            Total volume: <strong>{preview.totalKg} kg</strong> of {preview.metal}; value:{' '}
            <strong>{preview.totalValueUsd} USD</strong> (average {preview.averagePrice} USD/kg).
          </p>
          <p role="note" className="notice">
            {preview.auditorNotice}
          </p>
          <div className="field">
            <label htmlFor="si-memo">Memo for the auditor</label>
            <textarea
              id="si-memo"
              rows={8}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="Justify the increase, or let Laimon draft it from the pipeline of this metal."
            />
            <p className="muted">
              {drafted
                ? memoSource === 'user'
                  ? 'Edited by you.'
                  : drafted.source === 'laimon'
                    ? 'Drafted by Laimon from the figures above: read it and edit it before booking.'
                    : 'Drafted from the figures (Laimon was not available): read it and edit it before booking.'
                : 'Stored with the build-up.'}
            </p>
            <button
              type="button"
              className="button"
              onClick={() => void draftMemo()}
              disabled={drafting}
            >
              {drafting ? 'Drafting…' : 'Draft the memo with Laimon'}
            </button>
            {error('memo')}
          </div>
          <PostingDateField testMode={testMode} />
          <div className="field field--check">
            <label>
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
              />{' '}
              I know the auditor must approve this build-up
            </label>
            {error('auditorNoticeAcknowledged')}
          </div>
          {error('postingDate')}
          <button type="submit" className="button button--primary" disabled={!acknowledged}>
            Book the build-up
          </button>
        </form>
      )}
      {booked && <p role="status">Build-up {booked} booked.</p>}

      <h2>Build-ups</h2>
      {builds.length === 0 ? (
        <div className="empty-state">
          <p>No build-up booked yet.</p>
        </div>
      ) : (
        <div className="price-table">
          <table aria-label="Booked build-ups">
            <thead>
              <tr>
                <th scope="col">Number</th>
                <th scope="col">Company</th>
                <th scope="col">Metal</th>
                <th scope="col">Lots</th>
                <th scope="col">Metal (kg)</th>
                <th scope="col">Value (USD)</th>
                <th scope="col">Posting date</th>
              </tr>
            </thead>
            <tbody>
              {builds.map((b) => (
                <tr key={b.id}>
                  <td>{b.number}</td>
                  <td>{b.companyName}</td>
                  <td>{b.metal}</td>
                  <td>{b.lots.map((l) => l.lotNumber).join(', ')}</td>
                  <td>{b.totalKg}</td>
                  <td>{b.totalValueUsd}</td>
                  <td>{b.postingDate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
