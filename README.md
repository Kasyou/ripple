# Ripple

**A small wave tank.** Drop stones, stir the water, draw reflective walls and place oscillating sources. Watch ripples interfere, diffract and reflect.

[**Open Ripple →**](https://kasyou.github.io/ripple/) &nbsp;·&nbsp; [Report an issue](https://github.com/Kasyou/ripple/issues)

![Ripple, a wave tank showing a double-slit interference pattern](preview.png)

## The idea

Five experiments are built in, each one an arrangement of walls and sources on the same open water:

- **Still water** — no walls, no sources. Just a tank and your pointer.
- **Double slit** — one point source drives waves through two narrow gaps. The two sets of ripples overlap into bright and calm lanes.
- **Breakwater** — a thick sea wall with one opening. Waves squeeze through the gap and fan out behind it.
- **Beacon** — a source at the focus of a parabolic mirror. Its reflection returns as a broad front that overlaps the direct ripples.
- **Rain** — random drops, each handing its rings to the next.

You can also build your own tank on **Still water**: paint barriers, place up to six sources and drop as many stones as you like.

## How to use it

| Tool | Key | What it does |
| --- | --- | --- |
| **Drop** | `1` | Click to drop a stone; drag to trail smaller drops. |
| **Stir** | `2` | Drag across the water to push it around. |
| **Wall** | `3` | Drag to paint a reflective barrier. |
| **Erase** | `4` | Drag over barriers to remove them. |
| **Source** | `5` | Click open water to place an oscillating source. Click its glowing dot to remove it. |

Other controls:

- **Pause / Resume** (`Space`) freezes the physics while keeping the tank visible.
- **Clear water** (`C`) removes every ripple but leaves walls and sources where they are.
- **Save frame** downloads the tank as a 1600 × 1000 PNG.
- **Wave speed**, **Damping** and **Drop size** reshape the medium. Wave speed runs from 0.50× to 1.20× the stable base rate. Damping at 0 is almost lossless; at 100 rings die within a second.
- **Water colour** — Tide, Lagoon, Ink or Ember.
- **Frequency** sets every source's oscillation from 1.0 to 7.0 Hz.

Selecting an experiment resumes the tank if it was paused.

## Under the hood

- The surface is a 256 × 160 grid of heights governed by the 2D wave equation:

  `h′ = (2h − h_prev + k·(h_left + h_right + h_up + h_down − 4h)) · damping`

  where `k = 0.32 · speed²` stays safely below the 0.5 stability limit at the maximum speed.
- The step runs on a fixed 60 Hz accumulator, decoupled from display refresh. It is capped at three sub-steps per frame so a slow tab never spirals.
- Walls and tank edges behave like rigid boundaries: a neighbouring wall cell is treated as a mirror of the current cell, so the surface slope at a barrier is zero. A painted wall zeroes the field inside it.
- Sources gently pull a small Gaussian patch of the surface toward a sine wave at the chosen frequency. Once placed, every source drives the same frequency; the pattern changes as you move them.
- Drops and stirring are Gaussian dents in the surface. Dragging interpolates along the pointer path so fast strokes stay continuous.
- Rendering reads the height and its gradient at every cell. The height selects a colour between a trough, base and crest tint; the gradient drives top-left lambert shading and a specular glint. The result is drawn at 256 × 160 and upscaled with high-quality smoothing onto a 1600 × 1000 canvas, with sources and the tool cursor drawn on top.
- No dependencies, no fonts to download, no network calls.

## Run it locally

```bash
python -m http.server 4179
```

Open <http://localhost:4179>. Opening `index.html` directly also works.

## Project layout

```
ripple/
├── index.html      # tank, panel and controls
├── styles.css      # deep-sea lab, cyan accent
├── app.js          # wave solver, presets, tools, renderer
├── favicon.svg
├── preview.png
└── LICENSE
```

## License

MIT — see [LICENSE](LICENSE). Make some waves.
