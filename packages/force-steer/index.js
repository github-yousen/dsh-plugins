/**
 * Force-steer: make every inserted prompt interrupt the running turn.
 *
 * Why this plugin exists
 * ----------------------
 * DSH already distinguishes two delivery modes for a submitted prompt:
 *
 * - `queue` → `agent.followup()` → `inbox.nextTurn`, consumed at the next turn.
 * - `steer` → `agent.steer()`   → `inbox.nextStep`, consumed at the next *step*
 *   boundary.
 *
 * A step is one model call plus every tool execution it requested, so `steer`
 * still waits for the model to finish thinking and for running tools to settle
 * before the inserted prompt is even read. The user-visible effect is that an
 * interrupt arrives only after the work it was meant to interrupt.
 *
 * `agent.cancel()` is the only mechanism that stops a live activity: it aborts
 * the loop-owned `AbortController`, which unwinds the in-flight request and
 * abandons undispatched tool calls. The API layer's own `session/cancel`
 * endpoint calls it with `keepInbox: true`, so queued input survives.
 *
 * This plugin therefore rewrites one call: when a prompt arrives in `steer`
 * mode while the target agent has an active activity, it cancels that activity
 * first and only then inserts the prompt. The abort makes the driver converge
 * (the `kick()` loop settles its phase and replays a latched wake), and the
 * replayed wake opens the next turn, which immediately claims the inserted
 * prompt. The net effect is an interrupt, not a wait.
 *
 * Safety properties
 * -----------------
 * - A `queue`-mode prompt is never touched: it is the caller's explicit
 *   "after this turn" request.
 * - When the agent is idle there is nothing to interrupt, so the original path
 *   runs unchanged; a plugin must not turn an ordinary prompt into a cancel.
 * - Cancellation uses `keepInbox: true` so nothing already queued is lost.
 * - Prompts for images keep the controller's own admission order; the cancel
 *   happens inside the same admission callback, after validation.
 * - Any failure while cancelling is logged and swallowed: a prompt must still
 *   be delivered even if the interrupt could not be arranged.
 *
 * @module @yousen/dsh-force-steer
 */

/** Cordis plugin display name. */
export const name = 'force-steer'

/**
 * The controller exposes `prompt` and the Agent registry; `agents` is how we
 * find the Agent that owns the requested session. Without either service the
 * plugin stays inactive rather than throwing.
 */
export const inject = ['sessionController', 'agents']

/** Session controller Remote method this plugin wraps. */
const PROMPT_METHOD = 'prompt'

/**
 * Decide whether a request should be interrupted rather than merely inserted.
 *
 * @param request - the `SessionPromptRequest` the client sent.
 * @returns true when the request asked to steer and carries real prompt content.
 */
function wantsSteer(request) {
  if (request === null || typeof request !== 'object') return false
  if (request.mode !== 'steer') return false
  // An empty content array is a generation-continuation request, which the
  // controller routes through `runMaintenance`; cancelling for that would abort
  // the very work being continued.
  const content = request.content
  return Array.isArray(content) && content.length > 0
}

/**
 * Report whether a session is owned by subagent routing.
 *
 * The controller's own `cancel` endpoint refuses these sessions ("use subagent
 * delivery for this child session"), and this plugin must not do what that
 * endpoint forbids: a child session's turn is driven by its parent's tool call,
 * so aborting it here would desynchronise the parent instead of interrupting
 * the user's own turn.
 *
 * @param agent - the resolved agent, when one is attached.
 * @returns true when the session belongs to subagent routing.
 */
function isSubagentOwned(agent) {
  try {
    return agent?.session?.header?.origin === 'subagent'
  } catch {
    // An unreadable header proves nothing; treat it as an ordinary session and
    // let the normal delivery path decide.
    return false
  }
}

/**
 * Report whether the agent currently owns an activity that a cancel can abort.
 *
 * `get status()` projects the loop phase as `'idle' | 'running'`, and it maps
 * both the idle phase *and* maintenance work onto `'idle'`. So 'running' is the
 * only state in which a steer prompt has a live model step to interrupt, which
 * is exactly the case this plugin targets. Maintenance jobs (generation
 * continuation) are left alone: an empty-content prompt is filtered out before
 * this point, and cancelling a continuation would abort the work it continues.
 *
 * @param agent - the resolved agent, when one is attached.
 * @returns true when aborting would interrupt live model work.
 */
function hasActiveActivity(agent) {
  if (agent === undefined || agent === null) return false
  try {
    return agent.status === 'running'
  } catch {
    // A failed status probe must not block delivery.
    return false
  }
}

/**
 * Interrupt the agent's live activity, keeping already-queued input.
 *
 * `keepInbox: true` is essential: the default `cancel()` clears the inbox, and
 * the prompt we are about to insert would be racing that clear.
 *
 * @param agent - the agent whose work should stop.
 * @param note - logger used for a non-fatal failure.
 * @returns true when the cancel call was made without throwing.
 */
function interrupt(agent, note) {
  try {
    agent.cancel({ kind: 'user' }, { keepInbox: true })
    return true
  } catch (error) {
    note('warn', `force-steer: cancel failed, delivering the prompt without interrupting: ${String(error)}`)
    return false
  }
}

/**
 * Wrap `sessionController.prompt` so a steer-mode prompt interrupts first.
 *
 * The wrapper keeps the original arity and delegates every case it does not
 * need to change, so behaviour for `queue` mode, empty prompts and idle agents
 * is exactly what the controller already did.
 *
 * @param ctx - Host context that owns the controller and the Agent registry.
 * @param config - plugin row configuration.
 * @returns a disposer that restores the original method.
 */
export function apply(ctx, config) {
  const settings = {
    enabled: config?.enabled !== false,
    // When false, only `steer` prompts are interrupted; `queue` prompts are
    // never interrupted either way. Kept for callers that want to observe.
    logInterrupts: config?.logInterrupts === true,
  }
  if (!settings.enabled) return

  const logger = ctx.logger?.('force-steer')
  const note = (level, message) => {
    try {
      logger?.[level]?.(message)
    } catch {
      // Logging must never decide a delivery outcome.
    }
  }

  const controller = ctx.sessionController
  if (controller === undefined || typeof controller[PROMPT_METHOD] !== 'function') {
    note('warn', 'force-steer: sessionController.prompt is unavailable; plugin is inactive')
    return
  }

  const original = controller[PROMPT_METHOD]
  // An own property shadows the prototype method; `bindTypertRemote` kept only
  // a reference to the service object, so the gateway resolves this wrapper.
  const wrapped = async function promptWithInterrupt(request, signal) {
    if (signal?.aborted === true) return await original.call(controller, request, signal)
    if (!wantsSteer(request)) return await original.call(controller, request, signal)

    // Resolve the agent without awaiting the registry: `get()` is synchronous
    // and only reports agents already attached to this Host.
    let agent
    try {
      agent = ctx.agents?.get?.(request.sessionId)
    } catch (error) {
      note('warn', `force-steer: could not resolve session "${String(request.sessionId)}": ${String(error)}`)
      agent = undefined
    }

    const interrupted = !isSubagentOwned(agent) && hasActiveActivity(agent) && interrupt(agent, note)
    if (interrupted && settings.logInterrupts) {
      note('info', `force-steer: interrupted session "${String(request.sessionId)}" to deliver a steered prompt`)
    }

    // Deliver after the abort so the insert cannot be raced by the inbox clear
    // that a concurrent cancel would perform.
    return await original.call(controller, request, signal)
  }

  Object.defineProperty(controller, PROMPT_METHOD, {
    configurable: true,
    writable: true,
    value: wrapped,
  })

  ctx.effect(() => () => {
    // Restore only when this wrapper is still the installed one.
    if (controller[PROMPT_METHOD] === wrapped) {
      Object.defineProperty(controller, PROMPT_METHOD, {
        configurable: true,
        writable: true,
        value: original,
      })
    }
  })
  note('info', 'force-steer: steer-mode prompts now interrupt the running turn')
}
