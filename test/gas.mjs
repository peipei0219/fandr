// gas/Code.gs を Node から読み込むための小さなローダー。
// Apps Script のグローバル（SpreadsheetApp など）は引数で差し替えられる。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(path.join(root, 'gas', 'Code.gs'), 'utf8');
const GLOBALS = ['SpreadsheetApp', 'FormApp', 'PropertiesService', 'DriveApp', 'LockService', 'Utilities', 'ContentService'];
const EXPORTS = [
  'parseRoster', 'planFormSync', 'groupByRecipient', 'normalizeSubmission',
  'createFundrForm', 'syncFundrForm', 'buildSummary', 'onOpen',
  'EXTRA_RECIPIENTS', 'MAX_MESSAGE_LENGTH',
];

export function loadGas(globals = {}) {
  const fn = new Function(...GLOBALS, `${src}\nreturn { ${EXPORTS.join(', ')} };`);
  return fn(...GLOBALS.map((g) => globals[g]));
}

export const gas = loadGas();
export const fixture = JSON.parse(readFileSync(path.join(root, 'test', 'fixtures', 'roster.json'), 'utf8'));
