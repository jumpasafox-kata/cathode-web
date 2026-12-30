# Cathode 1.8.4 — web page and browser demo

Landing page and in-browser demo for Cathode, a dual-trace audio oscilloscope and vector generator for AU, VST3 and CLAP hosts with a standalone app.

Live at **<https://cathode-web.vercel.app>**, deployed from `main` by Vercel.

The page carries the product copy: hero, desktop themes, the 19 generators and 4 scopes, features, compatibility, requirements, the 1.8.4 changelog and the FAQ.

## The browser demo

A playable slice of the 1999 desktop: Oscilloscope V2 and six generator engines (Vector Generator, Chord Generator, Blubb, Butterfly, Starfield and Sincos Demo), ported to JavaScript and run in an `AudioWorklet`. All sound is made in the browser; nothing is uploaded.

- Six presets: Lissajous 3:2, Butterfly, Blubb, Starfield, Sincos Demo and Chord Maj7.
- The scope has draw modes (Line Strip, Lines, Points), three window lengths, X/Y gain, line and point size, bloom, hue, saturation, auto colour and freeze.
- Windows can be dragged, zoomed and minimised; the desktop has folders, a taskbar, a Hello start menu, Help and About.
- On narrow screens the desktop holds a readable size and pans sideways.

The full plug-in has the other 13 generators, the other 3 scopes, MIDI handling, tuning and project saving.

## Run locally

```sh
python3 -m http.server 8123 --directory public
```

Then open <http://127.0.0.1:8123/>. Use headphones or speakers at a comfortable level.

## Layout

- `public/` — the static page: `index.html`, `assets/site.css`, `assets/demo.js`, `assets/worklet.js`, icons, cover art, fonts and third-party licences.
- `vercel.json` — Vercel config. The static output comes from `public/`.
- `worker.js` — Cloudflare Worker entry for the Freebuff Sites manifest in the parent project; not used on Vercel.

## Status

Cathode 1.8.4 is a pre-release. The page has no purchase link; the store listing is not live yet.

## Credits and licences

Built with JUCE and clap-juce-extensions. Icons include NineIcons Redux (MIT) and Red Star OS 3.0 folder artwork. The scope readout font is VT323 (SIL Open Font License 1.1). Licence texts are in `public/assets/licenses/`.

© 2026 Rose Audio.
