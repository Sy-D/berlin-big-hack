let data = null,
        filter = "open";
      const FILTERS = [
        ["open", "Open"],
        ["stuck", "Stuck"],
        ["needs_human", "Needs human"],
        ["waiting_team", "Waiting team"],
        ["waiting_guest", "Waiting guest"],
        ["breached", "SLA breached"],
        ["resolved", "Resolved"],
        ["all", "All"],
      ];
      const fmtMin = (m) =>
        m == null
          ? "–"
          : m < 60
            ? `${Math.round(m)}m`
            : `${Math.floor(m / 60)}h ${Math.round(m % 60)}m`;

      async function load() {
        data = await api("/api/tickets");
        const k = data.kpis;
        $("asof").textContent =
          "as of " + data.now.replace("T", " ").slice(0, 16) + " UTC · refreshes live";
        $("rules").textContent =
          `stuck after ${data.rules.stuck_after_minutes} min idle · first reply target ${data.rules.first_reply_target_minutes} min · SLA by priority: ${Object.entries(
            data.rules.sla_minutes,
          )
            .map(([p, m]) => `${p} ${m} min`)
            .join(", ")}`;
        const tile = (v, label, cls = "") =>
          `<div class="tile ${cls}"><span class="v">${v ?? "–"}</span><span class="k">${label}</span></div>`;
        $("tiles").innerHTML = [
          '<h3 class="tiles-h label">Tickets now</h3>',
          tile(k.open, "open tickets"),
          tile(k.p1_open, "P1 open", k.p1_open ? "alert" : ""),
          tile(k.stuck, "stuck", k.stuck ? "alert" : ""),
          tile(k.breached, "SLA breached", k.breached ? "alert" : ""),
          tile(k.needs_human, "need a human", k.needs_human ? "warn" : ""),
          tile(k.waiting_team, "waiting on a team"),
          tile(k.waiting_guest, "waiting on the guest"),
          tile(k.resolved, "resolved"),
          tile(fmtMin(k.median_first_reply_min), "median first reply"),
          '<h3 class="tiles-h label">Brain quality and cost</h3>',
          tile(
            k.reference_coverage_pct == null ? "–" : k.reference_coverage_pct + "%",
            "decisions with references",
            k.reference_coverage_pct != null && k.reference_coverage_pct < 90 ? "warn" : "",
          ),
          tile(k.flagged_decisions, "flagged decisions", k.flagged_decisions ? "warn" : ""),
          tile(money(k.cost_usd), `model cost (${k.runs} runs)`),
          tile((k.tokens || 0).toLocaleString(), "tokens"),
          tile(k.avg_run_seconds == null ? "–" : k.avg_run_seconds + "s", "avg run time"),
          tile(k.guardrail_trips, "guardrail trips", k.guardrail_trips ? "warn" : ""),
          tile(k.disruptions, "vendor drop-outs", k.disruptions ? "warn" : ""),
          tile(
            k.replies_rewritten,
            "replies corrected by review",
            k.replies_rewritten ? "warn" : "",
          ),
          tile(k.over_budget, "over budget", k.over_budget ? "alert" : ""),
        ].join("");
        $("teams").innerHTML =
          "<b>team</b><b>open</b><b>stuck</b><b>late</b>" +
          (data.by_team
            .map(
              (b) =>
                `<span>${esc(b.team)}</span><span>${b.open}</span><span class="${b.stuck ? "bad" : ""}">${b.stuck}</span><span class="${b.breached ? "bad" : ""}">${b.breached}</span>`,
            )
            .join("") || '<span class="small">No open tickets.</span>');
        renderFilters();
        renderTable();
      }
      function matches(t) {
        if (filter === "all") return true;
        if (filter === "open") return t.state !== "resolved";
        if (filter === "breached") return t.breached;
        return t.state === filter;
      }
      function renderFilters() {
        $("filters").innerHTML = FILTERS.map(([f, label]) => {
          const n = data.tickets.filter((t) =>
            f === "all"
              ? true
              : f === "open"
                ? t.state !== "resolved"
                : f === "breached"
                  ? t.breached
                  : t.state === f,
          ).length;
          return `<button type="button" data-f="${f}" aria-pressed="${f === filter}">${label} ${n}</button>`;
        }).join("");
      }
      $("filters").addEventListener("click", (e) => {
        const b = e.target.closest("button[data-f]");
        if (!b) return;
        filter = b.dataset.f;
        renderFilters();
        renderTable();
      });
      function slaCell(t) {
        if (t.state === "resolved")
          return `<span class="small">resolved in ${fmtMin(t.resolve_min)}</span>`;
        const used = Math.max(0, Math.min(100, (100 * (t.age_min || 0)) / (t.sla_minutes || 1)));
        const color = t.breached ? "var(--red)" : used > 75 ? "var(--amber)" : "var(--green)";
        return `<div class="sla"><span class="track"><i style="width:${used}%;background:${color}"></i></span><span class="small">${t.breached ? `<b class="bad">${fmtMin(-t.sla_left_min)} late</b>` : fmtMin(t.sla_left_min) + " left"} · SLA ${fmtMin(t.sla_minutes)}</span></div>`;
      }
      function actions(t) {
        const b = (a, label, extra = "") =>
          `<button type="button" data-case="${esc(t.id)}" data-a="${a}" ${extra}>${label}</button>`;
        if (t.state === "resolved") return b("reopen", "Reopen");
        const blocked = (t.blocked || []).filter(
          (s) => !String(s.reason || "").startsWith("dedupe"),
        );
        return [
          blocked.length
            ? b("approve", `Approve ${esc(blocked[0].step)}`, `data-step="${esc(blocked[0].step)}"`)
            : "",
          b("wait_guest", "Waiting guest"),
          b("resolve", "Resolve"),
        ].join(" ");
      }
      function budgetCell(t) {
        if (t.budget_eur == null) return '<span class="small">–</span>';
        const used = Math.min(100, (100 * (t.committed_eur || 0)) / (t.budget_eur || 1));
        const color = used > 100 ? "var(--red)" : used > 80 ? "var(--amber)" : "var(--green)";
        return `<div class="sla"><span class="track"><i style="width:${used}%;background:${color}"></i></span><span class="small">${Math.round(t.committed_eur || 0)} / ${Math.round(t.budget_eur)} EUR</span></div>`;
      }
      function jobCell(t, j) {
        const gone = j.status && j.status !== "open";
        const who = j.vendor ? ` → ${esc(j.vendor)}` : "";
        const eta = j.eta ? ` · ${esc(j.eta.slice(11, 16))}` : "";
        const cost = j.est_cost_eur ? ` · ~${Math.round(j.est_cost_eur)} EUR` : "";
        const drop =
          !gone && j.vendor && t.state !== "resolved"
            ? ` <button type="button" class="mini" data-job="${esc(j.job_id)}" data-kind="sick">sick</button><button type="button" class="mini" data-job="${esc(j.job_id)}" data-kind="cancelled">cancelled</button>`
            : "";
        return `<div class="small ${gone ? "gone" : ""}"><span class="tag">${esc(j.team)}</span> ${esc((j.title || "").slice(0, 34))}${j.category ? ` [${esc(j.category)}]` : ""}${who}${eta}${cost}${gone ? ` <b class="bad">${esc(j.status)}</b>` : ""}${j.replaces ? ' <span class="tag">replacement</span>' : ""}${drop}</div>`;
      }
      function renderTable() {
        const rows = data.tickets.filter(matches);
        $("tbl").innerHTML =
          `<thead><tr><th>prio</th><th>ticket</th><th>state</th><th>SLA</th><th>age</th><th>idle</th><th>first reply</th><th>budget</th><th>jobs</th><th>decisions</th><th>latest reason</th><th>actions</th></tr></thead><tbody>` +
          (rows
            .map(
              (t) => `<tr>
              <td><span class="prio ${esc(t.priority)}">${esc(t.priority || "–")}</span></td>
              <td><b>${esc(t.guest || "")}</b> · ${esc(t.unit || "")}<div class="small">${esc(t.case_type || "")} · scope ${esc(t.scope)} · <a href="/?case=${esc(t.id)}">${esc(t.id)}</a>${t.followups ? ` · ${t.followups} follow-up(s)` : ""}</div></td>
              <td><span class="state s-${esc(t.state)}">${esc(t.state.replace("_", " "))}</span></td>
              <td>${slaCell(t)}</td>
              <td class="num">${fmtMin(t.age_min)}</td>
              <td class="num ${t.state === "stuck" ? "bad" : ""}">${fmtMin(t.idle_min)}</td>
              <td class="num">${fmtMin(t.first_reply_min)}</td>
              <td>${budgetCell(t)}</td>
              <td>${t.jobs.map((j) => jobCell(t, j)).join("") || '<span class="small">–</span>'}</td>
              <td class="num">${t.decisions_backed}/${t.decisions} backed${t.flags.length ? `<div class="bad small">${t.flags.length} flagged</div>` : ""}</td>
              <td class="why">${esc(t.last_reason.slice(0, 140))}</td>
              <td class="act">${actions(t)}</td></tr>`,
            )
            .join("") || `<tr><td colspan="12" class="small">No tickets in this view.</td></tr>`) +
          "</tbody>";
      }
      $("tbl").addEventListener("click", async (e) => {
        const d = e.target.closest("button[data-job]");
        if (d) {
          d.disabled = true;
          $("actMsg").textContent =
            `Vendor ${d.dataset.kind}: the brain is looking for an alternative…`;
          try {
            const r = await api(`/api/jobs/${encodeURIComponent(d.dataset.job)}/disruption`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                kind: d.dataset.kind,
                note: "reported on the ticket board",
                by: "ops",
              }),
            });
            $("actMsg").innerHTML =
              `Guest update sent: <i>${esc(r.answer)}</i> <a href="/trace?run=${esc(r.run_id)}">trace</a>`;
          } catch (err) {
            $("actMsg").textContent = "Refused: " + err.message;
          }
          load();
          return;
        }
        const b = e.target.closest("button[data-a]");
        if (!b) return;
        try {
          await api(`/api/cases/${encodeURIComponent(b.dataset.case)}/action`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: b.dataset.a, step: b.dataset.step || null, by: "ops" }),
          });
          $("actMsg").textContent = `${b.dataset.a} done on ${b.dataset.case}.`;
          load();
        } catch (err) {
          $("actMsg").textContent = "Refused: " + err.message;
        }
      });
      async function loadEval() {
        const r = await api("/api/eval/latest");
        const l = r.latest;
        if (!l) {
          $("evalBox").innerHTML = r.running ? "eval running…" : "No eval run yet.";
          return;
        }
        const fams = Object.entries(l.metrics || {})
          .map(
            ([k, v]) =>
              `<span class="tag ${v < 1 ? "badtag" : ""}">${esc(k)} ${Math.round(v * 100)}%</span>`,
          )
          .join(" ");
        const trend = (r.history || []).map((h) => h.score).join(" → ");
        $("evalBox").innerHTML =
          `${r.running ? "<b>running…</b> " : ""}<b class="${l.low ? "bad" : ""}">score ${l.score}</b> (${l.passed}/${l.cases} fully passed, ${l.llm ? "LLM" : "no LLM"}, ${esc((l.at || "").replace("T", " ").slice(0, 16))})${l.phoenix?.published ? " · in Phoenix" : ""}<div>${fams}</div><div>trend: ${esc(trend)}</div>${(
            l.results || []
          )
            .filter((x) => !x.passed)
            .map(
              (x) => `<div><b>${esc(x.id)}</b> ${esc(x.title)}: ${esc(x.failed.join(", "))}</div>`,
            )
            .join("")}`;
      }
      async function quality(path, body, label) {
        $("qMsg").textContent = label + "…";
        try {
          const r = await api(path, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          if (r.scanned != null)
            $("qMsg").innerHTML =
              `Janitor (${esc(r.method)}): ${r.dry_run ? "would prune" : "pruned"} ${r.pruned.length} of ${r.scanned}; kept ${r.kept.length}.${r.pruned
                .slice(0, 6)
                .map((x) => `<div>${esc(x.label)} ${esc(x.id)}: ${esc(x.decision)}</div>`)
                .join("")}`;
          else if (r.compacted != null)
            $("qMsg").textContent = `Compacted ${r.compacted} thread(s).`;
          else $("qMsg").textContent = "Eval started; this takes a few minutes with the LLM.";
        } catch (err) {
          $("qMsg").textContent = "Refused: " + err.message;
        }
        loadEval();
      }
      $("evalRun").addEventListener("click", () => quality("/api/eval/run", {}, "Starting eval"));
      $("janDry").addEventListener("click", () =>
        quality("/api/graph/janitor", { dry_run: true }, "Janitor scanning"),
      );
      $("janRun").addEventListener("click", () =>
        quality("/api/graph/janitor", { dry_run: false }, "Janitor pruning"),
      );
      $("compact").addEventListener("click", () =>
        quality("/api/memory/compact", {}, "Compacting"),
      );
      $("nav").innerHTML = nav("/tickets");
      load();
      loadEval();
      setInterval(loadEval, 20000);
      setInterval(load, 15000);
      new EventSource("/api/stream?after=999999999999").addEventListener("brain", (m) => {
        const ev = JSON.parse(m.data);
        if (
          [
            "run.completed",
            "case.resolved",
            "case.reopened",
            "human.approved",
            "case.waiting",
            "job.disrupted",
            "budget.set",
            "janitor.completed",
          ].includes(ev.type)
        )
          load();
      });
    