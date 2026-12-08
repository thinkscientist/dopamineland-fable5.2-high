# Dopamine Land

An interactive three.js feast for the senses. Scroll through six zones; touch everything.

| Zone | What to do |
| --- | --- |
| **Hello** | Hover the inflatable title letters — they squish and sing. Click one for confetti. |
| **Pop** | Sweep the cursor through 400 gumballs. Combos climb the scale. Click for a chain reaction. |
| **Squish** | Stroke the jelly (it dents and purrs), then slap it. |
| **Whoosh** | Steer the neon tunnel with the cursor. Click to fire a shockwave. |
| **Yum** | Grab the donut and fling it like a prize wheel. |
| **More** | Push the button. Then push it again. Click the sky for fireworks. |

Everything you do feeds the dopamine meter; level-ups rain confetti.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`.

## How it's put together

- `src/main.js` — renderer, post-processing (bloom, chromatic fringe, vignette), scroll-driven camera, the frame loop
- `src/zones/` — one file per zone, each exposing `update()` and `click()`
- `src/fx.js` — baked studio lighting, the mesh-gradient sky, pooled sparks and confetti
- `src/audio.js` — the soundtrack and every sound effect, synthesised live with WebAudio (no audio files). Everything is in E♭ pentatonic so whatever you poke stays in tune
- `src/hud.js` — gate, captions, meter, toasts, cursor

Respects `prefers-reduced-motion` (less shake, flash and camera roll) and scales resolution down automatically on slower GPUs.
