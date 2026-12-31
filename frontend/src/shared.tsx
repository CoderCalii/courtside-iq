import { nbaDate } from "./integrity";
import {
  type MouseEvent,
  createContext,
  useContext,
  useState,
  ReactNode,
  CSSProperties,
} from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  SortingState,
  flexRender,
} from "@tanstack/react-table";
import { ArrowUpDown } from "lucide-react";
export type Team = {
  espn: number;
  id: number;
  code: string;
  name: string;
  conference: string;
  division: string;
};
export type Game = {
  season?: number;
  stage?: string;
  id: string;
  home: number;
  away: number;
  tip: string;
  day: string;
  splits?: [number, number, number][] | null;
  hp: number | null;
  ap: number | null;
  status: string;
};
export type Data = Record<string, any>;
export type Desk = {
  photos?: Record<string, string>;
  teams: Team[];
  gameList: Game[];
  season: number;
  stage: string;
  params: string;
  tz: string;
  health: Data;
  updates: Data;
  coverage: Data;
  minutes: string;
  muted: string[];
  window: number;
  profileQuery: URLSearchParams;
  changeProfile: (fields: Record<string, string>) => void;
  setWindow: (n: number) => void;
};
export const Ctx = createContext<Desk>(null!);
export const useDesk = () => useContext(Ctx);
export function PlayerName({
  id,
  name,
}: {
  id: string | number;
  name: string;
}) {
  const src = useDesk().photos?.[id];
  const [failed, fail] = useState<string>();
  const parts = (name || "").trim().split(/\s+/);
  const initials =
    (parts[0][0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "");
  return (
    <span className="player-name">
      <span className="portrait" aria-hidden="true">
        {initials}
        {src && failed !== src && (
          <img
            key={src}
            alt=""
            src={src}
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            onLoad={(e) => e.currentTarget.classList.add("loaded")}
            onError={() => fail(src)}
          />
        )}
      </span>
      <span>{name || "—"}</span>
    </span>
  );
}
export const apiOptions = <T = Data,>(path: string, interval = 60000) => ({
  queryKey: [path],
  enabled: !!path,
  refetchInterval: interval,
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<T> => {
    const r = await fetch("/api/v1/" + path, { signal });
    if (!r.ok) throw Error("Unavailable");
    return r.json();
  },
});
export const go = (path: string) => {
  location.hash = path;
};
export const fmt = (v?: number | null, n = 1) =>
  v == null ? "—" : v.toFixed(n);
export const pct = (v?: number) => (v == null ? "—" : fmt(100 * v) + "%");
export const count = (v?: number) => v?.toLocaleString("en-US") ?? "—";
export const signed = (v?: number) =>
  v == null ? (
    "—"
  ) : (
    <span className={v < 0 ? "neg" : v > 0 ? "pos" : ""}>
      {v > 0 ? "+" : ""}
      {fmt(v)}
    </span>
  );
export const date = (
  iso: string,
  tz: string,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" },
) =>
  iso
    ? new Date(iso).toLocaleString("en-US", { ...options, timeZone: tz })
    : "—";
const dayFormats = new Map<string, Intl.DateTimeFormat>();
export function localDay(iso: string, tz: string) {
  let formatter = dayFormats.get(tz);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: tz });
    dayFormats.set(tz, formatter);
  }
  return formatter.format(new Date(iso));
}
export const nickname = (t: Team) => t.name.split(" ").at(-1);
export const statuses = (g: Game) =>
  g.hp != null ? "Final" : g.status.slice(7).replaceAll("_", " ").toLowerCase();
export const isLive = (g: Game) =>
  ["STATUS_IN_PROGRESS", "STATUS_HALFTIME", "STATUS_END_PERIOD"].includes(
    g.status,
  );
export const colors: Record<string, string> = {
  ATL: "ec525e",
  BOS: "21b780",
  BKN: "aab2bd",
  CHA: "00baba",
  CHI: "fb4267",
  CLE: "c55774",
  DAL: "459cf2",
  DEN: "eebf44",
  DET: "518bf7",
  GSW: "528bff",
  HOU: "ff505b",
  IND: "ffca50",
  LAC: "ed5560",
  LAL: "b28bff",
  MEM: "7fa8ef",
  MIA: "e94870",
  MIL: "4cb182",
  MIN: "83b8ee",
  NOP: "c6ae81",
  NYK: "ff933f",
  OKC: "4aabff",
  ORL: "458deb",
  PHI: "649cff",
  PHX: "fc8547",
  POR: "ee5358",
  SAC: "ad89f8",
  SAS: "aabdd6",
  TOR: "fa5050",
  UTA: "ba8fff",
  WAS: "eb6268",
};
export function Badge({ team }: { team: Team }) {
  const [failed, setFailed] = useState<number>();
  if (failed !== team.id)
    return (
      <img
        className="team-logo"
        src={"/api/v1/team-logos/" + team.id + ".svg"}
        width="30"
        height="30"
        alt=""
        onError={() => setFailed(team.id)}
      />
    );
  return (
    <span
      aria-hidden
      className="badge"
      style={{ "--club": "#" + colors[team.code] } as CSSProperties}
    >
      {team.code}
    </span>
  );
}
export function TeamMark({
  id,
  full = false,
  children,
}: {
  id: number | string;
  full?: boolean;
  children?: ReactNode;
}) {
  const t = useDesk().teams.find((t) => t.id === Number(id) || t.code === id);
  if (!t) return <>{children ?? id}</>;
  return (
    <span className="team-mark">
      <Badge key={t.id} team={t} />
      <span>{children ?? (full ? t.name : t.code)}</span>
    </span>
  );
}
export function Matchup({
  away,
  home,
  full = false,
}: {
  away: number;
  home: number;
  full?: boolean;
}) {
  return (
    <span className="match-label">
      <TeamMark id={away} full={full} /> @ <TeamMark id={home} full={full} />
    </span>
  );
}
export function TeamLink({
  team,
  full = false,
}: {
  team: Team;
  full?: boolean;
}) {
  return (
    <button className="team" onClick={() => go("teams/" + team.id)}>
      <Badge team={team} />
      {full ? team.name : nickname(team)}
    </button>
  );
}
export function TeamSelect(props: React.ComponentProps<typeof Select>) {
  const team = useDesk().teams.find((t) => t.id === Number(props.value));
  return (
    <span className="team-select">
      {team && <Badge key={team.id} team={team} />}
      <Select {...props} />
    </span>
  );
}
export function Select({
  value,
  items,
  onChange,
  label,
}: {
  value: any;
  items: (string | number | [string | number, string])[];
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {items.map((x) => {
        const [v, t] = Array.isArray(x) ? x : [x, x];
        return (
          <option key={v} value={v}>
            {t}
          </option>
        );
      })}
    </select>
  );
}
export function Tabs({
  items,
  value,
  change,
}: {
  items: string[];
  value: string;
  change: (v: string) => void;
}) {
  return (
    <div className="tabs">
      {items.map((x) => (
        <button key={x} aria-pressed={x === value} onClick={() => change(x)}>
          {x}
        </button>
      ))}
    </div>
  );
}
export function Sample() {
  const d = useDesk();
  return (
    <Select
      label="Sample size"
      value={d.window}
      onChange={(v) => d.setWindow(+v)}
      items={[5, 10, 20, 30, 50, 100].map((x) => [
        x,
        x === 100 ? "Full stage" : "Last " + x,
      ])}
    />
  );
}
export function Empty({
  children = "No matches. Try changing the filters.",
}: {
  children?: ReactNode;
}) {
  return <div className="empty">{children}</div>;
}
export function Wait({ error }: { error: boolean }) {
  if (error)
    return (
      <div className="empty" role="alert">
        Couldn’t load data.{" "}
        <button className="link" onClick={() => location.reload()}>
          Reload page
        </button>
      </div>
    );
  return (
    <div role="status" aria-busy="true" className="skeleton">
      <span className="sr-only">Loading records</span>
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
function openRow(event: MouseEvent<HTMLTableRowElement>) {
  const target = event.target as Element;
  if (
    event.defaultPrevented ||
    event.ctrlKey ||
    event.shiftKey ||
    event.metaKey ||
    event.altKey ||
    target.closest("a,button,input,select,summary") ||
    window.getSelection()?.toString()
  )
    return;
  const actions = event.currentTarget.querySelectorAll<HTMLElement>(
    "button:not(:disabled),a[href]",
  );
  if (actions.length === 1) actions[0].click();
}
export function Panel({
  title,
  action,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="panelhead">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Stats({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="stats">
      {items.map(([k, v]) => (
        <div key={k}>
          <small>{k}</small>
          <strong>{v ?? "—"}</strong>
        </div>
      ))}
    </div>
  );
}
export function Table({
  mobile,
  empty,
  heads,
  rows,
}: {
  mobile?: number;
  empty?: ReactNode;
  heads: ReactNode[];
  rows: ReactNode[][];
}) {
  return rows.length ? (
    <>
      {mobile != null && (
        <div className="mobile-list">
          {rows.map((row, i) => (
            <div key={i} className="mobile-rank">
              <div>
                {row[0]}
                {heads[0] === "Player" && (
                  <small className="player-meta">
                    {row[3]} · {row[2]} GP
                  </small>
                )}
              </div>
              <span>
                {heads[mobile]} <b>{row[mobile]}</b>
              </span>
              <details>
                <summary>Stats</summary>
                <div>
                  {row.map(
                    (cell, j) =>
                      j !== 0 &&
                      j !== mobile && (
                        <div key={j} className="line">
                          <small>{heads[j]}</small>
                          {cell ?? "—"}
                        </div>
                      ),
                  )}
                </div>
              </details>
            </div>
          ))}
        </div>
      )}

      <div
        className={mobile == null ? "scroll" : "scroll desktop-list"}
        tabIndex={0}
        role="region"
        aria-label="Scrollable table"
      >
        <table>
          <thead>
            <tr>
              {heads.map((k, index) => (
                <th scope="col" key={index}>
                  {k}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} onClick={openRow}>
                {r.map((x, j) => (
                  <td key={j}>{x ?? "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  ) : (
    <Empty>{empty}</Empty>
  );
}
export type Col = [string, string, ((row: Data) => ReactNode)?];
export function SortGrid({
  cols,
  rows,
  sort,
}: {
  cols: Col[];
  rows: Data[];
  sort: string;
}) {
  const [sorting, set] = useState<SortingState>([
    { id: sort, desc: sort !== "name" },
  ]);
  const grid = useReactTable<Data>({
    data: rows,
    columns: cols.map(([key, title, render]) => ({
      id: key,
      header: title,
      accessorFn: (r) => r[key] ?? undefined,
      sortUndefined: "last",
      cell: (x) => (render ? render(x.row.original) : (x.getValue() ?? "—")),
    })),
    state: { sorting },
    onSortingChange: set,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    autoResetPageIndex: false,
  });
  const metric = sorting[0]?.id ?? sort;
  const render = (row: Data, col: Col) =>
    col[2] ? col[2](row) : (row[col[0]] ?? "—");
  const main = cols.find((x) => x[0] === metric) ?? cols[0];
  const secondary = main === cols[0] ? cols[1] : main;
  return rows.length ? (
    <>
      {" "}
      <div className="mobile-list">
        <div className="inline">
          <Select
            label="Sort by"
            value={metric}
            items={cols.map(([key, label]) => [key, label])}
            onChange={(id) =>
              set([
                {
                  id,
                  desc: !["name", "allowed", "defensive_rating"].includes(id),
                },
              ])
            }
          />
          <button
            className="more"
            onClick={() => set([{ id: metric, desc: !sorting[0]?.desc }])}
          >
            {sorting[0]?.desc ? "High first ↓" : "Low first ↑"}
          </button>
        </div>
        {grid.getRowModel().rows.map(({ original: r, id }) => (
          <div key={id} className="mobile-rank">
            {render(r, cols[0])}
            <span>
              {secondary[1]} <b>{render(r, secondary)}</b>
            </span>
            <details>
              <summary>Stats</summary>
              <div>
                {cols.slice(1).map((col) => (
                  <div className="line" key={col[0]}>
                    <small>{col[1]}</small>
                    {render(r, col)}
                  </div>
                ))}
              </div>
            </details>
          </div>
        ))}
      </div>
      <div className="desktop-list">
        <div
          className="scroll"
          tabIndex={0}
          role="region"
          aria-label="Scrollable table"
        >
          <table>
            <thead>
              {grid.getHeaderGroups().map((g) => (
                <tr key={g.id}>
                  {g.headers.map((h) => (
                    <th
                      scope="col"
                      aria-sort={
                        h.column.getIsSorted() === "desc"
                          ? "descending"
                          : h.column.getIsSorted() === "asc"
                            ? "ascending"
                            : undefined
                      }
                      key={h.id}
                    >
                      <button onClick={h.column.getToggleSortingHandler()}>
                        {String(h.column.columnDef.header)}{" "}
                        {h.column.getIsSorted() ? (
                          h.column.getIsSorted() === "desc" ? (
                            "↓"
                          ) : (
                            "↑"
                          )
                        ) : (
                          <ArrowUpDown size={11} />
                        )}
                      </button>
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {grid.getRowModel().rows.map((r) => (
                <tr key={r.id} onClick={openRow}>
                  {r.getVisibleCells().map((c) => (
                    <td key={c.id}>
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  ) : (
    <Empty />
  );
}

export const useApi = <T = Data,>(path: string, interval = 60000) =>
  useQuery(apiOptions<T>(path, interval));
export function useView<T>(
  key: string,
  initial: T,
  restore = true,
  persistent = false,
) {
  const name = "desk9." + key;
  const [value, set] = useState<T>(() => {
    try {
      if (!restore) return initial;
      return (
        JSON.parse(
          (persistent ? localStorage : sessionStorage).getItem(name) ?? "null",
        ) ?? initial
      );
    } catch {
      return initial;
    }
  });
  return [
    value,
    (next: T) => {
      set(next);
      try {
        (persistent ? localStorage : sessionStorage).setItem(
          name,
          JSON.stringify(next),
        );
      } catch {
        /* Storage blocked */
      }
    },
  ] as const;
}

export function useCalendar() {
  const d = useDesk();
  const [local, setLocal] = useView("calendar." + d.params + d.tz, "");
  const [nba, setNBA] = useView("today.nba." + d.params + d.tz, "");
  function chooseLocal(value: string) {
    setLocal(value);
    const game =
      value && d.gameList.find((g) => localDay(g.tip, d.tz) === value);
    setNBA(game ? nbaDate(game.day) : "");
  }
  function chooseNBA(value: string) {
    setNBA(value);
    const game = value && d.gameList.find((g) => nbaDate(g.day) === value);
    setLocal(game ? localDay(game.tip, d.tz) : "");
  }
  return { local, nba, chooseLocal, chooseNBA };
}

export function SavedDetails({
  storage,
  initial = false,
  ...props
}: React.ComponentProps<"details"> & { storage: string; initial?: boolean }) {
  const [open, set] = useView("details." + storage, initial);
  return (
    <details
      {...props}
      open={open}
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open !== open)
          set(e.currentTarget.open);
      }}
    />
  );
}
