// Exportar notas: Markdown, texto simples e PDF (pelo "Salvar como PDF" do sistema).

function inline(node) {
  let out = '';
  node.childNodes.forEach((n) => { out += walk(n); });
  return out;
}

function walk(n) {
  if (n.nodeType === 3) return n.textContent.replace(/​/g, '');
  if (n.nodeType !== 1) return '';
  const t = n.tagName.toLowerCase();
  const kids = () => inline(n);
  switch (t) {
    case 'b': case 'strong': { const s = kids(); return s.trim() ? `**${s}**` : s; }
    case 'i': case 'em': { const s = kids(); return s.trim() ? `*${s}*` : s; }
    case 's': case 'strike': case 'del': { const s = kids(); return s.trim() ? `~~${s}~~` : s; }
    case 'u': return kids();
    case 'a': return `[${kids()}](${n.getAttribute('href') || ''})`;
    case 'br': return '\n';
    case 'hr': return '\n\n---\n\n';
    case 'h1': return `\n\n# ${kids().trim()}\n\n`;
    case 'h2': return `\n\n## ${kids().trim()}\n\n`;
    case 'h3': return `\n\n### ${kids().trim()}\n\n`;
    case 'blockquote': return '\n\n' + kids().trim().split('\n').map((l) => '> ' + l).join('\n') + '\n\n';
    case 'pre': return '\n\n```\n' + n.textContent.replace(/\n$/, '') + '\n```\n\n';
    case 'code': return '`' + n.textContent + '`';
    case 'ul': case 'ol': {
      let i = 0;
      const items = [...n.children].map((li) => {
        i += 1;
        const mark = t === 'ol' ? `${i}.` : '-';
        return `${mark} ${inline(li).trim().replace(/\n/g, '\n  ')}`;
      });
      return '\n\n' + items.join('\n') + '\n\n';
    }
    case 'table': {
      const rows = [...n.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => inline(c).trim().replace(/\|/g, '\\|').replace(/\n/g, ' ')));
      if (!rows.length) return '';
      const w = Math.max(...rows.map((r) => r.length));
      const line = (r) => '| ' + Array.from({ length: w }, (_, i) => r[i] || '').join(' | ') + ' |';
      return '\n\n' + [line(rows[0]), '|' + ' --- |'.repeat(w), ...rows.slice(1).map(line)].join('\n') + '\n\n';
    }
    case 'img': {
      const alt = n.getAttribute('alt') || 'imagem';
      const d = n.dataset.drive;
      return d ? `![${alt}](google-drive:${d})` : `![${alt}](${n.getAttribute('src') || ''})`;
    }
    case 'input': return '';
    case 'div': case 'p': {
      if (n.classList.contains('todo')) {
        const box = n.querySelector('input');
        const txt = (n.querySelector('.tx') ? inline(n.querySelector('.tx')) : kids()).trim();
        return `\n- [${box && box.checked ? 'x' : ' '}] ${txt}\n`;
      }
      return '\n' + kids() + '\n';
    }
    default: return kids();
  }
}

export function htmlToMarkdown(html, title) {
  const doc = new DOMParser().parseFromString('<div id="r">' + html + '</div>', 'text/html');
  const md = walk(doc.getElementById('r'))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return (title ? `# ${title}\n\n` : '') + md + '\n';
}

export function download(name, text, type = 'text/markdown;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}

export function safeName(s) {
  return (s || 'nota').replace(/[\\/:*?"<>|\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'nota';
}

// Abre a janela de impressão só com a nota; lá o usuário escolhe "Salvar como PDF".
export function printNote(title, bodyEl) {
  let area = document.getElementById('print-area');
  if (!area) {
    area = document.createElement('div');
    area.id = 'print-area';
    document.body.appendChild(area);
  }
  area.innerHTML = '';
  const h = document.createElement('h1');
  h.textContent = title || 'Sem título';
  const c = bodyEl.cloneNode(true);
  c.removeAttribute('id');
  c.removeAttribute('contenteditable');
  area.append(h, c);
  const prev = document.title;
  document.title = safeName(title);
  const done = () => { area.innerHTML = ''; document.title = prev; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}
