import Anthropic from '@anthropic-ai/sdk';
import {
  chat,
  LaimonDeclinedError,
  LaimonUnavailableError,
  type LaimonDeps,
} from '../laimon/claude.server.js';
import { formatDeviation } from './deviation.js';
import type { ReceiptCheck } from './receipt.js';

/** Asks Laimon; injectable so tests need no network. */
export type Ask = (prompt: string) => Promise<string>;

function prompt(check: ReceiptCheck, line: ReceiptCheck['lines'][number]): string {
  return [
    `Goods receipt ${check.deliveryNumber} deviates from its contract by more than the ±${check.thresholdPct}% threshold.`,
    `${line.label}: contract ${line.expectedKg} kg, received ${line.receivedKg} kg, deviation ${formatDeviation(line.deviationPct)}.`,
    'In two sentences, explain the deviation to a metal trader: say what it means (more or less received than agreed) and what to check next (weighing, call-off quantity, contract tolerance).',
    'Use only the figures above; do not invent causes as facts, and do not state other figures.',
  ].join('\n');
}

/**
 * Laimon's explanation for every flagged line of the check. Laimon only explains: the flag and the
 * figures come from the rules. When Laimon is switched off, busy or declines, the line keeps the
 * explanation Hedgile wrote itself (`explanationSource: 'rules'`).
 */
export async function explainReceipt(ask: Ask, check: ReceiptCheck): Promise<ReceiptCheck> {
  const lines = await Promise.all(
    check.lines.map(async (line) => {
      if (!line.flagged) return line;
      try {
        const text = (await ask(prompt(check, line))).trim();
        return text ? { ...line, explanation: text, explanationSource: 'laimon' as const } : line;
      } catch (error) {
        if (
          error instanceof LaimonUnavailableError ||
          error instanceof LaimonDeclinedError ||
          error instanceof Anthropic.APIError
        ) {
          return line;
        }
        throw error;
      }
    })
  );
  return { ...check, lines };
}

/** The real Laimon: one short chat turn per flagged line. */
export function laimonAsk(deps: LaimonDeps, organisation: string): Ask {
  return (text) =>
    chat(deps, [{ role: 'user', content: text }], { organisation, page: 'Goods receipt check' });
}
