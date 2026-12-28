import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtorLike = new () => SpeechRecognitionInstanceLike;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtorLike | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtorLike;
    webkitSpeechRecognition?: SpeechRecognitionCtorLike;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function mergeVoiceTranscript(
  existingText: string,
  spokenChunk: string
): string {
  const cleanChunk = spokenChunk.trim();
  if (!cleanChunk) return existingText;
  const trimmedExisting = existingText.trimEnd();
  if (!trimmedExisting) return cleanChunk;
  const needsNewline = trimmedExisting.includes('\n');
  return `${trimmedExisting}${needsNewline ? '\n' : ' '}${cleanChunk}`;
}

export function useVoiceToText(options: {
  lang?: string;
  onFinalTranscript: (transcript: string) => void;
}) {
  const { lang = 'ar-SA', onFinalTranscript } = options;
  const onFinalRef = useRef(onFinalTranscript);
  onFinalRef.current = onFinalTranscript;

  const [isSupported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);

  const stopListening = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // ignore stop errors
      }
    }
    setIsListening(false);
    setInterimText('');
  }, []);

  const startListening = useCallback(() => {
    setVoiceError(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError(
        'متصفحك الحالي لا يدعم واجهة التعرف الصوتي (Web Speech API). يُرجى استخدام Chrome أو Edge.'
      );
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore abort errors
      }
    }

    try {
      const recognition = new Ctor();
      recognition.lang = lang;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            finalChunk += `${text} `;
          } else {
            interim += text;
          }
        }
        setInterimText(interim.trim());
        if (finalChunk.trim()) {
          onFinalRef.current(finalChunk.trim());
          setInterimText('');
        }
      };

      recognition.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setVoiceError('تم رفض إذن الميكروفون. فعّل صلاحية الميكروفون من شريط المتصفح.');
        } else if (ev.error === 'no-speech') {
          setVoiceError('لم يتم التقاط صوت واضح. حاول التحدث بوضوح بالقرب من الميكروفون.');
        } else if (ev.error !== 'aborted') {
          setVoiceError('تعذر إتمام التسجيل الصوتي مؤقتاً. حاول مرة أخرى.');
        }
        setIsListening(false);
        setInterimText('');
      };

      recognition.onend = () => {
        setIsListening(false);
        setInterimText('');
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch {
      setVoiceError('تعذر بدء الميكروفون في هذه الجلسة.');
      setIsListening(false);
    }
  }, [lang]);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    interimText,
    voiceError,
    startListening,
    stopListening,
    toggleListening,
    clearVoiceError: () => setVoiceError(null),
  };
}
