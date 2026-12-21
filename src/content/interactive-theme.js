/**
 * Revealation — interactive theme bridge
 * ======================================
 *
 * Purpose
 * -------
 * Resolve the shared semantic theme palette into local interactive iframe
 * documents, provide a minimal child-side JavaScript API, and synchronize
 * palette changes without exposing editor state.
 *
 * Responsibilities
 * ----------------
 * - normalize resolved palette values against theme registry defaults;
 * - safely embed the CSS properties and `window.Revealation.theme` bootstrap;
 * - prepare local interactive iframe documents before their scripts run;
 * - send restricted, namespaced theme updates to already loaded frames.
 *
 * Does NOT
 * --------
 * - access the parent document, editor state, storage or filesystem;
 * - modify explicit interactive content styles or embedded external sites.
 *
 * Public API
 * ----------
 * `Revealation.content.interactiveTheme` exposes palette normalization,
 * document injection, local frame preparation and theme update helpers.
 */
(function registerInteractiveTheme(global) {
  'use strict';
  const app = global.Revealation;
  if (!app) throw new Error('Revealation namespace must be loaded first.');

  const CSS_NAMES = Object.freeze({ background:'background', foreground:'foreground', accent:'accent',
    accentSecondary:'accent-secondary', accentForeground:'accent-foreground', muted:'muted', surface:'surface',
    border:'border', fontFamily:'font-family', headingFontFamily:'heading-font-family', colorScheme:'color-scheme' });
  const defaults = app.theme.defaultPalette;
  function normalize(value) {
    const raw = value && typeof value === 'object' ? value : {};
    const palette = {};
    Object.keys(CSS_NAMES).forEach(key => palette[key] = typeof raw[key] === 'string' && raw[key].trim() ? raw[key].trim() : defaults[key]);
    palette.chartColors = Array.from({length:8}, (_, i) => typeof raw.chartColors?.[i] === 'string' && raw.chartColors[i].trim() ? raw.chartColors[i].trim() : defaults.chartColors[i]);
    return palette;
  }
  function cssText(value) {
    const palette = normalize(value);
    const declarations = Object.entries(CSS_NAMES).map(([key, name]) => `--rv-${name}:${palette[key]};`);
    palette.chartColors.forEach((color, i) => declarations.push(`--rv-chart-${i + 1}:${color};`));
    return declarations.join('');
  }
  function bootstrapScript(value) {
    const palette = normalize(value);
    const json = JSON.stringify(palette).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    return `(function(){var p=${json},n={background:'background',foreground:'foreground',accent:'accent',accentSecondary:'accent-secondary',accentForeground:'accent-foreground',muted:'muted',surface:'surface',border:'border',fontFamily:'font-family',headingFontFamily:'heading-font-family',colorScheme:'color-scheme'};function apply(v){Object.keys(n).forEach(function(k){document.documentElement.style.setProperty('--rv-'+n[k],v[k])});v.chartColors.forEach(function(c,i){document.documentElement.style.setProperty('--rv-chart-'+(i+1),c)});window.Revealation=window.Revealation||{};window.Revealation.theme=Object.assign({},window.Revealation.theme||{},v,{chartColors:v.chartColors.slice()})}apply(p);window.addEventListener('message',function(e){var d=e.data;if(e.source!==window.parent||!d||d.protocol!=='revealation.interactive.theme'||d.type!=='theme-update'||!d.theme)return;var keys=Object.keys(n).concat(['chartColors']);if(Object.keys(d.theme).some(function(k){return keys.indexOf(k)<0})||Object.keys(n).some(function(k){return typeof d.theme[k]!=='string'})||!Array.isArray(d.theme.chartColors)||d.theme.chartColors.length!==8||d.theme.chartColors.some(function(c){return typeof c!=='string'}))return;apply(d.theme);window.dispatchEvent(new CustomEvent('revealation:themechange',{detail:window.Revealation.theme}))})})();`;
  }
  function injectHtml(html, palette, baseUrl) {
    let source = String(html || '');
    const bootstrap = `<script data-revealation-theme>${bootstrapScript(palette)}<\/script>`;
    if (baseUrl && !/<base\b/i.test(source)) source = source.replace(/<head\b[^>]*>/i, match => `${match}<base href="${String(baseUrl).replace(/[&"<>]/g, c => ({'&':'&amp;','"':'&quot;','<':'&lt;','>':'&gt;'}[c]))}">`);
    if (/<head\b[^>]*>/i.test(source)) return source.replace(/(<head\b[^>]*>)/i, `$1${bootstrap}`);
    return `<!doctype html><html><head>${bootstrap}</head><body>${source}</body></html>`;
  }
  async function prepare(root, palette) {
    if (!root) return;
    const frames = Array.from(root.querySelectorAll('.sr-interactive iframe, .sr-demo iframe'));
    await Promise.all(frames.map(async frame => {
      const wrapper = frame.closest('.sr-interactive, .sr-demo');
      const src = frame.getAttribute('src') || frame.getAttribute('data-src') || wrapper?.getAttribute('data-src') || '';
      if (!src) return;
      if (/^(?:https?:|\/\/|data:|blob:|javascript:)/i.test(src)) { frame.src = src; return; }
      let absolute;
      try { absolute = new URL(src, global.document.baseURI); } catch (_) { return; }
      if (absolute.origin !== global.location.origin || frame.dataset.rvThemePrepared === '1') return;
      frame.dataset.rvThemePrepared = '1';
      try {
        const response = await global.fetch(absolute.href);
        if (!response.ok) throw new Error('Interactive document fetch failed');
        frame.srcdoc = injectHtml(await response.text(), palette, new URL('.', absolute).href);
        frame.removeAttribute('src');
      } catch (_) { delete frame.dataset.rvThemePrepared; frame.src = src; }
    }));
  }
  function update(root, palette) {
    const theme = normalize(palette);
    root?.querySelectorAll('.sr-interactive iframe, .sr-demo iframe').forEach(frame => {
      try { frame.contentWindow?.postMessage({ protocol:'revealation.interactive.theme', type:'theme-update', theme }, '*'); } catch (_) {}
    });
  }
  app.content.interactiveTheme = Object.freeze({ normalize, cssText, bootstrapScript, injectHtml, prepare, update });
})(window);
