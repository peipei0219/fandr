// gas/Code.gs を Node から読み込むための小さなローダー。
// Apps Script の API（SpreadsheetApp など）は関数の中でしか使っていないので、
// 純粋な関数（parseRoster, normalizeSubmission）だけを取り出して使える。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(path.join(root, 'gas', 'Code.gs'), 'utf8');

export const gas = new Function(`${src}\nreturn { parseRoster, normalizeSubmission, EXTRA_RECIPIENTS, MAX_MESSAGE_LENGTH };`)();
export const fixture = JSON.parse(readFileSync(path.join(root, 'test', 'fixtures', 'roster.json'), 'utf8'));
