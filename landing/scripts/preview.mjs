import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';

const host = '127.0.0.1';
const port = Number(process.argv[2] ?? 4174);
const origin = `http://${host}:${port}`;
const output = new URL('../dist/', import.meta.url);
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const path = URL.parse(request.url, origin)?.pathname;
  const file = path === '/' ? 'index.html' : path?.slice(1);
  if (!file || !/^[\w./-]+$/.test(file) || file.startsWith('/') || file.split('/').includes('..')) {
    response.writeHead(404).end();
    return;
  }

  const contentType = contentTypes[extname(file)];
  if (!contentType) {
    response.writeHead(404).end();
    return;
  }

  try {
    const body = await readFile(new URL(file, output));
    response.writeHead(200, { 'Content-Type': contentType, 'Content-Length': body.length });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
});

server.listen(port, host, () => console.log(`GASO Document AI — ${origin}`));
