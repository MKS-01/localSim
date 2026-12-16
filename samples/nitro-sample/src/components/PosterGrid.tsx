import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { List, ListDataSource, type ListRenderers, View } from 'nitro-ui-renderer'
import { type Film, filmById } from '../data/films'
import { space } from '../theme'
import { PosterCard } from './PosterCard'

// List has no grid mode, so a "row" item holds two films side by side.
type Items = { row: { left: string; right: string | null } }

function toRows(films: readonly Film[]) {
  const rows = []
  for (let i = 0; i < films.length; i += 2) {
    const left = films[i]!.id
    const right = films[i + 1]?.id ?? null
    rows.push({ type: 'row' as const, key: `${left}|${right ?? ''}`, data: { left, right } })
  }
  return rows
}

interface Props {
  films: readonly Film[]
  onOpen: (id: string) => void
  bottomInset?: number
  empty?: ReactNode
}

/** A two-column poster grid on a recycled List. */
export function PosterGrid({ films, onOpen, bottomInset = 0, empty }: Props) {
  const [source] = useState(
    () =>
      new ListDataSource<Items>({
        isContentEqualByType: { row: (a, b) => a.data.left === b.data.left && a.data.right === b.data.right },
      }),
  )
  useEffect(() => {
    source.replaceData(toRows(films), true)
  }, [films, source])

  const renderers = useMemo<ListRenderers<Items>>(
    () => ({
      row: ({ item }) => (
        <View layout={{ flexDirection: 'row', gap: space.m, paddingHorizontal: space.l, paddingBottom: space.xl }}>
          <PosterCard film={filmById.get(item.data.left)!} onOpen={onOpen} />
          {item.data.right ? (
            <PosterCard film={filmById.get(item.data.right)!} onOpen={onOpen} />
          ) : (
            <View layout={{ flex: 1 }} />
          )}
        </View>
      ),
    }),
    [onOpen],
  )

  if (films.length === 0 && empty) return <>{empty}</>
  return (
    <List
      dataSource={source}
      renderers={renderers}
      estimatedItemSize={300}
      contentPadding={{ top: space.xs, bottom: bottomInset + space.xl }}
      layout={{ flex: 1 }}
    />
  )
}
