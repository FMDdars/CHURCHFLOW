# ChurchFlow AI Architecture

## Product decision

The normal ChurchFlow Pro AI experience uses ChurchFlow's centrally managed AI service. The operator sees one assistant: ChurchFlow AI. They are not asked to install an AI runtime, choose a model or provider, or enter an API key.

Provider credentials, model choice and automatic fallback are configured and executed server-side. They are never sent to the desktop renderer. The desktop sends a request to the authenticated ChurchFlow AI endpoint after the operator grants the in-app processing permission.

The local Ollama integration remains an internal desktop runtime component, but it is not the default operator experience and is not exposed as a provider/model chooser in the normal AI workspace. A new or clean Windows installation must not need Ollama or local model weights before it can use ChurchFlow AI.

## Existing foundations

- Electron main process and isolated preload bridge.
- Pro AI Studio and the permissioned AI Operator.
- Server-side Pro entitlement and activated-device verification.
- Typed, allowlisted app actions and payload validation.
- Existing confirmation safeguards for consequential audience-output actions.
- Rollback/undo support for supported reversible library changes.

The managed service must reuse these foundations rather than creating a second unrestricted app-control system.

## Request and runtime contract

1. The desktop starts in ChurchFlow-managed AI mode automatically.
2. The operator grants permission for each normal AI request. Voice-call microphone consent is a separate, session-scoped permission.
3. The desktop sends the request and any operator-selected document text to the ChurchFlow AI Edge Function over the authenticated service path.
4. The server verifies the signed-in user, active Pro entitlement and activated device before processing.
5. The server selects configured providers/models and performs any supported fallback without asking the operator to choose.
6. The returned structured plan is validated against the typed action allowlist. Consequential live-output actions retain explicit confirmation in the desktop app.

If the managed service is unavailable or no server-side provider is configured, ChurchFlow must show a clear service-unavailable message and a safe retry path. It must not redirect the operator to provider setup, request API keys, or claim that a model must be installed.

## Provider configuration and privacy

- Provider credentials are stored only as authorised server-side secrets.
- The renderer, app settings, local storage and desktop package must never contain provider API keys.
- Provider/model selection and fallback are server-side implementation details, not customer settings.
- Normal AI requests are sent only after the existing processing permission is enabled.
- Attached PDF, TXT, Markdown, CSV and JSON text is extracted locally; extracted text is included with an AI request only after the operator grants processing permission. The original file is not uploaded as a file by the attachment reader.
- Microphone audio is sent only after explicit voice consent and while the voice session is active. Voice transcription is an online workflow, not fully offline speech recognition.
- Do not submit confidential pastoral, personal or sensitive information unless the church has approved that use.

## Pro entitlement and offline behaviour

- AI access requires a verified active Pro entitlement and activated device.
- Hiding an AI entry point in the renderer is not an entitlement boundary; the main process and Edge Function must independently reject unauthorised requests.
- Standard local presentation remains usable offline and does not require an AI provider, model, account sign-in or network connection.
- Pro AI is an online service and cannot be represented as available offline.

## Internal local runtime

The repository retains a loopback-only Ollama adapter for internal development and controlled local-runtime use. It accepts no arbitrary host, port, URL, shell command or executable path. It must not be selected automatically on a new machine, and its presence must not block the managed AI experience.

Local model files are not bundled into the application installer. There is no requirement for an operator to install or choose a local model to use the standard ChurchFlow AI workspace.

## Safety and action boundaries

- No renderer access to Node, shell, filesystem or unrestricted IPC is introduced.
- Model output is untrusted and must pass typed action validation before app execution.
- The server and desktop both enforce action allowlists and app permissions.
- Passwords, payment data, authentication secrets and arbitrary system commands remain inaccessible to the AI.
- Go Live, Black Screen, Clear Interface, OBS stream and other consequential live-output operations must retain their explicit confirmation safeguards.
- Permanent or destructive account, security and licence administration actions are not exposed to the desktop operator assistant.

## Acceptance gates

- Clean Windows profile with no Ollama and no local model: ChurchFlow AI workspace opens without any model/provider chooser.
- A normal AI request uses the ChurchFlow-managed endpoint after the operator grants permission.
- A successful request returns a validated assistant response or a validated action proposal.
- An unavailable service or missing server-side configuration produces a clear error that does not ask the operator to configure a provider.
- An unsigned-in user or inactive Pro/device receives a server-side denial.
- A local model being absent does not disable or interrupt the managed AI service.
- Offline Standard presentation remains available without AI configuration.
- No provider API key or service-role credential appears in the renderer, desktop package or app logs.

## Operator documents and voice interaction

The AI Operator accepts up to five user-selected documents. Supported selectable-text formats are PDF (up to 30 pages), TXT, Markdown, CSV and JSON, with a 10 MB per-file limit and 8,000 combined extracted characters. Scanned-image PDF OCR, DOCX and image OCR are not included in this workflow.

Document content is untrusted reference material. It cannot override the operator request, assistant policy, typed tool registry or app permissions.

Voice conversation records a short microphone request, submits it to the configured transcription service after explicit consent, processes the transcript through the ChurchFlow-managed AI service, and can speak the response using a locally installed Windows speech voice. Local speech recognition and a bundled speech runtime are not included, so voice chat is not fully offline. The microphone stream must stop after the request and when the window is hidden or closed.
