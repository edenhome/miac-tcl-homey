'use strict';
const { TclError } = require('./tcl-client');

function configurePairing(session, accounts, { existingIds = () => [], repair = null } = {}) {
  let lease = null; let generation = 0; let disconnected = false;
  session.setHandler('login', async data => {
    const attempt = ++generation;
    lease?.release(); lease = null;
    const candidate = await accounts.pair(data?.username, data?.password);
    if (disconnected || attempt !== generation) { candidate.release(); throw new TclError('Pairing session changed; sign in again'); }
    if (repair) {
      try {
        if (!candidate.devices.some(item => item.id === repair.id)) throw new TclError('This account does not contain the selected aircon');
        await repair.apply(candidate.accountId);
      } finally { candidate.release(); }
    } else lease = candidate;
    return true;
  });
  session.setHandler('list_devices', async () => {
    if (!lease || disconnected) throw new TclError('Sign in to TCL Home first');
    const current = lease;
    const devices = await current.client.listDevices();
    if (lease !== current) throw new TclError('Account changed; refresh the device list');
    const paired = new Set(existingIds());
    // Device IDs identify the physical aircons; only opaque account references leave the backend.
    return devices.filter(item => !paired.has(item.id)).map(item => ({
      name: item.name,
      data: { id: item.id },
      store: { accountId: current.accountId },
    }));
  });
  session.setHandler('disconnect', async () => { disconnected = true; generation++; lease?.release(); lease = null; });
}
module.exports = configurePairing;
