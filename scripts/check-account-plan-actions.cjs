'use strict';

const fs = require('node:fs');
const assert = require('node:assert/strict');

const account = fs.readFileSync('website/account.js', 'utf8');

assert(account.includes('let renewablePlanId = null;'),
  'The account page must track the specific renewable subscription plan.');
assert(account.includes('action.textContent = plan.id === renewablePlanId ? "Renew subscription" : "Choose plan";'),
  'Only the currently subscribed plan may display Renew subscription.');
assert(account.includes('renewablePlanId = entitlementData?.plan_id && entitlementData.plan_id !== "lifetime" && entitlementData.expires_at ? entitlementData.plan_id : null;'),
  'Personal renewable subscriptions must use the entitlement plan ID and exclude lifetime.');
assert(account.includes('renewablePlanId = teamState.team.planId && teamState.team.planId !== "lifetime" ? teamState.team.planId : null;'),
  'A team owner must see renewal only on the team subscription plan.');
assert(!account.includes('hasPersonalProSubscription'),
  'The old global subscription flag must not control every plan card.');

console.log('ChurchFlow account plan-specific renewal checks passed.');
