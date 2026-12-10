/**
 * Visualizer: charts and themed tables from fenced blocks in an answer.
 *
 * The whole feature is Client-side: a fenced block's language selects a renderer
 * in the `conversation.chat.markdown.fence` slot, the same language-keyed slot
 * the host uses for `math`, `diff` and `patch`. Registering the `chart` and
 * `datatable` keys there makes those blocks render as components.
 *
 * ## Why the Host half is a no-op
 *
 * Nothing needs registering on the Host. Disabling the row removes the Client
 * registration and with it the renderers, so there is no state to tear down.
 *
 * The row declares no `Config` export on purpose: Cordis reads a `Config` export
 * as a Schemastery schema, and a plain object there failed activation in a
 * sibling bundle with `Cannot read properties of undefined (reading 'validate')`.
 *
 * @module @yousen/dsh-visualizer
 */

/** Cordis plugin display name. */
export const name = 'visualizer'

/** Nothing is needed from the Host; the row exists so Plugin Manager can disable it. */
export const inject = []

/**
 * Activation is a no-op by design; the Client half owns the behaviour.
 *
 * @param _ctx - Host context; unused.
 */
export function apply(_ctx) {
  // No Host registrations: rendering is a Client fence layer.
}
