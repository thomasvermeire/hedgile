import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../web/api';
import type { ContractChecks } from './contract-checks';

export type ChecksState =
  { status: 'idle' | 'loading' | 'failed' } | { status: 'ready'; checks: ContractChecks };

/**
 * The checks of a contract (spec, goods receipt, three-way match), read once when `enabled` first
 * becomes true, i.e. when the user opens a tab that shows one of them.
 */
export function useContractChecks(contractId: string, enabled: boolean): ChecksState {
  const [state, setState] = useState<ChecksState>({ status: 'idle' });
  const requested = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled || requested.current) return;
    requested.current = true;
    api
      .get<ContractChecks>(`/checks/contracts/${encodeURIComponent(contractId)}`)
      .then((checks) => mounted.current && setState({ status: 'ready', checks }))
      .catch(() => mounted.current && setState({ status: 'failed' }));
  }, [contractId, enabled]);

  return state.status === 'idle' && enabled ? { status: 'loading' } : state;
}

/** Shows `children` once the checks are loaded, else why not. */
export function WithChecks({
  state,
  children,
}: {
  state: ChecksState;
  children: (checks: ContractChecks) => ReactNode;
}) {
  if (state.status === 'failed') {
    return <p className="field__error">The checks could not be loaded.</p>;
  }
  if (state.status !== 'ready') return <p className="muted">Loading the checks…</p>;
  return <>{children(state.checks)}</>;
}
