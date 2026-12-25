import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkChanged } from './changed';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.exit(checkChanged(root, process.argv.slice(2)));
