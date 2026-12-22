"use strict";
// Link-Generator: Datenbank aller Topps-Drops (Cybersole) mit Keywords je Box + echten Topps-Links.
// Ansicht nach Serie oder nach Jahr (alles aufklappbar), Links eintragen/prüfen, Datenbank zusammenführen (Auswertung),
// Link-Vorschläge für neue Produkte.
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const datum = (s) => { if (!s) return ""; const [y, m, d] = s.slice(0, 10).split("-"); return d ? `${d}.${m}.${y}` : y; };
const PRODUKT = "_produkt";
const lg = { region: "eu", ohneBaseball: false, daten: null, offen: new Set(), ansicht: "serie", bereich: "vergangen", alleProdukte: [] };
try {
  lg.ansicht = localStorage.getItem("lgAnsicht") || "serie";
  lg.region = localStorage.getItem("paRegion") || localStorage.getItem("lgRegion") || "eu";  // gemeinsam mit der Drops-Seite
  lg.bereich = localStorage.getItem("lgBereich") || "vergangen";
  lg.offen = new Set(JSON.parse(localStorage.getItem("lgOffen") || "[]"));
} catch { /* egal */ }
const merken = () => { try { localStorage.setItem("lgAnsicht", lg.ansicht); localStorage.setItem("lgRegion", lg.region); localStorage.setItem("paRegion", lg.region); localStorage.setItem("lgBereich", lg.bereich); localStorage.setItem("lgOffen", JSON.stringify([...lg.offen])); } catch { /* egal */ } };

function toast(t, fehler) {
  const el = $("#lgToast");
  el.textContent = t;
  el.classList.add("an");
  clearTimeout(lg.tt);
  lg.tt = setTimeout(() => el.classList.remove("an"), fehler ? 7000 : 1600);
}
async function post(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.detail || `Fehler ${r.status}`);
  return d;
}

// ---------- Zustand je Produkt ----------
const kaufLinks = (p) => p.varianten.filter((v) => ((p.links || {})[v.variante] || {}).kaufseite).length;
// Noch offen: schon erschienen, kein Link und weder ✓ noch ✗ gesetzt (art: "seite" = Übersichtsseite, "kauf" = mindestens eine Kaufseite)
function fehlt(p, art) {
  const leer = (v, f) => { const e = (p.links || {})[v] || {}; return !e[f] && !e.abgeleitet && !e.status && !erscheintNoch(p); };
  return art === "seite" ? leer(PRODUKT, "produktseite") : p.varianten.some((v) => leer(v.variante, "kaufseite"));
}
const zuPruefen = (p) => Object.values(p.links || {}).reduce((n, e) => n
  + (e.kaufseite && e.kaufseite_geprueft === false ? 1 : 0) + (e.produktseite && e.produktseite_geprueft === false ? 1 : 0), 0);

// Europa und USA getrennt: Produkt so, wie es in der gewählten Region aussieht. Sealed Cases gibt es nur in den USA.
const istUS = (url) => /^https?:\/\/(www\.)?topps\.com\//.test(url || "");
// Gibt es das Produkt in dieser Region? (HQ: regionen; frisch eingetragene Links zählen sofort.) Unbekannt = in beiden zeigen, damit nichts verschwindet
function gibtsIn(p, region = lg.region) {
  const r = p.regionen || [];
  if (!r.length || r.includes(region)) return true;
  return Object.values(p.links || {}).some((e) => e && ["produktseite", "produktseite_us", "kaufseite", "kaufseite_us"].some((f) => e[f] && istUS(e[f]) === (region === "us")));
}
const regionProdukte = () => lg.alleProdukte.filter((p) => gibtsIn(p));
const kalVon = (p) => (lg.region === "us" ? p.kalender_us : p.kalender_eu) || null;  // Termin laut Kalender des gewählten Shops
function sicht(p) {
  const us = lg.region === "us", links = {};
  for (const [v, e] of Object.entries(p.links || {})) {
    const f = v === PRODUKT ? "produktseite" : "kaufseite";
    const eigen = us && e[`${f}_us`], da = eigen || (e[f] && istUS(e[f]) === us ? e[f] : "");
    links[v] = { ...e, [f]: da, [`${f}_geprueft`]: eigen ? e[`${f}_us_geprueft`] : e[`${f}_geprueft`],
      feld: eigen ? `${f}_us` : f, abgeleitet: us && !da && e[f] ? e[f] : "",
      status: us ? e.status_us : e.status };  // ✓/✗ getrennt: Europa „status“, USA „status_us“
  }
  const e = (v) => (p.links || {})[v.variante] || {};
  const fremd = (v) => /^https?:/.test(v.keywords || "") && istUS(v.keywords) !== us;  // Keyword ist ein Link aus der anderen Region
  return { ...p, release: (us && p.release_us) || p.release, kalender: kalVon(p), links, varianten: p.varianten.filter((v) => (us ? !e(v).nur_eu : !v.case && !e(v).nur_us))
    .map((v) => (fremd(v) ? { ...v, keywords: "" } : v)) };
}

// Filter (Europa und USA gleich): Knöpfe mit Anzahl der Produkte
const FILTER = [
  ["", "Alle Produkte", "Alle Produkte"],
  ["preorder", "🛒 Pre-Order steht aus", "Angekündigt, aber noch nicht bestellbar – noch kein Kauflink in diesem Shop"],
  ["release", "⏳ Release steht aus", "Vorbestellung läuft (Kauflink da), der echte Release kommt noch"],
  ["fehlt", "❗ Offen (ohne ✓ / ✗)", "Schon erschienen, aber mindestens eine Zeile ohne ✓ oder ✗"],
  ["kw", "🔑 Mit Keywords", "Mindestens eine Box mit Cybersole-Keyword"],
];
// EQL (Verlosung): je Box vom Nutzer festgelegt (eql true/false), sonst automatisch:
// jede Box eines Produkts, bei dem bisher irgendwo „EQL“ im Verkaufsweg steht, gilt als EQL
function boxEql(p, v) {
  const roh = lg.alleProdukte.find((x) => x.slug === p.slug) || p;
  const w = ((roh.links || {})[v.variante] || {}).eql;
  if (w === true || w === false) return w;
  return /EQL/.test(p.verkauf || "");
}
function eqlFiltern(p) {
  if (lg.eql === "zeigen") return p;
  return { ...p, varianten: p.varianten.filter((v) => (lg.eql === "nur" ? boxEql(p, v) : !boxEql(p, v))) };
}
function eqlKnopf(p, v) {
  const w = boxEql(p, v), eigen = typeof (((p.links || {})[v.variante] || {}).eql) === "boolean";
  return `<button class="mini lg-eql ${w ? "an" : ""}" data-slug="${esc(p.slug)}" data-var="${esc(v.variante)}" data-wert="${w ? "false" : "true"}"
    title="${w ? "EQL (Verlosung)" : "Kein EQL"}${eigen ? " – von dir festgelegt" : " – automatisch aus dem Verkaufsweg"}. Klicken zum Ändern.">EQL</button>`;
}
const offeneZeilen = (p) => zeilenStatus(p).filter((s) => !s).length;
function passt(p, f) {
  const kommt = erscheintNoch(p);
  return !f || (f === "preorder" ? kommt && !kaufLinks(p) : f === "release" ? kommt && kaufLinks(p) > 0
    : f === "fehlt" ? !kommt && offeneZeilen(p) > 0 : f === "kw" ? p.varianten.some((v) => v.keywords) : true);
}
function filterAuswahl() {
  const n = (f) => filter(f).reduce((a, s) => a + s.produkte.length, 0);
  $("#lgFilter").innerHTML = FILTER.map(([f, text, titel]) => `<button data-filter="${f}" class="${lg.filter === f ? "an" : ""}" title="${esc(titel)}">${text} <span class="lg-anz">${n(f)}</span></button>`).join("");
}
function filter(f = lg.filter) {
  // Suche: „F1“ = „Formula 1“, „UCC“ = „UEFA Club Competitions“, „PL“ = „Premier League“ (in beide Richtungen)
  const norm = (x) => String(x || "").toLowerCase().replace(/\bformula\s*1\b/g, "f1").replace(/\buefa club competitions\b/g, "ucc")
    .replace(/\bpremier league\b/g, "pl").replace(/\bmajor league soccer\b/g, "mls").replace(/®/g, "").replace(/\s+/g, " ");
  const q = norm($("#lgSuche").value.trim());
  const sport = $("#lgSport").value;
  const out = [];
  for (const s of lg.daten.serien) {
    if (sport && s.sport !== sport) continue;
    if (!sport && lg.ohneBaseball && ausgeblendet(s.sport, s.serie)) continue;  // Baseball/WWE ausgeblendet (bleibt gespeichert)
    const prods = s.produkte.filter((p) => gibtsIn(p)).map(sicht).map(eqlFiltern).filter((p) => p.varianten.length && (!q || q.split(" ").every((w) => norm(`${s.serie} ${s.anzeige || ""} ${p.titel} ${p.name || ""} ${p.saison}`).includes(w)))
      && passt(p, f));
    if (prods.length) out.push({ ...s, produkte: prods });
  }
  return out;
}

// ---------- Bausteine ----------
// Für den Markt gerade uninteressant (Nutzer): Baseball und WWE/Wrestling – UFC bleibt sichtbar
function ausgeblendet(sport, name) {
  return sport === "Baseball" || /baseball|\bwwe\b|wrestl|\baew\b/i.test(name || "");
}
// EU-Shops (de/es/fr/it.topps.com) haben denselben Pfad -> Länder-Links aus einem Link ableiten; US ist www.topps.com
const EU = ["de", "es", "fr", "it"];
function laender(url, schalter = "", region = "") {
  let u;
  try { u = new URL(url); } catch { return ""; }
  const m = u.hostname.match(/^(?:(de|es|fr|it|www)\.)?topps\.com$/);
  if (!m) return "";
  const hier = m[1] || "www";
  const knopf = (l, name, klasse) => {
    const x = new URL(url);
    x.hostname = `${l}.topps.com`;
    return `<a class="mini ${klasse} ${l === hier ? "an" : ""}" href="${esc(x.href)}" target="_blank" rel="noopener" title="Im ${name}-Shop öffnen${l === hier ? "" : " (gleicher Pfad, nicht geprüft)"}">${name}</a>`;
  };
  return `<span class="lg-laender">${schalter}${region === "us" ? "" : EU.map((l) => knopf(l, l.toUpperCase(), "")).join("")}${region === "eu" ? "" : knopf("www", "US", "lg-us")}</span>`;
}
// Schalter "nur US" (bei US-Links) bzw. "nur EU" (bei DE/ES/FR/IT-Links) – nicht bei Sealed Cases (gibt es nur in den USA)
function regionSchalter(p, variante, e, wert) {
  if (/sealed-case/.test(wert)) return "";
  const host = (() => { try { return new URL(wert).hostname; } catch { return ""; } })();
  const region = /^(www\.)?topps\.com$/.test(host) ? "us" : /^(de|es|fr|it)\.topps\.com$/.test(host) ? "eu" : "";
  if (!region) return "";
  const an = !!e[`nur_${region}`];
  const R = region.toUpperCase(), ANDERE = region === "us" ? "DE/ES/FR/IT" : "den USA";
  return `<button class="mini lg-nurus ${an ? "an" : ""}" data-slug="${esc(p.slug)}" data-var="${esc(variante)}" data-region="${region}" title="${an
    ? `Markiert: diesen Drop gab es nur in ${region === "us" ? "den USA" : "Europa"} – klicken zum Entfernen`
    : `Klicken, wenn es diesen Drop nur in ${region === "us" ? "den USA" : "Europa"} gab (nicht in ${ANDERE})`}">nur ${R}</button>`;
}
function feld(p, variante, f, ph) {
  const e = (p.links || {})[variante] || {};
  const wert = e[f] || "";
  const agent = wert && e[`${f}_geprueft`] === false;
  const oeffnen = wert ? laender(wert, regionSchalter(p, variante, e, wert), lg.region) || `<a class="mini" href="${esc(wert)}" target="_blank" rel="noopener">↗</a>`
    : e.abgeleitet ? laender(e.abgeleitet, "", "us") : "<span></span>";
  return `<div class="lg-feld">
    <input class="lg-link ${wert ? (agent ? "agent" : "ok") : ""}" data-slug="${esc(p.slug)}" data-var="${esc(variante)}" data-feld="${f}"
      value="${esc(wert)}" placeholder="${esc(ph)}" title="${agent ? "Von einem Agenten gefunden – bitte prüfen" : ""}">
    ${oeffnen}
    ${agent ? `<button class="mini lg-ok" data-slug="${esc(p.slug)}" data-var="${esc(variante)}" data-feld="${esc(e.feld || f)}" title="Agenten-Link stimmt – als geprüft markieren">🤖 ✓</button>` : "<span></span>"}
  </div>`;
}

// Topps-Übersichtsseiten (/pages/topps-<serie>) zeigen immer nur den AKTUELLEN Jahrgang der Serie.
// Für ältere Jahrgänge daher die Serienseite nur als Hinweis zeigen (kein eigener Link nötig).
function serienHinweis(p) {
  const roh = lg.daten.serien.find((x) => x.produkte.some((y) => y.slug === p.slug));
  if (!roh) return "";
  const s = { produkte: roh.produkte.map(sicht) };
  const eigene = ((p.links || {})[PRODUKT] || {}).produktseite;
  const andere = s.produkte.filter((y) => y.slug !== p.slug && ((y.links || {})[PRODUKT] || {}).produktseite);
  const neuere = andere.filter((y) => (y.saison || y.jahr) > (p.saison || p.jahr));
  if (eigene && neuere.some((y) => y.links[PRODUKT].produktseite === eigene)) {
    return ` <span class="small">· Serienseite – zeigt den Jahrgang ${esc(neuere[0].saison)}, nicht ${esc(p.saison)}</span>`;
  }
  if (!eigene && andere.length) {
    const y = andere[0];
    return ` <span class="small">· Serienseite (zeigt nur den aktuellen Jahrgang): <a href="${esc(y.links[PRODUKT].produktseite)}" target="_blank" rel="noopener">${esc(decodeURI(y.links[PRODUKT].produktseite.replace("https://", "")))}</a> – für ältere Jahrgänge ✗ setzen</span>`;
  }
  return "";
}

// Arbeitsstand je Zeile (Übersicht + jede Box): ✓ gecheckt / ✗ nicht möglich
const zeilenStatus = (p) => [PRODUKT, ...p.varianten.map((v) => v.variante)].map((v) => ((p.links || {})[v] || {}).status || "");
const erledigt = (p) => zeilenStatus(p).filter(Boolean).length;
// Noch nicht erschienen (auch während der Vorbestellung): fehlende Links kommen noch
// Release-Datum: steht auf der Topps-Kaufseite (Vorbestellung) ein späterer Termin, gilt der (Topps hat recht;
// Cybersole/Datenbank kennen oft nur den Vorbestell-Tag, z. B. T205 2026: Vorbestellung 07.12., Release 07.01.)
function relDatum(p) {
  const basis = p._release || p.release || (p.kalender || {}).datum || "";
  if (p.release) return basis;  // das HQ rechnet den Vorbestell-Tag schon heraus (kommt nur eine Box später, steht das an der Box)
  const vb = Object.values(p.links || {}).flatMap((e) => Object.values((e && e.vorbestellung) || {}))
    .map((x) => x.release).filter((x) => x && x !== "?").sort().pop() || "";
  return vb > basis ? vb : basis;
}
const erscheintNoch = (p) => relDatum(p) >= new Date().toLocaleDateString("sv");
const kommtNoch = (p, variante) => {  // kein Link, nicht ✗ und Release steht noch aus
  const e = (p.links || {})[variante] || {};
  const box = p.varianten.find((v) => v.variante === variante);
  return (erscheintNoch(p) || (box && boxRelease(p, box) >= heuteSv())) && e.status !== "nicht_moeglich" && !e.produktseite && !e.kaufseite && !e.abgeleitet;
};
const kommtChip = (p) => ([PRODUKT, ...p.varianten.map((v) => v.variante)].some((v) => kommtNoch(p, v))
  ? `<span class="chip chip-gelb" title="Noch nicht erschienen – fehlende Links kommen noch">⏳ Links kommen noch</span>` : "");
// ---------- Vorbestellung und echter Release (Topps: erst Vorbestellung, Wochen später der Release) ----------
const heuteSv = () => new Date().toLocaleDateString("sv");
function vbInfo(p) {  // Phase des Produkts: seit wann Vorbestellung, wann Release
  const vbs = Object.values(p.links || {}).flatMap((e) => Object.values((e && e.vorbestellung) || {}));
  const rel = relDatum(p);
  const cs = (p.drops || []).filter((d) => rel && d < rel).sort()[0];  // Cybersole-Drop vor dem Release = Vorbestellung
  const seit = kalVorbestellung(p, lg.region) || [cs, ...vbs.map((x) => x.seit)].filter(Boolean).sort()[0];
  if (!seit || (!vbs.length && rel < "2026-11")) return null;  // alte Produkte nicht markieren
  return { seit, rel, links: vbs.length };
}
function phaseChip(p) {
  const i = vbInfo(p);
  if (!i) return "";
  return i.rel && i.rel > heuteSv()
    ? `<span class="chip chip-blau" title="Vorbestellung lief/läuft seit ${esc(datum(i.seit))}, der echte Release ist am ${esc(datum(i.rel))}${i.links ? ` · ${i.links} Vorbestell-Link(s) gemerkt` : ""}">🛒 Vorbestellung seit ${esc(datum(i.seit))} · Release ${esc(datum(i.rel))} steht aus</span>`
    : `<span class="chip chip-grau" title="Vorbestellung ab ${esc(datum(i.seit))}, Release ${esc(datum(i.rel))}">🛒 Vorbestellung war · ✅ released${i.rel ? ` ${esc(datum(i.rel))}` : ""}</span>`;
}
function vbTag(p, variante) {  // an der Box: ist der Link der Vorbestell-Link? nach dem Release: gleich geblieben?
  const vb = (((p.links || {})[variante] || {}).vorbestellung || {})[lg.region];
  if (!vb) return "";
  const alt = `Vorbestell-Link (seit ${datum(vb.seit)}): ${decodeURI(vb.url)}`;
  if (!vb.ergebnis) return ` <span class="chip chip-blau" title="${esc(alt)}
Release am ${esc(datum(vb.release))} – danach prüft „Aktualisieren“, ob Topps den Link behält.">🛒 Vorbestell-Link</span>`;
  if (vb.ergebnis === "gleich") return ` <span class="chip chip-gut" title="${esc(alt)}
Beim Release (${esc(datum(vb.release))}) gleich geblieben.">🛒 Vorbestellung = Release ✓</span>`;
  return ` <span class="chip chip-gelb" title="${esc(alt)}${vb.release_url ? `
Release-Link: ${esc(decodeURI(vb.release_url))}` : ""}">${vb.ergebnis === "weg" ? "🛒 Vorbestell-Link weg ⚠" : "🛒 Release-Link anders ⚠"}</span>`;
}
// Buchführung: alle Vorbestell-Links und ob sie beim Release gleich geblieben sind
function vbListe() {
  const zeilen = [];
  for (const p of lg.alleProdukte) {
    for (const [v, e] of Object.entries(p.links || {})) {
      for (const [r, vb] of Object.entries((e && e.vorbestellung) || {})) if (r === lg.region) zeilen.push({ p, v, r, vb });
    }
  }
  if (!zeilen.length) return "";
  zeilen.sort((a, b) => (a.vb.release || "").localeCompare(b.vb.release || ""));
  const erg = (vb) => (!vb.ergebnis ? (vb.release && vb.release <= heuteSv() ? "⏳ wird beim nächsten Aktualisieren geprüft" : "⏳ Release steht aus")
    : vb.ergebnis === "gleich" ? "✅ gleich" : vb.ergebnis === "weg" ? "⚠ Link weg" : "⚠ anders");
  const n = (x) => zeilen.filter((z) => z.vb.ergebnis === x).length;
  return `<details class="lg-serie lg-vbl" data-key="vb-liste" ${lg.offen.has("vb-liste") ? "open" : ""}>
    <summary><span class="lg-name">🛒 Vorbestellung vs. Release<span class="lg-unter">${zeilen.length} Links</span></span>
      <span class="lg-stat"><span class="lg-ok-t">${n("gleich")} gleich</span> · <span class="lg-offen-t">${n("anders") + n("weg")} anders</span></span></summary>
    <div class="lg-body"><p class="small">Jede Kaufseite, die während der Vorbestellung gefunden wurde. Nach dem Release liest „🔄 Aktualisieren“ sie noch einmal und vergleicht.</p>
    <table class="lg-tab"><tr><th>Produkt</th><th>Box</th><th>Shop</th><th>Vorbestellung seit</th><th>Release</th><th>Vorbestell-Link</th><th>Ergebnis</th></tr>
    ${zeilen.map(({ p, v, r, vb }) => `<tr><td>${esc(p.name || p.titel)}</td><td>${esc(v)}</td><td>${r === "us" ? "🇺🇸 USA" : "🇪🇺 Europa"}</td>
      <td>${esc(datum(vb.seit))}</td><td>${esc(datum(vb.release))}</td>
      <td><a href="${esc(vb.url)}" target="_blank" rel="noopener"><code>${esc(decodeURI(vb.url.split("/products/")[1] || vb.url))}</code></a></td>
      <td>${erg(vb)}${vb.release_url ? `<br><a href="${esc(vb.release_url)}" target="_blank" rel="noopener"><code>${esc(decodeURI(vb.release_url.split("/products/")[1]))}</code></a>` : ""}</td></tr>`).join("")}</table></div></details>`;
}
function statusKnoepfe(p, variante) {
  const st = ((p.links || {})[variante] || {}).status || "";
  const k = (wert, text, titel) => `<button class="mini lg-st ${st === wert ? `an-${wert}` : ""}" data-slug="${esc(p.slug)}" data-var="${esc(variante)}"
    data-status="${st === wert ? "" : wert}" title="${titel}${st === wert ? " (nochmal klicken = zurücksetzen)" : ""}">${text}</button>`;
  // noch nicht erschienen (auch während der Vorbestellung): ✓/✗ erst nach dem Release
  if (erscheintNoch(p)) return `<span class="lg-st-knoepfe"><span class="chip chip-gelb" title="Noch nicht erschienen – ✓/✗ erst nach dem Release">⏳ nach Release</span></span>`;
  return `<span class="lg-st-knoepfe">${k("gecheckt", "✓", "Gecheckt – Link stimmt bzw. ist eingetragen")}${k("nicht_moeglich", "✗", "Nicht möglich – nichts gefunden")}</span>`;
}

// Fortschritt eines Produkts: Balken + „x/y erledigt“ (Zeilen mit ✓ oder ✗); noch nicht erschienen = offen lassen
function fortschritt(p) {
  const fertig = erledigt(p), gesamt = p.varianten.length + 1, pz = Math.round(100 * fertig / gesamt);
  const kommt = erscheintNoch(p);
  return `<span class="lg-fort ${fertig === gesamt ? "voll" : ""}" title="${kommt ? "Noch nicht erschienen – ✓/✗ erst nach dem Release" : "Zeilen mit ✓ gecheckt oder ✗ nicht möglich"}">
    <span class="lg-fort-balken"><span style="width:${kommt ? 0 : pz}%"></span></span>
    <span class="lg-fort-text">${kommt ? "kommt noch" : fertig === gesamt ? "✅ erledigt" : `${fertig}/${gesamt} erledigt`}</span></span>`;
}
function preisFeld(p, v) {
  const e = (p.links || {})[v.variante] || {}, us = lg.region === "us";
  const wert = us ? e.preis_usd : e.preis_eur, quelle = us ? e.preis_usd_quelle : e.preis_quelle;
  return `<input class="lg-preis ${wert ? (quelle === "agent" ? "agent" : "ok") : ""}" data-slug="${esc(p.slug)}" data-var="${esc(v.variante)}"
    value="${wert != null ? String(wert).replace(".", ",") : ""}" placeholder="${us ? "$" : "€"}" inputmode="decimal"
    title="Retailpreis im Topps-Shop ${us ? "USA (Dollar)" : "Europa (EUR)"}${quelle === "agent" ? " – vom Agenten ausgelesen" : ""}">`;
}
function produkt(p, mitSerie) {
  const key = `p:${p.slug}${p._phase === "vorbestellung" ? "~vb" : ""}`;
  const n = kaufLinks(p), pr = zuPruefen(p);
  const kw = p.varianten.filter((v) => v.keywords).length;
  const dat = releaseDatum(p), vbZeile = p._phase === "vorbestellung";
  const nameTitel = `Name: ${({ topps: "von der Topps-Seite", nutzer: "von dir eingetragen", cybersole: "von Cybersole (Topps-Name noch nicht bekannt)", collector: "von der Collector-Seite (Topps-Name noch nicht bekannt)" })[p.name_quelle] || ""}
Collector-Seite: ${p.titel}
Verkauf: ${p.verkauf || "nicht bekannt"}${p.drops.length ? `
Cybersole-Drops: ${p.drops.map(datum).join(" · ")}` : ""}`;
  return `<details class="lg-prod lg-karte" data-key="${esc(key)}" ${lg.offen.has(key) ? "open" : ""}>
    <summary>
      <span class="lg-titel"><span class="lg-saison">${esc(p.saison)}</span><span class="lg-pname" title="${esc(nameTitel)}">${esc(p.name || p.titel)}</span>
        <button class="mini lg-name-edit" data-slug="${esc(p.slug)}" data-name="${esc(p.name || p.titel)}" title="Namen so eintragen, wie Topps das Produkt nennt">✎</button></span>
      <span class="lg-infos">
        ${vbZeile ? `<span class="chip chip-blau" title="Steht hier beim Start der Vorbestellung und noch einmal beim Release">🛒 Vorbestellung ab ${esc(datum(p._datum))}</span>` : ""}
        ${dat ? `<span class="small" title="Release${p.drops.length ? `
Cybersole-Drops: ${esc(p.drops.map(datum).join(" · "))}` : ""}">📅 Release ${esc(datum(dat))}</span>` : ""}
        ${phaseChip(p) || kommtChip(p)}
        ${kw ? `<span class="chip chip-gut" title="Boxen mit Cybersole-Keyword">🔑 ${kw}/${p.varianten.length}</span>` : ""}
        <span class="small" title="Boxen mit Kaufseite in diesem Shop">🔗 ${n}/${p.varianten.length}</span>
        ${pr ? `<span class="chip chip-gelb" title="Von einem Agenten gefunden – bitte prüfen">🤖 ${pr} prüfen</span>` : ""}
        ${p.name_quelle === "topps" || p.name_quelle === "nutzer" ? "" : `<span class="chip chip-grau" title="Noch kein Name von der Topps-Seite">Name: ${p.name_quelle === "cybersole" ? "Cybersole" : "Collector"}</span>`}
      </span>
      ${fortschritt(p)}
    </summary>
    <div class="lg-prod-body">
      <div class="lg-tabelle">
        <div class="lg-zeile lg-kopfzeile"><span>Seite</span><span>Keywords</span><span>Link ${lg.region === "us" ? "USA" : "Europa"}</span><span>Preis</span><span>Status</span></div>
        <div class="lg-zeile lg-ueb-zeile">
          <span class="lg-var-name"><b>Übersichtsseite</b>${serienHinweis(p)}</span><span></span>
          ${feld(p, PRODUKT, "produktseite", "https://… Topps-Seite, auf der das Produkt vorgestellt wird")}<span></span>
          ${statusKnoepfe(p, PRODUKT)}</div>
        ${p.varianten.map((v) => { const e = (p.links || {})[v.variante] || {}, s = lg.region === "us" ? e.sku_us : e.sku;
          return `<div class="lg-zeile">
          <span class="lg-var-name">${eqlKnopf(p, v)}${esc(v.variante)}${v.case ? ' <span class="chip chip-rot">Case</span>' : ""}${vbTag(p, v.variante)}${kalBoxTermin(kalVorbestellung(p, lg.region), boxRelease(p, v))}${s ? ` <span class="small lg-sku" title="SKU (Artikelnummer) der Topps-Kaufseite">${esc(s)}</span>` : ""}</span>
          <span class="lg-kw">${v.keywords ? `<code title="${esc(v.keywords)}">${esc(v.keywords)}</code><button class="mini kopie" data-kw="${esc(v.keywords)}" title="Keywords kopieren">📋</button>` : `<span class="small lg-grau">–</span>`}</span>
          ${feld(p, v.variante, "kaufseite", "https://… Kaufseite dieser Box")}
          ${preisFeld(p, v)}
          ${statusKnoepfe(p, v.variante)}</div>`; }).join("")}
      </div>
    </div></details>`;
}

// Abschluss-Stand für zugeklappte Serien/Jahre: wie viele Produkte komplett gecheckt sind
function fertigChip(alle) {
  const prods = alle.filter((p) => !erscheintNoch(p));  // noch nicht erschienene zählen nicht mit (✓/✗ erst nach dem Release)
  if (!prods.length) return `<span class="chip chip-gelb" title="Noch nicht erschienen">⏳ kommt noch</span>`;
  const fertig = prods.filter((p) => erledigt(p) === p.varianten.length + 1).length;
  const angefangen = prods.filter((p) => erledigt(p) > 0).length;
  return fertig === prods.length ? `<span class="chip chip-gut" title="Alle Produkte komplett gecheckt">✅ erledigt</span>`
    : `<span class="chip ${angefangen ? "chip-gelb" : "chip-grau"}" title="Produkte komplett gecheckt (✓/✗ in allen Zeilen)">☐ ${fertig}/${prods.length} erledigt</span>`;
}
function serieBlock(s, jahrModus) {
  const key = `${jahrModus ? "js" : "s"}:${jahrModus || ""}:${s.serie}`;
  const n = s.produkte.reduce((a, p) => a + kaufLinks(p), 0), m = s.produkte.reduce((a, p) => a + p.varianten.length, 0);
  return `<details class="lg-serie" data-key="${esc(key)}" ${lg.offen.has(key) ? "open" : ""}>
    <summary><span class="lg-name">${esc(s.anzeige || s.serie)}</span><span class="chip chip-grau">${esc(s.sport)}</span>
      <span class="small">${s.produkte.length} ${s.produkte.length === 1 ? "Produkt" : "Produkte"} · zuletzt ${esc(datum(s.letzter))} · 🔗 ${n}/${m}</span>
      ${fertigChip(s.produkte)}</summary>
    <div class="lg-body">${s.produkte.map((p) => produkt(p, jahrModus ? p.titel : null)).join("")}</div>
  </details>`;
}

// Echtes Release-Datum (nicht der Vorbestell-Termin): Release aus Vorbestellung/Kalender, sonst Drops-Datenbank,
// sonst letzter Cybersole-Drop (frühere Drops desselben Produkts waren meist die Vorbestellung)
const releaseDatum = (p) => (relDatum(p) || (vbInfo(p) || {}).rel || p.letzter || [...p.drops].sort().pop() || "");
// Release einer einzelnen Box: aus ihrer Vorbestellung im gewählten Shop (z. B. Hoops Mega Box 17.12., Hobby 10.12.), sonst das Produkt
const boxRelease = (p, v) => {
  const r = ((((p.links || {})[v.variante] || {}).vorbestellung || {})[lg.region] || {}).release;
  if (r && /^\d{4}-\d\d-\d\d$/.test(r)) return r;
  // Topps-Kalender nennt oft nur eine Box („2026 Topps Chrome® Football - Mega Box“, Mega erst am 16.12.) – gilt nur für diese Box und diesen Shop
  const k = p.kalender || {};
  const boxImKalender = (k.name || "").split(/\s[-–]\s/).slice(1).join(" ").trim().toLowerCase();
  if (k.datum && !!k.us === (lg.region === "us") && boxImKalender && boxImKalender === v.variante.toLowerCase()) return k.datum;
  return releaseDatum(p);
};
// Ansicht „Nach Datum“ wie auf der Drops-Seite: Monate als Überschrift, Produkte direkt untereinander (neueste zuerst)
function nachDatum(liste) {
  // je Produkt eine Zeile (Boxen mit anderem Termin: Vermerk an der Box); vor dem Release zusätzlich eine beim Start der Vorbestellung
  const prods = liste.flatMap((s) => s.produkte).flatMap((p) => kalPhasen(p, releaseDatum(p), lg.region).map((x) => ({ ...p, _phase: x.phase, _datum: x.datum || "" })))
    .sort((a, b) => b._datum.localeCompare(a._datum) || (a.name || a.titel).localeCompare(b.name || b.titel));
  const monate = new Map();
  for (const p of prods) {
    const m = p._datum.slice(0, 7) || "ohne";
    if (!monate.has(m)) monate.set(m, []);
    monate.get(m).push(p);
  }
  return [...monate].map(([m, xs]) => {
    const [y, mo] = m.split("-");
    const name = m === "ohne" || !mo ? "Ohne Datum" : new Date(+y, +mo - 1, 1).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
    return `<section class="lg-monat"><h3>${esc(name)} <span class="small">${xs.length} ${xs.length === 1 ? "Produkt" : "Produkte"}</span> ${fertigChip(xs)}</h3>
      ${xs.map((p) => produkt(p, p.titel)).join("")}</section>`;
  }).join("");
}

function zeigen() {
  if (!lg.daten) return;  // Daten noch nicht geladen (Klick während „Lade …“)
  filterAuswahl();
  const liste = filter();
  $$(".lg-seg button").forEach((b) => b.classList.toggle("an", b.dataset.ansicht === lg.ansicht));
  $$(".lg-region button").forEach((b) => b.classList.toggle("an", b.dataset.shop === lg.region));
  $$(".lg-eql-seg button").forEach((b) => b.classList.toggle("an", b.dataset.eql === lg.eql));
  if (!liste.length) {  // Suche ohne Treffer: gibt es das Produkt vielleicht nur im anderen Shop?
    const hier = lg.region;
    lg.region = hier === "us" ? "eu" : "us";
    const n = filter().reduce((a, s) => a + s.produkte.length, 0);
    lg.region = hier;
    $("#lgListe").innerHTML = `<div class="lg-leer">In ${hier === "us" ? "den USA" : "Europa"} nichts gefunden.${n ? ` ${hier === "us" ? "In Europa" : "In den USA"} gibt es ${n} Treffer – oben umschalten.` : ""}</div>`;
    return;
  }
  if (lg.ansicht === "serie") { $("#lgListe").innerHTML = liste.map((s) => serieBlock(s)).join(""); return; }
  if (lg.ansicht === "datum") { $("#lgListe").innerHTML = nachDatum(liste); return; }
  // nach Jahr: Jahr -> Serie -> Produkt
  const jahre = [...new Set(liste.flatMap((s) => s.produkte.map((p) => p.jahr)))].sort().reverse();
  $("#lgListe").innerHTML = jahre.map((j) => {
    const serien = liste.map((s) => ({ ...s, produkte: s.produkte.filter((p) => p.jahr === j) })).filter((s) => s.produkte.length);
    const key = `j:${j}`;
    const anz = serien.reduce((a, s) => a + s.produkte.length, 0);
    return `<details class="lg-serie lg-jahr" data-key="${esc(key)}" ${lg.offen.has(key) ? "open" : ""}>
      <summary><span class="lg-name">${esc(j)}</span><span class="small">${serien.length} Serien · ${anz} Produkte</span>
        ${fertigChip(serien.flatMap((s) => s.produkte))}</summary>
      <div class="lg-body">${serien.map((s) => serieBlock(s, j)).join("")}</div></details>`;
  }).join("");
}

// ---------- Auswertung (Datenbank zusammenführen) ----------
function auswertungZeigen(a) {
  if (!a) return;
  $("#lgAuswertung").hidden = false;
  const proz = (x) => `${Math.round(x * 100)} %`;
  const artName = { uebersicht: "Übersichtsseiten", kaufseite: "Kaufseiten", produktseite: "Produktseiten" };
  const ein = Object.entries(a.einheitlichkeit || {});
  const k = a.keywords_im_link || {};
  $("#lgAuswertungInhalt").innerHTML = !a.links ? `<p class="small">Noch keine Links eingetragen – trag ein paar echte Links ein und führe die Datenbank dann erneut zusammen.</p>` : `
    <p class="small">Stand ${esc(datum(a.stand))} ${esc((a.stand || "").slice(11, 16))} · ${a.links} Links zu ${a.produkte} Produkten${a.ungeprueft ? ` · ${a.ungeprueft} ungeprüfte Agenten-Funde (🤖) wurden NICHT berücksichtigt – erst prüfen` : ""}.
      Das Wissen ist gespeichert und wird vom Link-Generator und vom Agenten „topps-link-sammler“ genutzt.</p>
    <p><b>Ist die Struktur einheitlich?</b></p>
    <ul>${ein.map(([art, e]) => `<li>${esc(artName[art] || art)}: ${e.varianten === 1 ? "✅ immer gleich" : `${proz(e.anteil)} folgen dem häufigsten Muster, ${e.varianten} verschiedene Muster`} – häufigstes: <code>${esc(e.haeufigste)}</code> (${e.links} Links)</li>`).join("")}</ul>
    ${(a.treffer || {}).geprueft ? `<p><b>Wie gut sagt die Datenbank Links voraus?</b> (Test an den geprüften vergangenen Drops)</p>
      <ul><li>Richtiger Link ganz oben: <b>${a.treffer.top1} von ${a.treffer.geprueft}</b> (${proz(a.treffer.top1 / a.treffer.geprueft)})</li>
        <li>Unter den ersten 4 Vorschlägen: <b>${a.treffer.top4} von ${a.treffer.geprueft}</b> (${proz(a.treffer.top4 / a.treffer.geprueft)})</li>
        <li class="small">Schreibweise: Jahr ${esc(Object.entries(a.stil.jahr || {}).map(([x, n]) => `${x} ${n}×`).join(", "))} · ® ${esc(Object.entries(a.stil.r || {}).map(([x, n]) => `${x.replace("_", " ")} ${n}×`).join(", "))}</li></ul>
      ${a.treffer.daneben.length ? `<details><summary class="small">Nicht vorhergesagt (${a.treffer.daneben.length})</summary><ul class="small">${a.treffer.daneben.map((x) => `<li>${esc(x.produkt)} · ${esc(x.variante)}: <code>${esc(decodeURI(x.url))}</code></li>`).join("")}</ul></details>` : ""}` : ""}
    ${regionenZeigen(a)}
    ${(a.stil || {}).jahr_sport ? `<p><b>Wo steht das Jahr im Kauflink?</b> <span class="small">(je Sportart, geprüfte Links)</span></p>
      <table class="lg-tab"><tr><th>Sportart</th><th>vorne</th><th>Mitte (vor der Box)</th><th>Ende (nach der Box)</th></tr>
      ${Object.entries(a.stil.jahr_sport).sort((x, y) => Object.values(y[1]).reduce((s, n) => s + n, 0) - Object.values(x[1]).reduce((s, n) => s + n, 0))
        .map(([sp, c]) => `<tr><td>${esc(sp)}</td><td>${c.vorne || "–"}</td><td>${c.mitte || "–"}</td><td>${c.ende || "–"}</td></tr>`).join("")}</table>` : ""}
    ${k.gesamt ? `<p class="small">Keywords im Link: Bei ${k.alle_enthalten} von ${k.gesamt} Kaufseiten stehen alle Cybersole-Keywords auch im Link – für den Link zählt also eher der Produktname.</p>` : ""}
    <p><b>Domains &amp; Pfade</b></p>
    <table class="lg-tab"><tr><th>Art</th><th>Domain</th><th>Anzahl</th></tr>${a.domains.map((d) => `<tr><td>${esc(artName[d.art] || d.art)}</td><td><code>${esc(d.domain)}</code></td><td>${d.anzahl}</td></tr>`).join("")}</table>
    <table class="lg-tab"><tr><th>Art</th><th>Pfad</th><th>Anzahl</th></tr>${a.pfade.map((d) => `<tr><td>${esc(artName[d.art] || d.art)}</td><td><code>${esc(d.pfad)}</code></td><td>${d.anzahl}</td></tr>`).join("")}</table>
    <p><b>Muster</b> <span class="small">({jahr}, {name} = Wörter aus dem Produktnamen, {box} = Box-Typ)</span></p>
    <table class="lg-tab"><tr><th>Art</th><th>Muster</th><th>Anzahl</th><th>Beispiel</th></tr>${a.schablonen.slice(0, 25).map((s) => `<tr><td>${esc(artName[s.art] || s.art)}</td><td><code>${esc(s.schablone)}</code></td><td>${s.anzahl}</td><td><code>${esc(s.beispiele[0].url)}</code></td></tr>`).join("")}</table>
    ${a.abweichungen.length ? `<p><b>Abweichungen</b> <span class="small">(Wörter im Link, die weder Jahr, Produktname noch Box sind)</span></p>
      <table class="lg-tab"><tr><th>Produkt</th><th>Variante</th><th>Fremde Wörter</th><th>Link</th></tr>${a.abweichungen.map((x) => `<tr><td>${esc(x.produkt)}</td><td>${esc(x.variante === PRODUKT ? "Übersicht" : x.variante)}</td><td>${esc(x.fremd.join(", "))}</td><td><code>${esc(x.url)}</code></td></tr>`).join("")}</table>` : ""}`;
}

// Europa und USA getrennt gelernt (eigene Regeln je Shop + Unterschiede zwischen den beiden Links derselben Box)
function regionenZeigen(a) {
  const tr = a.treffer_regionen, sr = a.stil_regionen || {}, ue = ((a.uebersetzung || {}).us_eu) || {};
  if (!tr) return "";
  const proz = (x, n) => (n ? `${Math.round((x / n) * 100)} %` : "–");
  const zeile = (r, name) => { const x = tr[r] || {}, m = x.mit_gegenstueck || {};
    return `<tr><td>${name}</td><td>${x.top1} von ${x.geprueft} (${proz(x.top1, x.geprueft)})</td><td>${x.top4} (${proz(x.top4, x.geprueft)})</td>
      <td>${m.geprueft ? `${m.top1} von ${m.geprueft} (${proz(m.top1, m.geprueft)}) · Top 4: ${m.top4} (${proz(m.top4, m.geprueft)})` : "–"}</td></tr>`; };
  const jahr = (r) => Object.entries((sr[r] || {}).jahr || {}).map(([k, n]) => `${k} ${n}×`).join(", ");
  return `<p><b>Europa und USA getrennt</b> <span class="small">(jede Region lernt nur aus ihren eigenen geprüften Links)</span></p>
    <table class="lg-tab"><tr><th>Shop</th><th>Ganz neu: richtig auf Platz 1</th><th>unter den ersten 4</th><th>Link des anderen Shops schon bekannt</th></tr>
      ${zeile("eu", "🇪🇺 Europa")}${zeile("us", "🇺🇸 USA")}</table>
    <p class="small">Jahr im Link – Europa: ${esc(jahr("eu"))} · USA: ${esc(jahr("us"))}</p>
    ${ue.alle ? `<p class="small"><b>Unterschiede US-Link → Europa-Link</b> (${ue.paare} Boxen mit beiden Links): ${esc(Object.entries(ue.alle).slice(0, 8)
      .map(([s, n]) => `${s === "" ? "gleich" : s === "unbekannt" ? "anders (keine Regel)" : s} ${n}×`).join(" · "))}</p>` : ""}`;
}

// ---------- Neue Drops: Links aus der Wissensdatenbank vorhersagen ----------
function kandidat(k, slug, variante, feld) {
  if (k.bekannt) {  // schon vorhanden (eingetragen oder aus dem Release-Kalender) – keine Vorhersage
    return `<div class="lg-kand"><span class="pz" style="color:var(--ok)">✓</span><a href="${esc(k.url)}" target="_blank" rel="noopener"><code>${esc(decodeURI(k.url))}</code></a>
    <button class="mini kopie" data-kw="${esc(k.url)}" title="Link kopieren">📋</button>${laender(k.url) || "<span></span>"}<span class="small lg-grau">${esc(k.bekannt)}</span></div>`;
  }
  const pz = k.wahrscheinlichkeit != null ? `${Math.round(k.wahrscheinlichkeit * 100)} %` : "";
  // Sicherheit (nur am ersten Vorschlag): gemessen, wie oft solche Vorhersagen stimmen
  const st = k.sicherheit_stufe, sich = st && k.sicherheit_treffer != null
    ? ` <span class="lg-sicher lg-sicher-${esc(st)}" title="So sicher ist dieser Vorschlag (gemessen an früheren Drops): ${esc(st)}">● trifft etwa ${Math.max(1, Math.round(k.sicherheit_treffer / 10))} von 10</span>` : "";
  return `<div class="lg-kand"><span class="pz" title="${esc(k.stil || "")}">${pz}</span><span><code>${esc(decodeURI(k.url))}</code>${sich}</span>
    ${k.sitemap ? '<span class="chip" title="Diese Kaufseite steht schon in der gespeicherten Topps-Liste (Sitemap)">📍 in Topps-Liste</span>' : ""}
    <button class="mini kopie" data-kw="${esc(k.url)}" title="Link kopieren">📋</button>
    ${laender(k.url) || `<a class="mini" href="${esc(k.url)}" target="_blank" rel="noopener" title="Ausprobieren">↗ US</a>`}
    ${slug ? `<button class="mini lg-stimmt" data-slug="${esc(slug)}" data-var="${esc(variante)}" data-feld="${feld}" data-url="${esc(k.url)}" title="Dieser Link stimmt – als echten Link speichern (fließt ins Lernen ein)">✓ stimmt</button>` : "<span></span>"}</div>`;
}
function vorhersageBlock(v, slug) {
  return `<div class="lg-vor">
    <p class="small">Name im Link: <code>${esc(v.name)}</code> · Jahr: <code>${esc(v.jahr || "–")}</code> ·
      ${v.gelernt_aus ? `gelernt aus ${v.gelernt_aus} geprüften Kaufseiten` : "noch nichts gelernt – Standard-Annahmen (Datenbank zusammenführen!)"}</p>
    <div class="lg-vor-var"><b>Übersichtsseite</b>${v.uebersicht.map((k) => kandidat(k, slug, PRODUKT, "produktseite")).join("")}</div>
    ${v.varianten.filter((x) => !(x.case && lg.region === "eu")).map((x) => `<div class="lg-vor-var"><b>${esc(x.variante)}</b>${x.case ? ' <span class="chip chip-rot">Case</span>' : ""}
      ${x.hinweis ? `<span class="small"> · ${esc(x.hinweis)}</span>` : ""}
      ${(x[`kandidaten_${lg.region}`] || x.kandidaten).map((k) => kandidat(k, slug, x.variante, "kaufseite")).join("")}</div>`).join("")}
  </div>`;
}
async function neuErzeugen() {
  let titel = $("#lgNeuName").value.trim();
  const url = (titel.match(/https?:\/\/\S+/) || [""])[0];
  const name = url ? titel.replace(url, "").trim() : "";  // „Name + Link“: Überschrift der Seite mit eingefügt
  if (url) {  // Link der Vorstellungsseite -> Server sucht das Produkt (neueste Ausgabe der Serie)
    titel = name || decodeURIComponent(url.split("?")[0].replace(/\/+$/, "").split("/").pop()).replace(/[-_]+/g, " ");
  }
  const keywords = $("#lgNeuKw").value.split("\n").map((z) => z.trim()).filter(Boolean);
  let d;
  try { d = await post("../api/links/vorhersage", { titel, keywords, url, name }); }
  catch (e) { $("#lgNeuErgebnis").innerHTML = `<p class="small">⚠ ${esc(e.message)}</p>`; return; }
  const kw = d.aus_keywords;
  $("#lgNeuErgebnis").innerHTML
    = (kw ? `<p class="small">Aus den Keywords erkannt: <b>${esc(kw.varianten.join(", "))}</b>${!titel && kw.titel ? ` · Name: <b>${esc(kw.titel)}</b>` : ""}</p>` : "")
    + (d.hinweis_seite ? `<p class="small">⚠ ${esc(d.hinweis_seite)}</p>` : "")
    + (d.vorlage ? `<p class="small">Box-Varianten übernommen von: <b>${esc(d.vorlage.titel)}</b></p>` : "")
    + vorhersageBlock(d, null);
}
// Nur über EQL oder nur vor Ort: keine Kaufseite, also nichts vorherzusagen
const ohneKaufseite = (p) => /EQL|^nur /.test(p.verkauf || "") && !/Topps-Shop/.test(p.verkauf);
// Schon eingetragene Links statt der Vorhersage anzeigen
function mitBekannten(p) {
  const da = (url, bekannt = "vorhanden") => [{ url, bekannt }], l = p.links || {}, v = p.vorhersage, us = lg.region === "us";
  // Übersichtsseite: eingetragene der gewählten Region, sonst aus dem Release-Kalender (steht ein Drop dort, gibt es die Seite schon)
  const pe = l[PRODUKT] || {};
  const url = us ? pe.produktseite_us || (istUS(pe.produktseite) ? pe.produktseite : "") : (pe.produktseite && !istUS(pe.produktseite) ? pe.produktseite : "");
  const kal = ((us ? lg.daten.kalender_us : lg.daten.kalender) || []).find((t) => t.slug === p.slug && t.url && istUS(t.url) === us);
  return { ...v, uebersicht: url ? da(url) : kal ? da(kal.url, "aus dem Release-Kalender") : v.uebersicht,
    varianten: v.varianten.map((x) => {  // eingetragener Link der gewählten Region (Europa/USA getrennt)
      const e = l[x.variante] || {};
      const hier = us ? e.kaufseite_us || (istUS(e.kaufseite) ? e.kaufseite : "") : (e.kaufseite && !istUS(e.kaufseite) ? e.kaufseite : "");
      return hier ? { ...x, hinweis: "", kandidaten: da(hier), [`kandidaten_${lg.region}`]: da(hier) } : x;
    }) };
}
// Nächster Termin: Topps-Release-Kalender, sonst Cybersole bzw. Release der Drops-Datenbank
const naechster = (p) => (kalVon(p) ? kalVon(p).datum : p.drops.find((x) => x) || p.release || "");
function neuListe() {
  const neu = regionProdukte().filter((p) => (p.neu || kalVon(p)) && !ohneKaufseite(p) && !(lg.ohneBaseball && ausgeblendet(p.sport, p.titel)))
    .sort((a, b) => naechster(a).localeCompare(naechster(b)));
  $("#lgNeuListe").innerHTML = (!neu.length
    ? `<div class="lg-leer">Gerade sind keine kommenden Topps-Drops bekannt. Sobald neue im Kalender stehen (🔄 Aktualisieren), erscheinen sie hier mit vorhergesagten Links.</div>`
    : neu.map((p) => `<details class="lg-serie" data-key="n:${esc(p.slug)}" ${lg.offen.has(`n:${p.slug}`) ? "open" : ""}>
        <summary><span class="lg-dat" title="${esc((kalVon(p) || {}).text || "")}">${esc(datum(naechster(p)).slice(0, 6))}${kalVon(p) && kalVon(p).zeit ? ` ${esc(kalVon(p).zeit)}` : ""}</span>
          <span class="lg-name">${esc(p.name || p.titel)}</span><span class="lg-stat">${neuStatus(p)}</span></summary>
        <div class="lg-body">${p.vorhersage ? vorhersageBlock(mitBekannten(p), p.slug) : ""}</div></details>`).join(""))
    + vbListe();  // Kontrolle Vorbestell-Link = Release-Link: ganz unten (Nutzer 08.12.)
}
// Kurzer Status eines kommenden Drops: Vorbestellung (Release fehlt) / Link da / kommt noch
function neuStatus(p) {
  const s = sicht(p), i = vbInfo(s), k = kalVon(p);
  if (k && kalNeuesProdukt(k, [...(p.drops || []), p.release]))
    return `<span class="lg-offen-t" title="Topps nennt im Kalender kein Jahr („${esc(k.name)}“) und dieses Produkt ist schon früher erschienen – wohl ein neues Produkt auf derselben Topps-Seite. Bild bei Topps ansehen.">⚠ neues Produkt? prüfen</span>`;
  if (i && i.rel && i.rel > heuteSv()) return `<span class="lg-offen-t" title="Vorbestellung seit ${esc(datum(i.seit))} · Release ${esc(datum(i.rel))} steht aus">🛒 Vorbestellung · Release ${esc(datum(i.rel).slice(0, 6))}</span>`;
  if (kaufLinks(s) > 0) return `<span class="lg-ok-t" title="${kaufLinks(s)} von ${s.varianten.length} Boxen mit Kaufseite">✓ Link da</span>`;
  return `<span class="lg-grau-t" title="Noch nicht erschienen – Links kommen noch">⏳ kommt noch</span>`;
}
// ---------- Release-Kalender oben (kalender.js, gleiche Aufmachung wie auf der Drops-Seite) ----------
// Klick auf ein Produkt öffnet es wie unten in der Liste (eigener Merker „k:“, damit die Liste nicht mit aufklappt)
function kalenderZeigen() {
  const je = new Map(lg.alleProdukte.map((p) => [p.slug, p]));
  const sport = $("#lgSport").value;
  const termine = ((lg.region === "us" ? lg.daten.kalender_us : lg.daten.kalender) || []).map((t) => (je.has(t.slug) ? t : { ...t, slug: null }))
    .filter((t) => { const p = je.get(t.slug); return p ? (!sport || p.sport === sport) && !(!sport && lg.ohneBaseball && ausgeblendet(p.sport, p.titel)) : !sport; });
  $("#lgKalender").innerHTML = kalHtml(termine, {
    klasse: () => "lg-kal-prod",
    mehr: "Links ansehen",
    herkunft: `Termine von Topps ${lg.region === "us" ? "USA" : "Europa"}`,
    verdacht: (t) => { const p = je.get(t.slug); return p && kalNeuesProdukt(t, [...(p.drops || []), p.release]); },
    name: (t) => (je.get(t.slug) || {}).name || t.name,
    zusatz: (t) => { const p = je.get(t.slug); if (!p) return ""; const s = sicht(p);
      return `<small class="lg-grau">🔗 ${kaufLinks(s)}/${s.varianten.length} Kaufseiten ${lg.region === "us" ? "USA" : "Europa"}</small>`; },
  });
}
// Zahlen oben: nur die gewählte Region, dazu wie viele es nur im anderen Shop gibt
function standZeigen() {
  const us = lg.region === "us", hier = regionProdukte(), s = hier.map(sicht);
  const serien = new Set(hier.map((p) => p.serie)).size, varianten = s.reduce((a, p) => a + p.varianten.length, 0), kauf = s.reduce((a, p) => a + kaufLinks(p), 0);
  const ueb = s.filter((p) => ((p.links || {})[PRODUKT] || {}).produktseite).length, anders = lg.alleProdukte.length - hier.length;
  $("#lgStand").textContent = `${us ? "USA" : "Europa"}: ${serien} Serien · ${hier.length} Produkte · ${varianten} Box-Varianten · Links: ${kauf} Kaufseiten, ${ueb} Übersichtsseiten`
    + (anders ? ` · ${anders} weitere Produkte gibt es nur in ${us ? "Europa" : "den USA"}` : "")
    + (lg.daten.stand ? ` · Cybersole ${datum(lg.daten.stand)} ${lg.daten.stand.slice(11, 16)}` : "");
}
function bereichZeigen() {
  $$(".lg-bereich button").forEach((b) => b.classList.toggle("an", b.dataset.bereich === lg.bereich));
  $("#lgBereichNeu").hidden = lg.bereich !== "neu";
  $("#lgBereichVergangen").hidden = lg.bereich !== "vergangen";
}

// ---------- Laden / Aktualisieren ----------
async function laden() {
  const r = await fetch("../api/links");
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `Fehler ${r.status}`);
  lg.daten = await r.json();
  lg.alleProdukte = lg.daten.serien.flatMap((s) => s.produkte);
  const sporte = [...new Set(lg.daten.serien.map((s) => s.sport))].sort();
  const altSport = $("#lgSport").value;
  $("#lgSport").innerHTML = `<option value="">Alle Sportarten</option>` + sporte.map((x) => `<option>${esc(x)}</option>`).join("");
  $("#lgSport").value = altSport;
  standZeigen();
  // „Auswertung der Link-Struktur“ wird nicht mehr angezeigt (Nutzer 08.12.: braucht er nicht)
  kalenderZeigen();
  zeigen();
  neuListe();
  bereichZeigen();
}

// Gleicher Lauf wie „Aktualisieren“ auf der Drops-Seite (Topps Deutschland + USA, Odds, Sammlerseiten, Cybersole) –
// mit derselben Quellen-Auswahl (dort gespeichert); nur die Anzeige ist hier eine andere.
const AB_QUELLEN = ["boxen", "seiten", "us_boxen", "us_seiten", "odds", "sammler", "cybersole"];
async function aktualisieren() {
  const b = $("#lgAktualisieren");
  try { await aktualisierenLauf(b); } catch (e) { toast(`Fehler: ${e.message}`, true); }
  b.disabled = false;
  b.textContent = "🔄 Aktualisieren";
}
async function aktualisierenLauf(b) {
  const post = (url, daten) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(daten) })
    .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `Fehler ${r.status}`); return r.json(); });
  let stand = await fetch("../api/drops/abgleich").then((r) => r.json());
  if (!stand.ergebnis.laeuft) {
    const q = AB_QUELLEN.filter((k) => localStorage.getItem("abAus_" + k) !== "1");
    // Fenster sofort öffnen (Chrome erlaubt das nur direkt beim Klick)
    const shop = q.includes("boxen") || q.includes("seiten"), us = q.includes("us_boxen") || q.includes("us_seiten"), odds = q.includes("odds");
    const topps = shop || us || odds ? window.open("about:blank", "_blank") : null;
    const cyber = q.includes("cybersole") ? window.open("about:blank", "_blank") : null;
    try { await post("../api/drops/abgleich", { quellen: q }); } catch (e) { [topps, cyber].forEach((f) => f && f.close()); toast(e.message, true); return; }
    if (topps) topps.location = shop ? "https://de.topps.com/#pa-sync" : us ? "https://www.topps.com/#pa-sync" : "https://www.topps.com/pages/odds#pa-sync";
    if (cyber) cyber.location = "https://cybersole.io/dashboard/releases#pa-sync";
    if ((shop || us || odds) && !topps || q.includes("cybersole") && !cyber) toast("Chrome hat ein Fenster blockiert. Bitte Pop-ups für diese Seite erlauben.", true);
  }
  b.disabled = true;
  if (window.paFortschrittZeigen) window.paFortschrittZeigen();  // Fortschritt unten rechts immer zeigen (auch wenn vorher geschlossen)
  for (let i = 0; i < 1080; i++) {  // bis zu 3 Stunden (Topps: 30 s Pause je Seite)
    await new Promise((r) => setTimeout(r, i ? 10000 : 3000));
    try { stand = await fetch("../api/drops/abgleich").then((r) => r.json()); } catch { continue; }  // HQ kurz weg
    const l = stand.ergebnis.lauf || {};
    const jetzt = (l.quellen || []).find((k) => !(l.fertig || {})[k]);
    b.textContent = jetzt ? `⏳ ${(l.status || {})[jetzt] || stand.alter.namen[jetzt] + " …"}` : "⏳ …";
    if (!stand.ergebnis.laeuft) break;
  }
  await laden();
  const abbruch = (stand.ergebnis.lauf || {}).abbruch;
  toast(abbruch ? "⚠ Abgebrochen – Grund im Fenster unten rechts" : stand.ergebnis.laeuft ? "Die Aktualisierung läuft noch – Fortschritt unten rechts" : "Aktualisiert", !!abbruch);
}

// ---------- Ereignisse ----------
$("#lgSuche").addEventListener("input", zeigen);
$("#lgSport").addEventListener("change", () => { kalenderZeigen(); zeigen(); });
kalBinden($("#lgKalender"));  // Datumsstreifen, Blättern, Countdown
try { lg.filter = localStorage.getItem("lgFilter") || ""; lg.eql = localStorage.getItem("lgEql") || "zeigen"; } catch { lg.filter = ""; lg.eql = "zeigen"; }
document.querySelectorAll(".lg-eql-seg button").forEach((b) => b.addEventListener("click", () => {
  lg.eql = b.dataset.eql;
  try { localStorage.setItem("lgEql", lg.eql); } catch { /* egal */ }
  zeigen();
}));
if (!FILTER.some(([f]) => f === lg.filter)) lg.filter = "";
$("#lgFilter").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-filter]");
  if (!b) return;
  lg.filter = b.dataset.filter;
  try { localStorage.setItem("lgFilter", lg.filter); } catch { /* egal */ }
  zeigen();
});
// Baseball & WWE werden seit 06.12. wieder angezeigt (Nutzerwunsch), der Schalter ist entfernt
$$(".lg-region button").forEach((b) => b.addEventListener("click", () => { lg.region = b.dataset.shop; merken(); standZeigen(); kalenderZeigen(); zeigen(); neuListe(); }));
$$(".lg-seg button").forEach((b) => b.addEventListener("click", () => { lg.ansicht = b.dataset.ansicht; merken(); zeigen(); }));
document.addEventListener("toggle", (e) => {
  const d = e.target;
  if (d.classList && d.classList.contains("lg-kal-prod")) {  // Kalender-Eintrag: Produkt wie in der Liste, schon aufgeklappt
    const kb = d.querySelector(".kal-body"), p = lg.alleProdukte.find((x) => x.slug === d.dataset.slug);
    if (d.open && p) kb.innerHTML = produkt(sicht(p), p.titel).replace('data-key="p:', 'open data-key="k:');
    return;
  }
  if (!d.dataset || !d.dataset.key) return;
  if (d.open) lg.offen.add(d.dataset.key); else lg.offen.delete(d.dataset.key);
  merken();
}, true);
document.addEventListener("change", async (e) => {
  const inp = e.target;
  if (inp.classList.contains("lg-preis")) {  // Retailpreis speichern (erscheint auf der Drops-Seite an der Box)
    try {
      const wert = inp.value.trim() || null;
      const d = await post("../api/links/preis", { slug: inp.dataset.slug, variante: inp.dataset.var, region: lg.region,
        [lg.region === "us" ? "preis_usd" : "preis_eur"]: wert });
      const p = lg.alleProdukte.find((x) => x.slug === inp.dataset.slug);
      if (p) p.links = d.links || {};
      inp.classList.remove("agent");
      inp.classList.toggle("ok", !!inp.value.trim());
      toast(inp.value.trim() ? "Preis gespeichert" : "Preis gelöscht");
    } catch (err) { toast(err.message, true); }
    return;
  }
  if (!inp.classList.contains("lg-link")) return;
  try {
    const d = await post("../api/links/eintrag", { slug: inp.dataset.slug, variante: inp.dataset.var, feld: inp.dataset.feld, url: inp.value.trim(),
      region: lg.region });
    const p = lg.alleProdukte.find((x) => x.slug === inp.dataset.slug);
    if (p) p.links = d.links || {};
    toast(inp.value.trim() ? "Link gespeichert" : "Link gelöscht");
    zeigen();
  } catch (err) { toast(err.message, true); }
});
document.addEventListener("click", async (e) => {
  const k = e.target.closest(".kopie");
  if (k) {
    try { await navigator.clipboard.writeText(k.dataset.kw); toast("Kopiert"); } catch { prompt("Kopieren:", k.dataset.kw); }
    return;
  }
  const eq = e.target.closest(".lg-eql");
  if (eq) {  // Box über EQL verkauft? (Nutzer legt fest)
    e.preventDefault();
    try {
      const d = await post("../api/links/eql", { slug: eq.dataset.slug, variante: eq.dataset.var, wert: eq.dataset.wert === "true" });
      const p = lg.alleProdukte.find((x) => x.slug === eq.dataset.slug);
      if (p) p.links = d.links || {};
      toast(eq.dataset.wert === "true" ? "Als EQL markiert" : "Als „kein EQL“ markiert");
      zeigen();
    } catch (err) { toast(err.message, true); }
    return;
  }
  const st = e.target.closest(".lg-st");
  if (st) {  // Arbeitsstand: ✓ gecheckt / ✗ nicht möglich (nochmal klicken = zurücksetzen)
    try {
      const d = await post("../api/links/status", { slug: st.dataset.slug, variante: st.dataset.var, status: st.dataset.status, region: lg.region });
      const p = lg.alleProdukte.find((x) => x.slug === st.dataset.slug);
      if (p) p.links = d.links || {};
      zeigen();
    } catch (err) { toast(err.message, true); }
    return;
  }
  const ne = e.target.closest(".lg-name-edit");
  if (ne) {  // Namen wie bei Topps eintragen (leer = zurück auf automatisch)
    e.preventDefault();
    const n = prompt("Name so, wie Topps das Produkt nennt (leer = automatisch):", ne.dataset.name);
    if (n === null) return;
    try {
      const d = await post("../api/links/name", { slug: ne.dataset.slug, name: n.trim(), quelle: "nutzer" });
      const p = lg.alleProdukte.find((x) => x.slug === ne.dataset.slug);
      if (p) { p.links = d.links || {}; p.name = n.trim() || p.titel; p.name_quelle = n.trim() ? "nutzer" : "collector"; }
      toast("Name gespeichert");
      zeigen();
    } catch (err) { toast(err.message, true); }
    return;
  }
  const stimmt = e.target.closest(".lg-stimmt");
  if (stimmt) {  // vorhergesagter Link war richtig -> als echten Link speichern (wird beim Zusammenführen gelernt)
    try {
      const d = await post("../api/links/eintrag", { slug: stimmt.dataset.slug, variante: stimmt.dataset.var, feld: stimmt.dataset.feld, url: stimmt.dataset.url });
      const p = lg.alleProdukte.find((x) => x.slug === stimmt.dataset.slug);
      if (p) p.links = d.links || {};
      stimmt.textContent = "✓ gespeichert";
      stimmt.disabled = true;
      toast("Als echter Link gespeichert");
    } catch (err) { toast(err.message, true); }
    return;
  }
  const us = e.target.closest("button.lg-nurus");
  if (us) {
    try {
      const d = await post("../api/links/nurus", { slug: us.dataset.slug, variante: us.dataset.var, region: us.dataset.region, wert: !us.classList.contains("an") });
      const p = lg.alleProdukte.find((x) => x.slug === us.dataset.slug);
      if (p) p.links = d.links || {};
      toast(us.classList.contains("an") ? `Markierung „nur ${us.dataset.region.toUpperCase()}“ entfernt` : `Als „nur ${us.dataset.region.toUpperCase()}“ markiert`);
      zeigen();
    } catch (err) { toast(err.message, true); }
    return;
  }
  const ok = e.target.closest(".lg-ok");
  if (ok) {
    try {
      const d = await post("../api/links/bestaetigen", { slug: ok.dataset.slug, variante: ok.dataset.var, feld: ok.dataset.feld });
      const p = lg.alleProdukte.find((x) => x.slug === ok.dataset.slug);
      if (p) p.links = d.links || {};
      toast("Als geprüft markiert");
      zeigen();
    } catch (err) { toast(err.message, true); }
  }
});
$("#lgAktualisieren").addEventListener("click", aktualisieren);
$("#lgZusammen").addEventListener("click", async () => {
  const b = $("#lgZusammen");
  b.disabled = true;
  try {
    const a = await post("../api/links/zusammenfuehren");
    toast(`Datenbank zusammengeführt${a && a.links ? ` – ${a.links} Links ausgewertet` : ""}`);
  } catch (err) { toast(err.message, true); }
  b.disabled = false;
});
$("#lgNeuLos").addEventListener("click", () => neuErzeugen().catch((err) => toast(err.message, true)));
$("#lgNeuName").addEventListener("keydown", (e) => { if (e.key === "Enter") neuErzeugen().catch((err) => toast(err.message, true)); });
$$(".lg-bereich button").forEach((b) => b.addEventListener("click", () => { lg.bereich = b.dataset.bereich; merken(); bereichZeigen(); }));
laden().catch((err) => { $("#lgListe").innerHTML = `<div class="lg-leer">Fehler beim Laden: ${esc(err.message)}</div>`; });
