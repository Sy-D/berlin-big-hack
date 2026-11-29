const RATE = 16000;
      const FRAME = 320; // samples per 20 ms at 16 kHz
      let ws = null,
        ctx = null,
        mic = null,
        node = null,
        playAt = 0,
        sources = [],
        micTap = null,
        outTap = null,
        voiceRing = null,
        ringTimer = 0;

      $("nav").innerHTML = nav("/voice");

      function say(role, text) {
        const div = document.createElement("div");
        div.className = "line " + role;
        div.textContent = text;
        $("log").appendChild(div);
        $("log").scrollTop = $("log").scrollHeight;
      }

      function state(text) {
        $("state").textContent = text;
      }

      async function loadPage() {
        const [res, chans] = await Promise.all([
          fetch("/api/reservations").then((r) => r.json()),
          fetch("/api/channels").then((r) => r.json()),
        ]);
        for (const r of res.reservations) {
          const o = document.createElement("option");
          o.value = r.id;
          o.textContent = `${r.guestFirstName} · ${r.unitName} · ${r.state} (${r.language})`;
          $("rsv").appendChild(o);
        }
        $("sparekeyCard").hidden = !chans.channels.sparekey?.ready;
        $("chan").innerHTML =
          `speech: ${esc(chans.speech)} · ` +
          Object.entries(chans.channels)
            .map(([n, c]) => `<span class="${c.ready ? "on" : ""}">${esc(n)}</span>`)
            .join("");
      }

      // Mic -> 16 kHz Int16 frames. The AudioContext runs at 16 kHz, so the browser resamples the mic.
      const WORKLET = `
        class Tap extends AudioWorkletProcessor {
          constructor() { super(); this.buf = new Int16Array(${FRAME}); this.n = 0; }
          process(inputs) {
            const ch = inputs[0][0];
            if (!ch) return true;
            for (let i = 0; i < ch.length; i++) {
              const s = Math.max(-1, Math.min(1, ch[i]));
              this.buf[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
              if (this.n === ${FRAME}) { this.port.postMessage(this.buf.slice(0).buffer, []); this.n = 0; }
            }
            return true;
          }
        }
        registerProcessor("tap", Tap);`;

      // The voice ring follows the microphone while the button is held and the agent's voice while it answers.
      function ringState(next) {
        if (!voiceRing) return;
        clearTimeout(ringTimer);
        voiceRing.set(next, next === "listening" ? micTap : next === "speaking" ? outTap : null);
        if (next === "processing") ringTimer = setTimeout(() => ringState("idle"), 10000);
      }

      function play(buf) {
        const pcm = new Int16Array(buf);
        const audio = ctx.createBuffer(1, pcm.length, RATE);
        const out = audio.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] / 0x8000;
        const src = ctx.createBufferSource();
        src.buffer = audio;
        src.connect(ctx.destination);
        src.connect(outTap);
        playAt = Math.max(playAt, ctx.currentTime + 0.03);
        src.start(playAt);
        playAt += audio.duration;
        sources.push(src);
        src.onended = () => (sources = sources.filter((s) => s !== src));
        src.addEventListener("ended", () => !sources.length && !holding && ringState("idle"));
        if (!holding) ringState("speaking");
      }

      function clearPlayback() {
        for (const s of sources) s.stop();
        sources = [];
        playAt = 0;
      }

      async function start() {
        const reservation_id = $("rsv").value || null;
        const r = await fetch("/api/channels/browser/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reservation_id }),
        });
        if (!r.ok) {
          state("Cannot start: " + ((await r.json()).detail || r.status));
          return;
        }
        const s = await r.json();
        ctx = new AudioContext({ sampleRate: RATE });
        mic = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
        });
        await ctx.audioWorklet.addModule("/static/voice-worklet.js");
        node = new AudioWorkletNode(ctx, "tap", { processorOptions: { frame: FRAME } });
        const micSource = ctx.createMediaStreamSource(mic);
        micSource.connect(node);
        micTap = ctx.createAnalyser();
        micSource.connect(micTap);
        outTap = ctx.createAnalyser();
        voiceRing = createVoiceRing($("voiceRing"));
        const proto = location.protocol === "https:" ? "wss:" : "ws:";
        ws = new WebSocket(`${proto}//${location.host}${s.ws_path}`);
        ws.binaryType = "arraybuffer";
        ws.onopen = () => {
          ws.send(JSON.stringify({ type: "start", grant: s.grant, format: s.format }));
          // push-to-talk: only audio while the button is held counts; silence keeps the stream's clock running
          node.port.onmessage = (e) => ws.readyState === 1 && ws.send(holding ? e.data : SILENCE);
          $("talk").hidden = false;
          ringState("idle");
          state(
            "In call. Hold the button while you speak; release to send. Pressing interrupts the agent.",
          );
        };
        ws.onmessage = (e) => {
          if (typeof e.data !== "string") return play(e.data);
          const m = JSON.parse(e.data);
          if (m.type === "clear") clearPlayback();
          else if (m.type === "transcript") say(m.role, m.text);
          else if (m.type === "hangup") stop("The agent ended the call.");
        };
        ws.onclose = () => stop("Call ended.");
        $("go").textContent = "Hang up";
        $("go").className = "hang";
      }

      function stop(msg) {
        if (ws && ws.readyState <= 1) {
          try {
            ws.send(JSON.stringify({ type: "stop" }));
          } catch (_) {}
          ws.close();
        }
        ws = null;
        if (mic) mic.getTracks().forEach((t) => t.stop());
        if (ctx) ctx.close();
        clearTimeout(ringTimer);
        voiceRing?.destroy();
        voiceRing = micTap = outTap = null;
        mic = ctx = node = null;
        sources = [];
        talk(false);
        $("talk").hidden = true;
        $("go").textContent = "Call";
        $("go").className = "call";
        state(msg || "Idle.");
      }

      let holding = false;
      const SILENCE = new Int16Array(320).buffer;
      function talk(down) {
        if (holding === down) return;
        holding = down;
        $("talk").classList.toggle("on", down);
        $("talk").textContent = down
          ? "Listening… release to send"
          : "Hold to talk (or hold the space bar)";
        if (down) clearPlayback();
        ringState(down ? "listening" : "processing");
        if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "talk", down }));
      }
      $("talk").addEventListener("pointerdown", (e) => {
        e.preventDefault();
        $("talk").setPointerCapture(e.pointerId);
        talk(true);
      });
      for (const ev of ["pointerup", "pointercancel", "lostpointercapture"])
        $("talk").addEventListener(ev, () => talk(false));
      document.addEventListener("keydown", (e) => {
        if (e.code === "Space" && !e.repeat && ws) {
          e.preventDefault();
          talk(true);
        }
      });
      document.addEventListener("keyup", (e) => {
        if (e.code === "Space" && ws) {
          e.preventDefault();
          talk(false);
        }
      });

      // Booked call-backs (the guest said yes to "shall we call you back?"), with a button to ring one now
      async function loadCallbacks() {
        const data = await fetch("/api/callbacks")
          .then((r) => r.json())
          .catch(() => ({ pending: [] }));
        const box = $("cbs");
        box.replaceChildren();
        if (!data.pending.length) return;
        const title = document.createElement("b");
        title.textContent = "Booked call-backs";
        box.append(title);
        for (const c of data.pending) {
          const row = document.createElement("div");
          const name =
            $("rsv")
              .querySelector(`option[value="${c.reservation_id}"]`)
              ?.textContent.split(" · ")[0] || "Guest";
          row.textContent = `${name}: rings in ${Math.ceil(c.due_in_s / 60)} min `;
          const now = document.createElement("button");
          now.textContent = "Ring now";
          now.onclick = () =>
            fetch(`/api/callbacks/${c.callback_id}/now`, { method: "POST" }).then(loadCallbacks);
          row.append(now);
          box.append(row);
        }
      }
      loadCallbacks();
      setInterval(loadCallbacks, 5000);

      async function sparekeyAction(path, body, busy) {
        const rid = $("rsv").value;
        if (!rid) return ($("sparekeyState").textContent = "Pick a guest first.");
        $("sparekeyState").textContent = busy;
        const r = await fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reservation_id: rid, ...body }),
        });
        const out = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(out.detail || r.status);
        return out;
      }
      $("invite").onclick = () =>
        sparekeyAction("/api/channels/sparekey/invite", {}, "Creating a one-use link…")
          .then((out) => {
            $("inviteLink").href = out.link;
            $("inviteLink").textContent = out.link;
            $("inviteLink").hidden = false;
            $("sparekeyState").textContent = out.joined
              ? "The guest already has a username; this link signs in another device."
              : "Open this link on the guest's phone (or the emulator). It works once, for 7 days.";
          })
          .catch((e) => ($("sparekeyState").textContent = "Invite failed: " + e.message));
      $("ring").onclick = () =>
        sparekeyAction("/api/calls/outbound", { channel: "sparekey" }, "Ringing the guest's app…")
          .then(
            (out) =>
              ($("sparekeyState").textContent =
                "Ringing the guest. Answer on their phone; the case and events update live."),
          )
          .catch((e) => ($("sparekeyState").textContent = "Call failed: " + e.message));

      $("go").onclick = () =>
        ws ? stop("Hung up.") : start().catch((e) => stop("Error: " + e.message));
      loadPage();
    