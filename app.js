'use strict';
const Homey = require('homey');
const Accounts = require('./lib/accounts');

class TclHomeApp extends Homey.App {
  async onInit() { this.accounts = new Accounts(this.homey.settings); }
  async onUninit() { this.accounts?.close(); }
}
module.exports = TclHomeApp;
