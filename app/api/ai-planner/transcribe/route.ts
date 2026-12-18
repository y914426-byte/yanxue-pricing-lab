import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import {
  AudioTranscribeError,
  DEFAULT_AUDIO_TRANSCRIBE_MODEL,
  DEFAULT_WORKERS_AI_TRANSCRIBE_MODEL,
  isDeepSeekTranscribeUnsupported,
  transcribeAudioWithOpenAI,
  transcribeAudioWithWorkersAI,
  validateAudioFile,
  type WorkersAiBinding,
} from '@/lib/audio-transcribe';
import { extractDemandFieldsFromText } from '@/lib/demand-auto-extract';
import { DEFAULT_OPENAI_API_BASE } from '@/lib/scheme-analyzer';

export const dynamic = 'force-dynamic';

function readEnvString(obj: Record<string, unknown>, key: string): string {
  const val = obj[key];
  return typeof val === 'string' ? val.trim() : '';
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return authReply({ error: '请求来源无效' }, 403);
  }

  try {
    const db = getDb();
    const user = await getGoogleUser(request, () => db);
    if (!user) {
      return authReply({ error: '请先登录后再使用音频转写识别功能' }, 401);
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return authReply({ error: '请上传有效的音频表单数据' }, 400);
    }

    const audioEntry = formData.get('audio');
    if (!audioEntry || typeof audioEntry === 'string' || typeof audioEntry.arrayBuffer !== 'function') {
      return authReply({ error: '未检测到音频文件（字段名需为 audio）' }, 400);
    }

    const fileName =
      'name' in audioEntry && typeof audioEntry.name === 'string' && audioEntry.name.trim()
        ? audioEntry.name.trim()
        : 'voice-input.webm';

    validateAudioFile({
      name: fileName,
      type: audioEntry.type,
      size: audioEntry.size,
    });

    const envObj = env as unknown as Record<string, unknown>;
    const dedicatedApiKey = readEnvString(envObj, 'AUDIO_TRANSCRIBE_API_KEY');
    const dedicatedBaseUrl = readEnvString(envObj, 'AUDIO_TRANSCRIBE_API_BASE');
    const openAiApiKey = readEnvString(envObj, 'OPENAI_API_KEY');
    const openAiBaseUrl =
      readEnvString(envObj, 'OPENAI_API_BASE') || DEFAULT_OPENAI_API_BASE;

    const apiKey = dedicatedApiKey || openAiApiKey;
    const baseUrl = dedicatedBaseUrl || openAiBaseUrl;
    const openAiModel =
      readEnvString(envObj, 'AUDIO_TRANSCRIBE_MODEL') ||
      DEFAULT_AUDIO_TRANSCRIBE_MODEL;
    const workersAiModel =
      readEnvString(envObj, 'WORKERS_AI_TRANSCRIBE_MODEL') ||
      DEFAULT_WORKERS_AI_TRANSCRIBE_MODEL;

    const rawAi = envObj.AI;
    const aiBinding: WorkersAiBinding | null =
      rawAi && typeof rawAi === 'object' && typeof (rawAi as { run?: unknown }).run === 'function'
        ? (rawAi as WorkersAiBinding)
        : null;

    const languageRaw = formData.get('language');
    const language =
      typeof languageRaw === 'string' && languageRaw.trim() ? languageRaw.trim() : 'zh';

    const canUseExternalOpenAi = Boolean(apiKey) && !isDeepSeekTranscribeUnsupported(baseUrl);

    if (canUseExternalOpenAi) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);

      try {
        const result = await transcribeAudioWithOpenAI({
          file: audioEntry,
          fileName,
          apiKey,
          baseUrl,
          model: openAiModel,
          language,
          signal: controller.signal,
        });

        const extracted = extractDemandFieldsFromText(result.text);

        return authReply({
          ok: true,
          text: result.text,
          extracted,
          model: result.model,
          provider: 'openai-compatible',
        });
      } finally {
        clearTimeout(timer);
      }
    }

    if (aiBinding) {
      const result = await transcribeAudioWithWorkersAI({
        file: audioEntry,
        ai: aiBinding,
        model: workersAiModel,
        language,
      });

      const extracted = extractDemandFieldsFromText(result.text);

      return authReply({
        ok: true,
        text: result.text,
        extracted,
        model: result.model,
        provider: 'workers-ai',
      });
    }

    if (!apiKey) {
      throw new AudioTranscribeError(
        '未配置音频转写服务：请在 Cloudflare Pages 绑定 Workers AI（变量名 AI），或配置 AUDIO_TRANSCRIBE_API_BASE 与 AUDIO_TRANSCRIBE_API_KEY',
        'config',
        503
      );
    }

    throw new AudioTranscribeError(
      '当前默认模型端点（DeepSeek）暂不支持音频转写：请在 Cloudflare Pages 绑定 Workers AI（变量名 AI）即可免密转写，或配置 AUDIO_TRANSCRIBE_API_BASE 与 AUDIO_TRANSCRIBE_API_KEY',
      'unsupported',
      503
    );
  } catch (err) {
    if (err instanceof AudioTranscribeError) {
      const status =
        err.status ||
        (err.kind === 'validation'
          ? 400
          : err.kind === 'config' || err.kind === 'unsupported'
            ? 503
            : err.kind === 'timeout'
              ? 504
              : 502);
      return authReply(
        {
          error: err.message,
          code: err.kind,
        },
        status
      );
    }
    return authReply(
      { error: err instanceof Error ? err.message : '音频转写识别失败' },
      500
    );
  }
}
