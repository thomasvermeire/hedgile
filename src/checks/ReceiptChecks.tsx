import { useEffect, useState } from 'react';
import { api } from '../web/api';
import { formatDeviation } from './deviation';
import { formatKg, type ReceiptCheck } from './receipt';

export type ExplainReceipt = (deliveryId: string) => Promise<ReceiptCheck | null>;

/** Laimon's explanation of a flagged receipt, from the API (null when it is not available). */
const explainViaApi: ExplainReceipt = async (deliveryId) => {
  const result = await api.post<ReceiptCheck>(
    `/checks/deliveries/${encodeURIComponent(deliveryId)}/receipt/explain`
  );
  return result.ok ? result.data : null;
};

function ReceiptCheckView({ check, explain }: { check: ReceiptCheck; explain: ExplainReceipt }) {
  const [shown, setShown] = useState(check);

  // A flagged receipt gets Laimon's explanation; until it arrives (or when Laimon is off) the
  // explanation Hedgile wrote itself stands.
  useEffect(() => {
    if (check.flagged === 0) return;
    let current = true;
    explain(check.deliveryId)
      .then((explained) => current && explained && setShown(explained))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [check, explain]);

  return (
    <section aria-label={`Goods receipt ${shown.deliveryNumber}`}>
      <h4>
        {shown.deliveryNumber} ·{' '}
        {shown.flagged === 0 ? (
          <span className="check-badge">Within ±{shown.thresholdPct}%</span>
        ) : (
          <span className="check-badge check-badge--flagged">
            {shown.flagged} above ±{shown.thresholdPct}%
          </span>
        )}
      </h4>
      <table className="process-table">
        <thead>
          <tr>
            <th>Quantity</th>
            <th>Contract (kg)</th>
            <th>Received (kg)</th>
            <th>Deviation</th>
          </tr>
        </thead>
        <tbody>
          {shown.lines.map((line) => (
            <tr key={line.key} className={line.flagged ? 'check-flagged' : ''}>
              <td>{line.label}</td>
              <td>{formatKg(line.expectedKg)}</td>
              <td>{formatKg(line.receivedKg)}</td>
              <td>{formatDeviation(line.deviationPct)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.lines
        .filter((line) => line.flagged && line.explanation)
        .map((line) => (
          <p className="check-explanation" key={line.key}>
            <strong>{line.explanationSource === 'laimon' ? 'Laimon' : 'Hedgile'}:</strong>{' '}
            {line.explanation}
          </p>
        ))}
    </section>
  );
}

/** Each goods receipt of the contract against the contract's product and metal quantities. */
export function ReceiptChecks({
  checks,
  explain = explainViaApi,
}: {
  checks: ReceiptCheck[];
  explain?: ExplainReceipt;
}) {
  if (checks.length === 0) return <p className="muted">No deliveries yet.</p>;
  return (
    <>
      {checks.map((check) => (
        <ReceiptCheckView key={check.deliveryId} check={check} explain={explain} />
      ))}
    </>
  );
}
