# Editing architecture assessment

## Lifecycle traced

1. `parseMarkdownDeck()` scans separators and metadata in
   `serialization/deck.js`, then `parseMarkdownSlide()` in `application.js`
   parses content, notes, layouts, and extensions into project slides.
2. `normalizeProject()` migrates stored project objects. A `single` slide uses
   `content`; a multi-block slide uses `layout` plus positional `blocks`, then
   regenerates canonical layout HTML into `content`.
3. `renderEditor()` projects the active slide into a `contenteditable` surface.
   Multi-layout slots are rebuilt by `layout/blocks.js` from the block model.
4. Browser input and commands mutate the DOM. `captureCurrentContent()` copies
   either the whole single-layout body or a selected layout host back into the
   slide model. Toolbar/media paths also call this capture and save scheduler.
5. Markdown mode serializes the whole model to a textarea. Applying Markdown
   parses a new slide array and replaces state only after parsing succeeds.
6. History stores project snapshots and calls `captureCurrentContent()` before
   snapshot/undo/redo. Storage saves project JSON and, where supported, a
   Markdown projection. Preview, presentation, and export consume generated
   content sections from model slides.

## Root causes

- **Two persisted representations for layout slides.** `blocks` drive
  Markdown and the editor layout, while rendered `content` is also stored and
  consumed by preview/export. Rebuilding the cache in common paths reduces
  drift but does not make divergence impossible.
- **DOM-first command semantics.** Many visual operations directly manipulate
  selection/DOM and rely on a later capture call. Other operations mutate
  model metadata directly. Their target, validation, normalization, history,
  and persistence behavior are not enforced by one transaction API.
- **Separate conversion pipelines.** Markdown parsing/writing, layout
  extraction, editor normalization, legacy migration, and render preparation
  each transform content. A feature can therefore be accepted by one path and
  rejected or normalized differently by another.
- **Unknown syntax has no opaque model node.** Strict conversion errors avoid
  silent loss, but an unsupported construct cannot be visually retained as a
  stable object. Several compatibility parsers also intentionally migrate
  recognized historical forms.
- **UI identity is often positional.** Layout slots have stable semantic IDs,
  but editor selection and ordinary content elements still lean on DOM ranges
  and current slide context. Async actions need explicit target/revision
  checks to prevent stale commits.
- **History boundaries are caller-managed.** Snapshot mechanics are centralized,
  but deciding when to record is spread across commands and typing sessions.
  Native browser undo and project-level undo can therefore have different
  semantics.

## Proposed architecture

Keep the existing project format and make its existing model fields genuinely
authoritative: `content` for single layouts, `layout + blocks` for multi-block
layouts, and slide fields for slide metadata. Treat layout HTML as a generated
projection. Add one core transaction boundary with stable target resolution,
validation, normalization, history, render notification, and save scheduling.
Adapt toolbar actions incrementally to commands while native typing remains a
single explicit editor transaction per input batch. Extract Markdown parsing
and serialization behind a codec API that returns diagnostics and preserves
opaque source nodes. Move conversion round-trip tests ahead of UI expansion.

This proposal avoids a second general-purpose AST and avoids a storage format
migration. It uses the project model already present and tightens ownership
around it.

## Implementation sequence

1. Publish the editing contract and characterization tests for parse/write,
   layout projections, mutation isolation, and history.
2. Add a reusable model transaction layer and route the highest-risk discrete
   editor commands (alignment, media deletion, layout changes) through it.
3. Stop persisting multi-layout `content` as an independent value and derive
   it at projection boundaries, preserving legacy JSON reads.
4. Extract codec responsibilities and add opaque source preservation.
5. Expand generated operation sequences and browser persistence scenarios.

The contract is in [`EDITING_CONTRACT.md`](EDITING_CONTRACT.md). Each stage
should land with tests and must preserve older project input.
