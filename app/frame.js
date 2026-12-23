// Windows 11 rounds a borderless window, draws its edge and casts its shadow.
// Opensky's panels let it, so they match the windows around them. Elsewhere the
// page still draws its own corners inside a see-through window.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const corners = 33; // DWMWA_WINDOW_CORNER_PREFERENCE
const rounded = Buffer.from([2, 0, 0, 0]); // DWMWCP_ROUND
const read = (name) => fs.readFileSync(path.join(__dirname, name), "utf8");

let setAttribute;
function system() {
  if (setAttribute === undefined) {
    setAttribute = null;
    const build = Number(os.release().split(".")[2]);
    if (process.platform === "win32" && build >= 22000)
      try {
        setAttribute = require("koffi")
          .load("dwmapi.dll")
          .func(
            "int DwmSetWindowAttribute(intptr_t, uint32_t, const void *, uint32_t)",
          );
      } catch {
        // Without it, the page keeps drawing the corners.
      }
  }
  return setAttribute;
}

let solid;
// For a window filled by one panel. Never for the overlay, which must stay
// see-through and let clicks pass.
function framed() {
  if (!system()) return {};
  solid ??= read("tokens.css").match(/--color-surface-solid: (#[\da-f]{6})/)[1];
  return {
    transparent: false,
    // The default frame adds an invisible border that catches clicks.
    thickFrame: false,
    hasShadow: true,
    backgroundColor: solid,
  };
}

let css;
function frameWindow(win) {
  if (!system()) return win;
  css ??= read("frame.css");
  const page = win.webContents;
  page.on("dom-ready", () => page.insertCSS(css).catch(() => {}));
  try {
    const handle = win.getNativeWindowHandle().readBigInt64LE();
    system()(handle, corners, rounded, rounded.length);
  } catch {
    // Square corners are the worst that can happen.
  }
  return win;
}
module.exports = { framed, frameWindow };
