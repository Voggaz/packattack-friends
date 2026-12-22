"use strict";
// ============================================================================================================
// Nur-Lese-Fassung für Freunde (GitHub Pages): Die Seiten holen ihre Daten aus dem Ordner daten/ statt vom HQ.
// Alles, was etwas ändern würde (Eintragen, ✓/✗, Aktualisieren …), ist abgeschaltet.
// Wird VOR drops.js / links.js geladen. Liegt im Hauptprojekt unter freunde/ und wird von freunde_export.py kopiert.
// ============================================================================================================
window.NUR_LESEN = true;

(function () {
  const echt = window.fetch.bind(window);
  // Reihenfolge wichtig: längere Adressen zuerst
  const DATEIEN = [
    ["api/drops/handel", "daten/handel.json"],
    ["api/links", "daten/links.json"],
    ["api/drops", "daten/drops.json"],
  ];
  const antwort = (d, status) => new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });
  window.fetch = async (url, opt) => {
    const u = String(url).split("?")[0];
    if (!u.includes("api/")) return echt(url, opt);
    const methode = ((opt && opt.method) || "GET").toUpperCase();
    if (methode !== "GET") return antwort({ detail: "Nur zum Anschauen – hier kann nichts geändert werden." }, 403);
    for (const [api, datei] of DATEIEN) if (u.endsWith(api)) return echt(`${datei}?v=${window.FREUNDE_STAND || ""}`, { cache: "no-cache" });
    return antwort({ detail: "In der Nur-Lese-Fassung nicht verfügbar." }, 404);
  };
})();

// Eingabefelder nur lesbar machen (Suche und Filter bleiben bedienbar)
(function () {
  const sperren = () => {
    for (const el of document.querySelectorAll("input:not([type=search]):not([data-frei]), textarea")) {
      if (el.id === "drSuche" || el.id === "lgSuche") continue;
      el.readOnly = true;
    }
    for (const el of document.querySelectorAll(".ak-box, .ak-art")) el.disabled = true;
  };
  const start = () => { sperren(); new MutationObserver(sperren).observe(document.body, { childList: true, subtree: true }); };
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();

// Menü wie im HQ: am PC auf Symbole einklappen (gemerkt), am Handy auf- und zuklappen
document.addEventListener("click", (e) => {
  const schmal = innerWidth < 901, b = document.body;
  if (!e.target.closest(".fr-menue")) { if (schmal && !e.target.closest(".fr-side")) b.classList.add("fr-zu"); return; }
  b.classList.add("fr-an");
  const zu = b.classList.toggle("fr-zu");
  if (!schmal) try { localStorage.setItem("frSeiteZu", zu ? "1" : "0"); } catch { /* egal */ }
});
// Helle oder dunkle Ansicht (farbe.js)
(function () {
  const knopf = document.querySelector(".fr-farbe");
  if (!knopf) return;
  const zeigen = () => {
    const hell = document.documentElement.dataset.farbe === "hell", [ico, text] = knopf.children;
    ico.textContent = hell ? "🌙" : "☀️"; text.textContent = knopf.title = hell ? "Dunkle Ansicht" : "Helle Ansicht";
  };
  knopf.addEventListener("click", () => { window.farbeWechseln(); zeigen(); });
  zeigen();
})();
