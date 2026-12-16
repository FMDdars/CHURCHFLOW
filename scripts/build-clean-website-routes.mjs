import fs from 'node:fs/promises';
import path from 'node:path';

const siteDir = path.resolve('website');
const siteBase = (process.env.CHURCHFLOW_SITE_BASE || '/CHURCHFLOW/').replace(/^\/+/, '/').replace(/\/+$/, '/');
const canonicalOrigin = (process.env.CHURCHFLOW_CANONICAL_ORIGIN || 'https://fmddars.github.io').replace(/\/$/, '');
const pages = {
  'pro.html': 'pro',
  'support.html': 'support',
  'account.html': 'account',
  'privacy.html': 'privacy',
  'terms.html': 'terms',
  'remote-controller.html': 'remote-controller',
  'admin.html': 'admin',
  'gmail-connect.html': 'gmail-connect'
};
const rootUrl = siteBase;
const routeUrl = (slug) => siteBase + slug + '/';

function rewriteHtmlLinks(html) {
  return html.replace(/\b(href|action)=(["'])(.*?)\2/gi, (match, attribute, quote, rawValue) => {
    const value = rawValue.trim();
    if (!value || value.startsWith('#') || /^(?:[a-z][a-z\d+.-]*:|\/\/|\/)/i.test(value)) return match;
    if (value === './' || value === './index.html') return attribute + '=' + quote + rootUrl + quote;
    const normalized = value.replace(/^\.\//, '');
    const pageMatch = normalized.match(/^([^?#]+\.html)([?#].*)?$/i);
    if (!pageMatch) return match;
    const filename = pageMatch[1].toLowerCase();
    const target = filename === 'index.html' ? rootUrl : (pages[filename] ? routeUrl(pages[filename]) : null);
    return target ? attribute + '=' + quote + target + (pageMatch[2] || '') + quote : match;
  });
}

function nestedAssetPaths(html) {
  return html.replace(/\b(href|src|action)=(["'])(.*?)\2/gi, (match, attribute, quote, rawValue) => {
    const value = rawValue.trim();
    if (!value || value.startsWith('#') || /^(?:[a-z][a-z\d+.-]*:|\/\/|\/|\.\.\/)/i.test(value)) return match;
    const relative = value.startsWith('./') ? value.slice(2) : value;
    return attribute + '=' + quote + '../' + relative + quote;
  });
}

function withCanonical(html, canonicalUrl) {
  const tag = '<link rel="canonical" href="' + canonicalUrl + '">';
  const clean = html.replace(/\s*<link\s+rel=["']canonical["'][^>]*>/gi, '');
  if (!/<head\b[^>]*>/i.test(clean)) throw new Error('HTML page is missing its head element.');
  return clean.replace(/(<head\b[^>]*>)/i, '$1\n  ' + tag);
}

await fs.access(path.join(siteDir, 'index.html'));
const sourcePages = new Map();
for (const filename of Object.keys(pages)) {
  sourcePages.set(filename, await fs.readFile(path.join(siteDir, filename), 'utf8'));
}

for (const [filename, source] of sourcePages) {
  const slug = pages[filename];
  const cleanSource = rewriteHtmlLinks(source);
  const routeHtml = withCanonical(nestedAssetPaths(cleanSource), canonicalOrigin + routeUrl(slug));
  const routeDir = path.join(siteDir, slug);
  await fs.mkdir(routeDir, { recursive: true });
  await fs.writeFile(path.join(routeDir, 'index.html'), routeHtml, 'utf8');

  const target = routeUrl(slug);
  const redirectHtml = '<!doctype html>\n<html lang="en">\n<head>\n' +
    '<meta charset="utf-8">\n<meta name="robots" content="noindex">\n' +
    '<link rel="canonical" href="' + canonicalOrigin + target + '">\n' +
    '<meta http-equiv="refresh" content="0;url=' + target + '">\n' +
    '<title>Page moved — ChurchFlow</title>\n' +
    '<script>location.replace(' + JSON.stringify(target) + ' + location.search + location.hash);</script>\n' +
    '</head>\n<body><p>This page has moved to <a href="' + target + '">' + target + '</a>.</p></body>\n</html>\n';
  await fs.writeFile(path.join(siteDir, filename), redirectHtml, 'utf8');
}

const indexPath = path.join(siteDir, 'index.html');
const indexHtml = rewriteHtmlLinks(await fs.readFile(indexPath, 'utf8'));
await fs.writeFile(indexPath, withCanonical(indexHtml, canonicalOrigin + rootUrl), 'utf8');

const sitemapUrls = [canonicalOrigin + rootUrl].concat(Object.values(pages).map(routeUrl).map(url => canonicalOrigin + url));
const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  sitemapUrls.map(url => '  <url><loc>' + url + '</loc></url>').join('\n') +
  '\n</urlset>\n';
await fs.writeFile(path.join(siteDir, 'sitemap.xml'), sitemap, 'utf8');
await fs.writeFile(path.join(siteDir, 'robots.txt'), 'User-agent: *\nAllow: /\nSitemap: ' + canonicalOrigin + siteBase + 'sitemap.xml\n', 'utf8');

for (const slug of Object.values(pages)) {
  const html = await fs.readFile(path.join(siteDir, slug, 'index.html'), 'utf8');
  if (!/<link\s+rel="canonical"/i.test(html)) throw new Error('Missing canonical URL for /' + slug + '/');
  if (!html.includes('../styles.css')) throw new Error('Missing parent-relative stylesheet in /' + slug + '/');
  if (/\b(?:href|src|action)=["'](?!https?:|mailto:|tel:|#|\/)[^"']+\.html(?:[?#][^"']*)?["']/i.test(html)) {
    throw new Error('Legacy .html link remains in /' + slug + '/');
  }
}
console.log('Built ' + Object.keys(pages).length + ' clean website routes under ' + siteBase);
