/**
 * Reading rules through Claude: the team's plain-language instructions about how a kind of document is
 * read. `list_document_kinds` hands the active ones to Claude before it reads; these tools list, add and
 * change them. They call the same service functions as Settings > Document reading and the draft page,
 * so the same roles apply (a member adds a rule only from a draft, edits and turn-offs are admin only).
 */
import { z } from 'zod';
import { ruleKindIds, type ReadingRule } from '../../reading-rules/rules.js';
import {
  addReadingRule,
  listReadingRules,
  updateReadingRule,
} from '../../reading-rules/rules.server.js';
import { paginate, pageFields } from './paging.js';
import { organisationTool, ToolError } from './types.js';

const kindField = z
  .string()
  .trim()
  .min(1)
  .describe(`A document kind: ${ruleKindIds.join(', ')}.`);

/** What Claude is told about a rule. */
export function ruleView(rule: ReadingRule, baseUrl: string) {
  return {
    id: rule.id,
    kind: rule.kind,
    instruction: rule.instruction,
    example: rule.example,
    vendor: rule.partnerId ? { id: rule.partnerId, name: rule.partnerName } : null,
    active: rule.active,
    taughtBy: rule.author,
    taughtAt: rule.createdAt,
    sourceDraftId: rule.sourceDraftId,
    url: `${baseUrl}/settings/document-reading`,
  };
}

export const listReadingRulesTool = organisationTool({
  name: 'list_reading_rules',
  title: "List the team's document reading rules",
  description:
    'The reading rules the team taught Hedgile: short instructions for how a kind of document is read ("our contract number is the buyer\'s reference"), each with its kind, optional vendor, who taught it and when, and whether it is on. Filter by kind and by vendor (vendorId: the rules for that vendor and the ones for every vendor). Only active rules by default; pass includeOff: true to see turned-off ones too. Follow the active rules when you read a document, and give the rule\'s id as ruleId of a field it shaped.',
  readOnly: true,
  input: z.object({
    kind: kindField.optional(),
    vendorId: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('A vendor (business partner id): its own rules and the ones for every vendor.'),
    includeOff: z.boolean().optional(),
    ...pageFields,
  }),
  run: async (ctx, input) => {
    const rules = await listReadingRules(ctx.tenant, {
      kind: input.kind,
      vendorId: input.vendorId,
      active: input.includeOff ? undefined : true,
    });
    const page = paginate(rules, input);
    return { ...page, items: page.items.map((r) => ruleView(r, ctx.baseUrl)) };
  },
});

export const addReadingRuleTool = organisationTool({
  name: 'add_reading_rule',
  title: 'Add a document reading rule',
  description:
    'Save a reading rule the person asked you to remember: one short plain-language instruction for one document kind, optionally only for one vendor (vendorId). Give sourceDraftId when it comes from a draft the person is checking (any member may then add it); without it only an admin can add a rule. example is an optional worked illustration: it never holds values, those always come from the document being read. The rule is recorded under the person with the date and the draft. Do not add a rule the person did not ask for.',
  readOnly: false,
  input: z.object({
    kind: kindField,
    instruction: z.string().trim().min(3).max(500),
    example: z.string().trim().max(1000).optional(),
    vendorId: z.string().trim().min(1).optional(),
    sourceDraftId: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('The draft this rule was learned from (draftId from create_document_draft).'),
  }),
  run: async (ctx, input) => {
    const rule = await addReadingRule(ctx.tenant, {
      kind: input.kind,
      instruction: input.instruction,
      example: input.example ?? null,
      partnerId: input.vendorId ?? null,
      sourceDraftId: input.sourceDraftId ?? null,
    });
    return ruleView(rule, ctx.baseUrl);
  },
});

export const updateReadingRuleTool = organisationTool({
  name: 'update_reading_rule',
  title: 'Edit or turn off a document reading rule (admins only)',
  description:
    'Change the wording, example or vendor of a reading rule, or turn it off (active: false) or on again (active: true). Admins only. Send only what changes; vendorId: null makes the rule apply to every vendor. Rules are never deleted: turn one off instead.',
  readOnly: false,
  input: z.object({
    ruleId: z.string().trim().min(1),
    instruction: z.string().trim().min(3).max(500).optional(),
    example: z.string().trim().max(1000).nullable().optional(),
    vendorId: z.string().trim().min(1).nullable().optional(),
    active: z.boolean().optional(),
  }),
  run: async (ctx, input) => {
    const rule = await updateReadingRule(ctx.tenant, input.ruleId, {
      instruction: input.instruction,
      example: input.example,
      partnerId: input.vendorId,
      active: input.active,
    });
    if (!rule) throw new ToolError(`There is no reading rule ${input.ruleId} in this organisation`);
    return ruleView(rule, ctx.baseUrl);
  },
});
