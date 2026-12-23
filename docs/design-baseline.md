# Design Baseline

The published site at `https://physicsnook.com` is the visual source of truth. Use this note to keep future cleanup, content, and agent work from drifting away from the current design.

## Current Shape

- Homepage: one ink line that crosses the page from edge to edge through every module, two rows of four on a computer and four rows of two on a phone. In each module the line becomes something to play with (a number line, a ruler, a bowl, an orbit, a string, a wire, the path of light, a wave packet), and under it stands the module's name, which is the link. Below is a Contents list of every lesson as plain text links; its heading shows at the bottom of the first screen. A reader who has opened a lesson before also gets a small "Continue" link above the line. There is no headline, slogan, or instruction, and no text in the pictures except the worm's length while it is being pulled.
- Navigation: warm ivory Paper surface by default, compact brand text, a `Resources` link (Interactives is reached from Resources and search, not from the top bar), a search icon opening a command-palette search, three-segment circular theme button, and icon-only mobile menu.
- Themes: Paper is the default for visitors without a saved preference; the button cycles Light → Dark → Paper. Paper uses warm ivory surfaces and charcoal text for reading, with the same layout and simulation color meanings. The selected wedge has a checkmark, and the user's chosen theme persists across pages and future visits.
- Lesson pages: quiet textbook reading surfaces with generous top air, a compact lesson navigator, black-outlined cards, restrained blue active states, and prose in a centered column. The navigator (`ModuleHero`) is one panel holding the module label, the page title at 80% of the heading size, a row of clickable progress ticks with the current lesson in blue and an instant title tooltip on hover, and previous/next links styled like the bottom pager. In a module with units, the label names the unit ("Mechanics · Forces") and the ticks cover that unit only, so the panel stays the same size as the module grows. An icon-only "All lessons" toggle expands a plain list of text links, grouped by unit with each unit's labs on their own line; it stays collapsed by default so a long module never pushes the lesson below the fold. Pages with a topics panel begin their prose with a spaced introduction; the redundant opening title and its divider are visually hidden. The panel is a flat surface: no gradient and no shadow.
- Interactives page: dense catalog layout, compact filters, and plain rows (title, description, kind) grouped by module and separated by rules. No tags, badges, or boxes; tags still feed the site search.
- Resources page: quiet intro copy, a module card grid, and grouped external links — no dropdown menu, just one page.
- Mobile: the homepage line in four rows, stacked module cards on Resources, compact header controls, no horizontal page overflow, and readable card/prose rhythm.

## Surface Ladder

Every panel picks one of four surfaces, defined as tokens in `src/styles/global.css`. Depth, not hue, is what tells containers apart, and the ordering holds in all three themes.

| Token | Role |
| --- | --- |
| `--bg-primary` | the page itself |
| `--sim-bg` | a panel holding an interactive or reference block; recessed one step from the page |
| `--surface-plot` | the drawing surface a reader looks at: plot canvases, SVG plot rects, boxed diagrams; the lightest, cleanest area |
| `--surface-elevated` | chrome floating above a surface: block headers, secondary buttons, catalog list containers, and reading panels sitting directly on the page |

In Paper this reads as a warm recessed panel carrying light data surfaces: the vectors demos sit at `--sim-bg`, the plots inside them at `--surface-plot`, and the hedgehog opener and topics panel at `--surface-elevated`. Two rules follow:

- A panel is never painted `--bg-primary`. A container that matches the page reads as a missing surface, not a quiet one.
- A plot is never painted `--sim-bg`. Data marks belong on the light surface, not on the panel's own warm one.

An unboxed diagram that sits directly in the reading flow stays transparent; see [adding-simulations.md](adding-simulations.md).

Corners come from two tokens in the same file: `--radius-panel` (1rem) for a boxed panel such as `SimulationBlock`, and `--radius-control` (0.5rem) for buttons, answer options, and focus rings inside it. Pills and letter circles stay `rounded-full`. Write them as `rounded-[var(--radius-panel)]` rather than picking a Tailwind size. A control that sits inside another control's padding, such as a segmented filter button, uses `rounded-[calc(var(--radius-control)-0.25rem)]` so the corners stay concentric.

## Inside a Simulation

`WaveSimulator` is the model to copy.

1. One box: `SimulationBlock` is the box. Nothing inside it gets its own border and background except the plot.
2. Controls come from `shared/InlineControls.tsx`: `ControlBar`, `Slider`, `Segmented` for a choice of two or three, `Button`. Numbers go in one inline `Readout`, not a card each.
3. No decorative gradients or glows, no lift on hover, and no shadow on anything sitting flat on the page.
4. At most one uppercase label. Other headings are sentence case.
5. Leave out text that repeats the lesson. One line under the plot can say what to watch.
6. Anything that can be dragged can also be moved with the arrow keys. In an SVG, put `tabIndex` and `arrowKeyStep` (from `shared/KeyboardHandles.tsx`) on the handle, with a ring on `focus-visible`. Over a canvas, use `KeyboardHandles`. Every canvas has `role="img"` and an `aria-label`, or `aria-hidden` if it is decoration.
7. Label the plot with the symbols the lesson uses, and draw it at the width it is shown so the labels stay readable on a phone.

## Lesson Tail

A lesson ends with its interactive, Problem Solving, the checkpoint, and the previous/next links. Only the interactive is a boxed panel. Problem Solving is a heading over hairline-divided disclosure rows (`WorkedExampleCard`), the checkpoint is a section opened by a top hairline, and the pager is text links under a rule. Separate these with headings and `--grid-line` hairlines, not new panels.

## Typography

Lesson text runs in a centered column of about 75 characters (`--text-column` in `src/styles/global.css`), at 18px on tablets and wider and 16px on phones. Figures keep the full lesson width. A component that is mostly text, such as a derivation, a worked example or a quiz, puts `text-column` on its outer element. An equation has about 600px inside a worked example, so stack two results with `gathered` instead of joining them with `\qquad`.

The site uses one typeface, Atkinson Hyperlegible Next, self-hosted through `@fontsource-variable/atkinson-hyperlegible-next` and set as Tailwind's `--font-sans` in `src/styles/global.css`. It was chosen because similar characters such as I, l, 1 and 0, O stay distinct for students. Text takes one of five roles. Prose headings get them automatically; outside prose, use the role classes in `global.css`.

| Role | Class | Spec | Color |
| --- | --- | --- | --- |
| Heading | `.type-h1` / `.type-h2` / `.type-h3` | `clamp(2rem, 3vw, 2.5rem)` / `1.5rem` / `1.25rem`; 700, 700, 600 | `--text-primary` |
| Label | `.type-label` | `0.75rem`, 700, `0.1em`, uppercase | `--text-muted`; add `text-[var(--accent-blue)]` when the label names a section or panel |
| Title | `.type-title` | `1.125rem`, 600 | `--text-primary` |
| Body | none (inherited) | `1rem`, 400; strong is 600 | `--text-primary` |
| Supporting | `.type-supporting` | `0.875rem`, 400 | `--text-muted` |

- Uppercase belongs to the Label role only. Prose `h4` is a label, used for worked-example steps.
- Blue text marks links, section labels, and the pager's next lesson. The exception is a color that carries meaning, like elastic blue and inelastic red.
- Use weights 400, 600, and 700 only, and no negative letter-spacing.
- A component section such as Problem Solving or a checkpoint is named by a label. Its example titles and questions use the title role and are the largest text inside it.

## Guardrails

- Do not replace the homepage with a marketing landing page, and do not add instructions or explanatory copy to it unless the product direction changes.
- Do not restyle lesson pages into card-heavy dashboards; preserve the quiet textbook cadence.
- Prefer existing theme tokens from `src/styles/global.css`, and pick the surface from the ladder above rather than inventing a shade.
- Accents: red, blue, green, purple, amber, cyan and pink, as `--accent-*`. Use `var(--accent-green)` in SVG and CSS, and `getCssColor('--accent-green', …)` from `shared/themeColors.ts` in a canvas. A fixed hex color that reads well on Paper is usually too dim in Dark. Text on a solid accent fill uses `--on-accent`, never `text-white`. `tests/theme-contrast` holds every accent to 4.5:1 on every surface.
- This is Tailwind v4 with no config file: write theme colors as `bg-[var(--token)]`. Card outlines are `border-current`, which draws them in the text color. That is what produces the black-outlined cards, so do not "fix" them to `--grid-line`.
- `npm run audit:repo` counts hard-coded corners, palette colors and gradients in each file against `scripts/style-baseline.json`, and fails if a count goes up. After removing some, run `npm run audit:repo -- --update-styles` to record the lower number.
- Tailwind cannot parse `bg-[<gradient>,var(--token)]`: it infers `background-image`, where a trailing color is invalid, and drops the declaration silently. Write the halves separately, as `bg-[color:var(--token)] bg-[image:<gradient>]`.
- Keep reusable visual changes in shared layout/component files instead of copying one-off styles through MDX pages.
- For visual changes, smoke-test `/`, `/interactives`, `/resources`, `/math/vectors`, and `/oscillations` at desktop and mobile widths.
