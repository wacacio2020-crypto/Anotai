import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const wwwDir = path.join(__dirname, 'www');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const app = express();
app.disable('x-powered-by');

app.use(
  express.static(wwwDir, {
    index: 'index.html',
    setHeaders(res, filePath) {
      if (filePath.endsWith('.webmanifest')) {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      } else if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  })
);

app.use((req, res, next) => {
  if ((req.method === 'GET' || req.method === 'HEAD') && !path.extname(req.path)) {
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(path.join(wwwDir, 'index.html'));
  }
  return next();
});

app.listen(PORT, HOST, () => {
  console.log(`Anotaí serving www/ at http://${HOST}:${PORT}`);
});
