// Eklenen belgelerin içindeki yazıyı çıkarır: PDF, Word, Excel, PowerPoint, OpenDocument.
// Office dosyaları aslında birer zip'tir; içindeki XML okunur, belge bu bilgisayardan çıkmaz.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import express from 'express';
import { readPdf } from './pdf.js';
import { UPLOADS_DIR } from './store.js';

export const DOC_EXTS = new Set(['.pdf', '.docx', '.xlsx', '.pptx', '.odt', '.ods', '.odp']);
const OLD = { '.doc': '.docx', '.xls': '.xlsx', '.ppt': '.pptx' };
export const MAX_BYTES = 60 * 1024 * 1024;
const MAX_ENTRY = 120e6;
const MAX_TEXT = 4e6;

/** Zip içindeki dosyalar; içerik istenince açılır. */
function unzip(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Dosya açılamadı; bozuk ya da parolalı olabilir.');
  const files = new Map();
  let at = buf.readUInt32LE(end + 16);
  for (let i = buf.readUInt16LE(end + 10); i > 0 && buf.readUInt32LE(at) === 0x02014b50; i--) {
    const [method, size, nameLen, extra, comment, offset] = [buf.readUInt16LE(at + 10), buf.readUInt32LE(at + 20), buf.readUInt16LE(at + 28), buf.readUInt16LE(at + 30), buf.readUInt16LE(at + 32), buf.readUInt32LE(at + 42)];
    files.set(buf.toString('utf8', at + 46, at + 46 + nameLen), { method, size, offset });
    at += 46 + nameLen + extra + comment;
  }
  return {
    names: [...files.keys()],
    text(name) {
      const f = files.get(name);
      if (!f) return '';
      const start = f.offset + 30 + buf.readUInt16LE(f.offset + 26) + buf.readUInt16LE(f.offset + 28);
      const data = buf.subarray(start, start + f.size);
      return (f.method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: MAX_ENTRY })).toString('utf8');
    }
  };
}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (name ? ENTITIES[name] ?? all : String.fromCodePoint(parseInt(hex || dec, hex ? 16 : 10))));
const plain = (xml) => decode(xml.replace(/<[^>]*>/g, ''));
const attr = (tag, name) => decode(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] || '');
/** Belgedeki sırayla `<tag …>…</tag>` parçaları (iç içe olmayan etiketler için). */
const each = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g'))].map((m) => ({ head: m[0].slice(0, m[0].indexOf('>') + 1), body: m[1] || '' }));
const tidy = (text) => text.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

/** Paragraf ve tablolar sırayla: hücreler " | " ile, satırlar alt alta. */
function wordText(xml) {
  return tidy(
    decode(
      xml
        .replace(/<w:(?:del|moveFrom)\s[\s\S]*?<\/w:(?:del|moveFrom)>|<w:instrText[\s\S]*?<\/w:instrText>|<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '')
        .replace(/\s*\n\s*/g, ' ')
        .replace(/<w:pStyle w:val="(?:Heading|Balk|Ba[^"]*k)(\d)"[^>]*>/g, (_, n) => `${'#'.repeat(Number(n))} `)
        .replace(/<w:numPr>/g, '- ')
        .replace(/<w:tab\/>|<w:tab\s[^>]*\/>(?!\s*<\/w:tabs>|\s*<w:tab\s)/g, '\t')
        .replace(/<w:(?:br|cr)[^>]*\/>/g, '\n')
        // Hücre içindeki paragraflar satırı bölmesin
        .replace(/<w:tc>[\s\S]*?<\/w:tc>/g, (cell) => `${cell.replace(/<\/w:p>(?=[\s\S]*<\/w:p>)/g, ' ').replace(/<\/w:p>/g, '')} | `)
        .replace(/ \| (?=<\/w:tr>)/g, '')
        .replace(/<\/w:p>|<\/w:tr>/g, '\n')
        .replace(/<[^>]*>/g, '')
    )
  );
}

/** Excel tarihleri gün sayısı olarak tutar; okunur tarihe çevirir. */
function excelDate(serial, format) {
  const d = new Date(Math.round((serial - 25569) * 86400) * 1000);
  if (Number.isNaN(d.getTime())) return String(serial);
  const [day, time] = d.toISOString().slice(0, 16).split('T');
  const hasDay = /[dy]/i.test(format);
  const hasTime = /[hs]/i.test(format);
  return [hasDay || !hasTime ? day.split('-').reverse().join('.') : '', hasTime ? time : ''].filter(Boolean).join(' ');
}

function sheetText(zip) {
  const shared = each(zip.text('xl/sharedStrings.xml'), 'si').map((s) => each(s.body.replace(/<rPh[\s\S]*?<\/rPh>/g, ''), 't').map((t) => plain(t.body)).join(''));
  const styles = zip.text('xl/styles.xml');
  const formats = new Map([...styles.matchAll(/<numFmt\s[^>]*>/g)].map((m) => [attr(m[0], 'numFmtId'), attr(m[0], 'formatCode').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')]));
  for (const [ids, f] of [[[14, 15, 16, 17], 'd.m.y'], [[18, 19, 20, 21, 45, 46, 47], 'h:m'], [[22], 'd.m.y h:m']]) ids.forEach((id) => formats.set(String(id), f));
  const cellFormats = [...(/<cellXfs[\s\S]*?<\/cellXfs>/.exec(styles)?.[0] || '').matchAll(/<xf\s[^>]*>/g)].map((m) => formats.get(attr(m[0], 'numFmtId')) || '');
  const links = new Map([...zip.text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')]));
  const sheets = [...zip.text('xl/workbook.xml').matchAll(/<sheet\s[^>]*>/g)].map((m) => ({ name: attr(m[0], 'name'), file: links.get(attr(m[0], 'r:id')) || '' }));

  return sheets.map(({ name, file }) => {
    const rows = each(zip.text(file.startsWith('/') ? file.slice(1) : `xl/${file}`), 'row').map(({ body }) => {
      const cells = [];
      for (const c of each(body, 'c')) {
        const letters = /^[A-Z]+/.exec(attr(c.head, 'r'))?.[0];
        const col = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : cells.length;
        const type = attr(c.head, 't');
        const raw = type === 'inlineStr' ? each(c.body, 't').map((t) => plain(t.body)).join('') : plain(each(c.body, 'v')[0]?.body || '');
        const format = cellFormats[Number(attr(c.head, 's'))] || '';
        if (col < 200) cells[col] = type === 's' ? shared[Number(raw)] ?? '' : type === 'b' ? (raw === '1' ? 'DOĞRU' : 'YANLIŞ') : raw !== '' && (!type || type === 'n') && /[dmyhs]/i.test(format.replace(/General|Red|Black/gi, '')) ? excelDate(Number(raw), format) : raw;
      }
      return Array.from(cells, (v) => String(v ?? '').replace(/\s*\n\s*/g, ' ')).join(' | ').replace(/[ |]+$/, '');
    });
    return `[Sayfa: ${name}]\n${rows.filter(Boolean).join('\n')}`;
  });
}

const slideText = (xml) => tidy(each(xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, ''), 'a:p').map((p) => decode(p.body.replace(/<a:br\s*\/?>/g, '\n').replace(/<[^>]*>/g, ''))).join('\n'));
const number = (name) => Number(/(\d+)\.xml$/.exec(name)?.[1] || 0);

function openText(xml) {
  return tidy(
    decode(
      xml
        .replace(/^[\s\S]*?<office:body>/, '')
        .replace(/<text:tracked-changes>[\s\S]*?<\/text:tracked-changes>/g, '')
        .replace(/\s*\n\s*/g, '')
        .replace(/<text:(?:tab|s)(?:\s[^>]*)?\/>/g, ' ')
        .replace(/<text:line-break\/>/g, '\n')
        .replace(/<table:table-row[\s\S]*?<\/table:table-row>/g, (row) => `${each(row, 'table:table-cell').flatMap((c) => Array(Math.min(50, Number(attr(c.head, 'table:number-columns-repeated')) || 1)).fill(plain(c.body.replace(/<\/text:p>(?=.)/g, ' ')).trim())).join(' | ').replace(/[ |]+$/, '')}\n`)
        .replace(/<table:table\s[^>]*table:name="([^"]*)"[^>]*>|<draw:page\s[^>]*draw:name="([^"]*)"[^>]*>/g, (_, t, s) => `\n[Sayfa: ${t || s}]\n`)
        .replace(/<\/text:(?:p|h)>/g, '\n')
        .replace(/<[^>]*>/g, '')
    )
  );
}

/** Belgenin yazısı → { text, pages }. Adın uzantısına göre okur. */
export function readDocument(buffer, name) {
  const ext = path.extname(name).toLowerCase();
  if (OLD[ext]) throw new Error(`Eski ${ext} biçimi okunamıyor. Dosyayı açıp ${OLD[ext]} olarak kaydet, onu ekle.`);
  if (!DOC_EXTS.has(ext)) throw new Error('Bu dosya türü okunamıyor.');
  if (ext === '.pdf') return readPdf(buffer);
  const zip = unzip(buffer);
  let parts;
  if (ext === '.docx') {
    const notes = wordText(zip.text('word/footnotes.xml'));
    parts = [wordText(zip.text('word/document.xml')), notes && `[Dipnotlar]\n${notes}`];
  } else if (ext === '.xlsx') parts = sheetText(zip);
  else if (ext === '.pptx') {
    const slides = zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => number(a) - number(b));
    parts = slides.map((n, i) => `[Slayt ${i + 1}]\n${slideText(zip.text(n))}`);
  } else parts = [openText(zip.text('content.xml'))];
  const text = parts.filter(Boolean).join('\n\n');
  if (!text.replace(/\[[^\]]*\]|\s/g, '')) throw new Error('Belgede okunacak yazı bulunamadı.');
  return { text, pages: ext === '.docx' || ext === '.odt' ? 0 : parts.length };
}

/** Diskteki dosyanın yazısı; düz metinse olduğu gibi. */
export function fileText(file) {
  return DOC_EXTS.has(path.extname(file).toLowerCase()) ? readDocument(fs.readFileSync(file), file).text : fs.readFileSync(file, 'utf8');
}

const refPath = (ref) => (/^[\da-f]{24}$/.test(ref || '') ? path.join(UPLOADS_DIR, `${ref}.txt`) : '');

/** Sohbete eklenen dosyanın metni diskte durur; sohbet onu numarasıyla hatırlar, pencere kapansa da kaybolmaz. */
function keepText(text) {
  const ref = crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.writeFileSync(refPath(ref), text);
  return ref;
}

/** Numarayla gelen ekleri metniyle doldurur. */
export function loadTexts(attachments = []) {
  return attachments.flatMap((a) => {
    if (a.kind !== 'text' || a.content) return a;
    const file = refPath(a.ref);
    if (!file || !fs.existsSync(file)) {
      if (a.earlier) return []; // başka bilgisayardan taşınan sohbet
      throw new Error(`Ekli dosya artık bulunamıyor: ${a.name}. Yeniden ekleyip gönder.`);
    }
    return { ...a, content: fs.readFileSync(file, 'utf8'), path: file };
  });
}

function readAttachment(data, name) {
  const ext = path.extname(name).toLowerCase();
  if (DOC_EXTS.has(ext) || OLD[ext]) return readDocument(data, name);
  if (data.subarray(0, 4096).includes(0)) throw new Error('Metin ya da görsel değil.');
  return { text: data.toString('utf8'), pages: 0 };
}

export function registerDocuments(app) {
  app.post('/api/documents/read', express.raw({ type: () => true, limit: MAX_BYTES }), (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Error('Dosya boş.');
      const { text, pages } = readAttachment(req.body, String(req.query.name || ''));
      res.json({ ref: keepText(text.slice(0, MAX_TEXT)), chars: text.length, pages });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
}
