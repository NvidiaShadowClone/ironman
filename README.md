# ARC

A 3D open-world flight and combat game in the browser. You wear a powered armour suit, launch from the workshop under your cliff-top beach house and fly from street level to above the clouds.

Built with Three.js. The world, enemies, sound and music are generated in code. The sculpted suits are 3D models that were rigged and cut into moving plates for this game (see Licences). There is nothing to install.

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
| U | Overdrive, when the meter is full |
| H | Lift: a person, a car, a slab of road, a staggered enemy. H again sets it down, left click throws it |
| Y | Talk to the person you are facing |
| F | Four-hit melee chain, or flying tackle at range |
| R | Energy shield |
| Z / X | Barrel roll, breaks missile locks |
| G | Ground slam |
| V | Open the suit and step out, call it back, or resupply plating in the air |
| B | Open or close the faceplate |
| 1 to 6 | Gestures, on the ground |
| J, then 1 to 4 | Call Jarvis: another plated suit flies in and replaces the one you wear, also in mid-air |
| N | Rook, your wingman: call in, attack, form up. Hold to send home |
| C | First person / third person |
| M | Map and missions |
| Enter | Start the nearby mission |
| P / Esc | Full screen / pause |

## What is in it

- **Home:** a glass and concrete beach house on the cliff. Underneath is the workshop: a suit-up platform with four robot arms, a curved gallery of twenty armour alcoves on two levels, workbenches, a garage and a window over the bay.
- **World:** Meridian City with Stark Tower, traffic and pedestrians, a suspension bridge, ocean and islands, a mountain range, a limestone jungle valley with waterfalls, natural arches and a river, a mountain lake, a carved canyon and four military sites. It has a day and night cycle and clear, cloudy, fog, rain and storm weather.
- **Wingman:** Rook, an AI pilot in another suit, flies formation, lands beside you and fights your targets.
- **Voice (optional, off by default):** say "Jarvis, next suit". The browser's own speech service receives the audio while this is on.
- **Story:** seven chapters. A choir that worships a second sun, saboteurs called Ashline and the Drowned Court all obey the same voice. The last chapter ends in a choice.
- **People:** townspeople have routines, react to you, talk, and can be carried to safety.
- **Other missions:** eleven, including training, two time trials, drone waves, a rooftop rescue, missile interception, a jet chase, two base assaults and two bosses.
- **Suits:** two sculpted suits (red and gold) whose plates open so the pilot can step out, plus six code-built frames. Each has its own stats, a four-colour finish and five upgrade tracks. Progress saves in the browser.

## Performance

Settings has Low, Medium, High and Ultra presets. "Adjust resolution to hold frame rate" is on by default and lowers the render resolution when the frame rate drops below 50. If it still runs slowly, switch off volumetric clouds first, and check that hardware acceleration is on in the browser.

Hidden things are skipped before they are drawn: by view, behind hills and buildings (`src/cull.js`), and the pilot's body wherever closed armour covers it.

## Code

| Path | Contents |
| --- | --- |
| `src/main.js` | Boot, game loop, state changes, saving |
| `src/renderer.js`, `src/glsl.js` | Render pipeline, quality presets, shared shaders |
| `src/environment.js`, `src/world/` | Sky, weather, terrain, city, water, nature, bases, traffic, collision |
| `src/world/pbr.js`, `assets/env/` | Rock, ground and bark surface maps (colour, normal, roughness, occlusion) and the shader that blends them |
| `src/world/karst.js`, `src/world/foliage.js` | Jungle valley landmarks, trees and ferns |
| `src/player/` | Suit models, animation, flight, camera |
| `assets/suits/` | Sculpted suits, converted and compressed |
| `src/world/house.js` | The beach house, workshop and props |
| `src/world/crowd.js`, `src/world/people.js` | Animated people and their behaviour |
| `src/combat/` | Weapons, enemies, bosses (`foes.js` holds the story enemies) |
| `src/game/` | Missions, story, illusions, HUD, menus |
| `src/audio.js`, `src/fx.js` | Synthesised sound and music, particles |
| `tools/serve.mjs`, `tools/pack.mjs` | Local server, and the script that builds `ARC.html` |

Run `node tools/pack.mjs` after changing the source to rebuild `ARC.html`. Extra suits in `assets/suits/` that cannot be redistributed are ignored by git; `node tools/pack.mjs --all` puts them in a local `ARC-full.html`. The game hides any suit whose files are missing. The same goes for the supplied enemy and townspeople models in `assets/cast/`: without them, the characters use built-in bodies.

## Licences

Three.js is MIT (`vendor/THREE-LICENSE`). The Saira typeface is under the SIL Open Font License (`fonts/OFL.txt`).

Suit models, both under [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) and changed for this game (rigged, cut into plates, new surface maps):

- Crimson Seven is based on ["Iron Man mark 7"](https://sketchfab.com/3d-models/iron-man-mark-7-6913c1ef4e62485f8d206f6ebafe34f6) by codyc2228.
- Gilded Forty-Two is based on ["iron man for blender"](https://sketchfab.com/3d-models/iron-man-for-blender-5e7796081e1c41e1b7f39dbff1172381) by [colts43752](https://sketchfab.com/colts43752).

Iron Man and several of the story's villains are Marvel characters. This is an unofficial fan project.
