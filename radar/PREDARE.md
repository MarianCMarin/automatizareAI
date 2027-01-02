# Radar: predare

Aplicație de telefon (PWA): https://mariancmarin.github.io/automatizareAI/radar/

- Cerința lui Marian (2027-01-02): postările vin singure, cu link și comentariu; el doar apasă și trimite. Doar Facebook, de pe profilul personal. Agentul caută și grupurile, în toată România, nu doar pe cele în care e el.
- Trei ecrane: **Clienți** (cer un serviciu cu AI sau editare video), **Discuții AI**, **Grupuri**.
- „Copiază și deschide” copiază comentariul, deschide postarea și o trece la „Trimise azi”. Lipitul și Trimite rămân la Marian.
- Lista vine din `radar-cloud/` (citește README-ul lui). Cheia e cea de la Regizor (`cloudKey` în localStorage).
- Fără internet arată ultima listă; ce ai apăsat pleacă la următoarea legătură.
- Versiunea veche, cu căutări manuale pe 4 rețele, a fost scoasă; rămâne în istoricul git (PR #62, #63).
