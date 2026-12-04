// Măsurarea conversiilor: evenimente în window.dataLayer și, dacă UMAMI.id e completat, trimise și la Umami Cloud.
// Umami nu pune cookie-uri și nu colectează date personale. Cât timp UMAMI.id e gol, nu pleacă nimic nicăieri.
// Pe 127.0.0.1/localhost Umami nu se încarcă niciodată; evenimentele stau în sessionStorage, pentru teste.
// Evenimente: vizualizare_pagina, cta_click (cta), simulare_deschisa (prin cta_click), formular_inceput,
// formular_invalid, formular_trimis, formular_eroare, formular_spam.
(function () {
  // ID-ul site-ului din dashboard-ul Umami (Settings > Websites > Tracking code). Domeniile: cele pe care rulează site-ul.
  var UMAMI = {
    id: '',
    src: 'https://cloud.umami.is/script.js',
    domenii: 'mariancmarin.github.io'
  };

  window.dataLayer = window.dataLayer || [];
  var local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  var activ = !!UMAMI.id && !local;
  var coada = [];

  function laUmami(nume, date) {
    if (!activ || nume === 'vizualizare_pagina') return; // vizitele le numără Umami singur
    if (window.umami && typeof window.umami.track === 'function') window.umami.track(nume, date);
    else coada.push([nume, date]);
  }

  if (activ) {
    var s = document.createElement('script');
    s.defer = true;
    s.src = UMAMI.src;
    s.setAttribute('data-website-id', UMAMI.id);
    s.setAttribute('data-domains', UMAMI.domenii);
    s.onload = function () {
      while (coada.length && window.umami) { var c = coada.shift(); window.umami.track(c[0], c[1]); }
    };
    document.head.appendChild(s);
  }

  window.masurare = function (nume, date) {
    var e = {event: nume, pagina: location.pathname, la: new Date().toISOString()};
    var trimis = {};
    for (var k in (date || {})) { e[k] = date[k]; trimis[k] = String(date[k]).slice(0, 400); }
    window.dataLayer.push(e);
    laUmami(nume, trimis);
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
