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
  AudioLines,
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
  const modeRef = useRef<RecordingMode>('idle');
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopGuardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const interimTextRef = useRef('');
  const sessionHasTextRef = useRef(false);
  const userStoppedRef = useRef(false);
  const onAppendRef = useRef(onAppendTranscript);
  const onInterimRef = useRef(onInterimTextChange);

  onAppendRef.current = onAppendTranscript;
  onInterimRef.current = onInterimTextChange;

  const setActiveMode = (nextMode: RecordingMode) => {
    modeRef.current = nextMode;
    setMode(nextMode);
  };

  const updateInterim = (nextText: string) => {
    interimTextRef.current = nextText;
    setInterimText(nextText);
    onInterimRef.current?.(nextText);
  };

  const clearTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const clearStopGuardTimer = () => {
    if (stopGuardTimerRef.current) {
      clearTimeout(stopGuardTimerRef.current);
      stopGuardTimerRef.current = null;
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

  const detachAndAbortSpeech = (rec: BrowserSpeechRecognition | null) => {
    if (!rec) return;
    try {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      rec.stop();
    } catch {
      // ignore
    }
    setTimeout(() => {
      try {
        rec.abort();
      } catch {
        // ignore
      }
    }, 200);
  };

  const cleanupAllAudio = () => {
    clearTimer();
    clearStopGuardTimer();
    if (recognitionRef.current) {
      detachAndAbortSpeech(recognitionRef.current);
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    releaseMediaStream();
    setActiveMode('idle');
    setElapsedSec(0);
    updateInterim('');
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
      const isVoiceRecord = fileName.startsWith('voice-record-');
      setStatusMessage(
        isVoiceRecord
          ? '已完成录音转写并自动填入需求识别'
          : `已转写「${fileName}」并自动填入需求识别`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '音频转写失败，请稍后重试');
    } finally {
      setTranscribing(false);
      setTranscribeLabel('');
    }
  };

  const startMediaRecorder = async (notice?: string) => {
    if (disabled || transcribing) return;
    if (modeRef.current !== 'idle') {
      stopLiveAudio();
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setActiveMode('idle');
      setErrorMessage('当前浏览器不支持麦克风录音，请使用「导入音频转写」上传音频文件');
      return;
    }

    setErrorMessage('');
    setStatusMessage('');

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
        clearStopGuardTimer();
        const blobType = mimeType || 'audio/webm';
        const recordedBlob = new Blob(recordChunksRef.current, { type: blobType });
        recordChunksRef.current = [];
        releaseMediaStream();
        mediaRecorderRef.current = null;
        setActiveMode('idle');
        setElapsedSec(0);

        if (recordedBlob.size > 0) {
          void uploadAndTranscribeAudio(
            recordedBlob,
            `voice-record-${Date.now()}.${ext}`,
            '正在将麦克风录音转写为文字…'
          );
        } else {
          setErrorMessage('未录到有效声音，请检查麦克风后重试');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setActiveMode('recorder');
      setElapsedSec(0);
      updateInterim('');
      setStatusMessage(
        notice || '麦克风录音中：请清晰说出研学需求，说完点击「停止并转写」'
      );

      clearTimer();
      timerRef.current = setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      releaseMediaStream();
      setActiveMode('idle');
      setErrorMessage(
        err instanceof Error && /permission|denied|notallowed/i.test(err.message)
          ? '麦克风权限被拒绝，请在浏览器地址栏允许麦克风权限后再试'
          : '无法开启麦克风，请检查设备连接或使用「导入音频转写」'
      );
    }
  };

  const startLiveSpeech = () => {
    if (disabled || transcribing) return;
    if (modeRef.current !== 'idle') {
      stopLiveAudio();
      return;
    }

    setErrorMessage('');
    setStatusMessage('');
    userStoppedRef.current = false;
    sessionHasTextRef.current = false;
    updateInterim('');

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      void startMediaRecorder(
        '当前浏览器不支持免上传实时识别，已切换为「录音转文字」模式，说完点击「停止并转写」'
      );
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = 'zh-CN';
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event: BrowserSpeechEvent) => {
        if (modeRef.current !== 'speech') return;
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

        if (currentInterim.trim() || finalChunk.trim()) {
          sessionHasTextRef.current = true;
        }
        updateInterim(currentInterim);

        if (finalChunk.trim()) {
          onAppendRef.current(finalChunk.trim(), { triggerAi: false });
        }
      };

      recognition.onerror = (event: BrowserSpeechErrorEvent) => {
        if (userStoppedRef.current || modeRef.current !== 'speech') return;
        const code = String(event?.error || '');
        if (code === 'no-speech' || code === 'aborted') {
          return;
        }
        if (code === 'not-allowed' || code === 'audio-capture') {
          clearTimer();
          recognitionRef.current = null;
          setActiveMode('idle');
          setElapsedSec(0);
          updateInterim('');
          setErrorMessage('请允许浏览器麦克风权限后使用语音识别');
          return;
        }
        if (code === 'service-not-allowed' || code === 'network') {
          clearTimer();
          detachAndAbortSpeech(recognition);
          recognitionRef.current = null;
          setActiveMode('idle');
          setElapsedSec(0);
          updateInterim('');
          void startMediaRecorder(
            '浏览器实时语音引擎不可用，已自动切换为「录音转文字」模式，说完点停止即可'
          );
          return;
        }
        clearTimer();
        detachAndAbortSpeech(recognition);
        recognitionRef.current = null;
        setActiveMode('idle');
        setElapsedSec(0);
        updateInterim('');
        setErrorMessage(`实时语音识别异常（${code || '未知错误'}），已自动停止`);
      };

      recognition.onend = () => {
        if (modeRef.current !== 'speech') return;
        clearTimer();
        recognitionRef.current = null;
        const pendingInterim = interimTextRef.current.trim();
        const hadText = sessionHasTextRef.current || Boolean(pendingInterim);
        updateInterim('');
        setActiveMode('idle');
        setElapsedSec(0);
        if (pendingInterim) {
          onAppendRef.current(pendingInterim, { triggerAi: true });
          setStatusMessage('已完成实时语音输入，并同步识别需求字段');
        } else if (hadText) {
          onAppendRef.current('', { triggerAi: true });
          setStatusMessage('已完成实时语音输入，并同步识别需求字段');
        } else {
          setErrorMessage('未检测到语音文字（国内网络下浏览器内置实时识别常受限），请改用「录音转文字」或「导入音频转写」');
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
      setActiveMode('speech');
      setElapsedSec(0);
      setStatusMessage('正在实时聆听中文语音（点击「停止识别」可随时结束）…');

      clearTimer();
      timerRef.current = setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch {
      void startMediaRecorder();
    }
  };

  const stopLiveAudio = () => {
    userStoppedRef.current = true;
    clearTimer();

    const activeMode = modeRef.current;

    if (activeMode === 'speech') {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      const pendingInterim = interimTextRef.current.trim();
      const hadText = sessionHasTextRef.current || Boolean(pendingInterim);

      // 立即复位 UI，绝不等待可能卡死的浏览器 onend 回调
      setActiveMode('idle');
      setElapsedSec(0);
      updateInterim('');
      detachAndAbortSpeech(rec);

      if (pendingInterim) {
        onAppendRef.current(pendingInterim, { triggerAi: true });
        setStatusMessage('已停止实时语音识别，并同步识别需求字段');
      } else if (hadText) {
        onAppendRef.current('', { triggerAi: true });
        setStatusMessage('已停止实时语音识别，并同步识别需求字段');
      } else {
        setStatusMessage('');
        setErrorMessage(
          '已停止识别：当前浏览器实时引擎未返回文字（国内网络常见限制），请直接使用旁边的「录音转文字」或「导入音频转写」'
        );
      }
      return;
    }

    if (activeMode === 'recorder') {
      const recorder = mediaRecorderRef.current;
      setStatusMessage('正在结束录音并准备转写…');
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          releaseMediaStream();
          mediaRecorderRef.current = null;
          setActiveMode('idle');
          setElapsedSec(0);
          setErrorMessage('停止录音失败，已重置麦克风状态');
          return;
        }
        // 兜底保护：若极端情况下 onstop 未在 1.5s 内触发，强制解锁 UI 并释放麦克风
        clearStopGuardTimer();
        stopGuardTimerRef.current = setTimeout(() => {
          if (modeRef.current === 'recorder') {
            releaseMediaStream();
            mediaRecorderRef.current = null;
            setActiveMode('idle');
            setElapsedSec(0);
            setErrorMessage('录音停止响应超时，已强制释放麦克风，请重试或使用「导入音频转写」');
          }
        }, 1500);
      } else {
        releaseMediaStream();
        mediaRecorderRef.current = null;
        setActiveMode('idle');
        setElapsedSec(0);
      }
      return;
    }

    // 兜底解锁
    cleanupAllAudio();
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
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled || transcribing || mode === 'recorder'}
          onClick={() => {
            if (mode === 'speech') {
              stopLiveAudio();
            } else {
              startLiveSpeech();
            }
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all disabled:opacity-50 ${
            mode === 'speech'
              ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-600 shadow-xs'
              : 'bg-white hover:bg-emerald-50 text-[#183325] border-stone-200 hover:border-emerald-300'
          }`}
          title="边说边实时出字（需浏览器支持内置语音服务）；若无反应请使用右侧「录音转文字」"
        >
          {mode === 'speech' ? (
            <>
              <Square className="w-3 h-3 fill-current" />
              <span>停止识别 ({formatSeconds(elapsedSec)})</span>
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
          disabled={disabled || transcribing || mode === 'speech'}
          onClick={() => {
            if (mode === 'recorder') {
              stopLiveAudio();
            } else {
              void startMediaRecorder();
            }
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all disabled:opacity-50 ${
            mode === 'recorder'
              ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-600 shadow-xs'
              : 'bg-white hover:bg-sky-50 text-sky-900 border-stone-200 hover:border-sky-300'
          }`}
          title="直接录下麦克风语音后调用后台大模型转写为文字，国内网络下最稳定"
        >
          {mode === 'recorder' ? (
            <>
              <Square className="w-3 h-3 fill-current" />
              <span>停止并转写 ({formatSeconds(elapsedSec)})</span>
            </>
          ) : (
            <>
              <AudioLines className="w-3.5 h-3.5 text-sky-700" />
              <span>录音转文字</span>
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
                  : '请直接说话，系统将边听边填入上方需求框并识别字段（若未出字请点停止后改用“录音转文字”）。'}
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
          <span className="leading-relaxed">{statusMessage}</span>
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
