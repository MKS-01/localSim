import type { ComponentType } from 'react'
import { Platform } from 'nitro-ui-core'
import { createBottomTabNavigator, createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import compassIcon from './assets/icons/compass.svg'
import filmIcon from './assets/icons/film.svg'
import shelfIcon from './assets/icons/shelf.svg'
import { filmById } from './data/films'
import type { Routes } from './routes'
import { DiscoverScreen } from './screens/DiscoverScreen'
import { FilmScreen } from './screens/FilmScreen'
import { LibraryScreen } from './screens/LibraryScreen'
import { PlayerScreen } from './screens/PlayerScreen'
import { ShelfScreen } from './screens/ShelfScreen'

const Tab = createBottomTabNavigator()

const filmTitle = ({ route }: { route: { params: Routes['Film'] } }) => ({
  title: filmById.get(route.params.id)?.title ?? 'Film',
})

// Each tab keeps its own stack (root, film, player), so opening a film never switches tabs.
function makeTab(root: 'Discover' | 'Library' | 'Shelf', component: ComponentType, title: string) {
  const Stack = createStackNavigator<Routes>()
  return function TabStack() {
    return (
      <Stack.Navigator initialRouteName={root}>
        <Stack.Screen name={root} component={component} options={{ title }} />
        <Stack.Screen name="Film" component={FilmScreen} options={filmTitle} />
        <Stack.Screen name="Player" component={PlayerScreen} options={{ headerShown: false }} />
      </Stack.Navigator>
    )
  }
}

const DiscoverTab = makeTab('Discover', DiscoverScreen, 'Discover')
const LibraryTab = makeTab('Library', LibraryScreen, 'Library')
const ShelfTab = makeTab('Shelf', ShelfScreen, 'My Shelf')

export function App() {
  return (
    <NavigationContainer>
      <Tab.Navigator>
        <Tab.Screen
          name="DiscoverTab"
          component={DiscoverTab}
          options={{ title: 'Discover', tabBarIcon: Platform.select({ ios: { sfSymbol: 'sparkles' }, android: compassIcon }) }}
        />
        <Tab.Screen
          name="LibraryTab"
          component={LibraryTab}
          options={{ title: 'Library', tabBarIcon: Platform.select({ ios: { sfSymbol: 'film' }, android: filmIcon }) }}
        />
        <Tab.Screen
          name="ShelfTab"
          component={ShelfTab}
          options={{ title: 'My Shelf', tabBarIcon: Platform.select({ ios: { sfSymbol: 'books.vertical' }, android: shelfIcon }) }}
        />
      </Tab.Navigator>
    </NavigationContainer>
  )
}
