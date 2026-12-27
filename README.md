# The Evening Pier

Dashboard of Daily Trinkets: satellite pictures of favourite places, New York weather and radar,
photos through a microscope, ocean heat, deep-sea ships and cheerful ocean news.

The website is a set of plain files on GitHub Pages. A computer at home refreshes the data once a day.

## Change something

Open **Settings** on the website (the button at the end of the tabs). Move a place on the map, add
another, change the weather spot, colours, feeds or cards. The page previews the change right away. To
keep it, press **Copy new settings**, then **Open the file on GitHub**, paste over everything, and commit.

You can also edit [`config.yml`](config.yml) directly. Everything adjustable is in there, with notes.

## Set up

1. On GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
2. On the computer that stays on (Linux or Mac), run:

   ```sh
   git clone https://github.com/Npikielny/The-Evening-Pier.git ~/the-evening-pier
   cd ~/the-evening-pier
   ./install.sh
   ```

   It needs git and Python 3.10 or newer, and asks you to add one key on GitHub. That key can change
   this repository and nothing else. Keep settings changes on GitHub rather than in this folder.

No always-on computer yet? On any Linux or Mac computer, clone the project the same way and run
`./refresh.sh` whenever you want fresh data. It refreshes once and installs no timer. Once an always-on
computer is set up, `./refresh.sh` steps aside.

The refresh runs at the time in `config.yml`. If the computer was off, it catches up afterwards.

| To | Run |
| --- | --- |
| Refresh now | `.venv/bin/python -m fetchers.run` |
| Refresh one card | `.venv/bin/python -m fetchers.run --only news` |
| Move to another computer | `./install.sh --take-over` on the new one |
| Stop | `./install.sh --uninstall` |

If data stops arriving for two days, GitHub opens an issue here and emails you.

## How it fits together

- `config.yml`: every setting.
- `fetchers/`: one Python file per card. Each runs by itself and only replaces its data when the new data looks right.
- `data/`: the latest results and the satellite history. The home computer writes this folder.
- `site/`: the website (React and TypeScript). One file per card in `site/src/widgets/`; colours, corners and spacing in `site/src/theme.css`.
- `.github/`: publishing, and the check for old data.

Weather, radar, maps, photos and videos load live in the browser from their own sites.

To add a card, write `site/src/widgets/<name>.tsx`, add it to the list in `site/src/widgets/index.ts`, and add
its id under `widgets` in `config.yml`. If it needs daily data, add `fetchers/<name>.py` and list it in `fetchers/run.py`.

## Work on it

```sh
pip install -r fetchers/requirements.txt pytest && python -m pytest
cd site && npm install && npm run dev
```

## Sources

- Satellite: Copernicus Sentinel-2, through the open archive on AWS.
- Aerial close-ups: NOAA National Geodetic Survey and the State of New Jersey. These are fixed pictures in `data/aerial/`.
- Ocean temperature: NOAA OISST.
- Weather: Open-Meteo (free for non-commercial use). Radar: Iowa Environmental Mesonet in the US, RainViewer elsewhere. Maps: OpenStreetMap.
- Photos: Wikimedia Commons, credited and shown from Commons. Only the credit and the link are stored here.
- Ships: NOAA Ocean Exploration and Ocean Exploration Trust.
