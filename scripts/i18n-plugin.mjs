/**
 * Arayüz metinlerini derleme sırasında çevrilebilir yapar.
 *
 * Kaynakta metinler Türkçe durur, elle t('...') yazılmaz. Bu Babel eklentisi, src/i18n/en.json
 * sözlüğünde bulunan metinleri __t(...) çağrısına çevirir. `${x}` içeren şablonlar "{0}" yer tutuculu
 * anahtar olur; JSX'te art arda gelen metin ve ifadeler ayrı ayrı ele alınır.
 *
 * Sözlükte olmayan metinleri görmek için: node scripts/i18n-plugin.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_FILE = path.join(ROOT, 'src/i18n/en.json');
export const loadDict = () => JSON.parse(fs.readFileSync(DICT_FILE, 'utf8'));

/** JSX'teki satır sonu + girintiyi React'in yaptığı gibi temizler. */
function jsxText(raw) {
  const lines = raw.split(/\r?\n/);
  return lines
    .map((l, i) => l.replace(/\t/g, ' ').replace(i === 0 ? /$^/ : /^ +/, '').replace(i === lines.length - 1 ? /$^/ : / +$/, ''))
    .filter((l, i) => l || lines.length === 1)
    .join(' ');
}

/** Metin arayüzde görünmüyorsa (karşılaştırma, import, nesne anahtarı, sınıf adı) dokunma. */
function isUiString(p) {
  const { parent, key, listKey } = p;
  if (/^(Import|Export)/.test(parent.type) || parent.type === 'ImportDeclaration') return false;
  if (parent.type === 'BinaryExpression' || parent.type === 'SwitchCase' || parent.type.startsWith('TS')) return false;
  if ((parent.type === 'ObjectProperty' || parent.type === 'MemberExpression') && (key === 'key' || key === 'property')) return false;
  if (parent.type === 'JSXAttribute') return !/^(className|key|id|type|href|src|d|viewBox|target|rel|name|value)$/.test(parent.name.name);
  if (parent.type === 'CallExpression' && listKey === 'arguments' && /^(__t|tr|require|useState)$/.test(parent.callee.name || '')) return false;
  return true;
}

const templateKey = (node) => node.quasis.map((q, i) => (q.value.cooked ?? '') + (i < node.expressions.length ? `{${i}}` : '')).join('');

export default function i18nPlugin({ types: t }, { dict, onString }) {
  const known = (key) => {
    onString?.(key);
    return Boolean(dict && Object.hasOwn(dict, key));
  };
  const call = (state, key, args = []) => {
    state.used = true;
    return t.callExpression(t.identifier('__t'), [t.stringLiteral(key), ...args]);
  };
  return {
    name: 'vesper-i18n',
    visitor: {
      Program: {
        exit(p, state) {
          if (!state.used) return;
          const from = path.relative(path.dirname(state.filename), path.join(ROOT, 'src/utils/i18n')).replace(/\\/g, '/');
          p.unshiftContainer(
            'body',
            t.importDeclaration([t.importSpecifier(t.identifier('__t'), t.identifier('__t'))], t.stringLiteral(from.startsWith('.') ? from : `./${from}`))
          );
        }
      },
      JSXText(p, state) {
        const text = jsxText(p.node.value);
        const key = text.trim();
        if (!key || !known(key)) return;
        const out = [t.jsxExpressionContainer(call(state, key))];
        if (/^\s/.test(text)) out.unshift(t.jsxExpressionContainer(t.stringLiteral(' ')));
        if (/\s$/.test(text)) out.push(t.jsxExpressionContainer(t.stringLiteral(' ')));
        p.replaceWithMultiple(out);
        p.skip();
      },
      StringLiteral(p, state) {
        if (!isUiString(p) || !known(p.node.value)) return;
        const node = call(state, p.node.value);
        p.replaceWith(p.parent.type === 'JSXAttribute' ? t.jsxExpressionContainer(node) : node);
        p.skip();
      },
      TemplateLiteral(p, state) {
        if (p.parent.type === 'TaggedTemplateExpression' || p.node.expressions.length > 9) return;
        const key = templateKey(p.node);
        if (!isUiString(p) || !known(key)) return;
        p.replaceWith(call(state, key, p.node.expressions));
      }
    }
  };
}

/** Kaynaktaki Türkçe görünen bütün metinler (sözlüğü tamamlamak için). */
export async function collect(all = false) {
  const { transformSync } = await import('@babel/core');
  const found = new Set();
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));
  for (const file of walk(path.join(ROOT, 'src'))) {
    if (/i18n|orchestrator/.test(file)) continue;
    transformSync(fs.readFileSync(file, 'utf8'), {
      filename: file,
      configFile: false,
      babelrc: false,
      parserOpts: { plugins: ['jsx', 'typescript'] },
      plugins: [[i18nPlugin, { onString: (s) => found.add(s) }]]
    });
  }
  // Tailwind sınıfları, kimlikler ve adresler metin değildir
  const looksLikeText = (s) =>
    /\p{L}{2}/u.test(s.replace(/\{\d\}/g, '')) && (/[çğıöşüÇĞİÖŞÜ’]/.test(s) || /^\{?\p{Lu}/u.test(s) || /^[\p{L}{} \d.,…%:·]+ [\p{L}{} \d.,…%:·]+$/u.test(s)) && !/(^|\s)(flex|text-|bg-|border|rounded|h-\d|w-\d|px-|animate-|https?:|\/api|absolute|fixed)/.test(s);
  return all ? [...found] : [...found].filter(looksLikeText);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dict = loadDict();
  const missing = (await collect()).filter((s) => !Object.hasOwn(dict, s));
  console.log(missing.map((s) => JSON.stringify(s)).join('\n') || 'Sözlük tam.');
}
