// Three slow, blurred colour blobs behind every page ("Calm dark" mockups in docs/design/).
// Fixed to the viewport, so long pages do not make it larger; no pointer events; still under reduced motion
// (app/globals.css). Server component: pure CSS, no JS.

export default function LiquidBackground() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="liquid liquid-a" style={{ width: 620, height: 560, left: -160, top: -140, background: "#1E3A5F" }} />
      <div className="liquid liquid-b" style={{ width: 680, height: 600, right: -200, top: 180, background: "#2A2357" }} />
      <div
        className="liquid liquid-a"
        style={{
          width: 560,
          height: 520,
          left: "28%",
          bottom: -220,
          background: "#123F43",
          animationDuration: "34s",
          animationDelay: "-10s",
        }}
      />
    </div>
  );
}
