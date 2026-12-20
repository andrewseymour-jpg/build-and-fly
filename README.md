# Build and Fly: EPT 11 flight game

Students build a plane, earn money in Ground School by answering flight questions, then fly a ladder of missions from Halifax to Toronto and back. Everything is static files: no build step. It runs on Chromebooks in Chrome.

## Three ways it runs

`js/net.js` picks the backend automatically:

| Where it runs | Accounts and data | Multiplayer |
|---|---|---|
| Published claude.ai artifact | Claude sign-in, artifact database | artifact rooms |
| Your own hosting + Supabase (fill in `js/config.js`) | Google sign-in, Supabase Postgres | Supabase Realtime presence |
| Opened as plain files, no config | Local only (browser storage) | none |

## Supabase setup (about 15 minutes)

1. Create a free project at supabase.com.
2. **SQL Editor:** paste all of `supabase/schema.sql` and run it. It creates `profiles`, `progress`, `answers` and `flights`, with row-level security. Students see only their own rows; teachers see everyone.
3. **Authentication → Providers → Google:** turn it on. Make an OAuth client in Google Cloud Console (type: Web application) and add the redirect URL Supabase shows you. Paste the client ID and secret back into Supabase.
4. **Authentication → URL Configuration:** set the Site URL to where you host the game, for example `https://yourname.github.io/flightgame/`, and add it under Redirect URLs.
5. **Project Settings → API:** copy the Project URL and the `anon` public key into `js/config.js`:
   ```js
   globalThis.GAME_CONFIG = {
     supabaseUrl: 'https://xxxx.supabase.co',
     supabaseAnonKey: 'eyJ...',      // the anon key is meant to be public; RLS protects the data
     allowedEmailDomain: 'nsstudent.ca', // optional: only accept school Google accounts
     presenceSeconds: 2               // how often each plane broadcasts its position
   };
   ```
   Never put the `service_role` key in this file.
6. Sign in to the game once yourself. Then make yourself a teacher in the SQL Editor:
   ```sql
   update profiles set is_teacher = true where email = 'you@school.ca';
   ```
   Reload the game. The Class tab now shows the teacher table and a CSV copy button.

Students get accounts automatically the first time they sign in with Google. They type a display name and class code once (for example `EPT11-B`). Classmates with the same code share a leaderboard and see each other's planes.

## Satellite terrain (GeoFS-style), optional

In flight, the ground can be real satellite photos over real hills (CesiumJS with Bing imagery and Cesium World Terrain).

1. Make a free account at **ion.cesium.com**. The Community plan is free for education and non-commercial use.
2. Open **Access Tokens** and create a token. Its default scopes are fine. Under *Allowed URLs*, enter your game's address so the token only works on your site.
3. Paste it into `js/config.js` as `cesiumToken: '...'`.

How it behaves:
- Students choose **Map in flight: Satellite or Chart (faster)** on the Missions screen. Chart is the original low-poly map, and it is the better choice for slow Chromebooks or weak Wi-Fi.
- If the satellite map can't load (no token, no internet, a filter blocks `cdn.jsdelivr.net`, `api.cesium.com` or `assets.ion.cesium.com`), flights fall back to the chart map automatically.
- With real terrain, altitude is measured from sea level. The HUD adds "m above ground", a "Terrain ahead!" warning, and the autopilot never holds lower than 300 m above the hills.
- The Cesium and Bing credits line at the bottom of the screen is required by their terms, so leave it visible.

## Saved planes and the records board

- Students can save up to 6 named planes in the Hangar. Only planes that can fly and that they can afford can be saved.
- Every time a student finishes a mission, that exact plane is kept automatically as a **proven plane**, with a one-click **Revert**. If their current design can't fly or is over budget, the Hangar offers to put back the last proven plane.
- The Class tab's **Plane records** board ranks the class's saved and proven planes:
  - Top speed
  - Longest range
  - Highest altitude
  - Best value (km of range per $100)
  - Fuel economy (km/L)
  - Shortest take-off
- Every number is recomputed from the design with the game's physics, so it can't be faked.

## Free fly and plane shape

- **Free fly** (Missions tab) starts at any airport and costs nothing: no fuel bill, no repairs, no log entry. A crash just puts you back on the runway. It has a 12-ring course; each student's best time is on the records board. Classmates in free fly show on the radar, so this is where students meet up.
- **Shape sliders** in the hangar:
  - **Nose cone** (blunt to pointed): less form drag and a later shock-wave drag rise, for a little more weight and cost.
  - **Tail size** (60–160 %): a bigger tail steadies pitch but adds drag and weight.
  - **Wing sweep** (0–45°): raises the Mach number where shock-wave drag starts. It also costs lift (a higher stall speed), adds induced drag and weight, and makes roll a little slower. It pays off only on fast jets.

## Weather, challenges and the teacher panel

- **Weather of the day.** Each day has its own wind (mostly westerlies, sometimes calm, easterly or gusty), the same for everyone in the class. Students see it on the Missions screen, with what it means for the trip to Toronto. Windsocks and wind turbines in the game point and spin with it.
- **Design challenges.** Two new ones rotate in automatically every Monday, such as "Longest range costing $3,000 or less" or "Fastest plane with the Pod body". Saved planes that fit the rules enter automatically, and the Hangar shows where the current design would rank.
- **Teacher panel** (Class tab, teachers only): set the weather yourself (direction, speed, how bumpy, and a note) or leave it automatic, and write your own challenges (rank by any record, limit the budget, body or engine). Press "Save for the class". Students see the change within a minute.
- With Supabase, run `supabase/schema.sql` again after updating: it adds the `class_settings` table that holds these settings.

## Compare designs and flight graphs

- **Compare designs** (Hangar): pick a saved plane and see every number side by side, with better and worse highlighted. It counts how many things changed and reminds students that a fair test changes one thing at a time.
- **Flight graphs** (after each mission): altitude over the ground below, airspeed against ground speed (the gap is the wind), and fuel left over distance. A small copy of each flight's track is kept in its flight record.

## My spot, landing surfaces and the flight screen

- **My spot**: on the Missions screen (or press M in flight) students drop a pin on a map: their house, school or a favourite place. With the satellite map on it is a flat satellite view with street names and a search box; otherwise it is the chart. The spot is saved in that browser only and never sent to the teacher or classmates. In flight it shows as a pink beacon with its distance, and as a pink marker (or edge arrow) on the radar. Classmates still see each other's planes on the radar, so students who don't want to show their street can pick a nearby landmark. The search box sends what is typed to Cesium ion's geocoder.
- **Airports**: Halifax, Greenwood (14 Wing), Moncton, Fredericton, Québec City, Ottawa, Toronto. Greenwood is a free-fly start and a place to land; it is not part of a mission.
- **Where you touch down matters**:
  - Runway: a normal landing, graded smooth, firm or hard by sink rate.
  - Grass beside the runway: it counts, but the debrief notes the rougher surface. On the satellite map the real runways don't line up with the game's model, so anywhere within 1.8 km of the airport counts as the runway.
  - Field away from an airport, gentle and wheels down: field landing, 4 % repair.
  - Wheels up on land: belly landing, 8 % repair. At the destination the mission still counts, but the belly repair is charged.
  - Water, slow and gentle with the wheels up: ditched, floated and towed in, 8 % repair.
  - Water with the wheels down: the wheels dig in and flip the plane, 12 % repair.
  - Anything too fast: a crash, as before. In free fly nothing is charged, but each case gets its own message.
- **Flight screen**: the radar and an instrument panel (airspeed, thrust, artificial horizon with heading, altitude, climb, fuel) are always shown. Pause (Esc), then "Show on screen", toggles mission info, radar, flight details (angle of attack, km per litre), the forces diagram, the on-screen buttons and the keyboard guide. By default the guide fades 12 s after take-off. These choices are saved per browser.
- When you change files, bump the `?v=` tag on the script links in index.html so browsers load the new versions.

## Wind tunnel

The Wind tunnel tab puts a mid-range plane on a stand in a wind tunnel: an 11 m wing with a 1.4 m chord, the Trainer body and the Flat-Four engine.
- **What students see**: smoke streaks show the airflow. Faster streaks are longer, and colour shows pressure: blue is fast air at low pressure, red is slowed air at high pressure. The four forces are drawn as arrows with their values.
- **Parts on the left**:
  - Forces and air: four forces, airspeed, air density (altitude), low and high pressure, thrust
  - Wing: angle of attack, wing angle, span, chord, sweep
  - Controls: ailerons, elevator, rudder
  - Body: nose, tail size, landing gear, weight
- **Picking a part** flies the camera to it and adds a pink arrow on the plane. Students drag the arrow (or use the slider) and the plane responds: it swings on its stand, the smoke and arrows change, and the panel explains what happened and whether the plane would climb, sink, speed up or slow down. "Give it a bump" shows how the tail steadies the plane.
- **Smoke trails and pressure colours**: each puff of smoke leaves a short trail that keeps the colour it had at each point, so students can see the air turn blue as it speeds over the wing and red as it slows underneath. A checkbox on the view ("smoke trails") switches back to thin streaks; the tunnel does this by itself if a computer can't keep up.
- **Smoke rake and pressure map**: all the smoke comes from a smoke rake (a comb of nozzles) in front of the plane, as in a real smoke tunnel. Students drag the rake, or use the Smoke rake slider at the top of the view, to slide it from past the left wingtip, through the nose, to past the right wingtip; a label says where it is. Picking a part puts the rake in a useful spot first (through the nose for thrust and nose shape, at the tip for wingspan, on the tailplane for the elevator and tail). A see-through coloured slice along the rake shows the pressure: blue for low, red for high. In a stall the churning air over the wing shows white.
- **The flow** is a simple vortex model of the wing and tail (horseshoe vortices), with the fuselage pushing air aside, the propeller's wash and stall turbulence. The forces use the same physics as the flights.
- **From Ground school**: after a student answers a question about flight, a "See it in the wind tunnel" button opens the matching part (101 of the 179 questions have one). A banner shows the question, and "Back to the question" returns to the answered card. To change which part a question opens, edit `TUNNEL_PICK` in js/main.js (question id to part, or `null` for no button).
- **Status words** in big boxes at the bottom of the right-hand panel (under "Give it a bump") say what the plane would do right now, and change as students move the parts: CLIMBING, SINKING or LEVEL; SPEEDING UP, SLOWING DOWN or STEADY SPEED; STALLED; and ROLLING, NOSE UP/DOWN or YAWING when the plane swings on its stand.
- **Force arrows** can be switched off with the "force arrows" checkbox on the view, for a clearer look at the plane. The choice is remembered.
- **Wings** are shaped like a real airfoil (low-poly): a rounded, teardrop leading edge, thickest about a third of the way back, and a thin trailing edge. The game's planes use the same shape.
- **Mouse look**: drag anywhere to look around and scroll to zoom. The same works in flight: drag the view to swing the camera around your plane, and it drifts back behind after a moment. Double-click resets it.

## Hosting

Any static host works: GitHub Pages, Netlify or Cloudflare Pages. Upload the folder as is. `index.html` loads Three.js from cdnjs, and supabase-js and CesiumJS from jsDelivr, so school filters must allow those CDNs (plus `*.cesium.com` and Bing's `*.virtualearth.net` for satellite imagery).

## Data for assessment

- `answers`: every question attempt (question id, topic, tier, correct, attempt number, money earned, time).
- `flights`: every flight (mission, result, distance, hours, fuel used, fuel bill, repair bill, plane build).
- `progress`: each student's save and a summary row.
- The view `answer_stats` shows the accuracy for each question, so you can spot hard ones.

## Realtime limits

The Supabase free tier allows roughly 100 Realtime messages per second for the whole project. Presence messages fan out to everyone in the class channel. With 30 students at `presenceSeconds: 2`, that is about 15 sends per second, multiplied by 30 receivers. If peers start lagging or disconnecting, raise `presenceSeconds` to 3–5. Planes are dead-reckoned between updates, so they still move smoothly.

## Tuning

- Prices, pay rates and repair costs are at the top of `js/main.js`: `START`, `PAY`, `REPAIR` and `MISSION_BONUS`.
- Parts are in `js/physics.js`.
- Questions are in `js/questions.js`. The correct answer is always listed first; the game shuffles the choices.
