import { ZodError } from 'zod';
import {
  DuplicateCodeError,
  DuplicateInternalNumberError,
} from '../master-data/materials.server.js';
import { ForbiddenError } from '../tenancy/tenant.js';
import { ValidationError } from '../utils/validation.js';
import { ReportRowNotFoundError, RunNotReadyError } from '../valuation/report.server.js';
import { ToolError } from './tools/types.js';

function fieldMessages(issues: readonly { path: PropertyKey[]; message: string }[]): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const issue of issues) {
    const field = issue.path.map(String).join('.') || 'input';
    if (seen.has(field)) continue;
    seen.add(field);
    lines.push(`${field}: ${issue.message}`);
  }
  return lines.join('\n');
}

/**
 * What to tell Claude when a tool fails, or null when the failure is ours (then it is logged and
 * Claude only hears that something went wrong). Messages are the ones the screens show: a field and
 * why it cannot be accepted, "Only an admin can do this", and so on.
 */
export function describeToolError(error: unknown): string | null {
  if (error instanceof ZodError) return `Invalid input.\n${fieldMessages(error.issues)}`;
  if (error instanceof ValidationError) return `Invalid input.\n${fieldMessages(error.issues)}`;
  if (error instanceof ForbiddenError) return error.message;
  if (error instanceof ToolError) return error.message;
  if (
    error instanceof DuplicateCodeError ||
    error instanceof DuplicateInternalNumberError ||
    error instanceof RunNotReadyError ||
    error instanceof ReportRowNotFoundError
  ) {
    return error.message;
  }
  // Input errors of the feature modules name the field they are about (FieldInputError, PriceEntryError, ...).
  if (error instanceof Error) {
    const named = error as Error & { field?: unknown; key?: unknown };
    const field = typeof named.field === 'string' ? named.field : named.key;
    if (typeof field === 'string') return `Invalid input.\n${field}: ${error.message}`;
  }
  return null;
}
