import { MMKV } from 'nitro-mmkv'
import { useSyncExternalStore } from 'react'

// Everything the user does lives here, keyed by film id: List recycles cells, so per-cell
// state would leak between films. Saved to MMKV so it survives relaunches and reinstalls.
export interface Shelf {
  watchlist: readonly string[]
  watched: Readonly<Record<string, number>> // id -> epoch ms
  ratings: Readonly<Record<string, number>> // id -> 1..5
  progress: Readonly<Record<string, number>> // id -> 0..1, only while part-watched
  notes: Readonly<Record<string, string>>
}

const EMPTY: Shelf = { watchlist: [], watched: {}, ratings: {}, progress: {}, notes: {} }
const KEY = 'shelf.v1'
const storage = new MMKV({ id: 'movieshelf' })

function load(): Shelf {
  try {
    const raw = storage.getString(KEY)
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Shelf>) } : EMPTY
  } catch {
    return EMPTY
  }
}

let shelf: Shelf = load()
const listeners = new Set<() => void>()

function update(change: (s: Shelf) => Shelf): void {
  shelf = change(shelf)
  storage.set(KEY, JSON.stringify(shelf))
  for (const l of listeners) l()
}

const without = <T>(rec: Readonly<Record<string, T>>, id: string) => {
  const { [id]: _, ...rest } = rec
  return rest
}

export const shelfActions = {
  toggleWatchlist: (id: string) =>
    update((s) => ({
      ...s,
      watchlist: s.watchlist.includes(id) ? s.watchlist.filter((x) => x !== id) : [id, ...s.watchlist],
    })),
  toggleWatched: (id: string) =>
    update((s) =>
      s.watched[id]
        ? { ...s, watched: without(s.watched, id) }
        : { ...s, watched: { ...s.watched, [id]: Date.now() }, progress: without(s.progress, id) },
    ),
  rate: (id: string, stars: number) =>
    update((s) => ({
      ...s,
      ratings: s.ratings[id] === stars ? without(s.ratings, id) : { ...s.ratings, [id]: stars },
    })),
  /** Near the end counts as watched, and leaves Continue watching. */
  setProgress: (id: string, p: number) =>
    update((s) =>
      p >= 0.97
        ? { ...s, progress: without(s.progress, id), watched: { ...s.watched, [id]: Date.now() } }
        : p <= 0
          ? { ...s, progress: without(s.progress, id) }
          : { ...s, progress: { ...s.progress, [id]: p } },
    ),
  setNote: (id: string, text: string) =>
    update((s) => ({ ...s, notes: text.trim() ? { ...s.notes, [id]: text } : without(s.notes, id) })),
  reset: () => update(() => EMPTY),
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useShelf(): Shelf {
  return useSyncExternalStore(subscribe, () => shelf)
}

/** Read once without subscribing, e.g. for a text field's initial value. */
export const shelfSnapshot = (): Shelf => shelf
