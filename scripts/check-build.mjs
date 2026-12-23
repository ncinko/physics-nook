// Checks the built site in dist/. Run it after `npm run build`.
//
// - A draft (`noindex`) page is not in the sitemap or the Interactives catalog.
// - Every page in the sitemap exists and can be reached by a link.
// - Links between pages point at a page, and a heading or anchor, that exists.
// - Every page has exactly one <main>, and its social image is a real file.
// - Every page in the sitemap has exactly one <h1>.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(repoRoot, 'dist');

if (!existsSync(path.join(dist, 'sitemap.xml'))) {
  console.error('dist/ has no built site. Run `npm run build` first.');
  process.exit(1);
}

const errors = [];
const cleanPath = (value) => value.replace(/\/index\.html$|\.html$/, '').replace(/\/+$/, '') || '/';

const pages = new Map();
for (const name of readdirSync(dist, { recursive: true })) {
  const file = name.replaceAll('\\', '/');
  if (!file.endsWith('.html')) continue;
  const html = readFileSync(path.join(dist, file), 'utf8');
  // Skip static HTML that isn't one of the site's own pages.
  if (!/<link rel="canonical"/.test(html)) continue;
  pages.set(cleanPath(`/${file}`), {
    html,
    draft: /<meta name="robots" content="noindex/.test(html),
    ids: new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1])),
    links: [...html.matchAll(/<a\s[^>]*?href="([^"]+)"/g)].map((match) => match[1].replaceAll('&amp;', '&')),
  });
}

const sitemap = new Set(
  [...readFileSync(path.join(dist, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) =>
    cleanPath(new URL(match[1]).pathname),
  ),
);

const linked = new Set(['/']);
for (const [route, page] of pages) {
  for (const href of page.links) {
    if (!href.startsWith('/') && !href.startsWith('#')) continue;
    const url = new URL(href, `https://site.invalid${route}`);
    if (url.origin !== 'https://site.invalid') continue;
    const target = cleanPath(url.pathname);
    if (target !== route && !page.draft) linked.add(target);

    const targetPage = pages.get(target);
    if (!targetPage) {
      if (!existsSync(path.join(dist, decodeURIComponent(url.pathname)))) {
        errors.push(`${route} links to ${href}, which does not exist.`);
      }
      continue;
    }
    const anchor = decodeURIComponent(url.hash.slice(1));
    if (anchor && !targetPage.ids.has(anchor)) {
      errors.push(`${route} links to ${href}, but that page has nothing with id "${anchor}".`);
    }
    if (route === '/interactives' && targetPage.draft && target !== route) {
      errors.push(`${target} is a draft but is listed in the Interactives catalog.`);
    }
  }

  if (page.draft && sitemap.has(route)) errors.push(`${route} is a draft but is in the sitemap.`);
  const mains = page.html.match(/<main[\s>]/g)?.length ?? 0;
  if (mains !== 1) errors.push(`${route} has ${mains} <main> elements; it needs exactly one.`);
  const titles = page.html.match(/<h1[\s>]/g)?.length ?? 0;
  if (sitemap.has(route) && titles !== 1) errors.push(`${route} has ${titles} <h1> elements; it needs exactly one.`);
  const image = page.html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  if (!image) errors.push(`${route} has no social image.`);
  else if (!/\.(png|jpe?g)$/.test(image) || !existsSync(path.join(dist, new URL(image).pathname))) {
    errors.push(`${route} has a social image that is missing or not a PNG or JPEG: ${image}`);
  }
}

for (const route of sitemap) {
  if (!pages.has(route)) errors.push(`${route} is in the sitemap but was not built.`);
  else if (!linked.has(route)) errors.push(`${route} is in the sitemap but no page links to it.`);
}

if (errors.length > 0) {
  console.error('Built site check failed:');
  for (const error of new Set(errors)) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`Built site check passed (${pages.size} pages, ${sitemap.size} in the sitemap).`);
