# Build and Fly: EPT 11 flight game

Students build a plane, earn money in Ground School by answering flight questions, then fly a ladder of missions from Halifax to Toronto and back. Everything is static files: no build step. It runs on Chromebooks in Chrome.

## Three ways it runs

`js/net.js` picks the backend automatically:

| Where it runs | Accounts and data | Multiplayer |
|---|---|---|
| Your own hosting + Supabase (fill in `js/config.js`) | Class code + first name + 4-digit PIN, Supabase Postgres | Supabase Realtime presence |
| Published claude.ai artifact | Claude sign-in, artifact database | artifact rooms |
| Opened as plain files, no config | Local only (browser storage) | none |

Every version has a **Try the demo** button on the sign-in screen: no sign-in and nothing saved. It has 8 ground school questions, two short hops plus free fly, the basic wind tunnel parts and challenges, and no Class tab.

## Signing in (like Blomidon Millworks and Fundy Garage)

No emails, and no full names.
- **Teacher**: on the sign-in screen pick *I'm the teacher → Make a new class*, give the class a name and a teacher password (6 or more characters). The game makes a class code such as `FLY-7KQ2M`. Write it on the board.
- **Class list**: in the Class tab, type the students' first names or nicknames, one per line (add an initial if two share a name). Names with `@` or symbols are refused.
- **Students**: type the code, tap their name, and make up a 4-digit PIN the first time. "Remember me" keeps them signed in on that Chromebook. Five wrong PINs lock that name for 5 minutes.
- **Forgotten PIN**: *Reset PIN* in the class list. The student makes a new one next time; their progress is kept. *Rename* and *Remove* are there too, and the teacher password can be changed under the list.
- The browser keeps only a random session token. PINs and passwords are stored as bcrypt hashes on the server and never reach the page.

## Supabase setup (about 10 minutes)

1. Create a free project at supabase.com. **Pick a Canadian region (Central Canada)**: student data then stays in Canada, which matters for Nova Scotia's PIIDPA. Check with your school board before using it with a class.
2. **SQL Editor:** paste all of `supabase/schema.sql` and run it. It creates the `bf_` tables (classes, students, sessions, answers, flights, events, ghosts) with row-level security on and no direct access: the page can only call the `bf_` database functions. It is safe to run again after an update, and it does not touch other games in the same project (Blomidon Millworks' `acm_` tables, for example).
3. **Project Settings → API:** copy the Project URL and the `anon` public key into `js/config.js`:
   ```js
   globalThis.GAME_CONFIG = {
     supabaseUrl: 'https://xxxx.supabase.co',
     supabaseAnonKey: 'eyJ...',  // the anon key is meant to be public; the database functions check every request
     liveMsgsPerSec: 60           // live map budget: the game spaces position updates to stay under this
   };
   ```
   Never put the `service_role` key in this file.
4. Open the game, choose *I'm the teacher → Make a new class*, and add your students' names.

No Google or email setup is needed.

## Satellite terrain (GeoFS-style), optional

In flight, the ground can be real satellite photos over real hills (CesiumJS with Bing imagery and Cesium World Terrain).

1. Make a free account at **ion.cesium.com**. The Community plan is free for education and non-commercial use.
2. Open **Access Tokens** and create a token. Its default scopes are fine. Under *Allowed URLs*, enter your game's address so the token only works on your site.
3. Paste it into `js/config.js` as `cesiumToken: '...'`.

How it behaves:
- Students choose **Map: Satellite or Chart (faster)** in the pre-flight briefing (after pressing Fly on a mission) or in Free fly's flight settings. Chart is the original low-poly map, and it is the better choice for slow Chromebooks or weak Wi-Fi.
- If the satellite map can't load (no token, no internet, a filter blocks `cdn.jsdelivr.net`, `api.cesium.com` or `assets.ion.cesium.com`), flights fall back to the chart map automatically.
- With real terrain, altitude is measured from sea level. The HUD adds "m above ground", a "Terrain ahead!" warning, and the autopilot never holds lower than 300 m above the hills.
- The Cesium and Bing credits line at the bottom of the screen is required by their terms, so leave it visible.

## How the screens are laid out

- **Hangar:** the spinning plane and its cost sit at the top left. Under them, three tabs keep everything on one screen: **This plane** (can it make each mission, and its numbers), **Compare** (side by side with a saved plane) and **Challenges** (records and design challenges). The chosen tab is remembered. On a laptop screen the left column stays put and only the tab's content scrolls; the parts list is on the right.

- **The tabs follow the game:** 1 Ground school (earn money), 2 Hangar (build), 3 Missions (fly). After a divider come the sandboxes, Wind tunnel and Free fly, then Class. The demo badge and Sign in button sit in the top bar.
- **Hangar:** the plane, its cost and a **Fly →** button come first, then "Can it make it?" for each mission, then the numbers. The physics notes for wings and shape fold away under **Why?** (warnings, like a wing too small for the weight, always show). The challenges and records list is folded under "Show all challenges and records", with a one-line summary above it.
- **Missions:** an old split-flap **Departures board** lists every flight: the short hops (BF 101 to 107) and the Road to Toronto (BF 201 to 206), with where it leaves from, where it goes, the distance and a status: BOARDING (the next flight to do), OPEN, ARRIVED (done) or CLOSED (not open yet). The letters flip into place each time the tab opens, and again when a status changes; students who have "reduce motion" turned on see it without the flipping. Clicking a row picks that flight on the map and shows it under the map: the route, what it pays, whether the current plane should make it, the ghost-race times, or why it is still closed. Pressing **Fly** opens a pre-flight briefing: the route, today's weather and the headwind or tailwind on that route, whether the plane should make it, the pay, the take-off time and the map choice. **Take off** starts the flight.
- **Debrief:** what happened, the tip, the bills and the buttons come first. The altitude, speed and fuel graphs are behind "See your flight graphs" (and left out for flights under 2 km).
- **Free fly:** pick an airport first; weather, take-off time and map sit together under Flight settings.
- **Class:** **Leaderboards** come first, with a row of tabs: 🏁 Overall (furthest mission, then money earned), this week's 🎯 challenges, the design records and the flown records. Each tab has its own full ranked list, what the record means, a folded "How to do well" tip, and where you stand ("You're #3 of 18. Ava is ahead by 42 km."). The tab you picked is remembered.

## Pacing: questions in rounds, flights in order

Students can't answer every question first, max out their money, then fly everything. Ground school comes in rounds between flights:

- **12 questions** to start.
- **8 more** for each flight finished for the first time.
- **5 more** for each new day the student plays, so nobody is stuck for good.
- When the round is used up, Ground school shows **"Time to fly!"** with the next open flight and a button to Missions. A "This round" box beside the questions counts down.
- **Question order.** New questions come first, easier ones first. A question answered wrong comes back after 3 other questions (sooner once no new ones are left) at half pay, until it is answered right. A question answered right goes to the back of the line: it only comes up again once every question has been answered right.
- **Unlimited review.** Once a student has answered every question right, the round limit goes away and Ground school keeps going as review, oldest first, for a quarter of the normal pay (`REVIEW_PAY`). A review question answered wrong goes back into the cycle.
- **Money outside Ground school:** $100 for the first finish of each hop (7), $500 for each long mission (6), a one-time $5,000 bonus for finishing all the hops and another $5,000 for finishing the whole Road to Toronto (students who had already finished a set get it when they next sign in), a landing bonus of $20 to $50 for every manual landing, $40 for each good choice in an in-flight event, $100 every time a student completes the 12-ring course in Free fly, and the 11 wind-tunnel predict-and-test challenges ($150 for a right prediction, $50 for trying, first try only).

Flights open in order:

- The short hops run shortest to longest. Two are open at the start, and each one finished opens the next.
- The first long mission (Moncton run) opens after 2 hops. Each long mission after that opens when the one before it is done.
- The debrief lists what a finish unlocked, e.g. "🔓 Unlocked: 8 more Ground school questions · the Fundy shore hop".

The teacher can switch Ground school to **Open** under Class → teacher settings → Ground school pacing. Flights still open in order. The demo keeps its own 8-question limit. The numbers are `Q_BASE`, `Q_PER_FLIGHT`, `Q_PER_DAY` and `LONG_NEEDS_HOPS` near the top of `js/main.js`.

## Leaderboards: every plane that flies counts

Students don't have to do anything to get on the boards.

- **As soon as a plane lifts off** (any mission, hop or Free fly), its exact design is kept and entered on every design board: the weekly challenges, Top speed, Longest range, Highest altitude, Best value, Fuel sipper and Shortest take-off. Saved planes and planes that finished a mission count too. Each student keeps up to 30 flown designs; the oldest go first, but never one that is their best on a board.
- **Layout:** the Class tab lists every board down the left side, with the student's own place beside each (#3, or – if they aren't on it). The chosen board shows as flight strips: place (the leader's in yellow), pilot, the number, the plane and SPECS. The student's own strip is pink.
- Design-board numbers are worked out from the design with the game's physics, so they can't be faked.
- **Flown records** are what actually happened in the air, and they update live:
  - **Fastest flown:** airspeed held for 5 seconds without diving.
  - **Highest flown:** highest altitude reached.
  - **Longest flight:** furthest flown in one mission or hop. Free fly doesn't count, because it tops up your tank.
  - **Ring course:** fastest time through the 12 rings in Free fly.
- **Click any plane on a board** to see its spec card: a top view of the plane, the body, engine, wingspan, chord, wing area, aspect ratio, wing angle, sweep, nose, tail, tank and autopilot, plus what it can do (cost, weight, stall speed, top speed, range, ceiling, fuel economy, take-off run).
- **Moving up:** a small note slides in at the corner (under the radar in flight) each time the student moves up a board, e.g. "Fastest flown · Up to #2 of 18 · passed Ava". A new plane that lands on many boards at once gets one note, e.g. "On 8 leaderboards" with a small icon and place for each. Notes only come from the student's own improvement, never because a classmate dropped down. Planes with the same shown value share a place.
- In flight the game saves at most every 30 seconds, so classmates see new records within about a minute. The boards refresh every 30 seconds while the Class tab is open, and every 2 minutes on other tabs.
- Students can also save up to 6 named planes in the Hangar. Every time a student finishes a mission, that exact plane is kept as a **proven plane**, with a one-click **Revert**.

## Free fly and plane shape

- **Free fly** (its own tab, next to Missions, together with My spot) starts at any airport and costs nothing: no fuel bill, no repairs, no log entry. A crash just puts you back on the runway. It has a 12-ring course; each student's best time is on the Ring course leaderboard. Classmates in free fly show on the radar, so this is where students meet up.
- **Money is the only gate.** A student can fly any plane they can afford, on every flight, however odd it looks. A plane they can't afford doesn't fly anywhere, Free fly included, so ring-course records reward progress. The Hangar warns about bad designs but doesn't block them; the physics does the teaching:
  - Wings too small for the weight never leave the runway.
  - An engine too big for the body (one size or more) needs a heavy mount, adds drag, puts the balance point far off (slow nose, less lift, wider turns) and strains the body.
  - The Pod and Trainer shake and stop gaining speed past about 290 and 380 km/h, less with an oversized engine (`shakeDrag` in `js/physics.js`).
  - Big engines on small bodies also empty the tank in under a minute. Tanks bigger than the body can hold stay unavailable.
- **Shape sliders** in the hangar:
  - **Nose cone** (blunt to pointed): less form drag and a later shock-wave drag rise, for a little more weight and cost.
  - **Tail size** (60–160 %): a bigger tail steadies pitch but adds drag and weight.
  - **Wing sweep** (0–45°): raises the Mach number where shock-wave drag starts. It also costs lift (a higher stall speed), adds induced drag and weight, and makes roll a little slower. It pays off only on fast jets.

## Big planes: the Airliner and twin or four engines

For ambitious students, with unlocks earned through success:

| Part | Price | Unlocks |
|---|---|---|
| **Airliner** body: 30 t pressurized tube, holds up to 20,000 L | $6,000 | after finishing 3 missions |
| **Turbofan 120k**: 120 kN airliner fan, 2.4 t, thrifty (Airliner only) | $3,000 each | with the Airliner |
| **2 or 4 engines** on the Airliner | engine price × count | with the Airliner |
| **2 turbines** on a smaller body (Long-ranger, Fighter, …) | engine price × 2 | after all 6 missions |
| **4 turbines** on a smaller body | engine price × 4 | after all 6 missions and every hop |

- Only turbines pair up: the Turboprop, both turbofans and the Turbojet. Pistons stay single.
- Each extra engine adds its thrust, weight, price and pod drag, and fuel use follows the thrust. Students see the trade-off in the Hangar's numbers.
- Pods hang under the wings, at about a third of the way out for 2 engines and also at about two-thirds for 4. Turboprops ride on the wing, with propellers sized to clear the body.
- Bigger tanks (8,000, 12,000 and 20,000 L) and longer, wider wings (up to 40 m span and 5 m chord) are there for the Airliner. The wind tunnel keeps its own trainer and sliders.
- A sensible twin airliner (34 m × 4 m wings, 8,000 L) costs about $28,000 and lifts off at about 260 km/h in roughly 500 m. Fuel bills are big, as they should be. Free fly is free, so once unlocked it's the place to enjoy it.
- The teacher, and test accounts, have everything unlocked. The background airliners now use the same model.

## Weather, challenges and the teacher panel

- **Every flight has its own weather.** Each hop and mission gets its own wind and sky (mostly westerlies, sometimes calm, easterly, gusty, rainy or stormy) and its own take-off time, and both change every day. Students can't pick them: the Departures board shows each flight's time and a weather symbol, the selected flight shows the full forecast, and the pre-flight briefing spells it out. It is the same for everyone in the class on the same day. The very first hop (BF101) always leaves in the morning. Range estimates on the board use each flight's own wind. Windsocks and wind turbines on the Hangar screen follow the day's general weather.
- **Rain and thunderstorms.** Some days bring rain or thunderstorms (the teacher can also set the wind and sky, which then applies to every flight). In rain, cloud closes in, visibility drops, the radar shows green, and a solid layer of cloud tops out at 4,000 m: planes that can breathe up there can climb out into the sunshine. On a thunderstorm day, towering storm clouds sit along each route, never within about 26 km of an airport. They drift with the wind and grow and die over about 90 minutes, like real ones. The radar shows them in green, yellow and red. Flying close gives a warning ("pilots stay about 20 km away") and slows time warp. Inside, the bumps are violent and the air rises and sinks hard. Staying in the red core for a while brings a one-time hail repair bill (missions only). Lightning flashes, and the thunder arrives later the farther away the storm is (sound travels about 1 km every 3 seconds), so students can count the seconds to find the distance.
- **Time of day.** Take-off times are near before sunrise (about 04:45), morning (08:00), sunset (20:30) or night (22:30), a few minutes either side like a real timetable. Free fly still lets students pick the time. It is the longest day of the year: in Halifax the sun rises about 05:30 and sets about 21:00, and about an hour later on the clock in Toronto. At night the sky is dark with stars, and town lights, runway lights and the glowing landing rings show the way.
- **Free fly weather.** Free fly can use today's weather or any sky (clear, rain, thunderstorms) for practice, since it costs nothing.
- **Design challenges.** Two new ones rotate in automatically every Monday, such as "Longest range costing $3,000 or less" or "Fastest plane with the Pod body". Saved planes that fit the rules enter automatically, and the Hangar shows where the current design would rank.
- **Teacher panel** (Class tab, teachers only): set the weather yourself (direction, speed, how bumpy, the sky, and a note) or leave it automatic, and write your own challenges (rank by any record, limit the budget, body or engine). Press "Save for the class". Students see the change within a minute.
- With Supabase, run `supabase/schema.sql` again after updating: it adds the `class_settings` table that holds these settings.

## Compare designs and flight graphs

- **Compare designs** (Hangar): pick a saved plane and see every number side by side, with better and worse highlighted. It counts how many things changed and reminds students that a fair test changes one thing at a time.
- **Flight graphs** (after each mission): altitude over the ground below, airspeed against ground speed (the gap is the wind), and fuel left over distance. A small copy of each flight's track is kept in its flight record.

## My spot, landing surfaces and the flight screen

- **Flying through clouds.** Clouds have no edges to hit. Inside one, the screen fills with the cloud's colour (white by day, grey in rain, dark at night), fading in at the cloud's edge and thickest in the middle; your own plane still shows faintly. On rain days the cloud deck does the same as you climb through it.
- **Big timer, top centre.** On every hop and mission a black-and-yellow timer at the top centre of the flight screen shows the flight time (with your best and the class best on hops). On the ring course in Free fly it shows the course time from the first ring, with your best and which ring is next.
- **Other traffic.** Now and then an airliner crosses high overhead (9–12 km up, with contrails), and small planes pass a few km away, never at your height. They're scenery: they fly straight through, can't be hit and aren't on the radar. Settings are `TRAFFIC` in `js/main.js`.
- **Warnings** (stall, oxygen, gear, landing) stack just above the flight instruments in the bottom-left corner, newest next to the gauges, so the middle of the screen stays clear. The keyboard guide fades while a warning shows. The left side is one column, stacked from the bottom up: keyboard guide, flight details, warnings, instruments. They never overlap: on a short screen the guide steps aside first, then the oldest warnings. The four-forces panel sits beside the instruments.
- **Shadow.** Close to the ground your plane casts a shadow with its real outline: wings, tail and wheels, banking, pitching and folding its gear with the plane. It helps judge the last few metres of a landing, on both maps.
- **Smooth ground.** The land, hills, forests, towns and clouds are drawn relative to the camera. The map is over 1000 km across, and graphics cards keep only about 7 digits, so far from the map's origin positions were rounded to about 6 cm and the ground moved in small jumps instead of gliding.
- **Plane models.** The landing gear legs come straight out of the wing (low-wing planes) or angle out from the bottom of the body (high-wing planes), down to an axle and hub, so nothing floats. Every open end is capped: jet pods have a dark fan face and a nozzle, and the body's tail is closed, so you can't see through any part. Jet exhaust grows with the throttle; above about 85 % it goes to full burn, with a long white-hot core, a flickering outer flame, blue shock diamonds and a glowing nozzle.
- **My spot**: on the Free fly tab (or in flight: press M, the Map button, or "Open the map" in the pause menu) students drop a pin on a map: their house, school or a favourite place. The map (`js/map.js`) has three styles: **Satellite** (photos with street names, needs the Cesium token), **Road** (OpenStreetMap) and **Chart** (the game's own, works with no internet). It has zoom buttons, a scale, buttons for your spot, your plane and the whole flying area, and a search box for addresses, places and airports. Mouse wheel, pinch and the keyboard (arrows, +, −, Enter) work too. If a style can't load, the chart shows through. The spot is saved in that browser only and never sent to the teacher or classmates. In flight it shows as a pink beacon with its distance, and as a pink marker (or edge arrow) on the radar. Classmates still see each other's planes on the radar, so students who don't want to show their street can pick a nearby landmark. Airports and towns are found on the computer itself. An address is sent only when the student presses Search, to the Government of Canada's Geolocator (`geolocator.api.geo.ca`) and, if that finds nothing and the satellite map is on, to Cesium ion's geocoder. Neither gets the student's name.
- **Never lifting off.** A plane that rolls 5 km at speed, or holds takeoff power for 4 minutes, without leaving the ground stops there. A mission ends as "Never took off" with no repair bill; free fly puts the plane back at the start.
- **Airports**: Halifax, Greenwood (14 Wing), Yarmouth, Moncton, Charlottetown, Baddeck, Fredericton, Québec City, Ottawa, Toronto.
- **Airport names** always stay readable: name tags are drawn on top of clouds and land, so clouds stay put when you fly toward an airport.
- **Landing zones**: every airport has a glowing ring on the ground, 2.8 km across from the centre, with a faint fill. Touching down inside it counts as landing at that airport, so on the satellite map students don't need to hit the real runway. The destination's ring is orange and pulses; the others are yellow. From far away a wider band fades in so the zone shows from 10 to 40 km out.
- **Pause menu** (Esc, or P for a quick pause): one black panel in the same sign style as the Departures board. Resume, restart and quit on the left; on the right, the Simple / Pilot switch and on/off switches for each part of the screen (mission info, radar, flight details, forces diagram, on-screen buttons) plus the keyboard guide setting; the keys along the bottom.
- **Two flying styles**, chosen in the pre-flight briefing, in Free fly's flight settings, or with the Simple / Pilot switch in the pause menu (Esc) mid-flight. The choice is remembered on that computer.
  - **Pilot** (the default) works like a real yoke. ↓ pulls back and raises the nose; ↑ pushes forward and lowers it. The yoke is spring-loaded: let go and the wing goes back to its trim angle, so a level plane stays roughly level, and a plane that slows down lowers its nose and picks up speed again, like a real trimmed plane (the trim then slowly re-adjusts for the new speed). Hold ←/→ and the plane keeps rolling, all the way over; let go and it stays at that bank (a shallow bank slowly levels). Loops and rolls work: pull hard enough at speed and the plane goes over the top. Upside down, the wing's lift points at the ground, so the nose falls. Pull too hard and the wing stalls.
  - **Simple** is the older, easier style: ↑ climbs and ↓ descends, the plane holds the climb angle you set, the bank stops at about 49° and it levels itself when you let go.
  - **Every design flies differently, in both styles.** `handlingOf` in `js/physics.js` works the feel out from the build, and the Hangar shows it (Roll rate, 90° turn, Nose response, Throttle response, Glide):
    - *Roll rate*: short, narrow wings, a strong body and more speed roll faster. Long, wide or swept wings, weight and engines out on the wings make it slow to start and stop rolling. Controls go soft near the stall.
    - *90° turn*: more wing area for the weight turns tighter, and so does a stronger body (its g limit drops with long skinny wings and a big fuel load). It sets how far Simple banks and how hard Pilot can pull.
    - *Nose response*: tail size, tail arm, chord, nose length, sweep and body strength. *Steepest climb* in Simple follows thrust compared with weight.
    - *Glide*: long, slender wings glide far; the fighter's short swept wings sink fast with the power off.
    - *Sweep* also makes a plane roll itself level again in Pilot, and *wing angle* sets how nose-high or nose-low it flies.
    - *Throttle response*: pistons answer at once, jets spin up, big fans take about 6 seconds to reach full thrust.
    - Fighters and airliners have flight computers that stop a full pull just short of the stall when there is speed to spare.
    - It is still tuned toward arcade: roll rates and turns (`turnK`) are quicker than real ones. A 90° turn in Simple takes about 4 s in a fighter, 3 to 6 s in a trainer depending on its wings, and about 15 s in an airliner. The view widens as you go faster.
- **Landing takes a full stop**: a gentle touchdown starts the landing roll (throttle goes to idle and the autopilot turns off); students brake with B, and the result is decided only once the plane has stopped. Throttling up and lifting off before that is a touch-and-go, and the flight carries on. A touchdown in the first minute after take-off (wheels brushing the runway) is never counted as a landing. The "Land now" button still lands the plane for you when you are cleared.
- **"Cleared to land" only on a real approach.** The landing prompts ("Lower the landing gear first", "Slow below … to land", "Cleared to land: press L") only show when the plane has been in the air for at least a minute, is within 6 km of the airport and pointed toward it (or already over it), and, in Free fly, is coming down below 600 m above the ground. Around the airport you just took off from, they wait until you have flown at least 8 km away or been up for three minutes. Dipping the nose anywhere else, or right after take-off, no longer suggests landing.
- **Landing it yourself pays.** Every manual landing at the destination earns a landing bonus, on top of the first-finish bonus: $50 for a smooth touchdown (under 1.5 m/s sink), $35 for a firm one (under 3 m/s) and $20 for a hard one. It pays every time, so practising landings is worth it. Pressing L ("Cleared to land") lets the autopilot land with no bonus, and a belly landing pays none.
- **Crash landings still count.** Once a student has been shown "Cleared to land" near the destination, a crash within 6 km of the airport completes the flight (it counts as done and unlocks the next one), but the plane needs repairs, the same bill as any crash (12 % of the plane's cost, at least $25). A crash before that point is still a failed flight. The teacher's flight log records how each flight ended: smooth, firm, hard, crash, belly or autopilot.
- **Where you stop matters**:
  - Runway: a normal landing, graded smooth, firm or hard by sink rate.
  - Grass beside the runway: it counts, but the debrief notes the rougher surface. On the satellite map the game's own runway (strip, markings and lights) is drawn inside the landing circle, on the real ground height, so there is always a runway to aim for. The real runway in the photo may sit at a different angle, so anywhere within 1.8 km of the airport counts as the runway.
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
- **Parts on the left**, in two tabs:
  - Basic: the four forces, airspeed, low and high pressure, thrust, angle of attack, wingspan, ailerons, elevator, rudder
  - Advanced: air density (altitude), weight, wing angle, chord, sweep, nose shape, tail size, landing gear
- **Predict and test** (third tab): 11 challenges. Students pick a prediction first ("the fan doubles the wind speed: what happens to the lift?"), then press *Run the test* and watch the value change on the plane. The right answer is worked out by the same physics, so it always matches what they see. The first try pays $150 for a right prediction and $50 for doing it at all. Afterwards they can write an explanation in their own words, which the teacher sees.
- **Picking a part** flies the camera to it and adds a pink arrow on the plane. Students drag the arrow (or use the slider) and the plane responds: it swings on its stand, the smoke and arrows change, and the panel explains what happened and whether the plane would climb, sink, speed up or slow down. "Give it a bump" shows how the tail steadies the plane.
- **Smoke trails and pressure colours**: each puff of smoke leaves a short trail that keeps the colour it had at each point, so students can see the air turn blue as it speeds over the wing and red as it slows underneath. A checkbox on the view ("smoke trails") switches back to thin streaks; the tunnel does this by itself if a computer can't keep up.
- **Smoke rake and pressure map**: all the smoke comes from a smoke rake (a comb of nozzles) in front of the plane, as in a real smoke tunnel. Students drag the rake, or use the Smoke rake slider at the top of the view, to slide it from past the left wingtip, through the nose, to past the right wingtip; a label says where it is. Picking a part puts the rake in a useful spot first (through the nose for thrust and nose shape, at the tip for wingspan, on the tailplane for the elevator and tail). A see-through coloured slice along the rake shows the pressure: blue for low, red for high. In a stall the churning air over the wing shows white.
- **The flow** is a simple vortex model of the wing and tail (horseshoe vortices), with the fuselage pushing air aside, the propeller's wash and stall turbulence. The forces use the same physics as the flights.
- **From Ground school**: after a student answers a question about flight, a "See it in the wind tunnel" button opens the matching part (101 of the 179 questions have one). A banner shows the question, and "Back to the question" returns to the answered card. To change which part a question opens, edit `TUNNEL_PICK` in js/main.js (question id to part, or `null` for no button).
- **Status words** in big boxes at the bottom of the right-hand panel (under "Give it a bump") say what the plane would do right now, and change as students move the parts: CLIMBING, SINKING or LEVEL; SPEEDING UP, SLOWING DOWN or STEADY SPEED; STALLED; and ROLLING, NOSE UP/DOWN or YAWING when the plane swings on its stand.
- **Force arrows** always show on *The four forces*. On every other part they are hidden for a clearer look at the plane, unless the "force arrows on every part" checkbox under the view is ticked. The choice is remembered.
- **Wings** are shaped like a real airfoil (low-poly): a rounded, teardrop leading edge, thickest about a third of the way back, and a thin trailing edge. The game's planes use the same shape.
- **Mouse look**: drag anywhere to look around and scroll to zoom. The same works in flight: drag the view to swing the camera around your plane, and it drifts back behind after a moment. Double-click resets it.

## Short hops, ghost races and in-flight events

- **Short hops** (flights BF 101 to 107 on the Missions departures board; the long missions are BF 201 to 206): seven 20 to 60 minute flights around the Maritimes between Halifax, Greenwood, Yarmouth, Moncton, Charlottetown and Baddeck. They open in order, shortest first (see Pacing), and the first finish pays $100. The map zooms in on the Maritimes when a hop is picked. The long missions to Toronto are still there, one at a time.
- **Ghost races**: each finished hop saves the flight path. Next time the fastest classmate's ghost (and your own best) flies alongside, see-through, and the top bar shows how far ahead or behind you are. The debrief says whether you beat it. The hop cards show your best time and the class best.
- **In-flight events**: once per flight, something happens part-way: carburettor icing, a stronger headwind, a red alternator light, rough air, or ice on the wings. The game pauses and asks what to do. A good choice pays $40; a poor one costs fuel or a repair bill, with an explanation either way. Teachers see the choices in the data.

## Sound and the first-run guide

- Engine sound (piston or jet), wind that rises with airspeed, and a stall-warning horn, all made in the browser. The speaker button in flight (or **N**) mutes it, and the choice is remembered. It starts quiet on purpose.
- New students get a three-step guide card in the corner: answer 3 questions, change the plane in the Hangar, fly the Valley hop. It never blocks the game and can be skipped.

## Chromebooks and school networks

- Three.js, supabase-js and the fonts are in `lib/`, so the game itself loads only from your own host and the Supabase project. The optional satellite map loads from outside (CesiumJS from jsDelivr, `*.cesium.com`, and Bing's `*.virtualearth.net`), and so do the My spot map's Road style (`tile.openstreetmap.org`) and address search (`geolocator.api.geo.ca`). If those are blocked, flights and the map use the chart. OpenStreetMap's tiles are run by volunteers for light use ([policy](https://operations.osmfoundation.org/policies/tiles/)): a few classes are fine, and `roadTiles: 'https://…/{z}/{x}/{y}.png'` in `js/config.js` switches to another tile service. Keep the credit in the map's corner.
- If the frame rate stays under about 28 fps, the game draws fewer pixels by itself (remembered on that Chromebook), and on the satellite map it suggests the faster chart map. The tunnel also turns off smoke trails on slow computers.
- Laid out for 1366 × 768 screens, including the browser bar.

## Hosting

Any static host works: GitHub Pages, Netlify or Cloudflare Pages. Upload the folder as is. Without a Supabase URL in `js/config.js`, the game saves on each computer only.

## Data for assessment

The teacher's Class tab has **What the class understands**:
- right-first-try by topic, with the average time per answer;
- the trickiest questions, with the most common wrong answer (the misconception to teach);
- students who answer very fast (under 2.5 s), who may be guessing for money;
- predict-and-test results for each wind tunnel challenge, and students' explanations;
- time and use per student: answers, predictions, tunnel parts tried, tunnel minutes, flights, total minutes.

Below it are the older all-students table and a CSV copy button for Sheets. In Supabase the raw data is in `bf_answers` (each attempt with the option picked and the time taken), `bf_flights`, `bf_events` (tab time, tunnel use, predictions, explanations, in-flight choices) and `bf_ghosts`.

To discourage guessing, a wrong answer holds the Next button for 3 seconds (6 seconds after a very fast guess) so the explanation gets read.

## Flying together

- **Classmates and the teacher** in the same class see each other on the radar and as 3D planes with name tags, and in the Class tab. The teacher shows up too, marked "Teacher" (blue tag, blue on the radar).
- **Start spots.** Planes starting at the same airport line up on the runway: three lanes across it, every 200 m back from the middle. Each new plane takes the first spot nobody is sitting on, so a whole class can start together.
- **Collisions (Free fly only).** Fly into a classmate and it's a collision: back to the runway, no charge. A plane closing within 250 m ahead gives a "Traffic ahead" warning. Missions and ghost races fly through each other, so nobody can wreck someone else's paid flight. Planes taxiing slowly on the ground don't bump.
- **Live map status.** Under the radar: "No classmates in the air" means the live link works and nobody else is flying. "Live map not connected (…)" means the browser couldn't reach Supabase Realtime, with the reason. "Not signed in to a class" means the game is running on this computer only.
- **If the live map won't connect:** the Class tab shows "Live map: …" with the last messages from Supabase's live server, and the game retries by itself every few seconds. In Supabase, check **Realtime → Settings**: "Allow public access" must be on, because the game uses public channels named `bf-…` (one per class). Students must be signed in with the class code; the live map is off before sign-in.
- supabase-js in `lib/` is version 2.121.0, which handles the new `sb_publishable_` keys for the live map.

## Testing multiplayer

`tmulti` (in the test scripts used while building) signs two students into the same class on a local copy of the database and replaces Supabase Realtime with a small relay that passes the same presence messages between the two browsers. It signs in two students and the teacher. It checks that each sees the others in the Class tab ("3 pilots online"), that their start spots are 200 m apart, that a mid-air collision sends you back to the runway, on the Free fly airport buttons ("1 flying"), on the radar and as a 3D plane with a name tag. The real Supabase Realtime service itself can only be checked on the live site: open the game on two Chromebooks in the same class and free fly from the same airport.

## Realtime limits

Supabase's free plan allows each player only **5 presence updates every 30 seconds**, and the whole project about **100 Realtime messages a second** and **2 million a month** ([limits](https://supabase.com/docs/guides/realtime/limits)). Going over the first one closes the player's channel. So the game splits the live map in two:

- **Presence** (who is online, which screen, which plane, which flight) is sent only when it changes, at most once every 7 seconds, plus a rough position every 25 seconds while flying.
- **Positions** go out as Broadcast messages, as often as the class size allows. Each flyer's update reaches everyone else, so the game spaces them to keep flyers × listeners under `liveMsgsPerSec` (default 60, set in `js/config.js`). Two players get 4 updates a second; 5 flying with 10 online about 1 a second; a whole class of 25 all flying at once, about every 10 seconds. Planes are dead-reckoned between updates, so they still move smoothly.
- **Monthly quota:** a whole class of 25 flying together uses about 60 messages a second, about 200,000 an hour, so the free plan's 2 million covers roughly 10 class-hours of everyone flying at once each month. Fewer flyers use far less. The Supabase dashboard (Reports → Realtime) shows the month's use.

## Money check (teacher view)

The saved game comes from the student's browser, so someone with developer tools can edit their money. To catch that, the server keeps a **money history**: one line for every dollar earned or charged (each question, landing, bonus, ring course, tunnel test, fuel and repair bill). Click a student's **Earned** amount in the teacher view to read it.

- **⚠ Check** appears when a student has over $50 more than their history adds up to. A box under the table shows the numbers.
- **Jumps:** the server notes any save with over $10,000 more to spend than the one before (the game never pays more than about $5,650 at once). If the history doesn't explain it, it is listed for 60 days, even if the money is changed back.
- **No Wi-Fi:** lines wait on the student's computer and are sent when they are back online, so offline work counts.
- **Before the history:** it begins the next time a student signs in, with the money they have then. That starting amount is compared with an estimate of what their logged answers and flights can have paid (flagged when it is over $750 and 10 % too much). Ring money from before December 23, 2026 was not logged, so it can look unexplained.
- It is only a hint: nothing is blocked and students don't see it. A student who also sends the server made-up lines would not be caught.
- An existing class server needs `supabase/money-flag.sql` run once (Supabase → SQL Editor). New set-ups get it from `schema.sql`.

## Teacher test panel (cheat mode)

For trying the whole game quickly, like the test panel in Blomidon Millworks.

- **Open it:** click the "Build and fly" title at the top left **5 times quickly**. A signed-in teacher gets it straight away. On a student account it asks for the class's **teacher password**, checked on the server (a trial sign-in that is closed at once). The demo never gets it. An offline copy with no class link needs `?cheat` in the address.
- **Locked by default:** `testPanelOpen: false` in `js/config.js`. Once unlocked on a student's computer it stays unlocked until **Lock** in the panel is pressed, the account signs out, or the page is reloaded. Five wrong passwords lock teacher sign-in for that class for 5 minutes. `true` opens the panel to anyone with no password.
- **What it does:** + $1,000 or + $10,000 · 12 more Ground school questions · open every flight · finish the next flight · finish all short hops · finish everything · reset to a brand-new student · force the weather on the next flight (clear, rain, thunderstorms).
- **While flying** (also in the pause menu once unlocked): jump to 8 km from the destination at 600 m, fill the tank, skip to the next checkpoint.
- **It's on the record:** every use is logged as a "test" event, and the account is marked 🧪 in the teacher view and next to its name on every leaderboard, so test runs are easy to spot (and to ignore). The code is in `js/testpanel.js`.

## Look and feel

The game uses an airfield look: black-and-yellow airport-sign tabs, light chart-paper screens, line icons instead of emoji, flight strips for the leaderboards and a split-flap departures board for Missions. The flight screen and the wind tunnel stay dark, like a cockpit, and the Hangar keeps its spinning 3D plane. Headings, numbers and buttons use B612, a typeface designed for aircraft cockpit screens; reading text uses Atkinson Hyperlegible, designed for low-vision readers. Both are in `lib/fonts` under the SIL Open Font License, so nothing loads from a font server.

`preview/style-preview.html` is the static mock-up the look came from.

## Tuning

- Prices, pay rates and repair costs are at the top of `js/main.js`: `START`, `PAY`, `REPAIR`, `MISSION_BONUS` and `HOP_BONUS`. Pacing is `Q_BASE`, `Q_PER_FLIGHT`, `Q_PER_DAY` and `LONG_NEEDS_HOPS`. Hops are in `HOPS`, in-flight events in `FLIGHT_EVENTS`, weather types in `WX_TYPES`, take-off times in `DEPARTS`, storm life and the cloud-deck height in `STORM_LIFE` and `DECK`, and the tunnel challenges in `CHALL` in `js/tunnel.js`.
- Parts are in `js/physics.js`.
- Questions are in `js/questions.js`. The correct answer is always listed first; the game shuffles the choices.
