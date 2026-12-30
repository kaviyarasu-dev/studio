// Static check of the site: load order, duplicate names, undefined names, tags, ids. Takes about a second.
import { ROOT, HTML, SCRIPTS, STYLES, read, filesIn, fileExists, borrowed, report } from './load.mjs';

const espree = borrowed('espree');
const { analyze } = borrowed('eslint-scope');
const globals = borrowed('globals');
const known = new Set([...Object.keys(globals.browser), ...Object.keys(globals.builtin)]);
const problems = [];

/* ---------- index.html ---------- */
const loaded = [...SCRIPTS, ...STYLES];
for (const { file } of loaded) if (!fileExists(file)) problems.push(`index.html loads ${file}, which does not exist`);
for (const file of [...filesIn('js', '.js'), ...filesIn('css', '.css')]) {
  const times = loaded.filter(t => t.file === file).length;
  if (times !== 1) problems.push(times ? `index.html loads ${file} ${times} times` : `${file} has no tag in index.html`);
}
const versions = new Set(loaded.map(t => t.version));
if (versions.size !== 1 || versions.has('')) problems.push(`the ?v= number is not the same on every tag: ${[...versions].map(v => v || '(none)').join(', ')}`);

const ids = [...HTML.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i))) problems.push(`index.html has the id "${id}" more than once`);
const noComments = HTML.replace(/<!--[\s\S]*?-->/g, '');
if (/<script\b(?![^>]*\bsrc=)/.test(noComments)) problems.push('index.html has an inline <script>, which the security policy blocks');
if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(noComments)) problems.push('index.html has an on…="" attribute, which the security policy blocks');

/* ---------- the scripts ---------- */
const files = [];
for (const { file } of SCRIPTS.filter(s => fileExists(s.file))) {
  const source = read(file);
  try {
    const ast = espree.parse(source, { ecmaVersion: 'latest', sourceType: 'script', loc: true, range: true });
    const scope = analyze(ast, { ecmaVersion: 2024, sourceType: 'script' }).globalScope;
    files.push({ file, source, ast, scope, order: files.length });
  } catch (e) { problems.push(`${file}:${e.lineNumber || '?'} cannot be read: ${e.message}`); }
}

const owner = new Map();   // top-level name -> where it is declared
for (const f of files) {
  for (const v of f.scope.variables) {
    if (!v.defs.length) continue;
    const at = { ...f, name: v.name, line: v.defs[0].name.loc.start.line, hoisted: v.defs[0].type === 'FunctionName', pos: v.defs[0].node.range[0] };
    const first = owner.get(v.name);
    if (first) problems.push(`${v.name} is declared twice: ${first.file}:${first.line} and ${f.file}:${at.line}`);
    else owner.set(v.name, at);
    if (v.defs.length > 1) problems.push(`${v.name} is declared twice in ${f.file}`);
    if (known.has(v.name)) problems.push(`${f.file}:${at.line} ${v.name} hides a browser name`);
  }
}

// does this reference run while its file loads? (not inside a function, unless that function is called on the spot)
const calledNow = new WeakSet();
const visit = (node, run) => {
  if (!node || typeof node.type !== 'string') return;
  run(node);
  for (const key in node) {
    const child = node[key];
    if (Array.isArray(child)) child.forEach(c => visit(c, run));
    else if (child && typeof child === 'object' && key !== 'loc') visit(child, run);
  }
};
for (const f of files) visit(f.ast, n => { if (n.type === 'CallExpression' && /Function/.test(n.callee.type)) calledNow.add(n.callee); });
const runsAtLoad = from => {
  for (let s = from; s; s = s.upper) if (s.type === 'function' && !calledNow.has(s.block)) return false;
  return true;
};
// after the first await of an async function the other files are loaded
const awaitedBefore = (from, pos) => {
  let s = from;
  while (s && s.type !== 'function') s = s.upper;
  if (!s?.block.async) return false;
  let first = Infinity;
  visit(s.block.body, n => { if (n.type === 'AwaitExpression') first = Math.min(first, n.range[1]); });
  return pos > first;
};

let references = 0;
for (const f of files) {
  for (const ref of f.scope.through.concat(f.scope.variables.flatMap(v => v.references))) {
    const { name, loc, range } = ref.identifier;
    const where = `${f.file}:${loc.start.line}`;
    const from = owner.get(name);
    references++;
    if (!from) {
      const checked = new RegExp(`typeof\\s+$`).test(f.source.slice(Math.max(0, range[0] - 12), range[0]));
      if (!known.has(name) && !checked) problems.push(`${where} ${name} is not defined anywhere`);
    } else if (from.order > f.order && runsAtLoad(ref.from) && !awaitedBefore(ref.from, range[0])) {
      problems.push(`${where} uses ${name} while loading, but it comes later, in ${from.file}`);
    }
  }
}

/* ---------- things that only the source text shows ---------- */
const allSource = files.map(f => f.source).join('\n');
const idExists = id => ids.includes(id) || new RegExp(`id="${id}"|\\.id\\s*=\\s*'${id}'`).test(allSource);
for (const f of files) {
  visit(f.ast, n => {
    const where = `${f.file}:${n.loc?.start.line}`;
    if (n.type === 'CallExpression' && n.callee.name === '$' && n.arguments[0]?.type === 'Literal' && !idExists(n.arguments[0].value))
      problems.push(`${where} $('${n.arguments[0].value}') has no element with that id`);
    if (n.type === 'DebuggerStatement') problems.push(`${where} debugger statement`);
    if (n.type === 'MemberExpression' && n.object.name === 'console' && ['log', 'debug', 'table'].includes(n.property.name)) problems.push(`${where} console.${n.property.name} left in`);
    if (n.type === 'TemplateElement' || (n.type === 'Literal' && typeof n.value === 'string')) {
      const text = n.type === 'Literal' ? n.value : n.value.raw;
      if (/<[a-z][^>]*\son[a-z]+\s*=\s*["']/i.test(text)) problems.push(`${where} writes an on…="" attribute, which the security policy blocks`);
    }
  });
}

report(problems, `Checked ${ROOT}: ${files.length} scripts, ${owner.size} shared names, ${references} uses, version ${[...versions].join(', ')}.`);
