# Hub

A personal 3D home for files, notes, finances, studies, taxes and workouts. It runs only on your computer.

![Hub home screen: the sections float as 3D icons in front of a blue sky, with the latest activity in the corner](docs/screenshots/home.webp)

## Screenshots

The interface is in Italian. All the data shown here is made up.

| Finances | Workouts |
| --- | --- |
| ![Finance dashboard with total wealth over time, asset breakdown and accounts](docs/screenshots/finance.webp) | ![Health dashboard with the heart rate curve of an interval workout and the weekly load](docs/screenshots/health.webp) |
| **Studies** | **Taxes** |
| ![Study dashboard with earned credits, grade averages and progress charts](docs/screenshots/study.webp) | ![Tax dashboard with upcoming Italian deadlines and official guides](docs/screenshots/taxes.webp) |
| **Projects and files** | **Notes** |
| ![Project folders shown as cards with a cover image](docs/screenshots/projects.webp) | ![Note on a free canvas with text, a checklist and a flowchart](docs/screenshots/note.webp) |

The background, the bubble style and the theme colour can be changed in the settings:

| Earth orbit | Lunar valley |
| --- | --- |
| ![Home screen above the Earth at night, with frosted glass bubbles](docs/screenshots/home-earth.webp) | ![Home screen on the Moon, with graphite bubbles](docs/screenshots/home-moon.webp) |
| **Rings of Saturn** | **Mars** |
| ![Home screen in front of Saturn, with air bubbles](docs/screenshots/home-saturn.webp) | ![Home screen on Mars, with white tiles](docs/screenshots/home-mars.webp) |

## Getting started

You need [Node.js](https://nodejs.org) 22.12 or later.

```sh
npm install
npm start
```

Then open http://localhost:5180. To work on the code, use `npm run dev`.

## Data

Files, notes and settings live in the `data/` folder, which is created on first launch and excluded from git. To back everything up, just copy it.
The keys of the services you connect are stored there too, so don't share it.

## Credits

[Fluent Emoji](https://github.com/microsoft/fluentui-emoji) icons (MIT). Image sources are listed in `public/scenes/CREDITS.txt`.
