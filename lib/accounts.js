'use strict';
const { randomUUID } = require('node:crypto');
const { TclClient, TclError, passwordDigest } = require('./tcl-client');
const { hash } = require('./aws-v4');

/** Account secrets stay in private app settings, never device-list responses. */
class Accounts {
  #entries = new Map(); #settings; #factory;
  constructor(settings, factory = credentials => new TclClient(credentials)) {
    this.#settings = settings; this.#factory = factory;
    const saved = settings.get('tclAccounts') ?? {};
    for (const [id, credentials] of Object.entries(saved)) {
      if (typeof credentials?.username === 'string' && /^[a-f0-9]{32}$/.test(credentials.digest ?? '')) {
        this.#entries.set(id, this.#entry(credentials, true));
      }
    }
  }
  #entry(credentials, persistent = false) {
    return { credentials, fingerprint: hash(`${credentials.username.toLowerCase()}:${credentials.digest}`), persistent, leases: 0, client: null };
  }
  #client(entry) { return entry.client ??= this.#factory(entry.credentials); }
  #save() {
    this.#settings.set('tclAccounts', Object.fromEntries([...this.#entries].filter(([, entry]) => entry.persistent).map(([id, entry]) => [id, entry.credentials])));
  }
  async pair(username, password) {
    if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password) throw new TclError('Enter your TCL Home username and password');
    const credentials = { username: username.trim(), digest: passwordDigest(password) };
    const fingerprint = hash(`${credentials.username.toLowerCase()}:${credentials.digest}`);
    let found = [...this.#entries].find(([, entry]) => entry.fingerprint === fingerprint);
    if (!found) { found = [randomUUID(), this.#entry(credentials)]; this.#entries.set(...found); }
    const [accountId, entry] = found; entry.leases++;
    let released = false;
    const release = () => {
      if (released) return; released = true; entry.leases--;
      if (!entry.persistent && entry.leases === 0) { entry.client?.close(); this.#entries.delete(accountId); }
    };
    try {
      const client = this.#client(entry);
      const devices = await client.listDevices();
      if (devices.length === 0) throw new TclError('No supported air conditioners were found in this TCL Home account');
      return { accountId, client, devices, release };
    } catch (error) { release(); throw error; }
  }
  activate(accountId) {
    const entry = this.#entries.get(accountId);
    if (!entry) throw new TclError('TCL account is missing; use Repair to sign in again');
    entry.persistent = true; this.#save();
    return this.#client(entry);
  }
  forget(accountId) {
    const entry = this.#entries.get(accountId);
    if (!entry) return;
    entry.persistent = false; this.#save();
    if (entry.leases === 0) { entry.client?.close(); this.#entries.delete(accountId); }
  }
  close() { for (const entry of this.#entries.values()) entry.client?.close(); this.#entries.clear(); }
}
module.exports = Accounts;
