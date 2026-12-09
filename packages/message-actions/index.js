/**
 * Message actions: edit and rewind from any message you sent.
 *
 * The Client half carries the whole feature, because both operations are
 * existing Session capabilities:
 *
 * - **Rewind** — `ctx.sessions.fork({ sessionId, atSeq })` cuts a new Session at
 *   an exact inclusive event boundary, so the child holds every event up to and
 *   including `atSeq` and nothing after it. Opening the child therefore shows
 *   the conversation as it stood at that message.
 * - **Edit and resend** — the same fork one event earlier, followed by
 *   `session.prompt` on the child with the new text.
 *
 * ## Why a fork and not an in-place truncate
 *
 * The Session log is append-only and the only surface that removes events is
 * fork. `ctx.sessionController.commands` offers `attachment`, `cancel`, `create`,
 * `fork`, `initialize`, `prompt`, `rename`, `selectModel` and `updateQueue`; none
 * of them truncates a landed transcript, and `updateQueue`'s `edit`/`remove`
 * actions apply to queued input that has not been admitted yet. A rewind is
 * therefore always a new Session, and the original stays intact and readable.
 * That is also the safer shape: nothing is destroyed, so a wrong rewind costs a
 * session switch rather than lost history.
 *
 * ## Why this Host half is a no-op
 *
 * Nothing needs registering on the Host. Disabling the row removes the Client
 * registration and with it the buttons, so there is no state to tear down.
 *
 * The row declares no `Config` export on purpose: Cordis reads a `Config` export
 * as a Schemastery schema, and a plain object there failed activation with
 * `Cannot read properties of undefined (reading 'validate')`. The row's values
 * reach the Client through the patch instead.
 *
 * ## No agent tool
 *
 * Rewinding a conversation is a user-only action, so the model cannot perform it.
 *
 * @module @yousen/dsh-message-actions
 */

/** Cordis plugin display name. */
export const name = 'message-actions'

/** Nothing is needed from the Host; the row exists so Plugin Manager can disable it. */
export const inject = []

/**
 * Activation is a no-op by design; the Client half owns the behaviour.
 *
 * @param _ctx - Host context; unused.
 */
export function apply(_ctx) {
  // No Host registrations: the operations are existing Session capabilities.
}
