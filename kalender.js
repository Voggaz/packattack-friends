"use strict";
// ============================================================================================================
// Release-Kalender im Stil von de.topps.com/release-calendar: Datumsstreifen mit Punkten, darunter die Drops nach Tagen.
// Eigenständig (eigene Helfer), damit Drops-Seite UND Link-Generator ihn nutzen können.
//   kalHtml(termine, opt)  -> HTML.  termine = /api/drops -> kalender [{datum, zeit, name, art, bild, eql, us, slug, url, quelle}]
//     opt.klasse(t)  -> CSS-Klasse(n) des aufklappbaren Eintrags (nur bei Terminen mit slug; z. B. "dr-prod")
//     opt.verdacht(t) -> true = Schild „⚠ neues Produkt? prüfen“ (Sammelseite, s. kalNeuesProdukt)
//     opt.zusatz(t)  -> HTML unter dem Namen (z. B. Verkaufsort), opt.name(t) -> angezeigter Name, opt.mehr = Text zum Aufklappen
//   kalBinden(wurzel)      -> Klicks im Datumsstreifen, Blättern und Countdown (einmal je Wurzel-Element aufrufen)
// ============================================================================================================
const KAL_TAGE = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const KAL_SPORT = [[/formula|f1|formel/i, "🏎"], [/basketball|nba|hoops/i, "🏀"], [/football|nfl/i, "🏈"], [/baseball|mlb|bowman/i, "⚾"],
  [/wwe|ufc|aew/i, "🥊"], [/tennis/i, "🎾"], [/star wars|marvel|disney|pokemon|kaws|jennie/i, "✨"], [/./, "⚽"]];
const kalEsc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const kalIso = (d) => d.toLocaleDateString("sv");
const kalTag = (iso) => new Date(iso + "T12:00:00");
// Kalender auf-/zugeklappt: merkt sich die Seite (gilt für Drops-Seite und Link-Generator)
const kalOffen = () => { try { return localStorage.getItem("kalOffen") !== "0"; } catch { return true; } };
// Topps nutzt Sammelseiten (z. B. /pages/football-club-team-sets) für jedes neue Produkt weiter: Termin OHNE Jahr im Namen und das
// zugeordnete Produkt hatte schon vorher einen Drop/Release -> wohl ein neues Produkt (08.12.: Team Set Man United statt Bayern)
const kalNeuesProdukt = (t, frueher) => !!t && !/\b20\d\d/.test(t.name || "") && (frueher || []).some((d) => d && d < t.datum);
const kalKurz = (iso) => (/^\d{4}-\d\d-\d\d/.test(iso || "") ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso || "");
// Vorbestellung und Release in den Datumslisten (Nutzer 19.12.): Solange der Release noch kommt, steht ein Produkt zweimal da – beim Start der
// Vorbestellung und beim Release. Danach nur noch beim Release, mit Vermerk. -> [{phase: "vorbestellung"|"release", datum}]
const kalVorbestellung = (p, region) => { const v = (p && p.vorbestellung) || {}; return v[region] || v.eu || v.us || ""; };
function kalPhasen(p, release, region) {
  const ab = kalVorbestellung(p, region);
  if (ab && !release) return [{ phase: "vorbestellung", datum: ab }];  // Release noch nicht bekannt
  if (!ab || ab >= release) return [{ phase: "release", datum: release }];
  return release > kalIso(new Date()) ? [{ phase: "vorbestellung", datum: ab }, { phase: "release", datum: release }] : [{ phase: "release", datum: release }];
}
// Vermerk an einer Box: „Vorbestellung ab 10.11.2026 · Release 17.12.2026“
function kalBoxTermin(ab, release) {
  if (!ab || !release || ab >= release) return "";
  const heute = kalIso(new Date());
  return `<span class="kal-termin">🛒 Vorbestellung ${release > heute ? (ab <= heute ? "seit" : "ab") : "war ab"} ${kalEsc(kalKurz(ab))} · 📅 Release ${kalEsc(kalKurz(release))}</span>`;
}
const kalTagName = (iso) => kalTag(iso).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });

function kalWann(t) {  // linke Spalte: Countdown (unter 24 h) oder Tag + Uhrzeit
  if (t.zeit) {
    const ms = new Date(`${t.datum}T${t.zeit}:00`) - Date.now();
    if (ms > 0 && ms < 864e5) return `<span class="kal-countdown" data-ziel="${kalEsc(`${t.datum}T${t.zeit}:00`)}"></span>`;
  }
  const tag = kalTag(t.datum).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
  return `${kalEsc(tag)}${t.zeit ? ` um ${kalEsc(t.zeit)} Uhr` : ""}`;
}

function kalEintrag(t, opt) {
  const name = (opt.name && opt.name(t)) || t.name;
  const symbol = (KAL_SPORT.find(([re]) => re.test(`${t.name} ${t.slug || ""}`)) || [])[1];
  const bild = t.bild ? `<img src="${kalEsc(t.bild)}" alt="" loading="lazy">` : `<span class="kal-ohne-bild">${symbol}</span>`;
  const schilder = [t.art === "vorbestellung" ? `<span class="kal-schild">Vorbestellung</span>` : "",
    t.vorbestellung ? `<span class="kal-schild grau" title="Start der Vorbestellung, dieser Termin ist der Release">🛒 Vorbestellung ${t.vorbestellung <= kalIso(new Date()) ? "seit" : "ab"} ${kalEsc(kalKurz(t.vorbestellung))}</span>` : "",
    (t.boxen || []).length ? `<span class="kal-schild" title="Die Boxen dieses Produkts erscheinen an verschiedenen Tagen">📦 nur ${kalEsc(t.boxen.join(", "))}</span>` : "",
    t.boxen_shop ? `<span class="kal-schild grau" title="Im eigenen Shop steht für diese Boxen noch kein Datum">Datum aus dem Topps-Shop ${kalEsc(t.boxen_shop)}</span>` : "",
    t.eql ? `<span class="kal-schild eql">EQL-Verlosung</span>` : "", t.nur ? `<span class="kal-schild us">nur ${kalEsc(t.nur)}</span>` : "",
    opt.verdacht && opt.verdacht(t) ? `<span class="kal-schild pruefen" title="Topps nennt hier kein Jahr und das zugeordnete Produkt ist schon früher erschienen – Topps nutzt diese Seite für mehrere Produkte. Bild bei Topps ansehen und Produkt prüfen.">⚠ neues Produkt? prüfen</span>` : "",
    t.quelle === "topps_seite" ? `<span class="kal-schild grau" title="Steht noch nicht im Topps-Kalender – Datum von der Topps-Seite des Produkts oder der Box">laut Topps-Seite</span>` : ""].join("");
  const knopf = t.url ? `<a class="kal-knopf" href="${kalEsc(t.url)}" target="_blank" rel="noopener">Topps-Seite ↗</a>` : "";
  const zeile = `<span class="kal-wann">${kalWann(t)}</span><span class="kal-bild">${bild}</span>
    <span class="kal-text">${schilder ? `<span class="kal-schilder">${schilder}</span>` : ""}<span class="kal-name">${kalEsc(name)}</span>
      ${(opt.zusatz && opt.zusatz(t)) || ""}${t.slug ? `<small class="kal-mehr">${kalEsc(opt.mehr || "Chancen & Boxen ansehen")}</small>` : ""}</span>${knopf}`;
  if (!t.slug) return `<div class="kal-eintrag">${zeile}</div>`;
  const klasse = (opt.klasse && opt.klasse(t)) || "";
  return `<details class="kal-eintrag ${kalEsc(klasse)}" data-slug="${kalEsc(t.slug)}"><summary>${zeile}</summary>
    <div class="dr-p-body kal-body"></div></details>`;
}

function kalHtml(termine, opt = {}) {
  const heute = kalIso(new Date());
  const tage = new Map();
  for (const t of termine) {
    if (!tage.has(t.datum)) tage.set(t.datum, []);
    tage.get(t.datum).push(t);
  }
  // Datumsstreifen: ab vorgestern drei Wochen (wie Topps), weiter mit ‹ ›
  const start = kalTag(heute);
  start.setDate(start.getDate() - 2);
  let streifen = "";
  for (let i = 0; i < 56; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const iso = kalIso(d), n = (tage.get(iso) || []).length;
    streifen += `<button class="kal-tag${n ? " hat" : ""}${iso === heute ? " heute" : ""}" data-tag="${iso}" data-monat="${kalEsc(d.toLocaleDateString("de-DE", { month: "short", year: "numeric" }))}" ${n ? "" : "disabled"}>
      <small>${KAL_TAGE[d.getDay()]}</small><b>${d.getDate()}</b><i>${"•".repeat(Math.min(n, 4))}</i></button>`;
  }
  const liste = termine.length ? [...tage].map(([tag, xs]) => `<section class="kal-tagblock" data-tag="${tag}">
      <h3>${kalEsc(kalTagName(tag))}${tag === heute ? " <small>heute</small>" : ""}</h3>${xs.map((t) => kalEintrag(t, opt)).join("")}</section>`).join("")
    : `<div class="kal-leer">Keine kommenden Drops bekannt – oben auf „Aktualisieren“ klicken.</div>`;
  return `<details class="kal"${kalOffen() ? " open" : ""}>
    <summary class="kal-kopf"><h2>Release Kalender <span class="kal-zahl">${termine.length}</span></h2><small>*Daten können sich ändern · ${kalEsc(opt.herkunft || "Termine von Topps (Europa, sonst USA)")}</small></summary>
    <div class="kal-leiste"><b class="kal-monat">${kalEsc(start.toLocaleDateString("de-DE", { month: "short", year: "numeric" }))}</b>
      <span class="kal-pfeile"><button class="kal-pfeil" data-schritt="-1" title="Zurück">‹</button><button class="kal-pfeil" data-schritt="1" title="Weiter">›</button></span></div>
    <div class="kal-streifen">${streifen}</div>
    <div class="kal-liste">${liste}</div></details>`;
}

function kalUhr(wurzel) {  // Countdown „Beginnt in hh:mm:ss“ jede Sekunde
  const els = wurzel.querySelectorAll(".kal-countdown");
  els.forEach((el) => {
    const ms = new Date(el.dataset.ziel) - Date.now();
    if (ms <= 0) { el.textContent = "Jetzt verfügbar"; el.classList.add("los"); return; }
    const s = Math.floor(ms / 1000), z = (x) => String(x).padStart(2, "0");
    el.textContent = `Beginnt in ${z(Math.floor(s / 3600))}:${z(Math.floor(s / 60) % 60)}:${z(s % 60)}`;
  });
  return els.length;
}

function kalBinden(wurzel) {
  wurzel.addEventListener("click", (e) => {
    const tag = e.target.closest(".kal-tag");
    if (tag && !tag.disabled) {
      wurzel.querySelectorAll(".kal-tag.an").forEach((b) => b.classList.remove("an"));
      tag.classList.add("an");
      const block = wurzel.querySelector(`.kal-tagblock[data-tag="${tag.dataset.tag}"]`);
      if (block) block.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const knopf = e.target.closest(".kal-knopf");
    if (knopf) { e.preventDefault(); window.open(knopf.href, "_blank", "noopener"); return; }  // Link öffnen, Eintrag nicht aufklappen
    const pfeil = e.target.closest(".kal-pfeil");
    if (pfeil) {
      const s = pfeil.closest(".kal").querySelector(".kal-streifen");
      s.scrollBy({ left: +pfeil.dataset.schritt * s.clientWidth * 0.9, behavior: "smooth" });
    }
  });
  wurzel.addEventListener("scroll", (e) => {  // Monat über dem Streifen mitführen
    const s = e.target;
    if (!s.classList || !s.classList.contains("kal-streifen")) return;
    const erster = [...s.children].find((b) => b.offsetLeft + b.offsetWidth > s.scrollLeft);
    if (erster) s.closest(".kal").querySelector(".kal-monat").textContent = erster.dataset.monat;
  }, true);
  wurzel.addEventListener("toggle", (e) => {  // auf-/zuklappen merken (nur der ganze Kalender, nicht die Einträge)
    if (e.target.classList && e.target.classList.contains("kal")) try { localStorage.setItem("kalOffen", e.target.open ? "1" : "0"); } catch { /* egal */ }
  }, true);
  const uhr = setInterval(() => { if (!document.body.contains(wurzel)) clearInterval(uhr); else kalUhr(wurzel); }, 1000);
  kalUhr(wurzel);
}
