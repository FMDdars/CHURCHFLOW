export type ChurchFlowAIResult = { text: string; model: string; provider: string };

function safeCategory(message: unknown, fallback: unknown) {
  const value = typeof message === "string" ? message.toLowerCase() : "";
  if (/spend limit|billing limit|credit balance|insufficient credits|out of credits/.test(value)) return "spend_limit";
  if (/model.{0,40}(not found|unavailable|does not exist|unsupported)|unsupported.{0,30}model/.test(value)) return "model_unavailable";
  if (/max_tokens|maximum.{0,20}tokens|token limit/.test(value)) return "token_parameter";
  if (/prompt.{0,20}too long|context length|context window/.test(value)) return "context_length";
  return String(fallback || "").replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 80);
}

async function openAI(key: string, system: string, context: string): Promise<ChurchFlowAIResult> {
  const model = Deno.env.get("CHURCHFLOW_PRO_AI_OPENAI_MODEL") || "gpt-4o-mini";
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ model, temperature: 0.35, max_tokens: 1800, messages: [{ role: "system", content: system }, { role: "user", content: context }] }),
    signal: AbortSignal.timeout(45000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("OpenAI HTTP " + response.status + " (" + safeCategory(data?.error?.message, data?.error?.code || data?.error?.type) + ")");
  return { text: String(data?.choices?.[0]?.message?.content || ""), model: String(data?.model || model), provider: "OpenAI" };
}

async function gemini(key: string, system: string, context: string): Promise<ChurchFlowAIResult> {
  const configuredModel = Deno.env.get("CHURCHFLOW_PRO_AI_GEMINI_MODEL") || "gemini-3.5-flash-lite";
  const request = async (model: string): Promise<ChurchFlowAIResult> => {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
      method: "POST", headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: context }] }], generationConfig: { temperature: 0.35, maxOutputTokens: 2200 } }),
      signal: AbortSignal.timeout(45000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("Gemini HTTP " + response.status + " (" + safeCategory(data?.error?.message, data?.error?.status) + ")");
    return { text: (data?.candidates?.[0]?.content?.parts || []).map((part: any) => String(part?.text || "")).join("\n"), model, provider: "Gemini" };
  };
  try { return await request(configuredModel); }
  catch (error) {
    if (!(error instanceof Error) || !/HTTP 404\\b/.test(error.message) || configuredModel === "gemini-3.5-flash-lite") throw error;
    return await request("gemini-3.5-flash-lite");
  }
}

async function groq(key: string, system: string, context: string): Promise<ChurchFlowAIResult> {
  const model = Deno.env.get("CHURCHFLOW_PRO_AI_GROQ_MODEL") || "openai/gpt-oss-20b";
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ model, temperature: 0.35, max_tokens: 1800, messages: [{ role: "system", content: system }, { role: "user", content: context }] }),
    signal: AbortSignal.timeout(45000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Groq HTTP " + response.status + " (" + safeCategory(data?.error?.message, data?.error?.code || data?.error?.type) + ")");
  return { text: String(data?.choices?.[0]?.message?.content || ""), model, provider: "Groq" };
}

async function claude(key: string, system: string, context: string): Promise<ChurchFlowAIResult> {
  const model = Deno.env.get("CHURCHFLOW_PRO_AI_CLAUDE_MODEL") || "claude-haiku-5-5";
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
    body: JSON.stringify({ model, max_tokens: 1800, system, messages: [{ role: "user", content: context }] }),
    signal: AbortSignal.timeout(45000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Claude HTTP " + response.status + " (" + safeCategory(data?.error?.message, data?.error?.type || data?.type || data?.error?.code) + ")");
  return { text: (data?.content || []).filter((part: any) => part?.type === "text").map((part: any) => String(part.text || "")).join("\n"), model, provider: "Claude" };
}

export function churchFlowAIProviderStatus() {
  const names = ["OPENAI", "GEMINI", "GROQ", "CLAUDE"];
  const configured = names.filter((name) => Boolean(Deno.env.get("CHURCHFLOW_ASSISTANTS_" + name + "_API_KEY")));
  return { configured: configured.length > 0, providers: { openai: configured.includes("OPENAI"), gemini: configured.includes("GEMINI"), groq: configured.includes("GROQ"), claude: configured.includes("CLAUDE") } };
}

export async function generateChurchFlowAIText(system: string, context: string): Promise<ChurchFlowAIResult> {
  const providers = [
    ["OpenAI", Deno.env.get("CHURCHFLOW_ASSISTANTS_OPENAI_API_KEY") || "", openAI],
    ["Gemini", Deno.env.get("CHURCHFLOW_ASSISTANTS_GEMINI_API_KEY") || "", gemini],
    ["Groq", Deno.env.get("CHURCHFLOW_ASSISTANTS_GROQ_API_KEY") || "", groq],
    ["Claude", Deno.env.get("CHURCHFLOW_ASSISTANTS_CLAUDE_API_KEY") || "", claude],
  ] as const;
  const failures: string[] = [];
  for (const [name, key, call] of providers) {
    if (!key) { failures.push(name + " not configured"); continue; }
    try {
      const result = await call(key, system, context);
      if (result.text.trim()) return { ...result, text: result.text.trim().slice(0, 24000) };
      failures.push(name + " returned an empty response");
    } catch (error) {
      failures.push(name + " " + (error instanceof Error ? error.message.slice(0, 120) : "provider unavailable"));
      console.warn("ChurchFlow shared AI provider failed; trying the next configured provider:", name, error instanceof Error ? error.name : "provider error");
    }
  }
  throw new Error(failures.length ? failures.join("; ") : "No ChurchFlow AI providers are configured.");
}
