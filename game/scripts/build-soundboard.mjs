// Builds the soundboard page in soundboard/dist: the hand-written board (index.html,
// board.js) next to the game's own audio code (src/audio), transpiled file by file to
// plain ES modules with comments kept. The board therefore plays exactly what the game
// plays. Publish soundboard/dist as the "Ruck Rush sound board" artifact.
//
// usage: npm run soundboard

import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src/audio');
const board = path.join(root, 'soundboard');
const out = path.join(board, 'dist');
const MODULES = ['engine', 'synth', 'library', 'music'];

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'audio'), { recursive: true });

for (const name of MODULES) {
  const code = await readFile(path.join(src, `${name}.ts`), 'utf8');
  const res = ts.transpileModule(code, {
    fileName: `${name}.ts`,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2020,
      isolatedModules: true,
      preserveConstEnums: true,
      removeComments: false,
    },
  });
  if (res.diagnostics?.length) {
    for (const d of res.diagnostics) console.error(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
    process.exit(1);
  }
  // browsers need the extension on relative imports
  const js = res.outputText.replace(/(from\s+['"])(\.\/[\w-]+)(['"])/g, '$1$2.js$3');
  await writeFile(path.join(out, 'audio', `${name}.js`), `// Transpiled from game/src/audio/${name}.ts by scripts/build-soundboard.mjs. Edit that file, not this one.\n${js}`);
}
for (const f of ['index.html', 'board.js']) await copyFile(path.join(board, f), path.join(out, f));
console.log(`soundboard built: ${path.relative(process.cwd(), out)}/ (${MODULES.length} audio modules)`);
