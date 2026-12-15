# Athlete models

Open [roster.blend](./roster.blend) in Blender 5 to inspect Kai, Nia, Ravi and Mei. The camera shows their neutral bind poses. Enable viewport overlays to see the rig while editing. Each character has one skinned mesh with a vertex colour attribute named `CourtColor`. Each racket is weighted to the player's right hand.

The bright tip and paired white rim marks show where the racket is moving. The darker reverse face makes wrist rotation visible, and the coloured cuff identifies the playing hand from behind. The `flash` and `ink` colours in [build_roster.py](./build_roster.py) control the highlights and shadows for each athlete. Check both sides against the blue court when changing those colours.

## Rebuild the meshes

From the repository root, run the following command with Blender 5 on your path. It regenerates the Blender project and the four GLBs under `public/models`. Save manual changes to a separate copy first.

```sh
blender --background --factory-startup --python-exit-code 1 --python art/build_roster.py
```

Append `-- --preview` to render front and back views into the system temporary directory. Run `node --import tsx --test art/check-poses.mjs` after exporting to verify every athlete's racket alignment against the planned impact points.

## Road to Glory

[Open the tournament lineup in Blender](./rivals.blend) to inspect Leo, Mia, Kenji, Sofia, Viktor, Leo in his return kit, Vega and Sterling. The rival models share the home team's skeleton. Each GLB contains one skinned mesh with its own vertex colours. Leo's second appearance uses the filename `ace`.

Run these commands from the project root to regenerate the rival assets and check the eight model IDs, racket weights, sweet spots and portrait framing.

```sh
blender --background --factory-startup --threads 4 --python-exit-code 1 --python art/build_rivals.py
node --import tsx --test art/check-rivals.mjs
```

[The generator](./build_rivals.py) reuses the base rig from [build_roster.py](./build_roster.py). It saves a neutral bind pose before turning each player's shoulders and head for the 384-pixel transparent portraits in `public/rivals/`. To iterate on specific players without overwriting the full lineup, append `-- --only leo ace` to the Blender command. Save hand-edited Blender files under a different name before rebuilding.

## Animate a player

[athletes.ts](../src/athletes.ts) drives the skeleton at runtime. A two-link inverse kinematics solver places the feet and racket. The simulation supplies the current stroke, preparation, speed, lateral direction and swing progress. The skeleton also drives blinking, brows, mouth, and the movement of Nia's ponytail.

Phone motion follows [the tracked pose](../src/strokes.ts) directly. The phone controls sweep, height and wrist rotation. The animation and collision solver share one racket path. Holding the phone still holds that pose relative to the player, including when the player runs.

When refining models keep the bone names, rest axes, arm lengths and racket centre intact. In the exported Y-up space, the athlete faces +Z. The string bed centre is 0.585 metres down the local negative X axis of `HandR`. For keyboard, tap and CPU strokes, the racket reaches these positions at 36% of the animation.

| Stroke | X | Y | Z |
| --- | ---: | ---: | ---: |
| Forehand or volley | −1.00 | 1.00 | 0.52 |
| Backhand | 1.00 | 1.00 | 0.52 |
| Serve | −0.38 | 2.40 | 0.40 |

The Blender scene spaces the athletes apart for inspection. If exporting by hand, zero the chosen armature's location on a duplicate scene, select that armature and its mesh, and export only the selection with skinning and vertex colours enabled.
