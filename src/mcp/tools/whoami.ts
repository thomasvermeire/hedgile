import { z } from 'zod';
import { userTool } from './types.js';

/** Who Claude acts as: the signed-in person, and the organisations and roles they have. */
export const whoami = userTool({
  name: 'whoami',
  title: 'Who am I in Hedgile',
  description:
    "Who you act as in Hedgile: the signed-in person, their organisations and their role in each. Everything you do is done under this person's name and role. Call it first, and use organisationId from here when the person belongs to more than one organisation.",
  readOnly: true,
  input: z.object({}),
  run: async (ctx) => ({
    user: { id: ctx.principal.userId, name: ctx.principal.name, email: ctx.principal.email },
    organisations: ctx.principal.memberships.map((m) => ({
      id: m.organisationId,
      name: m.organisationName,
      role: m.role,
    })),
    app: ctx.baseUrl,
  }),
});
