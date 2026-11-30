// Entry point. Start command: node src/index.mjs   (SIMULATE=1 runs offline with fake data for a self-test)
import { start } from './collector.mjs';
if (process.env.SIMULATE === '1') await (await import('./simulate.mjs')).run(); else start();
