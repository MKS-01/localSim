import { type ReactNode, useMemo } from 'react'
import type { ComponentProps } from 'react'
import { AnimationCurve, TapGestureRecognizer, View } from 'nitro-ui-renderer'

type ViewProps = ComponentProps<typeof View>
type NativeView = Parameters<NonNullable<TapGestureRecognizer['onTap']>>[1]

// A tap, not a zero-delay long press: inside a List, a long press that begins on touch
// down would win over the scroll pan. The pulse confirms the tap instead.
function pulse(view: NativeView) {
  view
    .animate(0.08, AnimationCurve.EaseOut, () => view.setScale(0.95, 0.95, 1))
    .startAnimation()
  setTimeout(() => view.animateSpring(0.35, 0.6, () => view.setScale(1, 1, 1)).startAnimation(), 80)
}

interface Props {
  onPress: () => void
  layout?: ViewProps['layout']
  style?: ViewProps['style']
  children: ReactNode
}

export function Pressable({ onPress, layout, style, children }: Props) {
  const tap = useMemo(() => {
    const r = new TapGestureRecognizer()
    r.onTap = (_, view) => {
      pulse(view)
      onPress()
    }
    return [r]
  }, [onPress])
  return (
    <View gestureRecognizers={tap} layout={layout} style={style}>
      {children}
    </View>
  )
}
