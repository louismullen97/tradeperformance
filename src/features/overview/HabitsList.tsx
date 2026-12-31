import { useState } from 'react';
import { addHabit, habitsOn, removeHabit, setDaily, toggleHabit, type Habits } from '../../domain/habits/habits';
import { pulse } from '../../ui/motion';
import { Icon } from '../../ui/primitives';

/** Your own daily habits, inside Today's Habits row: tick each off (they count in the Review's Discipline), add or remove them. */
export function HabitsList({ today, habits, onChange }: { today: string; habits: Habits; onChange: (h: Habits) => void }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState(false);
  // New goals are for today only (the list starts empty tomorrow) unless set to repeat every day.
  const [daily, setDailyNew] = useState(false);
  const list = habitsOn(habits, today);
  const done = habits.done[today] ?? [];
  const add = () => {
    if (title.trim()) onChange(addHabit(habits, title, today, daily));
    setTitle('');
    setAdding(false);
  };
  return (
    <div className="habits">
      <div className="habits__head">
        {list.length > 0 && (
          <button type="button" className="link small habits__edit" onClick={() => setEditing((e) => !e)}>
            {editing ? 'Done' : 'Edit'}
          </button>
        )}
      </div>
      <ul className="habits__list">
        {list.map((x) => {
          const on = done.includes(x.id);
          return (
            <li key={x.id}>
              <button
                type="button"
                className={`habit ${on ? 'is-done' : ''}`}
                aria-pressed={on}
                onClick={(e) => {
                  onChange(toggleHabit(habits, x.id, today));
                  if (!on) void pulse(e.currentTarget.querySelector('.habit__box'));
                }}
              >
                <span className="habit__box" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                </span>
                <span className="habit__name">{x.title}</span>
              </button>
              {editing && (
                <button type="button" className={`habit__repeat ${x.until ? '' : 'is-on'}`} aria-pressed={!x.until} title="Repeat every day, or today only" onClick={() => onChange(setDaily(habits, x.id, today, !!x.until))}>
                  {x.until ? 'Today only' : 'Every day'}
                </button>
              )}
              {editing && (
                <button type="button" className="icon-btn" aria-label={`Remove ${x.title}`} onClick={() => onChange(removeHabit(habits, x.id, today))}>
                  <Icon name="x" size={12} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {adding ? (
        <form
          className="habits__add"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input className="input" autoFocus maxLength={60} value={title} placeholder="e.g. Gym, Webinar" aria-label="New habit" onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (setTitle(''), setAdding(false))} />
          <span className="segmented habits__when" role="radiogroup" aria-label="How often">
            <button type="button" role="radio" aria-checked={!daily} className={daily ? '' : 'is-active'} onClick={() => setDailyNew(false)}>
              Today only
            </button>
            <button type="button" role="radio" aria-checked={daily} className={daily ? 'is-active' : ''} onClick={() => setDailyNew(true)}>
              Every day
            </button>
          </span>
          <button type="submit" className="btn btn--sm btn--primary">
            Add
          </button>
        </form>
      ) : (
        <button type="button" className="habits__new" onClick={() => setAdding(true)}>
          + Add a habit
        </button>
      )}
    </div>
  );
}
