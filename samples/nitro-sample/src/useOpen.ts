import { useCallback } from 'react'
import { type StackNavigationProp, useNavigation } from 'nitro-ui-navigation'
import type { Routes } from './routes'

export function useNav() {
  return useNavigation<StackNavigationProp<Routes>>()
}

/** Stable "open this film" callback, so recycled cells don't re-render on every parent render. */
export function useOpenFilm() {
  const navigation = useNav()
  return useCallback((id: string) => navigation.push('Film', { id }), [navigation])
}
