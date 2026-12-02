# Blacktop art bible

How Blacktop looks, moves and sounds, so every screen feels like the same app. Build every new screen against
this; when a screen breaks a rule, the rule wins unless this file is changed first. Agreed with the owner
2026-12-02. The aim is best in class: calm while riding, delightful the rest of the time, never generic.

## 1. Four languages, one app

Blacktop speaks four visual languages. Every screen has one main language and may borrow details from a
second (a pixel photo paperclipped to a paper page), never more.

| Language | For | Feel | Examples |
| --- | --- | --- | --- |
| **Glass** | Riding, the map, anything live | Dark, calm, high contrast, glanceable in gloves | Ride screen, map, lobbies, Console, Home, Settings |
| **Paper** | Anything kept: records of what happened | Real, worn, inked, stamped | Receipts, Logbook, Manuals, Binder, job records, Viewing notes, Sale pack |
| **Pixels** | Anything played or collected | Bright, crisp, one pixel size | SwitchBack, Mecha-Nick, stickers, the Arcade, Garage pictures, Manuals drawings |
| **Instruments** | Anything measured over time | Dials, needles, odometers on the cockpit dark | Stats, the G meter, the speed card, Wrapped, the Console's week ring |

Riding is glass, keeping is paper, playing is pixels, measuring is instruments.

## 2. Colour

**The dark.** Background `hsl(240 6% 4%)`, cards `hsl(240 5% 9%)` frosted, borders `hsl(240 4% 19%)`. Pages never
paint an opaque background: the backdrop (BLACKTOP lettering lit by the lava) shows through everything glass.

**The accent** is the rider's (ten in Settings, Sunset by default) and the second accent (`--lava`) where they
chose one. Roles:
- Main accent: what can be pressed or is selected (primary buttons, chosen tabs, links, focus), text highlights.
- Second accent: icons on Home, the Console and Enterprise cards; the Direct button; "always" states.
- Never two accent fills side by side unless they are a choice between two things (Twisty / Direct).

**Fixed colours, never the accent:**
- Burn orange `hsl(15 85% 52%)`: rescue, the alarm, Burn, steep descents, danger. Nothing else.
- Red `hsl(0 72% 51%)`: errors, closed roads, red speed, things wrong. Amber `hsl(48 100% 50%)`: warnings, amber speed.
- Green `hsl(142 71% 45%)`: done, open, improving.
- Hazard categories, quick-search categories and road classes keep their own fixed colours (`PLACE_COLORS`,
  `HAZARD_CATEGORIES`, the basemap's `ROAD`).

**Paper stocks and inks** (every paper thing uses one of these, never a new one):

| Stock | Paper | Ink | For |
| --- | --- | --- | --- |
| Till roll | `#f4f1e8` | `#1a1614` | Solo ride receipt |
| Convoy blue | `#e2eefc` | dark blue | Convoy ride receipt |
| Trip mint | `#e2f6ea` | dark green | Trip leg, trip receipt |
| Track pink | `#ffe3f0` | `#7a1247` | Track Day receipt |
| Passenger yellow | `#fdf3c4` | dark brown | Passenger ride |
| Magazine white | `#f4f1ea` | `#1a1614`, decals blue `#2a56b8` and yellow `#ffd43b` | Manuals (cover and pages) |
| Workshop manila | `#e9dfc4` | `#2a2117` | Viewing notes, Sale pack, job records (typewritten, Courier Prime) |
| Blue vinyl | the binder's own | white | Binder (cover; sleeves are tinted plastic) |
| Logbook cream | the logbook's own | its own | Logbook |

Stamps are red `#b3261e` (done, sold, overdue) or blue `#1d3a8a` (dates, signatures). Highlighter is yellow
`#f7e27a`, only over a figure the rider must notice (their own value inside a step) or a job coming due; pink `#f4b4ab` for a job overdue.

## 3. Type

- **Inter** for everything glass and instruments. Weights 400, 500, 600 for headings, 700+ only for the stacked
  titles (BLACKTOP / CONSOLE) and the ride screen's speed.
- **Numbers** always with tabular figures (`.font-mono`, which is Inter), thousands separated by the rider's
  locale (`1,850 mi`, never `1850 mi` or `4120.5 mi`), one decimal only where a decimal means something.
- **VT323** for the till receipts' dot-matrix print. Nothing else uses it.
- **Typewriter** (Courier Prime, open licence; system monospace for scripts it lacks) for paper that was typed:
  job records, the sale pack, the classified ad, viewing notes' report.
- **Stamps** are Inter Black in capitals inside a ring or box, rotated 4 to 8 degrees, with a worn edge mask.
- **Casing**: sentence case everywhere ("Ride history", "Start convoy", "Create your convoy"); capitals only for
  small spaced section labels (`TODAY`, `UP NEXT`) and for paper (receipt print, stamps, typed headings).
- **Sizes**: page title 22 px; section label 11 px spaced capitals in muted grey; body 14 to 15 px; small print
  11 px minimum; on the ride screen nothing smaller than 13 px, the speed as large as the space allows.

## 4. Glass: surfaces and controls

- Cards: frosted `bg-card`, 1 px hairline, corners by size (section 6), no drop shadows on the dark except
  overlays. Glows are inside their own edge (inset), 1.5 px lines.
- One header for every page: `PageHeader` (back square, title, optional subtitle, right-hand square buttons).
  Games use it too (Gridlock's centred title and bare arrow go).
- **One segmented control**: the sliding pill (`SlidingPill`) on a dark track, chosen option in the accent with
  dark text, the rest muted. Garage's tabs, the calendar's filters and every other tab row use it.
- **Buttons**: primary = solid accent, one per view; secondary = frosted with accent hairline; destructive =
  burn outline. Disabled buttons are rare: prefer enabled with a message on press. When disabled, the same
  shape at 40 % opacity, never a different grey fill.
- **Chips** (filters, quick searches): rounded 10 px, 36 px tall minimum (48 px hit area), icon left.
- Lists: rows with hairlines between, not a card per row, unless each row is an object you open (a ride).
- Loading: `PixelLoader` only.

## 5. Paper: materials

- **Wear** is placed by seed (the record's id), so the same page always has the same marks: oil thumbprints,
  rings, a dog-eared corner, a torn edge. Wear covers at most 15 % of a page, never text or figures, and is
  off under Thermal mode.
- **Paperclips** only ever grip an edge: a photo's top edge over the page's top or side edge, the shorter wire
  in front. Never in the middle of a page.
- **Pins** for things stuck to a wall (the Garage's corkboard moments); **tape** for receipts stuck in the
  Logbook. One fastener per item.
- **Photos on paper** have a 3 px white border, rotated 2 to 6 degrees either way, a soft contact shadow.
- **Tearing** is along a perforation (a dotted line), with the tear sound.
- **Stamps** press on with a short scale-down and the stamp sound; they never move once landed.
- Paper is always lit, never dimmed for night: it's the one bright thing on a page, so keep paper areas
  small on screens used while riding (the receipt prints over Home, never over the ride screen).

## 6. Shape, space and touch

- Corners by size: 24 px and under `rounded-md`, 32 `rounded-lg`, 36 to 44 `rounded-xl`, 48 and up
  `rounded-2xl`. Buttons are rounded squares, never circles (only things round in themselves are round).
- Spacing steps: 4, 8, 12, 16, 24, 32. Page padding 16 px (12 in landscape). Gaps between cards 12 px.
- Every control 48 px to press (`touch-target`, `glove-hit`, `tall-hit`); anything used riding is 48 px drawn.
- Safe areas only through `--safe-*`. Every screen checked at 320 x 568, 390 x 844, 844 x 390 and 568 x 320.
- **Nothing truncates that the rider needs to read.** A title that doesn't fit wraps to two lines or steps
  down a size; a tile label that doesn't fit drops its icon first. Ellipses are for user content only
  (a ride's own name), never for the app's own labels.

## 7. Pixels

- One pixel size: SwitchBack artwork 4 file pixels to a pixel, cars 132 and bikes 120 pixels across; every
  new pixel drawing (Manuals steps, Ghost Lap, Wrench Time) matches that size on screen.
- Sampled one pixel at a time, never smoothed or averaged; drawn with `image-rendering: pixelated`.
- Palette from the subject's own colours (the art script), near-white kept white, a dark outline round
  the outside.
- Mecha-Nick is always his own picture, never redrawn.
- Pixel art never sits on the ride screen.

## 8. Instruments

- Dials: a 270 degree arc, the track in `muted`, the filled part in the accent, a white needle, the figure in
  the middle in tabular Inter. Peaks hidden read `--` and the needle rests at zero.
- Odometers: cream rollers `#e9e6dc` with dark figures, rolling up once when first seen.
- Every instrument card: label (spaced capitals), the instrument, one turn-over fact in the accent, and a tap
  through to where its figure came from.
- Motion only on first view; nothing loops on an instrument.

## 9. Motion

| Moment | Motion | Time |
| --- | --- | --- |
| Page change | Pixel warp from the tap | 450 ms (slow pace 900 ms) |
| Card in | Fade and 8 px rise | 220 ms, ease-out |
| Sheet / dialog | Slide up, scrim fades | 260 ms |
| Book page turn | Page curls over its spine | 380 ms |
| Stamp | Scale 1.15 to 1, slight shake | 160 ms |
| Tear-out | Tear along the perforation, page flies to its place | 700 ms |
| Receipt print | Existing printer sequence | as built |
| Instrument | Needle sweep / odometer roll, overshoot 4 % | 900 ms |

Easing: `cubic-bezier(0.22, 1, 0.36, 1)` for things arriving, `cubic-bezier(0.64, 0, 0.78, 0)` for leaving.
Everything that moves stops under Thermal mode and reduced motion (the end state shows at once). Nothing moves
on the ride screen except what the ride itself moves (speed, lean, the dial).

## 10. Sound

Everything sounds like a fighter-pilot radio (`radioFx`) except paper, which sounds like paper: page turn,
stamp, tear, typewriter keys (job records type themselves in), paperclip. Same switch as App sounds.

## 11. Icons and drawings

- Lucide line icons, 2 px stroke, 16 / 20 / 24 px. Glass icons in the second accent on Home / Console /
  Enterprise, the accent elsewhere. Never emoji (reactions excepted).
- Map tiles and pins: `mapPins.ts` tiles only.
- Diagrams and drawings that claim a fact (a worn chain, a gradient) are checked against their named source
  before they ship; a drawing that's only decoration says nothing.

## 12. Writing

Plain, warm, short. Whole sentences, sentence case, the rider's units, no "successfully", no exclamation marks
on system copy. A fact names its source where it's not obvious ("Wear limits: DVSA MOT inspection manual").

## 13. Demo mode and Thermal mode

Demo mode looks exactly like a real account (no banners on every page); one line where an action can't run.
Thermal mode is black and white outlines, no motion, no wear, no glows, every language flattened to glass.

## 14. Audit, 2026-12-02

Screens captured with demo data at 390 x 844, 844 x 390 and 320 x 568. First quality pass the same day: every item
fixed and checked again in screenshots except 7 (the Logbook's pages, redrawn with the Garage books) and 18 (Stats,
replaced by the instruments); 17 looked right once the map had loaded. Fixed in shared code, so new screens get it:
the accent `Button` and its 40 % disabled state, `ui/tabs` on the sliding pill, `FeatureOff`, wrapping titles in
`PageHeader` and Settings tiles, `formatDistance` separators and `getSpeedLabel` in lower case.

**Everywhere**
1. Title case and sentence case mixed in titles and buttons: "Crew Leaderboards", "Create Your Convoy", "Enter
   Convoy Code", "Ride History", "Start Ride", "Generate Convoy Code", "Join Convoy" against "Plan a route",
   "Solo Ride". All to sentence case (section 3).
2. Numbers without thousands separators or with stray decimals: crew board "4120.5 mi", Stats "1788 mi",
   History "Max: 142 MPH" (unit in capitals). One number format (section 3).
3. Disabled buttons drawn as a flat grey slab (Join Convoy, Setup's Continue), unlike every other button.
4. Uppercase spaced buttons on the opted-out screens ("OPEN SETTINGS", "BACK") unlike every other button.

**Small phones (320 x 568)**
5. Truncated app labels: page titles ("Blacktop Calen…", "Ride H…"), Settings tiles ("Your Bl…", "Navigat…",
   "Accent …", "Ride M…"), the Logbook's tabs ("HAND-O…"), History's ride names cut while space is free.
6. Home's tuner shows a clipped word at its left edge ("mi").
7. The Logbook's pages are too small to read on a phone in either orientation.

**Landscape**
8. Hit Heavy's gauge is cut off at the bottom.
9. Stats' columns: the badges run beside the totals with the Wrapped buttons squeezed.
10. Petrol Head's tips overlay sits in a narrow column with the start button half off the panel.

**Screens**
11. Garage's tabs (Stats / Maintenance / Checks): chosen tab is a dark fill and the others accent outlines,
    the reverse of every other selector. To the sliding pill.
12. Calendar's filter pills: dots and outlines in several colours with no shared style; a stray "Heat map"
    text chip. One chip style.
13. Gridlock's header: bare arrow and centred title, unlike every other page.
14. Crew challenges in demo mode: a "Not available in demo mode" card over the top of the page.
15. Plan a route and other plain maps: MapLibre's own credit opens as a white bubble ("Data from") over the
    map. Dark and collapsed like the main map's.
16. Console's riding weather card shows an empty grey block while it loads; it should show the PixelLoader
    or nothing.
17. Map: the top chips, toolbar and zoom buttons crowd each other at 390 x 844; the "+4" chip and the toolbar
    meet the search bar with no gap.
18. Stats (to be replaced by the instruments): nine identical tiles, badges cut at the bottom.
19. Speedshop and Blacktop World opted-out pages: a lone line of text on an empty screen; give them the
    feature's own picture and a clear Turn on button.
20. Setup: the progress dashes are low contrast; the chosen state of a vehicle row is a faint radio circle.
