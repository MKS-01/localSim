import { useEffect, useMemo, useState } from 'react'
import { List, ListDataSource, type ListRenderers, View } from 'nitro-ui-renderer'
import { space } from '../theme'
import { Chip } from './Bits'

type Items = { chip: { value: string; label: string; selected: boolean } }

/** Horizontally scrolling single-choice chips. */
export function ChipRow({
  options,
  value,
  onChange,
}: {
  options: readonly { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
}) {
  const [source] = useState(
    () =>
      new ListDataSource<Items>({
        isContentEqualByType: { chip: (a, b) => a.data.label === b.data.label && a.data.selected === b.data.selected },
      }),
  )
  useEffect(() => {
    source.replaceData(
      options.map((o) => ({ type: 'chip' as const, key: o.value, data: { ...o, selected: o.value === value } })),
      true,
    )
  }, [options, value, source])
  const renderers = useMemo<ListRenderers<Items>>(
    () => ({
      chip: ({ item }) => (
        <View layout={{ paddingRight: space.s }}>
          <Chip label={item.data.label} selected={item.data.selected} onPress={() => onChange(item.data.value)} />
        </View>
      ),
    }),
    [onChange],
  )
  return (
    <List
      horizontal
      dataSource={source}
      renderers={renderers}
      estimatedItemSize={90}
      showsHorizontalScrollIndicator={false}
      contentPadding={{ left: space.l, right: space.l }}
      layout={{ height: 34, flex: 0 }}
    />
  )
}
