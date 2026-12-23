# 2026 Year-End Review

Reviewed December 22, 2026, against the published site. Counts describe the site on that date, before any fixes. The review covered long-term upkeep, room for the rest of introductory mechanics, consistent styling, a less generic look, and interactivity.

**Overall:** the design rules in [design-baseline.md](../design-baseline.md) are sound, and the newer pages (Forces, Friction, Electromagnetism) follow them. The simulations from spring 2026 were never brought up to those rules, and nothing automatic caught the drift.

## Findings

### Bugs and gaps
| Finding | Evidence |
| --- | --- |
| Lesson pages scroll sideways on desktop | `SimulationBlock` is `100vw` wide, which includes the scrollbar. Seen on Waves, Quantization, Resonance, Energy and 1D Kinematics |
| Draft Rotation pages are publicly findable | 9 Rotation entries in `interactives.ts` appear in the catalog and site search, though the module is marked hidden |
| `/collisions` is hidden from navigation but still in the sitemap | No `noindex` in `collisions.ts` |
| Link previews probably show no image | The social cards are SVG, which most platforms don't accept |
| Two long relativity lessons have no interactive | Momentum-Energy and Lorentz import one but never place it. `RelativisticMomentumEnergyExplorer` is finished and has never been shown |
| Light and Dark themes fail contrast guidelines | Light on white: green 2.3, blue 3.7, red 3.8 (4.5 needed). White on Dark's blue buttons: 2.5. Paper passes everywhere |
| Text lines are very long | About 120 characters; 60-80 is the usual advice. The typography plugin that would limit this is installed but never loaded |
| No privacy note, contact or licence | Leaderboards store names and hashed IP addresses, and two astronomy tools look up approximate location. This matters for a site students use |
| Tests never run automatically | There is no CI, so a broken push to `main` can go live |

Found later, while checking the first fixes:

- The page title heading is missing on Friction, Magnetic Force, Magnetic Field, the home page, Resources, and the Moon and Solar System explorers. Relativity and Energy have two. Screen readers use it to name the page.
- Astro has security advisories that are only fixed in version 7. Most concern sites rendered on a server, which this one is not, but it is a reason to do that upgrade soon.

- The Wave Propagation Explorer shaded its compressions a quarter wavelength away from where the particles were closest. Fixed with its restyle.
- In the same simulation, lowering the wavelength or frequency lowered the wave speed, so the new wave fell behind the old one and left a flat gap between them. Raising either made a jump instead. Fixed: the wave speed is now a property of the medium, with its own slider, and the wavelength follows from the frequency.

### Styling and the "vibe-coded" look
Sources: [Krebs's count of 500 Show HN sites, via GIGAZINE](http://gigazine.net/gsc_news/en/20260423-design-slop), [Supercharge's 60 signs](https://supercharge.design/blog/60-signs-of-ai-slop-in-ui-design), [Hacker News thread](https://news.ycombinator.com/item?id=49290499).

| Common complaint | On this site |
| --- | --- |
| Cards inside cards | Up to 3 deep on Waves, Resonance, Sound Synthesis and Quantization. 103 of 113 oversized corner styles are in quantum, waves, oscillations, relativity and thermodynamics |
| Uppercase, spaced-out labels | About 20 on a typical lesson, 46 on 1D Kinematics, with ten different letter spacings |
| Gradients and glows | Blue corner glows in many older simulations, the lesson header, and behind the homepage cards |
| Thin border plus a large soft shadow | The lesson header (`ModuleHero`) |
| Pill tags and badges | Every row of Interactives: three tags plus a coloured badge |
| Boxed statistics | Wave speed / period / wave number cards, and similar |
| Many em dashes | Rotation drafts: 13-16 lines each on four pages; most other lessons 0-4 |
| Cream background | Supercharge lists it. **Keep Paper anyway:** it is your most readable theme. It does mean the rest should look less generic |

What already sets the site apart: the Atkinson typeface, the hand-made animals (hedgehog, newt, bunny, chickens, Hamlet), and scenes drawn straight onto the page. The restyle leans on these.

### Upkeep
- Each module requires `audience`, `prerequisites`, `learningObjectives`, `status` and `heroImage`, and no page displays any of them.
- `test:all` is a hand-kept list, so a new suite is easy to forget.
- `tailwind.config.mjs` is never read, yet 70 `theme-*` classes depend on it and silently do nothing.
- Every lesson loads the KaTeX script up front for its quiz; Energy also loads the 3D library before you reach the coaster.

## Decisions

- Mechanics stays one module, divided into named units. Labs are listed with their unit but are not steps in the lesson sequence.
- The homepage is one ink line through every module, each with a small thing to play with, and a list of every lesson below it. It replaced three cards and a row of links. Interactives stays out of the top bar; Resources and search lead to it.
- Paper stays the default theme.
- Foundations come first. New lessons are outlined below, not scheduled.
- Lesson text runs in a column of about 75 characters; figures keep the full width.
- No About section on Resources for now.
- `InclineFreeBody.tsx` is unused and stays in the repo. It would suit the Normal Force section of Forces.

## Rules for restyling a simulation

These are now in [design-baseline.md](../design-baseline.md#inside-a-simulation).

## Outline for the rest of mechanics
| Unit | Lessons | Already available |
| --- | --- | --- |
| Motion | Circular motion | `CentripetalAccelerationExplorer`; text in `rotating-frames.mdx` |
| Energy | Work and kinetic energy; potential energy and springs; conservation and power | `EnergyDropExplorer`, `AreaStrips` (work as area), coaster. Today's page has no work, springs or power |
| Momentum | Impulse; collisions; center of mass | `/collisions` draft, collision scenes, Sensor Lab force and area tools |
| Rotation | The five existing drafts | Need a prose edit, then removing `noindex` |

## Later ideas

- Links that open a simulation with preset values, for teachers.
- "Open in Nook Sheets" from more simulations. It already works from Sensor Lab.
- Astro 6 to 7 and TypeScript 6 to 7, each as its own piece of work.
