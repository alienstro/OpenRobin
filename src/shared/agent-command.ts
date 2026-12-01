/** A typed question that starts with "/do", "/task" or "/agent" is a job, not a question. */
const COMMAND = /^\s*\/(?:do|task|agent)\s+(\S[\s\S]*)$/i

/** The task of the command, or null when the text is a normal question. */
export function parseTaskCommand(text: string): string | null {
  const m = COMMAND.exec(text)
  return m?.[1] ? m[1].trim().slice(0, 500) : null
}
