// Public-domain films only, so the fixture can ship openly. No cast or crew names:
// sample data carries no real people. Runtimes are approximate; cuts vary.

export type Genre = 'Horror' | 'Comedy' | 'Drama' | 'Sci-fi' | 'Adventure' | 'Documentary' | 'Noir'

export interface Film {
  id: string
  title: string
  year: number
  runtime: number
  genre: Genre
  country: string
  synopsis: string
}

/** Fixture scores out of 10, made up for the sample. Not drawn from any real site. */
const SCORES: Record<string, number> = {
  nosferatu: 8.1, metropolis: 8.3, 'the-general': 8.2, 'sherlock-jr': 8.0, caligari: 8.0, 'gold-rush': 8.1,
  'safety-last': 8.1, 'phantom-opera': 7.6, potemkin: 7.9, 'the-kid': 8.2, 'steamboat-bill': 7.9,
  'joan-of-arc': 8.1, sunrise: 8.1, 'the-lodger': 7.3, wings: 7.5, 'pandoras-box': 7.8, 'movie-camera': 8.3,
  'man-who-laughs': 7.7, 'our-hospitality': 7.8, 'thief-bagdad': 7.6, haxan: 7.6, nanook: 7.4, 'lost-world': 6.6,
  'jekyll-hyde': 6.9, 'his-girl-friday': 7.8, charade: 7.8, 'living-dead': 7.8, 'little-shop': 6.2, detour: 7.2, doa: 7.2,
}

export const FILMS: readonly Film[] = [
  { id: 'nosferatu', title: 'Nosferatu', year: 1922, runtime: 94, genre: 'Horror', country: 'Germany', synopsis: 'An estate agent travels to a remote castle and brings a plague home with him.' },
  { id: 'metropolis', title: 'Metropolis', year: 1927, runtime: 153, genre: 'Sci-fi', country: 'Germany', synopsis: 'In a towering city split between thinkers and workers, a machine in human form stirs revolt.' },
  { id: 'the-general', title: 'The General', year: 1926, runtime: 78, genre: 'Comedy', country: 'USA', synopsis: 'A train engineer chases his stolen locomotive across enemy lines.' },
  { id: 'sherlock-jr', title: 'Sherlock Jr.', year: 1924, runtime: 45, genre: 'Comedy', country: 'USA', synopsis: 'A projectionist dozes off and walks straight into the film he is showing.' },
  { id: 'caligari', title: 'The Cabinet of Dr. Caligari', year: 1920, runtime: 76, genre: 'Horror', country: 'Germany', synopsis: 'A fairground showman and his sleepwalker are linked to a string of murders.' },
  { id: 'gold-rush', title: 'The Gold Rush', year: 1925, runtime: 95, genre: 'Comedy', country: 'USA', synopsis: 'A lone prospector braves the Klondike, a blizzard and a hungry cabin mate.' },
  { id: 'safety-last', title: 'Safety Last!', year: 1923, runtime: 70, genre: 'Comedy', country: 'USA', synopsis: 'A shop clerk climbs the outside of a department store to win a bet.' },
  { id: 'phantom-opera', title: 'The Phantom of the Opera', year: 1925, runtime: 93, genre: 'Horror', country: 'USA', synopsis: 'A masked figure haunts the cellars of the Paris opera house.' },
  { id: 'potemkin', title: 'Battleship Potemkin', year: 1925, runtime: 75, genre: 'Drama', country: 'USSR', synopsis: 'Sailors mutiny over rotten rations, and a port city rises with them.' },
  { id: 'the-kid', title: 'The Kid', year: 1921, runtime: 68, genre: 'Comedy', country: 'USA', synopsis: 'A tramp finds an abandoned baby and raises him on the streets.' },
  { id: 'steamboat-bill', title: 'Steamboat Bill, Jr.', year: 1928, runtime: 70, genre: 'Comedy', country: 'USA', synopsis: 'A college boy joins his father on a worn-out riverboat just before a cyclone.' },
  { id: 'joan-of-arc', title: 'The Passion of Joan of Arc', year: 1928, runtime: 110, genre: 'Drama', country: 'France', synopsis: 'The trial of a young soldier, told almost entirely in close-up.' },
  { id: 'sunrise', title: 'Sunrise', year: 1927, runtime: 94, genre: 'Drama', country: 'USA', synopsis: 'A farmer tempted to betray his wife rediscovers her on a day in the city.' },
  { id: 'the-lodger', title: 'The Lodger', year: 1927, runtime: 90, genre: 'Noir', country: 'UK', synopsis: 'A London family suspects their quiet new tenant during a run of fog-bound killings.' },
  { id: 'wings', title: 'Wings', year: 1927, runtime: 144, genre: 'Adventure', country: 'USA', synopsis: 'Two rivals from the same town become fighter pilots over the Western Front.' },
  { id: 'pandoras-box', title: "Pandora's Box", year: 1929, runtime: 133, genre: 'Drama', country: 'Germany', synopsis: 'A dancer\'s charm draws everyone around her toward ruin.' },
  { id: 'movie-camera', title: 'Man with a Movie Camera', year: 1929, runtime: 68, genre: 'Documentary', country: 'USSR', synopsis: 'A day in the life of a city, filmed and cut together with restless invention.' },
  { id: 'man-who-laughs', title: 'The Man Who Laughs', year: 1928, runtime: 110, genre: 'Drama', country: 'USA', synopsis: 'A man whose face was carved into a permanent grin performs for the crowds.' },
  { id: 'our-hospitality', title: 'Our Hospitality', year: 1923, runtime: 74, genre: 'Comedy', country: 'USA', synopsis: 'A young man visits his sweetheart\'s family, unaware they have sworn to kill him.' },
  { id: 'thief-bagdad', title: 'The Thief of Bagdad', year: 1924, runtime: 155, genre: 'Adventure', country: 'USA', synopsis: 'A thief falls for a princess and sets off to win her with a flying carpet.' },
  { id: 'haxan', title: 'Häxan', year: 1922, runtime: 91, genre: 'Documentary', country: 'Sweden', synopsis: 'An essay on witchcraft through the ages, part lecture and part nightmare.' },
  { id: 'nanook', title: 'Nanook of the North', year: 1922, runtime: 79, genre: 'Documentary', country: 'USA', synopsis: 'A year of hunting, travel and shelter-building in the Canadian Arctic.' },
  { id: 'lost-world', title: 'The Lost World', year: 1925, runtime: 106, genre: 'Adventure', country: 'USA', synopsis: 'An expedition finds a plateau where dinosaurs still roam.' },
  { id: 'jekyll-hyde', title: 'Dr. Jekyll and Mr. Hyde', year: 1920, runtime: 69, genre: 'Horror', country: 'USA', synopsis: 'A doctor\'s potion splits him into a gentleman and a monster.' },
  { id: 'his-girl-friday', title: 'His Girl Friday', year: 1940, runtime: 92, genre: 'Comedy', country: 'USA', synopsis: 'An editor schemes to keep his best reporter, and ex-wife, on one last story.' },
  { id: 'charade', title: 'Charade', year: 1963, runtime: 113, genre: 'Noir', country: 'USA', synopsis: 'A widow in Paris is hunted for a fortune her husband hid.' },
  { id: 'living-dead', title: 'Night of the Living Dead', year: 1968, runtime: 96, genre: 'Horror', country: 'USA', synopsis: 'Strangers barricade a farmhouse as the dead begin to walk.' },
  { id: 'little-shop', title: 'The Little Shop of Horrors', year: 1960, runtime: 72, genre: 'Comedy', country: 'USA', synopsis: 'A florist\'s clerk raises a plant with a taste for blood.' },
  { id: 'detour', title: 'Detour', year: 1945, runtime: 68, genre: 'Noir', country: 'USA', synopsis: 'A hitchhiking pianist makes one bad choice after another on the road west.' },
  { id: 'doa', title: 'D.O.A.', year: 1949, runtime: 83, genre: 'Noir', country: 'USA', synopsis: 'A poisoned man has days to find out who killed him.' },
]

export const filmById = new Map(FILMS.map((f) => [f.id, f]))

export const GENRES: readonly Genre[] = ['Drama', 'Comedy', 'Horror', 'Sci-fi', 'Adventure', 'Noir', 'Documentary']

export const scoreOf = (f: Film): number => SCORES[f.id] ?? 7
export const isSilent = (f: Film): boolean => f.year < 1930
export const formatRuntime = (min: number): string => (min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`)

export type SortKey = 'top' | 'newest' | 'oldest' | 'title' | 'shortest'
export const SORTS: readonly { key: SortKey; label: string }[] = [
  { key: 'top', label: 'Top rated' },
  { key: 'newest', label: 'Newest' },
  { key: 'oldest', label: 'Oldest' },
  { key: 'title', label: 'A–Z' },
  { key: 'shortest', label: 'Shortest' },
]

export function sortFilms(films: readonly Film[], key: SortKey): Film[] {
  const by: Record<SortKey, (a: Film, b: Film) => number> = {
    top: (a, b) => scoreOf(b) - scoreOf(a),
    newest: (a, b) => b.year - a.year,
    oldest: (a, b) => a.year - b.year,
    title: (a, b) => a.title.localeCompare(b.title),
    shortest: (a, b) => a.runtime - b.runtime,
  }
  return [...films].sort(by[key])
}

/** Same genre first, then the same country, nearest year breaking ties. */
export function similarTo(film: Film, limit = 8): Film[] {
  const rank = (f: Film) => (f.genre === film.genre ? 0 : 2) + (f.country === film.country ? 0 : 1)
  return FILMS.filter((f) => f.id !== film.id)
    .sort((a, b) => rank(a) - rank(b) || Math.abs(a.year - film.year) - Math.abs(b.year - film.year))
    .slice(0, limit)
}

/** A different featured film each day, stable within the day. */
export function featuredToday(now = new Date()): Film {
  const day = Math.floor(now.getTime() / 86_400_000)
  return FILMS[day % FILMS.length]!
}

/** Case- and accent-insensitive match on title, genre, country or year. */
export function searchFilms(query: string): readonly Film[] {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  const q = fold(query.trim())
  if (!q) return FILMS
  return FILMS.filter((f) => fold(`${f.title} ${f.genre} ${f.country} ${f.year}`).includes(q))
}
