# Rally Rush Tennis

A shared-screen 3D browser game for one to four players. The host displays the court. Each phone is a motion controller. Empty positions are controlled by the CPU.

## Play with phones

[Open Rally Rush Tennis](https://rally-rush-tennis.nathanhor22.workers.dev) on the screen everyone will watch. Keep that tab open during the match. Cloudflare hosts the game and connects the phones, so you can turn off the computer you used to deploy it. Bookmark the game link. Each room has its own temporary QR code.

The display plays a 3.5-second Synapze opening while the menu connects. Tap, click or press Space to skip. Browsers that restrict autoplay play it muted. Reduced motion shows a brief still logo. Phones joining a court go straight to the controller.

1. Choose **Story Mode**, **Practice**, **Singles** or **Doubles** on the display. The QR code also works before choosing a format. Click the code to enlarge it or copy the invitation.
2. Scan it on each phone. If scanning is unavailable, open the [phone join page](https://rally-rush-tennis.nathanhor22.workers.dev/join) and enter the six-character room code. Separate Wi-Fi networks and mobile data work if all devices can reach the service. On the same Wi-Fi as the display, phones usually also connect directly for lower delay. The lobby then shows **Direct** next to that player.
3. Choose an athlete and a free position. In doubles, players on the same end are partners. Open positions go to CPUs. To combine keyboard and phone players, leave P1 open for the keyboard.
4. Tap **Enable motion** once and allow sensor access. Hold still in your usual racket grip to set the centre. You can hold the phone upright or tilt it forward, even nearly flat. When tilted, point its top edge toward the court. Use **Recenter** in your playing position if you change grip. Keep a firm hold and leave space around you.
5. Start on the display. Swing once to serve. When the ball approaches, a short swing in either direction, a vertical flick or a forward block works. The character runs into position and picks a forehand, backhand or centre block. You can use the same gesture for all three. Bring your phone back to your starting grip naturally as the player finishes the stroke.

Keep the controller page visible and the phone unlocked. A reload tries to resume motion if the browser still supplies readings. Controller settings let you recalibrate or choose tap controls. A keyboard player can press Space or tap the court to swing. Esc pauses play. If a phone disconnects in multiplayer, a CPU covers its position between points. When everyone disconnects the game pauses. A host page reload returns to setup.

## Road to Glory

Select **Story Mode** and choose a court on the map. Use the arrow keys or select any stop to preview it. Play the unlocked stop to enter the solo lobby. One phone can join, or you can play with Space on the display. Your avatar runs and chooses a stroke automatically. Open **Locker** on the map to equip your rewards.

| Stage | Rival               | Venue            | Win condition        |
| ----- | ------------------- | ---------------- | -------------------- |
| 1     | Leo                 | Parkside Courts  | First to 3           |
| 2     | Mia                 | Coral Beach Club | First to 3           |
| 3     | Kenji               | Tokyo Rooftop    | First to 5           |
| 4     | Sofia               | Melbourne Arena  | First to 5           |
| 5     | Viktor              | Dubai Nights     | First to 7           |
| 6     | Leo                 | Crown Gardens    | First to 7           |
| 7     | Vega, then Sterling | Centre Court     | Win two sets of five |

Beat Vega on clay to unlock a second final against Sterling under the lights. Both champions become playable after a win against them. If you pick the current rival, your original player takes the court. A win earns one star, a lead of two or more points earns two, and conceding no points earns three. Finals count points across all sets. Replaying a stage keeps the best star count. Collect 21 stars for the gold racket.

Victories and equipment save automatically on the display in this browser. Another browser or device has a separate save. A reload leaves the current match. Returning to the map lets you retry a stage. Use **Skip**, Space or Escape to skip a cutscene. Reduced motion skips automatic camera moves. Replays read only confirmed frames after rollback and never score a second point.

## Rules

- **Practice** starts with gentle central feeds, then varies placement and speed. Track your current streak, best streak and total returns.
- **Singles** supports one or two people. **Doubles** supports one to four. CPU levels affect reaction time, pace and accuracy.
- Serve diagonally. Let the serve bounce. Volley later shots or return after one bounce. The first service fault gives one retry. A second bounce, an out ball or a net error ends the point.
- First to seven points, win by two. At 9–9 the next point wins. The serve changes every two points, then every point from 6–6.
- Every player can swing, even between feeds. A swish signals a swing. A sharper sound and a burst at the ball signal contact. Returning to your starting grip is part of the same stroke. A fresh outward flick or a sweep through centre to the opposite side starts a new gesture. The player finishes the active animation without queuing extra swings.
- The highlighted player covers the incoming shot. One motion starts the full stroke, including the follow-through. You can finish your flick a little early. Fast balls pass you sooner, so start your swing as they approach. A stationary phone, an isolated twist, or a swing after the ball has passed will miss. Sweep direction steers the outgoing shot and swing speed affects its pace and depth.

## Development and hosting

Use Node.js 22.13 or later and run `npm ci` in the project directory.

### Cloudflare deployment

Run `npx wrangler login` with the account that owns the game, then `npm run deploy`. This checks the Worker, builds the game and publishes the assets and WebSocket service together. Deploying again with the same Worker name and account keeps the same game URL. A Git push alone does not deploy a release.

The Worker routes displays and controllers to a shared Durable Object over `/ws`. The room code arrives after the socket opens, so both devices use the same registry even on different networks. The display runs the 120 Hz simulation and 350 ms rollback for both direct and relayed input. Active rooms live in memory and may end when the Worker restarts or a new release is deployed. Start a new room by reopening the game.

To test a deployment, set `TEST_ORIGIN` to its HTTPS origin and run `npm run test:browser`. This creates temporary rooms on that deployment. With no override the suite serves the local build.

### Local play

Run `npm run play` and open the printed local court link. The launcher downloads Cloudflare's tunnel executable on first use, starts the production game on loopback and opens a temporary public HTTPS link for phones. Use the QR code or join address from that session. Keep the process running while playing and press Ctrl+C to close it. The temporary link changes on each run.

| Command                                         | Purpose                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------- |
| `npm run dev`                                   | Vite with a local WebSocket relay on port 8787                   |
| `npm run build`                                 | Strict TypeScript checks and a production build in `dist/`       |
| `npm run check:worker`                          | Type-check the Cloudflare Worker and shared room logic           |
| `npm run deploy`                                | Build and publish the game and room service to Cloudflare        |
| `npm start`                                     | HTTP and WebSockets on port 3000 with no tunnel                  |
| `npm run play`                                  | Production game plus a temporary HTTPS tunnel                    |
| `npm test`                                      | Match, motion and networking tests                               |
| `npm run test:browser`                          | Browser tests against the built game. Run `npm run build` first. |
| `npm run test:story`                            | Test campaign progression, both championship paths and QR motion |
| `npm run test:intro`                            | Test the film, skip controls, fallbacks and controller entry     |
| `npm run render:intro`                          | Render the Synapze opening and original stereo cue               |
| `node --import tsx --test art/check-rivals.mjs` | Check rigging, racket alignment and all eight rival portraits    |
| `node --import tsx --test art/check-poses.mjs`  | Check all player and stroke contact points                       |

The browser tests use installed Chrome or Playwright Chromium (`npx playwright install chromium`). They use the Canvas fallback and simulated motion by default. Set `TEST_WEBGL=1` to exercise WebGL on a machine with suitable hardware. They cover the direct channel, relay-only play with 180 ms of added delay, and browsers without WebRTC. Automated sensor input cannot establish actual phone sensitivity or end-to-end physical delay.

Local HTTP works for keyboard and tap controls. A LAN IP over plain HTTP generally lacks [motion sensor access](https://developer.mozilla.org/en-US/docs/Web/API/DeviceMotionEvent). The phone requests access from a user gesture. [Vibration](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/vibrate) and screen wake lock depend on the device. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) are temporary and have no uptime guarantee.

For self-hosting, use the Dockerfile or run `npm run build` followed by `npm start` behind an HTTPS proxy with WebSocket upgrades at `/ws`. Use a single process because room state lives in memory. Preserve the Host header or configure `JOIN_ORIGIN` as the public HTTPS origin without a path. The `PORT` environment variable changes the listening port. `HOST` configures the normal server bind address. With `JOIN_ORIGIN` set, the play launcher skips tunnel creation and expects your existing proxy to reach its loopback port.

The opening ships pre-rendered in `public/brand/`. To rebuild it from the logo, `art/intro.mjs` and `scripts/ident-sound.mjs`, run `npm run render:intro` with Chrome or Playwright Chromium and a current FFmpeg with x264, VP9 and Opus support. Set `FFMPEG` to select a specific executable.

## How it works

The display simulates the court, scoring, racket contact and CPU decisions at 120 steps per second. Calibration uses the phone's angle to find vertical, so turning left or right still counts as a swing when the screen faces up. The phone uses gyroscope readings as soon as they arrive and reconciles them with orientation readings so the same movement counts once. Acceleration helps detect short movements with little wrist rotation. The controller remembers how far you turned on a wide backswing so the first movement back moves the racket off its limit. Returning to centre resets that range.

The phone sends timestamped sweep, lift, twist and movement intensity about 60 times a second during a swing. The racket icon lights up locally when the phone detects a powered movement. Raw readings stay on the phone. Browser sensors estimate wrist movement and can drift, so use **Recenter** if needed.

The server checks room membership, duplicate messages, seat ownership and host actions. It also forwards WebRTC signalling so the display can offer each connected, ready phone one unordered data channel. No STUN or TURN servers are used, so this direct path normally works only on a shared local network. Every input still goes through the room server too. The display uses whichever copy of a sequence number arrives first and ignores the other. Each channel is bound to its seat, closes when that phone disconnects, moves or reloads, and is renegotiated with backoff. Direct packets get the same validation and age limits as relayed ones.

Both endpoints estimate their offsets from the relay clock. The display keeps 350 ms of snapshots and all players’ inputs. For a delayed pose, it restores the state just before that reading and replays intervening poses, CPU decisions and ball physics. A record of played impacts prevents duplicate sounds and vibrations during replay. The display waits for the rollback period to pass before announcing points. Older inputs are discarded.

The lobby previews your grip directly. During a rally, the gesture triggers a stroke and the ball's path determines the animation. The player can start preparing up to 290 ms before contact and gets 1.32 m of leeway along the ball's path past the expected strike. A return belongs to that ball and its assigned player only. The racket streak follows the animation. Running steps follow distance travelled, keeping foot placement consistent across frame rates and replays.

The renderer uses Three.js and four original rigged Blender athletes. The [model guide](art/README.md) covers the editable scene, mesh generation and runtime skeletal animation. The title art, portrait sheet and grandstand texture are original generated artwork. See [art direction and prompts](art/direction.md).
