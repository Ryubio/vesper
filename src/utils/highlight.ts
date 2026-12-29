// Kod renklendirme. Dili tam çözümlemez; yorum, yazı, sayı, anahtar kelime ve işlev adını ayırır, okumaya bu yeter.
export type Kind = 'comment' | 'string' | 'number' | 'keyword' | 'function' | 'type' | 'attr' | 'added' | 'removed';
export type Token = [text: string, kind?: Kind];

const words = (s: string) => new Set(s.split(' '));
const C_WORDS = words(
  'abstract as async await break case catch class const constexpr continue debugger declare default defer delete do else enum export extends extern false final finally fn for foreach from func function get go goto if impl implements import in inline instanceof interface internal is let loop match mod module move mut namespace native new nil null nullptr of operator out override package private protected pub public readonly ref register return sealed select self set signed sizeof static struct super switch template this throw throws trait true try type typedef typeof typename undefined union unsafe unsigned use using val var virtual void volatile when where while with yield echo fun guard init ' +
    'bool boolean byte char decimal double float int integer long number object short string uint usize i32 i64 u8 u32 u64 f32 f64 any unknown never'
);
const PY_WORDS = words(
  'and as assert async await break case class continue def del elif else end ensure except export extends False false finally for from func function global if import in is lambda let local match module nil None nonlocal not null onready or pass raise require rescue return self signal static super then True true try unless until var when while with yield ' +
    'do done echo esac exit fi read set shift source trap unset sudo cd'
);
const SQL_WORDS = words(
  'add all alter and as asc begin between by case check commit constraint create cross database default delete desc distinct drop else end exists foreign from full function group having if in index inner insert into is join key left like limit local not null offset on or order outer primary references repeat return right rollback select set table then true false transaction trigger union unique until update using values view when where while with do nil elseif for ' +
    'bigint boolean char date decimal float int integer numeric real text timestamp varchar serial'
);

const QUOTED = String.raw`"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?`;
const NUMBER = String.raw`\b0[xXbBoO][\da-fA-F_]+\b|\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?[a-zA-Z%]*`;
const WORD = String.raw`[$@]?[\p{L}_][\p{L}\p{N}_]*`;
const rule = (comment: string, string: string) => new RegExp(`(?<comment>${comment})|(?<string>${string})|(?<number>${NUMBER})|(?<word>${WORD})`, 'gu');

const C = { re: rule(String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|^#[a-z]+`, '`(?:\\\\[\\s\\S]|[^`\\\\])*`?|' + QUOTED), words: C_WORDS };
const HASH = { re: rule(String.raw`(?<![^\s;])#[^\n]*`, String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|` + QUOTED), words: PY_WORDS };
const SQL = { re: rule(String.raw`--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`, QUOTED), words: SQL_WORDS, fold: true };
const CSS = { re: new RegExp(String.raw`(?<comment>\/\*[\s\S]*?(?:\*\/|$))|(?<string>${QUOTED})|(?<number>#[\da-fA-F]{3,8}\b|-?\b\d+(?:\.\d+)?[a-z%]*)|(?<word>[@.#]?-{0,2}[a-zA-Z_][\w-]*)`, 'gu'), words: C_WORDS, css: true };
type Rules = { re: RegExp; words: Set<string>; fold?: boolean; css?: boolean };

const LANGS: Record<string, Rules> = {};
for (const [names, rules] of [
  ['js javascript mjs cjs jsx ts typescript tsx java c h cpp c++ hpp cs csharp go golang rust rs php swift kotlin kt dart scala json json5 jsonc glsl hlsl wgsl', C],
  ['py python rb ruby sh bash zsh shell console yaml yml toml ini dockerfile docker makefile make gd gdscript r perl pl powershell ps1 elixir ex nix cmake conf', HASH],
  ['sql mysql postgresql sqlite lua haskell hs', SQL],
  ['css scss sass less', CSS]
] as [string, Rules][])
  for (const n of names.split(' ')) LANGS[n] = rules;

function plain(code: string, rules: Rules): Token[] {
  const out: Token[] = [];
  let at = 0;
  for (const m of code.matchAll(rules.re)) {
    const text = m[0];
    const g = m.groups!;
    const end = m.index + text.length;
    const next = /^\s*(.)/.exec(code.slice(end, end + 20))?.[1];
    let kind: Kind | undefined;
    if (g.comment) kind = 'comment';
    else if (g.string) kind = next === ':' && /^["']/.test(text) ? 'attr' : 'string';
    else if (g.number) kind = 'number';
    else if (rules.css) kind = /^[.#]/.test(text) ? 'type' : text[0] === '@' ? 'keyword' : next === ':' ? 'attr' : next === '(' ? 'function' : undefined;
    else if (rules.words.has(rules.fold ? text.toLowerCase() : text)) kind = 'keyword';
    else if (/^[$@]/.test(text)) kind = 'attr';
    else if (next === '(') kind = 'function';
    else if (/^\p{Lu}/u.test(text)) kind = 'type';
    if (!kind) continue;
    if (m.index > at) out.push([code.slice(at, m.index)]);
    out.push([text, kind]);
    at = end;
  }
  if (at < code.length) out.push([code.slice(at)]);
  return out;
}

function markup(code: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  // Sayfanın içindeki betik ve biçem kendi diliyle renklenir
  for (const m of code.matchAll(/(<!--[\s\S]*?(?:-->|$))|(<(script|style)\b[^>]*>)([\s\S]*?)(?=<\/\3|$)|<[/!?]?[\w:-]+(?:"[^"]*"|'[^']*'|[^<>"'])*>?/gi)) {
    if (m.index > at) out.push([code.slice(at, m.index)]);
    if (m[1]) out.push([m[1], 'comment']);
    else {
      for (const t of (m[2] || m[0]).matchAll(/(^<[/!?]?[\w:-]+|[/?]?>$)|("[^"]*"|'[^']*')|([\w:@.-]+)(?=\s*=)|[^"'\w<>]+|[\s\S]/g))
        out.push(t[1] ? [t[1], 'keyword'] : t[2] ? [t[2], 'string'] : t[3] ? [t[3], 'attr'] : [t[0]]);
      if (m[2]) out.push(...plain(m[4], /script/i.test(m[3]) ? C : CSS));
    }
    at = m.index + m[0].length;
  }
  if (at < code.length) out.push([code.slice(at)]);
  return out;
}

const diff = (code: string): Token[] =>
  code.split(/(?<=\n)/).map((line) => [line, /^\+/.test(line) ? 'added' : /^-/.test(line) ? 'removed' : /^@@/.test(line) ? 'comment' : undefined]);

/** Tanınmayan dilde ve çok uzun kodda renksiz döner. */
export function highlight(code: string, lang: string): Token[] {
  const name = lang.toLowerCase();
  if (code.length > 60_000) return [[code]];
  if (/^(html?|xml|svg|vue|svelte)$/.test(name)) return markup(code);
  if (/^(diff|patch)$/.test(name)) return diff(code);
  return Object.hasOwn(LANGS, name) ? plain(code, LANGS[name]) : [[code]];
}
