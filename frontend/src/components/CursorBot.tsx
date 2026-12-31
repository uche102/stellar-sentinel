import { useEffect, useRef, useState } from "react";

/**
 * Sentinel Bot — a tiny robot companion that trails the cursor with a soft
 * lag, tilts into its movement, watches the pointer with its eyes, and
 * talks: click it and it speaks a page-aware tip in a speech bubble.
 * Decorative: hidden on touch devices, parked still for reduced-motion.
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

export default function CursorBot() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const pupilL = useRef<SVGCircleElement>(null);
  const pupilR = useRef<SVGCircleElement>(null);
  const counterRef = useRef(0);
  const hideTimer = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [bubble, setBubble] = useState<string | null>(null);
  const [hop, setHop] = useState(false);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    let x = window.innerWidth - 120;
    let y = window.innerHeight - 140;
    let tx = x;
    let ty = y;
    let raf = 0;

    const clamp = () => {
      x = Math.max(44, Math.min(window.innerWidth - 44, x));
      y = Math.max(90, Math.min(window.innerHeight - 56, y));
    };
    const place = (rot: number) => {
      wrap.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${rot.toFixed(1)}deg)`;
    };
    clamp();
    place(0);
    if (reduced || !finePointer) return; // parked in the corner, no following

    const onMove = (e: MouseEvent) => {
      tx = e.clientX + 88;
      ty = e.clientY + 66;
    };

    const loop = () => {
      const px = x;
      x += (tx - x) * 0.075;
      y += (ty - y) * 0.075;
      clamp();
      const rot = Math.max(-14, Math.min(14, (x - px) * 0.55));
      place(rot);

      // pupils look toward the actual cursor
      const cx = tx - 88;
      const cy = ty - 66;
      const dx = cx - x;
      const dy = cy - y;
      const len = Math.hypot(dx, dy) || 1;
      const tr = `translate(${((dx / len) * 2.4).toFixed(2)} ${((dy / len) * 2.4).toFixed(2)})`;
      pupilL.current?.setAttribute("transform", tr);
      pupilR.current?.setAttribute("transform", tr);

      raf = requestAnimationFrame(loop);
    };

    window.addEventListener("mousemove", onMove, { passive: true });
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("mousemove", onMove);
    };
  }, []);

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

  return (
    <div
      ref={wrapRef}
      className={`cursor-bot${hop ? " bot-hop" : ""}`}
      role="button"
      tabIndex={0}
      aria-label="Ask the Sentinel Bot for a tip"
      title="Click me — I'll talk!"
      onClick={() => speak(pickLine())}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          speak(pickLine());
        }
      }}
    >
      {bubble ? (
        <div className="bot-bubble" role="status">
          {bubble}
        </div>
      ) : null}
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
    </div>
  );
}
