const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const vm = require("node:vm");

const tokens = require("../design/tokens.json");
const style = require("../app/style");
const solid = tokens.color["surface-solid"];
const windows11 = { platform: "win32", release: "10.0.22631" };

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
    "./style": style,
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
  const [css, materials, colors, sent] = [[], [], [], []];
  const handle = Buffer.alloc(8);
  handle.writeBigInt64LE(42n);
  return Object.assign(new EventEmitter(), {
    css,
    materials,
    colors,
    sent,
    isDestroyed: () => false,
    setBackgroundMaterial: (kind) => materials.push(kind),
    setBackgroundColor: (color) => colors.push(color),
    getNativeWindowHandle: () => handle,
    webContents: Object.assign(new EventEmitter(), {
      insertCSS: async (text) => css.push(text),
      send: (...args) => sent.push(args),
    }),
  });
}
test.afterEach(() => {
  style.setStyle("night");
  assert.equal(style.changes.listenerCount("change"), 0, "A window leaked.");
});

test("Windows 11 draws the corners, edge and shadow of a panel", () => {
  const { framed, frameWindow, calls } = load(windows11);
  const options = framed();
  assert.equal(options.transparent, false);
  // A default frame would catch clicks a few pixels outside the panel.
  assert.equal(options.thickFrame, false);
  const win = fakeWindow();
  assert.equal(frameWindow(win), win);
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0][0], calls[0][1], calls[0][3]], [42n, 33, 4]);
  assert.deepEqual([...calls[0][2]], [2, 0, 0, 0]);
  win.webContents.emit("dom-ready");
  win.webContents.emit("dom-ready");
  // A reload loses the page's extra styles, so every load adds them again.
  assert.equal(win.css.length, 4);
  assert.match(win.css[0], /border-radius: 0/);
  assert.match(win.css[1], /\[data-style="native"\][^}]*--color-tint/);
  win.emit("closed");
});

test("only the native style asks Windows for a material", () => {
  const { framed } = load(windows11);
  for (const [name, color] of [
    ["night", solid.$value],
    ["paper", solid.paper],
  ]) {
    style.setStyle(name);
    assert.equal(framed().backgroundColor, color);
    assert.equal(framed().backgroundMaterial, undefined);
  }
  style.setStyle("native");
  // Acrylic or Mica only shows through a window without a color of its own.
  assert.equal(framed().backgroundColor, "#00000000");
  assert.equal(framed().backgroundMaterial, "acrylic");
  assert.equal(framed("mica").backgroundMaterial, "mica");
});

test("an open window changes style with the others", () => {
  const { frameWindow } = load(windows11);
  const bar = frameWindow(fakeWindow());
  const setup = frameWindow(fakeWindow(), "mica");
  style.setStyle("native");
  assert.deepEqual(bar.materials, ["none", "acrylic"]);
  assert.deepEqual(setup.materials, ["none", "mica"]);
  style.setStyle("paper");
  assert.deepEqual(bar.materials, ["none", "acrylic", "none"]);
  assert.deepEqual(bar.colors, ["#00000000", solid.paper]);
  assert.deepEqual(bar.sent, [
    ["style", "native"],
    ["style", "paper"],
  ]);
  // Choosing the same style again leaves the window alone.
  style.setStyle("paper");
  assert.equal(bar.sent.length, 2);
  bar.emit("closed");
  style.setStyle("night");
  assert.equal(bar.sent.length, 2);
  assert.equal(setup.sent.length, 3);
  setup.emit("closed");
});

test("a panel keeps its material after it loses the keyboard", () => {
  const { frameWindow } = load(windows11);
  const bar = frameWindow(fakeWindow());
  bar.emit("blur");
  bar.emit("hide");
  assert.deepEqual(bar.materials, [], "A solid panel has nothing to lose.");
  style.setStyle("native");
  bar.materials.length = 0;
  bar.emit("blur");
  assert.deepEqual(bar.materials, ["none", "acrylic"]);
  bar.emit("hide");
  assert.deepEqual(bar.materials, ["none", "acrylic", "none", "acrylic"]);
  bar.emit("closed");
});

test("the first Windows 11 gets the frame, on a solid surface", () => {
  const system = { platform: "win32", release: "10.0.22000" };
  style.setStyle("native");
  for (const [dark, color] of [
    [true, solid.native.dark],
    [false, solid.native.light],
  ]) {
    const { framed, frameWindow } = load({ ...system, dark });
    assert.equal(framed().transparent, false);
    assert.equal(framed().backgroundMaterial, undefined);
    assert.equal(framed().backgroundColor, color);
    const win = frameWindow(fakeWindow());
    win.webContents.emit("dom-ready");
    win.emit("hide");
    style.setStyle("paper");
    assert.deepEqual([win.css.length, win.materials.length], [1, 0]);
    assert.deepEqual(win.colors, [solid.paper]);
    style.setStyle("native");
    win.emit("closed");
  }
});

test("other systems keep the see-through window, in every style", () => {
  for (const system of [
    { platform: "win32", release: "10.0.19045" },
    { platform: "win32", release: "10.0.22631", missing: true },
    { platform: "darwin", release: "25.1.0" },
    { platform: "linux", release: "6.8.0-45-generic" },
  ]) {
    const { framed, frameWindow, calls } = load(system);
    const win = frameWindow(fakeWindow());
    win.webContents.emit("dom-ready");
    for (const name of ["native", "paper", "night"]) {
      style.setStyle(name);
      assert.deepEqual({ ...framed() }, {});
    }
    win.emit("hide");
    assert.deepEqual(
      [calls, win.css, win.materials, win.colors].map((list) => list.length),
      [0, 0, 0, 0],
    );
    // The page still has to change its colors.
    assert.deepEqual(win.sent.at(-1), ["style", "night"]);
    assert.equal(win.sent.length, 4);
    win.emit("closed");
  }
});

test("a window that Windows refuses to round still opens", () => {
  const { frameWindow } = load({
    ...windows11,
    dwm() {
      throw Error("Refused");
    },
  });
  const win = fakeWindow();
  assert.doesNotThrow(() => frameWindow(win));
  win.emit("closed");
});
