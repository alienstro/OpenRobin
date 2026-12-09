/** A section is current when its top is this many px under the top of the scroll area, or higher. */
export const SPY_LINE = 40

/** Index of the current section: the last one whose top passed the line, else the first (issue 29). */
export function currentSection(tops: number[], line: number): number {
  let n = 0
  tops.forEach((top, i) => {
    if (top <= line) n = i
  })
  return n
}

type Mark = {
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
}

/** Puts aria-current="true" on link `n` only. The CSS draws the highlighter from it (issue 29). */
export function markCurrent(links: Mark[], n: number): void {
  links.forEach((a, i) =>
    i === n ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')
  )
}
