import { useColorScheme } from 'nitro-ui-renderer'

// Follow the system appearance: the native navigation and tab bars do, so the content
// must too, or bar titles end up dark-on-dark. 0xRRGGBBAA, as NitroUI's style props take.
const dark = {
  background: 0x0e0e10ff,
  surface: 0x1c1c20ff,
  raised: 0x2a2a30ff,
  text: 0xf2f2f2ff,
  textDim: 0x9a9aa2ff,
  accent: 0xf2c14eff,
  onAccent: 0x161618ff,
  heart: 0xff5d73ff,
  success: 0x3ecf8eff,
  scrim: 0x000000b3,
}

const light: typeof dark = {
  background: 0xf6f5f2ff,
  surface: 0xe9e7e2ff,
  raised: 0xdcd9d2ff,
  text: 0x161618ff,
  textDim: 0x5f5f66ff,
  accent: 0xc98a00ff,
  onAccent: 0xffffffff,
  heart: 0xd92d4bff,
  success: 0x13895aff,
  scrim: 0x000000b3,
}

export type Colors = typeof dark

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light
}

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24 } as const

// One type scale for the whole app; NitroUI's default of 17 everywhere reads as unstyled.
export const type = {
  display: { fontSize: 28, fontWeight: 'bold', lineHeight: 32 },
  title: { fontSize: 20, fontWeight: 'bold', lineHeight: 24 },
  headline: { fontSize: 15, fontWeight: 'semibold', lineHeight: 20 },
  body: { fontSize: 15, fontWeight: 'regular', lineHeight: 21 },
  callout: { fontSize: 13, fontWeight: 'medium', lineHeight: 17 },
  caption: { fontSize: 12, fontWeight: 'regular', lineHeight: 15 },
  micro: { fontSize: 10, fontWeight: 'bold', lineHeight: 12 },
} as const

export type TypeStyle = keyof typeof type
