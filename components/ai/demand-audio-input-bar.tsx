'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  FileAudio,
  Loader2,
  Mic,
  Square,
  CheckCircle2,
  AlertCircle,
  Radio,
} from 'lucide-react';
import { MAX_AUDIO_UPLOAD_BYTES } from '@/lib/audio-transcribe';

type DemandAudioInputBarProps = {
  disabled?: boolean;
  onAppendTranscript: (text: string, options?: { triggerAi?: boolean }) => void;
  onInterimTextChange?: (interim: string) => void;
};

type BrowserSpeechAlternative = {
  transcript?: string;
};

type BrowserSpeechResult = {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechAlternative | undefined;
};

type BrowserSpeechResultList = {
  length: number;
  [index: number]: BrowserSpeechResult | undefined;
};

type BrowserSpeechEvent = {
  resultIndex?: number;
  results: BrowserSpeechResultList;
};

type BrowserSpeechErrorEvent = {
  error?: string;
  message?: string;
};

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: BrowserSpeechEvent) => void) | null;
  onerror: ((event: BrowserSpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

type RecordingMode = 'idle' | 'speech' | 'recorder';

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function pickRecorderMimeType(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates = [
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/webm', ext: 'webm' },
    { mimeType: 'audio/mp4', ext: 'm4a' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
  ];
  for (const item of candidates) {
    if (MediaRecorder.isTypeSupported(item.mimeType)) {
      return item;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function DemandAudioInputBar({
  disabled = false,
  onAppendTranscript,
  onInterimTextChange,
}: DemandAudioInputBarProps) {
  const [mode, setMode] = useState<RecordingMode>('idle');
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeLabel, setTranscribeLabel] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [interimText, setInterimText] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const userStoppedRef = useRef(false);
  const onAppendRef = useRef(onAppendTranscript);
  const onInterimRef = useRef(onInterimTextChange);

  onAppendRef.current = onAppendTranscript;
  onInterimRef.current = onInterimTextChange;

  const clearTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const releaseMediaStream = () => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      mediaStreamRef.current = null;
    }
  };

  const cleanupAllAudio = () => {
    clearTimer();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    releaseMediaStream();
  };

  useEffect(() => {
    return () => {
      cleanupAllAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uploadAndTranscribeAudio = async (audioBlob: Blob, fileName: string, sourceLabel: string) => {
    if (audioBlob.size <= 0) {
      setErrorMessage('音频内容为空，请重试');
      return;
    }
    if (audioBlob.size > MAX_AUDIO_UPLOAD_BYTES) {
      setErrorMessage('音频文件超过 15MB 限制，请裁剪或分段后导入');
      return;
    }

    setTranscribing(true);
    setTranscribeLabel(sourceLabel);
    setErrorMessage('');
    setStatusMessage('');

    try {
      const formData = new FormData();
      formData.append('audio', audioBlob, fileName);
      formData.append('language', 'zh');

      const res = await fetch('/api/ai-planner/transcribe', {
        method: 'POST',
        body: formData,
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        text?: string;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.text) {
        throw new Error(data?.error || `音频转写失败（HTTP ${res.status}）`);
      }

      onAppendRef.current(data.text, { triggerAi: true });
      setStatusMessage(`已转写「${fileName}」并自动填入需求识别`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '音频转写失败，请稍后重试');
    } finally {
      setTranscribing(false);
      setTranscribeLabel('');
    }
  };

  const startMediaRecorderFallback = async (fallbackNotice?: string) => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMode('idle');
      setErrorMessage('当前浏览器不支持麦克风录音与语音识别，请使用「导入音频转写」上传音频文件');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const { mimeType, ext } = pickRecorderMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recordChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        clearTimer();
        const blobType = mimeType || 'audio/webm';
        const recordedBlob = new Blob(recordChunksRef.current, { type: blobType });
        recordChunksRef.current = [];
        releaseMediaStream();
        mediaRecorderRef.current = null;
        setMode('idle');
        setElapsedSec(0);

        if (recordedBlob.size > 0) {
          void uploadAndTranscribeAudio(
            recordedBlob,
            `realtime-voice-${Date.now()}.${ext}`,
            '正在将麦克风录音转写为文字…'
          );
        } else {
          setErrorMessage('未录到有效声音，请检查麦克风后重试');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setMode('recorder');
      setElapsedSec(0);
      setInterimText('');
      onInterimRef.current?.('');
      setErrorMessage('');
      setStatusMessage(
        fallbackNotice || '已开启麦克风录音模式：请清晰说出研学需求，说完点击「停止并转写」'
      );

      clearTimer();
      timerRef.current = setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      releaseMediaStream();
      setMode('idle');
      setErrorMessage(
        err instanceof Error && /permission|denied|notallowed/i.test(err.message)
          ? '麦克风权限被拒绝，请在浏览器地址栏允许麦克风权限后再试'
          : '无法开启麦克风，请检查设备连接或使用「导入音频转写」'
      );
    }
  };

  const startLiveSpeech = () => {
    if (disabled || transcribing) return;
    setErrorMessage('');
    setStatusMessage('');
    userStoppedRef.current = false;

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      void startMediaRecorderFallback();
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = 'zh-CN';
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event: BrowserSpeechEvent) => {
        let finalChunk = '';
        let currentInterim = '';
        const startIdx = Math.max(0, event.resultIndex ?? 0);
        for (let i = startIdx; i < event.results.length; i += 1) {
          const item = event.results[i];
          const text = item?.[0]?.transcript || '';
          if (!text) continue;
          if (item?.isFinal) {
            finalChunk += text;
          } else {
            currentInterim += text;
          }
        }

        setInterimText(currentInterim);
        onInterimRef.current?.(currentInterim);

        if (finalChunk.trim()) {
          onAppendRef.current(finalChunk.trim(), { triggerAi: false });
        }
      };

      recognition.onerror = (event: BrowserSpeechErrorEvent) => {
        const code = String(event?.error || '');
        if (code === 'no-speech' || code === 'aborted') {
          return;
        }
        if (code === 'not-allowed' || code === 'audio-capture') {
          clearTimer();
          recognitionRef.current = null;
          setMode('idle');
          setInterimText('');
          onInterimRef.current?.('');
          setErrorMessage('请允许浏览器麦克风权限后使用实时语音识别');
          return;
        }
        if (code === 'service-not-allowed' || code === 'network') {
          clearTimer();
          try {
            recognition.abort();
          } catch {
            // ignore
          }
          recognitionRef.current = null;
          setInterimText('');
          onInterimRef.current?.('');
          void startMediaRecorderFallback(
            '浏览器内置实时语音服务受限，已自动切换为麦克风录音，说完点击「停止并转写」'
          );
          return;
        }
        setErrorMessage(`实时语音识别异常（${code || '未知错误'}），已停止`);
        clearTimer();
        recognitionRef.current = null;
        setMode('idle');
      };

      recognition.onend = () => {
        clearTimer();
        recognitionRef.current = null;
        setInterimText('');
        onInterimRef.current?.('');
        setMode('idle');
        setElapsedSec(0);
        if (userStoppedRef.current) {
          onAppendRef.current('', { triggerAi: true });
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
      setMode('speech');
      setElapsedSec(0);
      setStatusMessage('正在实时聆听中文语音（边说边自动填入需求框）…');

      clearTimer();
      timerRef.current = setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch {
      void startMediaRecorderFallback();
    }
  };

  const stopLiveAudio = () => {
    userStoppedRef.current = true;
    clearTimer();
    if (mode === 'speech' && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        recognitionRef.current = null;
        setMode('idle');
      }
      setInterimText('');
      onInterimRef.current?.('');
      setStatusMessage('已完成实时语音输入，正在同步深度识别字段…');
      return;
    }
    if (mode === 'recorder' && mediaRecorderRef.current) {
      try {
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        releaseMediaStream();
        mediaRecorderRef.current = null;
        setMode('idle');
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void uploadAndTranscribeAudio(file, file.name, `正在转写「${file.name}」…`);
  };

  const isListening = mode !== 'idle';

  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled || transcribing}
          onClick={() => {
            if (isListening) {
              stopLiveAudio();
            } else {
              startLiveSpeech();
            }
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all disabled:opacity-50 ${
            isListening
              ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-600 shadow-xs'
              : 'bg-white hover:bg-emerald-50 text-[#183325] border-stone-200 hover:border-emerald-300'
          }`}
          title="开启麦克风实时语音识别，说出客户要求即可自动转写并提取字段"
        >
          {isListening ? (
            <>
              <Square className="w-3 h-3 fill-current" />
              <span>
                {mode === 'recorder'
                  ? `停止并转写 (${formatSeconds(elapsedSec)})`
                  : `停止识别 (${formatSeconds(elapsedSec)})`}
              </span>
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5 text-emerald-700" />
              <span>实时语音识别</span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={disabled || transcribing || isListening}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 transition-colors disabled:opacity-50"
          title="支持导入微信语音转发/通话录音等 mp3、wav、m4a、ogg、webm、aac 音频自动转写"
        >
          {transcribing ? (
            <Loader2 className="w-3.5 h-3.5 text-emerald-700 animate-spin" />
          ) : (
            <FileAudio className="w-3.5 h-3.5 text-teal-700" />
          )}
          <span>{transcribing ? '音频转写中…' : '导入音频转写'}</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac,.flac,.mp4,.opus"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      {isListening && (
        <div className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-900 flex items-start gap-2">
          <Radio className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5 animate-pulse" />
          <div className="min-w-0 flex-1 leading-relaxed">
            <div className="font-bold">
              {mode === 'recorder'
                ? `麦克风录音中（${formatSeconds(elapsedSec)}）`
                : `实时识别中（${formatSeconds(elapsedSec)}）`}
            </div>
            {interimText ? (
              <div className="text-rose-800/90 break-all">正在识别：{interimText}</div>
            ) : (
              <div className="text-rose-700/80">
                {mode === 'recorder'
                  ? '请说出受众、人数、时长及具体要求，完成后点击“停止并转写”。'
                  : '请直接说话，系统将边听边填入上方需求框并识别字段。'}
              </div>
            )}
          </div>
        </div>
      )}

      {transcribing && transcribeLabel && (
        <div className="px-2.5 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-[11px] text-sky-900 flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 text-sky-700 animate-spin shrink-0" />
          <span className="truncate">{transcribeLabel}</span>
        </div>
      )}

      {!isListening && !transcribing && statusMessage && (
        <div className="px-2.5 py-1 rounded-lg bg-emerald-50/70 border border-emerald-200/80 text-[11px] text-emerald-800 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span className="truncate">{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{errorMessage}</span>
        </div>
      )}
    </div>
  );
}
