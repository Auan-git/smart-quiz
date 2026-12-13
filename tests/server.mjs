import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

// Serve just the application and DOCX fixtures on a loopback-only, ephemeral port.
export async function serveApp() {
  const mime = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'};
  const root = new URL('../', import.meta.url);
  const app = createServer(async (req, res) => {
    try {
      const path = req.url === '/' ? 'index.html' : decodeURIComponent(req.url.slice(1));
      if (!/^(?:index\.html|questions\.js|(?:听力|阅读)\.docx|(?:js|styles|assets)\/[a-z/]+\.(?:js|css|svg))$/.test(path)) throw Error();
      const data = await readFile(new URL(path, root));
      res.writeHead(200, {'Content-Type':mime[extname(path)] || 'application/octet-stream'});
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  app.unref();
  return 'http://127.0.0.1:' + app.address().port + '/';
}
