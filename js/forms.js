// Formulir bersama untuk modul alat ukur dan saluran
import { parseNum } from './geo.js';

export const makeForms = ({ $, esc, sheet }) => {
  // Angka untuk diisikan kembali ke kolom input: tanpa pemisah ribuan
  const show = (v) => (v === null || v === undefined ? '' : String(+(+v).toFixed(6)).replace('.', ','));
  const inp = (name, label, val = '', attr = '') => `<label class="field">${label}<input name="${name}" value="${esc(typeof val === 'number' ? show(val) : val ?? '')}" autocomplete="off" ${attr}></label>`;
  const num = (name, label, val, attr = '') => inp(name, label, show(val), `inputmode="decimal" ${attr}`);
  const two = (...x) => `<div class="two">${x.join('')}</div>`;
  const read = (d) => {
    const at = (n) => String(d.querySelector(`[name="${n}"]`)?.value ?? '').trim();
    const need = (v, label) => { if (v === '') throw new Error(`${label} belum diisi`); return v; };
    return {
      at, on: (n) => Boolean(d.querySelector(`[name="${n}"]`)?.checked), text: (n, label) => need(at(n), label),
      num: (n, label, opt = false) => { const s = at(n); if (!s && opt) return null; const v = parseNum(need(s, label)); if (Number.isNaN(v)) throw new Error(`${label}: "${s}" bukan angka`); return v; },
      via: (n, label, fn, opt = false) => { const s = at(n); if (!s && opt) return null; try { return fn(need(s, label)); } catch (e) { throw new Error(e.message.startsWith(label) ? e.message : `${label}: ${e.message}`); } },
    };
  };
  // Dialog yang tetap terbuka bila isian salah. Mengembalikan { r, v }: r = tombol, v = hasil read
  async function form(title, html, buttons, fn, setup) {
    let v = null;
    const r = await sheet(`<h2>${esc(title)}</h2>${html}<p class="err" id="fm-err" role="alert"></p><div class="row">${buttons.map(([k, l, c]) => (k && c !== 'plain' && c !== 'danger' ? `<button type="button" data-go="${k}" class="${c || ''}">${l}</button>` : `<button value="${k}" class="${c === 'danger' ? c : ''}" formnovalidate>${l}</button>`)).join('')}</div>`, (d) => {
      d.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { try { v = fn(read(d), b.dataset.go); d.close(b.dataset.go); } catch (e) { $('fm-err').textContent = e.message; $('fm-err').scrollIntoView({ block: 'nearest' }); } }; });
      setup?.(d);
    });
    return { r, v };
  }
  const OK = [['', 'Batal'], ['ok', 'Simpan', 'primary']];
  const res = (rows) => `<dl>${rows.map(([a, b, bad]) => `<div class="res"><dt>${a}</dt><dd${bad ? ' class="err"' : ''}>${b}</dd></div>`).join('')}</dl>`;
  const item = (attr, title, sub, em = '', cls = '') => `<button class="item ${cls}" ${attr}><span><b>${esc(title)}</b><small>${sub}</small></span><em>${em}</em></button>`;
  return { show, inp, num, two, read, form, OK, res, item };
};
