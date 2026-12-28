/** A typed question that starts with "/do", "/task" or "/agent" is a job, not a question. */
const COMMAND = /^\s*\/(?:do|task|agent)\s+(\S[\s\S]*)$/i

/** The task of the command, or null when the text is a normal question. */
export function parseTaskCommand(text: string): string | null {
  const m = COMMAND.exec(text)
  return m?.[1] ? m[1].trim().slice(0, 500) : null
}

// ADR 0024. Only an exact request can select a fixed browser address.
export function directSite(task: string): string | null {
  const match =
    /^(?:please\s+)?open\s+(?:my\s+)?(facebook|google)(?:\.com)?(?:\s+for me)?(?:,?\s+please)?[.!?]*$/i.exec(
      task.trim()
    )
  if (!match) return null
  return match[1]?.toLowerCase() === 'facebook'
    ? 'https://www.facebook.com/'
    : 'https://www.google.com/'
}
