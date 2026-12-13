import { readFileSync } from 'node:fs';

// Follow the browser entry point, so tests run in the same order as file://.
const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const files = [...read('index.html').matchAll(/<script src="(js\/[^"]+\.js)"><\/script>/g)];
if (!files.length) throw new Error('Missing app scripts');
export const script = files.map(([,file]) => read(file)).join('\n');

// Older unit tests run selected declarations with injected DOM and storage stubs.
// Match the closing brace at the declaration's own indentation.
export function grab(name) {
  const pattern = new RegExp('^( *)(?:async )?function ' + name + '\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\1\\}', 'm');
  const match = script.match(pattern);
  if (!match) throw new Error('Missing function ' + name);
  return match[0].trimStart();
}
