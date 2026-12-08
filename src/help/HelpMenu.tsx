import { CircleHelp } from 'lucide-react';
import { useState } from 'react';
import { allHelpTopics, type HelpTopic } from './help';

/** The text of one help topic: the same paragraphs and bullets the Claude page and get_help show. */
export function HelpTopicText({ topic }: { topic: HelpTopic }) {
  return (
    <div>
      {topic.paragraphs.map((p) => (
        <p key={p}>{p}</p>
      ))}
      <ul>
        {topic.bullets.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
    </div>
  );
}

/** The '?' button in the top bar: a menu of the help topics, each showing its text from help.ts. */
export function HelpMenu() {
  const [open, setOpen] = useState(false);
  const [topicId, setTopicId] = useState<string | null>(null);
  const topics = allHelpTopics();
  const selected = topics.find((t) => t.id === topicId) ?? null;
  return (
    <div className="help">
      <button
        type="button"
        className="icon-button"
        aria-label="Help"
        title="Help"
        aria-expanded={open}
        data-tour="help-button"
        onClick={() => setOpen((o) => !o)}
      >
        <CircleHelp aria-hidden="true" size={16} />
      </button>
      {open && (
        <div className="help__panel" role="dialog" aria-label="Help topics">
          {selected ? (
            <>
              <button type="button" className="help__topic-button" onClick={() => setTopicId(null)}>
                All topics
              </button>
              <h2>{selected.title}</h2>
              <HelpTopicText topic={selected} />
            </>
          ) : (
            <>
              <h2>Help</h2>
              <ul aria-label="Topics" style={{ listStyle: 'none', padding: 0 }}>
                {topics.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      className="help__topic-button"
                      onClick={() => setTopicId(t.id)}
                    >
                      <strong>{t.title}</strong>
                      <br />
                      <span className="muted">{t.summary}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
