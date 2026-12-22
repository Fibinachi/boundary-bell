// Sandbox entrypoint for predicted-crypto-race-01 (program/v1, Node 22, stdlib only).
// The grading sandbox has no network: all this does is place PREDICTED.json where the
// scorer reads it. The live trading decision path is in bot/, which runs on the
// entrant's own machine against the venue and is never executed here.

import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BOT_DIR = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(OUTPUT_DIR, { recursive: true });
try {
  copyFileSync(join(BOT_DIR, 'PREDICTED.json'), join(OUTPUT_DIR, 'PREDICTED.json'));
} catch (err) {
  console.error(`PREDICTED.json could not be copied from ${BOT_DIR}: ${(err as Error).message}`);
  process.exit(1);
}
