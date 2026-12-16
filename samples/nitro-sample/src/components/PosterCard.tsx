import { Image, View } from 'nitro-ui-renderer'
import { type Film, scoreOf } from '../data/films'
import { POSTERS } from '../data/posters'
import { useShelf } from '../store'
import { space, useColors } from '../theme'
import { Badge, ProgressBar } from './Bits'
import { Label } from './Label'
import { Pressable } from './Pressable'

interface Props {
  film: Film
  onOpen: (id: string) => void
  /** Fixed width for rails; omit to fill a grid column. */
  width?: number
  showMeta?: boolean
}

export const posterOf = (id: string) => POSTERS[id as keyof typeof POSTERS]

/** Poster with score, watched and watchlist marks. Recycled: all state comes from props or the store. */
export function PosterCard({ film, onOpen, width, showMeta = true }: Props) {
  const colors = useColors()
  const shelf = useShelf()
  const watched = Boolean(shelf.watched[film.id])
  const listed = shelf.watchlist.includes(film.id)
  const progress = shelf.progress[film.id]

  return (
    <Pressable onPress={() => onOpen(film.id)} layout={width ? { width } : { flex: 1 }}>
      <View layout={{ width: '100%', aspectRatio: 2 / 3 }}>
        <Image
          image={posterOf(film.id)}
          recyclingKey={film.id}
          resizeMode="cover"
          layout={{ width: '100%', height: '100%' }}
          style={{ cornerRadius: 10, background: colors.surface }}
        />
        <View layout={{ position: 'absolute', top: space.s, left: space.s, right: space.s, flexDirection: 'row', gap: space.xs }}>
          <Badge text={`★ ${scoreOf(film).toFixed(1)}`} />
          <View layout={{ flex: 1 }} />
          {watched ? <Badge text="✓" tone="success" /> : listed ? <Badge text="+" tone="accent" /> : null}
        </View>
        {progress ? (
          <View layout={{ position: 'absolute', left: space.s, right: space.s, bottom: space.s }}>
            <ProgressBar value={progress} />
          </View>
        ) : null}
      </View>
      {showMeta ? (
        <View layout={{ marginTop: space.s, gap: 2 }}>
          <Label variant="headline" lines={1}>
            {film.title}
          </Label>
          <Label variant="caption" dim lines={1}>
            {`${film.year} · ${film.genre}`}
          </Label>
        </View>
      ) : null}
    </Pressable>
  )
}
