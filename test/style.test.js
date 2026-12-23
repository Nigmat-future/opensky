const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const design = require("../scripts/design");
const { setOption } = require("../app/options");
const style = require("../app/style");

const app = (name) =>
  fs.readFileSync(path.join(__dirname, "../app", name), "utf8");

test("only the three styles can be saved, and an unknown one is night", () => {
  assert.deepEqual(design.styles, style.styles);
  for (const name of style.styles)
    assert.equal(setOption({}, "style", name).style, name);
  for (const value of ["", "Night", "constructor", null, 1, ["paper"]])
    assert.throws(() => setOption({}, "style", value), /couldn’t be changed/);
  style.setStyle("paper");
  style.setStyle(undefined);
  assert.equal(style.current(), "night");
});

test("every style has its own pictures", () => {
  const seen = new Set();
  for (const name of style.styles) {
    style.setStyle(name);
    for (const file of ["icon.svg", "icon.png", "tray.png"])
      seen.add(fs.readFileSync(style.art(file)).toString("base64"));
  }
  style.setStyle("night");
  assert.equal(seen.size, 9);
});

// The real preload with a page that is still empty, as it is in Electron.
function page(argv) {
  let grown;
  const heard = {};
  const document = { documentElement: null };
  vm.runInNewContext(app("style-preload.js"), {
    document,
    process: { argv },
    MutationObserver: class {
      constructor(fn) {
        grown = fn;
      }
      observe() {}
      disconnect() {
        grown = null;
      }
    },
    require: () => ({ ipcRenderer: { on: (name, fn) => (heard[name] = fn) } }),
  });
  const worn = [];
  return {
    worn,
    grow() {
      document.documentElement = {
        setAttribute: (key, value) => worn.push([key, value]),
      };
      grown?.();
      grown?.();
    },
    tell: (value) => heard.style({}, value),
  };
}

test("a page wears the style before its first paint and follows changes", () => {
  const paper = page(["app", "--opensky-style=paper"]);
  paper.grow();
  assert.deepEqual(paper.worn, [["data-style", "paper"]]);
  paper.tell("native");
  assert.deepEqual(paper.worn.at(-1), ["data-style", "native"]);
  // Without the app, the page keeps the style written in it.
  const plain = page(["app"]);
  plain.grow();
  assert.deepEqual(plain.worn, []);
});

test("every page names a style and every window passes one on", () => {
  const pages = fs
    .readdirSync(path.join(__dirname, "../app"), { recursive: true })
    .filter((name) => name.endsWith(".html"));
  assert.ok(pages.length >= 7);
  for (const name of pages)
    assert.match(app(name), /<html[^>]* data-style="night"/, name);
  for (const name of [
    "main.js",
    "presence.js",
    "setup-window.js",
    "controls/review.js",
  ])
    assert.match(app(name), /additionalArguments: styleArguments\(\)/, name);
});

// A rule for one style must not outweigh the states of the rule it changes.
test("styles are chosen without adding weight to a rule", () => {
  for (const name of [
    "ui.css",
    "bar.css",
    "menu.css",
    "setup.css",
    "label.css",
    "controls/review.css",
  ])
    for (const [, before] of app(name).matchAll(/(.*)\[data-style=/g))
      assert.match(before, /:where\((?:\[data-style="\w+"\], )?$/, name);
});
