// PDF'in içindeki yazıyı çıkarır. Çizim yapmaz: sayfaların metin komutlarını okur, harfleri yazı tipinin
// kendi tablosuyla Unicode'a çevirir, satır ve boşlukları konumlardan kurar.
import zlib from 'node:zlib';

const SPACE = /[\0\t\n\f\r ]/;
const DELIM = /[()<>[\]{}/%]/;
const MAX_STREAM = 80e6;

class Ref {
  constructor(num) {
    this.num = num;
  }
}
class Name {
  constructor(text) {
    this.text = text;
  }
}
class Op {
  constructor(text) {
    this.text = text;
  }
}
const nameOf = (v) => (v instanceof Name ? v.text : '');
const isDict = (v) => v instanceof Map;

/** PDF söz dizimi; hem nesneler hem sayfa komutları bununla okunur. Metinler latin1: her karakter bir bayt. */
class Lexer {
  constructor(src, pos = 0) {
    this.src = src;
    this.pos = pos;
  }
  skip() {
    const { src } = this;
    for (; this.pos < src.length; this.pos++) {
      const c = src[this.pos];
      if (c === '%') while (this.pos < src.length && !/[\r\n]/.test(src[this.pos])) this.pos++;
      else if (!SPACE.test(c)) return;
    }
  }
  /** Sıradaki değer; bitince undefined, kapanış işaretlerinde Op döner. */
  next() {
    this.skip();
    const { src } = this;
    if (this.pos >= src.length) return undefined;
    const c = src[this.pos];
    if (c === '/') {
      const start = ++this.pos;
      while (this.pos < src.length && !SPACE.test(src[this.pos]) && !DELIM.test(src[this.pos])) this.pos++;
      return new Name(src.slice(start, this.pos).replace(/#([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))));
    }
    if (c === '(') return this.string();
    if (c === '[') {
      this.pos++;
      const list = [];
      for (let v; (v = this.value()) !== undefined && !(v instanceof Op && v.text === ']'); ) list.push(v);
      return list;
    }
    if (c === '<') {
      if (src[this.pos + 1] === '<') {
        this.pos += 2;
        const map = new Map();
        for (let k; (k = this.next()) instanceof Name; ) {
          const v = this.value();
          if (v === undefined || (v instanceof Op && v.text === '>>')) break;
          map.set(k.text, v);
        }
        return map;
      }
      const end = src.indexOf('>', this.pos);
      const hex = src.slice(this.pos + 1, end < 0 ? src.length : end).replace(/[^\da-f]/gi, '');
      this.pos = end < 0 ? src.length : end + 1;
      return Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex').toString('latin1');
    }
    if (c === '>' && src[this.pos + 1] === '>') {
      this.pos += 2;
      return new Op('>>');
    }
    if (DELIM.test(c)) {
      this.pos++;
      return new Op(c);
    }
    const start = this.pos;
    while (this.pos < src.length && !SPACE.test(src[this.pos]) && !DELIM.test(src[this.pos])) this.pos++;
    const word = src.slice(start, this.pos);
    if (/^[+-]?(\d+\.?\d*|\.\d+)/.test(word)) return parseFloat(word);
    return word === 'true' ? true : word === 'false' ? false : word === 'null' ? null : new Op(word);
  }
  /** next() gibi, ama "12 0 R" biçimindeki göndermeleri tanır. */
  value() {
    const v = this.next();
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) return v;
    const m = /^[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+R(?![^\0\t\n\f\r ()<>[\]{}/%])/.exec(this.src.slice(this.pos, this.pos + 24));
    if (!m) return v;
    this.pos += m[0].length;
    return new Ref(v);
  }
  string() {
    const { src } = this;
    let out = '';
    let depth = 0;
    while (this.pos < src.length) {
      const c = src[this.pos++];
      if (c === '\\') {
        const n = src[this.pos++];
        const octal = /^[0-7]{1,3}/.exec(src.slice(this.pos - 1, this.pos + 2));
        if (octal) {
          this.pos += octal[0].length - 1;
          out += String.fromCharCode(parseInt(octal[0], 8) & 255);
        } else if (n === '\r') {
          if (src[this.pos] === '\n') this.pos++;
        } else if (n !== '\n') out += { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[n] ?? n ?? '';
      } else if (c === '(') {
        if (depth++) out += c;
      } else if (c === ')') {
        if (--depth === 0) break;
        out += c;
      } else out += c;
    }
    return out;
  }
}

const inflate = (data) => {
  const opts = { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: MAX_STREAM };
  try {
    return zlib.inflateSync(data, opts);
  } catch (err) {
    if (err.code === 'ERR_BUFFER_TOO_LARGE') throw err;
    return zlib.inflateRawSync(data.subarray(2), opts);
  }
};

function ascii85(data) {
  const out = [];
  let group = [];
  const flush = (n) => {
    const v = group.reduce((a, d) => a * 85 + d, 0);
    out.push(...[v >>> 24, v >>> 16, v >>> 8, v].map((b) => b & 255).slice(0, n));
    group = [];
  };
  for (const b of data) {
    if (b === 126) break;
    if (b === 122 && !group.length) out.push(0, 0, 0, 0);
    else if (b >= 33 && b <= 117 && group.push(b - 33) === 5) flush(4);
  }
  if (group.length > 1) {
    const n = group.length - 1;
    while (group.length < 5) group.push(84);
    flush(n);
  }
  return Buffer.from(out);
}

function lzw(data, early) {
  const out = [];
  let table = [];
  let size = 9;
  let prev = null;
  let bits = 0;
  let count = 0;
  const reset = () => {
    table = Array.from({ length: 258 }, (_, i) => [i]);
    size = 9;
    prev = null;
  };
  reset();
  for (const byte of data) {
    bits = (bits << 8) | byte;
    count += 8;
    if (count < size) continue;
    count -= size;
    const code = (bits >>> count) & ((1 << size) - 1);
    bits &= (1 << count) - 1;
    if (code === 257) break;
    if (code === 256) {
      reset();
      continue;
    }
    const entry = table[code] || (prev ? [...prev, prev[0]] : []);
    for (const b of entry) out.push(b);
    if (prev) table.push([...prev, entry[0]]);
    prev = entry;
    if (table.length + early >= 1 << size && size < 12) size++;
  }
  return Buffer.from(out);
}

/** PNG satır tahminini geri alır (nesne depolarında kullanılır). */
function unpredict(data, columns) {
  const row = columns + 1;
  const out = Buffer.alloc(Math.floor(data.length / row) * columns);
  for (let r = 0; r * row + row <= data.length; r++) {
    const type = data[r * row];
    for (let i = 0; i < columns; i++) {
      const left = i ? out[r * columns + i - 1] : 0;
      const up = r ? out[(r - 1) * columns + i] : 0;
      const corner = i && r ? out[(r - 1) * columns + i - 1] : 0;
      const p = left + up - corner;
      const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
      const guess = [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][type] || 0;
      out[r * columns + i] = data[r * row + 1 + i] + guess;
    }
  }
  return out;
}

class Pdf {
  constructor(buffer) {
    this.buf = buffer;
    this.src = buffer.toString('latin1');
    this.objects = new Map(); // no → değer ya da { dict, start, length }
    this.scan();
  }
  get(v) {
    for (let i = 0; v instanceof Ref && i < 20; i++) v = this.objects.get(v.num);
    return v;
  }
  /** Sözlükten (ya da akışın sözlüğünden) alan okur. */
  key(v, name) {
    const o = this.get(v);
    return this.get(isDict(o) ? o.get(name) : o?.dict?.get(name));
  }
  /** Dizin tablosuna güvenmek yerine dosyayı baştan sona okur; bozuk dizinli dosyalar da açılır. */
  scan() {
    const { src } = this;
    const find = /(?<![\d.])(\d+)[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+obj(?![a-z])/g;
    const packs = [];
    for (let m; (m = find.exec(src)); ) {
      const num = Number(m[1]);
      const lex = new Lexer(src, find.lastIndex);
      let value;
      try {
        value = lex.value();
      } catch {
        continue;
      }
      find.lastIndex = Math.max(find.lastIndex, lex.pos);
      if (isDict(value)) {
        lex.skip();
        if (src.startsWith('stream', lex.pos)) {
          let start = lex.pos + 6;
          if (src[start] === '\r') start++;
          if (src[start] === '\n') start++;
          const said = value.get('Length');
          let length = typeof said === 'number' ? said : -1;
          if (length < 0 || !/^[\0\t\n\f\r ]*endstream/.test(src.slice(start + length, start + length + 24))) {
            const end = src.indexOf('endstream', start);
            length = (end < 0 ? src.length : end) - start;
          }
          value = { dict: value, start, length };
          find.lastIndex = start + length;
          if (nameOf(value.dict.get('Type')) === 'ObjStm') packs.push(value);
        }
      }
      this.objects.set(num, value);
      if (packs.at(-1) === value) this.unpack(value);
    }
    this.locked = /\/Encrypt[\0\t\n\f\r ]*(\d+[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+R|<<)/.test(src);
  }
  unpack(pack) {
    let text;
    try {
      text = this.data(pack).toString('latin1');
    } catch {
      return;
    }
    const first = this.get(pack.dict.get('First'));
    const head = new Lexer(text.slice(0, first));
    for (let num; typeof (num = head.next()) === 'number'; ) {
      const at = head.next();
      this.objects.set(num, new Lexer(text, first + at).value());
    }
  }
  data(stream) {
    let out = this.buf.subarray(stream.start, stream.start + stream.length);
    const list = (v) => (Array.isArray((v = this.get(v))) ? v.map((x) => this.get(x)) : v == null ? [] : [v]);
    const params = list(stream.dict.get('DecodeParms') ?? stream.dict.get('DP'));
    list(stream.dict.get('Filter') ?? stream.dict.get('F')).forEach((f, i) => {
      const parm = (name, or) => (isDict(params[i]) ? this.get(params[i].get(name)) ?? or : or);
      const kind = nameOf(f);
      if (/^Fl/.test(kind)) out = inflate(out);
      else if (/^LZW/.test(kind)) out = lzw(out, parm('EarlyChange', 1));
      else if (/^(ASCII85|A85)/.test(kind)) out = ascii85(out);
      else if (/^(ASCIIHex|AHx)/.test(kind)) out = Buffer.from(out.toString('latin1').split('>')[0].replace(/[^\da-f]/gi, ''), 'hex');
      else out = Buffer.alloc(0); // resim biçimleri
      if (parm('Predictor', 1) >= 10) out = unpredict(out, Math.ceil((parm('Columns', 1) * parm('Colors', 1) * parm('BitsPerComponent', 8)) / 8));
    });
    return out;
  }
  pages() {
    const list = [];
    const seen = new Set();
    const walk = (node, resources) => {
      const o = this.get(node);
      if (!isDict(o) || seen.has(o) || list.length > 5000) return;
      seen.add(o);
      const own = this.get(o.get('Resources')) || resources;
      const kids = this.get(o.get('Kids'));
      if (Array.isArray(kids)) kids.forEach((k) => walk(k, own));
      else list.push({ page: o, resources: own });
    };
    const catalogs = [...this.objects.values()].filter((o) => isDict(o) && nameOf(this.get(o.get('Type'))) === 'Catalog');
    walk(catalogs.at(-1)?.get('Pages'));
    // Sayfa ağacı bozuksa sayfaları tek tek topla
    if (!list.length) for (const o of this.objects.values()) if (isDict(o) && nameOf(o.get('Type')) === 'Page') walk(o);
    return list;
  }
}

// ---- Yazı tipleri ----
const ACCENTS = { grave: '\u0300', acute: '\u0301', circumflex: '\u0302', tilde: '\u0303', macron: '\u0304', breve: '\u0306', dotaccent: '\u0307', dieresis: '\u0308', ring: '\u030a', hungarumlaut: '\u030b', caron: '\u030c', commaaccent: '\u0327', cedilla: '\u0327', ogonek: '\u0328' };
const GLYPHS = { space: ' ', nbspace: ' ' };
`exclam ! quotedbl " numbersign # dollar $ percent % ampersand & quotesingle ' quoteright ’ quoteleft ‘ parenleft ( parenright ) asterisk * plus + comma , hyphen - minus − period . slash / zero 0 one 1 two 2 three 3 four 4 five 5 six 6 seven 7 eight 8 nine 9 colon : semicolon ; less < equal = greater > question ? at @ bracketleft [ backslash \\ bracketright ] asciicircum ^ underscore _ grave \` braceleft { bar | braceright } asciitilde ~ dotlessi ı Idot İ Idotaccent İ germandbls ß ae æ AE Æ oe œ OE Œ oslash ø Oslash Ø lslash ł Lslash Ł eth ð Eth Ð thorn þ Thorn Þ endash – emdash — bullet • ellipsis … quotedblleft “ quotedblright ” quotedblbase „ quotesinglbase ‚ guillemotleft « guillemotright » guilsinglleft ‹ guilsinglright › dagger † daggerdbl ‡ section § paragraph ¶ copyright © registered ® trademark ™ degree ° plusminus ± multiply × divide ÷ onehalf ½ onequarter ¼ threequarters ¾ onesuperior ¹ twosuperior ² threesuperior ³ mu µ Euro € sterling £ yen ¥ cent ¢ currency ¤ brokenbar ¦ exclamdown ¡ questiondown ¿ periodcentered · ordfeminine ª ordmasculine º logicalnot ¬ fi fi fl fl ff ff ffi ffi ffl ffl notequal ≠ lessequal ≤ greaterequal ≥ infinity ∞ approxequal ≈ summation ∑ product ∏ integral ∫ radical √ partialdiff ∂ alpha α beta β gamma γ delta δ epsilon ε theta θ lambda λ pi π rho ρ sigma σ tau τ phi φ omega ω Delta Δ Gamma Γ Sigma Σ Omega Ω arrowright → arrowleft ← element ∈`
  .split(' ')
  .forEach((word, i, all) => i % 2 && (GLYPHS[all[i - 1]] = word));

function glyphText(name) {
  const base = name.replace(/\..*$/, '');
  if (/^[A-Za-z]$/.test(base)) return base;
  if (GLYPHS[base]) return GLYPHS[base];
  const uni = /^(?:uni([\dA-F]{4})|u([\dA-F]{4,6}))$/.exec(base);
  if (uni) return String.fromCodePoint(parseInt(uni[1] || uni[2], 16));
  const mark = /^([A-Za-z])([a-z]+)$/.exec(base);
  return mark && ACCENTS[mark[2]] ? (mark[1] + ACCENTS[mark[2]]).normalize('NFC') : '';
}

const WIN = Array.from({ length: 256 }, (_, i) => (i < 32 ? '' : new TextDecoder('windows-1252').decode(Uint8Array.of(i))));
const MAC = Array.from({ length: 256 }, (_, i) => (i < 32 ? '' : new TextDecoder('macintosh').decode(Uint8Array.of(i))));

const codeOf = (s) => [...s].reduce((n, c) => n * 256 + c.charCodeAt(0), 0);
const utf16 = (s) => {
  let out = '';
  for (let i = 0; i + 1 < s.length; i += 2) out += String.fromCharCode(s.charCodeAt(i) * 256 + s.charCodeAt(i + 1));
  return s.length === 1 ? s : out;
};

function parseCMap(text) {
  const lex = new Lexer(text);
  const map = new Map();
  let mode = '';
  let held = [];
  for (let v; (v = lex.next()) !== undefined; ) {
    if (v instanceof Op) {
      if (/^begin(bfchar|bfrange)$/.test(v.text)) mode = v.text.slice(5);
      else if (/^end/.test(v.text)) mode = '';
      held = [];
      continue;
    }
    if (!mode) continue;
    held.push(v);
    if (mode === 'bfchar' && held.length === 2) {
      if (typeof held[1] === 'string') map.set(codeOf(held[0]), utf16(held[1]));
      held = [];
    } else if (mode === 'bfrange' && held.length === 3) {
      const [from, to] = [codeOf(held[0]), codeOf(held[1])];
      for (let c = from; c <= to && c - from < 65536; c++) {
        if (Array.isArray(held[2])) typeof held[2][c - from] === 'string' && map.set(c, utf16(held[2][c - from]));
        else {
          const units = utf16(held[2]);
          map.set(c, units.slice(0, -1) + String.fromCharCode(units.charCodeAt(units.length - 1) + c - from));
        }
      }
      held = [];
    }
  }
  return map;
}

function makeFont(pdf, dict) {
  const uni = pdf.get(dict?.get?.('ToUnicode'));
  let cmap = new Map();
  try {
    if (uni?.dict) cmap = parseCMap(pdf.data(uni).toString('latin1'));
  } catch {}
  const wide = nameOf(pdf.key(dict, 'Subtype')) === 'Type0';
  const widths = new Map();
  let fallback = 500;
  let chars = WIN;
  if (wide) {
    const child = pdf.get(pdf.key(dict, 'DescendantFonts')?.[0]);
    fallback = pdf.key(child, 'DW') ?? 1000;
    const w = pdf.key(child, 'W') || [];
    for (let i = 0; i < w.length; ) {
      const first = pdf.get(w[i]);
      const second = pdf.get(w[i + 1]);
      if (Array.isArray(second)) {
        second.forEach((x, k) => widths.set(first + k, pdf.get(x)));
        i += 2;
      } else {
        for (let c = first; c <= second && c - first < 65536; c++) widths.set(c, pdf.get(w[i + 2]));
        i += 3;
      }
    }
  } else {
    const first = pdf.key(dict, 'FirstChar') || 0;
    (pdf.key(dict, 'Widths') || []).forEach((x, i) => widths.set(first + i, pdf.get(x)));
    fallback = pdf.key(pdf.key(dict, 'FontDescriptor'), 'MissingWidth') || 500;
    const enc = pdf.key(dict, 'Encoding');
    const base = nameOf(enc) || nameOf(pdf.key(enc, 'BaseEncoding'));
    chars = [...(base === 'MacRomanEncoding' ? MAC : WIN)];
    let at = 0;
    for (const d of pdf.key(enc, 'Differences') || []) {
      const v = pdf.get(d);
      if (typeof v === 'number') at = v;
      else chars[at++] = glyphText(nameOf(v)) || chars[at - 1] || '';
    }
  }
  // Type3 yazı tiplerinde ölçü 1/1000 değil, kendi matrisidir
  const unit = nameOf(pdf.key(dict, 'Subtype')) === 'Type3' ? Math.abs(pdf.get(pdf.key(dict, 'FontMatrix')?.[0]) || 0.001) : 0.001;
  const step = wide ? 2 : 1;
  return {
    *read(s) {
      for (let i = 0; i < s.length; i += step) {
        const code = codeOf(s.slice(i, i + step));
        const text = cmap.get(code) ?? (wide ? '' : chars[code] || '');
        yield { text, width: (widths.get(code) ?? fallback) * unit, space: step === 1 && code === 32 };
      }
    }
  };
}

const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];

/** Sayfadaki yazı parçaları: { x, y, end, size, text } */
function pageRuns(pdf, page, resources, fonts) {
  const runs = [];
  const active = new Set(); // kendini çizen formda dönüp kalma
  const draw = (code, res, ctm) => {
    const lex = new Lexer(code);
    const stack = [];
    let state = { ctm, font: null, size: 0, spacing: 0, word: 0, scale: 1, leading: 0, rise: 0 };
    let tm = [1, 0, 0, 1, 0, 0];
    let line = tm;
    let args = [];
    const move = (x, y) => (tm = line = mul([1, 0, 0, 1, x, y], line));
    const show = (s) => {
      if (!state.font || typeof s !== 'string') return;
      const at = mul([state.size * state.scale, 0, 0, state.size, 0, state.rise], mul(tm, state.ctm));
      let text = '';
      let advance = 0;
      for (const g of state.font.read(s)) {
        text += g.text;
        advance += (g.width * state.size + state.spacing + (g.space ? state.word : 0)) * state.scale;
      }
      tm = mul([1, 0, 0, 1, advance, 0], tm);
      const to = mul(tm, state.ctm);
      if (text) runs.push({ text, x: at[4], y: at[5], endX: to[4], endY: to[5], size: Math.hypot(at[2], at[3]) || 1, flow: Math.atan2(at[1], at[0]) });
    };
    for (let v; (v = lex.next()) !== undefined; ) {
      if (!(v instanceof Op)) {
        args.push(v);
        if (args.length > 600) args.shift();
        continue;
      }
      const [a, b] = args;
      switch (v.text) {
        case 'q': stack.push({ ...state }); break;
        case 'Q': state = stack.pop() || state; break;
        case 'cm': if (args.length >= 6) state.ctm = mul(args.slice(-6), state.ctm); break;
        case 'BT': tm = line = [1, 0, 0, 1, 0, 0]; break;
        case 'Tf': {
          const dict = pdf.key(pdf.key(res, 'Font'), nameOf(a));
          if (dict && !fonts.has(dict)) fonts.set(dict, makeFont(pdf, dict));
          state.font = fonts.get(dict) || null;
          state.size = b || 0;
          break;
        }
        case 'Tc': state.spacing = a || 0; break;
        case 'Tw': state.word = a || 0; break;
        case 'Tz': state.scale = (a ?? 100) / 100; break;
        case 'TL': state.leading = a || 0; break;
        case 'Ts': state.rise = a || 0; break;
        case 'TD': state.leading = -b;
        // fallthrough
        case 'Td': move(a || 0, b || 0); break;
        case 'Tm': if (args.length >= 6) tm = line = args.slice(-6); break;
        case 'T*': move(0, -state.leading); break;
        case 'Tj': show(a); break;
        case "'": move(0, -state.leading); show(a); break;
        case '"': state.word = a || 0; state.spacing = b || 0; move(0, -state.leading); show(args[2]); break;
        case 'TJ':
          for (const part of Array.isArray(a) ? a : []) {
            if (typeof part === 'number') tm = mul([1, 0, 0, 1, (-part / 1000) * state.size * state.scale, 0], tm);
            else show(part);
          }
          break;
        case 'Do': {
          const form = pdf.key(pdf.key(res, 'XObject'), nameOf(a));
          if (nameOf(form?.dict?.get('Subtype')) !== 'Form' || active.has(form) || active.size > 12) break;
          active.add(form);
          const matrix = pdf.key(form, 'Matrix')?.map((n) => pdf.get(n));
          draw(pdf.data(form).toString('latin1'), pdf.key(form, 'Resources') || res, matrix?.length === 6 ? mul(matrix, state.ctm) : state.ctm);
          active.delete(form);
          break;
        }
        case 'BI': { // sayfaya gömülü küçük resim
          const end = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g;
          end.lastIndex = lex.pos;
          lex.pos = end.exec(code) ? end.lastIndex : code.length;
        }
      }
      args = [];
    }
  };
  const contents = pdf.get(page.get('Contents'));
  const code = (Array.isArray(contents) ? contents : [contents])
    .map((c) => pdf.get(c))
    .filter((c) => c?.dict)
    .map((c) => pdf.data(c).toString('latin1'))
    .join('\n');
  draw(code, resources, [1, 0, 0, 1, 0, 0]);
  return runs;
}

function layout(runs) {
  let out = '';
  let last = null;
  for (const r of runs) {
    if (last) {
      const size = Math.max(last.size, r.size);
      // Yazı yönüne göre: ne kadar ilerledi, ne kadar alta indi
      const [dx, dy] = [r.x - last.endX, r.y - last.endY];
      const along = dx * Math.cos(r.flow) + dy * Math.sin(r.flow);
      const across = Math.abs(dy * Math.cos(r.flow) - dx * Math.sin(r.flow));
      if (across > size * 0.55 || along < -size * 1.5) out += across > size * 1.9 ? '\n\n' : '\n';
      else if (along > size * 1.6 && !/\s$/.test(out)) out += '  ';
      else if (along > size * 0.17 && !/\s$/.test(out) && !/^\s/.test(r.text)) out += ' ';
    }
    out += r.text;
    last = r;
  }
  return out;
}

const tidy = (text) =>
  text
    .replace(/[\ufb00-\ufb06]/g, (c) => c.normalize('NFKC'))
    .replace(/[\u00ad\0]/g, '')
    .replace(/\u00a0/g, ' ')
    // Bazı programlar şapkayı/noktayı harften ayrı yazar
    .normalize('NFC')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** → { text, pages }. Yazısı olmayan (taranmış) ya da kilitli dosyada anlaşılır bir hata verir. */
export function readPdf(buffer) {
  if (!buffer.subarray(0, 1024).includes('%PDF')) throw new Error('Bu dosya bir PDF değil ya da bozuk.');
  const pdf = new Pdf(buffer);
  if (pdf.locked) throw new Error('Bu PDF korumalı, içindeki yazı okunamıyor. Korumasız bir kopyasını ekle.');
  const pages = pdf.pages();
  if (!pages.length) throw new Error('PDF açılamadı; dosya bozuk olabilir.');
  const fonts = new Map();
  const parts = pages.map(({ page, resources }) => {
    try {
      return tidy(layout(pageRuns(pdf, page, resources, fonts)));
    } catch {
      return ''; // tek bozuk sayfa bütün belgeyi düşürmesin
    }
  });
  const chars = parts.join('').replace(/\s/g, '').length;
  if (chars < Math.min(20, pages.length * 5)) throw new Error('Bu PDF taranmış resimlerden oluşuyor, içinde okunacak yazı yok. Sayfanın ekran görüntüsünü ekleyebilirsin.');
  return { text: parts.map((t, i) => (pages.length > 1 ? `[Sayfa ${i + 1}]\n${t}` : t)).join('\n\n'), pages: pages.length };
}
