import { useState } from 'react';
import { addHabit, habitsOn, removeHabit, toggleHabit, type Habits } from '../../domain/habits/habits';
import { pulse } from '../../ui/motion';
import { Icon } from '../../ui/primitives';

/** Your own daily habits under Today: tick each off (they count in the Review's Discipline), add or remove them. */
export function HabitsList({ today, habits, onChange }: { today: string; habits: Habits; onChange: (h: Habits) => void }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState(false);
  const list = habitsOn(habits, today);
  const done = habits.done[today] ?? [];
  const add = () => {
    if (title.trim()) onChange(addHabit(habits, title, today));
    setTitle('');
    setAdding(false);
  };
  return (
    <div className="habits">
      <div className="habits__head">
        <span className="habits__title">Habits</span>
        {list.length > 0 && <span className="muted small">{list.filter((x) => done.includes(x.id)).length}/{list.length}</span>}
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
          <input className="input" autoFocus maxLength={60} value={title} placeholder="e.g. Gym, Webinar" aria-label="New habit" onChange={(e) => setTitle(e.target.value)} onBlur={add} onKeyDown={(e) => e.key === 'Escape' && (setTitle(''), setAdding(false))} />
        </form>
      ) : (
        <button type="button" className="habits__new" onClick={() => setAdding(true)}>
          + Add a habit
        </button>
      )}
    </div>
  );
}
