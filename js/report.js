// Weekrapport als plaatje. Wordt op dit toestel getekend; er gaat niets naar een server.
import * as I from './insight.js';
import { cfg } from './config.js';
import { num, clock, dur, big } from './ui.js';
import { grade } from './charts.js';
export async function weekCard(x) {
  const W = 1080, H = 1350, P = 84, c = document.createElement('canvas'), g = c.getContext('2d'), css = getComputedStyle(document.documentElement), v = n => css.getPropertyValue(n).trim(); c.width = W; c.height = H;
  const end = I.addDays(x.today(), -7 * x.back), w = I.week(x.days, end, x.settings.need * 60), dm = d => d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' }), ink = '#f1f4f2', soft = '#aebbb5', color = { good: '#58c497', mid: '#e6b953', low: '#e8705a' };
  const font = (size, weight = 400) => { g.font = `${weight} ${size}px ${v('--ui') || 'sans-serif'}`; }, text = (t, X, Y, fill = ink, align = 'left') => { g.fillStyle = fill; g.textAlign = align; g.fillText(t, X, Y); };
  g.fillStyle = '#0b100f'; g.fillRect(0, 0, W, H); const glow = g.createRadialGradient(W * 0.72, 120, 40, W * 0.72, 120, 1150); glow.addColorStop(0, v('--d1') || '#1b4a3e'); glow.addColorStop(1, 'transparent'); g.fillStyle = glow; g.fillRect(0, 0, W, H);
  font(38, 500); text(cfg.naam, P, 118); font(34); text(`${dm(w.from)} tot ${dm(w.to)}`, W - P, 118, soft, 'right');
  const avg = w.now.herstel == null ? '–' : String(Math.round(w.now.herstel)); font(290, 200); text(avg, P - 14, 420); const wide = g.measureText(avg).width; font(84, 300); if (avg !== '–') text('%', P + wide - 4, 420, soft); font(38); text('gemiddeld herstel', P, 482, soft);
  const names = w.scores.map((_, i) => I.addDays(w.from, i).toLocaleDateString('nl-NL', { weekday: 'short' }).slice(0, 2)), L = 300, step = (W - P - L) / 7;
  const rows = [['Herstel', w.scores, 100, q => q, q => color[grade(q)]], ['Slaap', w.sleeps, x.settings.need * 72, clock, () => '#9b7fe0'], ['Belasting', w.loads, 21, q => Math.round(q), () => v('--hand') || '#ecca88']];
  rows.forEach(([name, vals, top, fmt, fill], r) => {
    const y = 690 + r * 168; font(34); text(name, P, y, soft); g.fillStyle = '#ffffff1f'; g.fillRect(L, y + 10, W - P - L, 2);
    vals.forEach((q, i) => { if (q == null) return; const h = Math.max(8, 96 * Math.min(1, q / top)), X = L + i * step + step / 2; g.fillStyle = fill(q); g.beginPath(); g.roundRect(X - 21, y + 8 - h, 42, h, [10, 10, 0, 0]); g.fill(); font(26); text(String(fmt(q)), X, y - h - 6, ink, 'center'); });
  });
  font(30); names.forEach((n, i) => text(n, L + i * step + step / 2, 1080, soft, 'center'));
  const cells = [['Slaap', w.now.slaap == null ? '–' : clock(w.now.slaap)], ['HRV', w.now.hrv == null ? '–' : `${Math.round(w.now.hrv)} ms`], ['Rustpols', w.now.rhr == null ? '–' : Math.round(w.now.rhr)], w.now.stappen ? ['Stappen', big(w.now.stappen)] : ['Trainingen', w.workouts.length]];
  cells.forEach(([n, q], i) => { const X = P + i * (W - 2 * P) / 4; font(54, 300); text(String(q), X, 1214); font(30); text(n, X, 1262, soft); });
  const blob = await new Promise(ok => c.toBlob(ok, 'image/png')); return new File([blob], `week-${w.to.getFullYear()}-${w.to.getMonth() + 1}-${w.to.getDate()}.png`, { type: 'image/png' });
}
