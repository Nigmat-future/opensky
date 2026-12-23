// The view in setup. One number, the height, decides everything. It moves only
// while you go forward or back. Between steps the picture is still. Each style
// has a view of its own, and the native style has none.
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c, a = 1) => `rgba(${c.map(Math.round)},${a})`;
const smooth = (from, to, x) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
// Sky at the top, middle and horizon, and the color of the nearest range.
const light = [
  ["#0a1222", "#15294a", "#456b98", "#0a1322"],
  ["#152c52", "#38659b", "#a3bfd6", "#11223f"],
  ["#3b70ad", "#8ab2d6", "#e9eff4", "#315a8c"],
].map((row) => row.map(hex));
// Every summit is placed by hand: where it stands, how high it is and how far
// its slopes reach. The highest one stays right of the words. “near” says how
// little air lies in front of a range.
const ranges = [
  {
    y: 372,
    near: 0.2,
    peaks: [
      [70, 40, 170],
      [215, 24, 130],
      [330, 48, 150],
      [486, 118, 210],
      [566, 74, 140],
      [690, 52, 130],
    ],
  },
  {
    y: 424,
    near: 0.42,
    peaks: [
      [-10, 66, 190],
      [150, 38, 130],
      [300, 30, 140],
      [420, 46, 130],
      [628, 96, 200],
      [735, 50, 120],
    ],
  },
  {
    y: 486,
    near: 0.7,
    peaks: [
      [96, 62, 190],
      [250, 34, 140],
      [398, 76, 210],
      [548, 40, 150],
      [712, 72, 180],
    ],
  },
  {
    y: 556,
    near: 0.95,
    peaks: [
      [-20, 26, 240],
      [250, 38, 300],
      [560, 46, 280],
      [740, 30, 160],
    ],
  },
].map(({ y, near, peaks }, depth) => ({
  y,
  near,
  heights: Array.from({ length: 361 }, (_, i) => {
    const x = i * 2;
    // Slopes run into each other instead of meeting in a straight cut.
    const rise = peaks.reduce((sum, [at, tall, reach]) => {
      const bend = (noise(x / 60 + depth * 31) - 0.5) * 26;
      const far = Math.min(1, Math.abs(x + bend - at) / reach);
      return sum + (tall * (1 - far) ** 1.35) ** 3;
    }, 0);
    const rock =
      noise(x / 17 + depth * 53) - 0.5 + noise(x / 7 + depth * 71) / 3;
    return Math.cbrt(rise) + rock * (3 + Math.cbrt(rise) * 0.08);
  }),
}));
function sheet(seed) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 160;
  const c = canvas.getContext("2d");
  for (let i = 0; i < 70; i++) {
    const u = hash(seed + i) + hash(seed + i + 99) - 1;
    const x = 320 + u * 250;
    const r = (34 + hash(seed + i * 3) * 46) * (1 - Math.abs(u) * 0.6);
    const y = 92 - hash(seed + i * 7) * 26 * (1 - Math.abs(u));
    c.setTransform(1, 0, 0, 0.5, 0, y * 0.5);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(255,255,255,.34)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  return canvas;
}
// A trace of grain. Without it, a dark gradient this large shows its steps.
function grain() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d");
  const image = c.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i++) {
    image.data.fill(hash(i + 0.5) > 0.5 ? 255 : 0, i * 4, i * 4 + 3);
    image.data[i * 4 + 3] = hash(i + 7.3) * 7;
  }
  c.putImageData(image, 0, 0);
  return canvas;
}
// At 0 it is night at the foot of the mountains, at 1 it is morning above the
// clouds.
let clouds, dust;
function drawMountains(c, up) {
  clouds ??= [sheet(5), sheet(23), sheet(61)];
  dust ??= grain();
  const half = up < 0.5 ? 0 : 1;
  const t = (up - half * 0.5) / 0.5;
  const [top, middle, horizon, ink] = light[half].map((color, i) =>
    mix(color, light[half + 1][i], t),
  );
  let g = c.createLinearGradient(0, 0, 0, 430);
  g.addColorStop(0, css(top));
  g.addColorStop(0.6, css(middle));
  g.addColorStop(1, css(horizon));
  c.fillStyle = g;
  c.fillRect(0, 0, 720, 600);
  const stars = 1 - smooth(0.05, 0.4, up);
  if (stars > 0)
    for (let i = 0; i < 64; i++) {
      const y = hash(i + 9) * 250;
      const shine = (0.12 + 0.5 * hash(i + 50) ** 2) * (1 - y / 290);
      c.fillStyle = `rgba(225,234,248,${stars * shine})`;
      c.beginPath();
      c.arc(hash(i) * 720, y + up * 60, 0.45 + hash(i + 200) * 0.45, 0, 7);
      c.fill();
    }
  // Light comes from behind the range, wide and low, never as a spot.
  c.save();
  c.translate(500, 372 + up * 20);
  c.scale(1, 0.34);
  g = c.createRadialGradient(0, 0, 0, 0, 0, 520);
  g.addColorStop(0, css(mix(horizon, [255, 246, 232], 0.45), 0.42));
  g.addColorStop(1, css(horizon, 0));
  c.fillStyle = g;
  c.fillRect(-520, -520, 1040, 1040);
  c.restore();
  // Climbing, the near ranges sink below you and the far ones stay in sight.
  const above = smooth(0.62, 1, up);
  for (const [depth, range] of ranges.entries()) {
    const y = range.y + up * 14 * depth + above * depth * depth * 34;
    const color = mix(mix(horizon, middle, 0.3), ink, range.near);
    const air = mix(color, horizon, 0.34 * (1 - range.near));
    c.beginPath();
    c.moveTo(0, 600);
    for (let i = 0; i <= 360; i++) c.lineTo(i * 2, y - range.heights[i]);
    c.lineTo(720, 600);
    c.closePath();
    g = c.createLinearGradient(0, y - 100, 0, y + 70);
    g.addColorStop(0, css(color));
    g.addColorStop(1, css(air));
    c.fillStyle = g;
    c.fill();
  }
  if (above > 0) {
    for (let r = 0; r < 4; r++)
      for (let i = 0; i < 3; i++) {
        const scale = 1 + r * 0.3;
        const x = i * 300 - 260 + r * 97 - up * 40;
        const y = 338 + r * 46 + (1 - above) * 190;
        c.globalAlpha = above * (0.55 + r * 0.12);
        c.drawImage(clouds[(i + r) % 3], x, y, 640 * scale, 160 * scale);
      }
    c.globalAlpha = 1;
    g = c.createLinearGradient(0, 380, 0, 520);
    g.addColorStop(0, "rgba(241,245,250,0)");
    g.addColorStop(1, `rgba(241,245,250,${0.97 * above})`);
    c.fillStyle = g;
    c.fillRect(0, 380, 720, 220);
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = dust.pattern ??= c.createPattern(dust, "repeat");
  c.fillRect(0, 0, c.canvas.width, c.canvas.height);
}
// At 0 the disc is still below the horizon, at 1 it has risen and opened into
// the mark.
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
function drawDisc(c, up) {
  const style = getComputedStyle(c.canvas);
  const color = (name) => style.getPropertyValue("--color-" + name);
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
// The paper view is all edges, so it uses every pixel of a sharp screen.
const views = {
  night: { draw: drawMountains, sharp: 2 },
  paper: { draw: drawDisc, sharp: 3 },
};
class Sky {
  constructor(canvas) {
    this.canvas = canvas;
    this.height = this.target = 0;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
    document.addEventListener("visibilitychange", () => this.run());
    // Another display can need more pixels.
    window.addEventListener("resize", () => this.run());
    new MutationObserver(() => this.run()).observe(document.documentElement, {
      attributeFilter: ["data-style"],
    });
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
    const view = views[document.documentElement.dataset.style];
    if (!view) return;
    const { canvas } = this;
    const ratio = Math.min(view.sharp, devicePixelRatio) || 1;
    const width = Math.round(720 * ratio);
    if (canvas.width !== width) {
      canvas.width = width;
      canvas.height = Math.round(596 * ratio);
    }
    const c = canvas.getContext("2d");
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, 720, 596);
    view.draw(c, this.height);
  }
}
