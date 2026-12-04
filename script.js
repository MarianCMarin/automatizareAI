// ============================================
// NAV SCROLL BEHAVIOR
// ============================================
const nav = document.getElementById('nav');

window.addEventListener('scroll', () => {
  if (window.scrollY > 50) {
    nav.classList.add('nav--scrolled');
  } else {
    nav.classList.remove('nav--scrolled');
  }
});

// ============================================
// INTERSECTION OBSERVER — FADE IN
// ============================================
const fadeEls = document.querySelectorAll('.fade-in');

const observer = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      observer.unobserve(entry.target);
    }
  });
}, { threshold: 0.1 });

fadeEls.forEach(el => observer.observe(el));

// Handlerul vechi pe #contact-form a fost sters (4.12.2026): elementul nu exista in nicio pagina; formularul real
// (#contactForm, EmailJS) e in index.html. Acest fisier nu e incarcat de nicio pagina.

// ============================================
// SMOOTH SCROLL PENTRU ANCORE INTERNE
// ============================================
document.querySelectorAll('a[href^="#"]').forEach(anchor => {
  anchor.addEventListener('click', function (e) {
    const target = document.querySelector(this.getAttribute('href'));
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
});
