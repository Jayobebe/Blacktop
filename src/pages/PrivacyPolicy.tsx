import { useNavigate } from 'react-router-dom';
import { useProfile } from '@/features/profile';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Shield } from 'lucide-react';
import { PageHeader, HeaderButton } from '@/components/PageHeader';
import { tr } from '@/lib/i18n';
import { paymentsAvailable } from '@/lib/platform';

export default function PrivacyPolicy() {
  const navigate = useNavigate();
  const { hasProfile } = useProfile();
  const handleBack = () => navigate(hasProfile ? '/settings' : '/');

  return (
    <div className="min-h-dvh safe-top safe-bottom">
      <div className="px-4 max-w-2xl mx-auto">
        <PageHeader sticky title={tr("Privacy Policy")} onBack={handleBack} backLabel={tr("Go back")} />
      </div>

      <main className="max-w-2xl mx-auto px-4 py-6 space-y-6 text-sm leading-relaxed">
        <p className="text-xs text-muted-foreground">
          {tr("Last updated: October 1, 2026 · Maintained by the Blacktop team.")}
        </p>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("The short version")}</h2>
          <p className="text-muted-foreground">
            {tr("Blacktop is built privacy-first. Your rides, stats, garage, and history live on your device. We do not run analytics, advertising, profiling, or behavioral tracking. We do not sell or share your data.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("What we store on your device")}</h2>
          <ul className="space-y-1.5 text-muted-foreground list-disc pl-5">
            <li>{tr("Your chosen display name")}</li>
            <li>{tr("Your ride history (distance, speed, route, photos)")}</li>
            <li>{tr("Your garage, settings, language and preferences")}</li>
            <li>{tr("Your Track Day tracks, sessions and lap times")}</li>
            <li>{tr("Your emergency contact's name and number, if you add one (used only to open a text from your own phone after a crash)")}</li>
            <li>{tr("Your vehicles' ledger: what you spent, the parts fitted, receipt photos you add")}</li>
            <li>{tr("Your Medical ID, if you fill one in (shown on your own crash screens; sent to riders in your convoy with a rescue call only if you switch that on, over the live link, never stored on our servers; in a backup only if you include it)")}</li>
            <li>{tr("Your Binder: photos of your documents and their details, locked with your alarm pattern and kept on this phone only (never sent to our servers; the details in a backup only if you include them, the photos never)")}</li>
            <li>{tr("Your Manuals: the figures you copy from your handbook (carried by a backup) and the photos you clip to steps (kept on this phone only, never in a backup or sent to our servers)")}</li>
            <li>{tr("Your viewing notes for vehicles you go to look at: what you mark and note (carried by a backup) and the photos you take (kept on this phone only, never in a backup or sent to our servers). A plate you check goes to the register as with your own vehicles' checks")}</li>
            <li>{tr("Your saved places, recent destinations and where the map was last centred")}</li>
            <li>{tr("Offline map areas you download")}</li>
            <li>{tr("Your unlock pattern for the anti-theft alarm and Public Road Privacy, kept only as a one-way hash (the pattern itself is never stored or sent)")}</li>
            <li>{tr("When you accepted the crash detection notice")}</li>
            <li>{tr("A short log of the hard knocks crash detection noticed on your rides (time, force and speed), so you can check it's working")}</li>
          </ul>
          <p className="text-muted-foreground">
            {tr("Back up this phone (Settings → Privacy) puts what's listed above, except offline maps and videos, into a file made on your phone. It goes only where you save it and we never receive it. Anyone who has the file can read what's in it, so keep it somewhere you trust.")}
          </p>
          <p className="text-muted-foreground">
            {tr("If you make a recovery code (Settings → Privacy), it is made on your phone. We keep only a one-way hash of it with your anonymous account, never the code itself, and nothing that says who you are. Entering it on another phone signs that phone in to your account and deletes the account that phone had.")}
          </p>
          <p className="text-muted-foreground">
            {tr("Tap")}{" "}<span className="text-foreground font-medium">{tr("Burn All Data")}</span>{" "}{tr("in Settings at any time to permanently erase everything, on your device and on our servers (see Your rights).")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("What touches our server (temporarily)")}</h2>
          <p className="text-muted-foreground">
            {tr("When you join a convoy, the following ephemeral data is sent to our backend purely so other riders can see you live:")}
          </p>
          <ul className="space-y-1.5 text-muted-foreground list-disc pl-5">
            <li>{tr("An anonymous identifier (no email, no phone, no real name required)")}</li>
            <li>{tr("Your current GPS coordinates and speed, passed live to the convoy's members only and never stored on our server")}</li>
            <li>{tr("Convoy chat messages and shared waypoints")}</li>
          </ul>
          <p className="text-muted-foreground">
            {tr("The moment a ride ends, a server-side trigger erases the convoy's member list, messages and waypoints without human intervention. No per-user history is retained.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Voice communication")}</h2>
          <p className="text-muted-foreground">
            {tr("Convoy voice uses WebRTC and is encrypted end to end (DTLS-SRTP). Phones connect directly when the network allows it. On most mobile data connections a direct link isn't possible, so the encrypted audio is forwarded through a Cloudflare TURN relay, which cannot decrypt or listen to it. Audio is never stored on any server. When the convoy ends, the connection is gone.")}
          </p>
          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("Voice channel recording")}</span>{" "}{tr("is an optional, off-by-default setting that lets you mix convoy voice into your own locally recorded ride overlay video. It doubles as a consent flag: your voice is only ever included in another rider's recording if")}{" "}<span className="text-foreground">{tr("you")}</span>{" "}{tr("have this toggle on. If you have it off, your voice is excluded from everyone else's recordings; if every rider in the convoy has it on, everyone can be heard. Recordings are generated and stored locally on the recording rider's device only, are never uploaded, and are erased by the Burn Button.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Blacktop World (opt-in)")}</h2>
          <p className="text-muted-foreground">
            {tr("Blacktop World is the crew hub of the app — a spinning globe with landmarks for crew convoys, crew leaderboards, crew QR joining, your card collection and the arcade, plus an anonymous glow showing where riders are active. It is")}{' '}
            <span className="text-foreground">{tr("off by default")}</span>{tr(", fully voluntary, and can be toggled on or off at any time in Settings. No features outside of Blacktop World require it.")}
          </p>

          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("What gets shared when you enable it and start a ride:")}</span>{" "}{tr("while you ride, your position rounded to whole degrees of latitude and longitude (about 110 km) and a timestamp are written to our server every two minutes. Only you can read that record. It powers the live rider count and the glow on the globe, with no name or ID. No display name, speed, route history, or device identifier is included.")}
          </p>
          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("When it is removed:")}</span>{" "}{tr("your location record is deleted from our servers the moment you end your ride. If your ride is interrupted (app crash, phone dies, signal lost) the record expires automatically within 10 minutes based on a freshness check — it is never retained beyond your active session. Disabling Blacktop World in Settings stops any further writes immediately.")}
          </p>
          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("Your country:")}</span>{" "}{tr("with Blacktop World on, your phone works out which country it is in and adds one to that country's count on our server, so the globe can glow where riders are. No coordinates are sent, and the count isn't tied to your account, so nobody can look up your country. Your one is taken back when you turn Blacktop World off or burn your account.")}
          </p>
          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("Logbook hand-over:")}</span>{" "}{tr("when you hand a vehicle to another rider, its logbook (vehicle name, photo, service items, keepers and that vehicle's ride summaries, without GPS tracks) is sent straight to their phone over a one-off realtime channel opened by the QR code. It passes through our realtime relay but is never stored on our servers.")}
          </p>
          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("Notifications (opt-in, Settings → Notifications):")}</span>{" "}{tr("if you turn them on, we store this device's push address and keys (issued by your browser's push service, e.g. Google or Apple), which kinds of notification you've switched on and your crew code, linked to your anonymous account. For heavy-weather alerts we also keep your last location rounded to about 11 km (from where your last ride ended, or your phone's location if you've allowed it) and check the forecast there with Open-Meteo. If you switch on")}{' '}
            <span className="text-foreground">{tr("Riders near me who need help")}</span>{tr(", the same rounded location (about 11 km) is kept so a nearby rider's rescue call can reach you. Notifications are encrypted end to end to your phone; the push service only delivers them. A rescue call sends your name and location to whoever you've chosen in Settings → Safety: your convoy, your crew, your Discord, and riders nearby (within the distance you pick) who have opted in to help. With Blacktop World on, your crew-board totals and this week's challenge stats are also published after each ride, so your crew can be told when the board changes. Turning notifications off, or using the Burn Button, deletes the device and its reminders from our server.")}
          </p>
          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("Speedshop survey:")}</span>{" "}{tr("nothing is sold yet. When you answer whether you'd buy an item and what you'd pay, or send a suggestion, we store that answer linked to your anonymous account. Other riders only ever see anonymous totals, and the survey table in the app's demo mode shows those totals and the suggestion text (never who sent them). The Burn Button deletes your answers.")}
          </p>
          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("Track Day (opt-in):")}</span>{" "}{tr("tracks, lap times and session data stay on your device. While Track Day is open, anyone who scans your pairing QR receives your display name, live position, speed, lean, lap and sector times, and pit board messages over a temporary realtime channel keyed by that QR, along with the track you've selected (its name, outline and timing lines). Rider ⇄ crew voice is peer-to-peer, and pit board calls are spoken by your phone's own text-to-speech. Nothing is stored on our servers (unless you opt in to track leaderboards, below), and the link closes when you leave Track Day. The circuit library is a file of public OpenStreetMap circuit data served with the app: searching it happens on your phone and sends nothing.")}
          </p>
          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("Nearby Riders (separate opt-in, Settings → Navigation):")}</span>{" "}{tr("while you ride with it on, your display name, precise position, speed and convoy (if any) are shared live with other riders who have also turned it on and are within a few kilometres. Nothing is stored on our servers: it is sent over a temporary realtime channel and disappears when you stop riding or turn it off. Joining up or merging convoys always needs both sides to accept, and you can block a rider from the prompt.")}
          </p>
          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("Collector cards:")}</span>{" "}{tr("opting in also unlocks the ability to flip your custom vehicle stats card to reveal a shareable QR code. The QR contains your display name, vehicle info, tier, and ride stats — nothing else. Other riders can scan it to add your card to their local")}{' '}
            <span className="text-foreground">{tr("Card collection")}</span>{tr(". Collected cards are stored entirely on the scanning rider's device and are never uploaded anywhere. Stats on a collected card are frozen at the moment of scan and only update if the owner explicitly shares an updated QR and the collector chooses to rescan it. You can delete any card from your collection at any time, and the Burn Button wipes the entire collection instantly.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Card drops & collections")}</h2>
          <p className="text-muted-foreground">
            {tr("Card drops are part of")}{" "}<span className="text-foreground">{tr("Blacktop World")}</span>{" "}{tr("and are only active while you have opted into it in Settings. With Blacktop World off, no drops are listed, planted, collected or synced. When you plant a collector card on the map, the drop is stored on our server so other riders nearby can find and collect it. Unlike convoy data, a drop is")}{" "}<span className="text-foreground">{tr("persistent")}</span>{" "}{tr("— it stays live until you remove it. Each drop contains:")}
          </p>

          <ul className="space-y-1.5 text-muted-foreground list-disc pl-5">
            <li>{tr("Your display name and vehicle info (name, make/model, tier)")}</li>
            <li>{tr("Your ride stats as they were at the moment of the drop")}</li>
            <li>{tr("The GPS coordinates where you planted the card")}</li>
            <li>{tr("Your card photo, if the card has one")}</li>
          </ul>
          <p className="text-muted-foreground">
            {tr("When another rider collects one of your drops, the collection is recorded server-side (with the collector's display name) so you can be credited a badge-point kickback, and so area \"card king\" rankings can be computed. Cards you collect from others are stored on your device only. Deleting a drop (or burning your data) removes your card from the map permanently.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Track records (opt-in)")}</h2>
          <p className="text-muted-foreground">
            {tr("Track leaderboards are off until you turn them on (Settings → Your Blacktop → Track Day). While they're on, when you end a Track Day session on a circuit from the library, your fastest clean lap is sent to our server with its sector times, the circuit layout and direction, your vehicle class (car or bike), your display name, your vehicle's name and your vehicle card. Your name, vehicle and lap time are shown on that layout's public leaderboard, and your card is given as a dog tag to riders who beat your time. When you beat someone, we keep a record of it (both times) so the same time can't be beaten twice, and tell them by notification. No GPS track, position or speed leaves your phone for this, and custom tracks never have a board.")}{" "}{tr("So the lap can be checked, it also carries how many GPS fixes it had and the longest gap between two, never the fixes themselves. A lap far quicker than the rest of its board is kept but shown only to you.")}
          </p>
          <p className="text-muted-foreground">
            {tr("Turning leaderboards off, or using the Burn Button, deletes your times and those records from our server. Dog tags you've already given stay in the vaults of the riders who earned them, on their phones.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Crews & challenges")}</h2>
          <p className="text-muted-foreground">
            {tr("Joining a crew stores your display name alongside the crew's code on our server so crew members can see each other. If you take part in weekly crew challenges, summary ride stats (weekly distance, top speed, number of night rides, longest single ride) are uploaded under your display name to power the crew leaderboard. Opening the crew leaderboard publishes your all-time totals (distance, top speed, max lean, number of rides and arcade high scores) the same way. These persist from week to week. Leaving a crew removes your membership and scores. Badges themselves are banked locally on your device.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Gridlock (multiplayer arcade)")}</h2>
          <p className="text-muted-foreground">
            {tr("When you create or join a Gridlock lobby, your display name and assigned accent colour are stored in the lobby on our server. During a round your GPS position is broadcast at high frequency to the other players so their screens can draw your light trail — this trail data is ephemeral and is never written to the database. Lobby rows are removed when the lobby is closed. Win tallies are stored locally on your device.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Hazard reports")}</h2>
          <p className="text-muted-foreground">
            {tr("When you report a hazard, we store its type, where you reported it, your direction of travel, when it was reported and when it expires. It isn't stored against your account: your phone keeps a secret key that lets only you take it back. A \"Still there?\" answer is kept as a scrambled fingerprint that only stops the same rider answering one report twice. To stop spam we count how many reports and answers an account makes in a day, with no times, and delete the count the next day. The app downloads the reports around where you are and does the checking on your phone. When a report changes, riders viewing that area are sent a rough position (about 100 m) so they refresh. Reports and their answers are deleted a day after they expire, and the Burn Button takes back the reports your phone made.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Map, places and search")}</h2>
          <p className="text-muted-foreground">
            {tr("The places, icons and names on the Blacktop map come from the map tiles themselves, so showing them sends nothing extra. Searching first looks through the map already on your phone; it then sends what you typed, with your approximate area, to our search service, which asks OpenStreetMap's Nominatim and Photon and returns the results. We don't keep your searches. Your recent destinations, saved places and last map position stay on your device.")}
          </p>
          <p className="text-muted-foreground">
            {tr("Speed limits: while you have the live speed on and are riding or have the map open, the phone asks our search service for the roads in the square of about a kilometre and a half you're in (just the square's corners, no account details), which it gets from OpenStreetMap's Overpass. Which road you're on is worked out on your phone; we don't keep the squares asked for.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Crash detection and the alarm")}</h2>
          <p className="text-muted-foreground">
            {tr("Crash detection and the anti-theft alarm read your phone's motion sensors on your phone only; sensor readings are never uploaded. A rescue call is only sent when crash detection decides you've crashed and you don't answer, or when you send one yourself, and it goes only to the people you chose in Settings → Safety. The alarm's siren and warnings are played by your phone and nothing about them leaves it.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Public Road Privacy")}</h2>
          <p className="text-muted-foreground">
            {tr("With Public Road Privacy on (Settings → Privacy), top speed, maximum lean and peak G read \"--\" across the app and are left out of what leaves your phone: shared cards, crew leaderboards and the stats overlay video. They are still recorded on your device, so turning the setting off with your unlock pattern shows them again. Track Day sessions keep their figures.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Stats overlay video")}</h2>
          <p className="text-muted-foreground">
            {tr("During each ride, the app draws your live stats (speed, distance, lean angle) onto a transparent video file generated locally on your device. It does not use your camera, microphone, or any cloud service — it's a file you can later layer over your own action-cam footage in a video editor. It lives in local storage and is erased by the Burn Button along with everything else.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Permissions we ask for")}</h2>
          <ul className="space-y-1.5 text-muted-foreground list-disc pl-5">
            <li><span className="text-foreground">{tr("Location")}</span>{" "}{tr("— required, used only during active rides for tracking and convoy sync")}</li>
            <li><span className="text-foreground">{tr("Microphone")}</span>{" "}{tr("— optional, used only for live voice chat in convoys")}</li>
            <li><span className="text-foreground">{tr("Motion sensors")}</span>{" "}{tr("— optional, for lean angle, G-force, crash detection and the anti-theft alarm")}</li>
            <li><span className="text-foreground">{tr("Photos / Files")}</span>{" "}{tr("— optional, only when you choose to attach a photo to a ride in your history. Photos stay on your device.")}</li>
            <li><span className="text-foreground">{tr("Camera")}</span>{" "}{tr("— optional, used only to scan QR codes for sharing and joining convoys. Images are processed locally on-device and never stored or uploaded.")}</li>
          </ul>
          <p className="text-muted-foreground">
            {tr("We never collect location in the background outside of an active ride.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Anonymous counts")}</h2>
          <p className="text-muted-foreground">
            {tr("To see whether Blacktop is being used, the app adds one to a daily tally on our server when it is opened and when a ride starts or ends, along with the kind of device (browser, installed app, iPhone or Android) and roughly how long ago it was first set up (today, this week, this month or longer). The tally holds numbers only: nothing in it says who you are, where you were or what you rode. Demo mode counts nothing.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Fuel prices")}</h2>
          <p className="text-muted-foreground">
            {tr("Your vehicle's ledger (costs and parts) stays on your phone. When you pause a ride at a fuel or charging station on the map, Blacktop can ask the price there; if you send it, our server gets that station's map id, the fuel type, the price per litre, gallon or kWh, the currency, your country and the date: not your account, your route or your vehicle. Nothing is sent unless you tap Send. Prices are shown to everyone as ranges per station and deleted after 60 days.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Sale packs")}</h2>
          <p className="text-muted-foreground">
            {tr("A sale pack is only made when you publish one from a vehicle's logbook. It holds what you ticked: your photos (redrawn on your phone, so where and when they were taken is left behind), the price and words you wrote, the odometer, how long you've had it, its service history, job records and parts, and, only if you choose, what it cost, document names and dates and the registration plate. Never your name, where you live, your rides, routes or speeds. Anyone with the link can see it; it isn't listed or searchable. It's deleted when you withdraw it, 14 days after you mark it sold, after 90 days unless you renew it, or when you Burn. The server counts how often it's opened and keeps reports buyers send about it (a reason and their note, nothing about them) until the pack goes.")} {tr("Its parts can show how far they've gone, their corners and their track days, as totals, if you leave that ticked.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Follow my ride")}</h2>
          <p className="text-muted-foreground">
            {tr("When you make a Follow my ride link, anyone who has it can open a page showing your name, where you are, where you're heading, when you'll arrive and how far you've gone, while you ride. It never shows your speed. Your phone sends your position to the page through our live connection only while someone has it open, and it isn't stored. The server keeps that the link exists and whether the ride is going, has finished, has a call for help or you've said you're safe, and deletes it when you stop it, 12 hours after the ride ends, 24 hours after you made it if it hasn't ended, or when you Burn. Convoy mates show on it only if they've agreed to in the app; otherwise it only says how many ride with you.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Closed roads and planned routes")}</h2>
          <p className="text-sm text-muted-foreground">
            {tr("For closed roads, the app downloads your country's list and checks it against your route on your phone: our server learns only the country. When you plan a twisty route, points on bendy roads near it go to our server to be tried, and nothing is kept. Your plans, stays, costs and photos stay on your phone; a plan you send is all in the link.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Road ratings")}</h2>
          <p className="text-muted-foreground">
            {tr("Only if you turn on Help rate roads: after a ride, your phone sends our server each corner's square on the map (about 55 m across), its corner report score, how far it turns and how tight it is. Nothing within 800 m of where the ride started or ended is sent, and nothing at all with your peaks private. We add them to that square's running total and keep no account, ride, vehicle, speed, direction or time with it, only the month it was last added to. Because nothing links a rating to you, one already sent can't be taken back out. A square is only shown once it has three ratings, and goes after two years without a new one.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Official vehicle checks")}</h2>
          <p className="text-muted-foreground">
            {tr("Only when you press Check: the number plate (in the US, the VIN) goes through our server to that country's public vehicle register (DVLA and DVSA, RDW, Statens vegvesen, data.gov.il or NHTSA) and nothing else does, not your name or account. Our server doesn't store or log it. The number and the answer stay on your phone, and in a backup if you make one, until you press Forget or remove the vehicle.")}{" "}
            {tr("If notifications are on, our server keeps only when a reminder is due, so it can wake your phone. What it says stays on your phone.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Convoy replays")}</h2>
          <p className="text-muted-foreground">
            {tr("Opt-in: the lobby asks once, and it's in Settings, under Privacy. If you say yes, the phones of others in your convoy who also said yes keep where you rode, so everyone appears in their 3D flyovers. Your speed isn't kept, nor the start or end of your ride if you rode it apart from them. It's kept on their phones, never on our server. Saying no during a ride removes what was kept from that ride; lines already saved with a finished ride stay on those phones.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Passengers")}</h2>
          <p className="text-muted-foreground">
            {tr("If a passenger scans the QR on your phone, or you let them in, your phone sends them a copy of that ride while it's on: its line, distance and times, your vehicle's name and picture from the Garage, and its speeds unless your peaks are private. It goes over the convoy's live channel, which only the convoy's members can join, is kept on the passenger's phone, and isn't stored on our server.")}{' '}
            {tr("With corner memory on and your peaks shared, it also sends which corners ahead you've ridden before, how many times, and whether they went smoothly, for the passenger's cards; those are never saved.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Riding as a guest")}</h2>
          <p className="text-muted-foreground">
            {tr("Someone without Blacktop can join a convoy from its QR without setting up. They get an anonymous ID on our server with the name they give, which the convoy sees, and take part in the ride like any member. Nothing of the ride is kept on their phone or our server: at the end they can save the receipt, and Done deletes the ID, the name and everything Blacktop put on the phone.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Third parties")}</h2>
          <ul className="space-y-1.5 text-muted-foreground list-disc pl-5">
            <li><span className="text-foreground">{tr("Lovable Cloud")}</span>{" "}{tr("— hosts the realtime convoy backend")}</li>
            <li><span className="text-foreground">{tr("OpenStreetMap / Nominatim / Overpass / Photon (komoot)")}</span>{" "}{tr("— location search and the circuit library (© OpenStreetMap contributors, ODbL)")}</li>
            <li><span className="text-foreground">{tr("LocationIQ / Geoapify")}</span>{" "}{tr("— answer some place searches when the OpenStreetMap servers are busy or down; our server sends them the search words and the map area, never your account or anything else about you")}</li>
            <li><span className="text-foreground">{tr("OpenFreeMap, Esri World Imagery, AWS Open Data terrain")}</span>{" "}{tr("— map, satellite and elevation tiles (they see which map areas you load)")}</li>
            <li><span className="text-foreground">{tr("RainViewer / Open-Meteo")}</span>{" "}{tr("— rain radar and route weather, only if you turn those on; and, with Living garage on, the weather over each ride, asked from your phone for the middle of the ride rounded to about 11 km")}</li>
            <li><span className="text-foreground">{tr("Hugging Face, cdnjs, jsDelivr")}</span>{" "}{tr("— the pilot voice download, only if you download it in Settings (they see your IP address). The voice then runs on your phone: nothing it says is sent anywhere.")}</li>
            <li><span className="text-foreground">{tr("Google and Cloudflare STUN")}</span>{" "}{tr("— help two phones find each other for voice chat (they see your IP address)")}</li>
            <li><span className="text-foreground">{tr("Cloudflare TURN")}</span>{" "}{tr("— relays encrypted voice audio when phones can't connect directly (typical on mobile data)")}</li>
            <li><span className="text-foreground">{tr("Discord")}</span>{" "}{tr("— only if you add a webhook; it stays on your phone, which posts to Discord directly")}</li>
            {(!__STORE_BUILD__ && paymentsAvailable()) && <li><span className="text-foreground">{tr("Nimiq Pay")}</span>{" "}{tr("— only if you use Pay Up or Blacktank; payments happen in your own wallet and we never see your keys")}</li>}
          </ul>
        </section>

        {/* Crypto payments are only in the Nimiq Pay mini app (paymentsAvailable). */}
        {(!__STORE_BUILD__ && paymentsAvailable()) && <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Payments — Pay Up & Blacktank")}</h2>
          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("Pay Up")}</span>{" "}{tr("lets you show your own wallet QR or scan someone else's to send NIM or Polygon USDT. Your wallet address is stored only on your device, and all transactions are handled by your own Nimiq Pay wallet — we never see, hold or route your funds or keys.")}
          </p>
          <p className="text-muted-foreground">
            <span className="text-foreground">{tr("Blacktank")}</span>{" "}{tr("is a crew's shared fuel-pot ledger: pledges, withdrawal requests and votes are stored on our backend under your crew code so crew members can see and approve them. It is a pledge record only — no money is ever pooled or held by the app, and approved payouts are settled directly wallet-to-wallet via Nimiq Pay.")}
          </p>
        </section>}

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Your rights")}</h2>
          <p className="text-muted-foreground">
            {tr("Because your data lives on your device, you already control it. You can view it, export it (via screenshots/share), and erase it with the Burn Button. Burning deletes your anonymous account and everything linked to it on our servers (crew membership and scores, card drops, track records, survey answers, notification devices and reminders, card photos), then everything Blacktop kept on your device, including offline maps. Burning the demo account deletes nothing: it just takes you back to your own.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Age requirement")}</h2>
          <p className="text-muted-foreground">
            {tr("Blacktop is intended for users 16 years or older who hold a valid license to operate a motor vehicle in their jurisdiction.")}
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">{tr("Contact")}</h2>
          <p className="text-muted-foreground">
            {tr("For privacy questions or requests, contact the app owner via the support link on blacktoplive.com.")}
          </p>
        </section>

        <div className="pt-4">
          <Button
            variant="outline"
            onClick={() => navigate('/terms')}
            className="w-full h-11 rounded-xl touch-target"
          >
            {tr("View Terms of Service")}
          </Button>
        </div>
      </main>
    </div>
  );
}
