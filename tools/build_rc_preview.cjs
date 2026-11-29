// Builds the private RC demo in a separate empty directory.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const root = path.resolve(__dirname,'..');
const git = args => execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
const output = process.argv[2] && path.resolve(process.argv[2]);
if (!output || output === root || output.startsWith(root+path.sep) ||
    (fs.existsSync(output) && fs.readdirSync(output).length)) {
  throw new Error('Use an empty output directory outside the Watchlist checkout.');
}
if (git(['status','--porcelain'])) throw new Error('Build the RC preview from a clean checkout.');
const sourceRef = git(['rev-parse','HEAD']);
fs.mkdirSync(output,{recursive:true});

const basePattern = /'https:\/\/(?:raw\.githubusercontent\.com|cdn\.jsdelivr\.net)\/[^']*aganunu\/watchlist[^']*\/index\.html'/g;
const original = fs.readFileSync(path.join(root,'index.html'),'utf8');
const html = original
  .replace(basePattern,"new URL('./rc-base.js',location.href).href")
  .replace(/const SUPABASE_URL='[^']+',SUPABASE_KEY='[^']+';/,
    "const SUPABASE_URL=new URL('./__rc_api',location.href).href,SUPABASE_KEY='rc-fixture';")
  .replace(/CLOUD_RECOVERY_REDIRECT='[^']+'/,"CLOUD_RECOVERY_REDIRECT=new URL('./',location.href).href")
  .replace('<head>',`<head>
<meta name="robots" content="noindex, nofollow">
<meta name="watchlist-source-ref" content="${sourceRef}">
<meta http-equiv="Content-Security-Policy" content="form-action 'none'; object-src 'none'; base-uri 'self'">
<script src="./rc-fixture.js"></script>`)
  .replace('<body>',`<body><aside style="padding:8px 12px;background:#283341;color:white;font:14px system-ui">
Изолированная RC-сборка. Только тестовые данные. Для входа используйте demo@example.test и Preview-only-15.
Синхронизация и QR в демо работают между вкладками одного браузера.</aside>`);
const worker = fs.readFileSync(path.join(root,'sw.js'),'utf8')
  .replace(basePattern,"new URL('./rc-base.js',self.location.href).href")
  .replace('  INDEX_URL,',"  INDEX_URL,\n  new URL('./rc-fixture.js',self.location.href).href,");
if (!html.includes("SUPABASE_KEY='rc-fixture'") || !html.includes('rc-base.js') || !worker.includes('rc-base.js') ||
    /https:\/\/[a-z0-9]+\.supabase\.co/.test(html) || html.includes('aganunu.github.io/watchlist')) {
  throw new Error('RC preview source did not pass backend isolation checks.');
}

const fixture = fs.readFileSync(path.join(__dirname,'rc_preview_fixture.js'),'utf8');
fs.writeFileSync(path.join(output,'index.html'),html);
fs.writeFileSync(path.join(output,'sw.js'),worker);
fs.writeFileSync(path.join(output,'rc-fixture.js'),fixture);
fs.writeFileSync(path.join(output,'rc-base.js'),`const DATA = ${JSON.stringify({
  movies:[{title:'Демонстрационный фильм',year:2024,type:'M',rating:8.1,desc:'Тестовая карточка',genres:['Драма']}],
  series:[{title:'Демонстрационный сериал',year:2023,type:'S',rating:8.3,desc:'Тестовая карточка сериала',genres:['Драма']}]
})};\nconst GENRE_COLORS = {};\n`);
for (const entry of ['manifest.webmanifest','v6-beta15.html','icon-180.png','icon-512.png','qrcode-generator-1.4.4.js']) {
  fs.copyFileSync(path.join(root,entry),path.join(output,entry));
}
