"use client";

import { useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string; interimResults: boolean; start(): void; stop(): void;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onend: () => void; onerror: (e: { error: string }) => void;
};
const recognitionClass = () => {
  const w = window as unknown as Record<string, new () => Recognition>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

/** Speech in, using the browser's own recogniser. en-IN writes Hinglish in Latin script, hi-IN in Devanagari. */
export function useListening(lang: string, onText: (text: string, final: boolean) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<Recognition | null>(null);
  useEffect(() => {
    setSupported(Boolean(recognitionClass()));
    return () => active.current?.stop();
  }, []);

  function toggle() {
    if (listening) return active.current?.stop();
    window.speechSynthesis?.cancel();
    const r = new (recognitionClass())();
    r.lang = lang;
    r.interimResults = true;
    r.onresult = (e) => {
      const results = Array.from(e.results);
      onText(results.map((x) => x[0].transcript).join(""), results.every((x) => x.isFinal));
    };
    r.onend = () => setListening(false);
    r.onerror = (e) => setError(e.error === "not-allowed" ? "Allow microphone access to order by voice" : e.error === "no-speech" ? "I didn't hear anything" : "Voice input stopped working");
    active.current = r;
    setError("");
    setListening(true);
    r.start();
  }
  return { supported, listening, error, toggle };
}

export function speak(text: string) {
  const u = new SpeechSynthesisUtterance(text.replace(/₹\s*(\d+)/g, "$1 rupees"));
  u.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
  u.voice = speechSynthesis.getVoices().find((v) => v.lang === u.lang) ?? null;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}
