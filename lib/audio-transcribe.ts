export const MAX_AUDIO_UPLOAD_BYTES = 15 * 1024 * 1024;
export const DEFAULT_AUDIO_TRANSCRIBE_MODEL = 'whisper-1';
export const DEFAULT_WORKERS_AI_TRANSCRIBE_MODEL = '@cf/openai/whisper-large-v3-turbo';
const FALLBACK_WORKERS_AI_TRANSCRIBE_MODEL = '@cf/openai/whisper';

export const SUPPORTED_AUDIO_EXTENSIONS = [
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.webm',
  '.aac',
  '.flac',
  '.mp4',
  '.mpeg',
  '.mpga',
  '.opus',
] as const;

const DEFAULT_STUDY_TRANSCRIBE_PROMPT =
  '苏州江南农耕文化园研学需求沟通记录，常见词汇包括：研学、亲子家庭、小学、幼儿园、人数、小时、半天、全天、上午、下午、手作、无游戏对抗、室内、田野厨房、作坊街、肥米粒萌宠乐园。';

export type AudioTranscribeErrorKind =
  | 'config'
  | 'unsupported'
  | 'validation'
  | 'http'
  | 'timeout'
  | 'response';

export class AudioTranscribeError extends Error {
  readonly kind: AudioTranscribeErrorKind;
  readonly status: number | null;

  constructor(
    message: string,
    kind: AudioTranscribeErrorKind = 'response',
    status: number | null = null
  ) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.name = 'AudioTranscribeError';
  }
}

export function isDeepSeekTranscribeUnsupported(baseUrl: string): boolean {
  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase();
    return hostname === 'api.deepseek.com' || hostname.endsWith('.deepseek.com');
  } catch {
    return false;
  }
}

function getFileExtension(name: string): string {
  const clean = name.trim().toLowerCase().split('?')[0] || '';
  const dotIdx = clean.lastIndexOf('.');
  return dotIdx >= 0 ? clean.slice(dotIdx) : '';
}

/**
 * 校验上传或录制音频的大小与格式是否满足转写要求
 */
export function validateAudioFile(file: {
  name?: string;
  type?: string;
  size: number;
}): { extension: string } {
  const size = Number(file?.size ?? 0);
  if (!Number.isFinite(size) || size <= 0) {
    throw new AudioTranscribeError('音频文件为空，请选择有效音频或重新录制', 'validation', 400);
  }
  if (size > MAX_AUDIO_UPLOAD_BYTES) {
    throw new AudioTranscribeError('音频文件过大（需在 15MB 以内），请剪辑或分段导入', 'validation', 400);
  }

  const mime = String(file.type || '')
    .trim()
    .toLowerCase()
    .split(';')[0];
  const ext = getFileExtension(String(file.name || ''));

  const validMime =
    mime.startsWith('audio/') || mime === 'video/webm' || mime === 'video/mp4';
  const validExt = (SUPPORTED_AUDIO_EXTENSIONS as readonly string[]).includes(ext);

  if (!validMime && !validExt) {
    throw new AudioTranscribeError(
      '暂不支持该音频格式，请导入 mp3、wav、m4a、ogg、webm、aac 或 flac 文件',
      'validation',
      400
    );
  }

  return { extension: ext || '.webm' };
}

export type TranscribeAudioOptions = {
  file: Blob;
  fileName: string;
  apiKey: string;
  baseUrl: string;
  model?: string;
  language?: string;
  prompt?: string;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
};

export type WorkersAiBinding = {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
};

export type TranscribeAudioWithWorkersAiOptions = {
  file: Blob;
  ai: WorkersAiBinding;
  model?: string;
  language?: string;
  prompt?: string;
};

/**
 * 将 ArrayBuffer 分块编码为 Base64，兼容 Workers 与 Node 环境，避免大数组展开溢出调用栈
 */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let chunk = '';
    for (let j = 0; j < slice.length; j += 1) {
      chunk += String.fromCharCode(slice[j]!);
    }
    binary += chunk;
  }
  return btoa(binary);
}

/**
 * 从不同转写返回结构中提取并清理文本
 */
function extractTranscriptText(raw: unknown): string {
  let transcript = '';
  if (typeof raw === 'string') {
    transcript = raw.trim();
  } else if (raw && typeof raw === 'object') {
    const obj = raw as { text?: unknown; result?: { text?: unknown } };
    if (typeof obj.text === 'string') {
      transcript = obj.text.trim();
    } else if (obj.result && typeof obj.result.text === 'string') {
      transcript = obj.result.text.trim();
    }
  }
  return transcript.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * 调用 Cloudflare Workers AI 内置 Whisper 模型将音频转写为中文文本
 */
export async function transcribeAudioWithWorkersAI(
  options: TranscribeAudioWithWorkersAiOptions
): Promise<{ text: string; model: string }> {
  if (!options.ai || typeof options.ai.run !== 'function') {
    throw new AudioTranscribeError('未检测到可用的 Cloudflare Workers AI 绑定', 'config', 503);
  }

  const requestedModel =
    String(options.model || DEFAULT_WORKERS_AI_TRANSCRIBE_MODEL).trim() ||
    DEFAULT_WORKERS_AI_TRANSCRIBE_MODEL;
  const language = String(options.language || 'zh').trim() || 'zh';
  const prompt = String(options.prompt || DEFAULT_STUDY_TRANSCRIBE_PROMPT).trim();

  const buffer = await options.file.arrayBuffer();
  if (buffer.byteLength <= 0) {
    throw new AudioTranscribeError('音频文件为空，请选择有效音频或重新录制', 'validation', 400);
  }

  const runModel = async (modelId: string): Promise<unknown> => {
    if (modelId === FALLBACK_WORKERS_AI_TRANSCRIBE_MODEL) {
      // 旧版 @cf/openai/whisper 接收 number[] 作为 audio 输入
      return options.ai.run(modelId, {
        audio: Array.from(new Uint8Array(buffer)),
      });
    }
    const base64 = arrayBufferToBase64(buffer);
    return options.ai.run(modelId, {
      audio: base64,
      task: 'transcribe',
      language,
      initial_prompt: prompt,
    });
  };

  let rawResult: unknown;
  let usedModel = requestedModel;

  try {
    rawResult = await runModel(requestedModel);
  } catch (err) {
    const canFallback = requestedModel === DEFAULT_WORKERS_AI_TRANSCRIBE_MODEL;
    if (!canFallback) {
      throw new AudioTranscribeError(
        `Cloudflare Workers AI 音频转写失败：${err instanceof Error ? err.message : '未知错误'}`,
        'http',
        502
      );
    }
    try {
      usedModel = FALLBACK_WORKERS_AI_TRANSCRIBE_MODEL;
      rawResult = await runModel(FALLBACK_WORKERS_AI_TRANSCRIBE_MODEL);
    } catch (fallbackErr) {
      throw new AudioTranscribeError(
        `Cloudflare Workers AI 音频转写失败：${fallbackErr instanceof Error ? fallbackErr.message : '未知错误'}`,
        'http',
        502
      );
    }
  }

  const normalized = extractTranscriptText(rawResult);
  if (!normalized) {
    throw new AudioTranscribeError('未从音频中识别出有效语音文字，请确认音频包含清晰人声', 'response', 422);
  }

  return { text: normalized, model: usedModel };
}

/**
 * 调用 OpenAI 兼容 /audio/transcriptions 接口将音频转写为中文文本
 */
export async function transcribeAudioWithOpenAI(
  options: TranscribeAudioOptions
): Promise<{ text: string; model: string }> {
  const apiKey = String(options.apiKey || '').trim();
  if (!apiKey) {
    throw new AudioTranscribeError(
      '未配置音频转写服务密钥（OPENAI_API_KEY / AUDIO_TRANSCRIBE_API_KEY）',
      'config',
      503
    );
  }

  const baseUrl = String(options.baseUrl || '').trim();
  if (!baseUrl) {
    throw new AudioTranscribeError('未配置音频转写接口地址', 'config', 503);
  }

  if (isDeepSeekTranscribeUnsupported(baseUrl)) {
    throw new AudioTranscribeError(
      '当前默认模型端点（DeepSeek）暂不支持音频转写，请在环境变量配置 AUDIO_TRANSCRIBE_API_BASE 与 AUDIO_TRANSCRIBE_API_KEY，或直接使用「实时语音识别」',
      'unsupported',
      503
    );
  }

  const model = String(options.model || DEFAULT_AUDIO_TRANSCRIBE_MODEL).trim() || DEFAULT_AUDIO_TRANSCRIBE_MODEL;
  const language = String(options.language || 'zh').trim() || 'zh';
  const prompt = String(options.prompt || DEFAULT_STUDY_TRANSCRIBE_PROMPT).trim();
  const safeFileName = String(options.fileName || 'voice-input.webm').trim() || 'voice-input.webm';

  const formData = new FormData();
  formData.append('file', options.file, safeFileName);
  formData.append('model', model);
  formData.append('language', language);
  if (prompt) {
    formData.append('prompt', prompt);
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint = `${baseUrl.replace(/\/$/, '')}/audio/transcriptions`;

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
      signal: options.signal,
    });
  } catch (err) {
    if (options.signal.aborted) {
      throw new AudioTranscribeError('音频转写超时，请缩短音频长度后重试', 'timeout', 504);
    }
    throw new AudioTranscribeError(
      err instanceof Error ? `音频转写网络请求失败：${err.message}` : '音频转写请求失败',
      'http',
      502
    );
  }

  const rawText = await response.text();
  if (!response.ok) {
    let remoteMsg = '';
    try {
      const parsedErr = JSON.parse(rawText) as { error?: { message?: string } | string; message?: string };
      if (typeof parsedErr.error === 'string') {
        remoteMsg = parsedErr.error;
      } else if (parsedErr.error && typeof parsedErr.error === 'object' && parsedErr.error.message) {
        remoteMsg = parsedErr.error.message;
      } else if (parsedErr.message) {
        remoteMsg = parsedErr.message;
      }
    } catch {
      remoteMsg = rawText.slice(0, 160);
    }
    throw new AudioTranscribeError(
      remoteMsg ? `音频转写服务返回异常：${remoteMsg}` : `音频转写服务暂不可用（HTTP ${response.status}）`,
      'http',
      response.status >= 400 && response.status < 500 ? response.status : 502
    );
  }

  let transcript = '';
  const trimmedRaw = rawText.trim();
  if (!trimmedRaw) {
    throw new AudioTranscribeError('未从音频中识别出有效语音文字，请确认音频包含清晰人声', 'response', 422);
  }

  if (trimmedRaw.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmedRaw) as { text?: unknown };
      transcript = typeof parsed.text === 'string' ? parsed.text.trim() : '';
    } catch {
      throw new AudioTranscribeError('音频转写服务返回了无法解析的响应格式', 'response', 502);
    }
  } else {
    transcript = trimmedRaw;
  }

  const normalized = transcript.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!normalized) {
    throw new AudioTranscribeError('未从音频中识别出有效语音文字，请确认音频包含清晰人声', 'response', 422);
  }

  return { text: normalized, model };
}
