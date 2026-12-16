'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sign } = require('../lib/aws-v4');
const { passwordDigest, serviceUrl, iotUrl } = require('../lib/tcl-client');
const FakeCloud = require('./fake-cloud');
const credentials = { accessKey: 'AKIDEXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', token: 'TESTTOKEN' };
const now = new Date('2026-01-02T03:04:05Z');

test('GET signature matches the independently verified botocore vector', () => {
  const headers = sign('GET', 'https://sample-ats.iot.ap-southeast-1.amazonaws.com/things/test-device/shadow', Buffer.alloc(0), credentials, 'ap-southeast-1', now);
  assert.match(headers.Authorization, /Signature=6f7f27b569d8a0a683ad52450de259164de534f650ff00904f9e916c3b3db951$/);
});
test('encoded publish signature matches botocore', () => {
  const headers = sign('POST', 'https://sample-ats.iot.ap-southeast-1.amazonaws.com/topics/%24aws%2Fthings%2Ftest-device%2Fshadow%2Fupdate?qos=1', Buffer.from('{"state":{"desired":{"powerSwitch":0}}}'), credentials, 'ap-southeast-1', now);
  assert.match(headers.Authorization, /Signature=de731dc29fcc7d46806ec68c654faf9545b3c74d816b13c9e7c15c2a7e9171a4$/);
});
test('discovery includes all supported aircons, including offline ones, and excludes a TV', async () => {
  const cloud = new FakeCloud(); const client = cloud.client();
  assert.deepEqual(await client.listDevices(), [{ id: 'test-alpha', name: 'Test A', online: true }, { id: 'test-bravo', name: 'Test B', online: false }]);
  assert.equal(cloud.loginDigest, passwordDigest('example-password'));
  const state = await client.read('test-alpha');
  assert.equal(state.temperature, 28); assert.equal(state.setpoint, 25); assert.equal(state.power, true);
  assert.equal(state.metadata.currentTemperature.timestamp, 100);
  await client.read('test-bravo'); assert.equal(cloud.logins, 1); assert.equal(cloud.catalogs, 1);
});
test('concurrent devices share authentication and AWS credentials refresh without relogin', async () => {
  const cloud = new FakeCloud(); const client = cloud.client();
  await Promise.all([client.read('test-alpha'), client.read('test-bravo')]);
  assert.equal(cloud.logins, 1); assert.equal(cloud.refreshes, 1);
  cloud.now += 70000; await client.read('test-alpha');
  assert.equal(cloud.logins, 1); assert.equal(cloud.refreshes, 2);
});
test('rejected login backs off and never exposes the vendor response', async () => {
  const cloud = new FakeCloud(); cloud.rejectLogin = true; const client = cloud.client();
  await assert.rejects(client.listDevices(), error => !error.message.includes('secret-response-value'));
  await assert.rejects(client.listDevices(), /backoff/); assert.equal(cloud.logins, 1);
});
test('status authentication rejection renews the session once', async () => {
  const cloud = new FakeCloud(); const client = cloud.client();
  await client.read('test-alpha'); cloud.getAuthFailures = 1;
  assert.equal((await client.read('test-alpha')).power, true); assert.equal(cloud.logins, 2);
});
test('power and temperature commands change only the requested device and property', async () => {
  const cloud = new FakeCloud(); const client = cloud.client();
  await client.requestSetpoint('test-alpha', 26); await client.requestPower('test-alpha', false);
  assert.deepEqual(cloud.writes, [
    { topic: '$aws/things/test-alpha/shadow/update', desired: { targetTemperature: 26 } },
    { topic: '$aws/things/test-alpha/shadow/update', desired: { powerSwitch: 0 } },
  ]);
  assert.equal((await client.read('test-alpha')).power, false);
  assert.equal((await client.read('test-bravo')).setpoint, 25);
});
test('invalid, missing and offline commands never publish', async () => {
  const cloud = new FakeCloud(); const client = cloud.client();
  for (const value of [15, 32, 25.5, NaN, Infinity]) await assert.rejects(client.requestSetpoint('test-alpha', value));
  await assert.rejects(client.requestPower('unknown', true));
  cloud.online = false; cloud.now += 11000;
  await assert.rejects(client.requestPower('test-alpha', false), /offline/);
  assert.equal(cloud.writes.length, 0);
});
test('failed writes are not automatically resent', async () => {
  const cloud = new FakeCloud(); cloud.rejectWrites = true;
  await assert.rejects(cloud.client().requestPower('test-alpha', false)); assert.equal(cloud.writes.length, 1);
});
test('Fahrenheit devices expose Celsius and receive native setpoint units', async () => {
  const cloud = new FakeCloud(); cloud.reports.set('test-alpha', { powerSwitch: 1, targetTemperature: 77, currentTemperature: 86, temperatureType: 1 });
  const client = cloud.client(); const state = await client.read('test-alpha');
  assert.equal(state.setpoint, 25); assert.equal(state.temperature, 30);
  await client.requestSetpoint('test-alpha', 26); assert.deepEqual(cloud.writes[0].desired, { targetTemperature: 79 });
});
test('untrusted service hosts and credential-bearing URLs are rejected', () => {
  for (const url of ['http://cloud.tcljd.com', 'https://cloud.tcljd.com.evil.invalid', 'https://user:pass@cloud.tcljd.com', 'https://cloud.tcljd.com:8443']) assert.throws(() => serviceUrl(url));
  assert.throws(() => iotUrl('https://sample.iot.us-east-1.amazonaws.com', 'ap-southeast-1'));
  assert.throws(() => iotUrl('http://sample.iot.ap-southeast-1.amazonaws.com', 'ap-southeast-1'));
});
test('secure MQTT endpoint formats normalize to the AWS HTTPS data API', async () => {
  const host = 'sample-ats.iot.ap-southeast-1.amazonaws.com';
  for (const endpoint of [host, `${host}:8883`, `https://${host}`, `https://${host}:8883`, `mqtts://${host}:8883`, `ssl://${host}:8883`, `wss://${host}/mqtt`, `  ${host}  `]) {
    assert.equal(iotUrl(endpoint, 'ap-southeast-1'), `https://${host}`);
    const cloud = new FakeCloud(); cloud.mqttEndpoint = endpoint;
    assert.equal((await cloud.client().read('test-alpha')).setpoint, 25);
  }
});
test('MQTT normalization preserves hostname, region, userinfo and port restrictions', () => {
  const host = 'sample-ats.iot.ap-southeast-1.amazonaws.com';
  for (const endpoint of [`mqtt://${host}:1883`, `ws://${host}/mqtt`, `https://${host}:8443`, `ssl://user:pass@${host}:8883`, 'mqtts://evil.invalid:8883', 'mqtts://sample-ats.iot.us-east-1.amazonaws.com:8883', '', null]) {
    assert.throws(() => iotUrl(endpoint, 'ap-southeast-1'));
  }
  assert.throws(() => iotUrl(host, 'ap-southeast-1|evil'));
});
test('closed sessions cannot perform more network calls', async () => {
  const cloud = new FakeCloud(); const client = cloud.client(); client.close();
  await assert.rejects(client.listDevices(), /closed/); assert.equal(cloud.logins, 0);
});
