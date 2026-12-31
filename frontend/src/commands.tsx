import { teamMatches, playerChoices } from "./integrity";
import { useEffect, useRef, useState, createContext } from "react";
import { Search, Star, X } from "lucide-react";
import { Game, Team, Data, useApi, date, localDay, isLive, go } from "./shared";

export const Favorites = createContext<string[]>([]);
export const follows = (g: Game, stars: string[]) =>
  stars.includes("teams/" + g.home) ||
  stars.includes("teams/" + g.away) ||
  stars.includes("matches/" + g.id);
const clean = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
type Entry = { key: string; label: string; hint: string; star?: boolean };
export function Commands({
  pages,
  games,
  teams,
  params,
  tz,
  stars,
  toggle,
}: {
  pages: Entry[];
  games: Game[];
  teams: Team[];
  params: string;
  tz: string;
  stars: string[];
  toggle: (key: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, set] = useState(false),
    [term, search] = useState(""),
    [only, filter] = useState(false),
    [index, pick] = useState(0);
  function show(saved = false) {
    filter(saved);
    search("");
    pick(0);
    set(true);
    ref.current?.showModal();
    ref.current?.querySelector("input")?.focus();
  }
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show();
      }
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  const directory = useApi<Data[]>(open ? "directory?" + params : "");
  const text = clean(term);
  const names = new Map(teams.map((t) => [t.id, t.code]));
  const found: Entry[] = [];
  if (open) {
    const matches = (s: string) => clean(s).includes(text);
    const clubs = teams.filter((t) => matches(t.name + " " + t.code));
    const pair = text.split(/\s+(?:vs\.?|at|@)\s+/);
    if (pair.length === 2) {
      const [away, home] = pair.map((k) => teamMatches(k, teams));
      for (const a of away)
        for (const h of home)
          if (a.id !== h.id)
            found.push({
              key: "compare/" + h.id + "/" + a.id,
              label: a.code + " at " + h.code,
              hint: "Compare",
            });
    }
    found.push(...pages.filter((x) => matches(x.label + " " + x.key)));
    const add = (x: Entry) => {
      if (!only || stars.includes(x.key)) found.push({ ...x, star: true });
    };
    clubs.forEach((t) =>
      add({ key: "teams/" + t.id, label: t.name, hint: t.code }),
    );
    playerChoices(directory.data ?? [], teams).forEach(([id, label]) => {
      if (matches(label)) add({ key: "players/" + id, label, hint: "Player" });
    });
    const today = localDay(new Date().toISOString(), tz);
    const day =
      text === "yesterday"
        ? new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10)
        : today;
    const now = Date.now();
    const ids = new Set(clubs.map((t) => t.id));
    games
      .filter(
        (g) =>
          only ||
          !text ||
          ids.has(g.home) ||
          ids.has(g.away) ||
          matches(g.id) ||
          (text === "live" && isLive(g)) ||
          (["today", "yesterday"].includes(text) &&
            localDay(g.tip, tz) === day),
      )
      .sort(
        (a, b) =>
          Math.abs(Date.parse(a.tip) - now) - Math.abs(Date.parse(b.tip) - now),
      )
      .forEach((g) =>
        add({
          key: "matches/" + g.id,
          label: names.get(g.away) + " at " + names.get(g.home),
          hint: isLive(g)
            ? "Live"
            : date(g.tip, tz, {
                month: "short",
                day: "numeric",
                year: "numeric",
              }),
        }),
      );
  }
  const items = found
    .filter(
      (x) =>
        !only ||
        (stars.includes(x.key) &&
          (!text || clean(x.label + " " + x.hint).includes(text))),
    )
    .sort(
      (a, b) => Number(stars.includes(b.key)) - Number(stars.includes(a.key)),
    )
    .slice(0, only ? found.length : 40);
  const active = Math.min(index, items.length - 1);
  function visit(key: string) {
    ref.current?.close();
    go(key);
  }
  return (
    <>
      <button
        className="lookup"
        aria-label="Search dashboard"
        onClick={() => show()}
      >
        <Search size={17} />
        <span>Search</span>
        <kbd>Ctrl K</kbd>
      </button>
      <button
        className="saved"
        aria-label="Favorites"
        onClick={() => show(true)}
      >
        <Star size={18} fill={stars.length ? "currentColor" : "none"} />
      </button>
      <dialog
        className="palette"
        ref={ref}
        aria-label="Search and favorites"
        onClose={() => {
          if (!ref.current?.open) set(false);
        }}
      >
        <div className="inline">
          <Search size={18} />
          <input
            aria-label="Search"
            placeholder="Teams, players, games or pages"
            value={term}
            onChange={(e) => {
              search(e.target.value);
              pick(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && items[active]) {
                e.preventDefault();
                visit(items[active].key);
              }
              if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                e.preventDefault();
                const next = Math.max(
                  0,
                  Math.min(
                    items.length - 1,
                    active + (e.key === "ArrowDown" ? 1 : -1),
                  ),
                );
                pick(next);
                document
                  .getElementById("hit" + next)
                  ?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          <button
            aria-label="Close search"
            onClick={() => ref.current?.close()}
          >
            <X />
          </button>
        </div>
        <button
          className="more"
          onClick={() => {
            filter(!only);
            pick(0);
            search("");
          }}
        >
          {only ? "Browse all" : "Favorites · " + stars.length}
        </button>
        <small>
          {only
            ? "Saved on this device"
            : "Try “Boston vs Miami”, “live” or “yesterday”"}
        </small>
        <div className="hits">
          {items.map((x, i) => (
            <div
              key={x.key}
              id={"hit" + i}
              className={active === i ? "highlight" : ""}
            >
              <button onClick={() => visit(x.key)}>
                {x.label}
                <small>{x.hint}</small>
              </button>
              {x.star && (
                <button
                  aria-pressed={stars.includes(x.key)}
                  aria-label={"Favorite " + x.label}
                  onClick={() => toggle(x.key)}
                >
                  <Star
                    size={16}
                    fill={stars.includes(x.key) ? "currentColor" : "none"}
                  />
                </button>
              )}
            </div>
          ))}
          {!items.length && (
            <p>
              {directory.isPending
                ? "Searching…"
                : only
                  ? stars.length
                    ? "No favorites match this search, season and stage. Your stars are saved."
                    : "Browse all to star teams, players and games."
                  : "No matches in this season and stage."}
            </p>
          )}
          {directory.isError && <p>Player directory unavailable.</p>}
        </div>
      </dialog>
    </>
  );
}
