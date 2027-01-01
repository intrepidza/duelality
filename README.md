# Duelality

Arena shooter prototype: curved walls you can run up, jump pads that flip you between floor and roof, forward pads, portals that carry players and shots between the far ends, seven guns including a portal gun, a bot, and 1v1 matches by invite link.

- `npm start` serves the game (Three.js loads from a CDN, there is no build step). `npm test` checks the movement rules.
- `src/arena.js` is the level as one distance field. `src/sim.js` is movement, free of rendering and input so bots and a server can reuse it.
- `src/match.js` runs a match around the fighting: warm-up, ready, countdown, the two match types and the result.
- `src/game.js` is the fighting: weapons (`WEAPONS`), rockets, health, pickups, guns left by the dead (`w.drops`, for `DROP_STAY` seconds) and scores. Pickup and spawn positions are in `src/arena.js`.
- `src/bot.js` plays through the same commands as a person (`SKILLS` sets difficulty). `src/nav.js` finds its routes over every surface.
- Compass: north is -z and east is +x. Forward pads (`BOOSTS` in `src/arena.js`) take their direction from it.
- `src/gladiators.js` builds and poses the characters. Players choose one in the menu (`look`, from `CHARACTERS` in `src/game.js`); `createGame` gives anyone who hasn't chosen a random one that nobody else has. Cannonball is retired: it is kept only so older replays still show it. `src/portraits.js` takes the menu's pictures from the models. `src/gladiators-round.js` is a backup of their first, rounder versions and is not loaded; to go back, import it in `src/view.js` instead.
- `src/arrivals.js` is the light where somebody spawns or takes a portal.
- `src/deaths.js` is what becomes of a body: it falls over, blows to bits (rocket and grenade launchers) or melts into a purple lump (plasma gun and sniper rifle). Looks only. `deathBy` picks which.
- `src/portal.js` draws the two fixed wall portals, including the live view through them. `src/gates.js` draws the ones players place with the portal gun; your own show the other end live, one at a time and within 24 m. Shots of every kind go through the shooter's own pair, the way the view shows (`gateWindow` in `src/sim.js`).
- `src/guns.js` builds the six guns and the rocket. `src/puffs.js` draws fire and smoke. `src/view.js`, `models.js`, `effects.js` and `mesh.js` draw. `src/surface.js` builds the arena's triangles. `src/looks.js` holds the arena's looks (Sunset, Meadow and Lagoon stripes, Night grid, and Industrial, whose metal panels and wet floor are in `src/industrial.js`), picked in the menu and saved per player. `src/sound.js` plays the recorded effects in `assets/sfx/` (made with ElevenLabs), and the announcer (`say-*.wav`), who counts down, starts the match and says how it ended for you. `src/music.js` loops the background tracks (`TRACKS`) in `assets/music/` (also ElevenLabs) without a gap. The track and its volume are set in the menu and saved per player.
- `assets/logo.svg` is the neon logo on the title screen and at the top of the menu.
- The title screen (`startIntro` in `src/main.js`) plays the latest replay behind the logo, seen from the side of the arena (`fromSide` in `src/view.js`), or two bots fighting if there is none. `?test` and `?test=live` go straight to the menu; `?test=title` keeps the title screen.
- `src/marks.js` draws the holes and burns that shots leave on the arena for `MARK_LIFE` (20) seconds.
- `src/input.js` and `src/main.js` handle controls, HUD and tuning. The ` key in the menu shows the settings marked `extra` in `index.html`: tuning, the map and every arena look but Industrial.
- The arena's raised areas are switched off. To bring them back, set `LAYOUT` to `LAYOUTS.mounds` in `src/arena.js` and raise `PROTOCOL` in `src/duel.js`. The branch `arena-with-mounds` holds the whole game as it was with them.
- There are two maps, chosen in the menu: `MAPS` in `src/arena.js`, with `DEFAULT_MAP` the one everyone starts on. They differ only in `curve`, the radius in metres where the floor and roof bend into the walls. `setMap` switches between them. The branch `arena-wide-curves` holds the game as it was with only the original map.
- Movement values, including `jumpAnywhere`, are in `DEFAULTS` in `src/sim.js`.

## Replays

Every match that reaches its result is saved, and "Replays" in the menu lists them, newest first.

- `src/replay.js` records a match and plays it back. It notes what happened, not the players' commands, so replays survive changes to the rules. Raise `FORMAT` if old ones can no longer be played. A new kind of event must be added to `cleanEvent`, or replays leave it out.
- `src/replays.js` keeps them in Supabase, in the project Kingsmarrow also uses, in a table of its own. Until the database has a replay, it stays in the player's browser and is sent again later.
- `supabase/replays.sql` makes the table and its rules. Run it once. It keeps up to 200 MB, then the oldest replays make room.
- In a 1v1 only the host saves, so there is one replay per match.

## Playing a friend

"Play a friend" makes a link. The browser that made it runs the match, and the two connect directly over WebRTC, so the game needs only static hosting over HTTPS.

- `src/duel.js` is the match over a network, with no networking in it. The guest predicts their own moves with the same `step` and `stepGame`, then corrects to the host's snapshots. The host checks guest shots against where the guest saw them. `test/duel.test.mjs` runs both sides over a slow, lossy fake line.
- `src/link.js` makes the connection. PeerJS's free service introduces the players and supplies the relay for networks that block direct connections. Set `window.dualityPeer` to PeerJS options to use your own.
- Raise `PROTOCOL` in `src/duel.js` when messages or game rules change, so mismatched versions refuse to play each other.
