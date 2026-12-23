import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pageRoot = path.join(repoRoot, 'src', 'pages');
const dataRoot = path.join(repoRoot, 'src', 'data');

const errors = [];
const notes = [];

const fail = (message) => {
  errors.push(message);
};

const note = (message) => {
  notes.push(message);
};

const toRepoPath = (absolutePath) => path.relative(repoRoot, absolutePath).replace(/\\/g, '/');

const walk = (directory, ignoredNames = new Set(['.git', 'node_modules', 'dist', '.astro'])) => {
  if (!existsSync(directory)) return [];

  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (ignoredNames.has(entry.name)) return [];

    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return walk(entryPath, ignoredNames);
    return [entryPath];
  });
};

const normalizeRoute = (route) => {
  const withoutHash = route.split('#')[0];
  const withSlash = withoutHash.startsWith('/') ? withoutHash : `/${withoutHash}`;
  const trimmed = withSlash.replace(/\/+$/, '');
  return trimmed || '/';
};

const routeForPageFile = (filePath) => {
  const relative = path
    .relative(pageRoot, filePath)
    .replace(/\\/g, '/')
    .replace(/\.(astro|mdx)$/, '');
  const withoutIndex = relative.replace(/\/index$/, '');
  return normalizeRoute(withoutIndex === 'index' ? '/' : `/${withoutIndex}`);
};

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const checkPackageManager = () => {
  const packageJsonPath = path.join(repoRoot, 'package.json');
  const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));

  if (packageJson.packageManager !== 'npm@11.16.0') {
    fail('package.json must pin packageManager to npm@11.16.0.');
  }

  if (!existsSync(path.join(repoRoot, 'package-lock.json'))) {
    fail('package-lock.json is missing.');
  }

  for (const lockfile of ['pnpm-lock.yaml', 'pnpm-workspace.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb']) {
    if (existsSync(path.join(repoRoot, lockfile))) {
      fail(`${lockfile} should not be present; npm is the canonical package manager.`);
    }
  }
};

const checkRoutesAndMetadata = () => {
  const pageFiles = walk(pageRoot).filter((file) => /\.(astro|mdx)$/.test(file));
  const routeToFile = new Map(pageFiles.map((file) => [routeForPageFile(file), file]));
  const routes = new Set(routeToFile.keys());

  const dataText = walk(dataRoot)
    .filter((file) => /\.(js|ts)$/.test(file))
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n');

  const mentionedRoutes = new Set(
    [...dataText.matchAll(/(?:href|canonicalPath):\s*['"]([^'"]+)['"]/g)]
      .map((match) => match[1])
      .filter((value) => value.startsWith('/'))
      .map(normalizeRoute),
  );

  for (const route of [...routes].sort()) {
    if (!mentionedRoutes.has(route)) {
      fail(`${route} is missing from src/data metadata.`);
    }
  }

  const externalCanonicalRoutes = new Set(['/orbitals']);
  for (const route of [...mentionedRoutes].sort()) {
    if (!routes.has(route) && !externalCanonicalRoutes.has(route)) {
      fail(`${route} is referenced in src/data metadata but has no local page.`);
    }
  }

  return routeToFile;
};

const checkInteractiveAnchors = (routeToFile) => {
  const interactivesPath = path.join(repoRoot, 'src', 'data', 'interactives.ts');
  const interactivesText = readFileSync(interactivesPath, 'utf8');
  const hrefs = [...interactivesText.matchAll(/href:\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);

  for (const href of hrefs) {
    if (!href.startsWith('/')) continue;

    const [routeValue, anchor] = href.split('#');
    const route = normalizeRoute(routeValue);
    const pageFile = routeToFile.get(route);

    if (!pageFile) {
      fail(`${href} in src/data/interactives.ts points at a missing local page.`);
      continue;
    }

    if (!anchor) continue;

    const pageText = readFileSync(pageFile, 'utf8');
    const anchorPattern = new RegExp(`id=(?:["']|\\{["'])${escapeRegExp(anchor)}(?:["']|["']\\})`);
    if (!anchorPattern.test(pageText)) {
      fail(`${href} in src/data/interactives.ts points at an anchor missing from ${toRepoPath(pageFile)}.`);
    }
  }
};

const checkTrackedGeneratedArtifacts = () => {
  let trackedFiles = [];
  try {
    trackedFiles = execFileSync('git', ['ls-files'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    note('Skipped tracked generated artifact check because git is unavailable.');
    return;
  }

  const generatedPrefixes = [
    'dist/',
    'apps/client/dist/',
    '.astro/',
    '.wrangler/',
    '.edge-profile/',
    'qa-screenshots/',
    'node_modules/',
  ];

  for (const file of trackedFiles) {
    if (generatedPrefixes.some((prefix) => file.startsWith(prefix)) || file.endsWith('.log')) {
      fail(`${file} is a generated/local artifact but is tracked by git.`);
    }
  }
};

const checkRetiredSimulationFolder = () => {
  const retiredPath = path.join(repoRoot, 'src', 'components', 'simulations');
  if (existsSync(retiredPath) && statSync(retiredPath).isDirectory()) {
    fail('src/components/simulations is retired; put simulation islands in src/components/<domain>.');
  }
};

// An import that never appears again usually means an interactive was built,
// imported into its lesson, and then never placed.
const checkUnplacedImports = () => {
  const files = [pageRoot, path.join(repoRoot, 'src', 'components')]
    .flatMap((directory) => walk(directory))
    .filter((file) => /\.(astro|mdx)$/.test(file));

  for (const file of files) {
    // The quiz sits at the end of a lesson and brings KaTeX with it (81 KB).
    if (/<QuestionSequence\s+client:(load|idle|only)/.test(readFileSync(file, 'utf8'))) {
      fail(`${toRepoPath(file)} loads its quiz up front; use client:visible={{ rootMargin: '600px' }}.`);
    }

    const text = readFileSync(file, 'utf8')
      .replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '')
      .replace(/<!--[\s\S]*?-->/g, '');
    const importPattern = /^import\s+([^'"]+?)\s+from\s+['"]([^'"]+)['"];?/gm;
    const body = text.replace(importPattern, '');

    for (const [, clause, source] of text.matchAll(importPattern)) {
      const names = clause
        .replace(/[{}]/g, ',')
        .split(',')
        .map((name) => name.trim().replace(/^type\s+/, '').split(/\s+as\s+/).at(-1))
        .filter(Boolean);

      for (const name of names) {
        // A component's name can also be an ordinary word in the prose, so in a
        // lesson it has to appear as a tag or inside braces.
        const isLessonComponent = file.endsWith('.mdx') && source.includes('/components/');
        const used = isLessonComponent
          ? new RegExp(`<${name}\\b|\\{[^{}]*\\b${name}\\b`)
          : new RegExp(`\\b${name}\\b`);
        if (!used.test(body)) fail(`${toRepoPath(file)} imports ${name} but never uses it.`);
      }
    }
  }
};

// `*.test.ts` files only run when a runner in the same folder imports them.
const checkTestFilesRun = () => {
  const files = walk(path.join(repoRoot, 'tests'));
  for (const file of files.filter((name) => name.endsWith('.test.ts'))) {
    const siblings = files.filter((other) => other !== file && path.dirname(other) === path.dirname(file));
    if (!siblings.some((other) => readFileSync(other, 'utf8').includes(path.basename(file)))) {
      fail(`${toRepoPath(file)} is never run; import it from the run-tests.ts beside it.`);
    }
  }
};

// Styles the design baseline asks new code to avoid. Older simulations still use
// them, so scripts/style-baseline.json records how many each file has. A count may
// fall but not rise. After removing some, or for a deliberate exception, run
// `npm run audit:repo -- --update-styles`; the change then shows up in review.
const styleBaselinePath = path.join(repoRoot, 'scripts', 'style-baseline.json');
const paletteNames =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const styleRules = {
  corners: {
    pattern: /\brounded(?:-[a-z]{1,2})?-(?:[234]xl\b|\[(?!var\()[^\]]+\])/g,
    advice: 'use rounded-[var(--radius-panel)] or rounded-[var(--radius-control)]',
  },
  colours: {
    pattern: new RegExp(
      `\\b(?:bg|text|border|ring|from|to|via|fill|stroke|shadow|divide|outline|decoration|accent)-(?:${paletteNames})-\\d{2,3}\\b`,
      'g',
    ),
    advice: 'use a theme token such as text-[var(--accent-blue)]',
  },
  gradients: {
    pattern: /\bbg-(?:gradient-to|linear|radial|conic)-|\b(?:linear|radial|conic)-gradient\(/g,
    advice: 'use a flat surface from the ladder in docs/design-baseline.md',
  },
  inertClasses: {
    pattern: /\b(?:bg|text|border|ring|ring-offset|fill|stroke|divide|outline)-theme-\w+/g,
    advice: 'these emit no CSS; use bg-[var(--token)]',
  },
};

const checkStyles = () => {
  const counts = {};
  for (const file of walk(path.join(repoRoot, 'src'))) {
    if (!/\.(astro|mdx|tsx|jsx|ts|js|css)$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const [rule, { pattern }] of Object.entries(styleRules)) {
      const count = text.match(pattern)?.length ?? 0;
      if (count > 0) (counts[toRepoPath(file)] ??= {})[rule] = count;
    }
  }

  if (process.argv.includes('--update-styles')) {
    const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
    writeFileSync(styleBaselinePath, `${JSON.stringify(sorted, null, 2)}\n`);
    note('Rewrote scripts/style-baseline.json.');
    return;
  }

  const baseline = JSON.parse(readFileSync(styleBaselinePath, 'utf8'));
  for (const [file, rules] of Object.entries(counts)) {
    for (const [rule, count] of Object.entries(rules)) {
      const allowed = baseline[file]?.[rule] ?? 0;
      if (count > allowed) fail(`${file} has ${count} off-system ${rule} (${allowed} allowed); ${styleRules[rule].advice}.`);
    }
  }
  const improved = Object.entries(baseline).filter(([file, rules]) =>
    Object.entries(rules).some(([rule, allowed]) => (counts[file]?.[rule] ?? 0) < allowed),
  );
  if (improved.length > 0) {
    note(`${improved.length} file(s) have fewer off-system styles than recorded; run \`npm run audit:repo -- --update-styles\` to keep it that way.`);
  }
};

checkPackageManager();
const routeToFile = checkRoutesAndMetadata();
checkInteractiveAnchors(routeToFile);
checkTrackedGeneratedArtifacts();
checkRetiredSimulationFolder();
checkUnplacedImports();
checkTestFilesRun();
checkStyles();

if (errors.length > 0) {
  console.error('Repo audit failed:');
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

for (const message of notes) {
  console.warn(`Note: ${message}`);
}

console.log('Repo audit passed.');
