"use strict";
// Nur für die Drops-Seite der Freunde-Fassung: Hilfsfunktionen, die drops.js sonst aus app.js bekommt.
// (Der Link-Generator hat eigene in links.js – deshalb getrennt.)
// Hilfsfunktionen, die drops.js sonst aus app.js bekommt
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// api(), toast(), guard() wie in app.js (für drops.js)
async function api(method, url, body) {
  const r = await fetch(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null;
  try { j = await r.json(); } catch { /* leer */ }
  if (!r.ok) throw new Error((j && j.detail) || `Fehler ${r.status}`);
  return j;
}
function toast(msg, err) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg; t.className = err ? "err" : ""; t.hidden = false;
  clearTimeout(t._t); t._t = setTimeout(() => (t.hidden = true), err ? 6000 : 3000);
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

