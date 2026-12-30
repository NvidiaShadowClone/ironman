# ARC

A 3D open-world flight and combat game in the browser. You wear a powered armour suit, launch from a cliff hangar and fly from street level to above the clouds.

Built with Three.js. Every model, texture, sound and piece of music is generated in code, so there is nothing to install or download.

## Play

- **Quickest:** open `ARC.html` by double-clicking it. It is the whole game in one file.
- **From source:** run `node tools/serve.mjs`, then open http://localhost:8080. Any static file server works.

You need a desktop browser with WebGL 2, a keyboard and a mouse.

## Controls

| Key | Action |
| --- | --- |
| W A S D / mouse | Move and steer / look and aim |
| Space | Jump, hold to lift off and climb |
| Space twice | Launch, or switch between flight and hover |
| Left Shift | Afterburner |
| Ctrl or T | Descend. Ctrl+W can close a browser tab, so T is safer outside full screen |
| Left click | Energy blasts |
| Right click | Aim and lock targets. Add left click and hold for a charged shot |
| Q | Guided missiles, one per lock |
| E (hold) | Chest cannon |
| F | Punch, or flying tackle at range |
| R | Energy shield |
| Z / X | Barrel roll, breaks missile locks |
| G | Superhero landing |
| V | Summon armour, step out of it on the ground, or resupply plating in the air |
| C | Helmet view |
| M | Map and missions |
| Enter | Start the nearby mission |
| P / Esc | Full screen / pause |

## What is in it

- **World:** Meridian City with traffic and pedestrians, a suspension bridge, ocean and islands, a mountain range, a lake with waterfalls, forest, a carved canyon and four military sites. It has a day and night cycle and clear, cloudy, fog, rain and storm weather.
- **Missions:** eleven, including training, two time trials, drone waves, a rooftop rescue, missile interception, a jet chase, two base assaults and two bosses.
- **Suits:** six designs with different stats, four-colour finishes and five upgrade tracks. Progress saves in the browser.

## Performance

Settings has Low, Medium, High and Ultra presets. "Adjust resolution to hold frame rate" is on by default and lowers the render resolution when the frame rate drops below 50. If it still runs slowly, switch off volumetric clouds first, and check that hardware acceleration is on in the browser.

## Code

| Path | Contents |
| --- | --- |
| `src/main.js` | Boot, game loop, state changes, saving |
| `src/renderer.js`, `src/glsl.js` | Render pipeline, quality presets, shared shaders |
| `src/environment.js`, `src/world/` | Sky, weather, terrain, city, water, nature, bases, traffic, collision |
| `src/player/` | Suit model, animation, flight, camera |
| `src/combat/` | Weapons, enemies, bosses |
| `src/game/` | Missions, HUD, menus |
| `src/audio.js`, `src/fx.js` | Synthesised sound and music, particles |
| `tools/serve.mjs`, `tools/pack.mjs` | Local server, and the script that builds `ARC.html` |

Run `node tools/pack.mjs` after changing the source to rebuild `ARC.html`.

## Licences

Three.js is MIT (`vendor/THREE-LICENSE`). The Saira typeface is under the SIL Open Font License (`fonts/OFL.txt`).
