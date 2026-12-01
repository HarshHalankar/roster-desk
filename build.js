// Builds dist/index.html: a single self-contained file (inline CSS + JS) for static hosting.
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');
const css = read('style.css');
const js = ['src/engine.js', 'src/data.js', 'src/app.js'].map(read).join('\n;\n').replace(/<\/script/gi, '<\\/script');
const head = `<title>Roster Desk</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap">
<style>\n${css}\n</style>`;
const body = `<div class="shell" id="app"></div>\n<script>\n${js}\n</script>`;
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/artifact.html', head + '\n' + body + '\n');          // fragment (hosting wraps it in a document)
fs.writeFileSync('dist/index.html', `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n${head}\n</head><body>\n${body}\n</body></html>\n`);
console.log('built', fs.statSync('dist/index.html').size, 'bytes');
