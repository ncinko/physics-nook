// Runs every test file, a few at a time.
//
//   npm run test:all              everything
//   npm run test:all -- waves     only tests/waves
//
// A test file is any `tests/<area>/*-tests.ts`, so a new one runs without being
// added to a list. Split a slow file into several and they run side by side.
// (`*.test.ts` files are different: a runner in the same folder imports them.)

import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testRoot = path.join(repoRoot, 'tests');
const requested = process.argv.slice(2);

const areas = readdirSync(testRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const unknown = requested.filter((area) => !areas.includes(area));
if (unknown.length > 0) {
  console.error(`No tests for ${unknown.join(', ')}. Areas: ${areas.join(', ')}.`);
  process.exit(1);
}

const queue = areas
  .filter((area) => requested.length === 0 || requested.includes(area))
  .flatMap((area) =>
    readdirSync(path.join(testRoot, area))
      .filter((name) => name.endsWith('-tests.ts'))
      .map((name) => `tests/${area}/${name}`),
  );

if (queue.length === 0) {
  console.error('No test files found.');
  process.exit(1);
}

const run = (file) =>
  new Promise((resolve) => {
    const startedAt = performance.now();
    const output = [];
    const child = spawn(process.execPath, ['--experimental-strip-types', file], { cwd: repoRoot });
    child.stdout.on('data', (chunk) => output.push(chunk));
    child.stderr.on('data', (chunk) => output.push(chunk));
    child.on('error', (error) => output.push(Buffer.from(String(error))));
    child.on('close', (code) => {
      const passed = code === 0;
      const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
      console.log(`${passed ? 'PASS' : 'FAIL'} ${file} ${seconds}s`);
      if (!passed) console.log(Buffer.concat(output).toString());
      resolve({ file, passed });
    });
  });

const total = queue.length;
const results = [];
const worker = async () => {
  while (queue.length > 0) results.push(await run(queue.shift()));
};
// Leave some of the machine free: half its cores, between 2 and 6 at a time.
const workers = Math.max(2, Math.min(6, Math.floor(availableParallelism() / 2)));
await Promise.all(Array.from({ length: workers }, worker));

const failed = results.filter((result) => !result.passed).map((result) => result.file);
if (failed.length > 0) {
  console.error(`\n${failed.length} of ${total} test files failed:\n${failed.map((file) => `- ${file}`).join('\n')}`);
  process.exit(1);
}
console.log(`\nAll ${total} test files passed.`);
