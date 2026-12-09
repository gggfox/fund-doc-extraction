import { useEffect, useRef } from "react";
import { useMode, useMotionOff } from "./prefs";

type Point = { x: number; y: number; z: number };

function fibonacciSphere(n: number): Point[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: n }, (_, i) => {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    return { x: Math.cos(golden * i) * r, y, z: Math.sin(golden * i) * r };
  });
}

function project(p: Point, spin: number, tilt: number): Point {
  const x1 = p.x * Math.cos(spin) + p.z * Math.sin(spin);
  const z1 = -p.x * Math.sin(spin) + p.z * Math.cos(spin);
  return { x: x1, y: p.y * Math.cos(tilt) - z1 * Math.sin(tilt), z: p.y * Math.sin(tilt) + z1 * Math.cos(tilt) };
}

type Scene = { ctx: CanvasRenderingContext2D; size: number; pts: Point[]; rgb: string };

function drawOrb({ ctx, size, pts, rgb }: Scene, t: number): void {
  const small = size < 50;
  const radius = size * 0.42;
  const base = small ? 0.95 : 1.3;
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  for (const p of pts) {
    const q = project(p, t * 0.0004, 0.38);
    const depth = (q.z + 1) / 2;
    ctx.fillStyle = `rgba(${rgb},${(0.2 + 0.65 * depth).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(c + q.x * radius, c - q.y * radius, base * (0.55 + 0.7 * depth), 0, Math.PI * 2);
    ctx.fill();
  }
  const moons = 7;
  for (let j = 0; j < moons; j++) {
    const th = t * 0.0011 + (j * Math.PI * 2) / moons;
    const q = project({ x: Math.cos(th) * 1.18, y: -Math.sin(th) * 1.18 * 0.35, z: Math.sin(th) * 1.18 * 0.94 }, 0, 0.38);
    const depth = (q.z + 1.2) / 2.4;
    ctx.fillStyle = `rgba(${rgb},${(0.4 + 0.6 * depth).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(c + q.x * radius * 0.92, c - q.y * radius * 0.92, base * (0.9 + 0.7 * depth), 0, Math.PI * 2);
    ctx.fill();
  }
}

export function Orb({ size = 40, label }: { size?: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const off = useMotionOff();
  const mode = useMode();

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rgb = (getComputedStyle(canvas).color.match(/\d+/g) ?? ["255", "255", "255"]).slice(0, 3).join(",");
    const pts = fibonacciSphere(size < 50 ? 120 : 260);
    const scene: Scene = { ctx, size, pts, rgb };
    if (off) {
      drawOrb(scene, 1200);
      return;
    }
    let frame = 0;
    const loop = (t: number) => {
      if (!document.hidden) drawOrb(scene, t);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [size, off, mode]);

  return <canvas ref={ref} className="orbc" role="img" aria-label={label} style={{ width: size, height: size }} />;
}
