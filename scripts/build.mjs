import { enhanceSeo } from './seo.mjs';
import { renderClubs, validateClubs } from './clubs.mjs';
import { writeAffiliationAssets } from './affiliations.mjs';
import { renderHomeUpdates } from './home-updates.mjs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'dist');
const sourceSiteUrls = ['https://www.mmasrilanka.lk', 'https://www.mmasrilanka.com', 'https://mmasrilanka.com'];
const defaultSiteUrl = 'https://mmasrilanka.com';
let siteUrl = (process.env.SITE_URL || defaultSiteUrl).replace(/\/$/, '');

let parsedSiteUrl;
try {
  parsedSiteUrl = new URL(siteUrl);
} catch {
  throw new Error('SITE_URL must be a valid HTTPS URL');
}

if (parsedSiteUrl.protocol !== 'https:' || parsedSiteUrl.search || parsedSiteUrl.hash || parsedSiteUrl.username || parsedSiteUrl.password || parsedSiteUrl.pathname !== '/') {
  throw new Error('SITE_URL must be an HTTPS origin without credentials, path, query string or fragment');
}

// Keep production metadata on the primary domain even with a legacy build override.
if (parsedSiteUrl.hostname === 'www.mmasrilanka.com') {
  siteUrl = defaultSiteUrl;
}

const files = [
  'index.html',
  'about.html',
  'programmes.html',
  'events.html',
  'news.html',
  'contact.html',
  'clubs.html',
  'clubs.js',
  'styles.css',
  'script.js',
  'event-details.js',
  'robots.txt',
  'sitemap.xml',
  'site.webmanifest',
  'favicon.png'
];

const clubData = JSON.parse((await readFile(join(root, 'data/clubs.json'), 'utf8')).replace(/^\uFEFF/, ''));
validateClubs(clubData);
for (const club of clubData.clubs) {
  if (club.status === 'approved' && !club.affiliationNumber) throw new Error(`Missing affiliation number for ${club.slug}. Run npm run clubs:assign-affiliations and commit data/clubs.json before building.`);
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

const rightsFooter = (await readFile(join(root, 'scripts/content-rights-footer.html'), 'utf8')).trimEnd();

for (const file of files) {
  const source = join(root, file);
  const destination = join(output, file);
  await mkdir(dirname(destination), { recursive: true });

  if (file.endsWith('.html') || ['robots.txt', 'sitemap.xml'].includes(file)) {
    const contents = await readFile(source, 'utf8');
    const page = file.endsWith('.html')
      ? contents.replace(/^ *<div class="container footer-bottom">.*$/m, () => rightsFooter)
      : contents;
    await writeFile(destination, sourceSiteUrls.reduce((html, origin) => html.replaceAll(origin, siteUrl), page));
  } else {
    await cp(source, destination);
  }
}

const [homeHtml, eventsHtml, programmesHtml] = await Promise.all(
  ['index.html', 'events.html', 'programmes.html'].map(file => readFile(join(output, file), 'utf8'))
);
await writeFile(join(output, 'index.html'), renderHomeUpdates(homeHtml, eventsHtml, programmesHtml, siteUrl));

await cp(join(root, 'assets'), join(output, 'assets'), { recursive: true });
// Package the existing PNG artwork unchanged into a conventional root ICO.
// Keep these favicon URLs stable so crawlers can revisit the same assets.
const iconFrames = await Promise.all(['favicon.png', 'assets/slmmaf-icon-192.png'].map(file => readFile(join(output, file))));
const icoHeader = Buffer.alloc(6 + iconFrames.length * 16);
icoHeader.writeUInt16LE(1, 2);
icoHeader.writeUInt16LE(iconFrames.length, 4);
let iconOffset = icoHeader.length;
for (const [i, png] of iconFrames.entries()) {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  if (width !== height || width < 8 || width > 256) throw new Error('Favicon must be a supported square PNG');
  const entry = 6 + i * 16;
  icoHeader[entry] = width === 256 ? 0 : width;
  icoHeader[entry + 1] = height === 256 ? 0 : height;
  icoHeader.writeUInt16LE(1, entry + 4);
  icoHeader.writeUInt16LE(32, entry + 6);
  icoHeader.writeUInt32LE(png.length, entry + 8);
  icoHeader.writeUInt32LE(iconOffset, entry + 12);
  iconOffset += png.length;
}
await writeFile(join(output, 'favicon.ico'), Buffer.concat([icoHeader, ...iconFrames]));

await cp(join(root, 'src/affiliation-status.mjs'), join(output, 'affiliation-status.mjs'));
const clubTemplate = await readFile(join(output, 'clubs.html'), 'utf8');
const clubSite = renderClubs({ data: clubData, template: clubTemplate, siteUrl });
await writeAffiliationAssets({ clubs: clubSite.clubs, siteUrl, output });
for (const [file, html] of clubSite.pages) {
  const destination = join(output, file);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, html);
}
await rm(join(output, 'clubs.html'));
const pageFiles = new Set([...files.filter(file => file.endsWith('.html') && file !== 'clubs.html'), ...clubSite.pages.keys()]);
for (const file of pageFiles) {
  const destination = join(output, file);
  const html = await readFile(destination, 'utf8');
  const withSnow = html
    .replace(/(src="(?:\/)?script\.js\?v=[^"]+)"/g, '$1&amp;context-menu=off"')
    .replace('</head>', '  <link rel="stylesheet" href="/assets/seasonal-snow.css?v=4">\n</head>')
    .replace('</body>', '  <script src="/assets/seasonal-snow.js?v=2" defer></script>\n</body>');
  await writeFile(destination, enhanceSeo(withSnow, { file, siteUrl, verification: process.env.GOOGLE_SITE_VERIFICATION || '' }));
}
const routes = ['', 'about', 'programmes', 'events', 'news', 'contact', ...clubSite.paths];
await writeFile(join(output, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + routes.map(route => '  <url><loc>' + siteUrl + '/' + route + '</loc></url>').join('\n') + '\n</urlset>\n');
const robots = await readFile(join(root, 'robots.txt'), 'utf8');
await writeFile(join(output, 'robots.txt'), robots.replace(/^Sitemap:.*$/m, 'Sitemap: ' + siteUrl + '/sitemap.xml'));
console.log('Affiliated clubs published: ' + clubSite.count);
console.log(`Cloudflare Workers asset bundle created: ${output}`);
console.log(`Canonical site URL: ${siteUrl}`);
