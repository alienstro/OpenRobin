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

/** Shows one page and hides the others. Returns its index; an unknown id gives page 0. */
export function showPage(
  pages: { id: string; hidden: boolean | 'until-found' }[],
  id: string
): number {
  const n = Math.max(
    pages.findIndex((p) => p.id === id),
    0
  )
  pages.forEach((p, i) => (p.hidden = i !== n))
  return n
}

export interface SettingRow {
  label: string
  page: string
  words: string
}

/** Rows whose label, page name or related words hold the query. Keeps the row order. */
export function findSettings<T extends SettingRow>(rows: T[], query: string): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return rows.filter((r) => [r.label, r.page, r.words].some((s) => s.toLowerCase().includes(q)))
}
