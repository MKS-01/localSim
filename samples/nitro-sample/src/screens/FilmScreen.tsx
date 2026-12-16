import { useCallback } from 'react'
import { Image, ScrollView, ScrollViewContent, TextInput, View } from 'nitro-ui-renderer'
import { Badge, Button, ProgressBar, SectionHeader, Stars } from '../components/Bits'
import { Label } from '../components/Label'
import { posterOf } from '../components/PosterCard'
import { Rail } from '../components/Rail'
import { filmById, formatRuntime, isSilent, scoreOf, similarTo } from '../data/films'
import type { Routes } from '../routes'
import { shelfActions, shelfSnapshot, useShelf } from '../store'
import { space, useColors } from '../theme'
import { useNav, useOpenFilm } from '../useOpen'

function DetailRow({ label, value }: { label: string; value: string }) {
  const colors = useColors()
  return (
    <View layout={{ flexDirection: 'row', paddingVertical: 10, paddingHorizontal: space.m }} style={{ background: colors.surface }}>
      <Label variant="callout" dim lines={1} layout={{ width: 96 }}>
        {label}
      </Label>
      <Label variant="callout" lines={1} layout={{ flex: 1 }}>
        {value}
      </Label>
    </View>
  )
}

export function FilmScreen({ route }: { route: { params: Routes['Film'] } }) {
  const colors = useColors()
  const navigation = useNav()
  const open = useOpenFilm()
  const film = filmById.get(route.params.id)!
  const shelf = useShelf()
  const listed = shelf.watchlist.includes(film.id)
  const watchedAt = shelf.watched[film.id]
  const progress = shelf.progress[film.id]
  const rating = shelf.ratings[film.id] ?? 0
  const rate = useCallback((n: number) => shelfActions.rate(film.id, n), [film.id])
  const play = () => navigation.push('Player', { id: film.id })

  return (
    <ScrollView layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollViewContent layout={{ paddingBottom: space.xl }}>
        <View layout={{ flexDirection: 'row', gap: space.l, padding: space.l }}>
          <Image image={posterOf(film.id)} resizeMode="cover" layout={{ width: 132, aspectRatio: 2 / 3 }} style={{ cornerRadius: 10 }} />
          <View layout={{ flex: 1, gap: space.s }}>
            <Label variant="title">{film.title}</Label>
            <Label variant="caption" dim lines={1}>
              {`${film.year} · ${formatRuntime(film.runtime)}`}
            </Label>
            <View layout={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
              <Badge text={`★ ${scoreOf(film).toFixed(1)}`} tone="accent" />
              <Badge text={film.genre.toUpperCase()} />
              <Badge text={isSilent(film) ? 'SILENT' : 'SOUND'} />
            </View>
            {watchedAt ? (
              <Label variant="caption" color={colors.success} lines={1}>
                {`✓ Watched ${new Date(watchedAt).toLocaleDateString()}`}
              </Label>
            ) : null}
          </View>
        </View>

        <View layout={{ paddingHorizontal: space.l, gap: space.s }}>
          {progress ? (
            <View layout={{ gap: space.xs, marginBottom: space.xs }}>
              <ProgressBar value={progress} />
              <Label variant="caption" dim lines={1}>
                {`${formatRuntime(Math.round(film.runtime * (1 - progress)))} left`}
              </Label>
            </View>
          ) : null}
          <Button label={progress ? '▶ Resume' : '▶ Play'} kind="primary" onPress={play} />
          <View layout={{ flexDirection: 'row', gap: space.s }}>
            <Button flex label={listed ? '✓ On watchlist' : '+ Watchlist'} kind={listed ? 'active' : 'secondary'} onPress={() => shelfActions.toggleWatchlist(film.id)} />
            <Button flex label={watchedAt ? '✓ Watched' : 'Mark watched'} kind={watchedAt ? 'active' : 'secondary'} onPress={() => shelfActions.toggleWatched(film.id)} />
          </View>
        </View>

        <Label variant="body" layout={{ padding: space.l }}>
          {film.synopsis}
        </Label>

        <SectionHeader title="Your rating" detail={rating ? `${rating} of 5` : 'Tap to rate'} />
        <View layout={{ paddingHorizontal: space.l, marginBottom: space.xl }}>
          <Stars value={rating} onRate={rate} />
        </View>

        <SectionHeader title="Details" />
        <View layout={{ marginHorizontal: space.l, marginBottom: space.xl, gap: 1 }} style={{ cornerRadius: 10 }}>
          <DetailRow label="Released" value={String(film.year)} />
          <DetailRow label="Runtime" value={`${film.runtime} min`} />
          <DetailRow label="Genre" value={film.genre} />
          <DetailRow label="Country" value={film.country} />
          <DetailRow label="Era" value={isSilent(film) ? 'Silent' : 'Sound'} />
          <DetailRow label="Licence" value="Public domain" />
        </View>

        <SectionHeader title="Notes" detail="Saved on this device" />
        <TextInput
          key={film.id}
          multiline
          placeholder="What did you think?"
          defaultValue={shelfSnapshot().notes[film.id] ?? ''}
          onTextChanged={(c) => shelfActions.setNote(film.id, c.text)}
          layout={{ marginHorizontal: space.l, marginBottom: space.xl, padding: space.m, minHeight: 88 }}
          style={{ background: colors.surface, cornerRadius: 10 }}
        />

        <Rail title="More like this" films={similarTo(film)} onOpen={open} />
      </ScrollViewContent>
    </ScrollView>
  )
}
