'use strict';
const { createHash, createHmac } = require('node:crypto');
const hash = (data, algorithm = 'sha256') => createHash(algorithm).update(data).digest('hex');
const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const hmac = (key, text) => createHmac('sha256', key).update(text).digest();

function sign(method, address, body, credentials, region, now = new Date()) {
  const url = new URL(address);
  const timestamp = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = timestamp.slice(0, 8);
  const headers = {
    host: url.host,
    'x-amz-content-sha256': hash(body),
    'x-amz-date': timestamp,
    'x-amz-security-token': credentials.token,
  };
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map(name => `${name}:${headers[name].trim()}\n`).join('');
  const path = url.pathname.split('/').map(encode).join('/');
  const query = [...url.searchParams].map(([key, value]) => `${encode(key)}=${encode(value)}`).sort().join('&');
  const canonical = [method, path, query, canonicalHeaders, names.join(';'), hash(body)].join('\n');
  const scope = `${day}/${region}/iotdata/aws4_request`;
  const toSign = `AWS4-HMAC-SHA256\n${timestamp}\n${scope}\n${hash(canonical)}`;
  let key = hmac(`AWS4${credentials.secretKey}`, day);
  for (const part of [region, 'iotdata', 'aws4_request']) {
    const next = hmac(key, part); key.fill(0); key = next;
  }
  const signature = hmac(key, toSign).toString('hex'); key.fill(0);
  headers.Authorization = `AWS4-HMAC-SHA256 Credential=${credentials.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
  return headers;
}
module.exports = { sign, hash, encode };
