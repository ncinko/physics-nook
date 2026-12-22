# Nook Sheets

A spreadsheet that works like Google Sheets, used to teach lab-data skills. It is being built in stages; so far there is the formula engine, the grid, the menus, formatting and data tools, and charts, at `/sheets`. The name is set in `src/lib/sheets/appName.ts`.

## How it fits together

All logic is in `src/lib/sheets/` and has no DOM code. The interface is in `src/components/sheets/`.

| File | What it does |
| --- | --- |
| `workbook.ts` | The workbook as plain data: what was typed, never what it works out to. Saving and loading. |
| `commands.ts` | Every change, as a command. `applyCommand` returns the command that undoes it exactly. |
| `parser.ts` | Formula text to tokens (for colouring) and to a syntax tree. |
| `rewrite.ts` | Changing references for fill, copy, cut, insert, delete and renamed sheets. Only references change; the rest of the text stays as typed. |
| `evaluate.ts` | Works out a syntax tree: operators, ranges, `ARRAYFORMULA` lifting. |
| `engine.ts` | Keeps all results up to date after a command. |
| `dependencyIndex.ts` | Finds which formulas read a cell, storing a range as a few blocks. |
| `functions/` | The function table. |
| `values.ts` | Value types, conversions and error explanations. |
| `parseInput.ts`, `numberFormat.ts`, `dates.ts` | Reading typed text and showing numbers. |
| `numeric.ts` | Rounding, sums, distributions and least squares (QR). |
| `session.ts` | One open workbook: selection, the entry being typed, undo, copy and paste. The interface only calls its methods. |
| `selection.ts`, `layout.ts` | Moving the selection; where rows and columns sit in pixels. |
| `styles.ts`, `formatting.ts`, `merges.ts` | Cell styles, and the actions that change them. |
| `conditions.ts`, `conditionalFormat.ts`, `validation.ts` | Conditions, used by conditional formatting, filters and input rules. |
| `dataTools.ts`, `dataActions.ts` | Sorting, filters, duplicates, splitting, finding: the working out, and the actions on a session. |
| `chartTypes.ts`, `chartActions.ts` | A chart as plain data on its sheet; adding and changing one. |
| `chartData.ts` | Reads a chart's cells and says what cannot be plotted. |
| `trendline.ts`, `chartScale.ts` | Trendline fits, with the same least squares as `LINEST`; axes and histogram groups. |
| `chartScene.ts` | Lays a chart out as shapes and writes them as SVG. |
| `csv.ts` | Reading and writing CSV and TSV. |
| `fill.ts` | The fill handle and series detection. |
| `clipboard.ts` | Tab-separated text, and the HTML that Google Sheets and Excel use. |
| `formulaAssist.ts` | Suggestions, argument hints, F4 and brackets, for text that is still being typed. |
| `display.ts` | How a value looks, and the format a new formula picks up from its inputs. |
| `shortcuts.ts` | The one table of keyboard shortcuts, used by the keyboard, the menus and the shortcut list. |

### The interface

- `Grid.tsx` handles the pointer. The cells are a canvas behind a scrolling box; `gridGeometry.ts` says where things are and `gridPainter.ts` draws only what is on screen.
- One text box stays focused over the active cell, unseen until something is typed. That is how the first key, other languages' keyboards and the browser's copy and paste events all work.
- `FormulaText.tsx` is both that box and the formula bar. Both show `session.edit`, so they cannot differ.
- `keyboard.ts` holds what every key does.
- `actions.tsx` has one entry for each thing a menu, button or shortcut can do: its name, whether it is on or unavailable, and what it does. `menus.ts` and `Toolbar.tsx` only arrange them.
- Side panels are in `panels.tsx`, dialogs in `dialogs.tsx`, and small forms beside a cell in `forms.tsx`.
- Colours are variables at the top of `sheets.css`, and every rule there starts with `.nook-sheets`.
- `session.on(listener)` reports `select`, `edit`, `command`, `shortcut` and `menu` events, for lessons.

### Charts

A chart holds references as formulas (`=$B$1:$B$9`), so they follow inserted lines, moved cells and renamed sheets like any formula. `buildScene` turns a chart and its data into shapes, and `sceneSvg` turns those into the one picture used on screen (`ChartLayer.tsx`), in a PNG and in print. `ChartPanel.tsx` is the chart editor. The colours in `chartPicture.ts` were checked for colour-blind readers in their order, so check them again after a change.

Exponential and power trendlines fit the logarithms, as `LOGEST` does, and their R² belongs to that fit.

### Saving

`files.ts` saves the open workbook in IndexedDB (`fileStore.ts`) shortly after each change. An empty new workbook is not saved. The address holds the workbook's id, as `/sheets?open=<id>`.

Tabs showing the same workbook follow each other. If both change it at once, the later one is saved as a copy, so nothing is lost. The saved form has a version number: raise it in `workbook.ts` when the format changes, and convert older ones when loading.

### Data from another tool

`handoff.ts` turns a `DataTable` (a title and columns with headings, values and decimals) into a workbook. Values keep full precision, and a value that is not a number becomes an empty cell. `tableProblem` says why a table cannot be sent.

`openInSheets(table)` in `src/components/sheets/openInSheets.ts` saves the workbook and opens it in a new tab. Call it directly in a click handler, or the browser blocks the tab. It returns `opened`, `blocked` with a link to show, or `failed` with a message. Sensor Lab makes its table in `src/lib/sensors/sheetTable.ts`.

### Locked cells

A range can be locked for a lesson with the `locks` feature of a sheet. Changes to locked cells are refused with the lock's message.

Rows and columns are zero-based in code. A cell key is `cellKey(row, col)`.

```ts
const engine = new Engine(workbook);
const undo = engine.apply({ type: 'setCells', sheetId, cells: [{ row, col, cell: cellFromInput('=A1*2') }] });
engine.value(sheetId, row, col);
engine.apply(undo);
```

For redo, keep the original command and apply it again.

### Recalculation

An edit marks every formula that depends on it, then runs those in dependency order (Tarjan's algorithm). Formulas that depend on each other show `#REF!`. `OFFSET`, `INDIRECT` and ranges such as `A1:INDEX(…)` read cells that cannot be told from their text, so they run on every change and wait for any cell that is not ready.

An array result fills the cells below and to the right. If something is in the way it shows `#REF!` and tries again when that area changes. A loop that exists only through filled cells switches the engine to full recalculation until the loop is gone.

## Adding a function

Add an entry to a file in `src/lib/sheets/functions/`:

```ts
fn('HYPOT', 'x n One side | y n The other side', 'Length of the longest side of a right triangle.', 'HYPOT(3, 4)',
  (_ctx, x: number, y: number) => Math.hypot(x, y));
```

- The second argument describes the inputs: name, a letter for the kind, and the hint people see. `?` makes one optional and `*` puts it in the group that repeats. The letters are explained in `functions/registry.ts`.
- Kinds `n t b s v` get a single value each and work inside `ARRAYFORMULA` without extra code.
- Report a problem with `throw errors.num('…')` and a sentence a student can act on.
- Add at least one case to `tests/sheets/function-cases.ts`. The tests fail for a function with no case.

## Writing a lesson

Lessons are data in `src/lib/sheets/lessons/`. Copy `cells.ts`, and add the new lesson to `LESSONS` in `index.ts`. It then opens at `/sheets?lesson=<id>` and appears under Help > Lessons.

- `workbook()` makes the starting sheet, usually with `lessonWorkbook`.
- Each step has a title, a body, and usually a `target`, a `check`, three `hints` (nudge, how, show me) and `solve`, which does the step for the student. Skipping also uses `solve`, so later steps always find the sheet they expect.
- In texts, put things to type in backquotes and keys in `[[Enter]]`. A shortcut id such as `[[fillDown]]` shows the keys of this computer.
- `after` is shown when the step is done, and the lesson then waits for Next. Without it the lesson goes on by itself.
- A target is `{ cells: 'C2:C6' }`, `{ action: 'chart', path: ['Insert'] }` (a toolbar button or menu item, and the menus that lead to it) or `{ part: 'formulaBar' }`. Add an `action` to a `cells` target to mark both.

### A lesson built from data

“Motion sensor data” (`motion.ts`) also runs on a student's own data. `withData` in a lesson takes a `LessonData` (times, positions, and the acceleration from Sensor Lab) and returns the same lesson with its own sheet, steps and checks. Work out row numbers, answers and hints from the data; do not write them into the text.

- `openMotionLesson(data)` in `openInSheets.ts` stores the run with the lesson's sheet and opens `/sheets?lesson=motion`. `lessonFor` in `runData.ts` builds the lesson from the stored run.
- Each run has an id, and the place in the lesson belongs to that run. A new run starts the lesson over, and work on the earlier one is kept as an ordinary spreadsheet.
- `runProblem` says why a run cannot be used.
- `tests/sheets/lesson.test.ts` tries the lesson on a clean run, a run with gaps and a slow start. Add a case there when the steps change.

### Checks

The checks are in `checks.ts`:

- `formulas({ cells, like, mistakes, wrong })` accepts any formula that gives the same results as `like`, also after the inputs change. It explains a missing `=`, units, typed numbers, a reference that needs `$`, a wrong range and early rounding by itself. List the mistakes of this step under `mistakes`.
- `numbers`, `typedNumbers`, `heading`, `decimals` (how many are shown), `filled`, `empty`, `stopsBefore` (not filled past the data), `scatterOf` (a chart of these x and y cells), `selected` and `did` (a command, shortcut or menu item was used); `all` combines checks.

Write short, direct instructions: “Click `B2`”, “Type `10`”. Do not repeat what an earlier lesson taught, and do not comment on the lesson itself.

The data in `data.ts` is generated, not measured. The lessons do not say so to students. To use a real run in “Motion sensor data”, replace `CART` and adjust the times in `motion.ts`.

A step that is already true when it opens never completes by itself (`run.ts`). `tests/sheets/lesson.test.ts` goes through every lesson with `solve` and by skipping. Add another valid way and the listed mistakes with `tryOut`.

The student's sheet is saved as `lesson-<id>`, apart from their own sheets, and the place in the lesson is in local storage. When the steps of a lesson change, it starts over for everyone.

`SheetEmbed` puts a small sheet in a page, with `cells` or a `lesson`. It saves nothing. Load it with `client:visible`. Escape leaves the cells, so that Tab can move on.

## Testing

`npm run test:sheets` checks every function against documented results, LINEST against NIST reference data, trendlines against LINEST and LOGEST, random edits against a full recalculation, and random actions against undoing and redoing all of them. It also prints timings.

To try one formula:

```sh
node --experimental-strip-types tests/sheets/try.ts '=LINEST(B2:B6,A2:A6,TRUE,TRUE)'
```

## To check in real Google Sheets

Google's documentation does not settle these. The table shows what Nook Sheets does now.

| Try | Nook Sheets gives |
| --- | --- |
| `=2^3^2` | 64 (left to right) |
| `=0^0` | 1 |
| `=0.1+0.2=0.3` | FALSE |
| `={1,2,3}*2` | 2 (first value only) |
| `=SUM(A1:A3*B1:B3)`, typed in row 10 | `#VALUE!` without `ARRAYFORMULA` |
| `=LINEST(B2:B9, A2:A9^{1,2})`, typed in row 12 | `#VALUE!` without `ARRAYFORMULA` |
| `=LINEST(y, two x columns, TRUE, TRUE)` | `#N/A` in the unused cells at the right |
| `=LINEST(y, x, FALSE, TRUE)` | intercept 0, with `#N/A` for its uncertainty |
| `=LINEST` with verbose on just two points | uncertainties 0, F `#NUM!` |
| `=IF(TRUE, 1, A1)` typed in A1 | circular dependency |
| `=SORT(A1:A3, 1)` | `#N/A`, because `is_ascending` is missing |
| `=SUM(A1:A2000)` on a sheet of 1,000 rows | adds the rows that exist |
| `=A2000` on a sheet of 1,000 rows | `#REF!` |
| `=1/10^10&""` | `1E-10` |
| `=FREQUENCY({1;2;3}, {2})` | 2 and 1 (a value on a limit counts in the lower bin) |
| `=SEARCH("a*c", "abc")` | `#VALUE!` (no wildcards) |
| Two arrays that would fill the same cell | the one nearer the top left wins |

## Known differences

- A downloaded CSV holds values as they are shown, so set enough decimal places first.
- A chart never has two y axes. A pie chart puts everything after the seven largest slices into “Other”.
- Rows with a chart value that is not a number are left out, and the chart says so.
- A filter belongs to the sheet. There are no filter views.
- Dates and numbers are read in US style only.
- Error messages are our own, written for students. The error codes are the same.
- Regular expressions use JavaScript's engine, which differs from Google's in rare patterns.
