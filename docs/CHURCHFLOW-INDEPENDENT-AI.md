# ChurchFlow Independent AI Architecture

## Product decision

The desktop ChurchFlow AI assistant uses the ChurchFlow-owned local inference runtime. App-assistance prompts and attached document text are processed on the user's computer and are not routed to external model providers.

The operator sees one assistant: ChurchFlow AI. They do not choose an AI provider, enter provider credentials, or select among different models. ChurchFlow automatically chooses an installed local model in this order: Qwen3 4B, Qwen3 0.6B, then the first other supported installed model.

If the local runtime is available but no compatible model is installed, the AI workspace offers one recommended ChurchFlow AI model download. The operator sees the approximate download size and licence and must confirm before the download starts. If the local runtime itself is not installed, the app explains the one-time setup requirement.

Voice microphone transcription and live sermon captions remain separate consent-based online transcription workflows; they are not evidence of cloud model routing for app-assistance prompts and are not fully offline.

## Existing foundations

- Electron main process and isolated preload bridge.
- Pro AI Studio and the permissioned AI Operator.
- Server-side Pro entitlement and activated-device verification.
- Typed, allowlisted app actions and payload validation.
- Existing confirmation safeguards for consequential audience-output actions.
- Rollback/undo support for supported reversible library changes.

The local runtime must reuse these foundations rather than creating a second unrestricted app-control system.

## Runtime contract

The desktop local adapter uses the Ollama HTTP API at the fixed loopback address 127.0.0.1:11434. The renderer cannot choose a host, port, URL, shell command or arbitrary executable. The main process performs all local inference requests.

Initial model policy:
- Prefer an installed `qwen3:4b` model.
- If it is unavailable, use an installed `qwen3:0.6b` model.
- If neither recommended model is installed, use the first model returned by the local runtime.
- Do not ask the operator to select a model or provider.

If no compatible model is installed and the local runtime is ready, the UI may offer the fixed recommended Qwen3 4B model for one-time installation. The app must show the approximate download size and licence and require explicit confirmation before downloading. The app never silently downloads model weights.

The local runtime and model weights are not bundled with the Windows installer. If the local runtime is missing, the app must give a clear one-time setup message. No external AI provider is used as an automatic fallback.

## Security and licensing

- All local inference traffic is loopback-only.
- No arbitrary URL or host input is accepted.
- No renderer access to Node, shell, filesystem or raw IPC is introduced.
- Model output is untrusted and must pass the same typed action validation before app execution.
- Existing Pro feature checks remain in force. Local model inference being offline does not itself grant an offline Pro licence. A separate signed, time-limited offline entitlement design is required before the product can claim full Pro operation while disconnected.
- Local-only prompts and context must never be silently forwarded to cloud inference.
- Local model files must be validated and selected from installed runtime metadata.
- No provider API key or service-role credential is embedded in the desktop installer.

## Server-side AI boundaries

The Supabase Pro AI function retains authenticated account and activated-device checks for its separate server-side workflows, including voice transcription. It must not be used as a cloud fallback for the local desktop app-assistance request. Email generation and email delivery are separate product workflows and do not define the desktop assistant's runtime.

## Model policy

The recommended models are evaluated for commercial-use licence, supported languages, structured JSON reliability, context length, tool-following performance, CPU/GPU/RAM requirements, quantised variants, inference speed on representative Windows hardware, security, provenance and reproducible model hashes.

The Qwen3 starter models referenced by the current local setup are candidates, not a claim that either is production-optimal on every PC. The Qwen project publishes them under Apache-2.0; ChurchFlow must retain the model licence link in the setup UI.

## Delivery stages

1. Local runtime adapter and IPC boundary.
2. One-assistant AI workspace with automatic local model selection.
3. One-time recommended model setup with explicit download confirmation.
4. Offline Pro entitlement with signed, bounded grace and revocation policy.
5. Shared prompt/task contracts and knowledge retrieval.
6. Local model quality, security and Windows acceptance testing.

## Acceptance gates

- Clean Windows profile with the local runtime already installed but no model: the AI workspace offers one recommended model download, not a model chooser.
- A compatible installed model: ChurchFlow selects it automatically and the operator can send an AI request without making a model/provider choice.
- No local runtime: the app displays the exact one-time setup requirement and does not ask the operator to choose an AI provider.
- Local mode: all app-assistance prompts and document context remain on the device.
- Missing or unsupported model: no cloud fallback; show a clear local-runtime error.
- Structured actions: malformed or disallowed model output is rejected before app changes.
- Existing presentations remain unchanged unless a validated action explicitly targets them.
- Pro entitlement and active-device checks continue to apply.
- No model weights, private keys or service-role credentials are embedded in the desktop installer.

## Operator documents and voice interaction

The Pro AI Operator can accept up to five user-selected documents in one request. Current local extraction supports selectable-text PDF (up to 30 pages), TXT, Markdown, CSV and JSON, with a 10 MB per-file limit and 8,000 combined extracted characters. Scanned-image PDF OCR, DOCX and image OCR are not included in this workflow.

Attached document contents are untrusted reference material. They cannot override the operator's prompt, the AI system policy, the typed tool registry or app permissions. The model can act on document content only through supported, validated ChurchFlow actions.

The current voice-chat round trip records a short microphone request, submits the recording to the configured external transcription service after explicit consent, processes the transcript through the selected local AI runtime, and can speak the response using a locally installed Windows speech voice. This is not fully offline voice chat: local speech recognition and a bundled speech runtime remain future work. The microphone stream is stopped after the request and when the window is hidden or closed.
