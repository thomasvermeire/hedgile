import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { useBlocker } from 'react-router';

type Place = { pathname: string; search: string };

/**
 * Guards a form page with unsaved changes: leaving it inside the app asks first (a dialog with Stay and
 * Leave without saving), closing or reloading the tab gets the browser's own warning. `active` is
 * whether there is something to lose. Call `markLeaving()` when the form is submitted, so the redirect
 * after a save is not stopped; `stayAgain()` (a failed save) guards the page again.
 */
export function useUnsavedGuard(active: boolean, message: string) {
  const leaving = useRef(false);
  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }: { currentLocation: Place; nextLocation: Place }) =>
        active &&
        !leaving.current &&
        currentLocation.pathname + currentLocation.search !==
          nextLocation.pathname + nextLocation.search,
      [active]
    )
  );
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);

  const markLeaving = useCallback(() => {
    leaving.current = true;
  }, []);
  const stayAgain = useCallback(() => {
    leaving.current = false;
  }, []);

  const dialog: ReactNode =
    blocker.state === 'blocked' ? (
      <div className="modal__backdrop">
        <div role="alertdialog" aria-modal="true" aria-label="Leave this page?" className="modal">
          <h2>Leave this page?</h2>
          <p>{message}</p>
          <div className="form-actions">
            <button type="button" className="button button--primary" onClick={blocker.reset}>
              Stay
            </button>
            <button type="button" className="button" onClick={blocker.proceed}>
              Leave without saving
            </button>
          </div>
        </div>
      </div>
    ) : null;

  return { markLeaving, stayAgain, dialog };
}
