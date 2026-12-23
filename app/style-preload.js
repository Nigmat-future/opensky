// Runs in every Opensky page. It puts the chosen style on the page before the
// first paint, and again when the person picks another one.
const { ipcRenderer } = require("electron");

const name = "--opensky-style=";
const chosen = process.argv.find((part) => part.startsWith(name));
const wear = (style) =>
  document.documentElement?.setAttribute("data-style", style);
if (chosen) {
  const start = () => {
    if (!document.documentElement) return;
    page.disconnect();
    wear(chosen.slice(name.length));
  };
  // The page is still empty here. Its first element arrives a moment later.
  const page = new MutationObserver(start);
  page.observe(document, { childList: true });
  start();
}
ipcRenderer.on("style", (_, style) => wear(style));
