# Accordion Lab 🪗 + Ukulele 🎶

A mobile-first web app for a multimodal-interaction class. It simulates an accordion on a phone:

- **Touch = pitch.** Hold scale keys or chord buttons with your thumbs (multi-touch, slide between keys).
- **Motion = bellows.** Push, pull or swing the phone. Accelerometer and gyroscope intensity, measured against a calibrated rest pose, drives the air pressure: move harder for louder, brighter sound, hold still and it fades out.
- **Sound = Web Audio synthesis.** Detuned reed oscillators, a resonant low-pass filter, vibrato, chorus and air noise. No audio files and no runtime dependencies, so it works offline.

**Live demo:** https://admamrdn.github.io/accordion-lab/ (open on your phone)

**Ukulele mode:** the same app also plays a **ukulele**. Use the **Accordion | Ukulele** switch at the bottom of the screen, or open https://admamrdn.github.io/accordion-lab/#ukulele to start straight on the ukulele. See [Ukulele mode](#ukulele-mode) below.

There is a full desktop fallback (bellows simulator, keyboard shortcuts and Free-play mode), so you can test on a laptop before class.

---

## Quick start

```bash
npm install
npm run dev          # HTTPS dev server on your LAN (self-signed cert)
```

Vite prints two URLs:

```
➜  Local:   https://localhost:5173/
➜  Network: https://192.168.1.23:5173/   ← open this on the phone
```

| Command | What it does |
|---|---|
| `npm run dev` | HTTPS + LAN (`@vitejs/plugin-basic-ssl`). Use this for phone sensor testing. |
| `npm run dev:http` | Plain HTTP on `localhost`, for quick desktop work. Sensors aren't needed and `localhost` counts as a secure context. |
| `npm run build` | Static build in `dist/`, with relative paths so it can be hosted anywhere (GitHub Pages, Netlify…). |
| `npm run preview` | Serves the build over HTTPS on the LAN (port 4173). |

## Testing on a phone

Motion sensors are only exposed on **secure origins** (HTTPS or `localhost`), and on iOS they also need an explicit permission tap.

### Option A: same Wi-Fi, self-signed HTTPS (simplest)
1. Run `npm run dev`, with the laptop and phone on the same network. University Wi-Fi often blocks device-to-device traffic; a phone hotspot works well.
2. Open the **Network** URL on the phone.
3. Accept the certificate warning:
   - **iOS Safari:** *Show Details › visit this website › Visit Website*.
   - **Android Chrome:** *Advanced › Proceed to … (unsafe)*.
4. Tap **Start**. On iOS, tap **Allow** in the motion-access prompt.

### Option B: tunnel with a real certificate (no warnings, works across networks)
Run `npm run dev:http`, then in a second terminal use any one of:

```bash
npx cloudflared tunnel --url http://localhost:5173
```

```bash
ngrok http 5173
```

```bash
npx localtunnel --port 5173
```

Open the `https://…` URL the tool prints. Vite may reject the tunnel's hostname; if so, add `server: { allowedHosts: true }` to `vite.config.js`.

### Option C: static hosting
Run `npm run build` and upload `dist/` to any HTTPS static host, such as GitHub Pages or Netlify Drop.

### Platform notes
- **iOS:** permission must come from a direct tap, which the Start button handles. If you tapped *Deny*, close the tab and reopen the page. If iOS remembered the choice, clear it in *Settings › Apps › Safari › Advanced › Website Data*. iOS 17+ honours `navigator.audioSession = 'playback'`, so the ring/silent switch no longer mutes the app; on older iOS, turn the silent switch off. `navigator.vibrate` isn't supported, so haptics are silently skipped.
- **Android Chrome:** sensors usually work with no prompt. If not, check *Site settings › Motion sensors*. Haptics work.
- **Desktop:** the sensor chip shows *No data* or *Blocked*, and the **Bellows simulator** appears automatically.

## How to play / demo flow

1. Tap **Start**. This unlocks audio and requests motion permission in a single gesture.
2. Hold the phone in your starting "accordion" grip and tap **Calibrate** (or the *Uncalibrated* chip). A 3-2-1 countdown gives you time to settle, then about 1.2 s of samples are averaged into the baseline `restAccel` vector and pitch/roll. If you moved too much (jitter above 0.8 m/s²), calibration is rejected and you can **Try again**. Re-calibrate any time with one tap.
3. Pick a key with the gold **key button** in the top bar: all 12 keys, including sharps and flats, with Major, Minor, Harmonic minor, Major/Minor pentatonic, Blues and **Chromatic** (all 12 notes, for songs that leave the scale).
4. Pick **Notes** (scale keys) or **Chords**. By default Chords shows the key's chords (in C major: C, G, F, Am, Dm, Em, G7; in A minor: Am, E, Dm, F, C, G, E7) plus a **Drone** toggle.
5. In **Motion bellows** mode, hold a key and move the phone. Nothing sounds until motion crosses the threshold. Sound swells with intensity and decays smoothly when you stop.
6. **Free-play** mode skips motion gating: held keys sound at a constant level. Use it for desktop checks or as a control condition in a study.

### Octave shift

The **− Oct +** control next to the mode switches moves every key and chord down or up by an octave, from −2 to +2. On a laptop, use the ↓ / ↑ arrow keys. Chord bass notes go down at most one octave, so they don't turn into rumble.

### Custom chord buttons (for your song)

Tap **✎ Edit chords** (the last tile in Chords mode) to choose exactly which buttons appear, up to 12:

- **Type your song's chords**, for example `C G Am F`, and tap **Set**. It understands sharps and flats (`F#m`, `Bb7`, `C♯m`), and these chord types: `m`, `7`, `m7`, `maj7`, `dim`, `sus2`, `sus4`, `aug`, plus slash chords like `C/G`.
- **Or add one at a time:** pick a root note and a chord type, then tap **Add**.
- **‹** moves a chord left and **×** removes it. **Key's chords** switches back to the automatic set.

### Custom note buttons

Tap **✎ Edit notes** (the last tile in Notes mode) to choose which notes appear, up to 18:

- **Type your song's notes**, for example `G4 D5 A4` or `G#4 D#5 A#4`, and tap **Set**. Without a number, a note goes in octave 4 (from middle C).
- **Or add one at a time:** pick any of the 12 notes and an octave, then tap **Add**.
- **All notes + sharps** fills in every note from C4 to F5. **Scale's notes** switches back to the automatic set.

Your chord set, note set and key are saved on the device, so they're still there next time.

### Keyboard shortcuts (desktop)

| Key | Action |
|---|---|
| `Q W E R T Y U I O P [ ]`, then `A S D F …` | Scale keys (Notes mode) |
| `1`–`9`, `0`, `-`, `=` | Chord buttons (Chords mode) |
| `Z` | Drone toggle |
| `↓` / `↑` | Octave down / up |
| `Space` (hold) | Accordion: pump the bellows (simulator) |
| `Space` / `Shift`+`Space` | Ukulele: strum down / up |
| `N` / `B` | Switch Notes ↔ Chords / Motion ↔ Free-play |
| `C` | Calibrate |
| `M` | Mute |

You can also drag back and forth on the simulator's **drag pad** (drag speed sets intensity) or set its **Bellows intensity** slider to a fixed level.

## Ukulele mode

Hold a chord (or notes) with one hand and **move the phone down with the other, like a strumming hand**:

- **Moving down** gives a **down-strum**: from the top string (G, nearest your face) down to the bottom string (A).
- **Moving back up is silent by default** (*Strum on: Down only*), which is the most reliable. Set **Strum on → Down and up** in Settings for real down-up strumming; then moving up gives an **up-strum** from the bottom string (A) up to the top string (G).
- **Strum harder** to play louder and tighter; a gentle strum spreads the strings out more.

Chord buttons show their ukulele **fret shape** (strings G C E A), for example C `0 0 0 3`, G `0 2 3 2`, Am `2 0 0 0`, F `2 0 1 0`. Shapes are worked out automatically, so your custom chords (Edit chords) and every key work too. In **Notes** mode the held notes are strummed instead. **Tap strum** mode (the ukulele's version of Free-play) strums once per key press, with no motion needed. Releasing a chord button mutes the strings, unless you turn off **Mute when you let go** in Settings.

**How direction is detected:** the app takes the phone's gravity-free acceleration along the live gravity direction (vertical, whatever angle you hold it at, even while your wrist tilts) and integrates it into a vertical velocity. Velocity is held through a stroke and reset once the phone is still, so it doesn't swing back after a stroke stops. A strum fires when that speed crosses the **strum threshold**, and the sign gives the direction. Velocity is used rather than raw acceleration because one stroke has acceleration pulses both ways (start and stop), but its velocity only points one way.

One stroke makes one strum: after a strum, the detector re-arms only once the phone has been nearly still for 80 ms, or on a clear stroke in the other direction (continuous strumming). A hand bounce at the end of a stroke doesn't count. If your phone reports the opposite direction, turn on **Swap up / down**.

| Setting (Settings › Ukulele strum tuning) | Default | What it does |
|---|---|---|
| **Strum on** | Down only | *Down only*: only down-strums sound. *Down and up*: both directions strum. |
| **Strum threshold** | 0.30 m/s | How fast the phone must move to strum. Raise it if it strums by itself; lower it if gentle strums are missed. |
| **Strum loudness sensitivity** | 1.0× | How quickly strums get louder as you strum harder. |
| **Minimum time between strums** | 90 ms | Stops one stroke from strumming twice (at least 160 ms in Down only). |
| **Strum spread** | 14 ms | Delay between strings in a gentle strum (0 = all at once). |
| **Ring time** | 1.0× | How long the strings ring. |

On a laptop, swipe the **strum simulator** pad down or up, tap **▼ Strum down** / **▲ Strum up**, or press **Space** (down) / **Shift+Space** (up). Calibrate the same way as the accordion, holding the phone in your strumming hand.

## Shaker (percussion)

Pick **Shaker** in the instrument switch (or open `…/accordion-lab/#shaker`). Made for playing the percussion part alongside a ukulele, e.g. on another phone.

- **Shake the phone:** every sharp **stop or turn** is a hit, just like the beads of a real shaker hitting the end of the shell. Shaking back and forth gives two hits per shake. Shake harder to play louder.
- **Tap the big pad** to play a hit by hand (also works in **Tap only** mode, which ignores motion).
- **Four sounds:** Shaker, Egg shaker, Maracas, Tambourine. Choose with the buttons under the pad.
- A soft **bead swish** plays while the phone moves (Settings → *Bead swish*, 0 to turn it off).
- Desktop: press <kbd>Space</kbd> for a hit (<kbd>Shift</kbd>+<kbd>Space</kbd> for a softer one), or scrub the simulator pad back and forth.

How it detects hits: it watches the phone's gravity-free acceleration. When it rises above the **shake threshold** it waits for the peak (the hardest point of the stop, at most 45 ms) and plays one hit there, with loudness from the peak size. The next hit is allowed once the acceleration falls well below that peak (between two stops).

| Setting | Default | What it does |
|---|---|---|
| **Shake threshold** | 6 m/s² | How sharp a stop must be. Raise it if it plays when you only move the phone. |
| **Hit loudness sensitivity** | 1× | How quickly hits get louder as you shake harder. |
| **Minimum time between hits** | 70 ms | Stops one stop from playing twice. |
| **Bead swish while moving** | 15% | Rolling-beads sound between hits, only while the phone really moves. 0 = only the hits. |

Tip for *Riptide*: steady 8th notes on the shaker (shake back and forth once per beat, a hit at each end) sits well under the ukulele strumming.

## Strum Camera (laptop webcam strumming)

Strum in the air in front of a laptop webcam while the phone holds the chords and plays the sound.

1. On the laptop open **https://admamrdn.github.io/accordion-lab/camera.html** (also linked from the app's start screen and the Cam dialog) and click **Start camera**. Allow the camera.
2. On the phone, **scan the QR code** shown on the laptop. It opens the ukulele already paired. Or open the app, choose **Ukulele**, tap **Cam** and type the 5-letter code.
3. Tap **Start** on the phone, hold a chord, and strum in front of the camera.

- The laptop shows your hand skeleton, a trail, every strum (▼ down / ▲ up), and your strums per minute. The chord you hold on the phone is shown too.
- **Strum on** (laptop settings): *Down and up* (default) or *Down only*.
- **Strumming hand**: *Auto* follows the hand that moves most; pick Left / Right if the phone hand is in view.
- **Sound plays on**: Phone (default), this laptop, or both. With no phone paired, the laptop plays a C chord so you can test on its own.

How it works:
- Hand tracking: MediaPipe Hand Landmarker runs **in the browser** (the video never leaves the laptop). The runtime and model are hosted with the site.
- The palm centre's vertical speed (screen heights per second) goes through the **same strum detector as the phone sensors** (threshold, one stroke = one strum, minimum gap).
- Phone ↔ laptop: a direct WebRTC data channel. PeerJS's free public server is only used to introduce the two devices with the code. Both devices need internet.
- Webcams run at ~30 fps, so the camera adds about 30–60 ms delay compared to the phone's own sensors.

## Tuning the motion response

Open **Debug telemetry** at the bottom of the screen (or in the sidebar on desktop). The plot shows **intensity** (blue), the **threshold** (amber dashed line) and the resulting **gain** (red). The list below it shows raw vs. calibrated values, event rate, rotation, pitch/roll relative to calibration, active notes and output level.

All settings are in **Settings** and are saved to `localStorage`. Defaults live in `src/settings.js`.

| Setting | Default | What it does / when to change it |
|---|---|---|
| **Movement threshold** | 0.60 m/s² | Smoothed motion below this counts as "still" and produces no air. **Raise it** if the phone sounds while resting or with hand tremor (watch where blue sits at rest and put amber just above it). **Lower it** if gentle bellows motions don't register. |
| **Acceleration sensitivity** | 1.0× | Slope above the threshold. At 1×, full volume is reached at threshold + 5 m/s². **Raise it** for small, subtle motions. **Lower it** if everything is instantly at full volume. |
| **Smoothing (low-pass)** | 0.60 | One-pole EMA coefficient. Higher values are steadier but add lag. |
| **Moving-average window** | 5 samples | Removes single-sample spikes, about 80 ms at 60 Hz. |
| **Air attack** | 40 ms | How fast the sound swells when motion starts. |
| **Fade-out time (air release)** | 200 ms | How long the sound takes to die away after you stop moving ("air stopping"). **Lower it for a faster fade**: about 100 ms is snappy, about 800 ms is lush. Smoothing and the moving-average window also add a little lag before the fade starts, so lower them too if it still feels slow. |
| **Rotation / swing weight** | 0.30 | Adds gyroscope rotation (×1 per 100 °/s) to the signal. Raise it if your players swing or rotate rather than translate. |
| **Acceleration source** | Calibrated | *Calibrated* subtracts the captured `restAccel` from `accelerationIncludingGravity`. *Linear* uses the browser's own gravity-free `acceleration`, if the device provides it. |
| **Follow baseline drift** | on, 3 s | Slowly re-centres the calibrated baseline, so holding a new angle goes silent instead of droning forever. Turn it off to make sustained tilt away from the calibrated pose keep the bellows "open". |

**Suggested tuning routine (2 minutes):**
1. Calibrate, then hold the phone in playing position. Note the resting intensity, which is often 0.05–0.3 m/s².
2. Set the **threshold** a little above your resting level.
3. Do a gentle bellows stroke and a hard one. Adjust **sensitivity** until gentle gives about 30–50 % air and hard gives about 100 %.
4. Set **Fade-out time** to taste: about 0.1 s feels percussive, about 0.8 s feels lush and legato.

## Project structure

New in this version: `camera.html` + `src/camera/` (Strum Camera page, MediaPipe hand tracker), `src/link/Link.js` (phone ↔ laptop pairing), `src/audio/ShakerEngine.js` + `src/motion/Shake.js` (shaker), `scripts/prepare-assets.mjs` (copies the hand-tracking runtime and model into `public/mediapipe/` after `npm install`).


```
index.html                 App shell (top bar, modes, meter, simulator, keys, overlays)
vite.config.js             HTTPS dev server (basic-ssl), LAN exposure, `--mode http` escape hatch
src/
  main.js                  Wiring: UI ⇄ motion ⇄ bellows ⇄ audio, main rAF loop, calibration flow, shortcuts
  settings.js              Defaults + localStorage persistence for every tunable
  styles.css               Mobile-first styles; sidebar layout ≥ 900 px; landscape tweaks
  audio/
    AccordionEngine.js     Web Audio synth: reed registers, ref-counted voices, expression mapping
    UkuleleEngine.js       Karplus–Strong plucked strings, body resonance, per-string muting
    ukulele.js             G C E A tuning + automatic chord-shape finder
    music.js               Note names/spelling, 12 keys, scales, chord types, key chords, chord-name parser
  motion/
    MotionController.js    Permissions (iOS requestPermission), sensor events, calibration, intensity
    Bellows.js             Threshold/sensitivity mapping + attack/release envelope → 0..1 pressure
    Strum.js               Vertical-velocity strum detector (direction + hysteresis)
    filters.js             Moving average, one-pole low-pass, vector helpers
  ui/
    Keyboard.js            Multi-touch key grid (Pointer Events, per-finger tracking, sliding)
    ChordEditor.js         Custom chord buttons: type a progression or add root + type
    NoteEditor.js          Custom note buttons: type note names or add note + octave
    KeyPicker.js           Key (12 roots) + scale picker
    SettingsPanel.js       Schema-driven settings sheet
    Telemetry.js           Debug drawer: values + scrolling plot
    haptics.js             navigator.vibrate wrapper
```

### Signal chain

```
Motion:  accelerationIncludingGravity ─ restAccel (calibrated, drift-tracked) ─► |Δ|
         + rotationWeight·|rotationRate|/100 ─► moving average ─► low-pass ─► intensity (m/s²)
Bellows: clamp((intensity − threshold)·sensitivity / 5) ─► attack/release envelope ─► air 0..1
Audio:   reed oscillators (detuned saw/square/triangle + 5.3 Hz vibrato) ─► bellows gain (air^1.5)
         ─► soft saturation ─► nasal peaking EQ ─► resonant low-pass (cutoff rises with air)
         ─► chorus ─► master volume / mute ─► compressor ─► speakers
```

Until you calibrate, an automatic gravity estimate (0.5 s low-pass) is used as the baseline, so the app still responds before calibration.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Chip says **Needs HTTPS** | You opened `http://<ip>`. Use `npm run dev` and the `https://` URL, or a tunnel. |
| Chip says **Blocked** | Permission denied. See the platform notes above, then tap the chip to retry. |
| Chip says **No data** | Desktop browser, or sensors disabled. Use the simulator. |
| No sound on iPhone | Turn the silent switch off (iOS < 17), turn the volume up, and make sure you tapped **Start**. |
| Sound while resting | Raise the threshold, re-calibrate, or keep drift-follow on. |
| Calibration keeps failing | Brace your elbows against your body. The jitter limit is set by `CALIB_MAX_STD` in `MotionController.js`. |

Open the browser console and use `window.accordionLab` to inspect `engine`, `motion`, `bellows` and `settings` live.

