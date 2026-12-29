// Scroll reveals. Progressive enhancement only.
(function () {
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('motion-on');

  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (en.isIntersecting) {
        en.target.classList.add('in');
        io.unobserve(en.target);
      }
    });
  }, { threshold: 0.12 });

  // Called after each render. Siblings stagger by 80ms, max six steps.
  window.initReveal = function () {
    document.querySelectorAll('.reveal:not(.in)').forEach(function (el) {
      if (el.closest('nav, header, .drawer, .checkout, .dialog, .toasts')) return;
      var siblings = el.parentElement ? Array.prototype.filter.call(el.parentElement.children, function (c) {
        return c.classList.contains('reveal');
      }) : [];
      var i = Math.max(0, siblings.indexOf(el));
      el.style.transitionDelay = Math.min(i, 6) * 80 + 'ms';
      io.observe(el);
    });
  };
  window.initReveal();
})();
