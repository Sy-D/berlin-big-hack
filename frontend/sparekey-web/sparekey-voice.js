(() => {
  let enabled = false;
  let recording,
    playback,
    pending = false,
    level = 0;
  // Tells the voice ring what the voice is doing: listening, processing, speaking or idle.
  const voiceEvent = "gradium-voice";
  const signal = (state) => document.dispatchEvent(new CustomEvent(voiceEvent, { detail: state }));
  const languages = new Set(["en", "de", "es", "fr", "pt", "auto"]);

  function encodeWav(chunks, rate) {
    const samples = chunks.reduce((count, chunk) => count + chunk.length, 0);
    const bytes = new ArrayBuffer(44 + samples * 2);
    const view = new DataView(bytes);
    const ascii = (offset, value) =>
      [...value].forEach((character, i) => view.setUint8(offset + i, character.charCodeAt(0)));
    ascii(0, "RIFF");
    view.setUint32(4, 36 + samples * 2, true);
    ascii(8, "WAVE");
    ascii(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, "data");
    view.setUint32(40, samples * 2, true);
    let offset = 44;
    for (const chunk of chunks)
      for (const sample of chunk) {
        view.setInt16(offset, Math.max(-1, Math.min(1, sample)) * 32767, true);
        offset += 2;
      }
    const raw = new Uint8Array(bytes);
    let binary = "";
    for (let i = 0; i < raw.length; i += 8192)
      binary += String.fromCharCode(...raw.subarray(i, i + 8192));
    return btoa(binary);
  }

  async function finishListening(transcribe = true) {
    const turn = recording;
    if (!turn) return;
    recording = null;
    clearTimeout(turn.timer);
    turn.processor.onaudioprocess = null;
    turn.processor.disconnect();
    turn.source.disconnect();
    turn.stream.getTracks().forEach((track) => track.stop());
    void turn.context.close().catch(() => {});
    level = 0;
    if (!transcribe || !turn.heard) {
      signal("idle");
      turn.resolve("");
      return;
    }
    signal("processing");
    turn.onPartial?.("Transcribing…");
    try {
      const audio = encodeWav(turn.chunks, turn.context.sampleRate);
      const response = await fetch("/api/sparekey-public/voice/stt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio, language: turn.language }),
        signal: AbortSignal.timeout(22000),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Voice transcription failed.");
      turn.resolve(data.text || "");
    } catch (error) {
      signal("idle");
      turn.reject(error);
    }
  }

  async function listen({ language = "en", onPartial } = {}) {
    if (!enabled) throw new Error("Voice is unavailable.");
    if (recording || pending) throw new Error("The microphone is already open.");
    pending = true;
    let stream, context;
    try {
      stopSpeaking();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      try {
        context = new AudioContext({ sampleRate: 16000 });
      } catch {
        context = new AudioContext();
      }
      await context.resume();
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(2048, 1, 1);
      source.connect(processor);
      processor.connect(context.destination);
      return new Promise((resolve, reject) => {
        const turn = {
          stream,
          context,
          source,
          processor,
          chunks: [],
          resolve,
          reject,
          onPartial,
          language: languages.has(language) ? language : "en",
          lastSpeech: 0,
          heard: false,
        };
        recording = turn;
        processor.onaudioprocess = (event) => {
          const samples = event.inputBuffer.getChannelData(0);
          turn.chunks.push(new Float32Array(samples));
          let energy = 0;
          for (let i = 0; i < samples.length; i += 4) energy += samples[i] * samples[i];
          const loudness = Math.sqrt((4 * energy) / samples.length);
          level = Math.min(1, loudness * 9);
          if (loudness >= 0.012) {
            turn.heard = true;
            turn.lastSpeech = performance.now();
          }
          if (turn.heard && performance.now() - turn.lastSpeech > 850) void finishListening();
        };
        turn.timer = setTimeout(() => void finishListening(), 18000);
        signal("listening");
        onPartial?.("Listening… pause when you finish.");
      });
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      if (context && context.state !== "closed") void context.close().catch(() => {});
      throw error;
    } finally {
      pending = false;
    }
  }

  function stopSpeaking() {
    if (!playback) return;
    try {
      playback.source?.stop();
    } catch {
      /* already stopped */
    }
    playback.source?.disconnect();
    if (playback.context && playback.context.state !== "closed") {
      void playback.context.close().catch(() => {});
    }
    playback.controller.abort();
    playback.end?.();
    playback = null;
    signal("idle");
  }

  async function speak(text) {
    const words = String(text || "").match(/\S{1,440}/g) || [];
    const parts = [];
    let part = "";
    for (const word of words) {
      if (part && part.length + word.length + 1 > 450) {
        parts.push(part);
        part = "";
      }
      part += (part ? " " : "") + word;
    }
    if (part) parts.push(part);
    stopSpeaking();
    const turn = { controller: new AbortController(), context: new AudioContext() };
    playback = turn;
    signal("processing");
    try {
      await turn.context.resume();
      for (const chunk of parts) {
        const response = await fetch("/api/sparekey-public/voice/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: chunk }),
          signal: turn.controller.signal,
        });
        if (!response.ok) throw new Error("Voice reply unavailable.");
        const buffer = await turn.context.decodeAudioData(await response.arrayBuffer());
        if (playback !== turn) break;
        const source = turn.context.createBufferSource();
        source.buffer = buffer;
        source.connect(turn.context.destination);
        turn.source = source;
        signal("speaking");
        await new Promise((resolve) => {
          turn.end = resolve;
          source.onended = resolve;
          source.start();
        });
        source.disconnect();
        if (turn.source === source) turn.source = null;
      }
    } catch (error) {
      if (!turn.controller.signal.aborted) throw error;
    } finally {
      if (turn.context.state !== "closed") void turn.context.close().catch(() => {});
      if (playback === turn) {
        playback = null;
        signal("idle");
      }
    }
  }

  window.GradiumVoice = {
    async init(status) {
      enabled = Boolean(status.gradium?.enabled || status.voice);
    },
    isEnabled: () => enabled,
    speak,
    listen,
    stopSpeaking,
    level: () => level,
    settle: () => {
      if (!recording && !playback && !pending) signal("idle");
    },
    stopListening: () => void finishListening(),
    cancelListening: () => void finishListening(false),
  };
})();
