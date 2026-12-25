import { useState, type ReactNode } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { NETWORKS, shortId, type NetworkId } from "../lib/stellar/config";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}

export function Stat({
  label,
  value,
  sub,
  mono = false,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className={`stat-value ${mono ? "mono" : ""}`}>{value}</div>
      {sub ? <div className="stat-sub">{sub}</div> : null}
    </div>
  );
}

export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="spinner-wrap" role="status">
      <div className="spinner" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="error-box" role="alert">
      <strong>Something went wrong.</strong>
      <span>{message}</span>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {children ? <div className="empty-body">{children}</div> : null}
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="copy-btn"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          /* clipboard unavailable */
        }
      }}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? "Copied" : label}
    </button>
  );
}

/** Truncated address/hash with copy button and (optional) explorer link. */
export function Addr({
  value,
  network,
  kind = "account",
  link = true,
  head = 10,
  tail = 8,
}: {
  value: string;
  network: NetworkId;
  kind?: "account" | "contract" | "tx" | "ledger";
  link?: boolean;
  head?: number;
  tail?: number;
}) {
  const base = NETWORKS[network].explorerUrl;
  const href =
    kind === "account"
      ? `${base}/account/${value}`
      : kind === "contract"
        ? `${base}/contract/${value}`
        : kind === "ledger"
          ? `${base}/ledger/${value}`
          : `${base}/tx/${value}`;
  return (
    <span className="addr">
      <code title={value}>{shortId(value, head, tail)}</code>
      <CopyButton text={value} label="" />
      {link ? (
        <a href={href} target="_blank" rel="noreferrer" title="Open in Stellar Expert" className="addr-link">
          <ExternalLink size={12} />
        </a>
      ) : null}
    </span>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: string; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function timeAgo(iso: string, now = Date.now()): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const s = Math.floor(diff / 1000);
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function fmtNum(n: number): string {
  return n.toLocaleString("en-US");
}
