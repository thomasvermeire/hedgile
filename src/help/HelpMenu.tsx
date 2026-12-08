import { CircleHelp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { allHelpTopics, tours, type HelpTopic } from './help';
import { markTourDone, toursDone } from './tours';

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

/** The card of a running tour: the step's text, pointing at its element on the page. */
function TourCard({
  tour,
  onDone,
  onClose,
}: {
  tour: HelpTopic;
  onDone: () => void;
  onClose: () => void;
}) {
  const steps = tour.walkthrough ?? [];
  const [index, setIndex] = useState(0);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const step = steps[index];

  useEffect(() => {
    if (step && pathname !== step.route) void navigate(step.route);
  }, [step, pathname, navigate]);

  useEffect(() => {
    if (!step || pathname !== step.route) return;
    let found: Element | null = null;
    const look = () => {
      if (found) return;
      found = document.querySelector(`[data-tour="${step.target}"]`);
      if (found) {
        found.classList.add('tour-highlight');
        found.scrollIntoView?.({ block: 'center' });
      }
    };
    look();
    const timer = window.setInterval(look, 100);
    return () => {
      window.clearInterval(timer);
      found?.classList.remove('tour-highlight');
    };
  }, [step, pathname]);

  if (!step) return null;
  const last = index === steps.length - 1;
  return (
    <div className="tour-card" role="dialog" aria-label={`Tour: ${tour.title}`}>
      <p className="eyebrow">
        {tour.title} · step {index + 1} of {steps.length}
      </p>
      <p>{step.text}</p>
      <div className="copy-row">
        <button
          type="button"
          className="button"
          disabled={index === 0}
          onClick={() => setIndex(index - 1)}
        >
          Back
        </button>
        {last ? (
          <button type="button" className="button" onClick={onDone}>
            Finish
          </button>
        ) : (
          <button type="button" className="button" onClick={() => setIndex(index + 1)}>
            Next
          </button>
        )}
        <button type="button" className="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

/** The '?' button in the top bar: a menu of the help topics, each showing its text from help.ts. */
export function HelpMenu() {
  const [open, setOpen] = useState(false);
  const [topicId, setTopicId] = useState<string | null>(null);
  const [done, setDone] = useState<string[]>(() => toursDone());
  const [running, setRunning] = useState<HelpTopic | null>(null);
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
              <h2>Tours</h2>
              <ul aria-label="Tours" style={{ listStyle: 'none', padding: 0 }}>
                {tours().map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      className="help__topic-button"
                      onClick={() => {
                        setRunning(t);
                        setOpen(false);
                      }}
                    >
                      {done.includes(t.id) && (
                        <span role="img" aria-label="Done">
                          {'\u2713 '}
                        </span>
                      )}
                      <strong>{t.title}</strong>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {running && (
        <TourCard
          key={running.id}
          tour={running}
          onClose={() => setRunning(null)}
          onDone={() => {
            setDone(markTourDone(running.id));
            setRunning(null);
          }}
        />
      )}
    </div>
  );
}
