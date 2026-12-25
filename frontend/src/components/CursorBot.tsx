import { useEffect, useRef } from "react";

/**
 * Sentinel Bot — a tiny robot companion that trails the cursor with a soft
 * lag, tilts into its movement, and watches the pointer with its eyes.
 * Purely decorative: pointer-events none, hidden on touch devices, and
 * parked still for reduced-motion users.
 */
export default function CursorBot() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const pupilL = useRef<SVGCircleElement>(null);
  const pupilR = useRef<SVGCircleElement>(null);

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
      y = Math.max(70, Math.min(window.innerHeight - 56, y));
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

  return (
    <div ref={wrapRef} className="cursor-bot" aria-hidden="true">
      <svg viewBox="0 0 64 64" className="bot-svg" role="img">
        <defs>
          <linearGradient id="bot-head" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#16405e" />
            <stop offset="1" stopColor="#0a2233" />
          </linearGradient>
        </defs>

        {/* antenna */}
        <line x1="32" y1="9" x2="32" y2="17" stroke="#22d3ee" strokeWidth="2.4" strokeLinecap="round" />
        <circle className="bot-antenna-dot" cx="32" cy="7" r="3.2" fill="#2dd4bf" />

        {/* arms */}
        <rect className="bot-arm bot-arm-l" x="5" y="40" width="6" height="13" rx="3" fill="#0e2c44" stroke="#22d3ee" strokeWidth="1.6" />
        <rect className="bot-arm bot-arm-r" x="53" y="40" width="6" height="13" rx="3" fill="#0e2c44" stroke="#22d3ee" strokeWidth="1.6" />

        {/* body */}
        <rect x="21" y="47" width="22" height="12" rx="5" fill="#0d2f45" stroke="rgba(103,232,249,0.65)" strokeWidth="1.6" />
        <circle className="bot-heart" cx="32" cy="53" r="2.2" fill="#2dd4bf" />

        {/* ears */}
        <rect x="8" y="28" width="5" height="11" rx="2.5" fill="#0e2c44" stroke="#22d3ee" strokeWidth="1.6" />
        <rect x="51" y="28" width="5" height="11" rx="2.5" fill="#0e2c44" stroke="#22d3ee" strokeWidth="1.6" />

        {/* head */}
        <rect x="12" y="16" width="40" height="31" rx="11" fill="url(#bot-head)" stroke="#22d3ee" strokeWidth="2" />
        <rect x="17" y="20" width="30" height="10" rx="5" fill="rgba(255,255,255,0.07)" />

        {/* eyes */}
        <g className="bot-eyes">
          <circle cx="25" cy="31" r="5.4" fill="#071a29" stroke="rgba(103,232,249,0.7)" strokeWidth="1.2" />
          <circle cx="39" cy="31" r="5.4" fill="#071a29" stroke="rgba(103,232,249,0.7)" strokeWidth="1.2" />
          <circle ref={pupilL} cx="25" cy="31" r="2.3" fill="#67e8f9" />
          <circle ref={pupilR} cx="39" cy="31" r="2.3" fill="#67e8f9" />
        </g>

        {/* cheeks + mouth */}
        <circle cx="19" cy="39" r="2.1" fill="#2dd4bf" opacity="0.55" />
        <circle cx="45" cy="39" r="2.1" fill="#2dd4bf" opacity="0.55" />
        <path d="M27 40.5q5 4 10 0" fill="none" stroke="#67e8f9" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </div>
  );
}
