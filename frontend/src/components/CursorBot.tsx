import { useEffect, useRef, useState, type FormEvent } from "react";
import { Send, Volume2, X } from "lucide-react";
import { FALLBACK_ANSWER, SUGGESTED_QUESTIONS, findKnowledgeAnswer } from "../lib/bot-knowledge";
import { answerFromOnline } from "../lib/bot-online";

/**
 * Sentinel Bot — a parked robot companion (bottom-right, easy to click or
 * tap). Its eyes follow the pointer. Two ways it helps:
 *  - Hover/focus anything interactive and its bubble (silently) explains
 *    what that thing does.
 *  - Click/tap it and it hops, speaks a page-aware tip in its recorded
 *    voice, and opens an ask panel: type a question about Sentinel and
 *    the bot answers from lib/bot-knowledge.ts (offline keyword matching),
 *    with a Listen button that reads the last answer via browser TTS.
 * Visible on touch devices too — stationary, so it stays easy to hit.
 */

const PAGE_LINES: Record<string, string[]> = {
  overview: [
    "Hi! I'm the Sentinel Bot. Network Pulse shows live ledgers and transaction volume as they happen.",
    "Tip: switch between testnet and mainnet at the top, I'll follow you either way.",
  ],
  events: [
    "This is Event Sentinel: contract events, decoded live. Bell any contract to get alerted.",
    "Leave this tab open and I'll watch the stream with you.",
  ],
  explorer: [
    "Explorer: paste any account, contract, or transaction hash and I'll show you what's inside.",
    "New to testnet? The Explorer can fund a fresh account with Friendbot.",
  ],
  simulator: [
    "Simulator: we estimate the fee first, then your wallet signs. No surprises, no keys here.",
    "Try a payment, watch the simulation, then send it for real.",
  ],
  crosschain: [
    "Cross-Chain Watchdesk: one address, checked across many networks at once, USDC included.",
    "Stellar fees versus Ethereum gas? The cards up top tell the story.",
  ],
  agents: [
    "Agent Payments: small payments stream by live — the tiny ones may be agents paying for APIs.",
    "Try the x402 builder: give your API a price tag in USDC, then probe a paid endpoint.",
  ],
};

const PAGE_CLIP: Record<string, { clip: number; text: string }> = {
  overview: { clip: 2, text: "Hi! I'm the Sentinel Bot. Network Pulse shows live ledgers and transaction volume as they happen." },
  events: { clip: 3, text: "This is Event Sentinel: contract events, decoded live. Bell any contract to get alerted." },
  explorer: { clip: 4, text: "Explorer: paste any account, contract, or transaction hash and I'll show you what's inside." },
  simulator: { clip: 5, text: "Simulator: we estimate the fee first, then your wallet signs. No surprises, no keys here." },
  crosschain: { clip: 6, text: "Cross-Chain Watchdesk: one address, checked across many networks at once, USDC included." },
  agents: { clip: 9, text: "Agent Payments: watch small payments stream in, plan an agent budget, and build an x402 price tag for your API." },
};

const GENERIC_CLIPS = [
  { clip: 1, text: "Hi! I'm the Sentinel Bot, your guide around Stellar Sentinel. Click me anytime for a tip." },
  { clip: 7, text: "Your secret keys never touch Sentinel. Signing always happens in your wallet." },
  { clip: 8, text: "That's all from me for now. Go explore, I'll be right behind you!" },
];

const GENERIC_LINES = [
  "Hi! I'm the Sentinel Bot, your guide around Stellar Sentinel. Click me anytime for a tip.",
  "Your secret keys never touch Sentinel. Signing always happens in your wallet.",
  "That's all from me for now. Go explore, I'll be right behind you!",
];


function cleanText(v?: string | null): string {
  return (v ?? "").replace(/\s+/g, " ").trim();
}

function trunc(v: string, n = 90): string {
  return v.length > n ? v.slice(0, n - 1) + "…" : v;
}

const TAB_TIPS: Record<string, string> = {
  "Network Pulse": "Network Pulse — live ledgers, fees, and the Price Guard oracle check.",
  Explorer: "Explorer — look up any account, contract or transaction; wallets connect here too.",
  "Event Sentinel": "Event Sentinel — Soroban events decoded live, with watchlist alerts.",
  "Cross-Chain": "Cross-Chain Watchdesk — live status for 8 networks, one universal lookup, and the CCTP planner.",
  "Agent Payments": "Agent Payments — spot small agent-like payments, watch accounts, and build x402 prices.",
  Simulator: "Simulator — estimate a transaction's fee first, then sign & send from your wallet.",
};

/** Describe whatever the user is hovering/focusing, for the bot's bubble. */
function describeHover(raw: EventTarget | null): string | null {
  const el = raw as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return null;

  if (el.closest(".cursor-bot")) {
    return "That's me — click or tap and I'll talk. Hover anything on the page and I'll explain what it does.";
  }

  const tab = el.closest(".tab");
  if (tab) {
    const name = cleanText(tab.querySelector(".tab-text span")?.textContent) || cleanText(tab.textContent);
    return TAB_TIPS[name] ?? (name ? `${name} — switch to this page.` : null);
  }

  const net = el.closest(".net-btn");
  if (net) {
    return /mainnet/i.test(net.textContent ?? "")
      ? "Mainnet — the real network with real XLM. Look carefully before signing anything."
      : "Testnet — a safe sandbox with free test XLM (Friendbot) for trying things out.";
  }

  const tipped = el.closest("[data-tip]") as HTMLElement | null;
  if (tipped) {
    const tip = cleanText(tipped.dataset.tip);
    if (tip) return trunc(tip, 140);
  }

  const field = el.closest("input, select, textarea");
  if (field) {
    if (field.tagName === "SELECT") return "Dropdown — choose an option; the values below update instantly.";
    const labelText = cleanText(field.closest("label")?.querySelector("span")?.textContent);
    const what =
      labelText ||
      cleanText(field.getAttribute("aria-label")) ||
      cleanText(field.getAttribute("placeholder")) ||
      "this field";
    return `You type here: ${trunc(what, 70)}`;
  }

  const btn = el.closest("button, a.btn, .chip");
  if (btn) {
    const label =
      cleanText(btn.getAttribute("aria-label")) || cleanText(btn.textContent) || "this button";
    if (/retry/i.test(label))
      return "Retry — refetch from the public RPCs. If a provider is down, Sentinel falls through to the next endpoint automatically.";
    if (/look up|search/i.test(label))
      return "Look up — Sentinel checks this everywhere at once: native + USDC balances across the tracked chains.";
    if (/refresh/i.test(label)) return "Refresh — pull the latest data from the public APIs right now.";
    if (/^pause/i.test(label)) return "Pause — stops the 20-second auto-refresh. Manual buttons still work while paused.";
    if (/^resume/i.test(label)) return "Resume — restarts the live auto-refresh every 20 seconds.";
    if (/copy|copied/i.test(label)) return "Copy — puts this address or value on your clipboard.";
    if (/probe/i.test(label)) return "Probe — asks this API what it charges, without paying anything.";
    if (/watch/i.test(label)) return "Watch — highlights this account in the feed. Saved only in your browser.";
    if (/connect|wallet/i.test(label))
      return "Wallet — connect any Stellar wallet (Freighter, Albedo, xBull, Lobstr…). Keys never touch Sentinel.";
    if (/bell/i.test(btn.className) || /alert/i.test(label))
      return "Alert — watch this contract; matching events raise an alert and a browser notification.";
    return `Button: "${trunc(label, 48)}" — click to run it.`;
  }

  const link = el.closest("a");
  if (link) {
    const title = cleanText(link.getAttribute("title"));
    return title
      ? `"${trunc(title, 60)}" — opens in a new tab.`
      : "Link — opens in a new tab (explorer or docs).";
  }

  const stat = el.closest(".stat");
  if (stat) {
    const lbl = cleanText(stat.querySelector(".stat-label")?.textContent);
    const val = cleanText(stat.querySelector(".stat-value")?.textContent);
    if (lbl) return `${lbl}${val ? ` — ${val}` : ""}. Live number, straight from public APIs.`;
  }

  const card = el.closest(".card");
  if (card) {
    const h = cleanText(card.querySelector("h2")?.textContent);
    if (!h) return "Panel — live, read-only data from public APIs.";
    let hint = "live, read-only data from public APIs.";
    if (/price guard/i.test(h)) hint = "XLM/USD as the median of 4 public sources — DIVERGED or STALE means don't trust a single price.";
    else if (/payment feed/i.test(h)) hint = "the latest payments from Horizon; tiny ones are flagged as agent candidates.";
    else if (/watch an agent/i.test(h)) hint = "pin an agent account and its payments highlight in the feed.";
    else if (/budget/i.test(h)) hint = "price per call × volume against your cap — arithmetic only, nothing is charged.";
    else if (/x402 requirement/i.test(h)) hint = "builds a draft HTTP 402 price tag for a paid API. Moves no funds.";
    else if (/probe/i.test(h)) hint = "asks an API what it charges without paying — shows the 402 verdict.";
    else if (/one lookup/i.test(h)) hint = "type once — Sentinel checks every tracked chain (native + USDC).";
    else if (/cctp|deposit usdc/i.test(h)) hint = "plans a USDC route into Stellar: burn → attest → mint. Read-only planner.";
    else if (/corridors/i.test(h)) hint = "the canonical USDC contract on each network, from Circle's registry.";
    return `"${trunc(h, 60)}" panel — ${hint}`;
  }

  const titled = el.closest("[title]") as HTMLElement | null;
  if (titled) {
    const t = cleanText(titled.getAttribute("title"));
    if (t) return trunc(t, 110);
  }
  return null;
}

export default function CursorBot() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const pupilL = useRef<SVGCircleElement>(null);
  const pupilR = useRef<SVGCircleElement>(null);
  const counterRef = useRef(0);
  const hideTimer = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [bubble, setBubble] = useState<string | null>(null);
  const [hop, setHop] = useState(false);
  const [hoverTip, setHoverTip] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<{ from: "bot" | "user"; text: string }[]>([]);
  const msgsRef = useRef<HTMLDivElement>(null);

  // Pupils track the pointer (bot itself stays parked — easy to click).
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const onMove = (e: MouseEvent) => {
      const r = wrap.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const len = Math.hypot(dx, dy) || 1;
      const tr = `translate(${((dx / len) * 2.4).toFixed(2)} ${((dy / len) * 2.4).toFixed(2)})`;
      pupilL.current?.setAttribute("transform", tr);
      pupilR.current?.setAttribute("transform", tr);
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  // Hover/focus explainer: the bubble quietly describes what you're on.
  useEffect(() => {
    const update = (text: string | null) =>
      setHoverTip((prev) => (prev === text ? prev : text));
    const onOver = (e: Event) => update(describeHover(e.target));
    const onClear = () => update(null);
    document.addEventListener("mouseover", onOver, { passive: true });
    document.addEventListener("focusin", onOver);
    document.documentElement.addEventListener("mouseleave", onClear);
    window.addEventListener("scroll", onClear, { passive: true });
    window.addEventListener("blur", onClear);
    return () => {
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("focusin", onOver);
      document.documentElement.removeEventListener("mouseleave", onClear);
      window.removeEventListener("scroll", onClear);
      window.removeEventListener("blur", onClear);
    };
  }, []);

  useEffect(() => {
    const el = msgsRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, chatOpen]);

  useEffect(
    () => () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      try {
        audioRef.current?.pause();
        window.speechSynthesis?.cancel();
      } catch {
        /* no-op */
      }
    },
    []
  );

  function pickLine(): { text: string; clip?: number } {
    const hash = window.location.hash.replace("#", "");
    const n = counterRef.current;
    counterRef.current += 1;
    const pageClip = PAGE_CLIP[hash];
    const second = PAGE_LINES[hash]?.[1];
    if (pageClip && n % 3 !== 2) return pageClip;
    if (second && n % 3 === 2) return { text: second };
    return GENERIC_CLIPS[Math.abs(n) % GENERIC_CLIPS.length] ?? { clip: 1, text: "Hi! I'm the Sentinel Bot!" };
  }

  function tts(line: string) {
    try {
      const synth = window.speechSynthesis;
      if (synth) {
        synth.cancel();
        const u = new SpeechSynthesisUtterance(line);
        u.rate = 1.03;
        u.pitch = 1.15;
        synth.speak(u);
      }
    } catch {
      /* speech unavailable — the bubble still shows the line */
    }
  }

  function speak(entry: { text: string; clip?: number }) {
    const { text, clip } = entry;
    setAsked(true);
    setBubble(text);
    setHop(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      setBubble(null);
      setHop(false);
    }, 5600);
    try {
      window.speechSynthesis?.cancel();
      audioRef.current?.pause();
      if (clip) {
        const a = new Audio(`/bot/line-${clip}.mp3`);
        audioRef.current = a;
        a.play().catch(() => tts(text));
        return;
      }
    } catch {
      /* fall through to browser TTS */
    }
    tts(text);
  }

  function stopAudio() {
    try {
      audioRef.current?.pause();
      window.speechSynthesis?.cancel();
    } catch {
      /* no-op */
    }
  }

  function openChat() {
    setChatOpen(true);
    const entry = pickLine();
    speak(entry);
    setMessages((prev) => [...prev, { from: "bot" as const, text: entry.text }].slice(-20));
  }

  function closeChat() {
    setChatOpen(false);
    stopAudio();
  }

  async function ask(raw?: string) {
    const q = (raw ?? question).trim();
    if (!q) return;
    const lower = q.toLowerCase();
    const wantsLive =
      /(price|kraken|coinbase|binance|coingecko|oracle)/.test(lower) &&
      /(now|current|currently|live|today|down|failing|failed|status|reachable)/.test(lower);
    const local = findKnowledgeAnswer(q);
    if (local && !wantsLive) {
      setMessages((prev) =>
        [...prev, { from: "user" as const, text: q }, { from: "bot" as const, text: local }].slice(-20)
      );
      setQuestion("");
      return;
    }
    const PENDING = "Checking online sources…";
    setMessages((prev) =>
      [...prev, { from: "user" as const, text: q }, { from: "bot" as const, text: PENDING }].slice(-20)
    );
    setQuestion("");
    const online = await answerFromOnline(q).catch(() => null);
    const finalText = online ?? local ?? FALLBACK_ANSWER;
    setMessages((prev) => {
      const copy = [...prev];
      for (let i = copy.length - 1; i >= 0; i--) {
        if (copy[i]!.from === "bot" && copy[i]!.text === PENDING) {
          copy[i] = { from: "bot" as const, text: finalText };
          break;
        }
      }
      return copy;
    });
  }

  function listenLast() {
    const last = [...messages].reverse().find((m) => m.from === "bot");
    if (last) tts(last.text);
  }

  return (
    <div ref={wrapRef} className={`cursor-bot${hop ? " bot-hop" : ""}`}>
      {!chatOpen && bubble ? (
        <div className="bot-bubble" role="status">
          {bubble}
        </div>
      ) : !chatOpen && hoverTip ? (
        <div className="bot-bubble" role="status">
          {hoverTip}
        </div>
      ) : null}
      {chatOpen ? (
        <div
          className="bot-panel"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="bot-panel-head">
            <span>Ask the Sentinel Bot</span>
            <span className="ap-actions">
              <button type="button" className="copy-btn" onClick={listenLast} aria-label="Listen to the last answer">
                <Volume2 size={13} /> Listen
              </button>
              <button type="button" className="copy-btn" onClick={closeChat} aria-label="Close questions">
                <X size={14} />
              </button>
            </span>
          </div>
          <div className="bot-messages" ref={msgsRef}>
            {messages.map((m, i) => (
              <div key={i} className={`bot-msg ${m.from === "user" ? "bot-msg-user" : "bot-msg-bot"}`}>
                {m.text}
              </div>
            ))}
          </div>
          <div className="chip-row bot-suggest">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button key={q} type="button" className="chip" onClick={() => void ask(q)}>
                {q}
              </button>
            ))}
          </div>
          <form
            className="bot-ask-form"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void ask();
            }}
          >
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about Sentinel…"
              aria-label="Ask the Sentinel Bot a question"
              autoComplete="off"
            />
            <button type="submit" className="btn btn-primary" aria-label="Send question">
              <Send size={14} />
            </button>
          </form>
        </div>
      ) : null}
      {!asked ? (
        <span className="bot-cta" aria-hidden="true">
          Ask me!
        </span>
      ) : null}
      <button
        type="button"
        className="bot-open-btn"
        aria-label="Ask the Sentinel Bot a question, or hear a spoken tip. Hover the page and the bot explains what things do."
        onClick={() => (chatOpen ? closeChat() : openChat())}
      >
        <svg viewBox="0 0 64 64" className="bot-svg" role="img">
        <defs>
          <linearGradient id="bot-head" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#182b42" />
            <stop offset="1" stopColor="#0a1322" />
          </linearGradient>
        </defs>

        {/* antenna */}
        <line x1="32" y1="9" x2="32" y2="17" stroke="#6d9fd8" strokeWidth="2.4" strokeLinecap="round" />
        <circle className="bot-antenna-dot" cx="32" cy="7" r="3.2" fill="#7aa7d9" />

        {/* arms */}
        <rect className="bot-arm bot-arm-l" x="5" y="40" width="6" height="13" rx="3" fill="#14273d" stroke="#6d9fd8" strokeWidth="1.6" />
        <rect className="bot-arm bot-arm-r" x="53" y="40" width="6" height="13" rx="3" fill="#14273d" stroke="#6d9fd8" strokeWidth="1.6" />

        {/* body */}
        <rect x="21" y="47" width="22" height="12" rx="5" fill="#16283f" stroke="rgba(125,165,216,0.65)" strokeWidth="1.6" />
        <circle className="bot-heart" cx="32" cy="53" r="2.2" fill="#7aa7d9" />

        {/* ears */}
        <rect x="8" y="28" width="5" height="11" rx="2.5" fill="#14273d" stroke="#6d9fd8" strokeWidth="1.6" />
        <rect x="51" y="28" width="5" height="11" rx="2.5" fill="#14273d" stroke="#6d9fd8" strokeWidth="1.6" />

        {/* head */}
        <rect x="12" y="16" width="40" height="31" rx="11" fill="url(#bot-head)" stroke="#6d9fd8" strokeWidth="2" />
        <rect x="17" y="20" width="30" height="10" rx="5" fill="rgba(255,255,255,0.07)" />

        {/* eyes */}
        <g className="bot-eyes">
          <circle cx="25" cy="31" r="5.4" fill="#060d18" stroke="rgba(125,165,216,0.7)" strokeWidth="1.2" />
          <circle cx="39" cy="31" r="5.4" fill="#060d18" stroke="rgba(125,165,216,0.7)" strokeWidth="1.2" />
          <circle ref={pupilL} cx="25" cy="31" r="2.3" fill="#9ec3ee" />
          <circle ref={pupilR} cx="39" cy="31" r="2.3" fill="#9ec3ee" />
        </g>

        {/* cheeks + mouth */}
        <circle cx="19" cy="39" r="2.1" fill="#7aa7d9" opacity="0.55" />
        <circle cx="45" cy="39" r="2.1" fill="#7aa7d9" opacity="0.55" />
        <path d="M27 40.5q5 4 10 0" fill="none" stroke="#9ec3ee" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
}
