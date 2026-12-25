import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RadioTower, Trash2 } from "lucide-react";
import { fetchContractEvents, fetchLatestLedger } from "../lib/stellar/api";
import type { DecodedEvent, EventKind } from "../lib/stellar/decode";
import type { NetworkId } from "../lib/stellar/config";
import { Addr, Badge, Card, EmptyState, ErrorBox, Spinner, fmtNum } from "../components/ui";

const POLL_MS = 6000;
const MAX_EVENTS = 120;
const KIND_FILTERS: { id: "all" | EventKind; label: string }[] = [
  { id: "all", label: "All" },
  { id: "transfer", label: "Transfers" },
  { id: "approve", label: "Approves" },
  { id: "mint", label: "Mints" },
  { id: "burn", label: "Burns" },
  { id: "unknown", label: "Other" },
];

function kindTone(kind: EventKind): string {
  switch (kind) {
    case "transfer": return "ok";
    case "mint": return "accent";
    case "burn":
    case "clawback": return "danger";
    case "approve": return "warn";
    default: return "neutral";
  }
}

/**
 * Feature 3 — Live Soroban Event Sentinel.
 * Polls RPC getEvents, decodes ScVal topics/values in the browser and
 * classifies them the same way the backend indexer (src/stellar/) does.
 */
export default function Events({ network }: { network: NetworkId }) {
  const [events, setEvents] = useState<DecodedEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [kindFilter, setKindFilter] = useState<"all" | EventKind>("all");
  const [search, setSearch] = useState("");
  const [lastLedger, setLastLedger] = useState<number | null>(null);
  const cursorRef = useRef<string | null>(null);
  const seenRef = useRef<Set<string>>(new Set());
  const lastLedgerRef = useRef<number>(0);

  const merge = useCallback((incoming: DecodedEvent[]) => {
    const fresh = incoming.filter((e) => !seenRef.current.has(e.id));
    if (!fresh.length) return;
    for (const e of fresh) seenRef.current.add(e.id);
    setEvents((prev) => {
      const merged = [...fresh.reverse(), ...prev];
      // de-dupe defensively + cap
      const ids = new Set<string>();
      return merged.filter((e) => (ids.has(e.id) ? false : (ids.add(e.id), true))).slice(0, MAX_EVENTS);
    });
  }, []);

  const initialLoad = useCallback(async () => {
    setLoading(true);
    try {
      const latest = await fetchLatestLedger(network);
      lastLedgerRef.current = latest;
      setLastLedger(latest);
      const start = Math.max(1, latest - 150);
      const { events: rows, cursor } = await fetchContractEvents(
        network,
        { startLedger: start, endLedger: latest, limit: 100 },
        3
      );
      cursorRef.current = cursor;
      rows.forEach((e) => seenRef.current.add(e.id));
      setEvents([...rows].reverse().slice(0, MAX_EVENTS));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [network]);

  // Reset + initial load whenever the network switches.
  useEffect(() => {
    seenRef.current.clear();
    cursorRef.current = null;
    setEvents([]);
    void initialLoad();
  }, [initialLoad]);

  // Polling loop.
  useEffect(() => {
    if (paused) return;
    const id = setInterval(async () => {
      try {
        const latest = await fetchLatestLedger(network);
        if (latest > lastLedgerRef.current) {
          lastLedgerRef.current = latest;
          setLastLedger(latest);
        }
        const { events: rows, cursor } = await fetchContractEvents(
          network,
          cursorRef.current
            ? { cursor: cursorRef.current, limit: 100 }
            : { startLedger: Math.max(1, latest - 5), limit: 100 },
          2
        );
        if (cursor) cursorRef.current = cursor;
        if (rows.length) merge(rows);
      } catch (e) {
        // keep the stream alive on transient RPC errors but surface it
        setError(e instanceof Error ? e.message : String(e));
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [network, paused, merge]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((e) => {
      if (kindFilter !== "all" && e.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        e.eventName.toLowerCase().includes(q) ||
        e.contractId.toLowerCase().includes(q) ||
        e.txHash.toLowerCase().includes(q) ||
        e.summary.toLowerCase().includes(q)
      );
    });
  }, [events, kindFilter, search]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const e of events) c[e.kind] = (c[e.kind] ?? 0) + 1;
    return c;
  }, [events]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Live Soroban Event Sentinel</h1>
          <p className="page-sub">
            Feature 3 of 3 — every contract event the RPC emits, decoded in your browser
            (same normalizer as the backend indexer in <code className="inline-code">src/stellar/</code>).
          </p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className={`btn ${paused ? "btn-primary" : "btn-ghost"}`}
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? <><Play size={14} /> Resume</> : <><Pause size={14} /> Pause</>}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => { seenRef.current.clear(); setEvents([]); void initialLoad(); }}
          >
            <Trash2 size={14} /> Reset
          </button>
        </div>
      </div>

      <div className="stream-status">
        <span className={paused ? "live-chip paused" : "live-chip"}>
          <span className={`live-dot ${paused ? "off" : ""}`} /> {paused ? "PAUSED" : "STREAMING"}
        </span>
        <span className="muted mono-sm">
          <RadioTower size={13} className="inline-icon" /> latest ledger{" "}
          <strong>{lastLedger ? `#${fmtNum(lastLedger)}` : "…"}</strong> · {events.length} events buffered ·
          poll every {POLL_MS / 1000}s
        </span>
      </div>

      {error ? <ErrorBox message={error} /> : null}

      <Card>
        <div className="filter-bar">
          <input
            className="filter-input mono"
            placeholder="Filter by contract (C…), tx hash, or event name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            spellCheck={false}
          />
          <div className="chip-row">
            {KIND_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`chip ${kindFilter === f.id ? "chip-active" : ""}`}
                onClick={() => setKindFilter(f.id)}
              >
                {f.label}
                {f.id !== "all" && counts[f.id] ? ` (${counts[f.id]})` : ""}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <Spinner label="Subscribing to the last ~150 ledgers of events…" />
        ) : filtered.length === 0 ? (
          <EmptyState title="No events match">
            {events.length === 0
              ? "Waiting for the next ledgers to close — new Soroban events will stream in automatically."
              : "Try a different filter or search term."}
          </EmptyState>
        ) : (
          <ul className="event-list">
            {filtered.map((e) => (
              <li key={e.id} className="event-row">
                <div className="event-main">
                  <Badge tone={kindTone(e.kind)}>{e.eventName}</Badge>
                  <span className="event-summary">{e.summary}</span>
                </div>
                <div className="event-meta mono-sm">
                  <span className="muted">contract</span>{" "}
                  <Addr value={e.contractId} network={network} kind="contract" head={8} tail={6} />
                  <span className="muted">tx</span>{" "}
                  <Addr value={e.txHash} network={network} kind="tx" head={8} tail={6} />
                  <span className="muted">ledger</span> <span>#{fmtNum(e.ledger)}</span>
                </div>
                <details className="event-raw">
                  <summary>topics / value</summary>
                  <pre className="code-block">{JSON.stringify({ topics: e.topics, value: e.value }, null, 2)}</pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
