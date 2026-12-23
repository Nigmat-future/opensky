// The view in setup. One number, the height, decides everything: at 0 the disc
// is still below the horizon, at 1 it has risen and opened into the mark.
// It moves only while you go forward or back. Between steps the page is still.
const smooth = (from, to, x) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const horizon = 392;
const disc = { x: 540, r: 118 };
// The opening in the mark, on a disc with a radius of 60 around 0, 0.
const opening = [
  [-33.75, -33.75],
  [-5.59, 59.74],
  [0.68, 60],
  [15, 15],
  [60, 0.68],
  [59.74, -5.59],
];
class Sky {
  constructor(canvas) {
    this.canvas = canvas;
    this.height = this.target = 0;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
    document.addEventListener("visibilitychange", () => this.run());
    // Another display can need more pixels.
    window.addEventListener("resize", () => this.run());
  }
  climb(to) {
    this.from = this.height;
    this.target = to;
    this.began = performance.now();
    this.run();
  }
  run() {
    if (this.frame || document.hidden) return;
    const step = (time) => {
      this.frame = null;
      if (document.hidden) return;
      const t = this.still.matches
        ? 1
        : Math.max(0, Math.min(1, (time - (this.began ?? 0)) / 1400));
      const from = this.from ?? 0;
      this.height = from + (this.target - from) * (1 - (1 - t) ** 3);
      this.draw();
      if (t < 1) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }
  draw() {
    const { canvas, height: up } = this;
    const ratio = Math.min(3, devicePixelRatio) || 1;
    const width = Math.round(720 * ratio);
    if (canvas.width !== width) {
      canvas.width = width;
      canvas.height = Math.round(596 * ratio);
    }
    const c = canvas.getContext("2d");
    const style = getComputedStyle(canvas);
    const color = (name) => style.getPropertyValue("--color-" + name);
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, 720, 596);
    // The ground is a shade deeper than the sky. Words stand on it.
    c.fillStyle = color("fill");
    c.globalAlpha = 0.55;
    c.fillRect(0, horizon, 720, 596 - horizon);
    c.globalAlpha = 1;
    // A thin arc shows at the start, so there is something to follow.
    // It stays low while there are things to press, and rises on the last step.
    const risen = 0.5 * up + 0.5 * smooth(0.5, 1, up);
    const y = horizon + disc.r - 26 - risen * (disc.r * 2 + 22);
    c.save();
    c.beginPath();
    c.rect(0, 0, 720, horizon);
    c.clip();
    c.fillStyle = color("accent");
    c.beginPath();
    c.arc(disc.x, y, disc.r, 0, 2 * Math.PI);
    c.fill();
    const open = smooth(0.72, 1, up);
    if (open > 0) {
      // It opens from the edge inward, along the way a pointer flies.
      const size = (disc.r / 60) * 1.01;
      const away = (1 - open) * 95;
      c.beginPath();
      for (const [px, py] of opening)
        c.lineTo(disc.x + (px + away) * size, y + (py + away) * size);
      c.closePath();
      c.globalCompositeOperation = "destination-out";
      c.fill();
    }
    c.restore();
    c.fillStyle = color("outline");
    c.fillRect(0, horizon - 0.5, 720, 1);
  }
}
