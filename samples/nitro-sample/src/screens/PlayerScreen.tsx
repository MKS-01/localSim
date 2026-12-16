import { useEffect, useRef, useState } from 'react'
import { Image, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { Chip, ProgressBar } from '../components/Bits'
import { Label } from '../components/Label'
import { posterOf } from '../components/PosterCard'
import { Pressable } from '../components/Pressable'
import { filmById } from '../data/films'
import type { Routes } from '../routes'
import { shelfActions, shelfSnapshot } from '../store'
import { space } from '../theme'

// A stand-in player: no video, just a clock. At 1× one real second is one film minute,
// so a whole film plays in about 90 s: enough to test progress, resume and "watched".
const SPEEDS = [1, 2, 4] as const
const TICK_MS = 250
const WHITE = 0xffffffff
const DIM = 0xffffff99

const clock = (min: number) => {
  const total = Math.max(0, Math.round(min * 60))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}

function Control({ label, onPress, big }: { label: string; onPress: () => void; big?: boolean }) {
  const size = big ? 76 : 56
  return (
    <Pressable
      onPress={onPress}
      layout={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      style={{ background: big ? WHITE : 0xffffff22, cornerRadius: size / 2 }}
    >
      <Label variant={big ? 'title' : 'callout'} lines={1} color={big ? 0x000000ff : WHITE}>
        {label}
      </Label>
    </Pressable>
  )
}

export function PlayerScreen({ route }: { route: { params: Routes['Player'] } }) {
  const film = filmById.get(route.params.id)!
  const insets = useSafeAreaInsets()
  const [minutes, setMinutes] = useState(() => (shelfSnapshot().progress[film.id] ?? 0) * film.runtime)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1)
  const latest = useRef(minutes)
  latest.current = minutes

  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => {
      setMinutes((m) => {
        const next = Math.min(film.runtime, m + (TICK_MS / 1000) * speed)
        if (next >= film.runtime) setPlaying(false)
        return next
      })
    }, TICK_MS)
    return () => clearInterval(t)
  }, [playing, speed, film.runtime])

  // Save on leave, and on pause, rather than every tick.
  useEffect(() => () => shelfActions.setProgress(film.id, latest.current / film.runtime), [film.id, film.runtime])
  useEffect(() => {
    if (!playing) shelfActions.setProgress(film.id, latest.current / film.runtime)
  }, [playing, film.id, film.runtime])

  const seek = (delta: number) => setMinutes((m) => Math.min(film.runtime, Math.max(0, m + delta)))
  const done = minutes >= film.runtime

  return (
    <View layout={{ flex: 1, paddingBottom: insets.bottom + space.xl }} style={{ background: 0x000000ff }}>
      <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl }}>
        <Image image={posterOf(film.id)} resizeMode="cover" layout={{ width: '62%', aspectRatio: 2 / 3 }} style={{ cornerRadius: 12 }} />
      </View>
      <View layout={{ paddingHorizontal: space.xl, gap: space.s }}>
        <Label variant="title" color={WHITE} lines={1}>
          {film.title}
        </Label>
        <Label variant="caption" color={DIM} lines={1}>
          {done ? 'Finished · marked as watched' : playing ? `Playing at ${speed}×` : 'Paused'}
        </Label>
        <View layout={{ marginTop: space.m }}>
          <ProgressBar value={minutes / film.runtime} height={6} />
        </View>
        <View layout={{ flexDirection: 'row' }}>
          <Label variant="caption" color={DIM} lines={1} layout={{ flex: 1 }}>
            {clock(minutes)}
          </Label>
          <Label variant="caption" color={DIM} lines={1}>
            {`-${clock(film.runtime - minutes)}`}
          </Label>
        </View>
      </View>
      <View layout={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: space.xl, marginVertical: space.xl }}>
        <Control label="−10" onPress={() => seek(-10)} />
        <Control big label={playing ? 'II' : '▶'} onPress={() => (done ? (setMinutes(0), setPlaying(true)) : setPlaying(!playing))} />
        <Control label="+10" onPress={() => seek(10)} />
      </View>
      <View layout={{ flexDirection: 'row', justifyContent: 'center', gap: space.s }}>
        {SPEEDS.map((s) => (
          <Chip key={s} label={`${s}×`} selected={s === speed} onPress={() => setSpeed(s)} />
        ))}
      </View>
    </View>
  )
}
