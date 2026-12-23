# Adding Content

Use this checklist when adding a new learning module or page.

## Page Setup

1. Start from `docs/templates/lesson-page.mdx.template` — copy it to `src/pages/<domain>/<page-slug>.mdx` and fill in the placeholders, rather than reverse-engineering the pattern from an existing page. It mirrors the current best example, `src/pages/astronomy/orbits.mdx`.
2. Use `TextbookLayout.astro` for normal lesson pages (the template already sets this).
3. Use `BaseLayout.astro` directly for the home page or pages with custom structure.
4. Use `ImmersiveLayout.astro` only for full-screen tools that should not show the standard nav.

## Metadata And Navigation

Register public learning pages in `src/data/modules/` (one file per domain, assembled by `src/data/modules/index.ts`). Follow `docs/templates/module-entry.md` for the exact shape of the page entry and any interactive catalog entries:

- Add or update the module entry in its domain file.
- Add the page entry with `href`, `title`, `description`, and `seo`.
- Set `canonicalPath` to the route path without a trailing slash, except `/`.
- Use `noindex: true` only for hidden experiments or pages that should not appear in search.

Top-level site defaults live in `src/data/site.ts`. Do not duplicate titles, descriptions, social image defaults, or canonical handling in individual layouts.

Mechanics is divided into units (Motion, Forces, Energy) in `src/data/modules/mechanicsPath.ts`. Add a new mechanics lesson to its unit there. An activity that needs equipment or a recording goes in the unit's `labs`, paired with the lesson it belongs to: labs are listed with the unit and found by search, but Previous/Next skips them, so link to the lab from the lesson text. Any other module can gain `units` the same way once its list gets long. `npm run test:site` checks the order.

Navigation is derived from module groups in `src/data/modules/` and `src/data/navigation.ts`. Prefer adding a page to an existing group before inventing a new navigation section. Every page registered here also becomes searchable in the site search palette (`src/data/searchIndex.ts` reads from the same module data) and appears in `sitemap.xml` — no separate registration needed for either.

## Home Page Picture

A module that appears in the menu shows up on the home page by itself, as a plain stretch of the ink line with its name, and in the Contents list. To give it a picture:

1. Add a component to `src/components/home/stations/` and list it in `src/components/home/HomeStation.tsx` under the module's `id`.
2. Draw inside `Station`, on a stage 320 units wide and 180 high. The line enters and leaves at `LINE_Y`; pass `lineAround(from, to)` where the picture draws that part itself.
3. Animate with `useSimLoop` and drag with `useStageDrag` (`homeSimHooks.ts`). The loop pauses off screen, stops when the picture comes to rest, and waits for a touch when the reader asks for less motion.
4. Multiply anything that should keep its size on a phone, such as a sprite or a touch area, by `usePixel`. A touch area is at least 44 pixels.
5. Use no text. Say what the picture is in `Station`'s `label`, and make it work from the keyboard.
6. Put the physics in `src/lib/home/` with a test in `tests/home`.

An odd number of modules leaves the last row short; the line still runs to the edge of the screen.

## Content Conventions

- Preserve the visual direction in [Design Baseline](design-baseline.md), especially the quiet textbook layout and compact navigation.
- Keep explanatory content in MDX when possible.
- Use reusable textbook components for derivations, worked examples, problem-solving sections, and checkpoint questions.
- Keep page-specific copy in the page file, but move reusable interactive behavior into a component.
- Prefer existing social images until a module needs its own specific card.

## Prose & Math Conventions

Match the voice already established in pages like `src/pages/astronomy/orbits.mdx`:

- Open each page or major section with plain-language framing of the phenomenon or
  question before introducing formalism.
- Keep the opening Markdown `#` heading immediately after the `page-content` anchor.
  On pages with a topics panel, shared styles visually hide this redundant title and
  its divider while retaining the heading for assistive navigation and existing links.
  The introduction receives extra space below the topics panel.
- Bold **key terms** the first time they're defined; do not bold for emphasis elsewhere.
- Cross-reference earlier ideas by name ("the same two-frame thinking explains...")
  instead of re-explaining setup from scratch.
- In KaTeX, wrap units in `\text{}` (e.g. `\left(\frac{T}{\text{yr}}\right)^2`), and
  prefer a `$$` display block for the equation being introduced or used, with the
  narrative sentence around it in prose rather than inside the math.
- To explain notation the first time it appears without adding a visible paragraph,
  tag that part of the equation with `\htmlClass{math-hint math-hint-<id>}{...}` and add a
  matching `<MathHint id="<id>" label="...">` block right after the `$$` display. The
  explanation shows in a hover/tap popup and stays in the DOM for screen readers; the
  rendered equation is unchanged. Reuse one id for every symbol sharing an explanation.
- Worked examples (`WorkedExampleCard`) use `#### Problem`, `#### Use`, `#### Solve`,
  `#### Check` as sub-headings, in that order; `Check` is one sentence sanity-checking
  the magnitude, direction, or a limiting case of the result.
- Checkpoint questions (`QuestionSequence`) give every option — including the correct
  one — a short explanation, since that's what the reader sees after answering, not
  just a right/wrong flag. Keep incorrect options plausible, not silly.
- A question can take a typed number instead: give it an `answer` (`value`, `unit`, and
  optionally `tolerance`, 0.02 by default) and one `explanation` that works the problem.
  Any unit that measures the same thing is accepted, so 135 kJ matches 135000 J. List the
  likely wrong results in `mistakes`, each with a hint that does not give the answer
  away. Leave out `unit` for a pure number. Known units are in
  `src/lib/shared/numericAnswer.ts`.

## Verification

For a content-only change, run:

```sh
npm run audit:repo
npm run build
npm run audit:build
```

For a content change with simulation or scoring behavior, also run `npm run test:all -- <domain>`, or `npm run test:all` for everything.
