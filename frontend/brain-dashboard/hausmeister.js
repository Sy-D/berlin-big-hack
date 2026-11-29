const STATUSES = ["open", "acknowledged", "in_progress", "waiting", "blocked", "done", "cancelled"];
      let people = [],
        tickets = [],
        transitions = {},
        hm = null,
        cur = null;
      const safeUrl = (u) => (/^https?:\/\//.test(u || "") ? u : "");

      async function load() {
        const include = $("showClosed").checked ? "all" : "active";
        [people, tickets] = await Promise.all([
          api("/api/hausmeister"),
          api(`/api/hausmeister/tickets?include=${include}`),
        ]);
        if (!hm && people.length) hm = people[0].id;
        renderPeople();
        renderBoard();
        if (cur) showTicket(cur);
      }

      function renderPeople() {
        $("people").innerHTML = people
          .map(
            (h) => `<button type="button" class="hm ${h.id === hm ? "cur" : ""}" data-hm="${esc(h.id)}">
              <b>${esc(h.name)}</b> <span class="small">${esc(h.area)}</span><br />
              <span class="small">${h.buildings.map((b) => esc(b.name)).join(", ")}</span><br />
              <span class="pill">${h.open} open</span> ${h.blocked ? `<span class="pill P1">${h.blocked} blocked</span>` : ""}
            </button>`,
          )
          .join("");
        document.querySelectorAll("[data-hm]").forEach((b) =>
          b.addEventListener("click", () => {
            hm = b.dataset.hm;
            renderPeople();
            renderBoard();
          }),
        );
      }

      function renderBoard() {
        const mine = tickets.filter((t) => t.hausmeister_id === hm);
        const who = people.find((h) => h.id === hm);
        $("boardTitle").textContent = `Tickets of ${who ? who.name : "…"} (${mine.length})`;
        $("board").innerHTML = STATUSES.map((s) => {
          const list = mine.filter((t) => t.status === s);
          return `<div class="col"><h3>${s.replace("_", " ")} · ${list.length}</h3>${list
            .map(
              (t) => `<button type="button" class="tk ${esc(t.status)} ${t.id === cur ? "cur" : ""}" data-t="${esc(t.id)}">
                <span class="pill ${esc(t.priority)}">${esc(t.priority)}</span> ${esc(t.title)}<br />
                <span class="small">${esc(t.unit_id || t.building_id)} · ${t.changes} changes${t.removed ? " · removed" : ""}${t.archived ? " · archived" : ""}</span>
              </button>`,
            )
            .join("")}</div>`;
        }).join("");
        document.querySelectorAll("[data-t]").forEach((b) => b.addEventListener("click", () => showTicket(b.dataset.t)));
      }

      function evidenceHtml(list) {
        if (!list || !list.length) return "";
        return `<div class="small">evidence: ${list
          .map((e) => {
            const url = e.kind === "web" ? safeUrl(e.ref) : "";
            const ref = url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(e.ref)}</a>` : esc(e.ref);
            return `[${esc(e.kind)}] ${ref}${e.quote ? ` “${esc(e.quote)}”` : ""}`;
          })
          .join("; ")}</div>`;
      }

      async function showTicket(id) {
        cur = id;
        renderBoard();
        const t = await api(`/api/hausmeister/tickets/${encodeURIComponent(id)}`);
        const alt = t.alternatives;
        const next = transitions[t.status] || [];
        const locked = t.archived;
        $("detail").innerHTML = `
          <h2>${esc(t.title)}</h2>
          <div class="small">${esc(t.id)} · ${esc(t.status)} · <span class="pill ${esc(t.priority)}">${esc(t.priority)}</span> · ${esc(t.category)}
            ${t.case_id ? ` · case ${esc(t.case_id)}` : ""}</div>
          ${t.note ? `<p>${esc(t.note)}</p>` : ""}
          ${t.jobs.length ? `<div class="small">jobs: ${t.jobs.map((j) => `${esc(j.title || j.job_id)} → ${esc(j.vendor || j.team)}${j.eta ? " (" + esc(j.eta) + ")" : ""}`).join("; ")}</div>` : ""}
          ${
            alt
              ? `<h2 style="margin-top:10px">Alternatives near ${esc(alt.area)}</h2>
            <div class="warn">${esc(alt.trust)}</div>
            <ol class="alt small">${(alt.results || [])
              .map((r) => {
                const u = safeUrl(r.url);
                return `<li>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow">${esc(r.title)}</a>` : esc(r.title)} <span class="mut">${esc(r.site)}</span><br />${esc(r.snippet)}</li>`;
              })
              .join("")}</ol>
            <div class="small">trigger: ${esc(alt.trigger)} · ${esc(alt.at)}</div>`
              : ""
          }
          ${
            locked
              ? `<p class="small">Archived: read only.</p>`
              : `<h2 style="margin-top:10px">Change</h2>
            <label for="by">Who</label><input id="by" maxlength="40" value="${esc((people.find((h) => h.id === t.hausmeister_id) || {}).name || "verwaltung")}" />
            <label for="reason">Argument (why)</label><input id="reason" maxlength="500" placeholder="Checked on site: boiler shows F.28" />
            <label for="evid">Evidence (one per line: kind|ref|quote; kind is note, photo, inspection, job, event, web or case)</label>
            <textarea id="evid" placeholder="inspection|boiler room|F.28 on the display"></textarea>
            <label for="chain">Reasoning chain (one step per line)</label>
            <textarea id="chain" placeholder="Display shows F.28&#10;F.28 is an ignition fault&#10;Needs the gas technician"></textarea>
            <div class="row">
              <select id="to" style="width:auto">${next.map((s) => `<option>${esc(s)}</option>`).join("")}</select>
              <button type="button" class="act" data-do="status">Set status</button>
              <select id="re" style="width:auto">${people.filter((h) => h.id !== t.hausmeister_id).map((h) => `<option value="${esc(h.id)}">${esc(h.name)}</option>`).join("")}</select>
              <button type="button" class="act sec" data-do="reassign">Reassign</button>
            </div>
            <div class="row">
              <select id="prio" style="width:auto"><option value="">priority</option>${["P1", "P2", "P3", "P4"].map((p) => `<option>${p}</option>`).join("")}</select>
              <input id="note" placeholder="note" maxlength="500" style="flex:1;width:auto" />
              <button type="button" class="act sec" data-do="update">Update</button>
            </div>
            <div class="row">
              <button type="button" class="act sec" data-do="alternatives">Search alternatives</button>
              <button type="button" class="act sec" data-do="remove" ${t.removed ? "disabled" : ""}>Remove</button>
              <button type="button" class="act sec" data-do="archive">Archive</button>
            </div>
            <div class="small" id="msg"></div>`
          }
          <h2 style="margin-top:12px">Trace</h2>
          <ol class="hist">${t.history
            .slice()
            .reverse()
            .map(
              (h) => `<li><b>${esc(h.type)}</b> <span class="small">${esc(h.at.slice(11, 19))} · ${esc(h.actor)}</span><br />${esc(h.summary)}
                ${h.reason ? `<div class="small">argument: ${esc(h.reason)}</div>` : ""}
                ${evidenceHtml(h.evidence)}
                ${h.reasoning.length ? `<ol class="chain small">${h.reasoning.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}</li>`,
            )
            .join("")}</ol>`;
        document.querySelectorAll("[data-do]").forEach((b) => b.addEventListener("click", () => act(t, b.dataset.do)));
      }

      function trace() {
        const evidence = $("evid")
          .value.split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 10)
          .map((l) => {
            const [kind, ref = "", quote = ""] = l.split("|").map((x) => x.trim());
            return { kind, ref, quote };
          });
        const reasoning = $("chain")
          .value.split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 8);
        return { by: $("by").value.trim(), reason: $("reason").value.trim(), evidence, reasoning };
      }

      async function act(t, what) {
        const body = trace();
        if (what === "status") body.to = $("to").value;
        if (what === "reassign") body.to = $("re").value;
        if (what === "update") {
          if ($("prio").value) body.priority = $("prio").value;
          if ($("note").value.trim()) body.note = $("note").value.trim();
        }
        try {
          await api(`/api/hausmeister/tickets/${encodeURIComponent(t.id)}/${what}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          });
          await load();
        } catch (e) {
          $("msg").textContent = String(e.message || e).slice(0, 300);
        }
      }

      $("nav").innerHTML = nav("/hausmeister");
      $("showClosed").addEventListener("change", load);
      api("/api/hausmeister/statuses").then((s) => {
        transitions = s.transitions;
        load();
      });
      let pending = null;
      new EventSource("/api/stream?after=999999999999").addEventListener("brain", (m) => {
        const ev = JSON.parse(m.data);
        if (!String(ev.type || "").startsWith("hm.ticket.")) return;
        clearTimeout(pending);
        pending = setTimeout(load, 300);
      });
    