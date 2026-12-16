import { useMemo } from 'react'
import { ScrollView, ScrollViewContent, View } from 'nitro-ui-renderer'
import { Button, SectionHeader } from '../components/Bits'
import { Label } from '../components/Label'
import { Rail } from '../components/Rail'
import { filmById, GENRES } from '../data/films'
import { shelfActions, useShelf } from '../store'
import { space, useColors } from '../theme'
import { useOpenFilm } from '../useOpen'

function Stat({ value, label }: { value: string; label: string }) {
  const colors = useColors()
  return (
    <View layout={{ flex: 1, padding: space.m, gap: 2 }} style={{ background: colors.surface, cornerRadius: 12 }}>
      <Label variant="title" lines={1}>
        {value}
      </Label>
      <Label variant="caption" dim lines={1}>
        {label}
      </Label>
    </View>
  )
}

export function ShelfScreen() {
  const colors = useColors()
  const shelf = useShelf()
  const open = useOpenFilm()
  const films = (ids: readonly string[]) => ids.map((id) => filmById.get(id)).filter((f) => f !== undefined)

  const watched = useMemo(
    () => films(Object.entries(shelf.watched).sort((a, b) => b[1] - a[1]).map(([id]) => id)),
    [shelf.watched],
  )
  const watchlist = useMemo(() => films(shelf.watchlist), [shelf.watchlist])
  const rated = useMemo(() => films(Object.keys(shelf.ratings)), [shelf.ratings])
  const minutes = watched.reduce((sum, f) => sum + f.runtime, 0)
  const ratings = Object.values(shelf.ratings)
  const avg = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : '–'
  const byGenre = GENRES.map((g) => ({ g, n: watched.filter((f) => f.genre === g).length })).filter((x) => x.n > 0)
  const maxN = Math.max(1, ...byGenre.map((x) => x.n))
  const empty = watched.length + watchlist.length + rated.length === 0

  return (
    <ScrollView layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollViewContent layout={{ paddingTop: space.s, paddingBottom: space.xl }}>
        <View layout={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l, marginBottom: space.s }}>
          <Stat value={String(watched.length)} label="Watched" />
          <Stat value={`${Math.floor(minutes / 60)}h ${minutes % 60}m`} label="Time watched" />
        </View>
        <View layout={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l, marginBottom: space.xl }}>
          <Stat value={String(watchlist.length)} label="On watchlist" />
          <Stat value={avg === '–' ? avg : `★ ${avg}`} label="Average rating" />
        </View>

        {empty ? (
          <View layout={{ padding: space.xl, alignItems: 'center', gap: space.s }}>
            <Label variant="headline">Your shelf is empty</Label>
            <Label variant="callout" dim align="center">
              Add films to your watchlist, rate them, or play one from Discover.
            </Label>
          </View>
        ) : null}

        <Rail title="Watchlist" detail={`${watchlist.length}`} films={watchlist} onOpen={open} />
        <Rail title="Recently watched" films={watched} onOpen={open} />
        <Rail title="Rated" films={rated} onOpen={open} />

        {byGenre.length ? (
          <View layout={{ marginBottom: space.xl }}>
            <SectionHeader title="Genres watched" />
            <View layout={{ paddingHorizontal: space.l, gap: space.s }}>
              {byGenre.map(({ g, n }) => (
                <View key={g} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                  <Label variant="callout" lines={1} layout={{ width: 96 }}>
                    {g}
                  </Label>
                  <View layout={{ flex: 1, height: 10 }}>
                    <View layout={{ height: 10, width: `${Math.round((n / maxN) * 100)}%` }} style={{ background: colors.accent, cornerRadius: 5 }} />
                  </View>
                  <Label variant="caption" dim lines={1} layout={{ width: 20 }} align="end">
                    {String(n)}
                  </Label>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {!empty ? (
          <View layout={{ paddingHorizontal: space.l }}>
            <Button label="Clear shelf" onPress={shelfActions.reset} />
          </View>
        ) : null}
      </ScrollViewContent>
    </ScrollView>
  )
}
