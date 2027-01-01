#!/usr/bin/env bash
# Downloads the public source files into data/raw (not committed: about 40 MB).
set -euo pipefail
cd "$(dirname "$0")/.."; mkdir -p data/raw; cd data/raw
G=https://raw.githubusercontent.com
get() { curl -fsSL --retry 2 -o "$1" "$2"; echo "$1"; }
get airports.csv $G/davidmegginson/ourairports-data/main/airports.csv        # OurAirports, public domain
get runways.csv  $G/davidmegginson/ourairports-data/main/runways.csv         # OurAirports, public domain
get places.json  $G/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places.geojson # Natural Earth, public domain, UN city populations
get maddison.csv $G/datasets/gdp-per-capita-long-run/HEAD/data/maddison-gdp-per-capita.csv # Maddison Project 2023, CC BY 4.0
get codes.csv    $G/datasets/country-codes/main/data/country-codes.csv
get pop.csv      $G/datasets/population/main/data/population.csv             # World Bank
get cpi.csv      $G/datasets/cpi-us/main/data/cpiai.csv                      # US BLS
get bond.csv     $G/datasets/bond-yields-us-10y/main/data/monthly.csv        # US Federal Reserve
get wti.csv      $G/squoilin/fuel_prices_2026/HEAD/data/FRED_WTISPLC.csv     # FRED series WTISPLC, copy
get wti-recent.csv $G/datasets/oil-prices/main/data/wti-monthly.csv
get pax.csv      $G/julien-arino/presentations/HEAD/CODE/API_IS.AIR.PSGR_DS2_en_csv_v2_5358459.csv # World Bank IS.AIR.PSGR, copy
get airlines.dat $G/jpatokal/openflights/master/data/airlines.dat            # OpenFlights: only to avoid real names
get countries-in.json $G/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries_ind.geojson # Natural Earth, India's view of its borders
