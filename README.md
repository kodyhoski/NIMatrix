# NIMatrix Web

NIMatrix by DistroSP on a phone: the plugin's own DSP (Source/DSP - the L1402FX board, the 4-node
matrix, safety system, patchbay) compiled to WebAssembly, with a touch UI, 24-bit WAV recording,
and mic/file input into the matrix through each node's EXT IN (the plugin's sidechain path).

## Put it on your phone (GitHub Pages, no command line)
1. On github.com, make a new repository, e.g. `nimatrix-web`.
2. "Add file" > "Upload files", drag in everything in this folder (keep `fonts` as a folder). Commit.
3. Settings > Pages > Source: "Deploy from a branch", branch `main`, folder `/ (root)`. Save.
4. After a minute it's at `https://<your-username>.github.io/nimatrix-web/`.
5. Open it in Safari on the iPhone, Share > "Add to Home Screen". Works offline after the first open.

When you change any file, raise `VERSION` in `sw.js` (nimx-v2 -> nimx-v3) or phones keep the old copy.

## Files
- `nimatrix.wasm` - the plugin DSP, compiled
- `engine.js` - AudioWorklet host for the wasm (input, recording taps, meters)
- `params.js` - parameter table, same IDs/ranges/defaults as the plugin
- `app.js`, `index.html` - UI, presets, recording, input
- `sw.js`, `manifest.webmanifest`, icons - offline + home screen
- `fonts/` - JetBrains Mono (subset) and Audiowide (unmodified), SIL OFL 1.1, licences included

## Differences from the plugin
- Oversampling is selectable (1x/2x/4x/8x, default 4x). The plugin is fixed at 8x.
- Decimation is an 8th-order Butterworth instead of JUCE's half-band IIR.
- No MIDI gate (always Free Run). Input reaches nodes via EXT IN only, as in the plugin.
