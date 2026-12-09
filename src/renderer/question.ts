import { questionParts } from '../shared/job-labels'

/**
 * Show a permission question with the highlighter on the action. The action comes from the
 * model, so it goes in as text only, never as markup (issue 31).
 */
export function fillQuestion(el: HTMLElement, action: string): void {
  const [before, after] = questionParts()
  const mark = document.createElement('mark')
  mark.className = 'hl'
  mark.textContent = action
  el.replaceChildren(before, mark, after)
}
