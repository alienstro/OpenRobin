import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { findSettings, markCurrent, showPage } from '../src/renderer/settings-menu'
import { en } from '../src/shared/locales/en'
import { fil } from '../src/shared/locales/fil'
import { PERMISSION_MODES } from '../src/shared/agent-gate'
import { FALLBACK_MODELS, filterModels, suggestions } from '../src/shared/models'

// The Marker settings window: a side menu in three groups (issue 29, part of 27).
const html = readFileSync('src/renderer/settings.html', 'utf8')
const css = readFileSync('src/renderer/settings.css', 'utf8')
const ts = readFileSync('src/renderer/settings.ts', 'utf8')
const tokens = readFileSync('src/renderer/tokens.css', 'utf8')
const menu = /<nav\s+class="menu"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? ''
const rule = (selector: string): string =>
  new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*{([^}]*)}`).exec(
    css
  )?.[2] ?? ''
const PAGES = ['models', 'voice', 'screen', 'memory', 'permissions', 'apps', 'routines', 'general']
const page = (id: string): string =>
  new RegExp(`<section id="page-${id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? ''
const HIGHLIGHTER = 'var(--highlighter-mark)'

describe('settings side menu', () => {
  it('has the three groups with their links in order', () => {
    const groups = [...menu.matchAll(/data-i18n="(settings\.group[A-Za-z]+)"/g)].map((m) => m[1])
    expect(groups).toEqual(['settings.groupRobin', 'settings.groupAllowed', 'settings.groupApp'])
    const links = [...menu.matchAll(/<a href="#([a-z-]+)"/g)].map((m) => m[1])
    expect(links).toEqual(PAGES.map((id) => `h-${id}`))
  })

  it('each link names the one heading of its page', () => {
    // The search results are the last page. They have no menu link, so no link has the mark.
    expect([...html.matchAll(/<section id="page-([a-z]+)"/g)].map((m) => m[1])).toEqual([
      ...PAGES,
      'results'
    ])
    for (const id of PAGES) {
      expect(page(id), id).toMatch(
        new RegExp(`^<section id="page-${id}" aria-labelledby="h-${id}"[^>]*>\\s*<h2 id="h-${id}"`)
      )
      expect(page(id).match(/<h2/g), id).toHaveLength(1)
    }
  })

  it('opens on Key and models before the script runs', () => {
    const shown = PAGES.filter((id) => !/^<section[^>]* hidden>/.test(page(id)))
    expect(shown).toEqual(['models'])
    expect(menu.match(/<a [^>]*aria-current="true"/g)).toEqual([
      '<a href="#h-models" aria-current="true"'
    ])
  })

  it('shows the robin note in Kalam at the bottom of the menu', () => {
    expect(menu).toMatch(
      /<p class="note" data-i18n="settings\.robinNote" hidden>[^<]*<\/p>\s*<\/nav>/
    )
    expect(rule('.note')).toContain('var(--font-note)')
    expect(rule('.note')).toContain('rotate(-2deg)')
    // Kalam is only the voice of the robin (ADR 0006).
    expect(css.match(/var\(--font-note\)/g)).toHaveLength(1)
  })

  it('shows the robin note only when no key exists', () => {
    expect(ts).toMatch(/robinNote\.hidden = snap\.key\.source !== 'none'/)
  })

  it('marks the current link with the highlighter', () => {
    expect(rule(".menu a[aria-current='true'] span")).toContain(HIGHLIGHTER)
    expect(rule(".menu a[aria-current='true']")).toContain('font-weight: 700')
  })
})

describe('current link of the menu', () => {
  it('sets aria-current="true" on one link only', () => {
    const links = [0, 1, 2].map(() => {
      const attrs = new Map<string, string>([['aria-current', 'true']])
      return {
        attrs,
        setAttribute: (k: string, v: string) => void attrs.set(k, v),
        removeAttribute: (k: string) => void attrs.delete(k)
      }
    })
    markCurrent(links, 1)
    expect(links.map((l) => l.attrs.get('aria-current'))).toEqual([undefined, 'true', undefined])
  })
})

describe('settings window look', () => {
  it('writes no raw colour in settings.css', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i)
  })

  it('has the light pen-blue and the list shadow tokens', () => {
    expect(tokens).toMatch(/--pen-tint:\s*#eef2f8;/)
    expect(tokens).toMatch(/--shadow-list:\s*0 12px 28px rgb\(23 32 43 \/ 18%\);/)
    expect(tokens.replace(/\s+/g, ' ')).toContain(
      '--highlighter-mark: linear-gradient( transparent 55%, var(--highlighter) 55%, var(--highlighter) 90%, transparent 90% );'
    )
  })

  it('draws the open model list with a 2px pen-blue border, 6px under the field', () => {
    const list = rule('.combo ul')
    expect(list).toContain('border: 2px solid var(--pen)')
    expect(list).toContain('border-radius: var(--radius)')
    expect(list).toContain('box-shadow: var(--shadow-list)')
    expect(list).toContain('top: calc(100% + 6px)')
  })

  it('marks the current model with the highlighter and the active option with pen tint', () => {
    expect(rule(".combo li[aria-selected='true'] .name")).toContain(HIGHLIGHTER)
    expect(rule('.combo li.active')).toContain('var(--pen-tint)')
  })

  it('draws the Recommended tag as a pen-blue outline pill', () => {
    const badge = rule('.combo .badge')
    expect(badge).toContain('border: 1px solid var(--pen)')
    expect(badge).toContain('background: transparent')
  })

  it('keeps the side-menu layout in the scope of the settings window', () => {
    expect(html).toContain('<body class="settings">')
    expect(rule('body.settings')).toContain('grid-template-columns: 184px')
    expect(css).not.toMatch(/(^|\n)(main|section \+ section)\s*{/)
    // :where() keeps the old specificity, so a plain rule in onboarding.css still wins (#30).
    expect(rule('main:where(.tour)')).toContain('max-width: 560px')
    expect(rule(':where(.tour) .card')).toContain('background: var(--panel)')
    expect(rule(':where(.tour) ~ .foot')).toContain('position: fixed')
  })

  it('draws each check box as a switch, with a focus ring', () => {
    const boxes = [...html.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)].map((m) => m[0])
    expect(boxes.length).toBeGreaterThan(10)
    expect(css).toMatch(/\ninput\[type='checkbox'\],[^{]*{\s*accent-color: var\(--pen\)/)
    for (const b of boxes) expect(b, b).toContain('role="switch"')
    expect(/function trustToggle\([\s\S]*?\n}/.exec(ts)?.[0]).toContain("'role', 'switch'")
    const box = ".settings input[role='switch']"
    expect(rule(box)).toContain('appearance: none')
    // The knob moves, so the state does not depend on colour only.
    expect(rule(`${box}:checked::after`)).toMatch(/left: \d+px/)
    expect(css).toMatch(/\ninput:focus-visible,[^{]*{\s*outline: var\(--focus-ring\)/)
    expect(css).toMatch(/input\[role='switch'\]:disabled\s*{[^}]*opacity: 0\.5/)
  })

  it('opens at 720 × 624, so each page fits', () => {
    const main = readFileSync('src/main/settings-window.ts', 'utf8')
    for (const option of [
      'width: 720',
      'height: 624',
      'minWidth: 720',
      'minHeight: 480',
      'useContentSize: true'
    ]) {
      expect(main).toMatch(new RegExp(`\\b${option},`))
    }
  })
})

describe('settings messages', () => {
  it('has the group labels and the robin note in English and Filipino', () => {
    for (const k of [
      'settings.groupRobin',
      'settings.groupAllowed',
      'settings.groupApp',
      'settings.robinNote'
    ] as const) {
      expect(en[k], k).toBeTruthy()
      expect((fil as Record<string, string>)[k], k).toBeTruthy()
    }
    expect(en['settings.robinNote']).toBe('I need the key first. The rest has good defaults.')
  })
})

describe('model list of the settings window', () => {
  it('suggests a first model to tag as Recommended', () => {
    expect(suggestions('chat', null)[0]?.id).toBe('anthropic/claude-sonnet-5.5')
  })

  it('finds Claude Haiku 5.5 for "haiku"', () => {
    expect(filterModels('haiku', FALLBACK_MODELS.chat)[0]?.id).toBe('anthropic/claude-haiku-5.5')
  })
})

// Issue #60: a key recorder for push-to-talk and the ask box.
describe('the key recorder controls', () => {
  it('has Change and Reset to default for both shortcuts, with their texts', () => {
    for (const w of ['ptt', 'ask']) {
      expect(html).toMatch(new RegExp(`id="${w}-change"[^>]*data-i18n="keys.change"`))
      expect(html).toMatch(new RegExp(`id="${w}-reset"[^>]*data-i18n="keys.reset"`))
      expect(html).toContain(`id="${w}-keys-status"`)
    }
    expect(en['keys.change']).toBe('Change')
    expect(fil['keys.reset']).toBeTruthy()
  })

  it('keeps the double-tap triggers next to "Custom keys"', () => {
    const values = [...html.matchAll(/<option value="(double-\w+|custom|off)"/g)].map((m) => m[1])
    expect(values).toEqual(['double-ctrl', 'double-alt', 'double-shift', 'custom', 'off'])
  })
})

describe('pages of the compact window', () => {
  // settings.ts loads and saves by id, so a move must not lose or double one.
  it('each control has the same id as before', () => {
    const ids = [
      'key',
      'test',
      'key-status',
      'combo-chat',
      'combo-stt',
      'combo-tts',
      'voice',
      'voice-id',
      'models-note',
      'hotkey',
      'ptt-change',
      'ptt-reset',
      'ptt-keys-status',
      'hotkey-how',
      'hotkey-status',
      'wake-word',
      'follow',
      'captions',
      'suggestions',
      'pin',
      'shortcut-hint',
      'typed',
      'ask-row',
      'ask-keys',
      'ask-change',
      'ask-reset',
      'ask-keys-status',
      'typed-status',
      'memory-on',
      'memory-note',
      'profile',
      'profile-save',
      'profile-status',
      'history',
      'history-empty',
      'memory-clear',
      'memory-status',
      'language',
      'language-voice-note',
      'update-on',
      'update-note',
      'update-now',
      'update-restart',
      'update-open',
      'update-status',
      'permission-mode',
      'smart-box',
      'smart-navigation',
      'smart-apps',
      'smart-media',
      'smart-search',
      'always-warning',
      'morning-on',
      'morning-time',
      'morning-now',
      'morning-status',
      'routines',
      'routines-empty',
      'routine-name',
      'routine-prompt',
      'routine-kind',
      'routine-time',
      'routine-add',
      'routine-status',
      'browser-install',
      'browser-install-status',
      'browser-state',
      'browser-pair',
      'browser-code',
      'browser-unpair',
      'cua-option',
      'cua-driver',
      'cua-help',
      'apps',
      'apps-empty',
      'app-name',
      'app-target',
      'app-auth',
      'app-token',
      'app-add',
      'app-status',
      'tour',
      'save-status',
      'cancel',
      'save'
    ]
    const now = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1])
    for (const id of ids)
      expect(
        now.filter((n) => n === id),
        id
      ).toHaveLength(1)
  })

  it('puts each setting on its page', () => {
    for (const [id, control] of [
      ['permissions', 'permission-mode'],
      ['voice', 'combo-tts'],
      ['apps', 'cua-driver'],
      ['screen', 'shortcut-hint']
    ] as const) {
      expect(page(id), control).toContain(`id="${control}"`)
    }
  })

  it('hides a row that has the hidden attribute, such as the ask-box keys', () => {
    expect(html).toMatch(/<div id="ask-row" class="row between"[^>]* hidden>/)
    expect(rule('.settings .row[hidden]')).toContain('display: none')
  })

  it('stops the key recorder when another page opens', () => {
    expect(/function openPage\([\s\S]*?\n}/.exec(ts)?.[0]).toContain('cancelRecording()')
  })

  it('clears the refused keys when another page opens, so Save works there', () => {
    expect(/function openPage\([\s\S]*?\n}/.exec(ts)?.[0]).toMatch(
      /for \(const w of \['ptt', 'ask'\] as const\) if \(keyErrors\[w\]\) setKeyError\(w, ''\)/
    )
  })

  it('keeps each Add form closed, and its status outside, where Test and Run now show it', () => {
    for (const [id, field, status] of [
      ['apps', 'app-name', 'app-status'],
      ['routines', 'routine-name', 'routine-status']
    ] as const) {
      const form = /<details\b[^>]*>[\s\S]*?<\/details>/.exec(page(id))?.[0] ?? ''
      expect(form).toContain(`id="${field}"`)
      expect(form).not.toContain(`id="${status}"`)
    }
  })

  it('tells on Key and models where the voice settings are', () => {
    expect(page('models')).toContain('data-i18n="settings.soundsElsewhere"')
    expect(en['settings.soundsElsewhere']).toBe('To change how Robin sounds, open Voice and keys.')
  })

  const pages = (): { id: string; hidden: boolean }[] =>
    ['models', 'voice', 'screen'].map((id) => ({ id, hidden: false }))

  it('shows one page and hides the others', () => {
    const all = pages()
    expect(showPage(all, 'voice')).toBe(1)
    expect(all.map((p) => p.hidden)).toEqual([true, false, true])
  })

  it('shows the first page for an unknown id', () => {
    const all = pages()
    expect(showPage(all, 'nope')).toBe(0)
    expect(all.map((p) => p.hidden)).toEqual([false, true, true])
  })
})

describe('the Permissions page', () => {
  const permissions = page('permissions')
  const radios = [...permissions.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map((m) => m[0])

  it('has Ask, Smart and Always allow as radio buttons', () => {
    const group =
      /<fieldset\s+id="permission-mode"[^>]*>[\s\S]*?<\/fieldset>/.exec(permissions)?.[0] ?? ''
    expect(group).toMatch(
      /^<fieldset\s+id="permission-mode"[^>]*>\s*<legend data-i18n="settings\.modeLegend"/
    )
    expect(radios.map((r) => /value="(\w+)"/.exec(r)?.[1])).toEqual([...PERMISSION_MODES])
    for (const r of radios) {
      expect(group).toContain(r)
      expect(r).toContain('name="permission-mode"')
    }
    // An unknown stored value leaves the first choice of the page: Ask (ADR 0021).
    expect(radios.map((r) => / checked\b/.test(r))).toEqual([true, false, false])
    expect(ts).toContain("modes.find((m) => m.checked)?.value ?? 'ask'")
    expect(css).toMatch(/\.segments label:has\(:focus-visible\)\s*{\s*outline: var\(--focus-ring\)/)
  })

  it('marks the chosen mode with a bold label and the highlighter, as the menu does', () => {
    expect(rule('.segments label')).not.toContain('font-weight')
    expect(rule('.segments :checked + span')).toContain('font-weight: 700')
    expect(rule('.segments :checked + span')).toContain(HIGHLIGHTER)
  })

  it('stores the mode only on Save', () => {
    const show = /function showMode\(\)[\s\S]*?\n}/.exec(ts)?.[0] ?? ''
    expect(show).not.toContain('api.')
    expect(ts.match(/api\.save\(/g)).toHaveLength(1)
    expect(ts).toMatch(/\n {4}agentPermissionMode: modeValue\(\)/)
  })

  it('keeps the Always allow warning', () => {
    expect(en['settings.alwaysAllowWarning']).toBe(
      'Text on a web page or in an email can trick the model. With this on, nothing checks an action before it runs. OpenRobin still never types into a password field, and Esc or Stop still stops the job.'
    )
    expect(permissions).toMatch(
      /<p\s+id="always-warning"[^>]*data-i18n="settings\.alwaysAllowWarning"\s+hidden/
    )
    expect(radios[2]).toContain('aria-describedby="always-warning"')
    expect(ts).toContain("$('always-warning').hidden = modeValue() !== 'always'")
    expect(ts).toContain("$('smart-box').hidden = modeValue() !== 'smart'")
  })

  it('says that a new mode is not saved yet, and shows a mode that the prompt saved', () => {
    expect(ts).toContain("$('page-permissions').addEventListener('change', showUnsaved)")
    expect(ts).toMatch(/function showUnsaved[\s\S]*?settings\.modeNotSaved/)
    expect(ts).toMatch(/api\.onChanged\([\s\S]*?setMode\(s\.agentPermissionMode\)/)
  })

  it('hides the Mac section off macOS', () => {
    expect(permissions).toContain('<div id="mac-section" hidden>')
    expect(ts).toMatch(/\$\('mac-section'\)\.hidden = [^\n]*!navigator\.userAgent\.includes\('Mac/)
    expect(/function loadMac\(\)[\s\S]*?\n}/.exec(ts)?.[0]).toContain(
      "if ($('mac-section').hidden) return"
    )
  })

  it('names the permission in each Mac button and shows its state as text', () => {
    for (const pane of ['microphone', 'screen', 'accessibility']) {
      const id = `mac-${pane}`
      expect(permissions).toContain(`id="${id}-name"`)
      expect(permissions).toContain(`id="${id}-state"`)
      const button = new RegExp(`<button\\s+id="${id}-open"[^>]*>`).exec(permissions)?.[0]
      expect(button, id).toContain(`aria-labelledby="${id}-open ${id}-name"`)
      expect(button, id).toContain(`aria-describedby="${id}-state ${id}-help"`)
    }
    expect([en['settings.macAllowed'], en['settings.off']]).toEqual(['Allowed', 'Off'])
    expect([en['settings.macOpen'], en['settings.macAllow']]).toEqual(['Open', 'Allow…'])
  })

  it('reads the Mac states at the start, on focus and after a request', () => {
    expect(/async function init\(\)[\s\S]*?\n}/.exec(ts)?.[0]).toContain('void loadMac()')
    expect(ts).toContain("window.addEventListener('focus', () => void loadMac())")
    expect(ts).toMatch(/await api\.requestMacPermission\(pane\)\n\s*void loadMac\(\)/)
  })

  it('opens Browser and apps as a menu click does', () => {
    expect(permissions).toMatch(/<button\s+id="open-apps"/)
    expect(ts).toContain("$('open-apps').addEventListener('click', () => goTo('apps'))")
  })
})

describe('search of the settings', () => {
  const rows = [
    { label: 'Microphone', page: 'Permissions', words: 'audio record' },
    { label: 'Talk key', page: 'Voice', words: 'shortcut hotkey' },
    { label: 'Screen capture', page: 'Permissions', words: 'screenshot' }
  ]
  const labels = (query: string): string[] => findSettings(rows, query).map((r) => r.label)

  it('finds a setting by label, page name and related word', () => {
    expect(labels('talk')).toEqual(['Talk key'])
    expect(labels('permissions')).toEqual(['Microphone', 'Screen capture'])
    expect(labels('hotkey')).toEqual(['Talk key'])
  })

  it('ignores case and outer spaces', () => {
    expect(labels('  MICRO  ')).toEqual(['Microphone'])
  })

  it('finds nothing for spaces only', () => {
    expect(labels('   ')).toEqual([])
  })

  /** The rows as settings.ts reads them: the first text of the row, its page and its words. */
  const pageRows = (catalog: Record<string, string>): (typeof rows)[number][] =>
    PAGES.flatMap((id) => {
      const source = page(id)
      const text = (at: string): string => catalog[/data-i18n="([^"]+)"/.exec(at)?.[1] ?? ''] ?? ''
      return [...source.matchAll(/<\w+[^>]*\sdata-setting\b[^>]*>/g)].map((m) => ({
        label: text(source.slice(m.index)),
        page: text(source),
        words: (/data-find="([^"]+)"/.exec(m[0])?.[1] ?? '')
          .split(' ')
          .map((k) => catalog[k])
          .join(' ')
      }))
    })
  const found = (query: string, catalog: Record<string, string> = en): string[] =>
    findSettings(pageRows(catalog), query).map((r) => r.label)

  it('each page has a searchable setting', () => {
    for (const id of PAGES) expect(page(id), id).toMatch(/\sdata-setting\b/)
    for (const catalog of [en, fil]) for (const r of pageRows(catalog)) expect(r.label).toBeTruthy()
  })

  it('each setting row can be found', () => {
    const settings = PAGES.map(page).join('')
    for (const [tag] of settings.matchAll(/<(?:div|fieldset|details)\b[^>]*>/g)) {
      if (/class="row between"|^<fieldset|^<details/.test(tag)) expect(tag).toMatch(/data-setting/)
    }
  })

  it('each data-find key is in the catalog', () => {
    const keys = [...html.matchAll(/data-find="([^"]+)"/g)].flatMap((m) => m[1]!.split(' '))
    expect(keys.length).toBeGreaterThan(20)
    for (const k of keys) {
      expect(en, k).toHaveProperty([k])
      expect(fil, k).toHaveProperty([k])
    }
  })

  it('"permission" finds the mode, the 3 Mac rows, the browser link and the apps', () => {
    for (const [query, catalog] of [
      ['permission', en],
      ['pahintulot', fil]
    ] as const) {
      expect(found(query, catalog)).toEqual(
        (
          [
            'settings.modeLegend',
            // The Smart commands are on the same page. The window leaves them out when they are hidden.
            'settings.smartNavigation',
            'settings.smartMedia',
            'settings.smartApps',
            'settings.smartSearch',
            'settings.macMicrophone',
            'settings.macScreen',
            'settings.macAccessibility',
            'settings.browserAppsRow',
            'settings.browserLink',
            'settings.appsMcp'
          ] as const
        ).map((k) => catalog[k])
      )
    }
  })

  it('finds a setting by a word that is not in its label', () => {
    expect(found('api')).toEqual([en['settings.apiKey']])
    expect(found('subtitles')).toEqual([en['settings.showCaptionsWhileSpeaking']])
    expect(found('always allow')).toEqual([en['settings.modeLegend']])
    expect(found('printer')).toEqual([])
    // OpenRobin does not use the camera.
    expect(found('camera')).toEqual([])
  })

  it('has a labelled field and a status that is always in the page', () => {
    expect(menu).toMatch(
      /<input\s+id="find"\s+type="search"[^>]*data-i18n-aria-label="settings.find"/
    )
    expect(menu).toMatch(/<p id="find-status"[^>]*role="status"[^>]*><\/p>/)
    expect(en['settings.find']).toBe('Find a setting')
    expect(en['settings.noSettingMatches']).toBe('No setting matches “{query}”.')
  })

  it('leaves out a hidden row, and never reads the query as HTML', () => {
    const code = /function settingRows\([\s\S]*?\n}[\s\S]*?function search\([\s\S]*?\n}/.exec(
      ts
    )?.[0]
    expect(code).toContain("('[hidden]')")
    expect(code).not.toContain('innerHTML')
  })
})

describe('facts that the user needs to stay safe', () => {
  it('says when the microphone is on, and how to try the name', () => {
    expect(en['settings.wakeHint']).toContain('The microphone stays on while Robin waits.')
    expect(en['settings.wakeHint']).toMatch(/Close Settings to try it\.$/)
    expect(fil['settings.wakeHint']).toContain('Bukas ang mikropono habang naghihintay si Robin.')
    expect(fil['settings.wakeHint']).toMatch(/Isara ang Mga Setting para subukan ito\.$/)
    expect(en['settings.macMicrophoneHelp']).toContain('while Robin waits')
    expect(fil['settings.macMicrophoneHelp']).toContain('habang naghihintay si Robin')
  })

  it('names each use of the screen and of Accessibility', () => {
    expect(en['settings.macScreenHelp']).toMatch(
      /to your model for questions, jobs, routines and morning suggestions\. .*never keeps/
    )
    expect(fil['settings.macScreenHelp']).toMatch(/model mo .*tanong, job, routine .*umaga\./)
    expect(en['settings.macAccessibilityHelp']).toContain('agent jobs')
    expect(fil['settings.macAccessibilityHelp']).toContain('agent job')
  })

  it('shows the prompt of a routine as text in its row', () => {
    const load = /async function loadRoutines\([\s\S]*?\n}/.exec(ts)?.[0]
    expect(load).toMatch(/listRow\(r\.name, `[^`]*\$\{r\.prompt\}`/)
    // listRow writes its texts with textContent, so a prompt is never HTML.
    expect(/function listRow\([\s\S]*?\n}/.exec(ts)?.[0]).toContain('sub.textContent = help')
    expect(ts).not.toMatch(/\.title = /)
  })

  it('shows the folder of the notes as text', () => {
    expect(ts).toContain("$('memory-note').textContent = t('settings.memoryNote', { dir: m.dir })")
    for (const catalog of [en, fil]) expect(catalog['settings.memoryNote']).toContain('{dir}')
    expect(en['settings.rememberMyPreferencesAnd']).toContain('short notes of past chats')
    expect(fil['settings.rememberMyPreferencesAnd']).toContain('maiikling tala')
  })

  it('opens Key and models before it says that the key is not saved', () => {
    expect(ts).toMatch(
      /if \(!\(await persistTypedKey\(\)\)\) \{[^}]*goTo\('models'\)\s*return say\(saveStatus/
    )
  })

  it('shows the model list error on each page with a model', () => {
    expect(page('models')).toContain('id="models-note"')
    expect(page('voice')).toContain('id="voice-models-note"')
    expect(ts).toContain("for (const id of ['models-note', 'voice-models-note'])")
  })

  it('says who sets the read-only marks, and what a wrong mark does', () => {
    expect(en['settings.trustWarning']).toBe(
      'The server sets these marks. A wrong mark lets a tool run with no question.'
    )
    expect(fil['settings.trustWarning']).toMatch(/server ang nagtatakda .*maling marka .*tanong\./)
  })
})
