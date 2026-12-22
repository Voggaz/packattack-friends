"use strict";
// ============================================================================================================
// Drops: Hit-Chancen vergangener Topps-Produkte (3 Quellen), eigene Bewertung, Ankauf, Value/Mega-Check.
// Nutzt aus app.js: $, $$, esc, api, toast, guard.
// ============================================================================================================
const dr = { daten: null, handel: null, ansicht: "datum", offen: new Set(), suche: "", sport: "", art: "",
  timer: null, sort: "punkte", ab: true, nurSignal: true, region: "eu" };
try {
  dr.ansicht = localStorage.getItem("dropsAnsicht2");
  if (!["datum", "handel", "meine"].includes(dr.ansicht)) dr.ansicht = "datum";
  dr.sport = localStorage.getItem("dropsSport") || "";
  dr.art = localStorage.getItem("dropsArt") || "";
  dr.region = localStorage.getItem("paRegion") || "eu";  // Europa/USA – gilt für Drops-Seite UND Link-Generator
} catch { /* egal */ }
const drMerken = (k, v) => { try { localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); } catch { /* egal */ } };

// ---------- kleine Helfer ----------
function drDatum(s) { if (!s) return ""; const [y, m, d] = s.slice(0, 10).split("-"); return d ? `${d}.${m}.${y}` : y; }
function drProzent(x) {
  if (x == null) return "–";
  if (x >= 0.995) return "≈100 %";
  if (x < 0.001) return "<0,1 %";
  const p = x * 100;
  return (p < 10 ? p.toFixed(1) : Math.round(p)).toString().replace(".", ",") + " %";
}
function drJede(n) {
  if (!n) return "";
  if (n <= 1.05) return "jede Box";
  return `ca. jede ${n >= 10 ? Math.round(n) : String(n).replace(".", ",")}. Box`;
}
const drEuro = (v) => (v || v === 0 ? Math.round(v).toLocaleString("de-DE") + " €" : "–");
const drUS = () => dr.region === "us";
const drGeld = (v) => (!v && v !== 0 ? "–" : drUS() ? "$" + Math.round(v).toLocaleString("de-DE") : drEuro(v));  // Shop-Preis der gewählten Region
const drUSAdresse = (u) => (u || "").replace(/^https?:\/\/(de|es|fr|it)\.topps\.com/, "https://www.topps.com");
function drSterne(slug, box, wert) {
  return `<span class="dr-sterne" data-slug="${esc(slug)}" data-box="${esc(box || "")}" title="Deine Bewertung">` +
    [1, 2, 3, 4, 5].map((i) => `<i data-s="${i}" role="button" tabindex="0" aria-label="${i} ${i === 1 ? "Stern" : "Sterne"}" aria-pressed="${i <= (wert || 0)}" class="${i <= (wert || 0) ? "an" : ""}">★</i>`).join("") + "</span>";
}
function drBoxName(p, b) {
  let n = (b.name || "").replace(p.titel, "").trim();
  // andere Quelle schreibt den Produktnamen anders ("2025-26 Topps Chrome Bundesliga Soccer Breaker Delight Box")
  if (/^(19|20)\d\d/.test(n)) {
    const m = n.match(/\b(hobby|jumbo|mega|value|blaster|breaker|hanger|fdi|delight|logofractor|hongbao|retail|tin|display|starter|members|master|power|eco|fat|mania|lunar|choice|box)\b.*$/i);
    if (m) n = m[0];
  }
  return n.replace(/^./, (c) => c.toUpperCase()) || b.kurz || "Box";
}
function drHandel(name) { return /mega|blaster|value|hanger|retail|\btin\b|fat pack/i.test(name); }
function drKurzBox(p, b) { return (b.kurz || drBoxName(p, b)).replace(/\s*Box$/i, "").replace(/^(Value )?Blaster$/i, "Value") || "Box"; }
function drStufe(b) {  // Farbe der Auto-Chance
  if (b.garantiert_autos || (b.auto_chance ?? 0) >= 0.2) return "gut";
  if ((b.auto_chance ?? 0) >= 0.03) return "mittel";
  return "";
}

// ---------- Ankauf (Discord-Server): gesucht? bis wie viel? wie viele Server? ----------
function drBoxPasst(e, boxName, einzig) {
  const k = (e.box || "").toLowerCase().trim();
  if (einzig || !k) return !!einzig;
  const n = (boxName || "").toLowerCase();
  if (k === "value" || k === "blaster") return n.includes("value") || n.includes("blaster");
  if (k === "hobby") return n.includes("hobby") || (n.includes("display") && !n.includes("power"));
  return n.includes(k);
}
function drAnkaufBox(p, b) {
  const name = drBoxName(p, b);
  const einzig = p.boxen.filter((x) => x.packs || x.uvp_eur).length <= 1;
  const es = (p.ankauf || []).filter((e) => drBoxPasst(e, name, einzig));
  const ges = es.filter((e) => e.art !== "abgelehnt");
  if (!es.length) return null;
  if (!ges.length) return { nein: true };
  const preise = ges.filter((e) => e.preis_eur).map((e) => e.preis_eur);
  const max = preise.length ? Math.max(...preise) : null;
  const uvp = ges.find((e) => e.uvp_eur)?.uvp_eur || b.uvp_eur;
  let auf = max && uvp ? Math.round((max / uvp - 1) * 100) : null;
  ges.forEach((e) => { const m = (e.text || "").match(/UVP\s*\+\s*([\d,]+)\s*%/i); if (m) auf = Math.max(auf ?? -99, Math.round(parseFloat(m[1].replace(",", ".")))); });
  return { server: new Set(ges.map((e) => e.quelle || "?")).size, max, auf };
}
function drAnkaufChip(a) {
  if (!a) return "";
  if (a.nein) return `<span class="chip chip-rot">🚫 nicht gesucht</span>`;
  return `<span class="chip chip-blau" title="Von Ankaufservern gesucht">🛒 ${a.server} Server${a.max ? ` · bis ${drEuro(a.max)}` : ""}${a.auf != null ? ` (${a.auf >= 0 ? "+" : ""}${a.auf} %)` : ""}</span>`;
}

// ---------- Laden ----------
async function dropsLaden() {
  try {
    dr.daten = await api("GET", "api/drops");
  } catch (e) {
    if (dr.daten) {  // schon etwas zu sehen -> nur melden; läuft gerade eine Aktualisierung, weiter nachsehen
      clearTimeout(dr.timer);
      if ((dr.daten.lauf || {}).running) dr.timer = setTimeout(guard(dropsLaden), 5000);
      throw e;
    }
    // erstes Laden fehlgeschlagen: Grund zeigen statt leer zu bleiben, alle 5 s neu versuchen
    $("#drDatum").innerHTML = `<div class="dr-leer">⚠ Die Drops konnten nicht geladen werden (${esc(e.message)}). Nächster Versuch in 5 Sekunden …</div>`;
    clearTimeout(dr.timer);
    dr.timer = setTimeout(guard(dropsLaden), 5000);
    return;
  }
  dr.handel = null;
  drRender();
  const l = dr.daten.lauf || {};
  clearTimeout(dr.timer);
  if (l.running) dr.timer = setTimeout(guard(dropsLaden), 2500);
}

// ---------- Kopfleiste ----------
function drKopf() {
  const d = dr.daten, l = d.lauf || {};
  const auswahl = (sel, alle, werte, wert, extra = "") => {
    const n = new Map();
    werte.forEach((x) => n.set(x, (n.get(x) || 0) + 1));
    $(sel).innerHTML = `<option value="">${alle}</option>${extra}` + [...n].filter(([x, k]) => k > 1 || x === wert).sort((a, b) => (a[0] === "Sonstige") - (b[0] === "Sonstige") || b[1] - a[1])
      .map(([x, k]) => `<option value="${esc(x)}">${esc(x)} (${k})</option>`).join("");
    $(sel).value = wert;
    if ($(sel).selectedIndex < 0) $(sel).value = "";
  };
  const sportOk = (p) => drSportPasst(p, dr.sport);
  auswahl("#drSport", "Alle Sportarten", d.produkte.map((p) => p.sport), dr.sport, `<option value="-">Ohne Baseball &amp; Wrestling</option>`);
  auswahl("#drArt", "Alle Produktarten", d.produkte.filter(sportOk).map((p) => p.art), dr.art);
  $$(".dr-seg button[data-ansicht]").forEach((b) => b.classList.toggle("an", b.dataset.ansicht === dr.ansicht));
  $("#drStand").textContent = `${d.produkte.length} Produkte, ${d.produkte.filter((p) => p.mit_odds).length} mit Odds`
    + (l.stand ? ` · aktualisiert ${drDatum(l.stand)} ${l.stand.slice(11, 16)}` : d.stand ? ` · Stand ${drDatum(d.stand)}` : "");
  $("#drLauf").hidden = !l.text;
  $("#drLaufText").textContent = l.text || "";
  $("#drLaufBar").style.width = (l.running && l.total ? Math.round(100 * l.done / l.total) : l.running ? 3 : 100) + "%";
  $("#drLauf").classList.toggle("laeuft", !!l.running);
  ["#drAlles", "#drToppsSeite"].forEach((s) => ($(s).disabled = !!l.running));
}

function drRender() {
  if (!dr.daten) return;
  drKopf();
  $("#drDatum").hidden = dr.ansicht !== "datum";
  $("#drHandelTeil").hidden = dr.ansicht !== "handel";
  $("#drMeine").hidden = dr.ansicht !== "meine";
  if (dr.ansicht === "handel") guard(drHandelZeigen)();
  else if (dr.ansicht === "meine") drMeineZeigen();
  else drDatumZeigen();
}

// ---------- Suche und Auswahl ----------
function drSportPasst(p, sport) {
  if (sport === "-") return p.sport !== "Baseball" && !/baseball|wwe|wrestl|aew/i.test(p.slug);
  return !sport || p.sport === sport;
}
// gleiche Schreibweise für Suche und Namen: „Formel 1“ = „F1“, „München“ = „Muenchen“ = „Munchen“
const drNorm = (s) => s.toLowerCase().replace(/[®™]/g, "").replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/muenchen/g, "munchen").replace(/form(ula|el)[ -]?1/g, "f1").replace(/fussball/g, "soccer fussball")
  .replace(/champions league|club competitions/g, (m) => `${m} ucc ucl`);
function drPasst(text) {
  const t = drNorm(text);
  const q = dr.suche.toLowerCase().replace(/form(ula|el)[ -]?1/g, "f1").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/muenchen/g, "munchen");
  return q.split(/\s+/).filter(Boolean).every((w) => t.includes(w));
}
function drFilter() {
  const sport = $("#drSport").value, art = $("#drArt").value;
  return dr.daten.produkte.filter((p) => drSportPasst(p, sport) && (!art || p.art === art)
    && drPasst(`${p.titel} ${p.topps_name || ""} ${p.serie} ${p.familie} ${p.art} ${p.saison} ${p.sport}`));
}
// Name immer von Topps; nennt Topps dort kein Jahr, steht die Saison davor (sonst wären zwei Jahrgänge nicht zu unterscheiden)
const drName = (p) => (p.topps_name && !/\b20\d\d|\b\d\d\/\d\d\b/.test(p.topps_name) ? `${p.saison || p.jahr} ${p.topps_name}` : p.topps_name) || p.titel.replace(/\bTOPPS\b/, "Topps").replace(/\s+(Soccer|Racing|Trading)?\s*Cards$/i, "");
// Datum der Zeile = Release laut Datenbank (Topps-Seite/Kaufseite); der erste Cybersole-Drop ist meist nur der Vorbestellstart
const drErsterDrop = (p) => ((p.releases || []).length ? p.releases.map((r) => r.datum).sort()[0] : "");
// Kommen Boxen früher als der Release laut Topps-Kalender (Stadium Club Football: 23.12. statt 06.01.), zählt der früheste Tag der Region
// Nur bis zum Release laut Topps-Kalender; danach steht das Produkt einmal da, an diesem Tag (Nutzer 22.12.)
const drZuerst = (p) => (p.release > kalIso(new Date()) ? (p.zuerst || {})[dr.region] : null);
// Zeilen in der Liste: Vorbestellung und Release getrennt, bis die letzten Boxen da sind; danach eine Zeile
function drPhasen(p) {
  const ab = kalVorbestellung(p, dr.region), raus = drRaus(p);
  return drZuerst(p) && ab && ab < raus ? [{ phase: "vorbestellung", datum: ab }, { phase: "release", datum: raus }] : kalPhasen(p, raus, dr.region);
}
const drRaus = (p) => (drZuerst(p) || {}).tag || p.release || drErsterDrop(p) || "";

// ---------- Ansicht „Produkte“: nach Datum, je Produkt eine ruhige Zeile ----------
function drChance(b) {
  if (b.garantiert_autos) return `${b.garantiert_autos} ${b.garantiert_autos > 1 ? "Autos" : "Auto"}`;
  return b.odds ? drProzent(b.auto_chance) : "";
}
const drWert = (b) => (b.garantiert_autos ? 1 + b.garantiert_autos : b.odds ? b.auto_chance || 0 : -1);
const drHandelBox = (p, b) => drHandel(drBoxName(p, b));
function drBeste(p, handel) {
  return p.boxen.filter((b) => drHandelBox(p, b) === handel && drWert(b) >= 0)
    .sort((a, b) => (handel ? drWert(b) - drWert(a) : /hobby/i.test(b.name) - /hobby/i.test(a.name)))[0];
}
const DR_URTEIL = { gut: "lohnt sich", mittel: "kann sich lohnen", schwach: "eher nicht" };
function drTipp(p) {
  const t = p.tipp;
  if (!t) return "";
  const warum = [t.text, t.aus ? `Aus dem Jahrgang ${t.aus} abgeleitet` : "", ...(t.gruende || [])].filter(Boolean).join("\n");
  return `<span class="dr-tipp ${esc(t.urteil)}" title="${esc(warum)}">${DR_URTEIL[t.urteil] || ""}${t.aus && !t.agent ? " *" : ""}</span>`;
}
function drZeile(p, ph) {
  const ab = kalVorbestellung(p, dr.region), vb = ph && ph.phase === "vorbestellung";
  const h = drBeste(p, false), v = drBeste(p, true), d = ph ? ph.datum : drRaus(p), offen = dr.offen.has(p.slug);
  const zelle = (b, name) => (b ? `<span class="dr-c ${drStufe(b)}"><small>${esc(name)}</small>${drChance(b)}</span>` : `<span class="dr-c leer">–</span>`);
  return `<details class="dr-prod" data-slug="${esc(p.slug)}" ${offen ? "open" : ""}>
    <summary><span class="dr-tag" title="${vb ? "Start der Vorbestellung" : "Release"}">${d.length >= 10 ? `${d.slice(8, 10)}.${d.slice(5, 7)}.` : ""}</span>
      <span class="dr-name">${esc(drName(p))}${p.topps_name ? "" : `<span class="chip chip-grau" title="Bei Topps ist (noch) kein Name zu finden – vorläufiger Name aus der Datenbank, wird ersetzt, sobald Topps das Produkt nennt">Name nicht von Topps</span>`}${vb ? `<small class="dr-verkauf kal-vb">🛒 Vorbestellung · Release ${drRaus(p) ? `am ${esc(drDatum(drRaus(p)))}` : "noch nicht bekannt"}</small>` : ab && ab < drRaus(p) ? `<small class="dr-verkauf">📅 Release · Vorbestellung ${drRaus(p) > kalIso(new Date()) ? (ab <= kalIso(new Date()) ? "seit" : "ab") : "war ab"} ${esc(drDatum(ab))}</small>` : ""}${drZuerst(p) && !vb ? `<small class="dr-verkauf">📦 zuerst ${esc(drZuerst(p).boxen.join(", "))} · Topps-Kalender: ${esc(drDatum(p.release))}</small>` : ""}${p.verkauf ? `<small class="dr-verkauf">🛒 ${esc(p.verkauf)}</small>` : ""}</span>
      ${h || v ? zelle(h, h ? drKurzBox(p, h) : "") + zelle(v, v ? drKurzBox(p, v) : "") : `<span class="dr-c leer dr-ohneodds">noch keine Odds</span>`}
      <span class="dr-tippzelle">${drTipp(p)}</span></summary>
    <div class="dr-p-body">${offen ? drInhalt(p) : ""}</div></details>`;
}
function drDatumZeigen() {
  const ziel = $("#drDatum");
  if (!dr.daten.produkte.length) { ziel.innerHTML = `<div class="dr-leer">Noch keine Daten – oben auf „Aktualisieren“ klicken.</div>`; return; }
  const prods = drFilter().sort((a, b) => drRaus(b).localeCompare(drRaus(a)) || drName(a).localeCompare(drName(b)));
  const kal = drKalender(prods);
  if (!prods.length) { ziel.innerHTML = kal + `<div class="dr-leer">Nichts gefunden.</div>`; return; }
  const monate = new Map();
  const zeilen = prods.flatMap((p) => drPhasen(p).map((ph) => ({ p, ph }))).sort((a, b) => (b.ph.datum || "").localeCompare(a.ph.datum || "") || drName(a.p).localeCompare(drName(b.p)));
  for (const z of zeilen) {
    const m = (z.ph.datum || "").slice(0, 7);
    if (!monate.has(m)) monate.set(m, []);
    monate.get(m).push(z);
  }
  ziel.innerHTML = kal + `<h2 class="dr-alle">Alle Produkte</h2><div class="dr-spalten"><span></span><span>${prods.length} Produkte</span><span>Hobby</span><span>Value / Mega</span><span>Empfehlung</span></div>` +
    [...monate].map(([m, xs]) => `<section class="dr-monat"><h3>${m.length === 7 ? new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString("de-DE", { month: "long", year: "numeric" }) : "Ohne Datum"}</h3>
      ${xs.map((z) => drZeile(z.p, z.ph)).join("")}</section>`).join("");
}

// ---------- Release-Kalender oben (kalender.js, Aufmachung wie bei Topps); Klick auf ein Produkt klappt es wie unten auf ----------
function drKalender(prods) {
  const sichtbar = new Set(prods.map((p) => p.slug)), je = new Map(dr.daten.produkte.map((p) => [p.slug, p]));
  const ohneFilter = !dr.suche && !dr.art && (!dr.sport || dr.sport === "-");
  const termine = ((drUS() ? dr.daten.kalender_us : dr.daten.kalender) || []).filter((t) => (t.slug ? sichtbar.has(t.slug)
    : ohneFilter && !(dr.sport === "-" && /baseball|wwe|wrestl|aew/i.test(t.name))));
  return kalHtml(termine, {
    klasse: () => "dr-prod kal-prod",
    name: (t) => (je.get(t.slug) ? drName(je.get(t.slug)) : t.name),
    verdacht: (t) => { const p = je.get(t.slug); return p && kalNeuesProdukt(t, [...(p.releases || []).map((r) => r.datum), p.release]); },
    zusatz: (t) => { const p = je.get(t.slug); return p && p.verkauf ? `<small class="dr-verkauf">🛒 ${esc(p.verkauf)}</small>` : ""; },
  });
}

// ---------- Produkt aufgeklappt: Tipp, Boxen, Links – der Rest steckt hinter „Mehr“ ----------
function drSerienKey(p) { return `${p.sport}|${p.familie}|${p.serie}`.toLowerCase(); }
function drJahrgaenge(p) {
  const andere = dr.daten.produkte.filter((x) => x.slug !== p.slug && drSerienKey(x) === drSerienKey(p))
    .sort((a, b) => (b.saison || b.jahr).localeCompare(a.saison || a.jahr));
  if (!andere.length) return "";
  return `<div class="dr-jg"><span class="dr-label">Andere Jahrgänge</span>${andere.map((x) => {
    const v = drBeste(x, true) || drBeste(x, false);
    return `<button class="dr-jg-knopf" data-slug="${esc(x.slug)}" title="${esc(drName(x))}"><b>${esc(x.saison || x.jahr)}</b>${v ? ` ${esc(drKurzBox(x, v))} ${drChance(v)}` : " keine Odds"}</button>`;
  }).join("")}</div>`;
}
function drBoxZeile(p, b) {
  const name = drBoxName(p, b).replace(/\b(value\s+)?blasters?(\s+box)?\b/i, "Value Box").replace(/Value Box\s+Box/i, "Value Box");
  const inhalt = [b.packs ? `${b.packs} Packs × ${b.karten_pro_pack || "?"} Karten` : "", ...(b.inhalt || [])].filter(Boolean);
  const kurz = inhalt.filter((z) => !z.startsWith("Topps:"));  // ganzer Topps-Text nur beim Drüberfahren
  const preis = drUS() ? (b.topps_preis_us || {}).preis : b.topps_preis ? b.topps_preis.preis : b.uvp_eur;
  const vgl = (b.vergleiche || []).map((v) => `${v.quelle}: ${drProzent(v.auto_chance)}`);
  const uneinig = (b.vergleiche || []).some((v) => b.odds && !b.garantiert_autos && Math.abs(v.auto_chance - b.auto_chance) > 0.1);
  const proAuto = b.eur_pro_auto ?? (b.garantiert_autos && preis ? preis / b.garantiert_autos : null);
  return `<tr>
    <td><b>${esc(name)}</b>${kalBoxTermin(kalVorbestellung(p, dr.region), (b.termine || {})[dr.region] || Object.values(b.termine || {})[0] || p.release || drRaus(p))}${inhalt.length ? `<div class="dr-inhalt" title="${esc(inhalt.join("\n"))}">${esc(kurz.slice(0, 2).join(" · ") || "Inhalt")}${inhalt.length > 2 ? " …" : ""}</div>` : ""}</td>
    <td class="dr-auto ${drStufe(b)}" title="${esc(vgl.join("\n"))}">${drChance(b) || `<span class="dr-dim">–</span>`}${uneinig || b.warnung ? ` <span title="${esc([b.warnung, ...vgl].filter(Boolean).join("\n"))}">⚠</span>` : ""}
      ${b.odds && !b.garantiert_autos && b.boxen_pro_auto ? `<small>${drJede(b.boxen_pro_auto)}</small>` : ""}</td>
    <td>${b.odds && b.bis25_chance != null ? drProzent(b.bis25_chance) : "–"}</td>
    <td>${preis ? drGeld(preis) : "–"}</td><td>${proAuto ? drGeld(proAuto) : "–"}</td></tr>`;
}
function drInhalt(p) {
  const nz = p.notiz || {}, t = p.tipp;
  const link = (u, n) => (u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${n} ↗</a>` : "");
  const links = [link(drUS() ? drUSAdresse(p.topps_seite) : p.topps_seite, "Topps-Seite"), link(p.checkliste, "Checkliste"), link((p.quellen || []).includes("collectosk") && p.url, "collectosk"), link(p.odds_pdf || p.url_topps, "Odds")].filter(Boolean).join("");
  const boxNotizen = p.boxen.map((b) => drBoxName(p, b)).map((n) => {
    const x = (nz.boxen || {})[n] || {};
    return `<div class="dr-bn"><span>${esc(n)}</span>${drSterne(p.slug, n, x.sterne)}<input class="dr-notiz" aria-label="Notiz zur Box" data-slug="${esc(p.slug)}" data-box="${esc(n)}" value="${esc(x.notiz || "")}" placeholder="Notiz …"></div>`;
  }).join("");
  const quellen = (p.quellen || []).map((q) => link(q === "checklistinsider" ? p.url_ci : q === "Topps" ? p.url_topps : p.url, esc(q)) || esc(q)).join(" · ");
  const exkl = p.boxen.filter((b) => (b.exklusiv || []).length).map((b) => `<div class="small"><b>${esc(drKurzBox(p, b))} exklusiv:</b> ${esc(b.exklusiv.join(", "))}</div>`).join("");
  return `${t ? `<p class="dr-tipptext"><span class="dr-tipp ${esc(t.urteil)}">${DR_URTEIL[t.urteil] || ""}</span> ${t.agent && t.text ? esc(t.text)
      : `${esc(drBoxName(p, { name: t.box || "" }).replace(/\b(value\s+)?blasters?(\s+box)?\b/i, "Value Box"))}: ${esc((t.gruende || []).join(" · ") || "kaum Chance auf ein Auto")}${t.aus ? ` (aus dem Jahrgang ${esc(t.aus)} abgeleitet)` : ""}`}</p>` : ""}
    ${p.boxen.length ? `<table class="dr-boxen"><thead><tr><th>Box</th><th>Chance auf Auto</th><th>/25 oder besser</th><th>Preis</th><th>€ pro Auto</th></tr></thead>
      <tbody>${p.boxen.map((b) => drBoxZeile(p, b)).join("")}</tbody></table>` : `<p class="small">Zu den Boxen ist noch nichts bekannt.</p>`}
    ${drJahrgaenge(p)}
    <div class="dr-links">${links}<span class="dr-dim">Verkauf: ${esc(p.verkauf || "nicht bekannt")}</span></div>
    <details class="dr-mehr"><summary>Mehr: Notizen, Drops und Keywords, Ankauf${drErg(p.slug) ? ", deine Ergebnisse" : ""}</summary>
      <div class="dr-p-leiste">${drSterne(p.slug, "", nz.sterne)}
        <input class="dr-notiz dr-notiz-gross" aria-label="Notiz zum Produkt" data-slug="${esc(p.slug)}" data-box="" value="${esc(nz.notiz || "")}" placeholder="Notiz zum Produkt"></div>
      ${boxNotizen}${exkl}
      ${drReleases(p)}
      ${drErgebnisPanel(p)}
      ${drAnkaufListe(p)}
      <p class="dr-quellen">Quellen: ${quellen || "Topps-Seite"}</p></details>`;
}
function drAnkaufListe(p) {
  const es = p.ankauf || [];
  const boxen = [...new Set(p.boxen.map((b) => drKurzBox(p, b)))];
  return `<details class="dr-ak"><summary>🛒 Ankauf-Einträge (${es.length})</summary>
    ${es.length ? `<div class="dr-ak-liste">${es.map((e) => `<div class="dr-ak-z ${e.erledigt ? "erledigt" : ""}">
      <span>${esc(e.box || "–")}</span><span>${e.art === "abgelehnt" ? "🚫 nicht gesucht" : e.preis_eur ? `<b>${drEuro(e.preis_eur)}</b>` : "gesucht"}${e.text ? " · " + esc(e.text) : ""}</span>
      <span class="small">${esc(e.quelle || "")}</span><button class="mini dr-ak-weg" data-id="${esc(e.id)}" title="Löschen">✕</button></div>`).join("")}</div>` : `<p class="small">Noch nichts eingetragen.</p>`}
    <div class="dr-ak-neu" data-slug="${esc(p.slug)}">
      <select class="ak-box" aria-label="Box"><option value="">Box …</option>${boxen.map((n) => `<option>${esc(n)}</option>`).join("")}</select>
      <input type="number" class="ak-preis" aria-label="Preis in Euro" placeholder="Preis €" min="0">
      <input class="ak-text" aria-label="Angebot in Worten" placeholder="z. B. UVP + 10 %">
      <select class="ak-art" aria-label="Art des Angebots"><option value="gesucht">gesucht</option><option value="abgelehnt">nicht gesucht</option></select>
      <button class="mini ak-plus">＋ Eintragen</button></div></details>`;
}
function drReleases(p) {  // tatsächliche Releases laut Cybersole-Kalender
  const rs = p.releases || [];
  if (!rs.length) return "";
  const neu = [...rs].reverse();  // neuester Drop zuerst
  return `<details class="dr-rel-box"><summary>🗓 Released laut Cybersole: ${rs.length}× · Keywords (Monitor-Input)</summary>
    ${neu.map((r) => {
      const reg = r.regionen || [];
      const regText = !reg.length ? "" : reg.length === 1 && reg[0] === "US" ? `<span class="chip chip-rot">🇺🇸 nur USA</span>`
        : `<span class="chip chip-gut" title="${esc(reg.join(", "))}">${reg.includes("DE") ? "🇩🇪 " : ""}${esc(reg.join(" · "))}</span>`;
      return `<div class="dr-drop">
        <div class="dr-drop-kopf"><b>${esc(drDatum(r.datum))}</b>${r.zeit ? `<span class="small">${esc(r.zeit)}</span>` : ""}
          ${r.box ? `<span class="chip chip-grau">${esc(r.box)}</span>` : ""}${regText}<span class="small dr-drop-name">${esc(r.name)}</span></div>
        ${(r.inputs || []).map((i) => `<div class="dr-kw ${i.nur_us ? "us" : ""}">
          <span class="dr-kw-var">${esc(i.variante)}${i.case ? ` <span class="chip chip-rot" title="Sealed Case – gibt es normalerweise nur in den USA">Case · USA</span>` : ""}</span>
          <code>${esc(i.keywords)}</code><button class="mini dr-kw-kopie" data-kw="${esc(i.keywords)}" title="Keywords kopieren">📋</button></div>`).join("")}
        ${(r.hinweise || []).length ? `<div class="dr-hinweis">ℹ ${(r.hinweise || []).map(esc).join("<br>")}</div>` : ""}
      </div>`;
    }).join("")}</details>`;
}
// ---------- Meine Ergebnisse (aus dem Lager) ----------
const drErg = (slug) => ((dr.daten.ergebnisse || {}).je_produkt || {})[slug];
const drVorz = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + drEuro(Math.abs(v || 0));
function drTypName(t) { return { hobby: "Hobby", value: "Value/Blaster", mega: "Mega", jumbo: "Jumbo", breaker: "Breaker Delight",
  hanger: "Hanger", fdi: "FDI", display: "Display", sapphire: "Sapphire Hobby", tin: "Tin" }[t] || t; }
function drErgebnisPanel(p) {
  const e = drErg(p.slug);
  if (!e) return "";
  const k = e.karten || {};
  const stapelNamen = dr.daten.stapel_namen || {};
  const offenGeoeffnet = e.boxen.some((b) => b.geoeffnet) && !e.stapel.length;
  return `<div class="dr-erg">
    <div class="dr-erg-kopf"><b>📊 Deine Ergebnisse</b>
      <span class="dr-erg-bilanz ${e.bilanz >= 0 ? "plus" : "minus"}" title="Erlös + Wert der Karten im Lager + noch versiegelte Boxen (Einkaufspreis) − Einkauf">Bilanz ${drVorz(e.bilanz)}</span>
      <span class="small dr-dim" title="Nur tatsächlich verkaufte Boxen und Karten minus Einkauf">realisiert ${drVorz(e.realisiert)}</span></div>
    <div class="dr-erg-boxen">${e.boxen.map((b) => `<div class="dr-erg-box">
      <b>${esc(drTypName(b.typ))}</b>
      <span>${b.gekauft} gekauft · ${drEuro(b.einkauf)}</span>
      ${b.geoeffnet ? `<span>📦 ${b.geoeffnet} geöffnet</span>` : ""}
      ${b.verkauft ? `<span>💶 ${b.verkauft} verkauft · ${drEuro(b.erloes)}${b.verkauf_an.length ? ` <small>an ${esc(b.verkauf_an.join(", "))}</small>` : ""}</span>` : ""}
      ${b.im_lager ? `<span class="dr-dim">${b.im_lager} noch versiegelt</span>` : ""}
      <button class="mini dr-zuord" data-id="${b.artikel_id}" data-name="${esc(b.name)}" title="Lager-Box: ${esc(b.name)} – Zuordnung ändern">${b.zugeordnet === "fest" ? "✎ zugeordnet" : "✎ automatisch zugeordnet"}</button>
    </div>`).join("")}</div>
    ${k.karten ? `<div class="dr-erg-karten">🃏 <b>${k.karten} Karten</b> aus den geöffneten Boxen ·
      <b>${k.autos} ${k.autos === 1 ? "Auto" : "Autos"}</b>${e.autos_erwartet != null ? ` <span class="dr-dim">(erwartet ${String(e.autos_erwartet).replace(".", ",")})</span>` : ""} ·
      ${k.nummeriert} nummerierte · Wert im Lager ${drEuro(k.wert_lager)}${k.verkauft ? ` · ${k.verkauft} verkauft für ${drEuro(k.erloes)}` : ""}
      <span class="small dr-dim">Stapel: ${e.stapel.map((s) => esc(stapelNamen[s] || s)).join(", ")}</span></div>`
      : offenGeoeffnet ? `<div class="dr-erg-hinweis">Tipp: Im Lager bei „📦 Geöffnet“ den Kartenstapel wählen, dann siehst du hier die gezogenen Karten und Autos.</div>` : ""}
  </div>`;
}
function drMeineZeigen() {
  const erg = dr.daten.ergebnisse || {};
  const je = erg.je_produkt || {};
  const prods = dr.daten.produkte.filter((p) => je[p.slug]);
  const summe = (f) => prods.reduce((a, p) => a + (je[p.slug][f] || 0), 0);
  const stapelNamen = dr.daten.stapel_namen || {};
  $("#drMeine").innerHTML = `
    <div class="dr-meine-kpi">
      <div><span>Ausgegeben</span><b>${drEuro(summe("einkauf"))}</b></div>
      <div><span>Erlös (verkauft)</span><b>${drEuro(summe("erloes_boxen") + prods.reduce((a, p) => a + (je[p.slug].karten.erloes || 0), 0))}</b></div>
      <div><span>Karten im Lager (Wert)</span><b>${drEuro(prods.reduce((a, p) => a + (je[p.slug].karten.wert_lager || 0), 0))}</b></div>
      <div><span>Bilanz</span><b class="${summe("bilanz") >= 0 ? "plus" : "minus"}">${drVorz(summe("bilanz"))}</b></div>
    </div>
    <p class="small dr-dim">Aus dem Lager: gekaufte Boxen, „📦 Geöffnet“ (mit Kartenstapel) und „💶 Verkauft“. Karten-Verkäufe kommen von eBay oder per „Verkauft“ im Lager.
      Bilanz = Erlöse + Wert der Karten im Lager + noch versiegelte Boxen zum Einkaufspreis − Einkauf.</p>
    ${(erg.offen || []).length ? `<div class="dr-erg-hinweis">⚠ Diese Lager-Boxen konnte ich keinem Produkt zuordnen: ${erg.offen.map((o) => `<button class="mini dr-zuord" data-id="${o.id}" data-name="${esc(o.name)}">${esc(o.name)} – zuordnen</button>`).join(" ")}</div>` : ""}
    ${(erg.stapel_ohne_box || []).length ? `<div class="dr-erg-hinweis">ℹ Diese Kartenstapel sind noch keiner geöffneten Box zugeordnet: <b>${erg.stapel_ohne_box.map((s) => esc(stapelNamen[s] || s)).join(", ")}</b>.
      Im Lager die Boxen anlegen und bei „📦 Geöffnet“ den Stapel wählen – dann zählen die Karten hier mit.</div>` : ""}
    ${prods.length ? prods.map((p) => `<div class="dr-meine-prod"><button class="dr-h-prod" data-slug="${esc(p.slug)}" data-jahr="${esc(p.jahr)}" data-fam="${esc(p.familie)}">${esc(p.familie)} ${esc(p.serie)} <span>${esc(p.saison || p.jahr)}</span></button>${drErgebnisPanel(p)}</div>`).join("")
      : `<div class="dr-leer">Noch keine Boxen aus dem Lager zugeordnet.</div>`}`;
}

// ---------- Ansicht „Value/Mega-Check“ ----------
async function drHandelZeigen() {
  if (!dr.handel) { $("#drHandel").innerHTML = `<div class="dr-leer">Lade …</div>`;
    try { dr.handel = await api("GET", "api/drops/handel"); } catch (e) { $("#drHandel").innerHTML = `<div class="dr-leer">⚠ Konnte nicht geladen werden (${esc(e.message)}). Bitte die Ansicht noch einmal öffnen.</div>`; return; }
  }
  const erlaubt = new Set(drFilter().map((p) => p.slug));
  let zs = dr.handel.filter((z) => erlaubt.has(z.slug)
    && (!dr.nurSignal || z.signal !== "grau"));
  const wert = (z, k) => {
    if (k === "produkt") return `${z.familie} ${z.serie} ${z.jahr}`;
    if (k === "auto") return z.garantiert_autos ? 1 + z.garantiert_autos : (z.auto_chance ?? -1);
    if (k === "eur") return z.eur_pro_auto ?? 1e9;
    if (k === "ankauf") return (z.ankauf_aufschlag ?? -1) + z.ankauf_server * 0.01;
    if (k === "vorjahr") return z.vorjahr ? (z.vorjahr.treffer ?? -1) : -2;
    return z[k] ?? -1;
  };
  const auf = ["eur", "produkt"].includes(dr.sort) ? 1 : -1;
  zs = zs.slice().sort((a, b) => { const x = wert(a, dr.sort), y = wert(b, dr.sort); return (typeof x === "string" ? x.localeCompare(y) : x - y) * (dr.ab ? auf : -auf); });
  const th = (k, l, t) => `<th data-sort="${k}" tabindex="0" aria-sort="${dr.sort === k ? (dr.ab ? "descending" : "ascending") : "none"}" title="${esc(t || "Sortieren")}" class="${dr.sort === k ? "an" : ""}">${l}${dr.sort === k ? (dr.ab ? " ▾" : " ▴") : ""}</th>`;
  const ag = dr.daten.agent || {};
  $("#drHandel").innerHTML = `${ag.fazit ? `<div class="dr-agent"><b>Einschätzung des Drops-Agenten</b> <span class="dr-dim">${drDatum(ag.stand)}</span><p>${esc(ag.fazit)}</p></div>` : ""}
    <div class="dr-h-kopf">
      <div class="small">Treffer = Chance je Box auf ein Auto oder eine Karte /25 und besser.</div>
      <label class="dr-schalter"><input type="checkbox" id="drNurSignal" ${dr.nurSignal ? "checked" : ""}> nur Boxen, die sich lohnen können</label>
    </div>
    <div class="dr-tab-wrap"><table class="dr-h">
      <thead><tr>${th("produkt", "Produkt")}${th("punkte", "Treffer")}${th("auto", "Auto")}${th("eur", "€ pro Auto", "Preis geteilt durch erwartete Autos pro Box")}${th("vorjahr", "Vorjahr")}${th("ankauf", "Ankauf")}</tr></thead>
      <tbody>${zs.map((z) => { const p = dr.daten.produkte.find((x) => x.slug === z.slug); return `<tr title="${esc((z.gruende || []).join("\n"))}">
        <td><button class="dr-h-prod" data-slug="${esc(z.slug)}">${esc(drName(p))}</button>
          <div class="dr-h-box">${esc(drBoxName(p, { name: z.box }).replace(/\b(value\s+)?blasters?(\s+box)?\b/i, "Value Box").replace(/Value Box\s+Box/i, "Value Box"))}${z.uvp_eur ? ` · ${drEuro(z.uvp_eur)}` : ""}${z.unsicher || z.warnung ? ` <span title="${esc(z.warnung || "Odds unglaubwürdig oder Quellen uneinig – nicht empfohlen")}">⚠ Daten unsicher</span>` : ""}</div></td>
        <td><b class="dr-wert ${z.signal === "gruen" ? "gut" : z.signal === "gelb" ? "mittel" : ""}">${drProzent(z.treffer)}</b></td>
        <td>${z.garantiert_autos ? `${z.garantiert_autos} garantiert` : drProzent(z.auto_chance)}</td>
        <td>${drEuro(z.eur_pro_auto)}</td>
        <td>${z.vorjahr && z.vorjahr.treffer != null ? `${drProzent(z.vorjahr.treffer)}` : `<span class="dr-dim">–</span>`}</td>
        <td>${z.ankauf_server ? `gesucht${z.ankauf_aufschlag != null ? ` (+${z.ankauf_aufschlag} %)` : ""}` : z.abgelehnt ? "nicht gesucht" : `<span class="dr-dim">–</span>`}</td>
      </tr>`; }).join("") || `<tr><td colspan="6" class="dr-leer">Nichts gefunden.</td></tr>`}</tbody></table></div>`;
}

// ---------- Empfehlung: Topps-Übersichtsseite -> welche Box kaufen (mit Vorjahren) ----------
function drEmpfHtml(r) {
  const zu = `<button class="dr-empf-zu" data-empf-zu title="Schließen">✕</button>`;
  if (!r.gefunden) return `${zu}<div class="dr-leer">${esc(r.fazit)}</div>`;
  const farbe = { "sehr gut": "gut", "gut": "gut", "mittel": "mittel", "schwach": "grau", "keine Daten": "grau" };
  const name = (s) => s.replace(/\b(value\s+)?blasters?(\s+box)?\b/i, "Value Box").replace(/Value Box\s+Box/i, "Value Box");
  const vj = (v) => v.map((x) => `<span class="small">${esc(x.jahr)}: <b>${x.treffer != null ? drProzent(x.treffer) : "–"}</b>${x.auto_chance != null ? ` <span class="dr-dim">(Auto ${drProzent(x.auto_chance)})</span>` : ""}</span>`).join("<br>");
  return `${zu}
    <div class="dr-empf-kopf"><b>${esc(r.titel)}</b> <span class="small dr-dim">${esc(r.jahr || "")} · ${esc(r.sport || "")}</span>
      <a href="#" class="small" data-empf-slug="${esc(r.slug)}">→ in der Übersicht</a></div>
    ${r.prognose ? `<div class="dr-empf-hinweis">⚠ Der neue Jahrgang ist noch nicht in der Datenbank – abgeleitet aus dem letzten bekannten Jahrgang.</div>` : ""}
    <div class="dr-empf-fazit">${esc(name(r.fazit))}</div>
    <div class="small dr-dim">Hit-Chance = Chance je Box auf ein Auto oder eine Karte /25 und besser. Jahrgänge der Serie: ${r.jahrgaenge.map((j) => `${esc(j.jahr)}${j.odds ? "" : " (ohne Odds)"}`).join(" · ")}</div>
    <div class="dr-tab-wrap"><table class="dr-h"><thead><tr><th>Box</th><th>Hit-Chance</th><th>Auto</th><th>/25 o. besser</th><th>Preis</th><th>Vorjahre (Hit-Chance)</th><th>Details</th></tr></thead><tbody>
    ${r.boxen.map((b) => `<tr>
      <td><b>${esc(name(b.box))}</b></td>
      <td><b class="dr-wert">${b.treffer_basis != null ? drProzent(b.treffer_basis) : "–"}</b> <span class="chip chip-${farbe[b.urteil] || "grau"}">${esc(b.urteil)}</span>
        ${b.aus_vorjahr ? `<div class="small dr-dim">aus Vorjahr abgeleitet</div>` : ""}
        ${b.trend ? `<div class="small ${b.trend.prozent >= 10 ? "dr-gruen" : b.trend.prozent <= -10 ? "dr-rot" : "dr-dim"}">${b.trend.prozent > 0 ? "+" : ""}${b.trend.prozent} % ggü. ${esc(b.trend.jahr)}</div>` : ""}</td>
      <td>${b.garantiert_autos ? `✅ ${b.garantiert_autos} garantiert` : b.auto_chance != null ? drProzent(b.auto_chance) : "–"}</td>
      <td>${b.bis25_chance != null ? drProzent(b.bis25_chance) : "–"}</td>
      <td>${drEuro(b.preis)}</td>
      <td>${b.verlauf.length ? vj(b.verlauf) : `<span class="dr-dim">–</span>`}</td>
      <td class="small">${b.gruende.map(esc).join(" · ")}</td></tr>`).join("") || `<tr><td colspan="7" class="dr-leer">Keine Value-/Mega-Boxen bekannt.</td></tr>`}
    </tbody></table></div>`;
}

// ---------- Ereignisse ----------
(() => {
  const zuProdukt = (slug) => {
    const p = dr.daten.produkte.find((x) => x.slug === slug);
    if (!p) return;
    dr.offen.add(slug);
    dr.ansicht = "datum"; drMerken("dropsAnsicht2", "datum");
    if (!drFilter().includes(p)) { dr.suche = dr.sport = dr.art = ""; $("#drSuche").value = ""; drMerken("dropsSport", ""); drMerken("dropsArt", ""); }
    drRender();
    const el = document.querySelector(`.dr-prod:not(.kal-prod)[data-slug="${CSS.escape(slug)}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  $$(".dr-seg button[data-ansicht]").forEach((b) => b.addEventListener("click", () => { dr.ansicht = b.dataset.ansicht; drMerken("dropsAnsicht2", dr.ansicht); drRender(); }));
  // Europa/USA: Preise, Topps-Links und Kalender des gewählten Shops (gemerkt für beide Seiten)
  const regionZeigen = () => $$(".dr-region button").forEach((b) => b.classList.toggle("an", b.dataset.region === dr.region));
  $$(".dr-region button").forEach((b) => b.addEventListener("click", () => { dr.region = b.dataset.region; drMerken("paRegion", dr.region); regionZeigen(); drRender(); }));
  regionZeigen();
  $("#drSuche").addEventListener("input", (e) => { dr.suche = e.target.value; drRender(); });
  $("#drSport").addEventListener("change", (e) => { dr.sport = e.target.value; drMerken("dropsSport", dr.sport); drRender(); });
  $("#drArt").addEventListener("change", (e) => { dr.art = e.target.value; drMerken("dropsArt", dr.art); drRender(); });
  const aktualisieren = guard(async () => {
    if (!confirm("Gründlich aktualisieren: alle Produkte aller 3 Quellen neu laden (ca. 15–20 Minuten, läuft im Hintergrund)?")) return;
    await api("POST", "api/drops/aktualisieren", { alles: true });
    toast("Aktualisierung läuft im Hintergrund – du kannst weiterarbeiten.");
    await dropsLaden();
  });
  const empfehlen = guard(async () => {
    const eingabe = $("#drEmpfEingabe").value.trim();
    if (!eingabe) return;
    const box = $("#drEmpf");
    box.hidden = false; box.innerHTML = `<div class="dr-leer">Bewerte …</div>`;
    try { box.innerHTML = drEmpfHtml(await api("POST", "api/drops/empfehlung", { eingabe })); }
    catch (e) { box.innerHTML = `<div class="dr-leer">⚠ Keine Bewertung möglich (${esc(e.message)}).</div>`; }
  });
  $("#drEmpfOk").addEventListener("click", empfehlen);
  $("#drEmpfEingabe").addEventListener("keydown", (e) => { if (e.key === "Enter") empfehlen(); });
  $("#drEmpf").addEventListener("click", (e) => {
    if (e.target.closest("[data-empf-zu]")) { $("#drEmpf").hidden = true; return; }
    const z = e.target.closest("[data-empf-slug]");
    if (z) { e.preventDefault(); const p = dr.daten.produkte.find((x) => x.slug === z.dataset.empfSlug); if (p) zuProdukt(p.slug); }
  });
  $("#drAlles").addEventListener("click", aktualisieren);
  $("#drToppsSeite").addEventListener("click", () => $("#drToppsDatei").click());
  $("#drToppsDatei").addEventListener("change", guard(async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const fd = new FormData(); fd.append("datei", f);
    const r = await api("POST", "api/drops/topps-seite", fd, true);
    e.target.value = "";
    toast(`${r.links} Odds-PDFs auf der Seite, davon ${r.neu} neu – werden jetzt geladen.`);
    await dropsLaden();
  }));
  // Gleichnamige Produkte bekommen ihre Kennung dazu, sonst wäre nur das erste wählbar
  const zuordName = (p) => {
    const name = (x) => `${x.saison || x.jahr} ${x.familie} ${x.serie}`;
    return dr.daten.produkte.filter((x) => name(x) === name(p)).length > 1 ? `${name(p)} [${p.slug}]` : name(p);
  };
  const zuordSpeichern = (auto) => guard(async () => {
    const dlg = $("#drZuordDialog");
    let slug = "";
    if (!auto) {
      const wert = $("#drZuordEingabe").value.trim();
      const p = dr.daten.produkte.find((x) => zuordName(x) === wert);
      if (!p) { toast("Bitte ein Produkt aus der Liste wählen.", true); return; }
      slug = p.slug;
    }
    await api("POST", "api/drops/zuordnung", { artikel_id: parseInt(dlg.dataset.id, 10), slug });
    dlg.close();
    toast(auto ? "Wieder automatisch zugeordnet." : "Zuordnung gespeichert.");
    await dropsLaden();
  })();
  $("#drZuordOk").addEventListener("click", () => zuordSpeichern(false));
  $("#drZuordAuto").addEventListener("click", () => zuordSpeichern(true));
  $("#drZuordAbbrechen").addEventListener("click", () => $("#drZuordDialog").close());
  const inhalt = $("#view-drops");
  kalBinden($("#drDatum"));  // Datumsstreifen, Blättern, Countdown des Release-Kalenders
  // Sterne und Tabellenköpfe auch mit Enter oder Leertaste bedienen; danach bleibt die Auswahl an derselben Stelle
  inhalt.addEventListener("keydown", (e) => {
    if ((e.key !== "Enter" && e.key !== " ") || !e.target.matches(".dr-sterne i, .dr-h th[data-sort]")) return;
    e.preventDefault();
    const el = e.target, stern = el.parentElement, sel = el.matches("th") ? `.dr-h th[data-sort="${el.dataset.sort}"]`
      : `.dr-sterne[data-slug="${CSS.escape(stern.dataset.slug)}"][data-box="${CSS.escape(stern.dataset.box)}"] i[data-s="${el.dataset.s}"]`;
    const warten = new MutationObserver(() => { if (el.isConnected) return; const neu = inhalt.querySelector(sel); if (neu) { neu.focus({ preventScroll: true }); warten.disconnect(); } });
    warten.observe(inhalt, { childList: true, subtree: true });
    setTimeout(() => warten.disconnect(), 8000);
    el.click();
  });
  inhalt.addEventListener("click", guard(async (e) => {
    const t = e.target;
    const sprung = t.closest(".dr-jg-knopf, .dr-h-prod");
    if (sprung) { zuProdukt(sprung.dataset.slug); return; }
    const th = t.closest(".dr-h th[data-sort]");
    if (th) { if (dr.sort === th.dataset.sort) dr.ab = !dr.ab; else { dr.sort = th.dataset.sort; dr.ab = true; } await drHandelZeigen(); return; }
    if (t.id === "drNurSignal") { dr.nurSignal = t.checked; await drHandelZeigen(); return; }
    const stern = t.closest(".dr-sterne i");
    if (stern) {
      const box = stern.parentElement;
      const alt = box.querySelectorAll("i.an").length, neu = parseInt(stern.dataset.s, 10);
      await api("POST", "api/drops/notiz", { slug: box.dataset.slug, box: box.dataset.box, sterne: neu === alt ? 0 : neu });
      dr.offen.add(box.dataset.slug);
      await dropsLaden();
      return;
    }
    const zuord = t.closest(".dr-zuord");
    if (zuord) {
      const dl = $("#drZuordListe");
      if (!dl.options.length) {
        dl.innerHTML = dr.daten.produkte.map((p) => `<option value="${esc(zuordName(p))}">`).join("");
      }
      $("#drZuordName").textContent = zuord.dataset.name;
      $("#drZuordEingabe").value = "";
      $("#drZuordDialog").dataset.id = zuord.dataset.id;
      $("#drZuordDialog").showModal();
      return;
    }
    const kopie = t.closest(".dr-kw-kopie");
    if (kopie) {
      try { await navigator.clipboard.writeText(kopie.dataset.kw); toast("Keywords kopiert"); }
      catch { prompt("Keywords:", kopie.dataset.kw); }
      return;
    }
    const weg = t.closest(".dr-ak-weg");
    if (weg) { if (!confirm("Diesen Ankauf-Eintrag löschen?")) return; await api("DELETE", `api/drops/ankauf/${encodeURIComponent(weg.dataset.id)}`); await dropsLaden(); return; }
    const plus = t.closest(".ak-plus");
    if (plus) {
      const f = plus.closest(".dr-ak-neu");
      const preis = f.querySelector(".ak-preis").value, text = f.querySelector(".ak-text").value.trim();
      if (!preis && !text) { toast("Bitte Preis oder Text eintragen.", true); return; }
      await api("POST", "api/drops/ankauf", { slug: f.dataset.slug, box: f.querySelector(".ak-box").value, preis_eur: preis || null, text, art: f.querySelector(".ak-art").value });
      dr.offen.add(f.dataset.slug);
      toast("Ankauf eingetragen.");
      await dropsLaden();
    }
  }));
  inhalt.addEventListener("change", guard(async (e) => {
    const el = e.target.closest(".dr-notiz");
    if (!el) return;
    await api("POST", "api/drops/notiz", { slug: el.dataset.slug, box: el.dataset.box, notiz: el.value });
    toast("Notiz gespeichert.");
    const p = dr.daten.produkte.find((x) => x.slug === el.dataset.slug);
    if (p) {
      p.notiz = p.notiz || {};
      if (el.dataset.box) (p.notiz.boxen = p.notiz.boxen || {})[el.dataset.box] = { ...(p.notiz.boxen[el.dataset.box] || {}), notiz: el.value };
      else p.notiz.notiz = el.value;
    }
  }));
  inhalt.addEventListener("toggle", (e) => {
    const d = e.target;
    if (!d.classList) return;
    if (!d.classList.contains("dr-prod")) return;
    if (d.classList.contains("kal-prod")) {  // Eintrag im Kalender: gleicher Inhalt wie unten, ohne den Merker für die Liste
      const kb = d.querySelector(".kal-body");
      if (d.open && !kb.innerHTML) kb.innerHTML = drInhalt(dr.daten.produkte.find((x) => x.slug === d.dataset.slug));
      return;
    }
    if (!d.open) { dr.offen.delete(d.dataset.slug); return; }
    dr.offen.add(d.dataset.slug);
    const body = d.querySelector(".dr-p-body");
    if (!body.innerHTML) body.innerHTML = drInhalt(dr.daten.produkte.find((x) => x.slug === d.dataset.slug));  // erst beim Aufklappen
  }, true);
})();
