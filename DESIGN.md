# DESIGN: fund-doc-extraction UI

Direction: Warm Copper. Copper on umber ink, like an instrument with brass fittings. Shape intensity: Balanced.
The tokens in `src/ui/styles/tokens.css` are the source of truth. This file mirrors them. `tests/designTokens.test.ts` fails when they differ.

## Rules

1. `accent` marks running, focus and selection. `hi` and `beam` mark evidence only.
2. `ok` marks done. `review` (violet) marks a step or item that waits for a person. `bad` (rose) marks wrong values, failures and quarantine. State uses color, a word and an icon.
3. The PDF page stays cream paper in both modes (`paper`, `paper-ink`).
4. Text sizes use `rem`. Data labels are 0.6875rem (11 px) or larger.
5. Every text pair holds 4.5:1. Every control border, focus ring and graph edge holds 3:1. `tests/designTokens.test.ts` measures both modes.
6. Every screen works at 1440, 1024, 768 and 390 px. The page never scrolls sideways. A graph or table scrolls inside its own box.
7. On a touch screen every control has a 44 by 44 px hit area.
8. Motion respects `prefers-reduced-motion`. The top bar has a "Pause motion" button for loops longer than five seconds (WCAG 2.2.2).
9. Copy lives in `src/ui/copy.ts`. Components hold no screen text.
10. Show one thinking orb at a time: the running step of the selected document.

## Shapes

1. One component draws every non-rectangular container: `Shape` in `src/ui/kit/Shape.tsx`. Screens never write `clip-path`.
2. `src/ui/styles/shape.css` draws two pseudo-element layers. `::before` is the stroke (`--stroke`). `::after` is the fill (`--fill`), inset by the stroke width `--bw`. Both use the same `clip-path` polygon (`--clip-o`, `--clip-i`).
3. The inner cut is the outer cut minus 0.586 times `--bw`. A tab shape also moves its slant in by 1.48 times `--bw`. This keeps the stroke an even width on diagonals and joins the tab to the top border.
4. Kinds: `cut` (one corner pair), `cut4` (octagon node), `tab` (panel with slanted title tab), `mix` (large octagon tile).
5. Layers inside a shape reuse `--clip-i` and `inset: var(--bw)`. The tile spotlight cannot spill out of the shape.
6. Focus: `.focusable:focus-visible` sets `--stroke` to `--focus` and `--bw` to 3 px. The outline is off, because `clip-path` would clip it. Never put `clip-path` on the focusable element itself.
7. Forced colors: the layers switch to `CanvasText` and `Canvas`, and focus uses a plain outline.
8. Pills, dots and round badges are round. Other elements use `corner-shape: squircle` when the browser supports it. The plain `border-radius` is the fallback.
9. Cut sizes: `--cs` 10 px, `--cm` 16 px, `--cl` 26 px. The tab row height is `--th` 34 px. Tab width is `calc(100% - 56px)` below 900 px.

## Pipeline graph

1. `src/lib/pipelineGraph.ts` maps `progress.forJob` steps to nodes and edges. Ten steps run in a snake layout: 5, 3 or 2 columns.
2. A node is an octagon (`cut4`). A done node shows a 22 px filled check badge, a tinted fill and the word "Done". The human step shows a violet outlined person badge. A running node shows a conic stroke and the thinking orb.
3. An edge is a 45 degree circuit trace. The edge into the running node is animated.
4. The graph uses React Flow. Nodes are focusable. An ordered list of steps is the text alternative. A status region announces the running step.

## Tokens

| Token | Dark | Light |
| --- | --- | --- |
| `--bg` | `#120c09` | `#fbf4ee` |
| `--surface` | `#201612` | `#ffffff` |
| `--surface-2` | `#32221a` | `#f2e5dc` |
| `--line` | `#4a332a` | `#dec9bc` |
| `--line-strong` | `#a5826f` | `#86634f` |
| `--text` | `#faf0ea` | `#2a140b` |
| `--muted` | `#cdb5a8` | `#5e4234` |
| `--accent` | `#f0905f` | `#9c3c12` |
| `--accent-ink` | `#1f0b03` | `#ffffff` |
| `--hi` | `#f5e65a` | `#f5e65a` |
| `--hi-ink` | `#1a1700` | `#1a1700` |
| `--beam` | `#f5e65a` | `#7a6a00` |
| `--ok` | `#8fd694` | `#2f6b3a` |
| `--review` | `#bba6ff` | `#5b3fb0` |
| `--bad` | `#ff5c84` | `#b0124a` |
| `--focus` | `#f5e65a` | `#9c3c12` |
| `--edge` | `#86695a` | `#9c7e6e` |
| `--edge-done` | `#c2a596` | `#5a3c2e` |
| `--orb` | `#faf0ea` | `#2a140b` |
| `--paper` | `#f4f1ea` | `#f4f1ea` |
| `--paper-ink` | `#1d1b16` | `#1d1b16` |
| `--paper-muted` | `#5c5748` | `#5c5748` |
| `--paper-bar` | `#cfcabd` | `#cfcabd` |
