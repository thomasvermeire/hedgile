import { describe, expect, it } from 'vitest';
import { getHelp } from '../../help/help';
import { getHelpTool } from './help';
import { allTools } from './index';

describe('get_help through the Claude connector', () => {
  const run = (args: unknown) => getHelpTool.execute({} as never, args);

  it('AC1: get_help is a read-only tool of the connector', () => {
    expect(allTools.find((t) => t.name === 'get_help')).toBe(getHelpTool);
    expect(getHelpTool.readOnly).toBe(true);
  });

  it('AC1: without a topic it returns the index; with a topic its text and walkthrough steps', async () => {
    expect(await run({})).toEqual(getHelp());
    const claude = (await run({ topic: 'connect' })) as { topic: { walkthrough?: unknown[] } };
    expect(claude).toEqual(getHelp('connect'));
    expect(claude.topic.walkthrough?.length).toBeGreaterThan(0);
  });

  it('AC5: the tool answers with exactly the help source, so Claude matches the page and the ? menu', async () => {
    const { topics } = getHelp() as { topics: { id: string }[] };
    expect(topics.length).toBeGreaterThan(0);
    for (const { id } of topics) {
      expect(await run({ topic: id })).toEqual(getHelp(id));
    }
  });
});
