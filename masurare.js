// Măsurarea conversiilor: evenimente în window.dataLayer, citite de un instrument de analytics DOAR după aprobare.
// Acum nu trimite nimic nicăieri și nu pune cookie-uri. Pe 127.0.0.1/localhost le ține și în sessionStorage, pentru teste.
// Evenimente: vizualizare_pagina, cta_click (cta), simulare_deschisa (prin cta_click), formular_inceput,
// formular_invalid, formular_trimis, formular_eroare.
(function () {
  window.dataLayer = window.dataLayer || [];
  var local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  window.masurare = function (nume, date) {
    var e = {event: nume, pagina: location.pathname, la: new Date().toISOString()};
    for (var k in (date || {})) e[k] = date[k];
    window.dataLayer.push(e);
    if (local) {
      try {
        var l = JSON.parse(sessionStorage.getItem('masurare_test') || '[]');
        l.push(e);
        sessionStorage.setItem('masurare_test', JSON.stringify(l));
      } catch (_) { /* fara sessionStorage, doar dataLayer */ }
    }
  };
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('[data-ev]');
    if (a) window.masurare('cta_click', {cta: a.getAttribute('data-ev')});
  });
  var sursa = 'direct';
  try { if (document.referrer) sursa = new URL(document.referrer).hostname; } catch (_) { /* referrer invalid */ }
  var p = new URLSearchParams(location.search);
  window.masurare('vizualizare_pagina', {sursa: sursa, utm_source: p.get('utm_source') || '', utm_campaign: p.get('utm_campaign') || ''});
})();
