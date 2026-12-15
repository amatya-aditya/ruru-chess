/**
 * First module loaded by the server (main.ts): renaming SkakiBase → KnightBase folders runs before
 * paths.ts, which resolves the folders once on load.
 */
import { migrateFromSkakiBase } from './rename.ts';

migrateFromSkakiBase(Number(process.env.KNIGHTBASE_PORT ?? 4747));
