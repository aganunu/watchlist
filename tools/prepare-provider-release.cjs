'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createHash, createPrivateKey, sign, webcrypto} = require('node:crypto');
const {normalizeProviderRegistry} = require('./build_staging.cjs');

const repo = fs.realpathSync(path.join(__dirname, '..'));
const read = file => fs.readFileSync(file, 'utf8');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function browserVerifier() {
  const html = read(path.join(repo, 'index.html'));
  const core = html.match(/const B24Online = \(\(\) => \{[\s\S]*?\n\}\)\(\);/)[0];
  const start = html.indexOf('const B120Registry=');
  const end = html.indexOf('const B120_REGISTRY_KEY=', start);
  const context = {URL, TextDecoder, Uint8Array, atob, crypto:webcrypto};
  return vm.runInNewContext(core + '\n' + html.slice(start, end) + '\nB120Registry', context);
}

function outsideRepo(filename) {
  const relative = path.relative(repo, fs.realpathSync(filename));
  return relative.startsWith('..' + path.sep) || path.isAbsolute(relative);
}

async function prepare([configFile, payloadFile, keyId, keyFile, output, previous]) {
  if (!output || !keyFile || process.argv.length > 8) {
    throw Error('Usage: node tools/prepare-provider-release.cjs CONFIG PAYLOAD KEY_ID PRIVATE_PEM NEW_DIR [PREVIOUS_REGISTRY]');
  }
  const config = normalizeProviderRegistry(JSON.parse(read(configFile)));
  if (!config.channel || !config.keys?.some(entry => entry.id === keyId)) throw Error('Select a pinned key ID and release channel.');
  if (!outsideRepo(keyFile)) throw Error('Store the private key outside this checkout.');
  const payload = fs.readFileSync(payloadFile);
  if (!payload.length || payload.length > 384 * 1024) throw Error('Payload requires 1–393216 bytes.');
  const key = createPrivateKey(read(keyFile));
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails.namedCurve !== 'prime256v1') {
    throw Error('Expected an ECDSA P-256 private key.');
  }

  const signature = sign('sha256', payload, {key, dsaEncoding:'ieee-p1363'});
  const envelope = {alg:'ES256',keyId,payload:payload.toString('base64url'),signature:signature.toString('base64url')};
  const verifier = browserVerifier();
  const next = await verifier.verify(envelope, config);
  if (next.expiresAt <= Date.now()) throw Error('The proposed registry has expired.');
  if (previous) {
    const accepted = await verifier.verify(JSON.parse(read(previous)), config);
    if (next.revision <= accepted.revision) throw Error('Use a revision greater than the previous signed registry.');
  } else if (next.revision !== 1) {
    throw Error('Provide the preceding signed registry unless starting at revision 1.');
  }

  const dir = path.resolve(output);
  if (fs.existsSync(dir)) throw Error('Choose a new release directory.');
  const stage = fs.mkdtempSync(path.join(path.dirname(dir), '.watchlist-registry-'));
  const versioned = 'registry-v' + next.revision + '.json';
  try {
    const bytes = JSON.stringify(envelope) + '\n';
    fs.writeFileSync(path.join(stage, versioned), bytes);
    fs.writeFileSync(path.join(stage, 'registry.json'), bytes);
    fs.writeFileSync(path.join(stage, 'SHA256SUMS.txt'), [versioned,'registry.json'].map(name=>sha(bytes)+'  '+name+'\n').join(''));
    fs.writeFileSync(path.join(stage, 'release.json'), JSON.stringify({
      channel:config.channel, endpoint:config.url, revision:next.revision, keyId,
      expiresAt:next.expiresAt, indexedEntries:next.entries.size, sha256:sha(bytes)
    }, null, 2)+'\n');
    fs.renameSync(stage, dir);
  } finally {
    fs.rmSync(stage,{recursive:true,force:true});
  }
  console.log('Prepared signed',config.channel,'revision',next.revision,'in',dir);
}

if (require.main === module) {
  prepare(process.argv.slice(2)).catch(error=>{
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = {browserVerifier};
