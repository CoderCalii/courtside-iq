import { TeamMark, TeamSelect } from "./shared";
import { useState } from "react";
import {
  useApi,
  useDesk,
  date,
  Select,
  Panel,
  Stats,
  Table,
  Data,
  count,
  Wait,
} from "./shared";
export function Settings({ setTZ }: { setTZ: (s: string) => void }) {
  const d = useDesk();
  return (
    <>
      <Panel title="Display preferences">
        <div className="tools">
          Time zone{" "}
          <Select
            label="Time zone"
            items={["Asia/Manila", "America/New_York", "UTC"]}
            value={d.tz}
            onChange={setTZ}
          />
        </div>
        <p>Saved on this device. Game logs and imports use Eastern dates.</p>
      </Panel>
      <Panel title="Workspace">
        <a className="more" href="/docs">
          API documentation ↗
        </a>

        <a className="more" href="/scouting">
          Open advanced scouting filters →
        </a>
      </Panel>
    </>
  );
}
function Admin() {
  const d = useDesk(),
    [action, S] = useState("all"),
    [team, T] = useState(String(d.teams[0].id)),
    [game, G] = useState(""),
    [start, A] = useState(""),
    [end, B] = useState(""),
    [token, K] = useState(""),
    [message, M] = useState(""),
    [sending, F] = useState(false);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (sending) return;
    F(true);
    M("");
    try {
      const r = await fetch("/api/v1/admin/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({
          action,
          ...(action === "team"
            ? { team: +team }
            : action === "game"
              ? { game }
              : action === "range"
                ? { start, end }
                : {}),
        }),
      });
      const result = await r.json();
      M(
        r.ok
          ? result.queued
            ? result.queued + " requests added to the update queue."
            : "Nothing to queue."
          : typeof result.detail === "string"
            ? result.detail
            : "Check your inputs.",
      );
    } catch {
      M("Request failed. Check the server.");
    } finally {
      F(false);
      K("");
    }
  }
  return (
    <Panel title="Manual sync">
      <form className="tools" onSubmit={send}>
        <Select
          label="Action"
          value={action}
          onChange={S}
          items={[
            ["all", "All rosters & injuries"],
            ["team", "Team roster & injuries"],
            ["range", "Schedule date range"],
            ["game", "Individual game"],
            ["retry", "Retry failed requests"],
            ["reconcile", "Reconcile last 72 hours"],
          ]}
        />
        {action === "team" && (
          <TeamSelect
            label="Roster"
            value={team}
            items={d.teams.map((t) => [t.id, t.name])}
            onChange={T}
          />
        )}
        {action === "range" && (
          <>
            <label>
              From{" "}
              <input
                required
                type="date"
                aria-label="Start date"
                value={start}
                onChange={(e) => A(e.target.value)}
              />
            </label>
            <label>
              Through{" "}
              <input
                required
                type="date"
                aria-label="End date"
                value={end}
                onChange={(e) => B(e.target.value)}
              />
            </label>
          </>
        )}
        {action === "game" && (
          <input
            placeholder="ESPN game ID"
            aria-label="ESPN game ID"
            required
            inputMode="numeric"
            value={game}
            onChange={(e) => G(e.target.value)}
          />
        )}
        <input
          type="password"
          autoComplete="off"
          placeholder="Admin token"
          aria-label="Admin token"
          value={token}
          required
          onChange={(e) => K(e.target.value)}
        />
        <button disabled={sending} className="primary">
          {sending ? "Submitting…" : "Queue update"}
        </button>
      </form>
      <p role="status">
        {message ||
          (action === "range"
            ? "Choose up to 31 Eastern schedule dates."
            : "Admin token required.")}
      </p>
    </Panel>
  );
}
export function DataCenter() {
  const d = useDesk(),
    q = useApi("system/quality", 30000),
    u = d.updates,
    h = d.health,
    counts = u.counts ?? {},
    when = (v: string) =>
      date(v, d.tz, { dateStyle: "short", timeStyle: "medium" });
  const total = d.coverage.seasons?.reduce(
    (v: number, r: Data) => v + r.finals - r.boxed,
    0,
  );
  return (
    <>
      <Panel
        title="ESPN updates"
        action={<span className="pill">{u.worker ?? "Unknown"}</span>}
      >
        <Stats
          items={[
            ["Last check", when(u.heartbeat)],
            ["Last success", when(u.last_success)],
            ["Queued", counts.pending ?? 0],
            ["Retrying", counts.retry ?? 0],
            ["Failed tasks", counts.failed ?? 0],
            ["Missing box scores", total],
          ]}
        />
        <p>
          {count(h.games)} fixtures · {count(h.players)} players ·{" "}
          {count(h.periods)} periods · {count(h.plays)} play events
        </p>
      </Panel>
      <Admin />
      <Panel title="Update queue">
        <Table
          empty="No pending updates."
          heads={["Task", "State", "Due", "Attempts", "Error"]}
          rows={(u.queue || []).map((r: Data) => [
            r.id,
            r.state,
            when(r.due),
            r.attempts,
            r.error,
          ])}
        />
      </Panel>
      <Panel title="Coverage">
        <Table
          heads={["Season", "Finals", "Box scores", "Missing"]}
          rows={(d.coverage.seasons || []).map((r: Data) => [
            r.season,
            r.finals,
            r.boxed,
            r.finals - r.boxed,
          ])}
        />
      </Panel>
      {!q.data ? (
        <Wait error={q.isError} />
      ) : (
        <>
          <Panel title="Feed freshness">
            <Table
              heads={["Feed", "Latest receipt", "Freshness"]}
              rows={q.data.feeds.map((r: Data) => [
                r.kind === "injuries" ? (
                  "League injuries"
                ) : (
                  <>
                    <TeamMark
                      full
                      id={d.teams.find((t) => t.espn === +r.item)?.id ?? r.item}
                    />{" "}
                    roster
                  </>
                ),
                when(r.retrieved),
                Date.now() - Date.parse(r.retrieved) >
                (r.kind === "injuries" ? 6 : 26) * 3600000
                  ? "Stale"
                  : "Recent",
              ])}
            />
          </Panel>
          <Panel title="Failed requests">
            <Table
              empty="No failed requests."
              heads={["Request", "Updated", "Error"]}
              rows={q.data.failed.map((r: Data) => [
                r.key,
                when(r.updated),
                r.error,
              ])}
            />
          </Panel>
          <Panel title="Historical quality findings">
            <p>
              Latest 50 findings, including resolved errors. Total recorded ·{" "}
              {h.historical_issues}
            </p>
            <Table
              heads={["Item", "Received", "Finding"]}
              rows={q.data.history.map((r: Data) => [
                r.item,
                when(r.retrieved),
                r.error,
              ])}
            />
          </Panel>
        </>
      )}
    </>
  );
}
