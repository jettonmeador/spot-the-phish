#!/usr/bin/env node
/*
  Tiny static server for local testing (no dependencies).
  The SCORM harness needs http://, not file://: browsers block a framed
  page from reaching window.parent.API across file:// origins.

    node scripts/serve.cjs            # http://localhost:8080
    node scripts/serve.cjs 9000       # another port
*/
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8', '.xsd': 'application/xml; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.zip': 'application/zip'
};

function start(port = 0) {
  const server = http.createServer((req, res) => {
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(root, rel);
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}

module.exports = { start };

if (require.main === module) {
  const port = parseInt(process.argv[2] || '8080', 10);
  start(port).then(s => console.log(`Serving ${root} at http://localhost:${s.address().port}/  (harness: /harness/)`));
}
