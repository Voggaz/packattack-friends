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

// Seitenleiste auf dem Handy: ☰ klappt auf/zu, Klick auf einen Menüpunkt oder daneben schließt sie
document.addEventListener("click", (e) => {
  if (e.target.closest(".fr-menue")) document.body.classList.toggle("fr-offen");
  else if (e.target.closest(".fr-side a") || !e.target.closest(".fr-side")) document.body.classList.remove("fr-offen");  // auch Klick daneben schließt
});
