(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const revealTargets = document.querySelectorAll('.sec-banner, .hero-copy, .hero-card, .about > div:nth-child(2), .impact-item, .work-card, .role, .stack-grid article');

  revealTargets.forEach((item) => item.classList.add('reveal'));
  if (reduceMotion || !('IntersectionObserver' in window)) {
    revealTargets.forEach((item) => item.classList.add('is-visible'));
  } else {
    document.documentElement.classList.add('motion-ready');
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.14, rootMargin: '0px 0px -28px 0px' });
    revealTargets.forEach((item) => revealObserver.observe(item));
  }

  const counters = document.querySelectorAll('.counter[data-count]');
  const formatNumber = (number) => Math.round(number).toLocaleString('en-US');
  const animateCounter = (el) => {
    if (el.dataset.animated) return;
    el.dataset.animated = 'true';
    const target = Number(el.dataset.count);
    const prefix = el.dataset.prefix || '';
    const suffix = el.dataset.suffix || '';
    if (reduceMotion || !Number.isFinite(target)) {
      el.textContent = `${prefix}${formatNumber(target)}${suffix}`;
      return;
    }
    const duration = 950;
    const start = performance.now();
    const tick = (now) => {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = `${prefix}${formatNumber(target * eased)}${suffix}`;
      if (progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  if ('IntersectionObserver' in window && !reduceMotion) {
    const counterObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        animateCounter(entry.target);
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.6 });
    counters.forEach((counter) => counterObserver.observe(counter));
  } else {
    counters.forEach(animateCounter);
  }

  const typewriter = document.querySelector('.typewriter');
  if (!typewriter || reduceMotion) return;
  const phrases = (typewriter.dataset.phrases || '').split('|').filter(Boolean);
  if (phrases.length < 2) return;
  let phraseIndex = 0;
  let charIndex = phrases[0].length;
  let deleting = true;
  const type = () => {
    const phrase = phrases[phraseIndex];
    if (deleting) {
      charIndex -= 1;
      typewriter.textContent = phrase.slice(0, Math.max(0, charIndex));
      if (charIndex <= 0) {
        deleting = false;
        phraseIndex = (phraseIndex + 1) % phrases.length;
        window.setTimeout(type, 360);
        return;
      }
      window.setTimeout(type, 38);
      return;
    }
    charIndex += 1;
    typewriter.textContent = phrases[phraseIndex].slice(0, charIndex);
    if (charIndex >= phrases[phraseIndex].length) {
      deleting = true;
      window.setTimeout(type, 2100);
      return;
    }
    window.setTimeout(type, 62);
  };
  window.setTimeout(type, 2400);
})();
