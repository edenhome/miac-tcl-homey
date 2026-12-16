'use strict';
const { TclError } = require('./tcl-client');
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

class Controller {
  #client; #id; #state; #busy = false; #stopped = false; #now; #pause;
  constructor(client, id, onState, { now = Date.now, sleep = pause } = {}) {
    this.#client = client; this.#id = id; this.#state = onState; this.#now = now; this.#pause = sleep;
  }
  async poll() {
    if (this.#stopped) return;
    const state = await this.#client.read(this.#id);
    if (!this.#stopped) await this.#state(state);
    return state;
  }
  async command(capability, value) {
    if (this.#stopped) throw new TclError('Device is stopped');
    if (this.#busy) throw new TclError('Another command is awaiting confirmation');
    if (!['onoff', 'target_temperature'].includes(capability)) throw new TclError('Unsupported command');
    if (capability === 'onoff' && typeof value !== 'boolean') throw new TclError('Power must be on or off');
    if (capability === 'target_temperature' && (!Number.isInteger(value) || value < 16 || value > 31)) throw new TclError('Setpoint must be a whole number from 16 to 31 degrees Celsius');
    const matches = state => state.online && (capability === 'onoff' ? state.power === value : state.setpoint !== null && Math.abs(state.setpoint - value) < 0.3);
    this.#busy = true;
    try {
      const before = await this.poll();
      if (!before?.online) throw new TclError('Aircon is offline; no command sent');
      if (matches(before)) return;
      if (this.#stopped) throw new TclError('Device is stopped');
      if (capability === 'onoff') await this.#client.requestPower(this.#id, value);
      else await this.#client.requestSetpoint(this.#id, value);
      const deadline = this.#now() + 30000;
      while (!this.#stopped && this.#now() < deadline) {
        await this.#pause(2000);
        if (this.#stopped) break;
        const state = await this.poll();
        if (matches(state)) return;
      }
      throw new TclError('Command outcome unconfirmed; no matching online device report within 30 seconds');
    } finally { this.#busy = false; }
  }
  close() { this.#stopped = true; }
}
module.exports = Controller;
