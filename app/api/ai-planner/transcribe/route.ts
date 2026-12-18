import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import {
  AudioTranscribeError,
  DEFAULT_AUDIO_TRANSCRIBE_MODEL,
  transcribeAudioWithOpenAI,
  validateAudioFile,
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
    const apiKey =
      readEnvString(envObj, 'AUDIO_TRANSCRIBE_API_KEY') ||
      readEnvString(envObj, 'OPENAI_API_KEY');
    const baseUrl =
      readEnvString(envObj, 'AUDIO_TRANSCRIBE_API_BASE') ||
      readEnvString(envObj, 'OPENAI_API_BASE') ||
      DEFAULT_OPENAI_API_BASE;
    const model =
      readEnvString(envObj, 'AUDIO_TRANSCRIBE_MODEL') ||
      DEFAULT_AUDIO_TRANSCRIBE_MODEL;

    const languageRaw = formData.get('language');
    const language =
      typeof languageRaw === 'string' && languageRaw.trim() ? languageRaw.trim() : 'zh';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);

    try {
      const result = await transcribeAudioWithOpenAI({
        file: audioEntry,
        fileName,
        apiKey,
        baseUrl,
        model,
        language,
        signal: controller.signal,
      });

      const extracted = extractDemandFieldsFromText(result.text);

      return authReply({
        ok: true,
        text: result.text,
        extracted,
        model: result.model,
      });
    } finally {
      clearTimeout(timer);
    }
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
