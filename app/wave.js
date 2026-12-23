// The voice shape rises with the real microphone level. Each style draws its
// own: a mountain ridge, a row of bars or a horizon.
const hash = (n) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x) => {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash(i) * (1 - u) + hash(i + 1) * u;
};
function ridge(x, seed) {
  let value = 0;
  let size = 0.56;
  let rate = 1;
  for (let octave = 0; octave < 6; octave++) {
    value +=
      size * (1 - Math.abs(2 * noise(x * rate + seed + octave * 17) - 1));
    size *= 0.46;
    rate *= 2.07;
  }
  return value;
}
function drawRidge(context, { width, height, level, time, color }) {
  const base = height - 1.5;
  for (const [name, alpha, pace, stretch] of [
    ["--color-ice", 0.35, 1.7, 1.12],
    ["--color-text", 0.95, 1, 0.85],
  ]) {
    context.beginPath();
    context.moveTo(0, base);
    for (let x = 0; x <= width; x += 2) {
      const edge = Math.sin((Math.PI * x) / width);
      const peak = ridge((x / width) * 4.5 + time / (900 * pace), 5 + pace * 9);
      context.lineTo(
        x,
        base - edge * (2 + peak * (4 + level * 19) * (height / 26)) * stretch,
      );
    }
    context.lineTo(width, base);
    context.closePath();
    context.globalAlpha = alpha;
    context.fillStyle = color(name);
    context.fill();
  }
}
function drawBars(context, { width, height, level, time, color }) {
  context.fillStyle = color("--color-accent");
  const wide = 3;
  const step = 6;
  const count = Math.floor((width + step - wide) / step);
  const left = (width - (count * step - step + wide)) / 2;
  for (let i = 0; i < count; i++) {
    const edge = 0.35 + 0.65 * Math.sin((Math.PI * (i + 0.5)) / count);
    const own = noise(i * 0.9 + time / 170) * 0.75 + 0.25;
    // Quiet still shows a row of dots, so it is never mistaken for broken.
    const tall =
      wide + (height - 4 - wide) * Math.min(1, level * 1.25) * own * edge;
    context.beginPath();
    context.roundRect(
      left + i * step,
      (height - tall) / 2,
      wide,
      tall,
      wide / 2,
    );
    context.fill();
  }
}
function drawHorizon(context, { width, height, level, time, color }) {
  context.lineCap = context.lineJoin = "round";
  const base = height * 0.74;
  // Quiet still bends a little, so it is never mistaken for broken.
  const tall = height * (0.07 + level * 0.56);
  for (const [name, alpha, pace, share] of [
    ["--color-outline", 0.55, 0.62, 0.55],
    ["--color-accent", 1, 1, 1],
  ]) {
    context.beginPath();
    for (let x = 1; x <= width - 1; x += 1) {
      const at = x / width;
      // The ends stay on the horizon. Only the middle moves.
      const edge = Math.sin(Math.PI * at) ** 2;
      const turn = time / (420 / pace);
      const wave =
        0.6 +
        0.28 * Math.sin(at * 9.4 - turn) +
        0.2 * Math.sin(at * 17 + turn * 1.3);
      context.lineTo(x, base - edge * wave * tall * share);
    }
    context.globalAlpha = alpha;
    context.lineWidth = 1.75;
    context.strokeStyle = color(name);
    context.stroke();
  }
}
const shapes = { native: drawBars, paper: drawHorizon };
function drawWave(canvas, level, time) {
  const ratio = Math.min(3, devicePixelRatio) || 1;
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width) return;
  if (canvas.width !== Math.round(width * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const context = canvas.getContext("2d");
  const style = getComputedStyle(canvas);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  const color = (name) => style.getPropertyValue(name);
  const draw = shapes[document.documentElement.dataset.style] ?? drawRidge;
  draw(context, { width, height, level, time, color });
  context.globalAlpha = 1;
}
// Draws only while the canvas is on screen. Levels arrive with the audio.
class Wave {
  constructor(canvas) {
    this.canvas = canvas;
    this.level = this.target = this.last = 0;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
  }
  set(level) {
    this.target = Math.max(0, Math.min(1, level));
  }
  start() {
    if (this.frame) return;
    const step = (time) => {
      this.frame = requestAnimationFrame(step);
      // 30 frames a second is enough for a shape this small.
      const since = time - this.last;
      if (since <= 30) return;
      this.last = time;
      // Follow the voice equally fast on every display.
      const share = 1 - 0.78 ** (Math.min(since, 100) / (1000 / 60));
      this.level += (this.target - this.level) * share;
      drawWave(this.canvas, this.level, this.still.matches ? 0 : time);
    };
    this.frame = requestAnimationFrame(step);
  }
  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = null;
    this.level = this.target = 0;
  }
}
// A view can start between samples of a larger buffer. Only its own complete
// PCM16 samples belong to the microphone block.
function measureAudio(bytes) {
  const view = ArrayBuffer.isView(bytes)
    ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : new DataView(bytes);
  const count = Math.floor(view.byteLength / 2);
  let power = 0;
  for (let i = 0; i < count; i++) power += view.getInt16(2 * i, true) ** 2;
  const mean = count ? power / count : 0;
  // Speech sits between about -50 and -15 dB. Map that range to the shape.
  const db = 10 * Math.log10(mean / 2 ** 30 + 1e-9);
  return { mean, level: Math.max(0, Math.min(1, (db + 52) / 36)) };
}
function loudness(bytes) {
  return measureAudio(bytes).level;
}
if (typeof module !== "undefined")
  module.exports = { Wave, loudness, measureAudio, ridge };
