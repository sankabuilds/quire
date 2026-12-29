import { useEffect, useState } from "react";
import { progressOf, type Book } from "./books";

function duration(ms: number) {
  const minutes = Math.floor(ms / 60000);
  if (!minutes) return ms ? "<1m" : "0m";
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function day(date: Date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
}

function summary(book: Book) {
  let time = 0;
  let gain = 0;
  for (const session of book.sessions ?? []) {
    time += session.ms;
    gain += Math.max(0, session.to - session.from);
  }
  const remaining = 1 - (book.progress ?? 0);
  const estimate =
    time >= 60_000 &&
    gain >= 0.01 &&
    remaining > 0 &&
    book.status !== "Finished"
      ? duration((time * remaining) / gain)
      : undefined;
  return { book, time, estimate };
}

export default function Statistics({
  books,
  open,
  change,
}: {
  books: Book[];
  open: (book: Book) => void;
  change: (books: Book[]) => void;
}) {
  const [enabled, setEnabled] = useState(localStorage.readingHistory !== "off");
  const [goal, setGoal] = useState(Number(localStorage.dailyGoal ?? 20));
  const [confirm, setConfirm] = useState(false);
  const [limit, setLimit] = useState(10);
  const [today, setToday] = useState(() => day(new Date()));
  useEffect(() => {
    const timer = setInterval(() => {
      const now = day(new Date());
      if (+today !== +now) setToday(now);
    }, 30000);
    return () => clearInterval(timer);
  }, [today]);

  const sessions = books
    .flatMap((book) =>
      (book.sessions ?? []).map((session) => ({ ...session, book })),
    )
    .sort((a, b) => b.start - a.start);
  const totals = new Map<number, number>();
  for (const { start, ms } of sessions) {
    const key = +day(new Date(start));
    totals.set(key, (totals.get(key) ?? 0) + ms);
  }
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = day(today, i - 6);
    return { date, time: totals.get(+date) ?? 0 };
  });
  const read = week[6].time;
  const peak = Math.max(1, ...week.map((d) => d.time));
  let streak = 0;
  while (totals.has(+day(today, (read ? 0 : -1) - streak))) streak++;
  const rows = books
    .map(summary)
    .filter((row) => row.time)
    .sort((a, b) => b.time - a.time);

  return (
    <div className="statistics">
      <h1>Reading statistics</h1>
      <section>
        <div className="stat-grid">
          <div>
            <small>Today</small>
            <strong>{duration(read)}</strong>
          </div>
          <div>
            <small>Last 7 days</small>
            <strong>
              {duration(week.reduce((sum, d) => sum + d.time, 0))}
            </strong>
          </div>
          <div>
            <small>Day streak</small>
            <strong>{streak}</strong>
          </div>
          <div>
            <small>All time</small>
            <strong>
              {duration(rows.reduce((sum, r) => sum + r.time, 0))}
            </strong>
          </div>
        </div>
        <div className="stat-grid week">
          {week.map(({ date, time }) => (
            <div key={+date}>
              {duration(time)}
              <div className="bar">
                <span style={{ height: `${(100 * time) / peak}%` }} />
              </div>
              {+date === +today
                ? "Today"
                : date.toLocaleDateString(undefined, { weekday: "short" })}
            </div>
          ))}
        </div>
        <div className="stat-row">
          <label>
            Daily goal{" "}
            <select
              value={goal}
              onChange={(e) => {
                localStorage.dailyGoal = e.target.value;
                setGoal(Number(e.target.value));
              }}
            >
              {[0, 5, 10, 15, 20, 30, 45, 60, 90, 120].map((n) => (
                <option key={n} value={n}>
                  {n ? `${n} minutes` : "Off"}
                </option>
              ))}
            </select>
          </label>
          {goal > 0 && (
            <>
              <progress
                aria-label="Daily goal progress"
                max={goal * 60000}
                value={read}
              />
              <span>
                {read >= goal * 60000
                  ? "Goal reached"
                  : `${Math.ceil(goal - read / 60000)} min left`}
              </span>
            </>
          )}
        </div>
      </section>
      <section>
        <label>
          <input
            type="checkbox"
            checked={enabled}
            onChange={() => {
              localStorage.readingHistory = enabled ? "off" : "on";
              setEnabled(!enabled);
            }}
          />{" "}
          Record reading sessions
        </label>
        <p>
          Sessions stay on this device. Timing pauses when Quire loses focus or
          after two minutes without input. Turning recording off keeps past
          sessions.
        </p>
        {!!sessions.length &&
          (confirm ? (
            <>
              <p>
                Delete all reading sessions? Your progress, notes and bookmarks
                will stay.
              </p>
              <div className="tools">
                <button onClick={() => setConfirm(false)}>Cancel</button>
                <button
                  className="danger"
                  onClick={() => {
                    change(rows.map(({ book }) => ({ ...book, sessions: [] })));
                    setConfirm(false);
                  }}
                >
                  Delete all sessions
                </button>
              </div>
            </>
          ) : (
            <button className="danger" onClick={() => setConfirm(true)}>
              Clear session history
            </button>
          ))}
      </section>
      {!sessions.length ? (
        <p>No reading sessions yet.</p>
      ) : (
        <>
          <section>
            <h2>Time by book</h2>
            <p>
              Estimates use your progress after at least a minute of reading and
              1% of the book. Skipping pages can affect them.
            </p>
            {rows.map(({ book, time, estimate }) => (
              <div className="stat-row" key={book.id}>
                <button onClick={() => open(book)}>{book.title}</button>
                <span>{progressOf(book)}%</span>
                <span>{duration(time)} read</span>
                {estimate && <span>~{estimate} left</span>}
              </div>
            ))}
          </section>
          <section>
            <h2>Reading sessions</h2>
            {sessions.slice(0, limit).map(({ book, start, ms }) => (
              <div className="stat-row" key={`${book.id}:${start}`}>
                <span>{book.title}</span>
                <time>
                  {new Date(start).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </time>
                <span>{duration(ms)}</span>
              </div>
            ))}
            {sessions.length > limit && (
              <button onClick={() => setLimit(limit + 20)}>Show more</button>
            )}
          </section>
        </>
      )}
    </div>
  );
}
