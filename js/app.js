const APP_VERSION = "0.1.0";
const STORAGE_KEY = "hyperlane.count";

document.getElementById("version").textContent = "v" + APP_VERSION;

const countEl = document.getElementById("count");

function load() {
  try { return Number(localStorage.getItem(STORAGE_KEY)) || 0; } catch { return 0; }
}

function save(n) {
  try { localStorage.setItem(STORAGE_KEY, String(n)); } catch {}
}

let count = load();
countEl.textContent = count;

document.getElementById("inc").addEventListener("click", () => {
  count += 1;
  countEl.textContent = count;
  save(count);
});

document.getElementById("reset").addEventListener("click", () => {
  count = 0;
  countEl.textContent = count;
  save(count);
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
