// Yalnız simge içeren düğmeler için SVG simgeler. Yazı karakteri (‹ › × ⋯ +) yazı tipinin taban
// çizgisine oturur ve düğmede ortalanmaz; SVG kutusu düğmenin tam ortasına yerleşir.
// Bağımlılığı yok (drawer/fkselect/taglist de içe aktarır; döngü olmasın).
// Kullanım: düğmeye aria-label verin; simge aria-hidden'dır.

const P = {
  prev: '<path d="M15 18l-6-6 6-6"/>',
  next: '<path d="M9 18l6-6-6-6"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  note: '<path d="M5 4h14v12l-4 4H5z"/><path d="M9 9h6M9 13h4"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  more: '<circle cx="5" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.7" fill="currentColor" stroke="none"/>',
};

/** SVG dizgesi. size: px (varsayılan 16). */
export function icon(name, size = 16) {
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[name] || ''}</svg>`;
}

/** Simgeli düğme öğesi: <button type="button" class="cls" aria-label="label">svg</button>. */
export function iconButton(name, { cls = '', label = '', size = 16 } = {}) {
  const b = document.createElement('button');
  b.type = 'button';
  if (cls) b.className = cls;
  if (label) { b.setAttribute('aria-label', label); b.title = label; }
  b.innerHTML = icon(name, size);
  return b;
}
