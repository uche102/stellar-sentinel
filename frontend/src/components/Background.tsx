import { useEffect, useRef } from "react";

/**
 * Live-wallpaper background: a slow, twinkling starfield on canvas, layered
 * under CSS nebula orbs and a drifting perspective grid (see index.css).
 * Purely decorative (aria-hidden, pointer-events none), pauses for users
 * who prefer reduced motion.
 */
export default function Background() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0;
    let h = 0;
    let raf = 0;

    interface Star {
      x: number;
      y: number;
      r: number;
      p: number;
      s: number;
      c: string;
    }
    let stars: Star[] = [];

    const seed = () => {
      const count = Math.max(60, Math.min(220, Math.floor((w * h) / 12000)));
      stars = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 1.4 + 0.4,
        p: Math.random() * Math.PI * 2,
        s: Math.random() * 0.12 + 0.03,
        c: Math.random() > 0.35 ? "165,243,252" : "255,255,255",
      }));
    };

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
      if (reduced) draw(0);
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      for (const star of stars) {
        if (!reduced) {
          star.y -= star.s;
          if (star.y < -2) {
            star.y = h + 2;
            star.x = Math.random() * w;
          }
        }
        const alpha = 0.25 + 0.55 * Math.abs(Math.sin(t / 900 + star.p));
        ctx.beginPath();
        ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${star.c},${alpha.toFixed(2)})`;
        ctx.fill();
      }
    };

    const loop = (t: number) => {
      draw(t);
      raf = requestAnimationFrame(loop);
    };

    resize();
    window.addEventListener("resize", resize);
    if (!reduced) raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div className="bg-scene" aria-hidden="true">
      <canvas ref={canvasRef} className="bg-stars" />
      <div className="bg-grid" />
      <span className="orb orb-1" />
      <span className="orb orb-2" />
      <span className="orb orb-3" />
    </div>
  );
}
