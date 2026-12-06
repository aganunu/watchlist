'use strict';

const {createPrivateKey, sign} = require('node:crypto');
const {readFileSync, writeFileSync} = require('node:fs');

const [source, keyPath, output] = process.argv.slice(2);
if (!source || !keyPath || !output || process.argv.length !== 5) {
  console.error('Usage: node tools/sign-provider-registry.cjs PAYLOAD.json PRIVATE-KEY.pem NEW-REGISTRY.json');
  process.exit(2);
}
const key = createPrivateKey(readFileSync(keyPath));
if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails.namedCurve !== 'prime256v1') {
  throw Error('Expected an ECDSA P-256 signing key.');
}
const payload = readFileSync(source);
if (payload.length > 384 * 1024) throw Error('Registry exceeds 384 KiB.');
const data = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(payload));
if (data.schema !== 1 || !Number.isSafeInteger(data.revision) || data.revision < 1 ||
    !Number.isSafeInteger(data.issuedAt) || !Number.isSafeInteger(data.expiresAt) ||
    data.expiresAt <= data.issuedAt || data.expiresAt - data.issuedAt > 35 * 86400000 ||
    typeof data.commons !== 'boolean' || !Array.isArray(data.providers)) {
  throw Error('Invalid registry schema, revision or dates.');
}
const signature = sign('sha256', payload, {key, dsaEncoding:'ieee-p1363'});
writeFileSync(output, JSON.stringify({alg:'ES256', payload:payload.toString('base64url'),
  signature:signature.toString('base64url')})+'\n', {flag:'wx'});
