// Anexos no Google Drive do próprio usuário (usa o espaço do plano Google dele).
// Escopo drive.file: o app só enxerga os arquivos que ele mesmo criou, dentro da pasta "Anotaí".
import { Sync } from './sync.js';

const API = 'https://www.googleapis.com/drive/v3/files';
const UP = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'Anotaí';
const CHUNK = 8 * 1024 * 1024; // múltiplo de 256 KB, exigência do Drive
const SMALL = 5 * 1024 * 1024;

async function call(url, opt = {}) {
  const t = Sync.driveToken();
  if (!t) throw new Error('DRIVE_AUTH');
  const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + t } });
  if (r.status === 401) { Sync.clearToken(); throw new Error('DRIVE_AUTH'); }
  if (!r.ok) throw new Error('Google Drive (' + r.status + '): ' + (await r.text().catch(() => '')).slice(0, 200));
  return r;
}

function folderKey() {
  const u = Sync.user();
  return 'anotai.driveFolder.' + (u ? u.uid : 'x');
}

async function folderId(force = false) {
  if (!force) { try { const c = localStorage.getItem(folderKey()); if (c) return c; } catch (_) {} }
  const q = encodeURIComponent(`name='${FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const r = await (await call(`${API}?q=${q}&fields=files(id)&spaces=drive`)).json();
  let id = r.files && r.files[0] && r.files[0].id;
  if (!id) {
    const c = await (await call(`${API}?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
    })).json();
    id = c.id;
  }
  try { localStorage.setItem(folderKey(), id); } catch (_) {}
  return id;
}

export const Drive = {
  ready: () => Sync.driveReady(),

  async upload(file, onProgress) {
    let parent = await folderId();
    try { return await this._upload(file, parent, onProgress); }
    catch (e) {
      if (!/\(404\)/.test(e.message || '')) throw e;
      parent = await folderId(true); // pasta apagada/movida: recria e tenta de novo
      return this._upload(file, parent, onProgress);
    }
  },

  async _upload(file, parent, onProgress) {
    const type = file.type || 'application/octet-stream';
    const meta = { name: file.name, parents: [parent] };

    if (file.size <= SMALL) {
      const b = 'anotai' + Math.random().toString(36).slice(2);
      const body = new Blob([
        `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
        `--${b}\r\nContent-Type: ${type}\r\n\r\n`, file, `\r\n--${b}--`,
      ]);
      const r = await call(`${UP}?uploadType=multipart&fields=id,name,size`, {
        method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body,
      });
      if (onProgress) onProgress(100);
      return r.json();
    }

    // arquivos grandes: envio em partes (retomável)
    const init = await call(`${UP}?uploadType=resumable&fields=id,name,size`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': type,
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify(meta),
    });
    const session = init.headers.get('Location');
    if (!session) throw new Error('O Drive não devolveu o endereço de envio.');
    let start = 0;
    while (start < file.size) {
      const end = Math.min(start + CHUNK, file.size);
      let res;
      for (let tentativa = 0; ; tentativa++) {
        try {
          res = await fetch(session, {
            method: 'PUT',
            headers: { 'Content-Range': `bytes ${start}-${end - 1}/${file.size}` },
            body: file.slice(start, end),
          });
          if (res.status === 200 || res.status === 201 || res.status === 308) break;
          throw new Error('Drive ' + res.status);
        } catch (e) {
          if (tentativa >= 3) throw e;
          await new Promise((ok) => setTimeout(ok, 1500 * (tentativa + 1)));
        }
      }
      start = end;
      if (onProgress) onProgress(Math.round((start / file.size) * 100));
      if (res.status === 200 || res.status === 201) return res.json();
    }
    throw new Error('Envio incompleto.');
  },

  async listBackups() {
    let parent = await folderId();
    const q = encodeURIComponent(`'${parent}' in parents and name contains 'anotai-backup' and trashed=false`);
    try {
      const r = await (await call(`${API}?q=${q}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc&pageSize=20&spaces=drive`)).json();
      return r.files || [];
    } catch (e) {
      if (!/\(404\)/.test(e.message || '')) throw e;
      parent = await folderId(true);
      const q2 = encodeURIComponent(`'${parent}' in parents and name contains 'anotai-backup' and trashed=false`);
      const r = await (await call(`${API}?q=${q2}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc&pageSize=20&spaces=drive`)).json();
      return r.files || [];
    }
  },

  async blob(id) {
    const r = await call(`${API}/${encodeURIComponent(id)}?alt=media`);
    return r.blob();
  },

  async remove(id) {
    await call(`${API}/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};
