import { useState } from 'react';
import { api } from '../web/api';
import type { RuleOffer } from './rules';

type RuleOfferView = RuleOffer;

interface Props {
  draftId: string;
  offers: RuleOfferView[];
  vendor: { id: string; name: string } | null;
  onSaved: () => void;
}

const shown = (value: string | null) => (value === null || value === '' ? 'nothing' : `"${value}"`);

/**
 * "Turn your changes into rules": the values the person changed by hand against what the document reading
 * gave, each with a proposed rule. Nothing is saved without a yes: every change has its own Save as rule
 * (with the wording editable) and Not now.
 */
export function RuleOffers({ draftId, offers, vendor, onSaved }: Props) {
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [gone, setGone] = useState<string[]>([]);
  const [onlyVendor, setOnlyVendor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = offers.filter((o) => !gone.includes(o.field));
  if (open.length === 0) return null;

  async function save(offer: RuleOfferView) {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post(`/laimon/drafts/${encodeURIComponent(draftId)}/rules`, {
        rules: [
          {
            instruction: texts[offer.field] ?? offer.proposal,
            partnerId: onlyVendor && vendor ? vendor.id : null,
          },
        ],
      });
      if (!result.ok) {
        setError(Object.values(result.errors).join(' ') || 'The rule could not be saved');
        return;
      }
      setGone([...gone, offer.field]);
      onSaved();
    } catch {
      setError('The rule could not be saved right now');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-form rule-offers" aria-label="Turn your changes into rules">
      <h2>Turn your changes into rules</h2>
      <p className="muted">
        You changed {open.length === 1 ? 'a value' : 'values'} from what the document reading gave.
        Save a change as a rule and the next readings follow it. Nothing is saved unless you say
        yes.
      </p>
      {vendor && (
        <label>
          <input
            type="checkbox"
            checked={onlyVendor}
            onChange={(e) => setOnlyVendor(e.target.checked)}
          />{' '}
          Only for {vendor.name}
        </label>
      )}
      <ul className="rule-offers__list">
        {open.map((offer) => (
          <li key={offer.field}>
            <p>
              <strong>{offer.label}</strong>: {shown(offer.from)} became {shown(offer.to)}
            </p>
            <label>
              Rule
              <input
                aria-label={`Rule for ${offer.label}`}
                value={texts[offer.field] ?? offer.proposal}
                onChange={(e) => setTexts({ ...texts, [offer.field]: e.target.value })}
              />
            </label>
            <button
              type="button"
              className="button button--primary"
              aria-label={`Save rule for ${offer.label}`}
              disabled={busy}
              onClick={() => void save(offer)}
            >
              Save as rule
            </button>{' '}
            <button
              type="button"
              className="button"
              aria-label={`Not now for ${offer.label}`}
              onClick={() => setGone([...gone, offer.field])}
            >
              Not now
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}
    </section>
  );
}
