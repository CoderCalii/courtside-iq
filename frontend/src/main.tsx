import { Alerts } from "./alerts";
import { ResearchDesk } from "./research";
import { ScoreLab } from "./score-lab";
import { Explorer } from "./explorer";
import { ChartSpline } from "lucide-react";
import { Commands, Favorites } from "./commands";
import { PanelLeft } from "lucide-react";
import { isLive } from "./shared";
import { useView } from "./shared";
import React, { useState, useEffect } from "react";
import { Today } from "./pregame";

import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  LayoutDashboard,
  Newspaper,
  ClipboardCheck,
  CalendarDays,
  Shield,
  UsersRound,
  ChartNoAxesColumn,
  GitCompareArrows,
  MessagesSquare,
  FlaskConical,
  History,
  Database,
  Settings2,
  Menu,
  X,
  RefreshCw,
  Clock3,
} from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "./style.css";
import "./matchdesk.css";
import { Ctx, useApi, Team, Game, Select, Wait, date, go } from "./shared";
import { Overview, Matches } from "./league";
import { Teams, Players, Rankings, Compare } from "./scout";
import { DataCenter, Settings } from "./system";
import { Lab } from "./lab";
import { Results } from "./results";
import "./desk.css";
import { localDay } from "./shared";

const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 20000 } },
});
const pages = [
  ["overview", "Overview", LayoutDashboard],
  ["today", "Today's Games", Newspaper],
  ["matches", "Match Center", CalendarDays],
  ["teams", "Team Scouting", Shield],
  ["players", "Player Database", UsersRound],
  ["quarters", "Quarter Analytics", ChartNoAxesColumn],
  ["compare", "Matchup Analysis", GitCompareArrows],
  ["analytics", "Advanced Analytics", ChartSpline],
  ["research", "Ask the Desk", MessagesSquare],
  ["lab", "Prediction Lab", FlaskConical],
  ["backtesting", "Backtesting", History],
  ["results", "Results", ClipboardCheck],
  ["data", "Data Center", Database],
  ["settings", "Settings", Settings2],
] as const;
const groups: Record<number, string> = {
  0: "Workspace",
  3: "Scouting",
  9: "Models",
  12: "System",
};
history.scrollRestoration = "manual";
function App() {
  const [path, P] = useState(location.hash.slice(1)),
    [menu, M] = useState(false),
    [selected, S] = useView("main.season", 0),
    [defaultStage, T] = useView("main.stage", "regular"),
    [n, N] = useView("main.sample", 10),
    [tz, Z] = useState(localStorage.getItem("tz") || "Asia/Manila"),
    [refresh, F] = useState(false);
  useEffect(() => {
    function change() {
      P(location.hash.slice(1));
      M(false);
    }
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const [key, ...ids] = path.split("?")[0].split("/"),
    page = pages.find((p) => p[0] === key) || pages[0];
  const teams = useApi<Team[]>("teams"),
    photos = useApi<Record<string, string>>("player-photos", 3600000),
    cover = useApi("system/coverage"),
    updates = useApi("system/updates", 15000),
    health = useApi("system/health");
  const shared = [
    "analytics",
    "teams",
    "players",
    "compare",
    "research",
  ].includes(key)
    ? new URLSearchParams(path.split("?")[1] ?? "")
    : new URLSearchParams();
  const linkStage = shared.get("stage") ?? "";
  const stage = ["regular", "playoffs", "play-in", "cup-final"].includes(
    linkStage,
  )
    ? linkStage
    : defaultStage;
  function updateScope(season: number, stage: string) {
    S(season);
    T(stage);
    if (shared.size) {
      shared.set("season", String(season));
      shared.set("stage", stage);
      shared.delete("view");
      location.replace("#" + path.split("?")[0] + "?" + shared);
    }
  }
  const seasons: number[] = cover.data?.seasons.map((s: any) => s.season) || [],
    season = seasons.includes(Number(shared.get("season")))
      ? Number(shared.get("season"))
      : selected || seasons[0] || new Date().getFullYear(),
    params = "season=" + season + "&stage=" + stage;
  const games = useApi<Game[]>(
    cover.data && season ? "season?" + params : "",
    30000,
  );
  const status = updates.isError
    ? "unknown"
    : (updates.data?.worker ?? "unknown");
  const bad = [teams, cover, games, updates, health].some((q) => q.isError);
  const current = page[0];
  const title = current === "overview" ? "League overview" : page[1];
  useEffect(() => {
    document.title = title + " · NBA Intelligence Desk";
    const y = history.state?.deskY ?? 0;
    window.scrollTo(0, y);
    const remember = () =>
      history.replaceState({ ...history.state, deskY: window.scrollY }, "");
    window.addEventListener("scroll", remember);
    const saveOrigin = (event: MouseEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
        return;
      const link = (event.target as Element)?.closest<HTMLAnchorElement>(
        ".rank-scroll tbody a,.radar-link",
      );
      if (!link) return;
      history.replaceState(
        { ...history.state, deskY: window.scrollY, deskOrigin: link.hash },
        "",
      );
    };
    document.addEventListener("click", saveOrigin, true);
    const origin = history.state?.deskOrigin;
    let frame = 0;
    let timeout = 0,
      deadline = 0;
    function cancel() {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      for (const type of ["wheel", "pointerdown", "keydown", "touchstart"])
        window.removeEventListener(type, cancel);
    }
    if (origin && current === "overview") {
      history.replaceState({ ...history.state, deskOrigin: null }, "");
      const restore = () => {
        const link = Array.from(
          document.querySelectorAll<HTMLAnchorElement>(
            ".rank-scroll tbody a,.radar-link",
          ),
        ).find((el) => el.hash === origin);
        if (!link) {
          timeout = window.setTimeout(restore, 100);
          return;
        }
        const rect = link.getBoundingClientRect();
        if (rect.top < 120 || rect.bottom > window.innerHeight - 65)
          link.scrollIntoView({ block: "center" });
        link.focus({ preventScroll: true });
      };
      frame = requestAnimationFrame(restore);
      deadline = window.setTimeout(cancel, 8000);
      for (const type of ["wheel", "pointerdown", "keydown", "touchstart"])
        window.addEventListener(type, cancel, { once: true });
    }
    document.getElementById("page-title")?.focus({ preventScroll: true });
    return () => {
      cancel();
      window.clearTimeout(deadline);
      document.removeEventListener("click", saveOrigin, true);
      window.removeEventListener("scroll", remember);
    };
  }, [path, title]);
  useEffect(() => {
    if (!menu) return;
    const mobile = matchMedia("(max-width:1090px)");
    const close = () => M(false);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.querySelector<HTMLElement>("aside [aria-current]")?.focus();
    mobile.addEventListener("change", close);
    document.addEventListener("keydown", escape);
    return () => {
      mobile.removeEventListener("change", close);
      document.removeEventListener("keydown", escape);
      document.querySelector<HTMLElement>("header button.mobile")?.focus();
    };
  }, [menu]);
  const [minutes, lead] = useView("alerts.minutes", "30", true, true);
  const [muted, mute] = useView<string[]>("alerts.muted", [], true, true);
  const [compact, collapse] = useView("nav.compact", false);
  const [stars, update] = useState<string[]>(() => {
    try {
      const ids = JSON.parse(localStorage.getItem("desk.stars") || "[]");
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  });
  function toggle(key: string) {
    const next = stars.includes(key)
      ? stars.filter((x) => x !== key)
      : [...stars, key];
    update(next);
    try {
      localStorage.setItem("desk.stars", JSON.stringify(next));
    } catch {
      /* session only */
    }
  }
  const live = games.data?.filter(isLive).length;
  const when = updates.data?.last_success;
  const updated =
    when &&
    date(when, tz, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  const shortTime =
    when && localDay(when, tz) === localDay(new Date().toISOString(), tz)
      ? date(when, tz, { hour: "numeric", minute: "2-digit" })
      : updated;
  return (
    <div className={compact ? "app compact" : "app"}>
      <button
        className="jump-content"
        onClick={() => {
          const el = document.getElementById("desk-content");
          el?.focus({ preventScroll: true });
          window.scrollTo(0, 0);
        }}
      >
        Skip navigation
      </button>
      {menu && (
        <button
          className="shade"
          aria-label="Dismiss menu"
          onClick={() => M(false)}
        />
      )}
      <aside id="navigation" className={menu ? "open" : ""}>
        <a className="brand" href="#overview" onClick={() => M(false)}>
          <svg
            viewBox="0 0 42 42"
            width="40"
            height="40"
            fill="none"
            aria-hidden
          >
            <circle cx="21" cy="21" r="20" fill="#ff793e" />
            <g stroke="#0e1116" strokeWidth="2.3" transform="rotate(33 21 21)">
              <path d="M21 1v40M1 21h40M7 6Q25 21 7 36M35 6Q17 21 35 36" />
            </g>
          </svg>
          <div>
            NBA INTELLIGENCE<span>DESK</span>
          </div>
        </a>
        <button
          className="mobile close-menu"
          aria-label="Close navigation"
          onClick={() => M(false)}
        >
          <X size={18} />
        </button>
        <nav aria-label="Main">
          {pages.map(([id, name, Icon], i) => (
            <React.Fragment key={id}>
              {groups[i] && <small>{groups[i]}</small>}
              <a
                aria-label={name}
                title={name}
                aria-current={current === id ? "page" : undefined}
                href={"#" + id}
                onClick={() => M(false)}
              >
                <Icon size={18} />
                <span>{name}</span>
                {id === "matches" && !!live && (
                  <b className="live-count">{live} live</b>
                )}
              </a>
            </React.Fragment>
          ))}
        </nav>
        <button
          className="worker"
          onClick={() => {
            M(false);
            go("data");
          }}
        >
          <div className="inline">
            <i className={"led " + status} />
            Updates {status}
          </div>
          <small>
            {health.data?.predictions === "disabled"
              ? "Live predictions off"
              : "Model status unavailable"}
          </small>
        </button>
      </aside>
      <main inert={menu}>
        <header>
          <div className="inline">
            <button
              className="mobile"
              aria-label="Navigation"
              aria-expanded={menu}
              aria-controls="navigation"
              onClick={() => M(!menu)}
            >
              <Menu />
            </button>
            <button
              className="rail-toggle"
              aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => collapse(!compact)}
            >
              <PanelLeft size={18} />
            </button>
            <h1 id="page-title" tabIndex={-1}>
              {title}
            </h1>
          </div>
          <div className="inline">
            <Commands
              pages={pages.map(([key, label]) => ({
                key,
                label,
                hint: "Page",
              }))}
              stars={stars}
              toggle={toggle}
              games={games.data ?? []}
              teams={teams.data ?? []}
              params={params}
              tz={tz}
            />
            <Alerts
              minutes={minutes}
              lead={lead}
              muted={muted}
              mute={mute}
              stars={stars}
              tz={tz}
              teams={teams.data ?? []}
              toggle={toggle}
            />
            <Clock3 size={15} />
            <span>
              {date(new Date().toISOString(), tz, {
                weekday: "short",
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </span>
            <small>{tz.split("/").at(-1)?.replaceAll("_", " ")}</small>
          </div>
        </header>
        <div className="page" id="desk-content" tabIndex={-1}>
          <div className="heading">
            <div>
              <div className="inline muted" role="status">
                <i className={"led " + status} />
                {refresh ? (
                  "Refreshing…"
                ) : bad ? (
                  "Connection issue"
                ) : when ? (
                  <time
                    dateTime={when}
                    title={"Last update " + updated + " · " + tz}
                  >
                    <span>Last update {updated}</span>
                    <span aria-hidden="true">{shortTime}</span>
                  </time>
                ) : (
                  "No successful update yet"
                )}
                <button
                  disabled={refresh}
                  aria-busy={refresh}
                  aria-label="Reload dashboard"
                  title={
                    updated
                      ? "Last update " + updated + " · " + tz + " · Refresh"
                      : "Reload dashboard"
                  }
                  onClick={async () => {
                    F(true);
                    await client.invalidateQueries();
                    F(false);
                  }}
                >
                  <RefreshCw size={16} />
                </button>
              </div>
            </div>
            {![
              "today",
              "lab",
              "results",
              "backtesting",
              "settings",
              "data",
            ].includes(current) &&
              !(current === "matches" && ids[0]) && (
                <div className="inline">
                  <Select
                    value={season || ""}
                    label="Season"
                    items={(seasons.length ? seasons : [season]).map((s) => [
                      s,
                      s - 1 + "–" + String(s).slice(-2),
                    ])}
                    onChange={(v) => updateScope(+v, stage)}
                  />
                  <Select
                    value={stage}
                    label="Stage"
                    onChange={(v) => updateScope(season, v)}
                    items={[
                      ["regular", "Regular season"],
                      ["playoffs", "Playoffs"],
                      ["play-in", "Play-in"],
                      ["cup-final", "Cup final"],
                    ]}
                  />
                </div>
              )}
          </div>
          {!teams.data ||
          !games.data ||
          !cover.data ||
          !updates.data ||
          !health.data ? (
            <Wait error={bad} />
          ) : (
            <Favorites.Provider value={stars}>
              <Ctx.Provider
                value={{
                  teams: teams.data,
                  photos: photos.data,
                  gameList: games.data,
                  health: health.data,
                  coverage: cover.data,
                  updates: updates.data,
                  season,
                  stage,
                  params,
                  tz,
                  minutes,
                  muted,
                  window:
                    ["teams", "players", "compare"].includes(key) &&
                    [5, 10, 20, 30, 50, 100].includes(
                      Number(shared.get("window")),
                    )
                      ? Number(shared.get("window"))
                      : n,
                  profileQuery: shared,
                  changeProfile: (fields) => {
                    for (const [k, v] of Object.entries(fields))
                      shared.set(k, v);
                    location.replace("#" + path.split("?")[0] + "?" + shared);
                  },
                  setWindow: (v) => {
                    if (shared.has("window")) {
                      shared.set("window", String(v));
                      location.replace("#" + path.split("?")[0] + "?" + shared);
                    } else N(v);
                  },
                }}
              >
                {current === "overview" ? (
                  <Overview key={params + tz} />
                ) : current === "today" ? (
                  <Today />
                ) : current === "matches" ? (
                  <Matches key={params + tz + path} id={ids[0]} />
                ) : current === "teams" ? (
                  <Teams key={params + path} id={ids[0]} />
                ) : current === "players" ? (
                  <Players key={params + path} id={ids[0]} />
                ) : current === "quarters" ? (
                  <Rankings key={params} />
                ) : current === "compare" ? (
                  <Compare key={ids.join("/") + "?" + params} ids={ids} />
                ) : current === "analytics" ? (
                  <Explorer
                    key={path}
                    shared={shared.get("view")}
                    scope={updateScope}
                  />
                ) : current === "research" ? (
                  <ResearchDesk key={path} />
                ) : current === "data" ? (
                  <DataCenter />
                ) : current === "settings" ? (
                  <Settings
                    setTZ={(v) => {
                      Z(v);
                      localStorage.setItem("tz", v);
                    }}
                  />
                ) : current === "results" ? (
                  <Results />
                ) : current === "lab" ? (
                  <>
                    <div className="tabs lab-nav">
                      <a
                        className="more"
                        aria-current={ids[0] !== "scores" ? "page" : undefined}
                        href="#lab"
                      >
                        Model validation
                      </a>
                      <a
                        className="more"
                        aria-current={ids[0] === "scores" ? "page" : undefined}
                        href="#lab/scores"
                      >
                        Score simulations
                      </a>
                    </div>
                    {ids[0] === "scores" ? <ScoreLab /> : <Lab test={false} />}
                  </>
                ) : (
                  <Lab test={true} />
                )}
              </Ctx.Provider>
            </Favorites.Provider>
          )}
          <footer>
            ESPN · — means unavailable{" "}
            {current !== "settings" && <a href="/docs">API docs ↗</a>}
          </footer>
        </div>
        <nav className="dock" aria-label="Quick navigation">
          {[pages[0], pages[2], pages[3], pages[7]].map(([id, , Icon], i) => (
            <a
              key={id}
              href={"#" + id}
              aria-current={current === id ? "page" : undefined}
            >
              <Icon size={19} />
              {["Home", "Games", "Teams", "Analytics"][i]}
            </a>
          ))}
        </nav>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);
