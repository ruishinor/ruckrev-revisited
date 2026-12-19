// Rebuild the game's models: run the Blender scripts headless, optimize the exports into
// public/models, then check them against the style guide.
//
//   npm run art                  everything
//   npm run art -- props         one part: ruckers, gear or props (several: -- gear props)
//
// Needs the toolchain from art/setup.sh. BLENDER (default /opt/blender/blender, else
// `blender` on the PATH) and RR_MH (MakeHuman assets, default /opt/mh) can point elsewhere.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ART = dirname(fileURLToPath(import.meta.url));
const GAME = dirname(ART);
const PARTS = { ruckers: 'build_ruckers.py', gear: 'build_gear.py', props: 'build_props.py' };

const want = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const unknown = want.filter((p) => !(p in PARTS));
if (unknown.length) {
  console.error(`unknown part: ${unknown.join(', ')} (choose from ${Object.keys(PARTS).join(', ')})`);
  process.exit(2);
}
const blender = process.env.BLENDER ?? (existsSync('/opt/blender/blender') ? '/opt/blender/blender' : 'blender');

const run = (cmd, args) => {
  console.log(`\n$ ${[cmd, ...args].join(' ')}`);
  const r = spawnSync(cmd, args, { cwd: GAME, stdio: 'inherit' });
  if (r.error) {
    console.error(`could not run ${cmd}: ${r.error.message}${cmd === blender ? ' (install the toolchain with art/setup.sh, or set BLENDER)' : ''}`);
    process.exit(1);
  }
  return r.status ?? 1;
};

for (const part of want.length ? want : Object.keys(PARTS)) {
  // Blender exits 0 even when a script raises, unless told otherwise
  if (run(blender, ['-b', '--python-exit-code', '1', '--python', join(ART, 'blender', PARTS[part]), '--']) !== 0) {
    console.error(`\nBlender failed building ${part}`);
    process.exit(1);
  }
}
if (run(process.execPath, [join(ART, 'optimize.mjs')]) !== 0) process.exit(1);
process.exit(run(process.execPath, [join(ART, 'check.mjs')]));
