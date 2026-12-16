'use strict';
const https = require('node:https');
const { randomUUID } = require('node:crypto');
const { sign, hash, encode } = require('./aws-v4');

class TclError extends Error {
  constructor(message, authentication = false) { super(message); this.name = 'TclError'; this.authentication = authentication; }
}
const LOGIN = 'https://pa.account.tcl.com/account/login?clientId=54148614';
const CLOUD = 'https://prod-center.aws.tcljd.com/v3/global/cloud_url_get';
const AIRCON = /^(?:split ac(?: fresh air)?|portable ac|window ac|cylindrical ac|duct(?: ac)?)(?:-\d+)?$/i;
const pick = (object, ...keys) => keys.map(key => object?.[key]).find(value => value !== undefined && value !== null);
const passwordDigest = password => hash(password, 'md5');
function serviceUrl(address) {
  let url;
  try { url = new URL(address); } catch { throw new TclError('TCL returned an unexpected service URL'); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')
      || !/^(?:[a-z0-9-]+\.)*(?:tcl\.com|tcljd\.com)$/i.test(url.hostname)) {
    throw new TclError('TCL returned an unexpected service URL');
  }
  return url.href.replace(/\/$/, '');
}
function iotUrl(address, region) {
  let url;
  if (typeof region !== 'string' || !/^[a-z]{2}(?:-[a-z]+)+-\d$/.test(region)) throw new TclError('Invalid AWS IoT region');
  try {
    if (typeof address !== 'string' || !address.trim()) throw new Error();
    const endpoint = address.trim();
    url = new URL(endpoint.includes('://') ? endpoint : `https://${endpoint}`);
  } catch { throw new TclError('TCL returned an invalid AWS IoT endpoint address'); }
  // TCL returns an MQTT endpoint, while this client uses IoT's HTTPS data API.
  // Keep the validated AWS hostname; MQTT/WebSocket transport hints are not REST ports.
  if (!['https:', 'mqtts:', 'ssl:', 'wss:'].includes(url.protocol) || url.username || url.password || (url.port && !['443', '8883'].includes(url.port))) {
    throw new TclError('TCL returned an unsupported AWS IoT endpoint transport');
  }
  if (!new RegExp(`^[a-z0-9-]+\\.iot\\.${region.replaceAll('.', '\\.')}\\.amazonaws\\.com(?:\\.cn)?$`, 'i').test(url.hostname)) {
    throw new TclError('TCL returned an AWS IoT endpoint outside its account region');
  }
  return `https://${url.hostname}`;
}
function jwt(token, key, fallback) {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())[key] ?? fallback; } catch { return fallback; }
}
function transport(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const request = https.request(url, { method, headers }, response => {
      const chunks = []; let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 1024 * 1024) request.destroy(new Error('Response too large'));
        else chunks.push(chunk);
      });
      response.on('end', () => resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', () => reject(new TclError('TCL HTTPS response failed')));
    });
    // An absolute deadline covers connection, TLS and response streaming.
    const timeout = setTimeout(() => request.destroy(new Error('Timeout')), 20000);
    request.on('close', () => clearTimeout(timeout));
    request.on('error', () => reject(new TclError('TCL HTTPS connection failed; check network and certificate trust')));
    request.end(body);
  });
}
function number(object, key) {
  const value = object?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
function snapshot(item, shadow, now) {
  if (!shadow.state?.reported || typeof shadow.state.reported !== 'object') throw new TclError('Aircon has no reported state');
  const reported = shadow.state.reported;
  const celsius = key => {
    const value = number(reported, key);
    return value === null ? null : number(reported, 'temperatureType') === 1 ? (value - 32) / 1.8 : value;
  };
  const power = number(reported, 'powerSwitch');
  return {
    id: String(pick(item, 'device_id', 'deviceId')),
    name: pick(item, 'nick_name', 'nickName', 'device_name', 'deviceName'),
    online: String(pick(item, 'is_online', 'isOnline')) === '1',
    power: power === null ? null : power === 1,
    setpoint: celsius('targetTemperature'), temperature: celsius('currentTemperature'),
    fahrenheit: number(reported, 'temperatureType') === 1,
    reported, metadata: shadow.metadata?.reported ?? {}, fetchedAt: now,
  };
}

class TclClient {
  #username; #digest; #transport; #now; #auth; #session; #catalog = []; #catalogUntil = 0; #retryAfter = 0;
  #queue = Promise.resolve(); #closed = false;
  constructor({ username, digest }, { request = transport, now = Date.now } = {}) {
    if (typeof username !== 'string' || !username.trim() || !/^[a-f0-9]{32}$/.test(digest ?? '')) throw new TclError('TCL Home credentials are required');
    this.#username = username.trim(); this.#digest = digest; this.#transport = request; this.#now = now;
  }
  #serial(work) {
    const next = this.#queue.then(() => { if (this.#closed) throw new TclError('Account session is closed'); return work(); });
    this.#queue = next.catch(() => {}); return next;
  }
  async #request(method, url, headers, body, stage) {
    let response;
    try { response = await this.#transport(method, url, headers, body); }
    catch { throw new TclError(`${stage}: HTTPS connection failed`); }
    if (response.status < 200 || response.status >= 300) throw new TclError(`${stage}: HTTP ${response.status}`, [401, 403].includes(response.status));
    if (!response.body?.trim()) return {};
    try { const parsed = JSON.parse(response.body); if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error(); return parsed; }
    catch { throw new TclError(`${stage}: invalid JSON response`); }
  }
  #post(url, body, headers, stage) {
    return this.#request('POST', url, { 'User-Agent': 'Android', 'Content-Type': 'application/json; charset=UTF-8', ...headers }, Buffer.from(JSON.stringify(body)), stage);
  }
  #data(response, stage) {
    if (response.code !== undefined && !['0', '200'].includes(String(response.code))) throw new TclError(`${stage}: TCL request rejected`, ['401', '403'].includes(String(response.code)));
    if (response.data == null) throw new TclError(`${stage}: missing data`);
    return response.data;
  }
  async #ensure() {
    const now = this.#now(); const seconds = now / 1000;
    if (this.#session && seconds + 60 < this.#session.credentials.expires && seconds + 60 < this.#session.expires) return;
    if (now < this.#retryAfter) throw new TclError('Account reconnect backoff; retry on next poll');
    this.#retryAfter = now + 30000;
    if (!this.#auth || seconds + 60 >= this.#auth.expires) {
      const login = await this.#post(LOGIN, {
        equipment: 2, password: this.#digest, osType: 1, username: this.#username,
        clientVersion: '4.8.1', osVersion: '6.0', deviceModel: 'AndroidAndroid SDK built for x86', captchaRule: 2, channel: 'app',
      }, { th_platform: 'android', th_version: '4.8.1', th_appbulid: '830' }, 'Sign-in');
      if (String(login.status) !== '1' || !login.token || !login.user?.username) throw new TclError('TCL sign-in rejected; check password login or account verification', true);
      this.#auth = { userId: login.user.username, token: login.token, expires: jwt(login.token, 'exp', seconds + 900) };
    }
    const cloud = this.#data(await this.#post(CLOUD, { ssoId: this.#auth.userId, ssoToken: this.#auth.token }, {}, 'Cloud region'), 'Cloud region');
    const region = pick(cloud, 'cloud_region', 'cloudRegion');
    if (typeof region !== 'string' || !/^[a-z]{2}(?:-[a-z]+)+-\d$/.test(region)) throw new TclError('Invalid cloud region');
    const cloudUrl = serviceUrl(pick(cloud, 'cloud_url', 'cloudUrl'));
    const deviceUrl = serviceUrl(pick(cloud, 'device_url', 'deviceUrl') ?? cloudUrl);
    const tokens = this.#data(await this.#post(`${cloudUrl}/v3/auth/refresh_tokens`, { userId: this.#auth.userId, ssoToken: this.#auth.token, appId: 'wx6e1af3fa84fbe523' }, {}, 'Session refresh'), 'Session refresh');
    const saas = pick(tokens, 'saas_token', 'saasToken'); const cognito = pick(tokens, 'cognito_token', 'cognitoToken');
    if (typeof saas !== 'string' || typeof cognito !== 'string') throw new TclError('TCL did not return session tokens');
    const endpoint = iotUrl(pick(tokens, 'mqtt_endpoint', 'mqttEndpoint') ?? '', region);
    const identity = jwt(cognito, 'sub', null);
    if (typeof identity !== 'string' || !identity.startsWith(`${region}:`)) throw new TclError('Invalid TCL identity token');
    const aws = (await this.#post(`https://cognito-identity.${region}.amazonaws.com/`, { IdentityId: identity, Logins: { 'cognito-identity.amazonaws.com': cognito } }, { 'X-Amz-Target': 'AWSCognitoIdentityService.GetCredentialsForIdentity', 'Content-Type': 'application/x-amz-json-1.1' }, 'AWS credentials')).Credentials;
    if (!aws?.AccessKeyId || !aws.SecretKey || !aws.SessionToken || !Number.isFinite(aws.Expiration)) throw new TclError('Invalid AWS session credentials');
    this.#session = { region, deviceUrl, endpoint, saas, expires: jwt(saas, 'expiredDate', seconds + 900), credentials: { accessKey: aws.AccessKeyId, secretKey: aws.SecretKey, token: aws.SessionToken, expires: aws.Expiration } };
    this.#catalogUntil = 0; this.#retryAfter = 0;
  }
  async #devices(force = false) {
    if (force || this.#now() >= this.#catalogUntil) {
      const timestamp = String(this.#now()); const nonce = randomUUID().replaceAll('-', '').slice(0, 16);
      const data = this.#data(await this.#post(`${this.#session.deviceUrl}/v3/user/get_things`, {}, {
        platform: 'android', appversion: '5.4.1', thomeversion: '4.8.1', 'accept-language': 'en',
        accesstoken: this.#session.saas, timestamp, nonce, sign: hash(timestamp + nonce + this.#session.saas, 'md5'),
      }, 'Device list'), 'Device list');
      if (!Array.isArray(data)) throw new TclError('Invalid device list');
      this.#catalog = data; this.#catalogUntil = this.#now() + 10000;
    }
    return this.#catalog;
  }
  #aircon(item) { return AIRCON.test(String(pick(item, 'device_name', 'deviceName') ?? '')); }
  async #device(id) {
    const item = (await this.#devices()).find(value => String(pick(value, 'device_id', 'deviceId')) === id);
    if (!item || !this.#aircon(item)) throw new TclError('Aircon was not found in this TCL account');
    return item;
  }
  async #aws(method, path, body = Buffer.alloc(0)) {
    const address = this.#session.endpoint + path;
    const headers = sign(method, address, body, this.#session.credentials, this.#session.region, new Date(this.#now()));
    return this.#request(method, address, { ...headers, 'Content-Type': 'application/json' }, body, 'AWS IoT');
  }
  async #authenticated(work) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try { await this.#ensure(); return await work(); }
      catch (error) {
        if (!error.authentication || attempt || !this.#auth) throw error;
        this.#auth = null; this.#session = null; this.#retryAfter = 0;
      }
    }
  }
  listDevices() {
    return this.#serial(() => this.#authenticated(async () => (await this.#devices(true)).filter(item => this.#aircon(item) && pick(item, 'device_id', 'deviceId')).map(item => ({
      id: String(pick(item, 'device_id', 'deviceId')),
      name: String(pick(item, 'nick_name', 'nickName', 'device_name', 'deviceName')),
      online: String(pick(item, 'is_online', 'isOnline')) === '1',
    }))));
  }
  async #read(id) {
    const item = await this.#device(id);
    const shadow = await this.#aws('GET', `/things/${encode(id)}/shadow`);
    return snapshot(item, shadow, this.#now());
  }
  read(id) { return this.#serial(() => this.#authenticated(() => this.#read(id))); }
  requestPower(id, value) {
    if (typeof value !== 'boolean') return Promise.reject(new TclError('Power must be on or off'));
    return this.#change(id, 'powerSwitch', value);
  }
  requestSetpoint(id, value) {
    if (!Number.isInteger(value) || value < 16 || value > 31) return Promise.reject(new TclError('Setpoint must be a whole number from 16 to 31 degrees Celsius'));
    return this.#change(id, 'targetTemperature', value);
  }
  #change(id, property, value) {
    return this.#serial(async () => {
      const before = await this.#authenticated(() => this.#read(id));
      if (!before.online) throw new TclError('Aircon is offline; no command sent');
      const nativeValue = property === 'powerSwitch' ? Number(value) : before.fahrenheit ? Math.round(value * 1.8 + 32) : value;
      const body = Buffer.from(JSON.stringify({ state: { desired: { [property]: nativeValue } }, clientToken: `mobile_${Math.floor(this.#now() / 1000)}` }));
      // Never retry a publish: a lost response leaves its outcome uncertain.
      await this.#aws('POST', `/topics/${encode(`$aws/things/${id}/shadow/update`)}?qos=1`, body);
    });
  }
  close() { this.#closed = true; this.#auth = null; this.#session = null; this.#digest = null; this.#catalog = []; }
}
module.exports = { TclClient, TclError, passwordDigest, serviceUrl, iotUrl, snapshot, transport };
