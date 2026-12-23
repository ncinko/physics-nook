# Adding Simulations

Interactive simulations should be easy to test, easy to embed in lessons, and isolated from unrelated page content.

Before changing the visual style of an interactive shell, read [Design Baseline](design-baseline.md). Inline demos should feel like touchable textbook illustrations; standalone tools can be denser, but should still use the shared controls and theme tokens.

## Recommended Shape

- Put deterministic model code in `src/lib/<domain>` for Astro-hosted simulations.
- Put shared multiplayer protocol, validation, and deterministic helpers in `packages/shared/src`.
- Put React islands in `src/components/<domain>`; the retired `src/components/simulations` catch-all should not be used for new work.
- Put focused tests in `tests/<domain>`.
- Register reachable demos and labs in `src/data/interactives.ts` so `/interactives` stays complete.

For new work, prefer TypeScript and TSX. Existing JSX files do not need to be converted just because they were touched, but new shared logic should have types.

## Inline vs Standalone

Use an inline demo when the interaction teaches one local concept inside the reading flow. Inline demos should feel like touchable illustrations: minimal controls, direct manipulation where possible, small overlays instead of full panels, and direct MDX placement instead of `SimulationBlock`.

Use a standalone lab when the interaction is a larger tool: multiple tasks, many adjustable parameters, audio, games, fullscreen needs, broad comparison workflows, or enough controls that the prose should step aside. Standalone labs should use `SimulationBlock` on lesson pages or `ImmersiveLayout` for full-screen tools.

When adding either kind, place an `InteractiveAnchor` immediately before the mounted component, point the catalog entry in `src/data/interactives.ts` at that anchor, and set its `kind` to match how the component is actually mounted.

## Shared UI Building Blocks

Build controls and readouts from the shared primitives so every interactive themes consistently and reads the same way. Do not hand-roll control rows or info panels with ad-hoc inline styles.

- `src/components/shared/themeColors.ts` - the `themeColors()` palette plus `getCssColor` / `onThemeChange` for canvas drawing that follows the active theme.
- `src/components/shared/InlineControls.tsx` - `ControlBar` with `Slider`, `Segmented`, `Toggle`, `Select`, and `Button`. Native range/checkbox inputs inherit the theme accent via `global.css`.
- `src/components/shared/Readout.tsx` - `Readout` with `Readout.Group` / `Readout.Value`; presentation- and count-agnostic.
- `SimulationBlock` (standalone only) - the breakout shell, header, and fullscreen toggle.

Colors come from CSS custom properties in `global.css` (`--text-primary`, `--grid-line`, `--accent-*`, and the surface ladder below). Use these tokens, not hardcoded hex. Write them as `bg-[var(--token)]`.

## Predict, Then Run

Where a lesson has a common misconception, ask for a prediction before showing the motion. `src/components/interactive/PredictGraph.tsx` lets the reader sketch a graph by moving a few points, then plays the motion and draws the real curve over the sketch. `src/components/kinematics/TossPrediction.tsx` is a complete example.

- MDX cannot pass functions, so each prediction needs a small wrapper component that supplies the curve, the scene, and the feedback.
- Write the feedback as a pure function in `src/lib/<domain>`: it takes the sketched values and names the most basic misreading it finds. Test one sketch for each message, and check any number the message quotes against the model.
- Keep the question in the lesson text. The component adds only the graph, the scene, and the feedback.

## Scene Surfaces

Treat a transparent, unboxed scene as the default for inline illustrations. Add a filled background, border, or shadow only when the surface carries useful meaning: for example, it defines a plot or data region, provides necessary contrast, or marks a direct-manipulation boundary. Do not put every animation on a panel merely to contain it visually; let simple diagrams and motion illustrations sit naturally in the reading flow.

Once a surface is warranted, take it from the ladder in [design-baseline.md](design-baseline.md) rather than picking a shade:

- `--sim-bg` for the panel itself - the box around an interactive, checkpoint, or reference block.
- `--surface-plot` for the drawing surface itself: canvas `fillRect`, the SVG plot rect, a boxed diagram. `themeColors().bg` already resolves to this, so canvas islands built on the shared palette get it for free.
- Readout and control cards resting on a panel keep `--bg-primary`, which is the existing site-wide convention for them; `--surface-plot` is for the data region, not for every box inside a panel.
- `--surface-elevated` for chrome on top: block headers and secondary buttons.

Never paint a panel `--bg-primary` (it disappears into the page) and never paint a plot `--sim-bg` (data marks end up on the panel's own warm surface). `tests/shared/run-tests.ts` pins the ordering.

## Readouts

Show the fewest values that make the point. Prefer the lightest form: values woven into the caption/prose, or a single grouped `Readout` (`variant="panel"`, the default). Reserve per-value cards (`variant="cards"`) for dashboard-style standalone tools; do not make them the default cadence.

## Inline Checklist

- Mount directly in MDX (no `SimulationBlock`); the component owns its own centering and max width.
- Default to a transparent scene; add a panel surface only when it improves meaning, contrast, or interaction clarity. When you do, use `--sim-bg` for the panel and `--surface-plot` for the plot inside it.
- Keep controls in one `ControlBar`; keep any readout light (grouped `Readout` or inline values).
- Read theme colors through `themeColors` / CSS tokens; no hardcoded palettes.
- Hydrate with `client:visible`, or `client:only="react"` for canvas islands that gain nothing from SSR. `client:only` downloads as soon as the page opens, so anything heavy that renders safely on the server, such as a Three.js scene, uses `client:visible={{ rootMargin: '600px' }}`. Quizzes do too, and the audit checks them.
- An animation that starts by itself gets its play state from `useAutoplay()` in `shared/useReducedMotion.ts`, which opens it paused for readers who ask their device for less motion.
- Set `kind: 'inline'` in `interactives.ts`.

## Standalone Checklist

- Wrap in `SimulationBlock` (`width`, `title`/`description`, fullscreen) on lesson pages, or use `ImmersiveLayout` for full-screen tools.
- Use the same `ControlBar` / `Button` / `Readout` primitives so it matches the inline demos.
- Set `kind: 'standalone'` in `interactives.ts`.

## Component Boundaries

Simulation components should own rendering, inputs, and local UI state. Physics, scoring, geometry generation, and validation should live in a pure helper where practical.

If a simulation needs server state, keep the message contract in `packages/shared` and validate every untrusted payload on the server.

## Testing

At minimum, test deterministic helpers:

- validation and sanitization boundaries;
- conservation or monotonicity properties where relevant;
- scoring rules;
- geometry continuity and collision cases;
- protocol behavior for multiplayer rooms.

Put tests in `tests/<domain>/run-tests.ts`. `npm run test:all` finds every `tests/*/*-tests.ts` by itself, and `npm run test:all -- <domain>` runs one folder. Files run side by side, so move a check that takes more than a few seconds into its own `*-tests.ts`.

## Large Files

Do not split a large simulation only for line count. Extract when the change creates a stable boundary, such as a reusable solver, a protocol validator, a drawing primitive, or a pure scoring function.

Current high-value extraction targets when touched:

- `apps/client/src/main.ts`
- `apps/client/src/ripple-main.ts`
- `apps/server/src/server.ts`
- large domain simulation islands under `src/components/<domain>`
