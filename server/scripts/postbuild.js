// Post-build script for RideColab server:
// 1. Rewrites TypeScript `~/` path aliases in dist/**/*.js to relative paths so `node dist/index.js` works cleanly.
// 2. Copies non-TS runtime assets (src/data & src/db/migrations) into dist/.
const fs = require('fs');
const path = require('path');

const serverRoot = path.resolve(__dirname, '..');
const srcDir = path.join(serverRoot, 'src');
const distDir = path.join(serverRoot, 'dist');

function walkJs(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkJs(full));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      results.push(full);
    }
  }
  return results;
}

function rewriteAliases() {
  const files = walkJs(distDir);
  let rewrittenCount = 0;

  for (const file of files) {
    const original = fs.readFileSync(file, 'utf8');
    const fileDir = path.dirname(file);

    const updated = original.replace(/require\((["'])~\/([^"']+)\1\)/g, (_m, quote, target) => {
      const absTarget = path.join(distDir, target);
      let rel = path.relative(fileDir, absTarget).replace(/\\/g, '/');
      if (!rel.startsWith('.')) rel = `./${rel}`;
      return `require(${quote}${rel}${quote})`;
    });

    if (updated !== original) {
      fs.writeFileSync(file, updated, 'utf8');
      rewrittenCount++;
    }
  }
  console.log(`postbuild: rewrote ~/ aliases in ${rewrittenCount} file(s)`);
}

function copyDir(from, to) {
  if (!fs.existsSync(from)) return 0;
  fs.mkdirSync(to, { recursive: true });
  let count = 0;
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const srcPath = path.join(from, entry.name);
    const dstPath = path.join(to, entry.name);
    if (entry.isDirectory()) {
      count += copyDir(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
      count++;
    }
  }
  return count;
}

rewriteAliases();
const dataCount = copyDir(path.join(srcDir, 'data'), path.join(distDir, 'data'));
const migCount = copyDir(path.join(srcDir, 'db', 'migrations'), path.join(distDir, 'db', 'migrations'));
console.log(`postbuild: copied ${dataCount} data asset(s) and ${migCount} migration file(s)`);
