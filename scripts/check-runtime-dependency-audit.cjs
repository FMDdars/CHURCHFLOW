'use strict';

const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
if (!lock.packages || typeof lock.packages !== 'object') {
  throw new Error('package-lock.json does not contain an npm v7+ package map.');
}

const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['audit', '--json', '--audit-level=high'], {
  encoding: 'utf8',
  windowsHide: true,
  shell: process.platform === 'win32',
  maxBuffer: 16 * 1024 * 1024
});
if (result.error) throw result.error;

let report;
try {
  report = JSON.parse(result.stdout || '');
} catch (error) {
  const detail = String(result.stderr || result.stdout || error.message).slice(0, 4000);
  console.error('npm audit did not return valid JSON. Failing closed.\n' + detail);
  process.exit(1);
}

if (report.error || (result.status !== 0 && !report.vulnerabilities)) {
  console.error('npm audit failed before producing a usable dependency report. Failing closed.');
  console.error(JSON.stringify(report.error || { status: result.status, stderr: result.stderr }));
  process.exit(1);
}

const vulnerabilities = Object.entries(report.vulnerabilities || {});
const highOrCritical = vulnerabilities.filter(([, item]) => ['high', 'critical'].includes(item.severity));
const developmentOnly = [];
const blocking = [];

for (const [name, item] of highOrCritical) {
  const locations = Array.isArray(item.nodes) ? item.nodes : [];
  const allDevelopmentOnly = locations.length > 0 &&
    locations.every((location) => lock.packages[location]?.dev === true);
  if (allDevelopmentOnly) developmentOnly.push({ name, severity: item.severity, locations });
  else blocking.push({ name, severity: item.severity, locations });
}

if (blocking.length) {
  for (const item of blocking) {
    console.error('BLOCKING ' + item.severity.toUpperCase() + ' runtime/undetermined dependency: ' +
      item.name + ' (' + (item.locations.join(', ') || 'package location unknown') + ')');
  }
  process.exit(1);
}

const counts = Object.values(report.vulnerabilities || {}).reduce((result, item) => {
  result[item.severity] = (result[item.severity] || 0) + 1;
  return result;
}, {});
console.log('npm audit checked ' + vulnerabilities.length + ' vulnerable package(s).');
console.log('Severity summary: ' + Object.entries(counts).map(([severity, count]) => severity + '=' + count).join(', '));
if (developmentOnly.length) {
  for (const item of developmentOnly) {
    console.warn('BUILD-TOOL ONLY ' + item.severity.toUpperCase() + ' advisory: ' + item.name +
      ' (' + item.locations.join(', ') + '). This dependency is marked dev-only in package-lock.json; it is not included in the shipped app runtime. Track the upstream fix; do not suppress or downgrade the package.');
  }
}
console.log('No high or critical advisory was found in a shipped or unclassified dependency.');
