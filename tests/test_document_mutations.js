'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const window = { Revealation: { core: {} } };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'src/core/document-mutations.js'), 'utf8'), { window });

const live = [{ id: 'a', content: 'before' }];
const events = [];
const mutations = window.Revealation.core.createDocumentMutations({
  getDocument: () => live,
  validate: draft => Array.isArray(draft) && draft.length > 0 && draft[0].id,
  normalize: draft => { draft[0].content = draft[0].content.trim(); return draft; },
  recordHistory: label => events.push(`history:${label}`),
  commit: (draft, label) => { live.splice(0, live.length, ...draft); events.push(`commit:${label}`); },
});

mutations.transact('edit-content', draft => { draft[0].content = ' after '; });
if (live[0].content !== 'after') throw new Error('transaction did not publish normalized draft');
if (events.join(',') !== 'history:edit-content,commit:edit-content') throw new Error('transaction did not produce one ordered history/commit pair');

const prior = JSON.stringify(live);
try {
  mutations.transact('invalid-edit', draft => { draft.length = 0; });
  throw new Error('invalid transaction unexpectedly succeeded');
} catch (error) {
  if (error.message === 'invalid transaction unexpectedly succeeded') throw error;
}
if (JSON.stringify(live) !== prior) throw new Error('failed transaction changed live state');
if (events.length !== 2) throw new Error('failed transaction recorded history or committed');

if (mutations.transact('no-op', () => false) !== false) throw new Error('explicit no-op should return false');
if (events.length !== 2) throw new Error('no-op transaction should not record history');

console.log('document mutations: OK');
