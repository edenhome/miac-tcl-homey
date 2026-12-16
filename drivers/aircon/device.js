'use strict';
const Homey = require('homey');
const Controller = require('../../lib/controller');

class AirconDevice extends Homey.Device {
  async onInit() {
    this.stopped = false;
    this.registerCapabilityListener('onoff', value => this.change('onoff', value));
    this.registerCapabilityListener('target_temperature', value => this.change('target_temperature', value));
    await this.startAccount();
  }
  async startAccount() {
    this.controller?.close();
    if (this.pollTimer) this.homey.clearTimeout(this.pollTimer);
    try {
      const client = this.homey.app.accounts.activate(this.getStoreValue('accountId'));
      this.controller = new Controller(client, this.getData().id, state => this.applyState(state));
      await this.poll();
    } catch (error) { await this.setUnavailable(error.message); }
  }
  async poll() {
    if (this.stopped) return;
    const current = this.controller;
    try { await current.poll(); }
    catch (error) { if (!this.stopped && this.controller === current) await this.setUnavailable(error.message); }
    finally {
      if (!this.stopped && this.controller === current) {
        const seconds = Math.max(10, Math.min(3600, Number(this.getSetting('poll_interval')) || 30));
        this.pollTimer = this.homey.setTimeout(() => this.poll().catch(() => {}), seconds * 1000);
      }
    }
  }
  async applyState(state) {
    if (this.stopped) return;
    if (!state.online) { await this.setUnavailable('Aircon is offline in TCL Home'); return; }
    if (state.power === null || state.setpoint === null || state.temperature === null) {
      await this.setUnavailable('TCL has not reported all required measurements'); return;
    }
    await this.setCapabilityValue('onoff', state.power);
    await this.setCapabilityValue('target_temperature', state.setpoint);
    await this.setCapabilityValue('measure_temperature', state.temperature);
    await this.setAvailable();
  }
  async change(capability, value) {
    if (!this.controller) throw new Error('Use Repair to sign in to TCL Home');
    try { await this.controller.command(capability, value); }
    catch (error) {
      // The SDK rejects the requested capability change on failure; feedback comes from reported state.
      throw new Error(error.message);
    }
  }
  async replaceAccount(accountId) {
    const previous = this.getStoreValue('accountId');
    await this.setStoreValue('accountId', accountId);
    await this.startAccount();
    if (previous && previous !== accountId && !this.driver.getDevices().some(device => device !== this && device.getStoreValue('accountId') === previous)) {
      this.homey.app.accounts.forget(previous);
    }
  }
  async onSettings({ newSettings }) {
    const seconds = Number(newSettings.poll_interval);
    if (!Number.isInteger(seconds) || seconds < 10 || seconds > 3600) throw new Error('Poll interval must be 10–3600 seconds');
  }
  stop() {
    this.stopped = true; this.controller?.close();
    if (this.pollTimer) this.homey.clearTimeout(this.pollTimer);
  }
  async onUninit() { this.stop(); }
  async onDeleted() {
    this.stop();
    const accountId = this.getStoreValue('accountId');
    const another = this.driver.getDevices().some(device => device !== this && device.getStoreValue('accountId') === accountId);
    if (!another) this.homey.app.accounts.forget(accountId);
  }
}
module.exports = AirconDevice;
