// The voice shape: a row of bars that rises with the real microphone level.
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
function drawWave(canvas, level, time) {
  const ratio = Math.min(2, devicePixelRatio) || 1;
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
  context.fillStyle = style.getPropertyValue("--color-accent");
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
// Draws only while the canvas is on screen. Levels arrive with the audio.
class Wave {
  constructor(canvas) {
    this.canvas = canvas;
    this.level = this.target = 0;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
  }
  set(level) {
    this.target = Math.max(0, Math.min(1, level));
  }
  start() {
    if (this.frame) return;
    const step = (time) => {
      this.level += (this.target - this.level) * 0.22;
      drawWave(this.canvas, this.level, this.still.matches ? 0 : time);
      this.frame = requestAnimationFrame(step);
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
  // Speech sits between about -50 and -15 dB. Map that range to the bars.
  const db = 10 * Math.log10(mean / 2 ** 30 + 1e-9);
  return { mean, level: Math.max(0, Math.min(1, (db + 52) / 36)) };
}
function loudness(bytes) {
  return measureAudio(bytes).level;
}
if (typeof module !== "undefined") module.exports = { loudness, measureAudio };
