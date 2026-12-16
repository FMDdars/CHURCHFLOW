# ChurchFlow Independent AI Architecture

## Product decision

ChurchFlow AI is being developed as a ChurchFlow-owned intelligence platform with two execution environments:

- Desktop local inference: supported tasks run on the user's own computer without sending prompts to an external AI provider.
- ChurchFlow-managed cloud inference: the same task contracts run on infrastructure controlled and operated for ChurchFlow.

External model APIs are not a required dependency of the final independent edition. They must not be silently used as a fallback for local-only requests.

## Existing foundations

- Electron main process and isolated preload bridge.
- Pro AI Studio and the existing permissioned AI Operator.
- Server-side Pro entitlement/device validation and usage controls.
- Typed allowlisted app actions for slide and service-order operations.
- Existing rollback/undo support for supported operator changes.

The new runtime must reuse these foundations rather than creating a second unrestricted app-control system.

## Runtime contract

The desktop local adapter uses the Ollama HTTP API at the fixed loopback address 127.0.0.1:11434. The renderer cannot choose a host, port, URL, shell command or arbitrary executable. The main process performs all local inference requests.

Initial operations:

- Check runtime availability and list installed local models.
- Run text tasks using a named installed model.
- Run structured Slide Designer and Operator tasks with server-equivalent action allowlists and payload validation.
- Return provider/model identity as ChurchFlow Local.
- Never contact external inference endpoints from local mode.

The model runtime is not bundled with the application and model weights are not included in the installer. ChurchFlow now exposes an in-app setup flow for the approved Ollama Qwen3 starter models (`qwen3:0.6b`, approximately 523 MB; `qwen3:4b`, approximately 2.5 GB). Both are published under Apache-2.0 according to the Qwen project. The operator must install Ollama through its official Windows installer, choose a model and explicitly confirm each model download. Downloads show progress, can be cancelled, and approved downloaded models can be removed. The app never silently downloads model weights. These are starter candidates, not a claim that either model is production-optimal for every PC; hardware benchmarking and model-quality evaluation remain required.

## Security and licensing

- All local runtime traffic is loopback-only.
- No arbitrary URL or host input is accepted.
- No renderer access to Node, shell, filesystem or raw IPC is introduced.
- Model output is untrusted and must pass the same typed action validation before app execution.
- Existing Pro feature checks remain in force. Local model inference being offline does not itself grant an offline Pro licence. A separate signed, time-limited offline entitlement design is required before the product can claim full Pro operation while disconnected.
- Local-only prompts and context must never be silently forwarded to cloud inference.
- Local model files must be validated and selected from installed runtime metadata.

## Cloud phase

The cloud adapter must target a ChurchFlow-managed inference service using open-weight models with licences approved for commercial distribution. It must have authenticated requests, Pro entitlement and quota checks, request limits, model health monitoring, capacity controls and no external-provider fallback in independent mode.

Cloud model hosting is a separate infrastructure deployment. Supabase Edge Functions should authenticate and authorise requests, not host large model weights or perform GPU inference.

## Model policy

Model candidates are evaluated before adoption for commercial-use and redistribution licence, supported languages, structured JSON reliability, context length, tool-following performance, CPU/GPU/RAM requirements, quantised variants, inference speed on representative Windows hardware, security, provenance and reproducible model hashes.

No specific model is bundled or declared production-ready until benchmarked and licence-reviewed.

## Delivery stages

1. Local runtime adapter and IPC boundary.
2. AI Studio runtime selector and local model management UX.
3. Offline Pro entitlement with signed, bounded grace and revocation policy.
4. ChurchFlow-managed cloud inference service.
5. Shared prompt/task contracts and knowledge retrieval.
6. Local/cloud parity, security and Windows acceptance testing.

## Acceptance gates

- Local runtime unavailable: clear actionable message, no cloud call.
- Local mode: all prompts remain on the device.
- Offline supported task: completes with a local model and valid local entitlement.
- Structured actions: malformed or disallowed model output is rejected before app changes.
- Existing presentations remain unchanged unless a validated action explicitly targets them.
- Cloud mode: only ChurchFlow-managed inference is used.
- No model weights, private keys or service-role credentials are embedded in the desktop installer.
