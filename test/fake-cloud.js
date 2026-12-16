'use strict';
const { passwordDigest, TclClient } = require('../lib/tcl-client');
const jwt = value => `header.${Buffer.from(JSON.stringify(value)).toString('base64url')}.signature`;
class FakeCloud {
  now = Date.parse('2026-01-02T03:04:05Z'); logins = 0; refreshes = 0; catalogs = 0; writes = [];
  rejectLogin = false; rejectWrites = false; applyWrites = true; online = true; getAuthFailures = 0;
  mqttEndpoint = 'sample-ats.iot.ap-southeast-1.amazonaws.com';
  items = [
    { deviceId: 'test-alpha', nickName: 'Test A', deviceName: 'Split AC', isOnline: 1 },
    { device_id: 'test-bravo', nick_name: 'Test B', device_name: 'Split AC', is_online: 0 },
    { deviceId: 'test-tv', nickName: 'TV', deviceName: 'Smart TV', isOnline: 1 },
  ];
  reports = new Map(['test-alpha', 'test-bravo'].map(id => [id, { powerSwitch: 1, targetTemperature: 25, currentTemperature: 28, temperatureType: 0 }]));
  ok = body => ({ status: 200, body: JSON.stringify(body) });
  data = body => this.ok({ code: 0, data: body });
  request = async (method, address, headers, body) => {
    const url = new URL(address); const input = body.length ? JSON.parse(body) : {};
    if (url.pathname === '/account/login') {
      this.logins++; this.loginDigest = input.password;
      return this.ok(this.rejectLogin ? { status: 0, message: 'secret-response-value' } : { status: 1, token: jwt({ exp: this.now / 1000 + 3600 }), user: { username: 'test-user' } });
    }
    if (url.pathname.endsWith('cloud_url_get')) return this.data({ cloud_url: 'https://cloud.tcljd.com', device_url: 'https://devices.tcljd.com', cloud_region: 'ap-southeast-1' });
    if (url.pathname.endsWith('refresh_tokens')) {
      this.refreshes++;
      return this.data({ saasToken: jwt({ expiredDate: this.now / 1000 + 3600 }), cognitoToken: jwt({ sub: 'ap-southeast-1:test-identity' }), mqttEndpoint: this.mqttEndpoint });
    }
    if (url.hostname.startsWith('cognito-identity.')) return this.ok({ Credentials: { AccessKeyId: 'test-access', SecretKey: 'test-secret', SessionToken: 'test-token', Expiration: this.now / 1000 + 120 } });
    if (url.pathname.endsWith('get_things')) {
      this.catalogs++; this.items[0].isOnline = this.online ? 1 : 0;
      return this.data(this.items);
    }
    if (method === 'GET' && url.pathname.endsWith('/shadow')) {
      if (this.getAuthFailures-- > 0) return { status: 403, body: '{}' };
      const id = decodeURIComponent(url.pathname.split('/')[2]);
      return this.ok({ state: { reported: this.reports.get(id) }, metadata: { reported: { currentTemperature: { timestamp: 100 } } } });
    }
    if (method === 'POST' && url.pathname.startsWith('/topics/')) {
      const topic = decodeURIComponent(url.pathname.slice(8));
      this.writes.push({ topic, desired: input.state.desired });
      if (this.rejectWrites) return { status: 403, body: '{}' };
      const id = topic.split('/')[2];
      if (this.applyWrites) Object.assign(this.reports.get(id), input.state.desired);
      return this.ok({});
    }
    throw new Error('Unexpected fake request');
  };
  client() { return new TclClient({ username: 'user@example.invalid', digest: passwordDigest('example-password') }, { request: this.request, now: () => this.now }); }
}
module.exports = FakeCloud;
