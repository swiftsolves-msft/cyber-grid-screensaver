# Cyber Grid

A 3D cybersecurity screensaver that runs full screen in a web browser. Red, blue and yellow lights race along the tracks of a circuit city, each with a fading tail. Click to stop one before it reaches a vault.

[Play Here](https://github.com/swiftsolves-msft/cyber-grid-screensaver)

![The circuit city, with coloured light trails heading for domed vaults](docs/city.jpg)

![A white-blue blast breaking a yellow trail](docs/blast.jpg)

## What happens in the city

- **Lights** set off at random intervals and follow tracks in the grid. Red is an attack, yellow is suspicious, blue is normal traffic.
- **Vaults** sit under hexagon shields with a padlock above. A red light that gets in turns the shield red and springs the lock for a few seconds.
- **Firewall gates** stand over busy tracks and stop some of the red lights.
- **Sentry drones** patrol, chase red lights and shoot them down.
- **Attack waves** send a burst of red lights at one vault every minute or so.
- The layout is different on every load.

## Controls

| Input | What it does |
| --- | --- |
| Click or tap | Charges for a moment, then sets off a small white-blue blast that breaks any light it touches |
| Move the pointer | Lights up the grid, lifts nearby buildings and slows passing lights |
| Drag | Turns and tilts the camera |
| Scroll | Zooms |
| `F` | Full screen |
| `C` | Changes the view: drift, street level, overhead |
| `M` | Sound on or off (off at first) |
| `H` | Hides or shows the controls |
| `Space` | Pauses |

The controls and the pointer disappear after a few seconds without movement.

## Address options

- `?clean` starts with the controls hidden
- `?traffic=2` sets how busy the grid is, from 0.2 to 3
- `?seed=7` loads the same city every time

## Run it locally

There is nothing to install or build. Serve the folder and open the address it prints:

```sh
python3 -m http.server 8000
```

Opening `index.html` straight from disk will not work, because browsers block JavaScript modules there.

## Publish it with GitHub Pages

1. In **Settings > General**, make the repository public (Pages on a private repository needs a paid GitHub plan).
2. In **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`.

## How it is made

- `src/world.js` lays out the city and finds the tracks
- `src/shaders.js` holds the GLSL for every surface and effect
- `src/main.js` runs the lights, blasts, drones, camera and controls
- `src/sound.js` makes the sound effects
- `vendor/` holds [three.js](https://threejs.org) 0.188.0 (MIT license), so the page loads nothing from other sites

It needs a browser with WebGL 2. It lowers its own resolution if the computer can't keep up, and the camera moves more slowly when the system asks for reduced motion.
