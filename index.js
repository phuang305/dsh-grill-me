/**
 * `/grill-me` and `/grill-plan` for DeepSeek Harness: interview the user about
 * a task — one question at a time, each with a recommended answer — before the
 * agent starts work, mirroring Google Antigravity's `/grill-me` command.
 *
 * `/grill-plan` is the reviewed variant: the interview ends with a written plan
 * and an explicit approve/keep-planning question, so nothing changes before the
 * user agrees. It is deliberately self-contained. In the Web profile plan mode
 * is mounted inside each agent preset, beneath the agent's own scope, where a
 * root-level plugin can reach neither its service nor its command; depending on
 * that composition made the reviewed variant fail per session.
 *
 * Given a task the handler submits the request as an ordinary human message and
 * injects the protocol as a `notice`-form context message, so Chat shows the
 * request plus a compact, expandable `grill-me` row; bare input has no human
 * text to submit, so it steers the protocol alone and Chat presents it as the
 * turn's opening request. Every piece is a logged `user/message`, so resume and
 * fork keep the instructions without plugin state.
 *
 * The protocol is guidance, not enforcement: tool permissions and plan mode
 * still decide what the agent may do while it interviews.
 *
 * @module dsh-grill-me
 */

import { randomUUID } from 'node:crypto'

/** Commands this bundle publishes: the plain interview and the plan-reviewed one. */
const COMMANDS = Object.freeze([
  {
    name: 'grill-me',
    description: 'Interview me one question at a time before you start work',
    review: false,
  },
  {
    name: 'grill-plan',
    description: 'Interview me, then present a plan for approval before changing anything',
    review: true,
  },
])

/** Input hint shown after either command name. */
const COMMAND_HINT = '<task to grill me about>'

/** Plugin source kind recorded on the injected context message. */
const SOURCE_KIND = 'grill-me'

/** Bound for a `notice` summary, matching the Harness context-summary bound. */
const SUMMARY_MAX_CHARS = 120

/** Accepted configuration defaults. */
const DEFAULTS = Object.freeze({ maxQuestions: 8 })

/**
 * Validate the row's config. Unknown or mistyped values fail at plugin load
 * instead of being silently ignored, so a typo in `cordis.patch.yml` cannot
 * leave the interview running with unexpected settings.
 *
 * @param {unknown} raw Config parsed from the loader row.
 * @returns {{ maxQuestions: number }} A detached config.
 */
export function resolveConfig(raw) {
  if (raw === undefined) return { ...DEFAULTS }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('dsh-grill-me: config must be a mapping with optional `maxQuestions`')
  }
  const record = /** @type {Record<string, unknown>} */ (raw)
  const unknown = Object.keys(record).filter(key => key !== 'maxQuestions')
  if (unknown.length > 0) {
    throw new Error(`dsh-grill-me: unknown config key(s) ${unknown.join(', ')} — config is { maxQuestions }`)
  }
  const maxQuestions = record.maxQuestions ?? DEFAULTS.maxQuestions
  if (!Number.isInteger(maxQuestions) || maxQuestions < 1 || maxQuestions > 40) {
    throw new RangeError('dsh-grill-me: `maxQuestions` must be an integer from 1 to 40')
  }
  return { maxQuestions }
}

/**
 * The one-line account the context row shows without expanding.
 *
 * @param {string} task The user's task text, or an empty string.
 * @returns {string} A summary bounded to {@link SUMMARY_MAX_CHARS}.
 */
export function summaryFor(task) {
  const base = task === '' ? 'Grill-me interview started' : `Grilling you about: ${task}`
  return base.length <= SUMMARY_MAX_CHARS ? base : `${base.slice(0, SUMMARY_MAX_CHARS - 1)}…`
}

/**
 * Build the model-facing interview protocol for one invocation.
 *
 * @param {string} task The user's task text, or an empty string.
 * @param {number} maxQuestions Upper bound on the questions asked.
 * @param {boolean} review Whether this is the plan-reviewed variant.
 * @returns {string} The complete protocol message.
 */
export function buildProtocol(task, maxQuestions, review) {
  const taskLine = task === ''
    ? '(none given yet — explore the workspace, then open by asking what to work on)'
    : task
  const ending = review
    ? `When the interview ends:
- Recap the agreed decisions as a short numbered list, one line each.
- Then write the complete implementation plan in markdown, starting with a "# " heading: goal and success criteria, what changes where, ordered steps, risks and edge cases, tests, and any assumption you still carry.
- Change nothing in the workspace before approval: no file writes, edits, installs, or mutating commands. The plan and its review card come first.
- Present that plan for approval with one ask_user_question call: header "Plan review", question "Approve this plan and start implementing?", and two options — "Approve — start implementing (Recommended)" and "Keep planning — I'll give feedback". On approval, carry out the plan from the next step. On feedback, revise the plan and ask again. If the question is skipped, stop without changing anything.
- If plan mode is active in this session, its rules take precedence: present the same plan through exit_plan_mode instead of the approval question.
- This is a one-time setup: do not reopen the interview in later turns.`
    : `When the interview ends:
- Recap the agreed decisions as a short numbered list, one line each.
- Then continue according to the session: if plan mode is active, turn the decisions into the implementation plan and present it with exit_plan_mode (the plan must start with a "# " heading); otherwise begin the work from the first step the answers imply.
- This is a one-time setup: do not reopen the interview in later turns.`
  return `The user invoked /grill-me: interview them about this task before doing any work.

Task from the user: ${taskLine}

Rules for the interview:
1. Investigate before asking. Read the workspace (code, docs, config, history) for anything it can answer, and never ask the user what you can look up yourself.
2. Ask one question at a time through ask_user_question — never batch questions. Only if that tool is unavailable, ask the same questions one at a time in plain chat.
3. Offer 2–4 concrete options. Put your recommendation first and end that label with "(Recommended)"; give each option a one-sentence description of its trade-off. Set multi_select only when choices genuinely combine.
4. Each answer decides the next question: resolve the widest-impact decision first. Never re-ask something the user already answered, custom answers included.
5. Do not change the workspace during the interview: no file writes, edits, installs, or mutating commands. Read-only exploration is expected.
6. If a question is skipped, take your recommended answer and say so once. If the user says to stop or to just do it, stop interviewing.
7. Ask only as many questions as the open decisions need, up to ${maxQuestions}, and stop as soon as no material decision is still open.
8. Write every question, option, and recap in the language of the task text; if there is no task text, in the language of the user's most recent message; otherwise keep using the language you are already replying in.

${ending}`
}

/**
 * The user-visible settlement text of one admitted command run; the command row
 * collapses to this line, so it says what to do next rather than restating the
 * task the command line already shows.
 *
 * @param {string} task The user's task text, or an empty string.
 * @param {boolean} review Whether this run ends with a plan review.
 * @returns {string} One short sentence describing what just started.
 */
export function resultText(task, review) {
  const opening = task === ''
    ? 'Interview started — the agent asks what to work on first.'
    : 'Interview started — answer, skip, or write your own; say stop any time.'
  return review
    ? `${opening} A plan comes back for your approval before anything changes.`
    : opening
}

/** The plugin needs a command registry; without one it stays inactive. */
export const inject = ['commands']

/**
 * Register this bundle's commands.
 *
 * @param {object} ctx The Cordis plugin context.
 * @param {unknown} [config] The row's config.
 */
export function apply(ctx, config) {
  const settings = resolveConfig(config)
  // Child activation, matching shipped command producers: register only while
  // a commands service is composed, and let the child own the registrations.
  ctx.inject(['commands'], (commandCtx) => {
    for (const command of COMMANDS) {
      commandCtx.commands.register({
        name: command.name,
        description: command.description,
        input: { hint: COMMAND_HINT },
        handler: createHandler(settings, command.review),
      })
    }
  })
}

/**
 * Build one command handler; both commands share it and differ only in whether
 * the interview ends with a plan review.
 *
 * @param {{ maxQuestions: number }} settings Validated config.
 * @param {boolean} review Whether this command ends with a plan review.
 * @returns {(invocation: { agent: object, rawInput?: string }) => object} The handler.
 */
function createHandler(settings, review) {
  return ({ agent, rawInput }) => {
    const task = typeof rawInput === 'string' ? rawInput.trim() : ''
    // Producer summaries and command rows are one-liners; fold any
    // multi-line task text for them while the protocol keeps the original.
    const displayTask = task.replace(/\s+/g, ' ')
    const protocol = {
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text: buildProtocol(task, settings.maxQuestions, review) }],
      source: {
        kind: SOURCE_KIND,
        form: 'notice',
        summary: summaryFor(displayTask),
      },
    }
    try {
      if (task === '') {
        // No human text to submit, so the protocol itself opens the turn.
        agent.steer(protocol)
      } else {
        // The request stays an ordinary human message; the protocol rides
        // along as producer context claimed into the same step.
        agent.inject(protocol)
        agent.steer({
          id: randomUUID(),
          role: 'user',
          content: [{ type: 'text', text: task }],
          source: { kind: 'user' },
        })
      }
    } catch (error) {
      return { kind: 'error', text: `Could not start the interview: ${messageOf(error)}` }
    }
    return { kind: 'success', text: resultText(task, review) }
  }
}

/**
 * Read a thrown value as a sentence for a command result.
 *
 * @param {unknown} error The thrown value.
 * @returns {string} Its message, or its string form.
 */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}
