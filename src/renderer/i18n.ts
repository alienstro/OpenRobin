import { getLocale, setLocale, t, type MessageKey } from '../shared/i18n'

declare global {
  interface Window {
    /** The locale code of this window. The preload sets it (src/preload/index.ts). */
    openrobinLocale?: string
  }
}

setLocale(window.openrobinLocale ?? 'en')

/** The main process changed the language: this window draws its texts in the new language. */
export function switchLocale(code: string): void {
  setLocale(code)
  document.documentElement.lang = code
}

const RICH_TAGS = new Set(['b', 'em', 'code', 'kbd', 'a'])

/**
 * Put a text into an element. The text may hold <b>, <em>, <code>, <kbd> and <a>. Every other
 * tag stays plain text, so a catalog can never add a script or an image. An <a> has no address
 * of its own: it takes the `data-link` address of the element, so a catalog cannot add a link.
 */
export function setRich(el: Element, text: string): void {
  const link = el.getAttribute('data-link')
  el.replaceChildren()
  let parent: Element = el
  for (const part of text.split(/(<\/?(?:b|em|code|kbd|a)>)/)) {
    const m = /^<(\/?)(\w+)>$/.exec(part)
    if (m && RICH_TAGS.has(m[2] as string)) {
      if (m[1]) parent = parent.parentElement && parent !== el ? parent.parentElement : el
      else {
        const child = document.createElement(m[2] as string)
        if (m[2] === 'a' && link) {
          child.setAttribute('href', link)
          child.setAttribute('data-external', '')
        }
        parent.appendChild(child)
        parent = child
      }
    } else if (part) {
      parent.appendChild(document.createTextNode(part))
    }
  }
}

const key = (v: string | null): MessageKey => v as MessageKey

/**
 * Fill the texts of a page from the catalog. The markup marks each place:
 * `data-i18n` (the text), `data-i18n-placeholder`, `data-i18n-title`, `data-i18n-aria-label`.
 */
export function applyI18n(root: ParentNode = document): void {
  document.documentElement.lang = getLocale().code
  for (const el of root.querySelectorAll('[data-i18n]')) {
    setRich(el, t(key(el.getAttribute('data-i18n'))))
  }
  for (const attr of ['placeholder', 'title', 'aria-label']) {
    for (const el of root.querySelectorAll(`[data-i18n-${attr}]`)) {
      el.setAttribute(attr, t(key(el.getAttribute(`data-i18n-${attr}`))))
    }
  }
  const title = document.querySelector('title[data-i18n]')
  if (title) document.title = t(key(title.getAttribute('data-i18n')))
}

/** Open the address of a clicked <a data-external> with `open` (the page gives its own opener). */
export function onExternalLink(open: (url: string) => void): void {
  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest('a[data-external]')
    if (!a) return
    e.preventDefault()
    open(a.getAttribute('href') ?? '')
  })
}

export { t, tn, getLocale } from '../shared/i18n'
