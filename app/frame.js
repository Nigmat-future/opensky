// Windows 11 rounds a borderless window, draws its edge, casts its shadow and
// can put a material behind the page: acrylic for panels that come and go,
// Mica for a window that stays. Elsewhere the page still draws its own corners
// inside a see-through window, on a surface that is nearly solid.
const { nativeTheme } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const corners = 33; // DWMWA_WINDOW_CORNER_PREFERENCE
const rounded = Buffer.from([2, 0, 0, 0]); // DWMWCP_ROUND
const read = (name) => fs.readFileSync(path.join(__dirname, name), "utf8");
const build =
  process.platform === "win32" ? Number(os.release().split(".")[2]) : 0;
// Before 22H2, an app can't ask for a material by name.
const material = build >= 22621;

let setAttribute;
function system() {
  if (setAttribute === undefined) {
    setAttribute = null;
    if (build >= 22000)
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
function framed(kind = "acrylic") {
  if (!system()) return {};
  const colors = [
    ...read("tokens.css").matchAll(/--color-surface-solid: (#[\da-f]{6})/g),
  ];
  solid ??= { dark: colors[0][1], light: colors[1][1] };
  return {
    transparent: false,
    // The default frame adds an invisible border that catches clicks.
    thickFrame: false,
    hasShadow: true,
    // A material only shows through a page without a background of its own.
    ...(material
      ? { backgroundMaterial: kind, backgroundColor: "#00000000" }
      : {
          backgroundColor: nativeTheme.shouldUseDarkColors
            ? solid.dark
            : solid.light,
        }),
  };
}

const css = {};
function frameWindow(win, kind = "acrylic") {
  if (!system()) return win;
  const page = win.webContents;
  const add = (name) =>
    page.insertCSS((css[name] ??= read(name))).catch(() => {});
  page.on("dom-ready", () => {
    add("frame.css");
    if (material) add("material.css");
  });
  // Once a window has lost the keyboard, Windows swaps its material for a flat
  // gray the next time it changes size or comes back from hiding. The bar does
  // both all day while people work elsewhere. Asking again prevents it.
  if (material) {
    const again = () => {
      if (win.isDestroyed()) return;
      win.setBackgroundMaterial("none");
      win.setBackgroundMaterial(kind);
    };
    win.on("blur", again);
    win.on("hide", again);
  }
  try {
    const handle = win.getNativeWindowHandle().readBigInt64LE();
    system()(handle, corners, rounded, rounded.length);
  } catch {
    // Square corners are the worst that can happen.
  }
  return win;
}
module.exports = { framed, frameWindow };
