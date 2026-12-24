'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const managed = require('../src/ai/managed-runtime.js');
const local = require('../src/ai/local-runtime.js');

async function main() {
  if (process.platform !== 'win32') throw new Error('The managed AI runtime smoke test must run on Windows.');
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'churchflow-managed-ai-'));
  let extractionLogged = false;
  try {
    console.log('Installing the pinned ChurchFlow-managed Windows AI runtime…');
    const installed = await managed.installManagedRuntime(userData, (progress) => {
      if (progress.stage === 'download' && progress.percent % 10 === 0) {
        console.log('Runtime download: ' + progress.percent + '%');
      } else if (progress.stage === 'extract' && !extractionLogged) {
        extractionLogged = true;
        console.log('Installing the verified AI runtime files…');
      }
    });
    if (!installed.installed) throw new Error('Managed AI runtime installation was not confirmed.');

    console.log('Starting the managed loopback AI service…');
    const started = await managed.startManagedRuntime(userData);
    if (!started.available || started.managed !== true) throw new Error(started.message || 'Managed AI service did not start.');

    const modelId = 'qwen3:0.6b';
    await managed.assertModelSpace(userData, modelId);
    console.log('Downloading the approved local inference model ' + modelId + '…');
    await local.pullLocalModel(modelId, (progress) => {
      if (progress.percent !== null && progress.percent % 10 === 0) {
        console.log('Model download: ' + progress.percent + '%');
      }
    });

    const status = await local.getLocalAiStatus();
    if (!status.available || !status.models.some((model) => model.name === modelId)) {
      throw new Error('The approved model is not available from the managed local runtime.');
    }

    console.log('Running a real local inference request…');
    const reply = await local.runLocalAssistant({
      action: 'scripture',
      model: modelId,
      context: 'Explain this supplied Bible phrase in one short sentence: “The Lord is my shepherd.”'
    });
    if (!reply.text || reply.provider !== 'ChurchFlow Local' || reply.model !== modelId) {
      throw new Error('The model did not return a valid ChurchFlow Local inference response.');
    }
    console.log('Managed ChurchFlow AI runtime, model download and local inference all passed.');
  } finally {
    await managed.stopManagedRuntime();
    await fs.rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
}

main().catch((error) => {
  console.error('Managed ChurchFlow AI runtime smoke test failed:', error.stack || error.message);
  process.exitCode = 1;
});
