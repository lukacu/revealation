# Editing and serialization contract

This document defines the invariants shared by Markdown, the editor, project
storage, undo/redo, and presentation rendering. It records both the target
contract and the current migration boundary.

## Authoritative state

The persisted project model is authoritative. `slide.content` is the canonical
HTML body for a `single` layout. For a registered multi-block layout,
`slide.layout` and the ordered `slide.blocks` array are authoritative; each
block owns canonical HTML and its block alignment. The `.sr-layout` DOM and
`slide.content` layout HTML are projections and must be rebuilt from those
fields. A mutation to a layout block must never be serialized by reading its
rendered wrapper.

Markdown is a supported editing interface over that model. Parsing must either
produce a complete valid project or fail without changing the open project.
Serialization must not silently discard source constructs. Unknown syntax
which cannot yet be represented must remain opaque/source-editable; until an
opaque-node codec exists, conversion must fail with a useful diagnostic and
keep the source buffer intact.

Selection, focus, active editing field, and media handles are transient UI
state. They do not belong in project snapshots or storage. Rendering reads
model state and does not write content back to it. Editor DOM is committed only
after a user edit or explicit editor command.

## Editing scopes

Commands declare one scope and target before changing state:

1. **Inline** — selected text or a caret range, for inline formatting.
2. **Content element** — one paragraph, image, table, code block, or other
   semantic object.
3. **Content block** — one layout slot, including its content and block
   properties.
4. **Layout** — slot arrangement and transfer of content between slots.
5. **Slide** — slide metadata, ordering, or complete-slide operations.

Alignment has three meanings: text alignment targets selected paragraph-like
units; element alignment targets one explicitly selected element in its
parent; container alignment targets the contents of a layout slot. The UI
should expose the effective target and state. A command that cannot resolve a
valid target fails without a partial mutation.

Deletion removes the selected semantic element from its owning model node,
then applies only the normalization required by that node. It preserves
neighbors and parent structure, clears stale selection, and records the full
pre-mutation state for undo. Resource deletion is independent: removing a
reference from a slide does not remove a shared asset.

## Transaction lifecycle

Every persistent command follows this order:

1. Flush a pending valid editor change into the model.
2. Resolve a stable target and declared scope.
3. Validate applicability and prepare a mutation without changing live state.
4. Apply the mutation and normalize only affected structures.
5. Record one complete undo boundary.
6. Render from the committed model and schedule persistence.

If preparation or validation fails, the model and rendered view remain at the
previous valid state. Mode and slide navigation must flush the current editor
before changing targets. Asynchronous work must carry a target identity or
revision and must not commit into a different, newer target.

## Round-trip rules

- `parse(serialize(model))` preserves supported document semantics.
- `serialize(parse(markdown))` is deterministic and idempotent.
- Opening, rendering, and switching slides do not change model content.
- A visual no-op followed by Markdown export does not alter source semantics.
- A mutation changes only its declared target and properties.
- Save/reopen and undo/redo restore the complete model, including layout,
  notes, metadata, media properties, and content ordering.
- Normalization is deterministic, idempotent, non-destructive, and restricted
  to invalid or missing structure that has a safe canonical form.

Textual Markdown should be retained when untouched. For edited content,
canonical output is acceptable only when stable under repeated parse/write
cycles. The source buffer remains available after parse or conversion errors.

## Current implementation boundary and known gaps

The application currently implements the first two layers of this contract
in different places. Core owns history and persistence scheduling, but most
visual commands mutate DOM and call `captureCurrentContent()`. Markdown uses a
separate parse/apply path. Multi-block slide content is regenerated into a
stored `slide.content` cache for preview/export while Markdown writes from
`slide.blocks`. The cache is normally rebuilt, but it is still included in
snapshots and project storage, so this is not yet a strict single-source
representation.

HTML/Markdown conversion is concentrated in `application.js`; rendering,
editor cleanup, legacy migration, and layout validation each apply related
transformations at different boundaries. Unknown editor DOM generally causes
a conversion error, which protects content but does not yet provide an opaque
editable node. Browser-native typing is committed on input; most toolbar and
media commands create history entries explicitly. This leaves multiple
mutation entry points and makes sequencing correctness dependent on callers.

The refactoring path is to preserve the existing persisted format, centralize
model transactions at the core boundary, make layout projections derived,
then move parsing/serialization into a codec with explicit opaque-node
preservation. Each stage must add invariant tests before broader conversion
changes.
