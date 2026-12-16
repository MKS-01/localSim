import { useMemo } from 'react'
import { TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { space, useColors } from '../theme'
import { Label } from './Label'
import { Pressable } from './Pressable'

export function ProgressBar({ value, height = 4 }: { value: number; height?: number }) {
  const colors = useColors()
  const pct = `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%` as const
  return (
    <View layout={{ height, alignSelf: 'stretch' }} style={{ background: colors.raised, cornerRadius: height / 2 }}>
      <View layout={{ height, width: pct }} style={{ background: colors.accent, cornerRadius: height / 2 }} />
    </View>
  )
}

/** Small pill on top of a poster: score, watched, and so on. */
export function Badge({ text, tone = 'dark' }: { text: string; tone?: 'dark' | 'accent' | 'success' }) {
  const colors = useColors()
  const bg = tone === 'accent' ? colors.accent : tone === 'success' ? colors.success : colors.scrim
  return (
    <View layout={{ paddingHorizontal: 6, paddingVertical: 3 }} style={{ background: bg, cornerRadius: 6 }}>
      <Label variant="micro" lines={1} color={tone === 'dark' ? 0xffffffff : colors.onAccent}>
        {text}
      </Label>
    </View>
  )
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const colors = useColors()
  return (
    <Pressable
      onPress={onPress}
      layout={{ paddingHorizontal: space.m, paddingVertical: 7 }}
      style={{ background: selected ? colors.text : colors.surface, cornerRadius: 16 }}
    >
      <Label variant="callout" lines={1} color={selected ? colors.background : colors.text}>
        {label}
      </Label>
    </Pressable>
  )
}

export function Button({
  label,
  onPress,
  kind = 'secondary',
  flex,
}: {
  label: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'active'
  flex?: boolean
}) {
  const colors = useColors()
  const bg = kind === 'primary' ? colors.accent : kind === 'active' ? colors.text : colors.surface
  const fg = kind === 'primary' ? colors.onAccent : kind === 'active' ? colors.background : colors.text
  return (
    <Pressable
      onPress={onPress}
      layout={{ flex: flex ? 1 : undefined, paddingVertical: 11, paddingHorizontal: space.l, alignItems: 'center' }}
      style={{ background: bg, cornerRadius: 10 }}
    >
      <Label variant="headline" lines={1} color={fg}>
        {label}
      </Label>
    </Pressable>
  )
}

/** Five tappable stars; tapping the current rating clears it. */
export function Stars({ value, onRate }: { value: number; onRate: (n: number) => void }) {
  const colors = useColors()
  const taps = useMemo(
    () =>
      [1, 2, 3, 4, 5].map((n) => {
        const r = new TapGestureRecognizer()
        r.onTap = () => onRate(n)
        return [r]
      }),
    [onRate],
  )
  return (
    <View layout={{ flexDirection: 'row', gap: space.xs }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <View key={n} gestureRecognizers={taps[n - 1]} layout={{ paddingVertical: space.xs, paddingRight: space.xs }}>
          <Label variant="title" lines={1} color={n <= value ? colors.accent : colors.raised}>
            ★
          </Label>
        </View>
      ))}
    </View>
  )
}

export function SectionHeader({ title, detail }: { title: string; detail?: string }) {
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'baseline', paddingHorizontal: space.l, marginBottom: space.m }}>
      <Label variant="title" lines={1} layout={{ flex: 1 }}>
        {title}
      </Label>
      {detail ? (
        <Label variant="caption" dim lines={1}>
          {detail}
        </Label>
      ) : null}
    </View>
  )
}
