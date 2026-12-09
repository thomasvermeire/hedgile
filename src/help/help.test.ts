import { describe, expect, it } from 'vitest';
import {
  allHelpTopics,
  getHelp,
  getHelpToolResult,
  helpIndex,
  helpTopic,
  renderPrompt,
  tours,
} from './help';

const TOPIC_IDS = [
  'connect',
  'claude',
  'settings',
  'market-data',
  'purchasing',
  'sales',
  'quality',
  'valuation-and-reporting',
];

describe('the help source', () => {
  it('AC1: get_help without a topic returns the index of every topic', () => {
    const result = getHelpToolResult({});
    expect(result).toEqual({ topics: helpIndex() });
    expect(helpIndex().map((t) => t.id)).toEqual(TOPIC_IDS);
    for (const entry of helpIndex()) {
      expect(entry.title).not.toBe('');
      expect(entry.summary).not.toBe('');
    }
    expect(getHelpToolResult({ topic: '  ' })).toEqual({ topics: helpIndex() });
  });

  it('AC1: get_help with a topic returns its text and walkthrough steps', () => {
    const result = getHelpToolResult({ topic: 'connect' });
    expect(result).toEqual({ topic: helpTopic('connect') });
    if (!('topic' in result)) throw new Error('expected a topic');
    expect(result.topic.paragraphs.length).toBeGreaterThan(0);
    expect(result.topic.bullets.length).toBeGreaterThan(0);
    expect(result.topic.walkthrough?.length).toBeGreaterThan(0);
    for (const step of result.topic.walkthrough ?? []) {
      expect(step.route).toMatch(/^\//);
      expect(step.target).not.toBe('');
      expect(step.text).not.toBe('');
    }
  });

  it('AC1: an unknown topic gives an error that names the topics that exist', () => {
    const result = getHelpToolResult({ topic: 'weather' });
    expect(result).toEqual({ error: 'Unknown help topic "weather".', topics: TOPIC_IDS });
  });

  it('AC1: the result is plain JSON', () => {
    const result = getHelpToolResult({ topic: 'claude' });
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    expect(getHelp('claude')).toEqual(result);
  });

  it('has every topic with text, and unique ids', () => {
    const topics = allHelpTopics();
    expect(new Set(topics.map((t) => t.id)).size).toBe(topics.length);
    for (const topic of topics) {
      expect(topic.paragraphs.length, topic.id).toBeGreaterThan(0);
      expect(topic.bullets.length, topic.id).toBeGreaterThan(0);
    }
  });

  it('AC3: the connect steps mention LaimonID and switching the connector on in each chat', () => {
    const steps = (helpTopic('connect')?.bullets ?? []).join(' ');
    expect(steps).toMatch(/sign in with LaimonID/i);
    expect(steps).toMatch(/EACH chat/);
    expect(steps).toMatch(/switch Hedgile on/i);
  });

  it('AC4: the second starter prompt takes the signed-in user name', () => {
    const prompts = helpTopic('claude')?.prompts ?? [];
    expect(prompts).toHaveLength(2);
    expect(renderPrompt(prompts[0]!, 'Anna Peeters')).toBe(
      'List the open purchase contracts in Hedgile.'
    );
    const second = renderPrompt(prompts[1]!, 'Anna Peeters');
    expect(second).toContain('LME Nickel Cash Settlement');
    expect(second).toContain('Anna Peeters');
    expect(second).not.toContain('{name}');
  });

  it('AC2: help points to Process > Documents for uploading a PDF, never the old Process Documents name', () => {
    const text = JSON.stringify(allHelpTopics());
    expect(text).toContain('Process > Documents');
    expect(text).not.toContain('Process Documents');
    expect(text).not.toContain('Claude > New document');
    const claude = JSON.stringify(helpTopic('claude'));
    expect(claude).toContain('open Process > Documents and drop the PDF');
  });

  it('lists the topics that have a walkthrough as tours', () => {
    expect(tours().map((t) => t.id)).toEqual(['connect', 'settings']);
  });
});
