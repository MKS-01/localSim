import { useEffect, useMemo, useState } from 'react'
import { List, ListDataSource, type ListRenderers, View } from 'nitro-ui-renderer'
import type { Film } from '../data/films'
import { space } from '../theme'
import { SectionHeader } from './Bits'
import { PosterCard } from './PosterCard'

type Items = { film: Film }
const CARD = 116

/** A titled, horizontally scrolling row of posters. */
export function Rail({ title, detail, films, onOpen }: { title: string; detail?: string; films: readonly Film[]; onOpen: (id: string) => void }) {
  const [source] = useState(
    () => new ListDataSource<Items>({ isContentEqualByType: { film: (a, b) => a.data.id === b.data.id } }),
  )
  useEffect(() => {
    source.replaceData(
      films.map((f) => ({ type: 'film' as const, key: f.id, data: f, width: CARD + space.m })),
      true,
    )
  }, [films, source])
  const renderers = useMemo<ListRenderers<Items>>(
    () => ({
      film: ({ item }) => (
        <View layout={{ paddingRight: space.m }}>
          <PosterCard film={item.data} onOpen={onOpen} width={CARD} />
        </View>
      ),
    }),
    [onOpen],
  )
  if (films.length === 0) return null
  return (
    <View layout={{ marginBottom: space.xl }}>
      <SectionHeader title={title} detail={detail} />
      <List
        horizontal
        dataSource={source}
        renderers={renderers}
        estimatedItemSize={CARD + space.m}
        showsHorizontalScrollIndicator={false}
        contentPadding={{ left: space.l, right: space.l - space.m }}
        layout={{ height: CARD * 1.5 + 44, flex: 0 }}
      />
    </View>
  )
}
