// Helle oder dunkle Ansicht. Wird in jeder Seite ganz oben geladen, damit beim Öffnen nichts aufblitzt.
// Die Wahl steht nur in diesem Browser (localStorage „hqFarbe“). Ohne Wahl bleibt es dunkel.
(() => {
  const setzen = () => {
    let hell = false;
    try { hell = localStorage.getItem("hqFarbe") === "hell"; } catch (e) { /* Speicher gesperrt: dunkel */ }
    if (hell) document.documentElement.dataset.farbe = "hell"; else delete document.documentElement.dataset.farbe;
  };
  setzen();
  window.addEventListener("storage", (e) => { if (e.key === "hqFarbe" || e.key === null) setzen(); });  // eingebettete Seiten ziehen sofort mit
  window.farbeWechseln = () => {
    const hell = document.documentElement.dataset.farbe !== "hell";
    try { localStorage.setItem("hqFarbe", hell ? "hell" : "dunkel"); } catch (e) { /* dann gilt es nur, bis neu geladen wird */ }
    if (hell) document.documentElement.dataset.farbe = "hell"; else delete document.documentElement.dataset.farbe;
    return hell;
  };
})();
