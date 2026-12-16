'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const Accounts = require('../lib/accounts');
const FakeCloud = require('./fake-cloud');

class FakeDevice {
  constructor(homey, data, store, driver) {
    this.homey = homey; this.data = data; this.store = store; this.driver = driver;
    this.values = {}; this.listeners = {}; this.available = false;
  }
  getData() { return this.data; }
  getStoreValue(key) { return this.store[key]; }
  async setStoreValue(key, value) { this.store[key] = value; }
  getSetting() { return 30; }
  registerCapabilityListener(name, listener) { this.listeners[name] = listener; }
  async setCapabilityValue(name, value) { this.values[name] = value; }
  async setAvailable() { this.available = true; this.reason = null; }
  async setUnavailable(reason) { this.available = false; this.reason = reason; }
}
// Homey injects this module on the hub; use a narrow SDK adapter for desktop tests.
const originalLoad = Module._load;
let AirconDevice;
try {
  Module._load = function(request, ...rest) { return request === 'homey' ? { Device: FakeDevice } : originalLoad.call(this, request, ...rest); };
  AirconDevice = require('../drivers/aircon/device');
} finally { Module._load = originalLoad; }

async function setup(ids = ['test-alpha']) {
  const cloud = new FakeCloud(); const records = new Map(); const timers = new Map(); let nextTimer = 0;
  const accounts = new Accounts({ get: key => records.get(key), set: (key, value) => records.set(key, value) }, () => cloud.client());
  const lease = await accounts.pair('user@example.invalid', 'example');
  const devices = []; const driver = { getDevices: () => devices };
  const homey = { app: { accounts }, setTimeout: (fn, delay) => { timers.set(++nextTimer, { fn, delay }); return nextTimer; }, clearTimeout: id => timers.delete(id) };
  for (const id of ids) devices.push(new AirconDevice(homey, { id }, { accountId: lease.accountId }, driver));
  await Promise.all(devices.map(device => device.onInit())); lease.release();
  return { cloud, devices, accounts, timers, records, accountId: lease.accountId };
}
test('Homey adapter restores reported capabilities, shares account login, and schedules 30-second polls', async () => {
  const f = await setup(['test-alpha', 'test-bravo']);
  assert.equal(f.cloud.logins, 1);
  assert.equal(f.devices[0].available, true);
  assert.deepEqual(f.devices[0].values, { onoff: true, target_temperature: 25, measure_temperature: 28 });
  assert.equal(f.devices[1].available, false); assert.match(f.devices[1].reason, /offline/);
  assert.ok([...f.timers.values()].every(timer => timer.delay === 30000));
  for (const device of f.devices) await device.onUninit();
  assert.equal(f.timers.size, 0);
  assert.ok(f.records.get('tclAccounts')[f.accountId]); // App shutdown preserves reconnect credentials.
});
test('deleting one device preserves credentials needed by another, and the last deletion removes them', async () => {
  const f = await setup(['test-alpha', 'test-bravo']);
  const first = f.devices.shift(); await first.onDeleted();
  assert.ok(f.records.get('tclAccounts')[f.accountId]);
  const last = f.devices.shift(); await last.onDeleted();
  assert.deepEqual(f.records.get('tclAccounts'), {}); assert.equal(f.timers.size, 0);
});
test('device capability requests reach the correct cloud device and update from reported state', async () => {
  const f = await setup();
  // Matching values are resolved without sending an unnecessary command.
  await f.devices[0].listeners.target_temperature(25);
  assert.equal(f.cloud.writes.length, 0);
  await assert.rejects(f.devices[0].listeners.target_temperature(25.5), /whole number/);
  assert.equal(f.devices[0].values.target_temperature, 25);
  await f.devices[0].onUninit();
});
test('a cloud failure marks the device unavailable and retains its last reported values', async () => {
  const f = await setup();
  f.cloud.now += 70000; f.cloud.rejectLogin = true;
  f.cloud.getAuthFailures = 1;
  await f.devices[0].poll();
  assert.equal(f.devices[0].available, false);
  assert.deepEqual(f.devices[0].values, { onoff: true, target_temperature: 25, measure_temperature: 28 });
  await f.devices[0].onUninit();
});
