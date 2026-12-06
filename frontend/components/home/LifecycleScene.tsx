"use client";

import { useState } from "react";
import styles from "./LifecycleScene.module.css";

// Glass blocks on a platform, one per lifecycle stage, with an arrow running along the front (docs/design/Home.html).
// Block height follows the stage's count (linear, against the largest). The pointer tilts the scene;
// dragging turns it further. With reduced motion: no growing, tilting or moving dots (the CSS module).

export type SceneBlock = { label: string; count: number; unit: string; alert?: boolean };

// Face colours per stage, in order collect → refine → deliver → trace: left face, right face, top, edges, top edges
const PALETTE = [
  ["#5FD0C1", "#2E9E90", "#7FE3D6", "#7FE3D6", "#B8F2EA"],
  ["#93ABFF", "#6B8CFF", "#B3C4FF", "#B3C4FF", "#DCE4FF"],
  ["#F0BE7A", "#D39A4A", "#F6D3A1", "#F6D3A1", "#FBE7C9"],
  ["#C3B1FF", "#A78BFA", "#D6CAFF", "#D6CAFF", "#EEE9FF"],
];

const MAX_HEIGHT = 200;
const MIN_HEIGHT = 10; // an empty stage is still a thin slab

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const round = (v: number) => Math.round(v * 100) / 100;

type Tilt = { rx: number; ry: number; hover: boolean; drag: boolean; sx: number; sy: number; srx: number; sry: number };
const REST: Tilt = { rx: 0, ry: 0, hover: false, drag: false, sx: 0, sy: 0, srx: 0, sry: 0 };

// Where the pointer is over the scene, as a small tilt towards it
function aim(e: React.PointerEvent<HTMLDivElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  const px = (e.clientX - r.left) / r.width - 0.5;
  const py = (e.clientY - r.top) / r.height - 0.5;
  return { rx: clamp(-py * 12, -7, 7), ry: clamp(px * 16, -9, 9) };
}

export default function LifecycleScene({ blocks }: { blocks: SceneBlock[] }) {
  const [t, setT] = useState<Tilt>(REST);
  const max = Math.max(0, ...blocks.map((b) => b.count));

  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    if (t.drag) {
      const r = e.currentTarget.getBoundingClientRect();
      setT({
        ...t,
        ry: clamp(t.sry + ((e.clientX - t.sx) / r.width) * 46, -26, 26),
        rx: clamp(t.srx - ((e.clientY - t.sy) / r.height) * 28, -8, 18),
      });
      return;
    }
    setT({ ...t, hover: true, ...aim(e) });
  }

  function onDown(e: React.PointerEvent<HTMLDivElement>) {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // pointer already gone
    }
    setT({ ...t, drag: true, hover: true, sx: e.clientX, sy: e.clientY, srx: t.rx, sry: t.ry });
  }

  function onUp(e: React.PointerEvent<HTMLDivElement>) {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // not captured
    }
    setT({ ...t, drag: false, ...aim(e) });
  }

  function onLeave() {
    if (!t.drag) setT(REST);
  }

  const up = t.drag ? -12 : t.hover ? -6 : 0;
  const transition = t.drag ? "transform .08s linear" : "transform .7s cubic-bezier(.2,.8,.2,1)";
  const description = blocks.map((b) => `${b.label} ${b.count} ${b.unit}`).join(", ");

  return (
    <div
      className={`${styles.stage} mx-auto mt-3 w-full max-w-[1040px]`}
      style={{ cursor: t.drag ? "grabbing" : "grab" }}
      onPointerMove={onMove}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={onLeave}
    >
      <svg
        className={`${styles.scene} block h-auto w-full`}
        viewBox="0 0 1040 340"
        style={{ transform: `rotateX(${round(t.rx)}deg) rotateY(${round(t.ry)}deg)`, transition }}
        role="img"
        aria-label={`Glass blocks on a platform, height by count: ${description}. A moving arrow shows the flow.`}
      >
        <defs>
          <filter id="rgShade" x="-20%" y="-60%" width="140%" height="220%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
        </defs>
        <polygon
          className={styles.shade}
          points="20,312 120,222 1030,222 930,312"
          fill="#06070A"
          fillOpacity=".75"
          filter="url(#rgShade)"
          style={{
            transform: `translate(${round(t.ry * 1.6)}px,${round(6 - up * 0.6 - t.rx * 1.2)}px)`,
            transition,
          }}
        />
        <polygon points="0,300 110,205 1040,205 930,300" fill="#171A22" stroke="#2C313D" strokeWidth="1.5" />
        <g stroke="#232733" strokeWidth="1">
          <path d="M232 300 L342 205" />
          <path d="M464 300 L574 205" />
          <path d="M696 300 L806 205" />
          <path d="M55 252 H985" />
        </g>
        <g
          className={styles.lift}
          style={{ transform: `translate(${round(-t.ry * 0.5)}px,${round(up + t.rx * 0.3)}px)`, transition }}
        >
          {blocks.map((b, i) => {
            const [left, right, top, edge, topEdge] = PALETTE[i % PALETTE.length];
            const x = 60 + 260 * i;
            const h = max > 0 ? MIN_HEIGHT + ((MAX_HEIGHT - MIN_HEIGHT) * b.count) / max : MIN_HEIGHT;
            const y = 250 - h; // top-left corner of the block
            return (
              <g key={b.label}>
                <g className={styles.prism} style={{ animationDelay: `${i * 0.12}s` }}>
                  <polygon
                    points={`${x},${y} ${x + 70},${y + 35} ${x + 70},285 ${x},250`}
                    fill={left}
                    fillOpacity=".32"
                    stroke={edge}
                    strokeWidth="1.5"
                  />
                  <polygon
                    points={`${x + 70},${y + 35} ${x + 140},${y} ${x + 140},250 ${x + 70},285`}
                    fill={right}
                    fillOpacity=".38"
                    stroke={edge}
                    strokeWidth="1.5"
                  />
                  <polygon
                    points={`${x + 70},${y - 35} ${x + 140},${y} ${x + 70},${y + 35} ${x},${y}`}
                    fill={top}
                    fillOpacity=".55"
                    stroke={topEdge}
                    strokeWidth="1.5"
                  />
                </g>
                {b.alert && <circle className={styles.pulse} cx={x + 132} cy={y + 4} r="9" fill="#FF6B5E" />}
              </g>
            );
          })}
        </g>
        <g fill="none" stroke="#9AA3B5" strokeWidth="2.5">
          <path className={styles.flow} d="M60 318 H980" />
          <path d="M970 311 l12 7 -12 7" />
        </g>
        <g fill="#E8EAF0" className={styles.dot}>
          {["0s", "-1.07s", "-2.13s"].map((begin) => (
            <circle key={begin} r="5">
              <animateMotion dur="3.2s" begin={begin} repeatCount="indefinite" path="M60 318 H980" />
            </circle>
          ))}
        </g>
      </svg>
    </div>
  );
}

export const labelClass = styles.label;
