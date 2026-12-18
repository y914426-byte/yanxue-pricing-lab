export const MAX_AUDIO_UPLOAD_BYTES = 15 * 1024 * 1024;
export const DEFAULT_AUDIO_TRANSCRIBE_MODEL = 'whisper-1';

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
