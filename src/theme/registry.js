/**
 * Revealation — presentation theme registry
 * =========================================
 *
 * Purpose
 * -------
 * Provide the small manifest-backed abstraction between presentation state
 * and presentation CSS. Revealation stores a curated theme id; callers do not
 * need to know reveal.js theme filenames or CSS internals.
 *
 * Responsibilities
 * ----------------
 * - validate theme manifests and register immutable theme definitions;
 * - load explicitly installed theme manifests without a build step;
 * - resolve theme resource URLs relative to each manifest;
 * - expose a safe default fallback;
 * - RV-COMPAT(theme-reveal-aliases): temporarily resolve old reveal.js theme names.
 *
 * Does NOT
 * --------
 * - edit CSS variables or generate arbitrary presentation styling;
 * - own presentation state or UI;
 * - scan directories (static hosting has no portable directory API);
 * - provide a general plugin framework.
 *
 * Public API
 * ----------
 * `Revealation.theme.registerManifest(url)` queues an installed manifest.
 * `Revealation.theme.load()` loads all queued manifests.
 * `Revealation.theme.register(manifest, manifestUrl?)` validates/registers one.
 * `Revealation.theme.registerAlias(alias, themeId)` adds a compatibility alias.
 * `Revealation.theme.get(id)` returns a registered definition or `null`.
 * `Revealation.theme.resolve(id)` returns a registered id, following aliases.
 * `Revealation.theme.resolveOrDefault(id)` always returns a registered id.
 * `Revealation.theme.list()` returns the ordered catalog.
 */
(function registerThemeRegistry(global) {
  'use strict';

  const app = global.Revealation;
  if (!app) throw new Error('Revealation namespace must be loaded first.');

  const definitions = new Map();
  const manifestUrls = [];
  // RV-COMPAT(theme-reveal-aliases): REMOVE BEFORE PUBLIC RELEASE if aliases have no non-legacy use.
  const aliases = new Map();
  const ID_RE = /^[a-z][a-z0-9-]*$/;
  const RESOURCE_TIMEOUT_MS = 8000;
  const DEFAULT_PALETTE = Object.freeze({
    background: '#ffffff', foreground: '#202124', accent: '#3157d5',
    accentSecondary: '#6f7378', accentForeground: '#ffffff', muted: '#6f7378',
    surface: '#f3f4f6', border: '#d1d5db', fontFamily: 'system-ui, sans-serif',
    headingFontFamily: 'system-ui, sans-serif', colorScheme: 'light',
    chartColors: Object.freeze(['#3157d5','#e4572e','#2a9d8f','#e9c46a','#7b2cbf','#4d908e','#f28482','#577590']),
  });
  let defaultId = 'clean';
  let loadPromise = null;

  function fetchJson(url) {
    const controller = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    let timer = null;
    const request = global.fetch(url, {
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    const timeout = new Promise((_, reject) => {
      timer = global.setTimeout(() => reject(new Error(`Theme manifest timed out: ${url}`)), RESOURCE_TIMEOUT_MS);
    });
    return Promise.race([request, timeout]).then(response => {
      if (!response.ok) throw new Error(`Could not load theme manifest ${url} (HTTP ${response.status}).`);
      return response.json();
    }).finally(() => {
      if (timer != null) global.clearTimeout(timer);
      controller?.abort();
    });
  }

  function absoluteUrl(value, baseUrl) {
    const text = String(value || '').trim();
    if (!text) return '';
    try {
      const base = baseUrl || global.document?.baseURI || global.location?.href || 'http://localhost/';
      return new URL(text, base).href;
    } catch (_) {
      return text;
    }
  }

  function normalizeBackgroundHints(value) {
    if (!value || typeof value !== 'object') return Object.freeze({ default: '', recommended: Object.freeze([]) });
    const recommended = Array.isArray(value.recommended)
      ? value.recommended.map(item => String(item || '').trim()).filter(id => ID_RE.test(id))
      : [];
    return Object.freeze({
      default: ID_RE.test(String(value.default || '').trim()) ? String(value.default).trim() : '',
      recommended: Object.freeze(Array.from(new Set(recommended))),
    });
  }

  function normalizeManifest(input, manifestUrl = '') {
    const source = { ...(input || {}) };
    const id = String(source.id || '').trim();
    if (!ID_RE.test(id)) throw new Error(`Invalid theme id: ${id || '(empty)'}`);
    if (!String(source.name || '').trim()) throw new Error(`Theme "${id}" must define a name.`);
    if (!String(source.version || '').trim()) throw new Error(`Theme "${id}" must define a version.`);
    if (!String(source.css || '').trim()) throw new Error(`Theme "${id}" must define a CSS resource.`);

    const resolvedManifestUrl = absoluteUrl(manifestUrl);
    const resourceBase = resolvedManifestUrl ? new URL('.', resolvedManifestUrl).href : '';
    const assets = Array.isArray(source.assets)
      ? source.assets.map(item => String(item || '').trim()).filter(Boolean)
      : [];

    const rawPalette = source.palette && typeof source.palette === 'object' ? source.palette : {};
    const chartColors = Array.from({ length: 8 }, (_, index) => {
      const value = rawPalette.chartColors?.[index];
      return typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_PALETTE.chartColors[index];
    });
    const palette = Object.freeze(Object.fromEntries(Object.keys(DEFAULT_PALETTE).map(key => {
      if (key === 'chartColors') return [key, Object.freeze(chartColors)];
      const value = rawPalette[key];
      return [key, typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_PALETTE[key]];
    })));
    return Object.freeze({
      id,
      name: String(source.name).trim(),
      version: String(source.version).trim(),
      description: String(source.description || '').trim(),
      manifestUrl: resolvedManifestUrl,
      css: String(source.css).trim(),
      cssUrl: absoluteUrl(source.css, resourceBase || resolvedManifestUrl),
      preview: String(source.preview || '').trim(),
      previewUrl: absoluteUrl(source.preview, resourceBase || resolvedManifestUrl),
      assets: Object.freeze(assets),
      assetUrls: Object.freeze(assets.map(asset => absoluteUrl(asset, resourceBase || resolvedManifestUrl))),
      backgrounds: normalizeBackgroundHints(source.backgrounds),
      palette,
    });
  }

  function register(manifest, manifestUrl = '') {
    const normalized = normalizeManifest(manifest, manifestUrl);
    if (definitions.has(normalized.id)) throw new Error(`Theme "${normalized.id}" is already registered.`);
    definitions.set(normalized.id, normalized);
    return normalized;
  }

  function registerManifest(url) {
    const resolved = absoluteUrl(url);
    if (!resolved) throw new Error('Theme manifest URL is required.');
    if (!manifestUrls.includes(resolved)) manifestUrls.push(resolved);
    return resolved;
  }

  // RV-COMPAT(theme-reveal-aliases): REMOVE BEFORE PUBLIC RELEASE.
  function registerAlias(alias, themeId) {
    const from = String(alias || '').trim();
    const to = String(themeId || '').trim();
    if (!from || !ID_RE.test(to)) throw new Error('Theme alias requires an alias and valid target id.');
    aliases.set(from, to);
  }

  function setDefault(id) {
    const value = String(id || '').trim();
    if (!ID_RE.test(value)) throw new Error(`Invalid default theme id: ${value || '(empty)'}`);
    defaultId = value;
  }

  async function load() {
    if (loadPromise) return loadPromise;
    loadPromise = Promise.all(manifestUrls.map(async url => {
      const manifest = await fetchJson(url);
      return register(manifest, url);
    })).then(() => list());
    return loadPromise;
  }

  function get(id) {
    return definitions.get(String(id || '')) || null;
  }

  function resolve(id) {
    const raw = String(id || '').trim();
    if (definitions.has(raw)) return raw;
    // RV-COMPAT(theme-reveal-aliases): REMOVE BEFORE PUBLIC RELEASE.
    const mapped = aliases.get(raw);
    return mapped && definitions.has(mapped) ? mapped : '';
  }

  function resolveOrDefault(id) {
    return resolve(id) || (definitions.has(defaultId) ? defaultId : (definitions.keys().next().value || ''));
  }

  function list() {
    return Array.from(definitions.values());
  }

  function resolvePalette(id) {
    return get(resolveOrDefault(id))?.palette || DEFAULT_PALETTE;
  }

  app.theme = app.theme || {};
  Object.assign(app.theme, {
    registerManifest,
    load,
    register,
    registerAlias,
    setDefault,
    get,
    resolve,
    resolveOrDefault,
    list,
    resolvePalette,
    defaultPalette: DEFAULT_PALETTE,
    get defaultId() { return defaultId; },
  });
})(window);
