const test = require("node:test");
const assert = require("node:assert/strict");
const { Wave, loudness } = require("../app/wave");

test("the meter ignores loud samples outside the microphone slice", () => {
  const storage = Buffer.alloc(1024, 0x7f);
  const quiet = storage.subarray(100, 740).fill(0);
  assert.equal(loudness(quiet), 0);
  assert.equal(loudness(new Int16Array(storage.buffer, 100, 320)), 0);
});

test("unaligned views measure only complete little-endian PCM16 samples", () => {
  // +1024 and -1024 have the same power. The last byte is half a sample.
  const bytes = Uint8Array.of(127, 0, 4, 0, 252, 127, 127);
  const level = loudness(Uint8Array.of(0, 4).buffer);
  assert.ok(level > 0 && level < 1);
  assert.equal(loudness(bytes.subarray(1, 5)), level);
  assert.equal(loudness(new DataView(bytes.buffer, 1, 5)), level);
});

test("the meter reads zero without a complete sample", () => {
  assert.equal(loudness(new ArrayBuffer(0)), 0);
  assert.equal(loudness(Buffer.alloc(0)), 0);
  assert.equal(loudness(Uint8Array.of(255)), 0);
});

// Runs the ridge on a display for a while, and notes when it draws.
function display(t, hz) {
  const saved = [
    "matchMedia",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "devicePixelRatio",
  ];
  const before = saved.map((name) => globalThis[name]);
  t.after(() => saved.forEach((name, i) => (globalThis[name] = before[i])));
  let time = 5000;
  let next;
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.devicePixelRatio = 1;
  globalThis.requestAnimationFrame = (run) => {
    next = run;
    return 1;
  };
  globalThis.cancelAnimationFrame = () => (next = undefined);
  const drawn = [];
  const canvas = {
    // Reading the size is the first thing each drawing does.
    get clientWidth() {
      drawn.push(time);
      return 0;
    },
  };
  return {
    drawn,
    wave: new Wave(canvas),
    run(ms) {
      for (const end = time + ms; time < end; time += 1000 / hz) {
        const step = next;
        next = undefined;
        step?.(time);
      }
    },
  };
}

test("the ridge draws about 30 times a second on every display", (t) => {
  for (const hz of [60, 144, 165, 240]) {
    const { wave, drawn, run } = display(t, hz);
    wave.start();
    wave.start();
    run(1000);
    assert.ok(drawn.length >= 24 && drawn.length <= 34, `${hz} Hz`);
    wave.stop();
    run(1000);
    assert.ok(drawn.length <= 34, "a hidden ridge doesn't draw");
  }
});

test("the ridge follows the voice equally fast on every display", (t) => {
  for (const hz of [60, 144, 240]) {
    const { wave, run } = display(t, hz);
    wave.start();
    run(100);
    wave.set(1);
    run(200);
    assert.ok(wave.level > 0.88 && wave.level < 0.97, `${hz}: ${wave.level}`);
    // The next session starts from silence.
    wave.stop();
    assert.equal(wave.level, 0);
  }
});
