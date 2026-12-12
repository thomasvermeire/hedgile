import { useId, useState } from 'react';
import { Form } from 'react-router';
import { resetKeeps, resetRemoves } from './reset-rules';

/**
 * Settings > General: the "Reset demo data" button (admins only; the page does not render this
 * for members) and its confirmation dialog. Confirming submits intent `reset-demo` to the page's
 * action, which calls POST /api/settings/reset-demo. The action's answer comes back as `answer`:
 * when it says `done`, the dialog closes and the section confirms the reset; when the server
 * refused, the dialog stays open with its message (`error`).
 */
export function ResetDemoSection({
  busy = false,
  answer,
  done = false,
  error,
}: {
  busy?: boolean;
  /** The page's action data; a new answer is a new object, so a second reset closes it again. */
  answer?: object;
  done?: boolean;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();

  // A new answer from the action: close the dialog when it says the reset was done.
  const [seenAnswer, setSeenAnswer] = useState(answer);
  if (answer !== seenAnswer) {
    setSeenAnswer(answer);
    if (done) setOpen(false);
  }

  return (
    <section className="panel-form">
      <h2>Demo data</h2>
      <p className="muted">
        Return this organisation to the start state of the demo, for example before a rehearsal.
      </p>
      {done && !open && <p role="status">Demo data reset.</p>}
      <div className="form-actions">
        <button type="button" className="button" onClick={() => setOpen(true)}>
          Reset demo data
        </button>
      </div>
      {open && (
        <div className="modal__backdrop">
          <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="modal">
            <h2 id={titleId}>Reset demo data?</h2>
            <p>This cannot be undone.</p>
            <h3>Removed</h3>
            <ul aria-label="Removed by the reset">
              {resetRemoves.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <h3>Kept</h3>
            <ul aria-label="Kept by the reset">
              {resetKeeps.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <Form method="post">
              <input type="hidden" name="intent" value="reset-demo" />
              {error && (
                <p className="field__error" role="alert">
                  {error}
                </p>
              )}
              <div className="form-actions">
                <button type="submit" className="button button--primary" disabled={busy}>
                  Reset demo data
                </button>
                <button type="button" className="button" onClick={() => setOpen(false)}>
                  Cancel
                </button>
              </div>
            </Form>
          </div>
        </div>
      )}
    </section>
  );
}
