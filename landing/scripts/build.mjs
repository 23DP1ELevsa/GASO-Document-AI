import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const template = new URL('../index.html', import.meta.url);
const assets = new URL('../public/', import.meta.url);
const destination = new URL('../dist/', import.meta.url);
const releasePath = /^\/[^/]+\/[^/]+\/releases\/(?:download\/[^/]+|latest\/download)\/[^/]+\.apk$/i;
const downloadButton = /<button class="download-button" type="button" disabled>([\s\S]*?)<\/button>/;

try {
  process.loadEnvFile(new URL('../.env.local', import.meta.url));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

function parseApkUrl(value) {
  if (!value) return null;

  const url = URL.parse(value);
  if (
    url?.origin === 'https://github.com' &&
    !url.username &&
    !url.password &&
    releasePath.test(url.pathname)
  ) {
    return url.href;
  }

  return null;
}

let html = await readFile(template, 'utf8');
if (!downloadButton.test(html)) {
  throw new Error('The APK download button is missing from index.html.');
}

const configuredUrl = process.env.APK_URL?.trim();
const apkUrl = parseApkUrl(configuredUrl);

if (apkUrl) {
  const href = apkUrl.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  html = html.replace(downloadButton, (_, content) => `<a class="download-button" href="${href}">${content}</a>`);
} else if (configuredUrl) {
  console.warn('APK_URL must be a direct HTTPS link to a GitHub Releases APK. The download button is disabled.');
}

await rm(destination, { recursive: true, force: true });
await mkdir(destination, { recursive: true });
await cp(assets, destination, { recursive: true });
await writeFile(new URL('index.html', destination), html);

console.log('Cloudflare Pages build written to dist/.');
