'use strict';
const Homey = require('homey');
const configurePairing = require('../../lib/pairing');

class AirconDriver extends Homey.Driver {
  async onPair(session) {
    configurePairing(session, this.homey.app.accounts, { existingIds: () => this.getDevices().map(device => device.getData().id) });
  }
  async onRepair(session, device) {
    configurePairing(session, this.homey.app.accounts, { repair: { id: device.getData().id, apply: accountId => device.replaceAccount(accountId) } });
  }
}
module.exports = AirconDriver;
