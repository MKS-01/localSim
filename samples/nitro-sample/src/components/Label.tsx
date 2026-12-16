import type { ComponentProps } from 'react'
import { Text } from 'nitro-ui-renderer'
import { type TypeStyle, type, useColors } from '../theme'

type TextProps = ComponentProps<typeof Text>

interface Props {
  variant?: TypeStyle
  dim?: boolean
  color?: number
  lines?: number
  align?: TextProps['textAlign']
  layout?: TextProps['layout']
  children: string
}

/** Text on the app's type scale. Single-line labels use iOS's faster core-text path. */
export function Label({ variant = 'body', dim, color, lines = 0, align, layout, children }: Props) {
  const colors = useColors()
  const t = type[variant]
  const shared = {
    fontSize: t.fontSize,
    fontWeight: t.fontWeight,
    color: color ?? (dim ? colors.textDim : colors.text),
    textAlign: align,
    layout,
  }
  // core-text is only allowed with a literal single line, hence two branches.
  return lines === 1 ? (
    <Text {...shared} numberOfLines={1} iosRenderer="core-text">
      {children}
    </Text>
  ) : (
    <Text {...shared} numberOfLines={lines} lineHeight={t.lineHeight}>
      {children}
    </Text>
  )
}
