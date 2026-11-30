/**
 * Fondo ambiental animado con orbes luminosos en glassmorphism oscuro.
 */
export function initAmbientCanvas(canvasId = 'ambient-canvas') {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return () => {};

  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const orbs = [
    { xRatio: 0.18, yRatio: 0.22, rRatio: 0.36, vx: 0.00018, vy: 0.00012, color: '99, 102, 241', alpha: 0.22 },
    { xRatio: 0.82, yRatio: 0.28, rRatio: 0.32, vx: -0.00015, vy: 0.00016, color: '6, 182, 212', alpha: 0.18 },
    { xRatio: 0.52, yRatio: 0.78, rRatio: 0.38, vx: 0.00011, vy: -0.00014, color: '16, 185, 129', alpha: 0.14 }
  ];

  let width = 0;
  let height = 0;
  let rafId = null;
  let lastTime = performance.now();

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function renderFrame(dt) {
    ctx.clearRect(0, 0, width, height);
    const baseSize = Math.max(width, height);

    for (const orb of orbs) {
      if (!prefersReducedMotion) {
        orb.xRatio += orb.vx * (dt / 16.67);
        orb.yRatio += orb.vy * (dt / 16.67);

        if (orb.xRatio < 0.05 || orb.xRatio > 0.95) orb.vx *= -1;
        if (orb.yRatio < 0.05 || orb.yRatio > 0.95) orb.vy *= -1;
      }

      const cx = orb.xRatio * width;
      const cy = orb.yRatio * height;
      const radius = orb.rRatio * baseSize;

      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      grad.addColorStop(0, `rgba(${orb.color}, ${orb.alpha})`);
      grad.addColorStop(0.55, `rgba(${orb.color}, ${orb.alpha * 0.32})`);
      grad.addColorStop(1, `rgba(${orb.color}, 0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function tick(now) {
    const dt = Math.min(now - lastTime, 64);
    lastTime = now;
    renderFrame(dt);
    if (!prefersReducedMotion) {
      rafId = window.requestAnimationFrame(tick);
    }
  }

  const onResize = () => {
    resize();
    if (prefersReducedMotion) {
      renderFrame(0);
    }
  };

  resize();
  renderFrame(0);

  if (!prefersReducedMotion) {
    rafId = window.requestAnimationFrame(tick);
  }

  window.addEventListener('resize', onResize, { passive: true });

  return () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
    }
    window.removeEventListener('resize', onResize);
  };
}
