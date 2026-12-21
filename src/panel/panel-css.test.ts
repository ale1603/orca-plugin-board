import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TOKENS } from '../../test/fixtures/tokens'

// The panel follows Orca's theme only if every color comes from Orca's variables. These read the
// stylesheets as text, so a hard-coded color or a variable Orca does not set fails here.
const dir = new URL('./', import.meta.url)
const sheets = readdirSync(dir, { recursive: true })
  .map((name) => String(name).replaceAll('\\', '/'))
  .filter((name) => name.endsWith('.css'))
  .map((name) => ({ name, text: readFileSync(new URL(name, dir), 'utf8') }))
const css = sheets.map((sheet) => sheet.text.replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')

// "Frame CSS variables" in Orca's docs/reference/plugin-theme-tokens.md: all a frame gets.
const FRAME_VARIABLES = [
  '--orca-background',
  '--orca-foreground',
  '--orca-card',
  '--orca-card-foreground',
  '--orca-popover',
  '--orca-popover-foreground',
  '--orca-primary',
  '--orca-primary-foreground',
  '--orca-secondary',
  '--orca-secondary-foreground',
  '--orca-muted',
  '--orca-muted-foreground',
  '--orca-accent',
  '--orca-accent-foreground',
  '--orca-destructive',
  '--orca-destructive-foreground',
  '--orca-border',
  '--orca-input',
  '--orca-ring',
  '--orca-radius',
  '--orca-font-sans',
  '--orca-font-mono'
]

// Every CSS named color (`transparent` and `currentColor` are allowed).
const NAMED_COLORS =
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue
  blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan
  darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen
  darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey
  darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite
  forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink
  indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral
  lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen
  lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta
  maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
  mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
  navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
  paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red
  rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue
  slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white
  whitesmoke yellow yellowgreen`.split(/\s+/)

describe('panel stylesheets', () => {
  it('exist', () => {
    expect(sheets.map((sheet) => sheet.name).sort()).toEqual([
      'base.css',
      'board.css',
      'drawer.css',
      'edit.css',
      'import.css',
      'rules.css',
      'states.css',
      'ui/ui.css'
    ])
  })

  it('hold no hard-coded colors', () => {
    const literal = new RegExp(
      `#[0-9a-f]{3,8}\\b|\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\(|(?<![-\\w.#])(?:${NAMED_COLORS.join('|')})(?![-\\w])`,
      'gi'
    )
    expect(css.match(literal) ?? []).toEqual([])
  })

  it('use only the variables Orca gives a frame, or their own', () => {
    const own = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]))
    const orca = new Set(FRAME_VARIABLES)
    const used = [...css.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1] ?? '')
    expect(used.filter((name) => !orca.has(name) && !own.has(name))).toEqual([])
    expect([...own].filter((name) => name?.startsWith('--orca-'))).toEqual([])
  })

  it('are checked against fixture tokens that are exactly the frame variables', () => {
    expect(FRAME_VARIABLES).toHaveLength(22)
    expect(Object.keys(TOKENS.light).sort()).toEqual(FRAME_VARIABLES.toSorted())
    expect(Object.keys(TOKENS.dark).sort()).toEqual(FRAME_VARIABLES.toSorted())
  })

  // A shadow or a background as the only focus sign is dropped by forced colors; a transparent
  // outline shows there.
  it('never take the focus outline away', () => {
    expect(css.match(/outline(?:-style)?\s*:\s*(?:none|0)\s*[;}]/g) ?? []).toEqual([])
  })

  it('give the variables Orca sets no fallback colors', () => {
    expect(css.match(/var\(--orca-(?!font-sans)[\w-]+\s*,/g) ?? []).toEqual([])
  })
})
