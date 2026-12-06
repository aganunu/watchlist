'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {normalizeProviderRegistry} = require('./build_staging.cjs');
const {browserVerifier} = require('./prepare-provider-release.cjs');

async function install([configFile, releaseDir, documentRoot]) {
  if (!documentRoot || process.argv.length !== 5) {
    throw Error('Usage: node tools/install-provider-release.cjs CONFIG PREPARED_RELEASE EXISTING_REGISTRY_DIRECTORY');
  }
  const parse = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const config = normalizeProviderRegistry(parse(configFile));
  const root = fs.realpathSync(documentRoot);
  if (!config.channel || !new URL(config.url).pathname.endsWith('/registry.json') || !fs.statSync(root).isDirectory()) {
    throw Error('Use an existing service directory for a channel-scoped registry.json.');
  }
  const manifest = parse(path.join(releaseDir,'release.json'));
  const source = fs.readFileSync(path.join(releaseDir,'registry.json'));
  const verify = browserVerifier().verify;
  const registry = await verify(JSON.parse(source), config);
  if (registry.expiresAt <= Date.now() || manifest.channel !== config.channel || manifest.endpoint !== config.url ||
      manifest.revision !== registry.revision || manifest.sha256 !== createHash('sha256').update(source).digest('hex')) {
    throw Error('Release verification failed for this configured destination.');
  }

  const lock = path.join(root,'.watchlist-registry.lock');
  const fd = fs.openSync(lock,'wx');
  let staging;
  try {
    const current = path.join(root,'registry.json');
    const activeExists = fs.existsSync(current);
    const prior = activeExists ? await Promise.resolve().then(()=>verify(parse(current),config)).catch(()=>null) : null;
    const archiveVersions = fs.readdirSync(root).map(name=>Number(/^registry-v([1-9][0-9]*)\.json$/.exec(name)?.[1]))
      .filter(Number.isSafeInteger);
    const latestVersion = archiveVersions.reduce((max,version)=>Math.max(max,version),0);
    let latest = null;
    if (latestVersion >= (prior?.revision || 1)) {
      const archive = path.join(root,'registry-v'+latestVersion+'.json');
      latest = await verify(parse(archive),config);
      if (latest.revision !== latestVersion) throw Error('Signed archive revision differs from its file name.');
    }
    if (prior && registry.revision <= prior.revision || latest && registry.revision < latest.revision) {
      throw Error('The active registry or its signed archive has the same or a newer revision.');
    }
    if (activeExists && !prior && !latest) throw Error('Cannot recover the active registry without a signed archive.');
    if (!activeExists && !latest && registry.revision !== 1) {
      throw Error('A new service must start with the first revision.');
    }

    const archived = path.join(root,'registry-v'+registry.revision+'.json');
    if (fs.existsSync(archived)) {
      if (!fs.readFileSync(archived).equals(source)) throw Error('An archive already exists for a different payload.');
    } else fs.writeFileSync(archived,source,{flag:'wx'});

    staging = fs.mkdtempSync(path.join(root,'.watchlist-promote-'));
    const candidate = path.join(staging,'registry.json');
    fs.writeFileSync(candidate,source);
    fs.renameSync(candidate,current);
    console.log('Installed',config.channel,'revision',registry.revision,'in',root);
  } finally {
    if (staging) fs.rmSync(staging,{recursive:true,force:true});
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}

install(process.argv.slice(2)).catch(error=>{
  console.error(error.message);
  process.exitCode = 1;
});
