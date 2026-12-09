'use strict';

const ROLE_NAMES = Object.freeze({
  admin: 'Administrator',
  operator: 'Operator',
  pastor: 'Pastor mode',
  viewer: 'Monitor only'
});

const ROUTES = Object.freeze({
  admin: new Set(['/api/state', '/api/library', '/api/slide/select', '/api/slide/live', '/api/song/save', '/api/online/search', '/api/online/select', '/api/online/add', '/api/action', '/api/settings', '/api/select', '/api/service/add', '/api/service/reorder', '/api/command']),
  operator: new Set(['/api/state', '/api/library', '/api/slide/select', '/api/slide/live', '/api/song/save', '/api/online/search', '/api/online/select', '/api/online/add', '/api/action', '/api/select', '/api/service/add', '/api/service/reorder', '/api/command']),
  pastor: new Set(['/api/state', '/api/library', '/api/slide/select', '/api/slide/live', '/api/command']),
  viewer: new Set(['/api/state'])
});

const COMMANDS = Object.freeze({
  admin: new Set(['previous', 'next', 'go-live', 'blackout', 'clear']),
  operator: new Set(['previous', 'next', 'go-live', 'blackout', 'clear']),
  pastor: new Set(['previous', 'next', 'go-live', 'blackout']),
  viewer: new Set()
});

function canAccessRoute(role, pathname) {
  return Boolean(ROUTES[role]?.has(pathname));
}

function canRunCommand(role, command) {
  return Boolean(COMMANDS[role]?.has(command));
}

function isKnownRole(role) {
  return Object.prototype.hasOwnProperty.call(ROLE_NAMES, role);
}

module.exports = { ROLE_NAMES, canAccessRoute, canRunCommand, isKnownRole };
