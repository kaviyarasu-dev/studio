// Shared by the checks: where the site is, and which files index.html loads.
// SITE=<folder> checks another copy of the site instead (used to prove that the checks catch mistakes).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';

export const TOOLS = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(process.env.SITE || path.join(TOOLS, '..'));
export const read = file => readFileSync(path.join(ROOT, file), 'utf8');
export const HTML = read('index.html');

const tags = re => [...HTML.matchAll(re)].map(m => {
  const [file, query = ''] = m[1].split('?');
  return { file, version: query.replace(/^v=/, '') };
});
export const SCRIPTS = tags(/<script\b[^>]*\bsrc="([^"]+)"/g);
export const STYLES = tags(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g);
export const filesIn = (dir, ext) => readdirSync(path.join(ROOT, dir)).filter(f => f.endsWith(ext)).map(f => `${dir}/${f}`);
export const fileExists = file => existsSync(path.join(ROOT, file));

// The parser and the list of browser names are borrowed from another project on this computer.
const LINT = process.env.LINT_MODULES || 'C:/xampp/htdocs/alumni/app/node_modules';
export function borrowed(name) {
  try { return createRequire(path.join(LINT, 'x.js'))(name); }
  catch {
    console.error(`"${name}" was not found in ${LINT}.\nSet LINT_MODULES to a node_modules folder that has espree, eslint-scope and globals.`);
    process.exit(2);
  }
}

export function report(problems, summary) {
  for (const p of problems) console.log('  x ' + p);
  console.log(`${problems.length} problem(s). ${summary}`);
  process.exitCode = problems.length ? 1 : 0;
}
