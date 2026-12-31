'use strict';
const fs=require('node:fs');
const workflow=fs.readFileSync('.github/workflows/deploy-website.yml','utf8');
const checks=[
 ['Website build uploads the standard Pages artifact before deployment',workflow.includes('uses: actions/upload-pages-artifact@v3')&&workflow.includes('name: Deploy website')],
 ['Clean website routes use the canonical root path rather than the GitHub project subpath',workflow.includes('CHURCHFLOW_SITE_BASE: /CHURCHFLOW/CHURCHFLOW/')&&workflow.includes('CHURCHFLOW_CANONICAL_ORIGIN: https://fmddars.github.io')],
 ['Initial Pages deployment can be retried after transient metadata lookup failure',workflow.includes('id: deployment')&&workflow.includes('continue-on-error: true')],
 ['First retry runs only after the initial deployment fails',workflow.includes('if: steps.deployment.outcome == \'failure\'')],
 ['Final retry runs only after the first retry fails',workflow.includes('if: steps.deployment_retry.outcome == \'failure\'')],
 ['A final failure remains a failed workflow rather than being hidden',workflow.includes('id: deployment_retry2')&&!workflow.slice(workflow.indexOf('id: deployment_retry2')).includes('continue-on-error: true')],
 ['Pages environment URL is sourced from whichever attempt succeeds',workflow.includes('steps.deployment.outputs.page_url || steps.deployment_retry.outputs.page_url || steps.deployment_retry2.outputs.page_url')]
];
for(const [label,ok] of checks)console.log((ok?'PASS ':'FAIL ')+label);
if(checks.some(([,ok])=>!ok))process.exitCode=1;
