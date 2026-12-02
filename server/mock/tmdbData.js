// A small TMDB catalogue for the demo's Discover (MOCK=1): the titles the
// demo libraries hold, plus enough others for every row, genre, studio,
// network, keyword, collection and person page. Upcoming titles are dated
// from today so "Coming soon" always has something. Posters are drawn by the
// TMDB mock (tmdbMock.js).

const DAY = 86400000;
const soon = (days) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

// [id, title, date, genres, language, rating, votes, popularity, companies, keywords, cast, collection, overview]
const M = [
  [693134, 'Dune: Part Two', '2024-02-27', [878, 12], 'en', 8.2, 6900, 310, [174, 923], [4565, 818], [1190668, 505710, 933238, 1640], 726871, 'Paul Atreides unites with the Fremen while on a path of revenge against the conspirators who destroyed his family.'],
  [438631, 'Dune', '2021-09-15', [878, 12], 'en', 7.8, 13000, 120, [174, 923], [4565, 818], [1190668, 505710, 933238], 726871, 'Paul Atreides, a brilliant young man born into a great destiny, must travel to the most dangerous planet in the universe.'],
  [1170608, 'Dune: Part Three', soon(22), [878, 12], 'en', 0, 0, 420, [174, 923], [818], [1190668, 505710], 726871, 'The final chapter of Paul Atreides’ story, adapted from Dune Messiah.'],
  [872585, 'Oppenheimer', '2023-07-19', [18, 36], 'en', 8.1, 9800, 140, [33], [818], [2037, 5081, 1373737], null, 'The story of J. Robert Oppenheimer’s role in the development of the atomic bomb.'],
  [786892, 'Furiosa: A Mad Max Saga', '2024-05-22', [28, 12, 878], 'en', 7.6, 4100, 160, [174], [4458], [1397778, 74568], 8945, 'As the world falls, young Furiosa is snatched from the Green Place of Many Mothers.'],
  [76341, 'Mad Max: Fury Road', '2015-05-13', [28, 12, 878], 'en', 7.6, 22000, 80, [174], [4458], [2524, 6885], 8945, 'An apocalyptic story set in the furthest reaches of our planet, in a stark desert landscape.'],
  [9659, 'Mad Max', '1979-04-12', [12, 28, 53, 878], 'en', 6.7, 4500, 30, [], [4458], [], 8945, 'In a dystopian future, a cop seeks vengeance after a biker gang kills his family.'],
  [8810, 'Mad Max 2', '1981-12-24', [12, 28, 53, 878], 'en', 7.3, 3900, 28, [174], [4458], [], 8945, 'Max roams the desert, protecting a small band of survivors from a bloodthirsty gang.'],
  [9355, 'Mad Max Beyond Thunderdome', '1985-06-29', [12, 28, 878], 'en', 6.2, 2400, 22, [174], [4458], [], 8945, 'Exiled into the desert, Max finds a band of children waiting for a saviour.'],
  [530915, '1917', '2019-12-25', [10752, 18, 28], 'en', 8.0, 12000, 60, [33], [], [], null, 'Two young British soldiers must cross enemy territory to deliver a message that will stop a deadly attack.'],
  [98, 'Gladiator', '2000-05-01', [28, 18, 12], 'en', 8.2, 19000, 75, [7], [], [], 1069584, 'A Roman general is betrayed and his family murdered by an emperor’s corrupt son.'],
  [558449, 'Gladiator II', '2024-11-05', [28, 12, 18], 'en', 6.7, 3500, 130, [4], [], [1640], 1069584, 'Years after witnessing the death of Maximus, Lucius is forced to enter the Colosseum.'],
  [1184918, 'The Wild Robot', '2024-09-12', [16, 878, 10751], 'en', 8.3, 5200, 190, [521], [310], [], null, 'A robot shipwrecked on an uninhabited island must learn to adapt to the harsh surroundings.'],
  [533535, 'Deadpool & Wolverine', '2024-07-24', [28, 35, 878], 'en', 7.7, 7600, 230, [420], [9715], [], null, 'A listless Wade Wilson toils in civilian life until he is pulled into a bigger adventure.'],
  [1022789, 'Inside Out 2', '2024-06-11', [16, 18, 12, 35, 10751], 'en', 7.6, 5900, 170, [3], [], [], null, 'Teenager Riley’s mind headquarters is undergoing a sudden demolition to make room for new emotions.'],
  [402431, 'Wicked', '2024-11-20', [18, 10749, 14], 'en', 7.0, 2100, 200, [33], [818], [], null, 'In the land of Oz, Elphaba forges an unlikely friendship with Glinda.'],
  [1064213, 'Anora', '2024-10-14', [35, 18, 10749], 'en', 7.1, 1800, 90, [90733], [], [], null, 'A young sex worker from Brooklyn meets and impulsively marries the son of an oligarch.'],
  [549509, 'The Brutalist', '2024-12-20', [18], 'en', 7.0, 1500, 85, [41077], [], [], null, 'An architect flees post-war Europe to rebuild his life in America.'],
  [929590, 'Civil War', '2024-04-10', [10752, 28, 18], 'en', 6.9, 3000, 70, [41077], [4565], [], null, 'In the near future, journalists race across a dystopian America at war with itself.'],
  [945961, 'Alien: Romulus', '2024-08-13', [27, 878], 'en', 7.2, 3200, 110, [127928], [9882], [], null, 'Young colonizers scavenging a derelict space station come face to face with the most terrifying life form.'],
  [157336, 'Interstellar', '2014-11-05', [12, 18, 878], 'en', 8.4, 36000, 150, [4, 923], [9882, 4379], [], null, 'A group of explorers travel through a wormhole in search of a new home for humanity.'],
  [155, 'The Dark Knight', '2008-07-16', [18, 28, 80, 53], 'en', 8.5, 33000, 110, [174], [9715], [], null, 'Batman raises the stakes in his war on crime against a criminal mastermind known as the Joker.'],
  [496243, 'Parasite', '2019-05-30', [35, 53, 18], 'ko', 8.5, 19000, 70, [], [], [], null, 'All unemployed, Ki-taek’s family takes an interest in the wealthy Park family.'],
  [129, 'Spirited Away', '2001-07-20', [16, 10751, 14], 'ja', 8.5, 17000, 90, [10342], [210024], [], null, 'A young girl wanders into a world ruled by gods, witches and spirits.'],
  [194, 'Amélie', '2001-04-25', [35, 10749], 'fr', 7.9, 11000, 35, [], [], [], null, 'A shy waitress decides to change the lives of those around her for the better.'],
  [235, 'Stand by Me', '1986-08-08', [80, 18, 12], 'en', 7.9, 5200, 30, [5], [818], [], null, 'Four boys set out to find the body of a missing child.'],
  [1633, 'Fried Green Tomatoes', '1991-12-27', [35, 18], 'en', 7.6, 1200, 18, [], [818], [], null, 'A housewife befriends an elderly woman who tells her the story of two women in 1930s Alabama.'],
  [329865, 'Arrival', '2016-11-10', [18, 878, 9648], 'en', 7.6, 18000, 60, [], [310], [933238], null, 'A linguist works with the military to communicate with alien lifeforms.'],
  [335984, 'Blade Runner 2049', '2017-10-04', [878, 18], 'en', 7.5, 14000, 65, [174], [4565, 310], [], null, 'A young blade runner uncovers a long-buried secret.'],
  [1061474, 'Superman', '2025-07-09', [878, 12, 28], 'en', 7.4, 2800, 260, [128064, 174], [9715], [], null, 'Superman reconciles his alien heritage with his human family.'],
  [575265, 'Mission: Impossible – The Final Reckoning', '2025-05-17', [28, 12, 53], 'en', 7.2, 1900, 140, [4], [], [], null, 'Ethan Hunt and the IMF team race against time.'],
  [1003596, 'Avengers: Doomsday', soon(22), [28, 878, 12], 'en', 0, 0, 380, [420], [9715], [74568], null, 'The Avengers face their greatest threat yet.'],
  [911916, 'Spider-Man: Beyond the Spider-Verse', soon(190), [16, 28, 12], 'en', 0, 0, 240, [5], [9715], [], null, 'Miles Morales returns for the next chapter of the Spider-Verse saga.'],
  [1315986, 'Shrek 5', soon(215), [16, 35, 10751], 'en', 0, 0, 160, [521], [], [], null, 'Shrek and friends are back.'],
  [1066262, 'The Batman Part II', soon(310), [80, 18, 28], 'en', 0, 0, 210, [174], [9715], [], null, 'Bruce Wayne’s war on crime in Gotham continues.'],
  [687163, 'Project Hail Mary', soon(-250), [878, 12], 'en', 7.9, 1400, 150, [21], [9882, 818], [], null, 'A science teacher wakes up alone on a spaceship light-years from home.'],
];

// [id, name, firstAirDate, genres, language, rating, votes, popularity, networks, keywords, cast, tvdbId, overview]
const T = [
  [95396, 'Severance', '2022-02-17', [18, 9648, 10765], 'en', 8.4, 2900, 140, [2552], [], [55536], 371980, 'Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives.'],
  [136315, 'The Bear', '2022-06-23', [18, 35], 'en', 8.2, 1500, 90, [88], [9799], [1210, 1631209], 388477, 'A young chef from the fine dining world returns to Chicago to run his family’s sandwich shop.'],
  [93740, 'Foundation', '2021-09-23', [10765, 18], 'en', 7.6, 1700, 70, [2552], [818], [], 358711, 'A band of exiles races to save humanity and rebuild civilization amid the fall of an empire.'],
  [1405, 'Dexter', '2006-10-01', [80, 18, 9648], 'en', 8.2, 4500, 80, [67], [818], [], 79349, 'Dexter Morgan, a blood spatter expert, lives a secret life as a serial killer.'],
  [209867, 'Frieren: Beyond Journey’s End', '2023-09-29', [16, 10759, 10765], 'ja', 8.8, 600, 95, [57], [210024], [], 424536, 'An elf mage outlives her party and sets out to understand people.'],
  [1429, 'Attack on Titan', '2013-04-07', [16, 10765, 10759], 'ja', 8.7, 6900, 120, [94], [210024], [], 267440, 'Humanity fights for survival against giant humanoid Titans.'],
  [95479, 'Jujutsu Kaisen', '2020-10-03', [16, 10759, 10765], 'ja', 8.6, 3900, 110, [94], [210024], [], 377543, 'A boy swallows a cursed talisman and becomes host to a powerful curse.'],
  [94997, 'House of the Dragon', '2022-08-21', [10765, 18, 10759], 'en', 8.4, 4600, 180, [49], [818], [], 371572, 'The Targaryen dynasty is at the absolute apex of its power, two centuries before Game of Thrones.'],
  [94605, 'Arcane', '2021-11-06', [16, 10765, 10759, 18], 'en', 8.7, 4800, 150, [213], [], [], 371028, 'Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides.'],
  [100088, 'The Last of Us', '2023-01-15', [18, 10759, 10765], 'en', 8.6, 5600, 210, [49], [4458], [], 392256, 'Twenty years after modern civilization has been destroyed, Joel is hired to smuggle Ellie.'],
  [126308, 'Shōgun', '2024-02-27', [18, 10768], 'en', 8.6, 1100, 100, [88], [818], [], 389046, 'Lord Yoshii Toranaga fights for his life as his enemies on the Council of Regents unite against him.'],
  [66732, 'Stranger Things', '2016-07-15', [18, 10765, 9648], 'en', 8.6, 18000, 260, [213], [], [], 305288, 'When a young boy vanishes, a small town uncovers a mystery involving secret experiments.'],
  [1396, 'Breaking Bad', '2008-01-20', [18, 80], 'en', 8.9, 14000, 200, [174], [], [], 81189, 'A chemistry teacher diagnosed with cancer turns to making methamphetamine.'],
  [83867, 'Andor', '2022-09-21', [10765, 10759, 18], 'en', 8.3, 1700, 110, [2739], [], [], 393189, 'The tale of the burgeoning rebellion against the Empire.'],
  [194764, 'The Penguin', '2024-09-19', [80, 18], 'en', 8.5, 1300, 130, [49], [9715], [], 416359, 'Oz Cobb makes a play to seize the reins of the crime world in Gotham.'],
  [93405, 'Squid Game', '2021-09-17', [10759, 9648, 18], 'ko', 7.8, 15000, 230, [213], [], [], 383275, 'Hundreds of cash-strapped players accept a strange invitation to compete in children’s games.'],
  [70523, 'Dark', '2017-12-01', [80, 18, 10765, 9648], 'de', 8.4, 6800, 60, [213], [4379], [], 334824, 'A missing child sets four families on a frantic hunt for answers across time.'],
  [96677, 'Lupin', '2021-01-08', [80, 18, 9648], 'fr', 7.7, 2400, 45, [213], [], [], 380582, 'Inspired by the adventures of Arsène Lupin, gentleman thief Assane Diop sets out to avenge his father.'],
  [2316, 'The Office', '2005-03-24', [35], 'en', 8.6, 4300, 170, [6], [], [], 73244, 'The everyday lives of office employees in the Scranton, Pennsylvania branch of Dunder Mifflin.'],
  [95480, 'Slow Horses', '2022-04-01', [18, 80, 9648], 'en', 8.1, 700, 55, [2552], [818], [], 373999, 'MI5 agents who have been demoted to Slough House, a dumping ground for washed-up spies.'],
  [90228, 'Dune: Prophecy', '2024-11-17', [10765, 18], 'en', 7.2, 800, 120, [49], [4565], [], 397226, 'Two Harkonnen sisters combat forces that threaten the future of humankind.'],
  [119051, 'Wednesday', '2022-11-23', [10765, 9648, 35], 'en', 8.4, 9300, 190, [213], [], [], 397060, 'Wednesday Addams is sent to Nevermore Academy, a bizarre boarding school.'],
  [106379, 'Fallout', '2024-04-10', [10759, 10765, 18], 'en', 8.2, 2600, 170, [1024], [4458], [], 416744, 'In a future, post-apocalyptic Los Angeles, a sunny Vault Dweller ventures out.'],
  [76479, 'The Boys', '2019-07-25', [10765, 10759], 'en', 8.5, 10000, 160, [1024], [9715], [], 355567, 'A group of vigilantes set out to take down corrupt superheroes.'],
  [1214167, 'Harry Potter', soon(60), [10765, 18, 10751], 'en', 0, 0, 230, [49], [818], [], 450001, 'A faithful adaptation of the Harry Potter books, one season per book.'],
  [1259071, 'Spider-Noir', soon(120), [80, 18, 10765], 'en', 0, 0, 120, [3186], [9715], [], 450002, 'A seasoned private investigator in 1930s New York is the city’s only superhero.'],
];

export const PEOPLE = [
  [1190668, 'Timothée Chalamet', 'Acting', '1995-12-27', 'New York City, New York, USA', 'An American actor known for Call Me by Your Name, Dune and Wonka.'],
  [505710, 'Zendaya', 'Acting', '1996-09-01', 'Oakland, California, USA', 'An American actress and singer known for Euphoria, Spider-Man and Dune.'],
  [933238, 'Rebecca Ferguson', 'Acting', '1983-10-19', 'Stockholm, Sweden', 'A Swedish actress known for the Mission: Impossible films and Dune.'],
  [1640, 'Austin Butler', 'Acting', '1991-08-17', 'Anaheim, California, USA', 'An American actor known for Elvis and Dune: Part Two.'],
  [2037, 'Cillian Murphy', 'Acting', '1976-05-25', 'Douglas, Cork, Ireland', 'An Irish actor known for Peaky Blinders and Oppenheimer.'],
  [5081, 'Emily Blunt', 'Acting', '1983-02-23', 'London, England, UK', 'A British actress known for A Quiet Place and Oppenheimer.'],
  [1373737, 'Florence Pugh', 'Acting', '1996-01-03', 'Oxford, England, UK', 'An English actress known for Midsommar, Little Women and Oppenheimer.'],
  [1397778, 'Anya Taylor-Joy', 'Acting', '1996-04-16', 'Miami, Florida, USA', 'An actress known for The Queen’s Gambit and Furiosa.'],
  [74568, 'Chris Hemsworth', 'Acting', '1983-08-11', 'Melbourne, Victoria, Australia', 'An Australian actor known for playing Thor.'],
  [2524, 'Tom Hardy', 'Acting', '1977-09-15', 'London, England, UK', 'An English actor known for Mad Max: Fury Road and Venom.'],
  [6885, 'Charlize Theron', 'Acting', '1975-08-07', 'Benoni, South Africa', 'A South African and American actress known for Monster and Mad Max: Fury Road.'],
  [55536, 'Adam Scott', 'Acting', '1973-04-03', 'Santa Cruz, California, USA', 'An American actor known for Parks and Recreation and Severance.'],
  [1210, 'Jeremy Allen White', 'Acting', '1991-02-17', 'New York City, New York, USA', 'An American actor known for Shameless and The Bear.'],
  [1631209, 'Ayo Edebiri', 'Acting', '1995-10-03', 'Boston, Massachusetts, USA', 'An American actress and writer known for The Bear.'],
];

export const COLLECTIONS = {
  726871: { name: 'Dune Collection', overview: 'The saga of Paul Atreides and the desert planet Arrakis.' },
  8945: { name: 'Mad Max Collection', overview: 'Post-apocalyptic action across a ruined Australia.' },
  1069584: { name: 'Gladiator Collection', overview: 'The arena, and Rome.' },
};

export const COMPANIES = { 174: 'Warner Bros. Pictures', 923: 'Legendary Pictures', 33: 'Universal Pictures', 7: 'DreamWorks Pictures', 4: 'Paramount Pictures', 521: 'DreamWorks Animation', 420: 'Marvel Studios', 3: 'Pixar', 90733: 'Neon', 41077: 'A24', 127928: '20th Century Studios', 10342: 'Studio Ghibli', 5: 'Columbia Pictures', 128064: 'DC Studios', 21: 'Amazon MGM Studios' };
export const NETWORKS = { 2552: 'Apple TV+', 88: 'FX', 67: 'Showtime', 57: 'Nippon TV', 94: 'MBS', 49: 'HBO', 213: 'Netflix', 174: 'AMC', 2739: 'Disney+', 6: 'NBC', 1024: 'Prime Video', 3186: 'Max' };
export const KEYWORDS = { 4565: 'dystopia', 818: 'based on novel or book', 4458: 'post-apocalyptic future', 310: 'artificial intelligence', 9715: 'superhero', 9882: 'space', 4379: 'time travel', 210024: 'anime', 9799: 'restaurant' };
export const GENRES = {
  movie: [[28, 'Action'], [12, 'Adventure'], [16, 'Animation'], [35, 'Comedy'], [80, 'Crime'], [99, 'Documentary'], [18, 'Drama'], [10751, 'Family'], [14, 'Fantasy'], [36, 'History'], [27, 'Horror'], [10402, 'Music'], [9648, 'Mystery'], [10749, 'Romance'], [878, 'Science Fiction'], [53, 'Thriller'], [10752, 'War'], [37, 'Western']],
  tv: [[10759, 'Action & Adventure'], [16, 'Animation'], [35, 'Comedy'], [80, 'Crime'], [99, 'Documentary'], [18, 'Drama'], [10751, 'Family'], [10762, 'Kids'], [9648, 'Mystery'], [10764, 'Reality'], [10765, 'Sci-Fi & Fantasy'], [10768, 'War & Politics'], [37, 'Western']],
};

const posterPath = (kind, id) => `/mock-${kind}-${id}.svg`;

export const MOVIES = M.map(([id, title, date, genres, language, rating, votes, popularity, companies, keywords, cast, collection, overview]) => ({
  id, title, original_title: title, release_date: date, genre_ids: genres, original_language: language, vote_average: rating, vote_count: votes, popularity,
  poster_path: posterPath('movie', id), backdrop_path: posterPath('backdrop-movie', id), overview, companies, keywords, cast, collection, media_type: 'movie', adult: false,
}));
export const SHOWS = T.map(([id, name, date, genres, language, rating, votes, popularity, networks, keywords, cast, tvdbId, overview]) => ({
  id, name, original_name: name, first_air_date: date, genre_ids: genres, original_language: language, vote_average: rating, vote_count: votes, popularity,
  poster_path: posterPath('tv', id), backdrop_path: posterPath('backdrop-tv', id), overview, networks, keywords, cast, tvdbId, media_type: 'tv',
}));
export const personPath = (id) => posterPath('person', id);
export const collectionPath = (id) => posterPath('collection', id);

/** Public fields of a catalogue entry, as TMDB lists them. */
export const listFields = (x) => {
  const { companies, keywords, cast, collection, networks, tvdbId, ...rest } = x;
  return rest;
};

export function titleOf(kind, id) {
  if (kind === 'person') return (PEOPLE.find((p) => p[0] === id) || [])[1] || 'Person';
  if (kind === 'collection') return (COLLECTIONS[id] || {}).name || 'Collection';
  const list = /tv/.test(kind) ? SHOWS : MOVIES;
  const x = list.find((m) => m.id === id);
  return x ? (x.title || x.name) : 'Untitled';
}
