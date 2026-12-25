"use client";

import { useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string; interimResults: boolean; start(): void; stop(): void;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void; onerror: (e: { error: string }) => void;
};
const recognitionClass = () => {
  const w = window as unknown as Record<string, new () => Recognition>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

/** Speech in, using the browser's own recogniser. en-IN only understands English; hi-IN also copes with Hinglish, and writes Devanagari. */
export function useListening(lang: string, onText: (text: string, done: boolean) => void) {
  // The recogniser outlives the render it started in, so always call the newest callback.
  const latest = useRef(onText);
  latest.current = onText;
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<Recognition | null>(null);
  useEffect(() => {
    setSupported(Boolean(recognitionClass()));
    return () => {
      if (active.current) active.current.onend = () => {};
      active.current?.stop();
    };
  }, []);

  function toggle() {
    if (listening) return active.current?.stop();
    window.speechSynthesis?.cancel();
    const r = new (recognitionClass())();
    r.lang = lang;
    r.interimResults = true;
    let heard = "";
    r.onresult = (e) => {
      heard = Array.from(e.results).map((x) => x[0].transcript).join("");
      latest.current(heard, false);
    };
    // Send when listening ends: some browsers stop without ever marking the text final.
    r.onend = () => {
      setListening(false);
      if (heard) latest.current(heard, true);
    };
    r.onerror = (e) => {
      heard = "";
      setError(e.error === "not-allowed" ? "Allow microphone access to order by voice" : e.error === "no-speech" ? "I didn't hear anything" : "Voice input stopped working");
    };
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
