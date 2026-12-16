'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Controller = require('../lib/controller');
const FakeCloud = require('./fake-cloud');

test('a command succeeds only when reported state matches', async () => {
  const cloud = new FakeCloud(); const states = [];
  const controller = new Controller(cloud.client(), 'test-alpha', state => states.push(state), { now: () => cloud.now, sleep: async ms => { cloud.now += ms; } });
  await controller.command('onoff', false);
  assert.equal(states[0].power, true); assert.equal(states.at(-1).power, false); assert.equal(cloud.writes.length, 1);
});
test('publish acknowledgement without a matching report times out, without fabricated values', async () => {
  const cloud = new FakeCloud(); cloud.applyWrites = false; const states = [];
  const controller = new Controller(cloud.client(), 'test-alpha', state => states.push(state), { now: () => cloud.now, sleep: async ms => { cloud.now += ms; } });
  await assert.rejects(controller.command('onoff', false), /unconfirmed/);
  assert.equal(cloud.writes.length, 1); assert.ok(states.every(state => state.power === true));
});
test('an offline aircon cannot confirm a command, even if the cached value matches', async () => {
  const cloud = new FakeCloud(); cloud.online = false;
  const controller = new Controller(cloud.client(), 'test-alpha', () => {});
  await assert.rejects(controller.command('onoff', true), /offline/); assert.equal(cloud.writes.length, 0);
});
test('a second concurrent command is rejected; matching existing state does not publish', async () => {
  const cloud = new FakeCloud(); let resume;
  const controller = new Controller(cloud.client(), 'test-alpha', () => new Promise(resolve => { resume = resolve; }));
  const first = controller.command('onoff', true);
  await assert.rejects(controller.command('onoff', false), /Another command/);
  while (!resume) await new Promise(resolve => setImmediate(resolve));
  resume(); await first; assert.equal(cloud.writes.length, 0);
});
test('stopping a device prevents confirmation polling or later commands', async () => {
  const cloud = new FakeCloud(); let controller;
  controller = new Controller(cloud.client(), 'test-alpha', () => {}, { now: () => cloud.now, sleep: async () => { controller.close(); } });
  await assert.rejects(controller.command('onoff', false), /unconfirmed/);
  await assert.rejects(controller.command('onoff', true), /stopped/);
});
