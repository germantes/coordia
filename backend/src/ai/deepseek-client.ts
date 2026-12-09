// Cliente HTTP de DeepSeek. La clave solo se lee de DEEPSEEK_API_KEY y solo
// viaja en la cabecera Authorization. Este módulo no escribe en el registro.

export const DEEPSEEK_CHAT_COMPLETIONS_URL = 'https://api.deepseek.com/chat/completions';
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';
export const DEFAULT_AI_TIMEOUT_MS = 15_000;
const MAX_AI_TIMEOUT_MS = 120_000;

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

export type DeepSeekUnavailableReason =
  | 'missing_api_key'
  | 'http_error'
  | 'rate_limited'
  | 'server_error'
  | 'empty_body'
  | 'empty_choices'
  | 'empty_content'
  | 'non_json'
  | 'timeout'
  | 'network';

export type DeepSeekChatResult =
  | { ok: true; content: string }
  | { ok: false; unavailable: true; reason: DeepSeekUnavailableReason; status?: number };

export function resolveAiTimeoutMs(raw = process.env.AI_TIMEOUT_MS): number {
  const parsed = Number(raw);
  if (!raw?.trim() || !Number.isFinite(parsed) || parsed < 1) return DEFAULT_AI_TIMEOUT_MS;
  return Math.min(Math.floor(parsed), MAX_AI_TIMEOUT_MS);
}

export function resolveDeepSeekModel(raw = process.env.DEEPSEEK_MODEL): string {
  const model = raw?.trim() ?? '';
  return /^[A-Za-z0-9._-]{1,64}$/.test(model) ? model : DEFAULT_DEEPSEEK_MODEL;
}

function readApiKey(): string | null {
  const key = process.env.DEEPSEEK_API_KEY?.trim();
  return key ? key : null;
}

function unavailable(reason: DeepSeekUnavailableReason, status?: number): DeepSeekChatResult {
  return status === undefined
    ? { ok: false, unavailable: true, reason }
    : { ok: false, unavailable: true, reason, status };
}

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = 'name' in error && typeof error.name === 'string' ? error.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return true;
  return 'cause' in error ? isTimeoutError(error.cause) : false;
}

function httpFailure(status: number): DeepSeekChatResult {
  if (status === 429) return unavailable('rate_limited', status);
  if (status >= 500 && status <= 599) return unavailable('server_error', status);
  return unavailable('http_error', status);
}

// Cuerpo de chat completions. Con un modelo distinto de deepseek-chat se
// desactiva el modo de razonamiento: la documentación vigente lo enciende si
// se omite, y entonces la respuesta puede no venir en message.content.
export function buildDeepSeekRequestBody(messages: ChatMessage[], model = resolveDeepSeekModel()) {
  const body: {
    model: string;
    messages: ChatMessage[];
    temperature: number;
    max_tokens: number;
    stream: false;
    response_format: { type: 'json_object' };
    thinking?: { type: 'disabled' };
  } = {
    model,
    messages,
    temperature: 0,
    max_tokens: 400,
    stream: false,
    response_format: { type: 'json_object' },
  };
  if (model !== DEFAULT_DEEPSEEK_MODEL) body.thinking = { type: 'disabled' };
  return body;
}

function parseCompletion(text: string): DeepSeekChatResult {
  if (text.trim() === '') return unavailable('empty_body');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return unavailable('non_json');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return unavailable('non_json');
  const choices = 'choices' in parsed ? parsed.choices : undefined;
  if (!Array.isArray(choices) || choices.length === 0) return unavailable('empty_choices');
  const first = choices[0];
  if (!first || typeof first !== 'object' || !('message' in first) || !first.message || typeof first.message !== 'object') {
    return unavailable('empty_content');
  }
  const content = 'content' in first.message ? first.message.content : undefined;
  if (typeof content !== 'string') return unavailable(content == null ? 'empty_content' : 'non_json');
  if (content.trim() === '') return unavailable('empty_content');
  return { ok: true, content };
}

// Llama al modelo y traduce cualquier fallo a un resultado. No lanza.
export async function completeChat(messages: ChatMessage[]): Promise<DeepSeekChatResult> {
  const apiKey = readApiKey();
  if (!apiKey) return unavailable('missing_api_key');

  try {
    const response = await fetch(DEEPSEEK_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(buildDeepSeekRequestBody(messages)),
      signal: AbortSignal.timeout(resolveAiTimeoutMs()),
    });
    if (!response.ok) {
      await response.arrayBuffer().catch(() => undefined);
      return httpFailure(response.status);
    }
    return parseCompletion(await response.text());
  } catch (error) {
    return unavailable(isTimeoutError(error) ? 'timeout' : 'network');
  }
}
