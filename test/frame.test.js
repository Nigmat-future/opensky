const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const vm = require("node:vm");

// The real module with a chosen system and a DWM that only records its calls.
function load({
  platform,
  release,
  dwm = () => 0,
  missing = false,
  dark = true,
}) {
  const file = path.join(__dirname, "../app/frame.js");
  const calls = [];
  const module = { exports: {} };
  const fake = {
    electron: { nativeTheme: { shouldUseDarkColors: dark } },
    "node:fs": fs,
    "node:path": path,
    "node:os": { ...os, release: () => release },
    koffi: {
      load() {
        if (missing) throw Error("Missing library");
        return {
          func:
            () =>
            (...args) => {
              calls.push(args);
              return dwm();
            },
        };
      },
    },
  };
  vm.runInNewContext(
    `(function(module, require, __dirname, process, Buffer) {${fs.readFileSync(file, "utf8")}\n})`,
  )(module, (name) => fake[name], path.dirname(file), { platform }, Buffer);
  return { ...module.exports, calls };
}
function fakeWindow() {
  const styles = [];
  const handle = Buffer.alloc(8);
  handle.writeBigInt64LE(42n);
  const materials = [];
  return Object.assign(new EventEmitter(), {
    styles,
    materials,
    isDestroyed: () => false,
    setBackgroundMaterial: (kind) => materials.push(kind),
    getNativeWindowHandle: () => handle,
    webContents: Object.assign(new EventEmitter(), {
      insertCSS: async (css) => styles.push(css),
    }),
  });
}

test("Windows 11 draws the corners, edge and shadow of a panel", () => {
  const { framed, frameWindow, calls } = load({
    platform: "win32",
    release: "10.0.22631",
  });
  const options = framed();
  assert.equal(options.transparent, false);
  // A default frame would catch clicks a few pixels outside the panel.
  assert.equal(options.thickFrame, false);
  // Acrylic or Mica only shows through a window without a color of its own.
  assert.equal(options.backgroundMaterial, "acrylic");
  assert.equal(options.backgroundColor, "#00000000");
  assert.equal(framed("mica").backgroundMaterial, "mica");
  const win = fakeWindow();
  assert.equal(frameWindow(win), win);
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0][0], calls[0][1], calls[0][3]], [42n, 33, 4]);
  assert.deepEqual([...calls[0][2]], [2, 0, 0, 0]);
  win.webContents.emit("dom-ready");
  win.webContents.emit("dom-ready");
  // A reload loses the page's extra styles, so every load adds them again.
  assert.equal(win.styles.length, 4);
  assert.match(win.styles[1], /--color-tint/);
  assert.match(win.styles[0], /border-radius: 0/);
});

test("a panel keeps its material after it loses the keyboard", () => {
  const { frameWindow } = load({ platform: "win32", release: "10.0.22631" });
  const bar = fakeWindow();
  frameWindow(bar);
  bar.emit("blur");
  assert.deepEqual(bar.materials, ["none", "acrylic"]);
  bar.emit("hide");
  assert.deepEqual(bar.materials, ["none", "acrylic", "none", "acrylic"]);
  const setup = fakeWindow();
  frameWindow(setup, "mica");
  setup.emit("hide");
  assert.deepEqual(setup.materials, ["none", "mica"]);
});

test("the first Windows 11 gets the frame, on a solid surface", () => {
  const system = { platform: "win32", release: "10.0.22000" };
  const colors = [true, false].map((dark) => {
    const { framed, frameWindow } = load({ ...system, dark });
    const options = framed();
    assert.equal(options.transparent, false);
    assert.equal(options.backgroundMaterial, undefined);
    const win = fakeWindow();
    frameWindow(win);
    win.webContents.emit("dom-ready");
    win.emit("hide");
    assert.deepEqual([win.styles.length, win.materials.length], [1, 0]);
    return options.backgroundColor;
  });
  assert.match(colors[0], /^#[\da-f]{6}$/);
  assert.notEqual(colors[0], colors[1]);
});

test("other systems keep the see-through window", () => {
  for (const system of [
    { platform: "win32", release: "10.0.19045" },
    { platform: "win32", release: "10.0.22631", missing: true },
    { platform: "darwin", release: "25.1.0" },
    { platform: "linux", release: "6.8.0-45-generic" },
  ]) {
    const { framed, frameWindow, calls } = load(system);
    assert.deepEqual({ ...framed() }, {});
    const win = fakeWindow();
    frameWindow(win);
    win.webContents.emit("dom-ready");
    win.emit("hide");
    assert.deepEqual(
      [calls.length, win.styles.length, win.materials.length],
      [0, 0, 0],
    );
  }
});

test("a window that Windows refuses to round still opens", () => {
  const { frameWindow } = load({
    platform: "win32",
    release: "10.0.22631",
    dwm() {
      throw Error("Refused");
    },
  });
  assert.doesNotThrow(() => frameWindow(fakeWindow()));
});
