/** Fixed trusted bridge: no user-controlled paths, commands, imports, or code. */
import { simulate } from '../src/engine.js';
let input = '';
for await (const chunk of process.stdin) {
  input += chunk;
  if (input.length > 65536) throw new Error('Parameter payload exceeds 64 KiB.');
}
const parameters = JSON.parse(input || '{}');
process.stdout.write(JSON.stringify(simulate(parameters)));
