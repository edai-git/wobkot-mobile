// Static P2 guard checks (T-1007).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', 'src');
const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.js')) files.push(full);
  }
}
walk(root);

let failed = 0;
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  if (/===\s*-1n|!==\s*-1n/.test(source)) {
    console.error(`FAIL - forbidden bigint sentinel in ${file}`);
    failed++;
  }
}

if (failed === 0) console.log(`PASS - scanned ${files.length} JS files`);
else process.exit(1);
