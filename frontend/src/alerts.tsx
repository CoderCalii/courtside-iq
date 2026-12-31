import { useEffect, useRef, useState } from "react";
import { Bell, Star, X } from "lucide-react";
import { useApi, useView, Team, date, go, Select } from "./shared";
import {
  categories,
  visibleAlerts,
  followed,
  type AlertItem,
} from "./alert-filter";
import "./alerts.css";

type Feed = {
  items: AlertItem[];
  injuries: string;
  stale: number;
  as_of: string;
};
export function Alerts({
  stars,
  tz,
  teams,
  toggle,
  minutes,
  lead,
  muted,
  mute,
}: {
  minutes: string;
  lead: (v: string) => void;
  muted: string[];
  mute: (v: string[]) => void;
  stars: string[];
  tz: string;
  teams: Team[];
  toggle: (key: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const clubPicker = useRef<HTMLDetailsElement>(null);
  const [ready, enable] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => enable(true), 1500);
    return () => clearTimeout(timer);
  }, []);
  const q = useApi<Feed>(ready ? "alerts" : "", 30000);
  const [only, scope] = useView("alerts.scope", true, true, true);
  const [read, mark] = useView<string[]>("alerts.read", [], true, true);
  const [now, tick] = useState(Date.now);
  const [unread, filter] = useView("alerts.unread", false);
  const [banner, notify] = useView("alerts.banner", true, true, true);
  const [notice, show] = useState<string>("");
  const previous = useRef<Set<string> | null>(null);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const feed = q.data;
  const valid = feed && !q.isError && now - Date.parse(feed.as_of) < 90000;
  const all = visibleAlerts(
    valid ? feed.items : [],
    stars,
    false,
    muted,
    Math.max(now, q.dataUpdatedAt),
    +minutes,
  );
  const items = only ? all.filter((x) => followed(x, stars)) : all;
  const fresh = items.filter((x) => !read.includes(x.id));
  const list = unread ? fresh : items;
  const toast =
    banner && fresh.find((x) => x.id === notice && followed(x, stars));
  useEffect(() => {
    if (!valid) return;
    const old = previous.current;
    previous.current = new Set(all.map((x) => x.id));
    if (
      !old ||
      !banner ||
      ref.current?.open ||
      document.visibilityState !== "visible"
    )
      return;
    const next = fresh.find((x) => !old.has(x.id) && followed(x, stars));
    if (next) show(next.id);
  }, [q.dataUpdatedAt, now]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => show(""), 8000);
    return () => clearTimeout(timer);
  }, [notice]);
  function seen(ids: string[]) {
    mark([...new Set([...ids, ...read])].slice(0, 500));
  }
  function open() {
    show("");
    if (!stars.length && only && clubPicker.current)
      clubPicker.current.open = true;
    ref.current?.showModal();
  }
  function follow(x: AlertItem) {
    seen([x.id]);
    show("");
    ref.current?.close();
    go(x.link + (x.kind === "injury" ? "?tab=injuries" : ""));
  }
  return (
    <>
      <button
        className="alert-bell"
        aria-label="Alerts"
        title={fresh.length + " unread alerts"}
        onClick={open}
      >
        <Bell size={18} />
        {fresh.length > 0 && <b>{fresh.length > 99 ? "99+" : fresh.length}</b>}
      </button>
      {toast && (
        <div role="status" className="alert-toast">
          <button onClick={() => follow(toast)}>
            <strong>{toast.title}</strong>
            {toast.detail} ·{" "}
            {date(toast.at, tz, { hour: "numeric", minute: "2-digit" })}
          </button>
          <button onClick={() => show("")} aria-label="Dismiss alert banner">
            <X size={17} />
          </button>
        </div>
      )}
      <dialog className="alert-dialog" aria-label="Alert center" ref={ref}>
        <div className="alert-heading">
          <h2>Alerts</h2>
          <button
            aria-label="Close alerts"
            onClick={() => ref.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <div className="alert-scope">
          <button aria-pressed={only} onClick={() => scope(true)}>
            Favorites · {all.filter((x) => followed(x, stars)).length}
          </button>
          <button aria-pressed={!only} onClick={() => scope(false)}>
            League · {all.length}
          </button>
        </div>
        <details>
          <summary>Alert preferences</summary>
          <label>
            Before tipoff
            <Select
              label="Before tipoff"
              value={minutes}
              items={[15, 30, 60].map((n) => [n, n + " minutes"])}
              onChange={lead}
            />
          </label>
          {Object.entries(categories).map(([k, v]) => (
            <label key={k}>
              {v}
              <input
                type="checkbox"
                checked={!muted.includes(k)}
                onChange={() =>
                  mute(
                    muted.includes(k)
                      ? muted.filter((m) => m !== k)
                      : [...muted, k],
                  )
                }
              />
            </label>
          ))}
          <label>
            In-app banners for favorites
            <input
              type="checkbox"
              checked={banner}
              onChange={() => notify(!banner)}
            />
          </label>
          <small>
            Banners appear for new favorite alerts while this tab is visible.
            Player stars track injury changes and standout games. Game and team
            stars track related events.
          </small>
        </details>
        <details ref={clubPicker}>
          <summary>Follow teams</summary>
          <div className="alert-clubs">
            {teams.map((t) => (
              <button
                key={t.id}
                aria-label={"Follow " + t.name}
                aria-pressed={stars.includes("teams/" + t.id)}
                onClick={() => toggle("teams/" + t.id)}
              >
                {t.code}
              </button>
            ))}
          </div>
          <small>Use Search to star players and individual games.</small>
        </details>
        <div className="alert-heading">
          <label>
            <input
              type="checkbox"
              checked={unread}
              onChange={() => filter(!unread)}
            />{" "}
            Unread only ({fresh.length})
          </label>
          <button
            className="more"
            disabled={!fresh.length}
            onClick={() => seen(fresh.map((x) => x.id))}
          >
            Mark all read
          </button>
        </div>
        {!valid ? (
          <p>
            {q.isPending
              ? "Checking for alerts…"
              : "Current alerts unavailable. Retrying automatically."}
          </p>
        ) : (
          <>
            {!!feed.stale && !muted.includes("clutch") && (
              <p>
                Fresh scores unavailable for {feed.stale} live{" "}
                {feed.stale === 1 ? "game" : "games"}. Clutch alerts withheld
                for those games.
              </p>
            )}
            {feed.injuries !== "fresh" && !muted.includes("injury") && (
              <p>Injury changes need two recent reports.</p>
            )}
            {!list.length && (
              <p>
                {unread
                  ? "No unread alerts."
                  : only
                    ? "No current alerts for your favorites. Follow a team or switch to League."
                    : "No alerts match your preferences."}
              </p>
            )}
            {list.map((x) => (
              <button
                key={x.id}
                className="alert-entry"
                data-read={read.includes(x.id)}
                onClick={() => follow(x)}
              >
                <span>
                  <small>
                    {categories[x.kind]}{" "}
                    {followed(x, stars) && (
                      <Star size={12} fill="currentColor" />
                    )}
                  </small>
                  <strong>{x.title}</strong>
                  {x.detail}
                </span>
                <small>
                  {x.kind === "tip" || x.kind === "final" || x.kind === "stat"
                    ? "Tip · "
                    : ""}
                  {date(x.at, tz, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </small>
              </button>
            ))}
          </>
        )}
        <details>
          <summary>What triggers an alert?</summary>
          <small>
            Clutch time means the final five minutes of Q4 or overtime with a
            margin of five or less and a score no older than six minutes. Finals
            cover games tipped in the past 24 hours. Standouts require 40
            points, 20 rebounds, 15 assists, five steals, five blocks or a
            triple-double. Injury changes expire after six hours. All alerts use
            the current league schedule regardless of historical filters.
          </small>
        </details>
      </dialog>
    </>
  );
}
