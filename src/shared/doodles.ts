/**
 * The built-in doodles of the robin (ADR 0014): polylines in a 0..100 box, the same form as a
 * SKETCH tag. No Electron imports, so the unit tests can run it.
 */

export type Point = [number, number]
/** Strokes of a doodle or a sketch. Each stroke is a list of points in a 0..100 box. */
export type Strokes = Point[][]

export const DOODLE_NAMES = [
  'star',
  'heart',
  'apple',
  'sun',
  'cloud',
  'smiley',
  'check',
  'cross',
  'question',
  'exclamation',
  'lightbulb',
  'sparkle'
] as const
export type DoodleName = (typeof DOODLE_NAMES)[number]

/** `n` points on an ellipse, from angle `from` to angle `to` in degrees (0 = right, clockwise). */
function arc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  from: number,
  to: number,
  n: number
): Point[] {
  const out: Point[] = []
  for (let i = 0; i < n; i++) {
    const a = ((from + ((to - from) * i) / (n - 1)) * Math.PI) / 180
    out.push([
      Math.round((cx + rx * Math.cos(a)) * 10) / 10,
      Math.round((cy + ry * Math.sin(a)) * 10) / 10
    ])
  }
  return out
}

function star(): Point[] {
  const pts: Point[] = []
  for (let k = 0; k <= 10; k++) {
    const r = k % 2 === 0 ? 46 : 19
    const a = ((-90 + k * 36) * Math.PI) / 180
    pts.push([
      Math.round((50 + r * Math.cos(a)) * 10) / 10,
      Math.round((53 + r * Math.sin(a)) * 10) / 10
    ])
  }
  return pts
}

const ray = (deg: number): Point[] => {
  const a = (deg * Math.PI) / 180
  const at = (r: number): Point => [
    Math.round((50 + r * Math.cos(a)) * 10) / 10,
    Math.round((50 + r * Math.sin(a)) * 10) / 10
  ]
  return [at(30), at(46)]
}

export const DOODLES: Record<DoodleName, Strokes> = {
  star: [star()],
  heart: [
    [
      [50, 90],
      [22, 64],
      [8, 40],
      [10, 22],
      [24, 10],
      [40, 12],
      [50, 26],
      [60, 12],
      [76, 10],
      [90, 22],
      [92, 40],
      [78, 64],
      [50, 90]
    ]
  ],
  apple: [
    [
      [50, 30],
      [38, 22],
      [22, 24],
      [10, 40],
      [10, 60],
      [20, 80],
      [34, 92],
      [50, 88],
      [66, 92],
      [80, 80],
      [90, 60],
      [90, 40],
      [78, 24],
      [62, 22],
      [50, 30]
    ],
    [
      [50, 30],
      [52, 18],
      [56, 6]
    ],
    [
      [54, 16],
      [64, 6],
      [78, 6],
      [70, 16],
      [54, 16]
    ]
  ],
  sun: [arc(50, 50, 20, 20, 0, 360, 16), ...[0, 60, 120, 180, 240, 300].map(ray)],
  cloud: [
    [
      [14, 70],
      [6, 58],
      [12, 44],
      [26, 42],
      [30, 28],
      [46, 22],
      [60, 30],
      [70, 22],
      [84, 28],
      [88, 42],
      [96, 52],
      [92, 66],
      [80, 72],
      [14, 70]
    ]
  ],
  smiley: [
    arc(50, 50, 44, 44, 0, 360, 20),
    [
      [36, 36],
      [36, 46]
    ],
    [
      [64, 36],
      [64, 46]
    ],
    [
      [30, 62],
      [40, 72],
      [50, 75],
      [60, 72],
      [70, 62]
    ]
  ],
  check: [
    [
      [12, 54],
      [38, 80],
      [90, 16]
    ]
  ],
  cross: [
    [
      [16, 16],
      [84, 84]
    ],
    [
      [84, 16],
      [16, 84]
    ]
  ],
  question: [
    [
      [28, 30],
      [34, 14],
      [50, 8],
      [66, 14],
      [72, 30],
      [64, 44],
      [50, 52],
      [50, 68]
    ],
    [
      [50, 84],
      [50, 90]
    ]
  ],
  exclamation: [
    [
      [50, 8],
      [50, 66]
    ],
    [
      [50, 84],
      [50, 90]
    ]
  ],
  lightbulb: [
    [
      [38, 70],
      [30, 56],
      [22, 42],
      [24, 24],
      [36, 10],
      [50, 6],
      [64, 10],
      [76, 24],
      [78, 42],
      [70, 56],
      [62, 70],
      [38, 70]
    ],
    [
      [38, 78],
      [62, 78]
    ],
    [
      [40, 86],
      [60, 86]
    ],
    [
      [46, 94],
      [54, 94]
    ]
  ],
  sparkle: [
    [
      [50, 4],
      [56, 44],
      [96, 50],
      [56, 56],
      [50, 96],
      [44, 56],
      [4, 50],
      [44, 44],
      [50, 4]
    ],
    [
      [82, 8],
      [82, 26]
    ],
    [
      [73, 17],
      [91, 17]
    ]
  ]
}

export function isDoodleName(s: string): s is DoodleName {
  return (DOODLE_NAMES as readonly string[]).includes(s)
}
