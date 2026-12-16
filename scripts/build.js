'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const cliNode = process.platform === 'win32' ? 'node_modules/node/bin/node.exe' : 'node_modules/node/bin/node';
const executable = fs.existsSync(cliNode) ? path.resolve(cliNode) : process.execPath;
const args = process.argv.slice(2);
const command = args.length ? args : ['app', 'build'];
const result = spawnSync(executable, ['node_modules/homey/bin/homey.mjs', ...command], { stdio: 'inherit', env: process.env });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
