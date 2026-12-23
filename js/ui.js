// Bouwstenen die alle schermen gebruiken.
export const num = v => String(v).replace('.', ','), big = v => Math.round(v).toLocaleString('nl-NL');
export const time = t => new Date(t * 1000).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
export const day = t => new Date(t * 1000).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
export const dur = m => m == null ? 'onbekend' : m < 60 ? `${Math.round(m)} min` : `${Math.floor(Math.round(m) / 60)} u ${String(Math.round(m) % 60).padStart(2, '0')}`;
export const clock = m => { m = Math.round(m); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
export const midnight = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
export const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'zojuist' : m < 60 ? `${m} min geleden` : m < 1440 ? `${Math.floor(m / 60)} uur geleden` : `${Math.floor(m / 1440)} ${m < 2880 ? 'dag' : 'dagen'} geleden`; };

export const figure = (top, small) => `<div class="figure"><strong>${top}</strong><span>${small}</span></div>`;
// Rijen met naam, waarde en eventueel een toelichting of tekeningetje.
export const facts = rows => `<dl class="facts">${rows.filter(Boolean).map(([k, v, s, g]) => `<dt>${k}${s ? `<small>${s}</small>` : ''}</dt><dd class="g">${g || ''}</dd><dd>${v}</dd>`).join('')}</dl>`;
export const act = (text, doing, more = '', arg = '') => `<button class="act ${more}" type="button" data-do="${doing}"${arg !== '' ? ` data-arg="${arg}"` : ''}>${text}</button>`;
const help = t => t ? `<small>${t}</small>` : '';
export const field = (path, type, value, label, text, attrs = '') => `<label class="row"><span>${label}${help(text)}</span><input type="${type}" data-set="${path}" value="${value ?? ''}" ${attrs}></label>`;
export const pick = (path, value, options, label, text) => `<label class="row"><span>${label}${help(text)}</span><select data-set="${path}">${options.map(([k, n]) => `<option value="${k}" ${String(k) === String(value) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
export const toggle = (path, on, label, text) => `<label class="row"><span>${label}${help(text)}</span><input class="switch" type="checkbox" role="switch" data-set="${path}" ${on ? 'checked' : ''}></label>`;
export const go = (href, title, text = '', value = '') => `<a class="go" href="#${href}"><span>${title}${help(text)}</span>${value !== '' ? `<b>${value}</b>` : ''}</a>`;

let timer;
export function toast(text, ms = 4500) { const t = document.querySelector('#toast'); t.textContent = text; clearTimeout(timer); timer = setTimeout(() => { t.textContent = ''; }, ms); }
// Een vraag in de app zelf: vensters van de browser werken niet overal. Geeft null bij annuleren, anders de ingevulde waarden.
export function ask({ title, text = '', ok = 'Doorgaan', fields = '', danger = false, cancel = 'Annuleren', setup }) {
  const d = document.createElement('dialog'); d.setAttribute('aria-label', title); d.innerHTML = `<form method="dialog"><h2>${title}</h2>${text ? `<p>${text}</p>` : ''}${fields}<div class="pair"><button class="act quiet" type="button" data-no>${cancel}</button><button class="act ${danger ? 'danger' : ''}" type="submit">${ok}</button></div></form>`;
  document.body.append(d); setup?.(d); d.showModal();
  return new Promise(done => {
    const end = v => { d.remove(); done(v); document.dispatchEvent(new Event('gevraagd')); };
    d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-no]')) end(null); }); d.addEventListener('cancel', () => end(null));
    d.querySelector('form').addEventListener('submit', e => { e.preventDefault(); end(Object.fromEntries(new FormData(e.target))); });
  });
}
