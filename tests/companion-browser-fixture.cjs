const {execFileSync, spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const {createInterface} = require('node:readline');

async function bootCompanion(root, origin) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'watchlist-companion-'));
  const env = {...process.env, PYTHONIOENCODING:'utf-8'};
  let child;
  async function stop() {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  }
  async function close() {
    await stop();
    fs.rmSync(directory, {recursive:true, force:true});
  }
  try {
    const fixture = JSON.parse(execFileSync('python', ['-B','-m','tests.test_companion','--browser-fixture',directory],
      {cwd:root,env,encoding:'utf8'}));
    child = spawn('python', ['-B','-u','-m','companion','--config',fixture.config,'serve',
      '--cert',fixture.cert,'--key',fixture.key,'--origin',origin,'--port','0'],
    {cwd:root,env,stdio:['ignore','pipe','ignore']});
    const catalogueUrl = await new Promise((resolve,reject) => {
      const lines = createInterface({input:child.stdout});
      const deadline = setTimeout(() => reject(new Error('Companion startup timed out.')), 12000);
      child.once('error', reject);
      child.once('exit', () => reject(new Error('Companion exited before serving its fixture.')));
      lines.on('line', line => {
        if (!line.startsWith('https://')) return;
        clearTimeout(deadline);
        resolve(line);
      });
      lines.once('close', () => clearTimeout(deadline));
    });
    const base = new URL(catalogueUrl).origin;
    const ca = fs.readFileSync(fixture.cert);
    const responses = [];
    const attach = page => page.route(base+'/**', async route => {
      const request = route.request();
      const headers = Object.fromEntries(Object.entries(await request.allHeaders()).filter(([key]) => [
        'origin','range','if-range','access-control-request-method','access-control-request-headers',
        'access-control-request-private-network'
      ].includes(key)));
      try {
        const result = await new Promise((resolve,reject) => {
          // Chromium has no fixture CA in its system store. Keep certificate and hostname
          // verification enabled on the isolated HTTPS hop to the actual companion.
          const client = https.request(request.url(), {ca,method:request.method(),headers}, response => {
            const chunks = [];
            response.on('data', chunk => chunks.push(chunk));
            response.on('end', () => resolve({
              status:response.statusCode,body:Buffer.concat(chunks),
              headers:Object.fromEntries(Object.entries(response.headers).filter(([,value])=>typeof value==='string'))
            }));
            response.on('error', reject);
          });
          client.setTimeout(5000, () => client.destroy(new Error('Fixture request timed out.')));
          client.on('error', reject);
          client.end();
        });
        responses.push({path:new URL(request.url()).pathname,status:result.status,range:headers.range});
        await route.fulfill(result);
      } catch (_) {
        await route.abort('failed');
      }
    });
    return {attach, catalogueUrl, responses, stop, close};
  } catch (error) {
    await close();
    throw error;
  }
}

module.exports = {bootCompanion};
