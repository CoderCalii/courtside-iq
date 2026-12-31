import { useQuery } from "@tanstack/react-query";
import { useContext, useEffect, useRef, useState } from "react";
import { Favorites } from "./commands";
import { visibleAlerts, type AlertItem } from "./alert-filter";
import {
  recordVisit,
  frequent,
  newItems,
  savedPath,
  type MatchVisit,
  type SavedQuestion,
} from "./personal";
import { useView, apiOptions, useDesk, TeamMark, date } from "./shared";
import "./myDesk.css";

export function useSaved() {
  return useView<SavedQuestion[]>("personal.saved", [], true, true);
}
function useVisits() {
  return useView<MatchVisit[]>("personal.visits", [], true, true);
}
export function useComparison(home: string, away: string, loaded: boolean) {
  const d = useDesk();
  const [history, store] = useVisits();
  const last = useRef("");
  useEffect(() => {
    if (!loaded) return;
    const key = home + "/" + away + "?" + d.params;
    if (last.current === key) {
      if (history[0]?.size !== d.window)
        store(history.map((v, i) => (i === 0 ? { ...v, size: d.window } : v)));
      return;
    }
    last.current = key;
    store(recordVisit(history, home, away, d.params, d.window, Date.now()));
  }, [loaded, home, away, d.params, d.window]);
}
function scopeLabel(scope: string) {
  const params = new URLSearchParams(scope);
  const year = Number(params.get("season"));
  return year - 1 + "–" + String(year).slice(-2) + " · " + params.get("stage");
}
export function MyDesk() {
  const d = useDesk();
  const stars = useContext(Favorites);
  const [saved, save] = useSaved();
  const [visits, store] = useVisits();
  const { muted, minutes } = d;
  // The global Alerts control owns the refresh timer. Observe its cache here.
  const q = useQuery({
    ...apiOptions<{ items: AlertItem[]; as_of: string }>("alerts"),
    enabled: false,
    refetchInterval: false,
  });
  const [snapshot, remember] = useView<{ ids: string[]; at: string } | null>(
    "personal.last",
    null,
    true,
    true,
  );
  const [prior, baseline] = useState(snapshot);
  const [first] = useState(!snapshot);
  const [showAll, expand] = useState(false);
  const feed = q.data;
  const now = Date.now();
  const valid = feed && !q.isError && now - Date.parse(feed.as_of) < 90000;
  const items = visibleAlerts(
    valid ? feed.items : [],
    stars,
    true,
    muted,
    now,
    +minutes,
  );
  const changes = newItems(items, prior?.ids ?? null);
  useEffect(() => {
    if (!valid || document.hidden) return;
    const current = {
      ids: visibleAlerts(feed.items, [], false, [], now, +minutes).map(
        (x) => x.id,
      ),
      at: feed.as_of,
    };
    if (!prior) baseline(current);
    remember(current);
  }, [valid, feed?.as_of]);
  const matches = frequent(visits);
  return (
    <details className="mydesk">
      <summary>
        My desk{" "}
        <span>
          {changes.length > 0 && <b>{changes.length} new · </b>}
          {stars.length} {stars.length === 1 ? "favorite" : "favorites"} ·{" "}
          {saved.length} saved
        </span>
      </summary>
      <div className="desk-lists">
        <div>
          <h3>Since your last visit</h3>
          {!stars.length ? (
            <p>Use the star menu to follow teams, players and games.</p>
          ) : !valid ? (
            <p>
              {q.isError
                ? "Updates unavailable. Retrying…"
                : "Checking favorites…"}
            </p>
          ) : (
            <>
              <small>
                {prior && (!first || changes.length)
                  ? "Since " +
                    date(prior.at, d.tz, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    }) +
                    " · " +
                    d.tz
                  : "First visit · Tracking starts now"}
              </small>
              {!changes.length && (
                <p>No new favorite alerts in the current feed.</p>
              )}
              {(showAll ? changes : changes.slice(0, 4)).map((x) => (
                <a
                  key={x.id}
                  href={
                    "#" + x.link + (x.kind === "injury" ? "?tab=injuries" : "")
                  }
                >
                  <strong>{x.title}</strong>
                  <small>
                    {x.detail}
                    {x.kind === "tip"
                      ? " · " +
                        date(x.at, d.tz, { hour: "numeric", minute: "2-digit" })
                      : ""}
                  </small>
                </a>
              ))}
              {changes.length > 4 && (
                <button onClick={() => expand(!showAll)}>
                  {showAll ? "Show fewer" : "See all " + changes.length}
                </button>
              )}
              <small>Current alerts only · Up to 24 hours</small>
            </>
          )}
        </div>
        <div>
          <h3>Saved research</h3>
          {!saved.length && (
            <a href="#research">Ask the Desk and save a question ↗</a>
          )}
          {saved.map((item, i) => (
            <div className="saved-question" key={savedPath(item)}>
              <a href={savedPath(item)}>
                {item.text}
                <small>{scopeLabel(item.scope)}</small>
              </a>
              <button
                aria-label={"Remove " + item.text}
                onClick={() => save(saved.filter((_, j) => i !== j))}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <div>
          <h3>Frequent matchups</h3>
          {!matches.length && <a href="#compare">Compare two teams ↗</a>}
          {matches.map((v) => (
            <a
              key={v.home + v.away + v.scope}
              href={
                "#compare/" +
                v.home +
                "/" +
                v.away +
                "?" +
                v.scope +
                "&window=" +
                v.size
              }
            >
              <span>
                <TeamMark id={v.away} /> @ <TeamMark id={v.home} />
              </span>
              <small>
                {scopeLabel(v.scope)} ·{" "}
                {v.size === 100 ? "Full stage" : "Last " + v.size} · {v.count}{" "}
                {v.count === 1 ? "visit" : "visits"}
              </small>
            </a>
          ))}
          {!!matches.length && (
            <button onClick={() => store([])}>Clear matchup history</button>
          )}
        </div>
      </div>
      <small>
        Saved in this browser · Open a question to run it again with updated
        data.
      </small>
    </details>
  );
}
