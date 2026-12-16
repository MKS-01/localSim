import { useCallback, useMemo, useState } from 'react'
import { TextInput, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { ChipRow } from '../components/ChipRow'
import { Label } from '../components/Label'
import { PosterGrid } from '../components/PosterGrid'
import { GENRES, type SortKey, SORTS, searchFilms, sortFilms } from '../data/films'
import { space, useColors } from '../theme'
import { useOpenFilm } from '../useOpen'

const GENRE_OPTIONS = [{ value: 'all', label: 'All' }, ...GENRES.map((g) => ({ value: g, label: g }))]
const SORT_OPTIONS = SORTS.map((s) => ({ value: s.key, label: s.label }))

export function LibraryScreen() {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const open = useOpenFilm()
  const [query, setQuery] = useState('')
  const [genre, setGenre] = useState('all')
  const [sort, setSort] = useState<SortKey>('top')
  const onSort = useCallback((v: string) => setSort(v as SortKey), [])

  const films = useMemo(() => {
    const matches = searchFilms(query).filter((f) => genre === 'all' || f.genre === genre)
    return sortFilms(matches, sort)
  }, [query, genre, sort])

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <View layout={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: space.m }}>
        <TextInput
          placeholder="Search title, genre, country or year"
          onTextChanged={(change) => setQuery(change.text)}
          layout={{ paddingHorizontal: space.m, paddingVertical: 10 }}
          style={{ background: colors.surface, cornerRadius: 10 }}
        />
      </View>
      <ChipRow options={GENRE_OPTIONS} value={genre} onChange={setGenre} />
      <View layout={{ height: space.s }} />
      <ChipRow options={SORT_OPTIONS} value={sort} onChange={onSort} />
      <Label variant="caption" dim lines={1} layout={{ paddingHorizontal: space.l, paddingVertical: space.m }}>
        {films.length === 1 ? '1 film' : `${films.length} films`}
      </Label>
      <PosterGrid
        films={films}
        onOpen={open}
        bottomInset={insets.bottom}
        empty={
          <View layout={{ padding: space.xl, alignItems: 'center', gap: space.s }}>
            <Label variant="headline">No matches</Label>
            <Label variant="callout" dim align="center">
              Try another word, or pick All genres.
            </Label>
          </View>
        }
      />
    </View>
  )
}
