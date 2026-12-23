// The voice shape: a horizon that rises with the real microphone level.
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
    context.strokeStyle = style.getPropertyValue(name);
    context.stroke();
  }
  context.globalAlpha = 1;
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
  // Speech sits between about -50 and -15 dB. Map that range to the horizon.
  const db = 10 * Math.log10(mean / 2 ** 30 + 1e-9);
  return { mean, level: Math.max(0, Math.min(1, (db + 52) / 36)) };
}
function loudness(bytes) {
  return measureAudio(bytes).level;
}
if (typeof module !== "undefined") module.exports = { loudness, measureAudio };
