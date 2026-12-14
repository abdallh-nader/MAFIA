// Floating particles (dust motes and embers). Lightweight, paused when hidden or when reduced motion is on.
let style = 'dust';
export const setParticleStyle = (s) => { style = s || 'dust'; };
export function startParticles(canvas) {
  const ctx = canvas.getContext('2d');
  const reduced = () => document.documentElement.classList.contains('reduce-motion');
  let w = 0, h = 0, dpr = 1, parts = [], raf = 0, last = 0;
  const count = () => (window.innerWidth < 700 ? 26 : 50);
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    parts = Array.from({ length: count() }, spawn); parts.style = style;
  }
  function spawn() {
    const ember = style === 'ember' ? Math.random() < 0.6 : style === 'dust' ? Math.random() < 0.15 : false;
    const base = { x: Math.random() * w, y: Math.random() * h, a: 0.15 + Math.random() * 0.5, ember, ph: Math.random() * 6.28 };
    if (style === 'rain') return { ...base, r: 0.8, len: 10 + Math.random() * 14, vx: -0.6, vy: 6 + Math.random() * 4, a: 0.1 + Math.random() * 0.25 };
    if (style === 'snow') return { ...base, r: 1 + Math.random() * 2, vx: (Math.random() - 0.5) * 0.4, vy: 0.3 + Math.random() * 0.7, a: 0.3 + Math.random() * 0.5 };
    return { ...base, r: ember ? 1.2 + Math.random() * 1.4 : 0.6 + Math.random() * 1.2, vx: (Math.random() - 0.5) * 0.12, vy: -(0.05 + Math.random() * (ember ? 0.4 : 0.15)) };
  }
  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    if (t - last < 33) return; last = t;
    ctx.clearRect(0, 0, w, h);
    if (reduced()) return;
    if (parts.style !== style) { parts = Array.from({ length: count() }, spawn); parts.style = style; }
    const down = style === 'rain' || style === 'snow';
    for (const p of parts) {
      p.x += p.vx + (style === 'rain' ? 0 : Math.sin(t / 2000 + p.ph) * 0.12); p.y += p.vy;
      if (down && p.y > h + 20) { p.y = -20; p.x = Math.random() * w; }
      if (!down && p.y < -5) { p.y = h + 5; p.x = Math.random() * w; }
      if (p.x < -5) p.x = w + 5; if (p.x > w + 5) p.x = -5;
      const tw = 0.6 + 0.4 * Math.sin(t / 700 + p.ph);
      if (style === 'rain') { ctx.strokeStyle = `rgba(190,215,235,${p.a})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.vx * 2, p.y - p.len); ctx.stroke(); continue; }
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283);
      ctx.fillStyle = p.ember ? `rgba(226,120,60,${p.a * tw})` : `rgba(242,237,228,${p.a * 0.6 * tw})`;
      ctx.fill();
    }
  }
  window.addEventListener('resize', resize);
  resize(); raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
}
