# dsh-grill-me

`/grill-me` for DeepSeek Harness — the same behavior as Google Antigravity's
[`/grill-me`](https://antigravity.google/docs/commands/grill-me): the agent
interviews you about a task **one question at a time, each with a recommended
answer first**, and reads your codebase itself instead of asking what the code
already answers. Work starts only once you two agree on the task.
`/grill-plan` runs the same interview and then brings back a written plan for
your approval before anything changes.

## Install

- **Plugin market:** install from the DSH plugin market once the catalog entry is listed — search for **Grill me**, or open the entry for `phuang305/dsh-grill-me`.
- **From this repository** (DSH Desktop: **Settings → Plugins → Add plugin** and paste the URL):

  ```sh
  dsh plugin --profile <profile> add github:phuang305/dsh-grill-me
  ```

- **Prebuilt tarball** (no source checkout, no build step):

  ```sh
  dsh plugin --profile <profile> add https://github.com/phuang305/dsh-grill-me/releases/latest/download/dsh-grill-me.tgz
  ```

Both commands install into the named profile; the Desktop app manages its own profile, so use its Plugins page there.

## Usage

Type the command in the message composer:

```
/grill-me Add per-user rate limiting to the bookmarks API
```

- Each question arrives as one `ask_user_question` card: 2–4 concrete options,
  the recommendation first and labeled `(Recommended)`, plus the card's own
  write-in and skip.
- Skipped questions fall back to the recommended answer; "stop" or "just do
  it" ends the interview.
- When no material decision is left, the agent recaps the agreed decisions and
  then starts the work.
- Bare `/grill-me` explores the workspace and first asks what to work on.
- `/grill-plan <task>` is the reviewed variant: after the recap the agent writes
  the plan and asks **Approve — start implementing** or **Keep planning**, and
  changes nothing until you approve.

### With a plan review

Antigravity writes the combined form `/plan /grill-me <task>`. DSH cannot stack
two slash commands on one line — a command owns everything after its name, so
`/plan /grill-me <task>` would hand `/grill-me <task>` to the model as plain
text. The reviewed variant is therefore its own command:

| Form | What happens |
|---|---|
| `/grill-plan <task>` | One line: interview, then a written implementation plan and an **Approve — start implementing / Keep planning** card. Nothing changes before you approve. |
| `/plan` then `/grill-me <task>` | If you prefer DSH's native plan mode: enable it first and use the plain command; plan-mode rules then take precedence and the plan arrives through `exit_plan_mode`. |

`/grill-plan` does not switch plan mode on. In the Web profile plan mode is
mounted inside each agent preset, beneath the agent's own scope, where a plugin
can reach neither its service nor its command — so the reviewed variant carries
its own approval step instead and behaves the same in every preset.

## Configuration

The row accepts one optional field in your profile's `cordis.patch.yml`:

```yaml
- id: dsh-grill-me
  name: 'dsh-grill-me'
  config:
    maxQuestions: 8        # upper bound on the questions asked (1–40)
```

Unknown keys fail at load, so a typo cannot silently change behavior.

## How it works

Both commands register through the Host `ctx.commands` registry and share one
handler; `/grill-plan` only changes how the interview ends. Given a task the
handler submits your request as an ordinary human message and injects the
interview protocol as a `notice`-form `grill-me` context message claimed into
the same step; bare input has no human text to submit, so the protocol itself
opens the turn and Chat presents it as that turn's request. Either way every
piece is a logged `user/message`:

- the transcript shows your request plus a compact, expandable **grill-me**
  row (expanding it shows exactly what the agent was told) instead of a hidden
  prompt or a giant user bubble;
- resume, fork, and replay keep the instructions without any plugin state;
- the protocol is guidance, not enforcement — tool permissions and plan mode
  still decide what the agent may do while it interviews.

## Limitations

- Interview quality follows the model; the read-only request is a written
  instruction, like Antigravity's.
- `/grill-plan` reviews through an `ask_user_question` card, not DSH's native
  plan-mode review, and the session is not in plan mode. For the native card,
  enable plan mode yourself and use `/grill-me`.
- The question cards need the `ask_user_question` tool. Without it (for example
  a preset or surface that does not mount it) the protocol falls back to plain
  chat questions, one at a time.
- The protocol text stays in the conversation history for the session
  (roughly 470 tokens, or 630 for `/grill-plan`) — the trade-off for having no
  plugin state.
- Only the plugin's title and description are localized. The `/` menu
  description, input hint, and command result row stay English because only
  first-party commands get localized labels.
- No attachments on the command in this version.
- The npm package `dsh-plugin-grill-me` registers the same `/grill-me` command,
  so enable only one of them.
- An unrelated npm package named `dsh-grill-me` exists; this plugin installs
  from this repository or its release tarball, never from that npm name.

## License

MIT © phuang305. See [LICENSE](LICENSE).
