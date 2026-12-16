import { useMemo } from 'react'
import { Image, ScrollView, ScrollViewContent, View } from 'nitro-ui-renderer'
import { Badge, Button } from '../components/Bits'
import { Label } from '../components/Label'
import { posterOf } from '../components/PosterCard'
import { Pressable } from '../components/Pressable'
import { Rail } from '../components/Rail'
import { FILMS, featuredToday, filmById, formatRuntime, GENRES, isSilent, scoreOf, similarTo, sortFilms } from '../data/films'
import { shelfActions, useShelf } from '../store'
import { space, useColors } from '../theme'
import { useNav, useOpenFilm } from '../useOpen'

function greeting(hour = new Date().getHours()) {
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

export function DiscoverScreen() {
  const colors = useColors()
  const shelf = useShelf()
  const open = useOpenFilm()
  const navigation = useNav()
  const featured = featuredToday()
  const listed = shelf.watchlist.includes(featured.id)

  const continuing = useMemo(
    () => Object.keys(shelf.progress).map((id) => filmById.get(id)).filter((f) => f !== undefined),
    [shelf.progress],
  )
  const topRated = useMemo(() => sortFilms(FILMS, 'top').slice(0, 10), [])
  const silent = useMemo(() => FILMS.filter(isSilent), [])
  // Recommend from the highest-rated film the user has rated, if any.
  const favourite = useMemo(() => {
    const best = Object.entries(shelf.ratings).sort((a, b) => b[1] - a[1])[0]
    return best && best[1] >= 4 ? filmById.get(best[0]) : undefined
  }, [shelf.ratings])

  return (
    <ScrollView layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollViewContent layout={{ paddingTop: space.s, paddingBottom: space.xl }}>
        <Label variant="caption" dim lines={1} layout={{ paddingHorizontal: space.l }}>
          {greeting().toUpperCase()}
        </Label>
        <Label variant="display" lines={1} layout={{ paddingHorizontal: space.l, marginBottom: space.l }}>
          Tonight’s pick
        </Label>

        <Pressable
          onPress={() => open(featured.id)}
          layout={{ marginHorizontal: space.l, marginBottom: space.xl, padding: space.m, flexDirection: 'row', gap: space.m }}
          style={{ background: colors.surface, cornerRadius: 14 }}
        >
          <Image image={posterOf(featured.id)} resizeMode="cover" layout={{ width: 112, aspectRatio: 2 / 3 }} style={{ cornerRadius: 8 }} />
          <View layout={{ flex: 1, gap: space.s }}>
            <View layout={{ flexDirection: 'row', gap: space.xs }}>
              <Badge text="FEATURED" tone="accent" />
              <Badge text={`★ ${scoreOf(featured).toFixed(1)}`} />
            </View>
            <Label variant="title" lines={2}>
              {featured.title}
            </Label>
            <Label variant="caption" dim lines={1}>
              {`${featured.year} · ${formatRuntime(featured.runtime)} · ${featured.genre}`}
            </Label>
            <Label variant="callout" dim lines={3}>
              {featured.synopsis}
            </Label>
            <View layout={{ flex: 1 }} />
            <View layout={{ flexDirection: 'row', gap: space.s }}>
              <Button label="▶ Play" kind="primary" flex onPress={() => navigation.push('Player', { id: featured.id })} />
              <Button label={listed ? '✓' : '+'} kind={listed ? 'active' : 'secondary'} onPress={() => shelfActions.toggleWatchlist(featured.id)} />
            </View>
          </View>
        </Pressable>

        <Rail title="Continue watching" films={continuing} onOpen={open} />
        <Rail title="Top rated" detail="Shelf score" films={topRated} onOpen={open} />
        {favourite ? <Rail title={`Because you liked ${favourite.title}`} films={similarTo(favourite)} onOpen={open} /> : null}
        <Rail title="The silent era" detail={`${silent.length} films`} films={silent} onOpen={open} />
        {GENRES.map((g) => (
          <Rail key={g} title={g} films={FILMS.filter((f) => f.genre === g)} onOpen={open} />
        ))}
      </ScrollViewContent>
    </ScrollView>
  )
}
