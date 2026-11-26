/* TW2 War Commander Planner UI v1.1
 * ========================================================================
 * Dockable dashboard panel for the War Commander planning engine.
 * Mirrors the existing TW2 Intel panel style: fixed position, drag handle,
 * close button, persisted position. Planning / review only — no game commands.
 * Waits for the War Commander Plan engine (window.tw2WarCommanderPlan)
 * before initializing, so it works regardless of document-start script order.
 * ======================================================================== */

(() => {
  'use strict';

  if (window.tw2WarCommanderPlanUI?.version === '1.1')
    return;

  const waitForEngine = new Promise(resolve => {
    let attempts = 0;
    function check() {
      attempts++;
      if (window.tw2WarCommanderPlan) {
        resolve(window.tw2WarCommanderPlan);
        return;
      }
      if (attempts < 200) setTimeout(check, 100);
    }
    check();
  });

  waitForEngine.then(Plan => {
    if (!Plan) {
      console.warn('[TW2 War Commander Planner UI] Planner engine not loaded.');
      return;
    }

    const PANEL_ID = 'tw2-wc-planner-panel';
    const OPEN_ID = 'tw2-wc-planner-open';

    const ROLES = ['offensive', 'defensive', 'wallbreaker', 'noble', 'unassigned'];
    const ROLE_LABEL = {
      offensive: '⚔ Offensive',
      defensive: '🛡 Defensive',
      wallbreaker: '💥 Wall-breaker',
      noble: '👑 Noble',
      unassigned: '⚪ Unassigned'
    };

    let panel = null;
    let body = null;
    let tab = 'overview';
    let selectedTargetId = null;

    /* ── DOM helpers ──────────────────────────────────────────────── */

    function esc(t) {
      return String(t ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function el(tag, html) {
      const x = document.createElement(tag);
      if (html !== undefined) x.innerHTML = html;
      return x;
    }

    function btn(label, css, onclick) {
      const b = el('button', label);
      b.type = 'button';
      b.style.cssText = css;
      if (onclick) b.onclick = onclick;
      return b;
    }

    // Make any opener button draggable so the user can place it anywhere.
    function makeDraggable(el) {
      let dragging = false, pid = 0, ox = 0, oy = 0;
      el.style.cursor = 'move';
      el.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        const r = el.getBoundingClientRect();
        el.style.left = r.left + 'px'; el.style.top = r.top + 'px'; el.style.right = 'auto';
        dragging = true; pid = e.pointerId; ox = e.clientX - r.left; oy = e.clientY - r.top;
        try { el.setPointerCapture(pid); } catch (_) {}
      }, true);
      document.addEventListener('pointermove', e => {
        if (!dragging || e.pointerId !== pid) return;
        const r = el.getBoundingClientRect();
        let l = Math.max(0, e.clientX - ox); let t = Math.max(0, e.clientY - oy);
        l = Math.min(l, window.innerWidth - r.width); t = Math.min(t, window.innerHeight - r.height);
        el.style.left = l + 'px'; el.style.top = t + 'px'; el.style.right = 'auto';
        e.preventDefault();
      }, { capture: true, passive: false });
      document.addEventListener('pointerup', e => {
        if (!dragging || e.pointerId !== pid) return;
        dragging = false; pid = 0;
        try { el.releasePointerCapture(pid); } catch (_) {}
      }, true);
    }

    /* ── Panel lifecycle ──────────────────────────────────────────── */

    function ensurePanel() {
      let p = document.getElementById(PANEL_ID);
      if (p) { panel = p; body = p.querySelector('.wc-body'); return p; }

      p = el('section');
      p.id = PANEL_ID;
      p.setAttribute('role', 'dialog');
      p.style.cssText =
        'position:fixed; top:70px; right:15px; width:430px; maxHeight:86vh; overflowY:auto; ' +
        'zIndex:2147483647; background:rgba(15,15,15,.97); color:#eee; ' +
        'border:1px solid #777; borderRadius:8px; padding:0; ' +
        'font:12px Arial,sans-serif; boxShadow:0 5px 25px rgba(0,0,0,.65); display:none; flexDirection:column;';

      const header = el('div');
      header.style.cssText =
        'display:flex; justify-content:space-between; align-items:center; cursor:move; ' +
        'touch-action:none; user-select:none; padding:10px 12px; borderBottom:1px solid #444;';
      header.innerHTML =
        '<b style="font-size:15px">⚔ War Commander Planner</b>' +
        '<button id="tw2-wc-planner-close" type="button" style="width:26px;height:26px;padding:0;border:1px solid #777;borderRadius:4px;background:#3b2323;color:#fff;font-size:18px;font-weight:bold;line-height:22px;cursor:pointer">×</button>';

      const tabs = el('div');
      tabs.style.cssText =
        'display:flex; gap:2px; borderBottom:1px solid #444; padding:0 12px; overflowX:auto;';
      const tabLabels = [
        ['overview', 'Overview'],
        ['classification', 'Villages'],
        ['recruitment', 'Recruitment'],
        ['attack', 'Attack Planner'],
        ['postconquest', 'Post-Conquest'],
        ['review', 'Review / Approve'],
        ['settings', 'Settings'],
      ];
      for (const [key, label] of tabLabels) {
        const b = el('button', label);
        b.type = 'button';
        b.style.cssText =
          'flex:0 0 auto; padding:6px 10px; border:none; borderBottom:2px solid transparent; ' +
          'background:transparent; color:#aaa; cursor:pointer; font:11px Arial;';
        b.onclick = () => { tab = key; render(); };
        tabs.appendChild(b);
      }

      body = el('div');
      body.className = 'wc-body';
      body.style.cssText = 'padding:10px 12px; overflow:auto; minHeight:200px;';

      const footer = el('div');
      footer.style.cssText =
        'padding:8px 12px; borderTop:1px solid #444; font-size:10px; opacity:.5; text-align:center;';
      footer.textContent = 'TW2 War Commander Planner v1.1 — planning only, no game commands';

      p.appendChild(header);
      p.appendChild(tabs);
      p.appendChild(body);
      p.appendChild(footer);

      header.querySelector('#tw2-wc-planner-close').onclick = () => { p.style.display = 'none'; };

      document.body.appendChild(p);
      panel = p;
      return p;
    }

    function ensureOpener() {
      let b = document.getElementById(OPEN_ID);
      if (b) return b;
      b = btn('⚔ War Commander Planner',
        'position:fixed; right:12px; bottom:120px; z-index:2147483646; padding:10px 14px; background:#173d64; color:white; font:12px Arial; borderRadius:6px; border:1px solid #5a8fbf; cursor:pointer;',
        () => {
          const p = ensurePanel();
          const show = p.style.display !== 'block';
          p.style.display = show ? 'block' : 'none';
          if (show) render();
        });
      b.id = OPEN_ID;
      makeDraggable(b);
      document.body.appendChild(b);
      return b;
    }

    /* ── Format helpers ───────────────────────────────────────────── */

    function fmtSec(seconds) {
      seconds = Math.max(0, Math.floor(Number(seconds) || 0));
      const h = Math.floor(seconds / 3600);
      const m = Math.floor((seconds % 3600) / 60);
      const s = seconds % 60;
      return (h > 0 ? String(h).padStart(2, '0') + ':' : '') +
        String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }

    function troopLabel(k) {
      const map = {
        spear: 'Spear', sword: 'Sword', axe: 'Axe', archer: 'Archer',
        lightcavalry: 'Light Cav', mountedarcher: 'Mounted Archer', heavycavalry: 'Heavy Cav',
        ram: 'Ram', catapult: 'Catapult', trebuchet: 'Trebuchet', noble: 'Noble',
        spy: 'Spy', paladin: 'Paladin', escort: 'Escort'
      };
      return map[k] || k;
    }

    function roleChip(role) {
      const c = {
        offensive: '#67e480', defensive: '#ffcf66', wallbreaker: '#ff963f',
        noble: '#ff5555', unassigned: '#888'
      }[role] || '#888';
      return `<span style="display:inline-block;padding:1px 6px;borderRadius:3px;background:${c};color:#000;font-size:10px;font-weight:bold">${esc(ROLE_LABEL[role] || role)}</span>`;
    }

    /* ── View: Overview ─────────────────────────────────────────── */

    function renderOverview() {
      const sum = Plan.summary();
      const villages = Plan.getVillages();
      let totalProvisions = 0;
      let totalCapacity = 0;
      for (const v of villages) {
        totalProvisions += v.provisions || 0;
        totalCapacity += v.capacity || 0;
      }

      let html = `<div style="margin-bottom:10px">
        <b>Villages tracked:</b> ${sum.villages} <span style="opacity:.7">(${sum.sampleMode ? 'sample data' : 'observed'})</span><br>
        <b>Total provisions:</b> ${totalProvisions.toLocaleString()} / ${totalCapacity.toLocaleString()} capacity<br>
        <b>Attack plans:</b> ${sum.plans} &nbsp; <b>Post-conquest plans:</b> ${sum.postConquest.length}<br>
      </div>`;

      html += '<div style="margin-bottom:10px"><b>Classification counts</b></div>';
      for (const role of ROLES) {
        const count = sum.classifications[role] || 0;
        html += `<div style="margin:3px 0">${roleChip(role)} <b>${count}</b></div>`;
      }

      html += `<div style="margin-top:10px">${btn('Load sample data (test)',
        'padding:5px 10px; font-size:11px; cursor:pointer; background:#273b48; color:white; border:1px solid #5a8fbf; borderRadius:4px;',
        () => { Plan.loadSampleData(); render(); })}</div>`;

      if (!sum.sampleMode && sum.villages === 0) {
        html += `<div style="margin-top:10px;opacity:.7">No villages observed yet. Open the TW2 overview/village screens so the collectors can capture village data, or load sample data to test.</div>`;
      }

      body.innerHTML = html;
    }

    /* ── View: Classification ───────────────────────────────────── */

    function renderClassification() {
      const villages = Plan.getVillages();
      if (!villages.length) {
        body.innerHTML = '<div style="opacity:.7">No village data available.</div>';
        return;
      }

      const ordered = [...villages].sort((a, b) => {
        if (Plan.settings.organizeByProvince) {
          const pa = (a.province || '').localeCompare(b.province || '');
          if (pa !== 0) return pa;
        }
        return (a.name || '').localeCompare(b.name || '');
      });

      let html = '<b>Village roles</b><p style="font-size:11px;opacity:.7;margin:4px 0 8px">Select a role for each village. Offensive villages train attack troops; defensive villages train defence; wall-breakers focus on rams; noble villages train nobles + escort.</p>';

      html += '<table style="width:100%;borderCollapse:collapse;fontSize:11px"><thead><tr style="borderBottom:1px solid #444"><th style="textAlign:left;padding:4px">Village</th><th style="textAlign:left;padding:4px">Province</th><th style="textAlign:left;padding:4px">Role</th><th style="textAlign:right;padding:4px">Troops</th></tr></thead><tbody>';

      for (const v of ordered) {
        const role = Plan.state.classifications.get(v.id) || 'unassigned';
        const totalTroops = Object.values(v.troops).reduce((a, b) => a + b, 0);
        const coords = (v.x != null && v.y != null) ? `(${v.x}|${v.y})` : '';

        html += `<tr style="borderBottom:1px solid #222"><td style="padding:4px">${esc(v.name)} ${coords}</td>` +
          `<td style="padding:4px">${esc(v.province || '—')}</td>` +
          `<td style="padding:4px">${ROLES.map(r => `<button data-id="${esc(v.id)}" data-role="${esc(r)}" style="padding:1px 5px;margin:1px;border:1px solid ${r === role ? '#67e480' : '#444'};borderRadius:3px;background:${r === role ? '#67e480' : '#1a1a1a'};color:${r === role ? '#000' : '#aaa'};cursor:pointer;fontSize:10px">${esc(ROLE_LABEL[r] || r)}</button>`).join(' ')}</td>` +
          `<td style="padding:4px;textAlign:right">${totalTroops.toLocaleString()}</td></tr>`;
      }
      html += '</tbody></table>';

      html += `<div style="margin-top:8px">${btn('Auto-classify all',
        'padding:5px 10px; font-size:11px; cursor:pointer; background:#273b48; color:white; border:1px solid #5a8fbf; borderRadius:4px;',
        () => { Plan.classifyAll(); render(); })}</div>`;

      body.innerHTML = html;

      for (const b of body.querySelectorAll('button[data-id]')) {
        b.onclick = (e) => {
          const id = b.getAttribute('data-id');
          const role = b.getAttribute('data-role');
          Plan.state.classifications.set(id, role);
          Plan.calculateRecruitmentTargets();
          Plan.savePlan();
          render();
        };
      }
    }

    /* ── View: Recruitment ──────────────────────────────────────── */

    function renderRecruitment() {
      const entries = Plan.getRecruitmentTargets();
      const villages = Plan.getVillages();
      const byId = new Map(villages.map(v => [v.id, v]));

      if (!entries.length) {
        body.innerHTML = '<div style="opacity:.7">No recruitment targets calculated. Classify villages first.</div>';
        return;
      }

      let html = '<b>Recruitment targets by village</b><p style="font-size:11px;opacity:.7;margin:4px 0 8px">Targets are based on available provisions and carrying capacity. Adjust settings to change targets.</p>';

      html += '<table style="width:100%;borderCollapse:collapse;fontSize:11px"><thead><tr style="borderBottom:1px solid #444"><th style="textAlign:left;padding:4px">Village</th><th style="textAlign:left;padding:4px">Role</th><th style="textAlign:left;padding:4px">Target troops</th><th style="textAlign:right;padding:4px">Provisions</th></tr></thead><tbody>';

      for (const [id, targets] of entries) {
        const v = byId.get(id);
        if (!v) continue;
        const role = Plan.state.classifications.get(id) || 'unassigned';
        const parts = [];
        for (const [t, n] of Object.entries(targets)) parts.push(`${esc(troopLabel(t))}: ${n.toLocaleString()}`);
        const current = Object.values(v.troops).reduce((a, b) => a + b, 0);
        html += `<tr style="borderBottom:1px solid #222"><td style="padding:4px">${esc(v.name || 'Village '+id)}</td>` +
          `<td style="padding:4px">${roleChip(role)}</td>` +
          `<td style="padding:4px">${parts.length ? parts.join(', ') : '—'}</td>` +
          `<td style="padding:4px;textAlign:right">${(v.provisions || 0).toLocaleString()}</td></tr>`;
      }
      html += '</tbody></table>';

      body.innerHTML = html;
    }

    /* ── View: Attack planner ───────────────────────────────────── */

    function renderAttack() {
      const villages = Plan.getVillages();
      if (!villages.length) {
        body.innerHTML = '<div style="opacity:.7">No village data available.</div>';
        return;
      }

      let html = '<b>Plan an attack</b><p style="font-size:11px;opacity:.7;margin:4px 0 8px">Select a target village. The planner will choose attacking villages, build a wall-breaker (ram) wave, a full offensive wave, and noble attacks with 1-second spaced arrivals.</p>';

      html += '<div style="margin:6px 0"><b>Target:</b> ';
      html += '<select id="wc-target-select" style="padding:4px;marginLeft:6px;fontSize:11px">';
      html += '<option value="">— select village —</option>';
      for (const v of villages) {
        const sel = v.id === selectedTargetId ? 'selected' : '';
        html += `<option value="${esc(v.id)}" ${sel}>${esc(v.name || 'Village '+v.id)} (${v.x != null && v.y != null ? v.x+'|'+v.y : '?'})</option>`;
      }
      html += '</select>';

      const trebuchetMode = Plan.settings.trebuchetMode;
      html += ` &nbsp; <label style="fontSize:11px;opacity:.8"><input type="checkbox" id="wc-trebuchet-mode" ${trebuchetMode ? 'checked' : ''}> Calculate at trebuchet speed</label>`;
      html += '</div>';

      const attackBtnDisabled = !selectedTargetId;
      html += `<div style="margin:6px 0">${btn('Plan attack',
        'padding:5px 12px; font-size:11px; cursor:' + (attackBtnDisabled ? 'default' : 'pointer') + '; background:' + (attackBtnDisabled ? '#444' : '#273b48') + '; color:white; border:1px solid #5a8fbf; borderRadius:4px;' + (attackBtnDisabled ? ' opacity:.5;pointerEvents:none' : ''),
        () => {
          if (!selectedTargetId) return;
          const target = Plan.state.villages.get(selectedTargetId);
          if (!target) return;
          Plan.planAttack(target, { trebuchetMode: document.getElementById('wc-trebuchet-mode').checked });
          Plan.savePlan();
          render();
        })}</div>`;

      const plans = Plan.getPlans();
      const targetPlans = plans.filter(p => p.target.id === selectedTargetId);
      const latest = targetPlans.length ? targetPlans[targetPlans.length - 1] : null;

      if (latest) {
        html += `<div style="marginTop:12px"><b>Latest plan for ${esc(latest.target.name || latest.target.id)}</b>`;
        html += `<div style="fontSize:11px;opacity:.7">Waves: ${latest.waves.length} &nbsp; Nobles: ${latest.nobles.length} &nbsp; ${latest.trebuchetMode ? '(trebuchet speed mode)' : ''}</div>`;
        for (const note of latest.notes) html += `<div style="color:#ffcf66;fontSize:11px">⚠ ${esc(note)}</div>`;

        for (const wave of latest.waves) {
          html += `<div style="marginTop:8px;padding:6px;background:#1a1a1a;border:1px solid #333;borderRadius:4px"><b style="color:#ffd166">${esc(wave.name)}</b> (${wave.attacks.length} attack${wave.attacks.length !== 1 ? 's' : ''})`;
          for (const atk of wave.attacks) {
            const v = atk.village;
            const troops = Object.entries(atk.troops).map(([t, n]) => `${esc(troopLabel(t))}: ${n.toLocaleString()}`).join(', ');
            const travel = atk.travelMinutes != null ? fmtSec(atk.travelMinutes * 60) : '?';
            html += `<div style="fontSize:11px;marginTop:3px">From ${esc(v.name || 'Village '+v.id)} — ${troops} — travel ~${travel}</div>`;
          }
          html += '</div>';
        }

        if (latest.nobles.length) {
          html += `<div style="marginTop:8px"><b>Noble arrivals (1s spaced)</b>`;
          for (const n of latest.nobles) {
            html += `<div style="fontSize:11px;marginTop:2px">Noble ${n.index}: ${esc(n.village.name || 'Village '+n.village.id)} — escort ${n.troops.escort} — depart ${n.departureTime} → arrive ${n.arrivalTime}</div>`;
          }
          html += '</div>';
        }
        html += '</div>';
      }

      body.innerHTML = html;

      document.getElementById('wc-target-select').onchange = (e) => {
        selectedTargetId = e.target.value || null;
        render();
      };
      document.getElementById('wc-trebuchet-mode').onchange = (e) => {
        Plan.updateSettings({ trebuchetMode: e.target.checked });
        render();
      };
    }

    /* ── View: Post-conquest ────────────────────────────────────── */

    function renderPostConquest() {
      const plans = Plan.getPostConquest();
      let html = '<b>Post-conquest management</b><p style="font-size:11px;opacity:.7;margin:4px 0 8px">After conquering a village, send an initial defensive reinforcement and reclassify based on army needs.</p>';

      const villages = Plan.getVillages();
      html += '<div style="margin:6px 0"><b>Reinforce village:</b> <select id="wc-pc-village" style="padding:4px;marginLeft:6px;fontSize:11px"><option value="">— select village —</option>';
      for (const v of villages) html += `<option value="${esc(v.id)}">${esc(v.name || 'Village '+v.id)} (${v.x != null && v.y != null ? v.x+'|'+v.y : '?'})</option>`;
      html += '</select> ';
      html += btn('Plan reinforcement', 'padding:4px 10px;fontSize:11px;cursor:pointer;background:#273b48;color:white;border:1px solid #5a8fbf;borderRadius:4px', () => {
        const id = document.getElementById('wc-pc-village').value;
        if (!id) return;
        Plan.planPostConquest(id);
        Plan.savePlan();
        render();
      });
      html += '</div>';

      if (!plans.length) {
        html += '<div style="opacity:.7">No post-conquest plans yet.</div>';
      } else {
        html += '<table style="width:100%;borderCollapse:collapse;fontSize:11px;marginTop:8px"><thead><tr style="borderBottom:1px solid #444"><th style="textAlign:left;padding:4px">Village</th><th style="textAlign:left;padding:4px">Reinforcement</th><th style="textAlign:left;padding:4px">Suggested role</th></tr></thead><tbody>';
        for (const p of plans) {
          html += `<tr style="borderBottom:1px solid #222"><td style="padding:4px">${esc(p.village.name || 'Village '+p.village.id)}</td>` +
            `<td style="padding:4px">${p.initialReinforcement.toLocaleString()} defensive troops</td>` +
            `<td style="padding:4px">${roleChip(p.suggestedRole)}</td></tr>`;
        }
        html += '</tbody></table>';
      }

      body.innerHTML = html;
    }

    /* ── View: Review / Approve ─────────────────────────────────── */

    function renderReview() {
      const plans = Plan.getPlans();
      const pc = Plan.getPostConquest();

      let html = '<b>Review &amp; approval</b><p style="font-size:11px;opacity:.7;margin:4px 0 8px">Review all planned operations below. This is a planning view only — no game commands are sent from this screen.</p>';

      if (!plans.length && !pc.length) {
        html += '<div style="opacity:.7">No plans to review.</div>';
      } else {
        for (const plan of plans) {
          html += `<div style="marginBottom:10px;padding:8px;background:#1a1a1a;border:1px solid #333;borderRadius:4px"><div style="display:flex;justifyContent:spaceBetween"><b>Attack: ${esc(plan.target.name || 'Target')}</b><span style="fontSize:10px;opacity:.6">${plan.waves.length} waves, ${plan.nobles.length} nobles</span></div>`;
          for (const n of plan.nobles) {
            html += `<div style="fontSize:11px;marginTop:2px">Noble ${n.index}: ${esc(n.village.name || 'Village '+n.village.id)} depart ${n.departureTime} arrive ${n.arrivalTime}</div>`;
          }
          html += `<div style="marginTop:6px">${btn('Remove plan', 'padding:3px 8px;fontSize:10px;cursor:pointer;background:#442222;color:#ffaaaa;border:1px solid #664444;borderRadius:3px', () => {
            Plan.state.plans = Plan.state.plans.filter(p => p.id !== plan.id);
            Plan.savePlan();
            render();
          })}</div></div>`;
        }
        for (const p of pc) {
          html += `<div style="marginBottom:10px;padding:8px;background:#1a1a1a;border:1px solid #333;borderRadius:4px"><b>Post-conquest: ${esc(p.village.name || 'Village '+p.village.id)}</b><div style="fontSize:11px">Reinforce with ${p.initialReinforcement.toLocaleString()} troops → role: ${roleChip(p.suggestedRole)}</div></div>`;
        }
      }

      body.innerHTML = html;
    }

    /* ── View: Settings ─────────────────────────────────────────── */

    function renderSettings() {
      const s = Plan.settings;

      let html = '<b>Settings</b><p style="font-size:11px;opacity:.7;margin:4px 0 8px">Adjust planning parameters. Recruitment targets recalculate automatically.</p>';

      const rows = [
        ['wallBreakerRamTarget', 'Wall-breaker ram target', 'rams', s.wallBreakerRamTarget],
        ['nobleEscortPerAttack', 'Escort troops per noble', 'troops', s.nobleEscortPerAttack],
        ['noblesPerTarget', 'Noble attacks per target', 'nobles', s.noblesPerTarget],
        ['nobleSpacingSeconds', 'Noble arrival spacing', 'seconds', s.nobleSpacingSeconds],
        ['initialDefensiveReinforcement', 'Initial defensive reinforcement', 'troops', s.initialDefensiveReinforcement],
        ['firstNobleBufferMinutes', 'First noble buffer', 'minutes', s.firstNobleBufferMinutes],
        ['maxAttackVillages', 'Max attacking villages', 'villages', s.maxAttackVillages],
        ['minTroopsForAttack', 'Min troops to attack', 'troops', s.minTroopsForAttack]
      ];

      html += '<table style="width:100%;borderCollapse:collapse;fontSize:11px"><tbody>';
      for (const [key, label, unit, val] of rows) {
        html += `<tr style="borderBottom:1px solid #222"><td style="padding:6px">${esc(label)}</td>` +
          `<td style="padding:6px;textAlign:right"><input id="wc-set-${esc(key)}" type="number" value="${val}" style="width:70px;padding:2px;fontSize:11px"> <span style="opacity:.6">${esc(unit)}</span></td></tr>`;
      }
      html += '</tbody></table>';
      html += `<div style="marginTop:10px">${btn('Save settings',
        'padding:5px 12px; font-size:11px; cursor:pointer; background:#273b48; color:white; border:1px solid #5a8fbf; borderRadius:4px;',
        () => {
          const patch = {};
          for (const [key] of rows) {
            const el = document.getElementById('wc-set-' + key);
            if (el) patch[key] = Number(el.value) || 0;
          }
          Plan.updateSettings(patch);
          render();
        })}</div>`;
      html += `<div style="marginTop:6px">${btn('Organize by province: ' + (s.organizeByProvince ? 'ON' : 'OFF'),
        'padding:5px 12px; font-size:11px; cursor:pointer; background:#333; color:white; border:1px solid #555; borderRadius:4px;',
        () => { Plan.updateSettings({ organizeByProvince: !s.organizeByProvince }); render(); })}</div>`;
      html += `<div style="marginTop:6px">${btn('Trebuchet speed mode: ' + (s.trebuchetMode ? 'ON' : 'OFF'),
        'padding:5px 12px; font-size:11px; cursor:pointer; background:#333; color:white; border:1px solid #555; borderRadius:4px;',
        () => { Plan.updateSettings({ trebuchetMode: !s.trebuchetMode }); render(); })}</div>`;

      body.innerHTML = html;
    }

    /* ── Main render ────────────────────────────────────────────── */

    function render() {
      if (!panel || panel.style.display === 'none') return;
      if (tab === 'overview') renderOverview();
      else if (tab === 'classification') renderClassification();
      else if (tab === 'recruitment') renderRecruitment();
      else if (tab === 'attack') renderAttack();
      else if (tab === 'postconquest') renderPostConquest();
      else if (tab === 'review') renderReview();
      else if (tab === 'settings') renderSettings();
    }

    /* ── Boot ───────────────────────────────────────────────────── */

    ensureOpener();
    setInterval(() => { if (panel && panel.style.display === 'block') render(); }, 1000);

    window.tw2WarCommanderPlanUI = {
      version: '1.1',
      render,
      open: () => { const p = ensurePanel(); p.style.display = 'block'; render(); },
      close: () => { const p = document.getElementById(PANEL_ID); if (p) p.style.display = 'none'; },
    };

    console.log('[TW2 War Commander Planner UI v1.1 loaded]');
  });
})();
