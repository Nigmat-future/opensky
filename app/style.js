// The style people pick in Settings. Every window, the tray and the taskbar
// button wear the same one and change together. Colors are in tokens.css and
// the rules that differ stand beside each other in the other style files.
const { EventEmitter } = require("node:events");
const path = require("node:path");

const styles = ["night", "native", "paper"];
const changes = new EventEmitter().setMaxListeners(0);
let style = styles[0];

const isStyle = (name) => styles.includes(name);
function setStyle(name) {
  const next = isStyle(name) ? name : styles[0];
  if (next === style) return;
  style = next;
  changes.emit("change");
}
// Calls back on every change for as long as the window lives.
function whileOpen(win, fn) {
  const run = () => !win.isDestroyed() && fn();
  changes.on("change", run);
  win.once("closed", () => changes.off("change", run));
}
// style-preload.js puts the style on the page. Say it again after a reload,
// which starts from the style the window was created with.
function follow(win) {
  const page = win.webContents;
  const tell = () => page.send("style", style);
  page.on("dom-ready", tell);
  whileOpen(win, tell);
  return win;
}
module.exports = {
  // The first style's pictures are also the ones the system uses for the app.
  art: (name) =>
    path.join(__dirname, "../assets", style === styles[0] ? "" : style, name),
  changes,
  current: () => style,
  follow,
  isStyle,
  setStyle,
  styleArguments: () => ["--opensky-style=" + style],
  styles,
  whileOpen,
};
