import { memo } from 'react'
import type { Style } from '../game/types'

/** Hand-drawn pixel icons, rendered as crisp SVG rects. */

const PAL: Record<string, string> = {
  k: '#1e1a16',
  w: '#fafafa',
  r: '#c94a3a',
  R: '#8e2a20',
  y: '#f2c94c',
  o: '#e8792b',
  G: '#5fae3c',
  D: '#3f7f26',
  g: '#a3a3a3',
  s: '#8c8c8c',
  S: '#6a6a6a',
  p: '#e8dfc8',
  P: '#d9c49a',
  b: '#8fd0f5',
  B: '#3d6fd1',
  d: '#5b3a22',
  c: '#707070',
  x: '#4d4a5c',
  n: '#3f2c1b',
  f: '#8b5a2b',
  e: '#6b4a2c',
  v: '#6c3a99',
  z: '#3a3a3a',
}

const ICONS = {
  plus: [
    '............',
    '....kkkk....',
    '....kwwk....',
    '....kwwk....',
    'kkkkkwwkkkkk',
    'kwwwwwwwwwwk',
    'kwwwwwwwwwwk',
    'kkkkkwwkkkkk',
    '....kwwk....',
    '....kwwk....',
    '....kkkk....',
    '............',
  ],
  map: [
    '............',
    '.kkkkkkkkkk.',
    '.kPPGPPPBPk.',
    '.kPGGGPPBBk.',
    '.kPPGPPrPBk.',
    '.kPPPPrrrPk.',
    '.kBPPPPrPPk.',
    '.kBBPPPPGGk.',
    '.kPBPPrPGGk.',
    '.kPPPPPPPPk.',
    '.kkkkkkkkkk.',
    '............',
  ],
  book: [
    '............',
    '..kkkkkkkkk.',
    '.kRrrrrrrrk.',
    '.kRryyyyrrk.',
    '.kRrrrrrrrk.',
    '.kRryyyrrrk.',
    '.kRrrrrrrrk.',
    '.kRrrrrrrrk.',
    '.kRwwwwwwwk.',
    '.kRkkkkkkkk.',
    '..k.........',
    '............',
  ],
  sun: [
    '.....yy.....',
    '..y..yy..y..',
    '...y....y...',
    '....oooo....',
    'y..oyyyyo..y',
    'yy.oyyyyo.yy',
    '...oyyyyo...',
    '....oooo....',
    '...y....y...',
    '..y..yy..y..',
    '.....yy.....',
    '............',
  ],
  miss: [
    '............',
    '.kk......kk.',
    '.krk....krk.',
    '..krk..krk..',
    '...krkkrk...',
    '....krrk....',
    '....krrk....',
    '...krkkrk...',
    '..krk..krk..',
    '.krk....krk.',
    '.kk......kk.',
    '............',
  ],
  gear: [
    '............',
    '.....gg.....',
    '..gg.gg.gg..',
    '..gggggggg..',
    '...ggSSgg...',
    '.gggS..Sggg.',
    '.gggS..Sggg.',
    '...ggSSgg...',
    '..gggggggg..',
    '..gg.gg.gg..',
    '.....gg.....',
    '............',
  ],
  fire: [
    '.....o......',
    '.....oo.....',
    '....ooo.....',
    '...ooyoo....',
    '...oyyyo.o..',
    '..ooyyyooo..',
    '..oyywyyoo..',
    '..oyywwyyo..',
    '..oyywwyyo..',
    '...oyyyyo...',
    '....oooo....',
    '............',
  ],
  check: [
    '............',
    '..........kk',
    '.........kGk',
    '........kGk.',
    'kk.....kGk..',
    'kGk...kGk...',
    '.kGk.kGk....',
    '..kGkGk.....',
    '...kGk......',
    '....k.......',
    '............',
    '............',
  ],
  warn: [
    '.....kk.....',
    '....kyyk....',
    '....kyyk....',
    '...kyyyyk...',
    '...kykkyk...',
    '..kyykkyyk..',
    '..kyykkyyk..',
    '.kyyyyyyyyk.',
    '.kyyykkyyyk.',
    'kyyyyyyyyyyk',
    'kkkkkkkkkkkk',
    '............',
  ],
  skull: [
    '............',
    '...kkkkkk...',
    '..kwwwwwwk..',
    '.kwwwwwwwwk.',
    '.kwkkwwkkwk.',
    '.kwkkwwkkwk.',
    '.kwwwkkwwwk.',
    '..kwwwwwwk..',
    '..kwkwkwkk..',
    '...kkkkkk...',
    '............',
    '............',
  ],
  close: [
    '..........',
    '.kk....kk.',
    '.kwk..kwk.',
    '..kwkkwk..',
    '...kwwk...',
    '...kwwk...',
    '..kwkkwk..',
    '.kwk..kwk.',
    '.kk....kk.',
    '..........',
  ],
  heart: ['.kk...kk.', 'krrk.krrk', 'krwrkrrrk', 'krrrrrrrk', '.krrrrrk.', '..krrrk..', '...krk...', '....k....'],
  heartHalf: ['.kk...kk.', 'krrk.kzzk', 'krwrkzzzk', 'krrrrzzzk', '.krrrzzk.', '..krrzk..', '...krk...', '....k....'],
  heartEmpty: ['.kk...kk.', 'kzzk.kzzk', 'kzzzkzzzk', 'kzzzzzzzk', '.kzzzzzk.', '..kzzzk..', '...kzk...', '....k....'],
  cottage: [
    '............',
    '.....rr..cc.',
    '....rrrr.cc.',
    '...rrrrrrcc.',
    '..rrrrrrrrr.',
    '.RRRRRRRRRRR',
    '..pppppppp..',
    '..pbbpppbp..',
    '..pbbpddpp..',
    '..ppppddpp..',
    '..ssssssss..',
    '............',
  ],
  tower: [
    '...s.s.s.s..',
    '...sssssss..',
    '....sssss...',
    '....sbsss...',
    '....sssss...',
    '....rsssr...',
    '....rsbsr...',
    '....sssss...',
    '....ssdss...',
    '....ssdss...',
    '...SSSSSSS..',
    '............',
  ],
  library: [
    '.....xx.....',
    '....xxxx....',
    '...xxxxxx...',
    '..xxxxxxxx..',
    '.xxxxxxxxxx.',
    '..ssssssss..',
    '..sbbrrbbs..',
    '..sbbrrbbs..',
    '..srrddrrs..',
    '..srrddrrs..',
    '.SSSSSSSSSS.',
    '............',
  ],
  windmill: [
    '.d.......d..',
    '..d.....d...',
    '...d...d....',
    '....dnd.....',
    '.....n......',
    '....dxd.....',
    '...dpppd....',
    '..d.pbp.d...',
    '....ppp.....',
    '....pdp.....',
    '...sssss....',
    '............',
  ],
  farm: [
    '............',
    '........rrr.',
    '.......rrrrr',
    '........ddd.',
    '.y.y.y..dnd.',
    '.G.G.G..dnd.',
    'ffffffffffff',
    '.y.y.y......',
    '.G.G.G......',
    'ffffffffffff',
    'eeeeeeeeeeee',
    '............',
  ],
} satisfies Record<string, string[]>

export type IconName = keyof typeof ICONS

export const PixelIcon = memo(function PixelIcon({
  name,
  size = 24,
  className,
}: {
  name: IconName
  size?: number
  className?: string
}) {
  const rows = ICONS[name]
  const h = rows.length
  const w = rows[0].length
  const rects: React.ReactElement[] = []
  rows.forEach((row, y) => {
    let x = 0
    while (x < w) {
      const ch = row[x]
      if (ch === '.') {
        x++
        continue
      }
      let run = 1
      while (x + run < w && row[x + run] === ch) run++
      rects.push(<rect key={`${x},${y}`} x={x} y={y} width={run} height={1} fill={PAL[ch]} />)
      x += run
    }
  })
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={size}
      height={(size * h) / w}
      shapeRendering="crispEdges"
      className={className}
      aria-hidden
    >
      {rects}
    </svg>
  )
})

export const STYLE_ICON: Record<Style, IconName> = {
  cottage: 'cottage',
  tower: 'tower',
  library: 'library',
  windmill: 'windmill',
  farm: 'farm',
}
