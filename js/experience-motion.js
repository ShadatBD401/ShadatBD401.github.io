/* Lightweight progressive enhancement. Does not own or alter application data. */
(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const selectors = [
    '.section-header', '.hero-content', '.hero-terminal', '.about-card', '.info-card',
    '.experience-card', '.skill-card', '.project-card', '.certification-card',
    '.research-card', '.education-card', '.learning-card', '.note-card',
    '.contact-form-container', '.mspeed-card', '.dash-hero', '.stats-grid > *',
    '.dash-panel', '.va-kpi', '.va-panel'
  ].join(',');
  const observer = !reduceMotion && 'IntersectionObserver' in window
    ? new IntersectionObserver(entries => entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      }), { threshold: 0.08, rootMargin: '0px 0px -36px 0px' })
    : null;
  const decorate = root => {
    if (!root || !root.querySelectorAll) return;
    const nodes = [];
    if (root.matches && root.matches(selectors)) nodes.push(root);
    nodes.push(...root.querySelectorAll(selectors));
    nodes.forEach((node, index) => {
      if (node.dataset.motion) return;
      node.dataset.motion = 'rise';
      if (reduceMotion) { node.classList.add('is-visible'); return; }
      node.style.transitionDelay = (Math.min(index % 5, 4) * 55) + 'ms';
      observer && observer.observe(node);
      if (!observer) node.classList.add('is-visible');
    });
  };
  const start = () => {
    decorate(document);
    const stats = document.getElementById('statsGrid');
    if (stats && 'MutationObserver' in window) {
      new MutationObserver(() => decorate(stats)).observe(stats, { childList:true, subtree:true });
    }
    const analytics = document.getElementById('page-visitor-analytics');
    if (analytics && 'MutationObserver' in window) {
      new MutationObserver(() => decorate(analytics)).observe(analytics, { childList:true, subtree:true });
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once:true });
  else start();
})();
