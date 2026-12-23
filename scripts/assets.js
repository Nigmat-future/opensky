const fs = require("node:fs");
const { Resvg } = require("@resvg/resvg-js");
for (const [source, target, width] of [
  ["assets/icon.svg", "assets/tray.png", 36],
  ["assets/icon.svg", "assets/icon.png", 1024],
  ["assets/native/icon.svg", "assets/native/tray.png", 36],
  ["assets/native/icon.svg", "assets/native/icon.png", 1024],
  ["assets/paper/icon.svg", "assets/paper/tray.png", 36],
  ["assets/paper/app-icon.svg", "assets/paper/icon.png", 1024],
]) {
  const svg = new Resvg(fs.readFileSync(source), {
    fitTo: { mode: "width", value: width },
    font: { defaultFontFamily: "Arial" },
  });
  fs.writeFileSync(target, svg.render().asPng());
}
