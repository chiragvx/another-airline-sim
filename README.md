# Airline game

A single-player airline game with made-up airlines in a real world: real airports, cities, aircraft, oil prices and dated events, from 1960 onwards.

## Play

Double-click `airline-game.html`. It opens in your browser (use a current version of Chrome or Edge). Nothing needs installing, and it works without internet.

1. Press **New world** and pick a first year. The world opens with no airline in it. Look around, or start the clock and watch others appear from the second month on. You can also open a world where nobody else ever does.
2. Press **Found an airline**, or click a city and found it there. You choose the name, the type, the money and how tough it is.
3. Press **Watch** (one day in 20 seconds), **Cruise** (one day a second) or **Fast** (one month in about 2 seconds). Space pauses, and 1, 2 and 3 choose a speed.
4. You start with the money you chose and nothing else. **Draw a route** by clicking two cities on the map, or use **Find a route** to compare every place you could fly to. The aircraft is leased with the route. The game never stops to ask you something. A few months after your first flights a **rival** boss takes an interest in you. They go after your best routes, and whoever carries more people after six months wins. Answer with fares, flights and campaigns on the route, challenge them on a route you share, bet against them or ask for peace on the **Rival** page. Once you are big enough you can **buy** another airline from its page. Big moments and every new year get a front page under **News**. **Managers** can take over fares and flights when the airline gets big. You can tell them what to prefer, avoid, only use or never use: a maker, a size, an engine, new or used aircraft, a kind of route or one aircraft type. Their page also keeps a record of everything they did, with the reason and the cost. **Money** has the income and the balance sheet.

The list on the left opens a full page for airports, the aircraft market, airlines, news, your routes, fleet, goals, service, cabins, marketing, partners, loyalty, cargo, fuel, money and managers. Every list can be searched, filtered and sorted, and every row opens its own page. Press `/` to search everything, the letter beside a page to open it, and Esc to go back. Under **Game and settings** you can swap black and white.

Solid thick lines are your routes. Dashed ones lose money. The game saves in the browser every year and when you leave the page. Each game you start is kept separately. Use **Game and settings**, then **Download the game as a file**, for a copy you can move to another computer.

## Change it

This needs Node.js 22.18 or newer from https://nodejs.org. Open this folder in File Explorer, type `cmd` in the address bar and press Enter.

| What | Command |
| --- | --- |
| Install the tools, once | `npm install` |
| Rebuild `airline-game.html` after a change | `npm run build` |
| Automatic checks (a few minutes) | `npm test` |
| Play 1960 to 1980 as text | `node scripts/run.ts 1 1980` |
| Play from nothing with a simple player | `node scripts/play-test.ts DEL 1960 10 0.3 10` (airport, year, $ million, head start, years) |
| Compare airline types from one city | `node scripts/experiment.ts 13 BLR 12 2004 lowcost hub regional premium` |
| See who holds the world's traffic and value | `node scripts/balance.ts 1 1960 1970 1980` |

The build also writes the same page to `public/index.html`, which is what Vercel serves (`vercel.json`). That folder is not committed.

- `src/sim/story.ts`: the rival, fights and front pages. `play.ts` has the milestones, `deals.ts` takeovers and `rules.ts` the settings of a world.
- `app/`: the map and screens. `main.ts` is the shell, `pages.ts` has every full page, `start.ts` opens worlds and founds airlines, `planner.ts` plans routes, and `table.ts` makes the lists. The simulation runs in its own worker, so neither blocks the other.
- `src/sim/`: the simulation. All tunable numbers are in `config.ts`.
- `data/hand/`: tables you can edit (airports, aircraft, events, country rules). Rebuilding the world after an edit needs the raw downloads: `npm run fetch` (needs Git Bash), then `npm run world` and `npm run map`.
- `data/world.json` and `data/map.json`: the finished world and the country shapes.
- `data/known/`: published passenger totals used as targets, with sources.
- `scripts/` and `tests/`: tools and automatic checks.

## Aircraft

Every aircraft is one record with its own id (`src/sim/planes.ts`). Only a factory can make one, each type has a monthly limit, and leasing companies can only lease what they hold. For every type, built = with airlines + with leasing companies + scrapped, and the tests check it. Aircraft cannot be shared between routes that never meet.

## An empty world

A new world has no airlines (`empty` in `src/sim/sim.ts`). Leasing companies hold three times their usual stock, because nobody else has any aircraft. Airports carry only a little cargo and charter traffic and fill up as airlines grow, instead of following the known totals. Milestones about the world ranking wait until 30 airlines fly. The tests and the text tools can still open a world that is already full of airlines.

## Runs

The game is a simulator first. One page sets up the world (first year, how many other airlines, how fast travel grows, oil, shocks, takeovers), the airline (city, type, money, and how careful, far-flying, cheap and acquisitive it is) and how long to run. An airline can run itself, be run by hand, or be left out.

- An airline that runs itself has `strategy.all` set. Its managers then also handle adverts, the loyalty programme, fuel deals, partners and cabins, with the same code as rivals. Without those it went bankrupt in two of four 30-year tests, and with them in none.
- `src/sim/rules.ts` works out oil, moods and shocks from the seed and the settings alone, so they are not saved. The same settings and luck number give the same run. Real shocks end in 2026, and made-up ones follow.
- Every year adds a line to `state.past` and to the airline's own history, which the page **The whole run** draws.
- `node scripts/long-run.ts DEL 1960 150 hub` prints speed, save size and the state of the world every ten years.
- A full modern world takes about 7 seconds a year on the test machine and 10 by 2100, a fifth of the airlines 2 to 6, and a world of your own under 1. New aircraft models stop with the data, so later decades fly today's types.

## Airports

Every airport has a limit on flights, split over morning, midday, evening and night (`src/sim/airports.ts`). Cargo, charter and other flights the game does not follow fill the gap between its own flights and the known total. Delay is 2 × u / (1 − u) minutes, where u is the share of slots used. Fees, weather, terminal space, business share and most night rules are estimates, and the game marks them so. At full airports, slots can be bought, sold and leased, and are lost after six months of use below 80%. Only slots that were bought, or that came from an expansion the player paid for, can be sold or let. Ones the airport gave for free can only be flown. Paid-for slots stay when the airport is no longer full. An aircraft needs a runway no more than 250 m shorter than its full need, for the player and for rivals.

## Service and marketing

Passengers score an airline out of 100 on legroom, food, crew, screens, the airport, age and cleaning, and being on time (`src/sim/service.ts`). Their opinion follows that score, 5% of the gap a month going up and 15% going down. Ten points are worth about 3% of the fare to holiday travellers and 15% to business travellers, and every pair of cities has its own business share, from 10% to 45%. Settings apply to the whole airline, a group of routes or one route, and the nearest one counts. Cabins belong to single aircraft. Each country has a share of people who know the airline, which fades by 8% a month. Rivals follow the same rules and try one different setting at a time. The points, prices and business shares are estimates.

## Fuel

Every airline pays the oil price of the month plus the cost of refining, and each country adds its own margin (`src/sim/fuel.ts`). Fares across the industry follow about 70% of a change within months and the rest over years. An airline can fix its price for up to 80% of its fuel for 3 to 24 months, add a surcharge, fly slower, or fill up where fuel is cheap.

## Cargo

Cities send and buy goods by size, wealth and what their country makes (`src/sim/cargo.ts`). Each pair of world regions has one market in each direction. The price moves a quarter of the way each month to where supply and demand put it, between half and four times normal. Passenger flights carry what fits under the floor. Cargo airlines fly only cargo aircraft, can come home through a third city, and can rent space to a parcel company. Owned passenger aircraft can be converted and keep their id. In test runs cargo was about 9% of airline income in 2019 and 28% in 2020. World cargo totals, country factors and cargo aircraft data are estimates from general knowledge.

## Renting aircraft out

Money follows four rules (`src/sim/finance.ts`). Tax is worked out on the year so far, so a bad month gives back what a good one added and a year with a loss costs nothing. Every purchase checks `purse`, which already takes off what was spent this month, so no dollar is spent twice. `Sim.book()` adds up the days already flown before any change, so a change never rewrites them. An airline's value takes off three years of rent for every leased aircraft it flies, and six for one it rents out, however much is left on the contract.

An airline can rent idle aircraft to others, owned ones and ones it leases itself (`src/sim/lets.ts`). The player sets the rent from half to twice the market price, a yearly rise, one to eight years and a deposit. Each month up to 24 rival airlines that plan to grow work out what the aircraft would earn them. They pay at most 90% of that, and about 4% over the market price while leasing companies have the type, or about 35% over when they do not. The aircraft sits in the renter's fleet and the owner keeps its costs. If the renter closes, the aircraft comes home and the owner keeps the deposit.

## Partners and loyalty

Two airlines can sell trips that change between them, share flights, or meet in an alliance from 1997 (`src/sim/partners.ts`). A rival agrees only when its own sums show a gain. Loyalty programmes start in 1980 (`src/sim/loyalty.ts`). Points draw business travellers most, and points not yet used are a debt on the balance sheet. They are made to pay for airlines with about 70 routes or more and to cost those under 20 money. In eight 5-year tests with large airlines, five earned more with a programme and three a little less.

## Known weak points

- World traffic in the 1970s and 1980s is still too low, and profits after the 2020 to 2022 shutdown are too high.
- India in 1960 is a slow, hard start, because few people fly.
- A reckless owner usually ends up poorer, but not every time.
- Airport traffic before 2000 and each country's split of domestic and international travel are estimates from general knowledge, not checked line by line.
- Managers build up a new airline very slowly, even with a lot of money. Opening routes yourself is much faster.
- Rival passenger airlines carry cargo under their passengers but do not buy cargo aircraft.
- Aircraft groundings are listed in the data but do nothing yet.
- Not built yet: accidents, owning several airlines, and sign-in with saves online.

## Data sources

OurAirports (public domain), Natural Earth (public domain; India's borders as India draws them), Maddison Project 2023 (CC BY 4.0), World Bank (CC BY 4.0), UN city populations, US consumer prices, bond yields and oil prices, OpenFlights (used only to avoid real airline names). Passenger totals are listed in `data/known/SOURCES.md`.
