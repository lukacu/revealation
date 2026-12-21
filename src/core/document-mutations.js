/**
 * Revealation — failure-atomic document mutations
 * ================================================
 *
 * Purpose
 * -------
 * Provide the common transaction boundary for structured project mutations.
 * Callers prepare changes against a detached draft and publish the draft only
 * after validation and normalization succeed.
 *
 * Responsibilities
 * ----------------
 * - clone the authoritative document before a transaction;
 * - run mutation, validation, and normalization before publishing;
 * - create one history boundary and one commit notification per transaction;
 * - leave live state untouched when preparation fails.
 *
 * Does NOT
 * --------
 * - know Revealation's project schema;
 * - mutate editor DOM or persist data itself;
 * - decide selection/focus behavior.
 *
 * Public API
 * ----------
 * `Revealation.core.createDocumentMutations(options)` returns
 * `{ transact(label, mutate), replace(label, next), clone(value) }`.
 */
(function registerDocumentMutations(global) {
  'use strict';

  const app = global.Revealation;
  if (!app) throw new Error('Revealation namespace must be loaded first.');

  function clone(value) {
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function createDocumentMutations(options = {}) {
    const { getDocument, validate = () => true, normalize = value => value,
      recordHistory = () => {}, commit = () => {} } = options;
    if (typeof getDocument !== 'function' || typeof commit !== 'function') {
      throw new Error('createDocumentMutations requires getDocument() and commit().');
    }

    function replace(label, next) {
      const draft = clone(next);
      const checked = validate(draft, label);
      if (checked === false || checked?.valid === false) {
        throw new Error(checked?.message || `Document transaction "${label}" failed validation.`);
      }
      const normalized = normalize(draft, label);
      if (normalized === false || normalized?.valid === false) {
        throw new Error(normalized?.message || `Document transaction "${label}" could not be normalized.`);
      }
      const result = normalized && typeof normalized === 'object' && normalized.document
        ? normalized.document : (normalized === true || normalized == null ? draft : normalized);
      recordHistory(label);
      commit(result, label);
      return result;
    }

    function transact(label, mutate) {
      if (typeof mutate !== 'function') throw new Error('A document transaction requires a mutator.');
      const draft = clone(getDocument());
      const candidate = mutate(draft);
      if (candidate === false) return false;
      return replace(label, candidate && typeof candidate === 'object' ? candidate : draft);
    }

    return Object.freeze({ transact, replace, clone });
  }

  app.core.createDocumentMutations = createDocumentMutations;
})(window);
