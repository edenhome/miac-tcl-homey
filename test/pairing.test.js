'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Accounts = require('../lib/accounts');
const configurePairing = require('../lib/pairing');
const { passwordDigest } = require('../lib/tcl-client');
const devices = [{ id: 'test-alpha', name: 'Test A' }, { id: 'test-bravo', name: 'Test B' }];
function fixture() {
  const records = new Map(); const clients = [];
  const settings = { get: key => records.get(key), set: (key, value) => records.set(key, structuredClone(value)) };
  const accounts = new Accounts(settings, credentials => {
    const client = { credentials, closed: false, listDevices: async () => {
      if (credentials.digest === passwordDigest('wrong')) throw new Error('Rejected');
      return devices;
    }, close() { this.closed = true; } };
    clients.push(client); return client;
  });
  const handlers = {}; const session = { setHandler(name, handler) { handlers[name] = handler; } };
  return { accounts, records, clients, handlers, session, settings };
}
test('pairing lists selectable aircons and filters those already added', async () => {
  const f = fixture(); configurePairing(f.session, f.accounts, { existingIds: () => ['test-alpha'] });
  await f.handlers.login({ username: 'user@example.invalid', password: 'example' });
  const choices = await f.handlers.list_devices();
  assert.equal(choices.length, 1); assert.equal(choices[0].name, 'Test B'); assert.equal(choices[0].data.id, 'test-bravo');
  assert.deepEqual(Object.keys(choices[0].store), ['accountId']);
  assert.ok(!JSON.stringify(choices).includes('user@example.invalid'));
  assert.ok(!JSON.stringify(choices).includes(passwordDigest('example')));
  assert.equal(f.records.size, 0);
});
test('cancelled pairing discards unpersisted credentials and closes the session', async () => {
  const f = fixture(); configurePairing(f.session, f.accounts);
  await f.handlers.login({ username: 'user@example.invalid', password: 'example' });
  await f.handlers.disconnect(); assert.equal(f.clients[0].closed, true); assert.equal(f.records.size, 0);
  await assert.rejects(f.handlers.list_devices(), /Sign in/);
});
test('failed account change cannot expose the previous account device list', async () => {
  const f = fixture(); configurePairing(f.session, f.accounts);
  await f.handlers.login({ username: 'user@example.invalid', password: 'example' });
  await assert.rejects(f.handlers.login({ username: 'other@example.invalid', password: 'wrong' }));
  await assert.rejects(f.handlers.list_devices(), /Sign in/);
});
test('multiple selected devices share a client; activation persists reconnect credentials', async () => {
  const f = fixture(); const lease = await f.accounts.pair('user@example.invalid', 'example');
  const one = f.accounts.activate(lease.accountId); const two = f.accounts.activate(lease.accountId);
  assert.equal(one, two); assert.equal(f.clients.length, 1);
  lease.release(); assert.equal(one.closed, false);
  const saved = f.records.get('tclAccounts')[lease.accountId];
  assert.equal(saved.digest, passwordDigest('example')); assert.equal(saved.password, undefined);
  const restored = new Accounts(f.settings, credentials => ({ credentials, close() {} }));
  assert.equal(restored.activate(lease.accountId).credentials.username, 'user@example.invalid');
  f.accounts.forget(lease.accountId); assert.deepEqual(f.records.get('tclAccounts'), {});
});
test('repair verifies device membership before binding the new account', async () => {
  const f = fixture(); let applied = false;
  configurePairing(f.session, f.accounts, { repair: { id: 'not-in-account', apply: () => { applied = true; } } });
  await assert.rejects(f.handlers.login({ username: 'user@example.invalid', password: 'example' }), /does not contain/);
  assert.equal(applied, false); assert.equal(f.clients[0].closed, true);
});
test('repair persists the matching account and updates only the chosen device', async () => {
  const f = fixture(); let applied;
  configurePairing(f.session, f.accounts, { repair: { id: 'test-alpha', apply: id => { applied = id; f.accounts.activate(id); } } });
  assert.equal(await f.handlers.login({ username: 'user@example.invalid', password: 'example' }), true);
  assert.ok(f.records.get('tclAccounts')[applied]); assert.equal(f.clients[0].closed, false);
});
