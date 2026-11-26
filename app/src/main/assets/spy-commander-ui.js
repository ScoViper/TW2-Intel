/* TW2 Spy Commander UI v1.1
 * ========================================================================
 * Dockable dashboard for the Spy Commander. Select a target player, enable
 * continuous spying, and review active missions and history.
 * Waits for the Spy Commander engine (window.tw2SpyCommander) before
 * initializing, so it works regardless of document-start script order.
 * ======================================================================== */

(() => {
  'use strict';

  if (window.tw2SpyCommanderUI?.version === '1.1')
    return;

  const waitForEngine = new Promise(resolve => {
    let attempts = 0;
    function check() {
      attempts++;
      if (window.tw2SpyCommander) {
        resolve(window.tw2SpyCommander);
        return;
      }
      if (attempts < 200) setTimeout(check, 100);
    }
    check();
  });

  waitForEngine.then(Commander => {
    if (!Commander) {
      console.warn('[TW2 Spy Commander UI] Engine not loaded.');
      return;
    }

    const PANEL_ID = 'tw2-spy-commander-panel';
    const OPEN_ID = 'tw2-spy-commander-open';

    let panel = null;
    let body = null;
    let tab = 'dashboard';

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
      if (p) { panel = p; body = p.querySelector('.sc-body'); return p; }

      p = el('section');
      p.id = PANEL_ID;
      p.setAttribute('role', 'dialog');
      p.style.cssText =
        'position:fixed; top:70px; right:15px; width:420px; maxHeight:88vh; overflowY:auto; ' +
        'zIndex:2147483647; background:rgba(15,15,15,.97); color:#eee; ' +
        'border:1px solid #777; borderRadius:8px; padding:0; ' +
        'font:12px Arial,sans-serif; boxShadow:0 5px 25px rgba(0,0,0,.65); display:none; flexDirection:column;';

      const header = el('div');
      header.style.cssText =
        'display:flex; justify-content:space-between; align-items:center; cursor:move; ' +
        'touch-action:none; user-select:none; padding:10px 12px; borderBottom:1px solid #444;';
      header.innerHTML =
        '<b style="font-size:15px">🕵️ Spy Commander</b>' +
        '<button id="tw2-sc-cmd-close" type="button" style="width:26px;height:26px;padding:0;border:1px solid #777;borderRadius:4px;background:#3b2323;color:#fff;font-size:18px;font-weight:bold;line-height:22px;cursor:pointer">×</button>';

      const tabs = el('div');
      tabs.style.cssText =
        'display:flex; gap:2px; borderBottom:1px solid #444; padding:0 12px; overflowX:auto;';
      const tabLabels = [
        ['dashboard', 'Dashboard'],
        ['targets', 'Target Player'],
        ['history', 'Mission History'],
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
      body.className = 'sc-body';
      body.style.cssText = 'padding:10px 12px; overflow:auto; minHeight:200px;';

      const footer = el('div');
      footer.style.cssText =
        'padding:8px 12px; borderTop:1px solid #444; font-size:10px; opacity:.5; text-align:center;';
      footer.textContent = 'TW2 Spy Commander v1.1 — continuous spying, learned commands only';

      p.appendChild(header);
      p.appendChild(tabs);
      p.appendChild(body);
      p.appendChild(footer);

      header.querySelector('#tw2-sc-cmd-close').onclick = () => { p.style.display = 'none'; };

      document.body.appendChild(p);
      panel = p;
      return p;
    }

    function ensureOpener() {
      let b = document.getElementById(OPEN_ID);
      if (b) return b;
      b = btn('🕵️ Spy Commander',
        'position:fixed; right:12px; bottom:180px; z-index:2147483646; padding:10px 14px; background:#2c3e50; color:white; font:12px Arial; borderRadius:6px; border:1px solid #5a8fbf; cursor:pointer;',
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

    function fmtTime(ts) {
      if (!ts) return '—';
      return new Date(Number(ts)).toLocaleTimeString([], {
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      });
    }

    function fmtAge(ts) {
      if (!ts) return '—';
      const sec = Math.floor((Date.now() - Number(ts)) / 1000);
      if (sec < 60) return sec + 's ago';
      const min = Math.floor(sec / 60);
      if (min < 60) return min + 'm ago';
      return Math.floor(min / 60) + 'h ago';
    }

    /* ── View: Dashboard ─────────────────────────────────────────── */

    function renderDashboard() {
      const s = Commander.state.settings;
      const counts = Commander.getSpyCounts();
      const active = Commander.getActiveMissions();
      const totalSpies = Object.values(counts).reduce((a, b) => a + b, 0);

      let html = `<div style="margin-bottom:10px">
        <b>Status:</b> <span style="color:${s.enabled ? '#67e480' : '#ff6969'}">${s.enabled ? 'ACTIVE' : 'PAUSED'}</span><br>
        <b>Last:</b> ${esc(Commander.getStatus())}<br>
        <b>Total spies tracked:</b> ${totalSpies.toLocaleString()}<br>
        <b>Active missions:</b> ${Object.keys(active).length}<br>
      </div>`;

      html += `<div style="margin:8px 0">
        ${btn(
          s.enabled ? 'Disable Continuous Spying' : 'Enable Continuous Spying',
          'padding:6px 14px; font-size:12px; cursor:pointer; background:' + (s.enabled ? '#442222' : '#273b48') + '; color:white; border:1px solid #5a8fbf; borderRadius:4px;',
          () => { Commander.setEnabled(!s.enabled); render(); }
        )}
      </div>`;

      html += `<div style="margin:8px 0"><b>Target Player:</b><br>`;
      html += `<input id="sc-target-id" type="text" placeholder="Player ID" value="${esc(s.targetPlayerId || '')}" style="width:45%;padding:4px;marginRight:4px;fontSize:11px">`;
      html += `<input id="sc-target-name" type="text" placeholder="Player Name" value="${esc(s.targetPlayerName || '')}" style="width:45%;padding:4px;fontSize:11px">`;
      html += `<div style="marginTop:5px">${btn('Set Target', 'padding:4px 10px;fontSize:11px;cursor:pointer;background:#273b48;color:white;border:1px solid #5a8fbf;borderRadius:3px', () => {
        const id = document.getElementById('sc-target-id').value || null;
        const name = document.getElementById('sc-target-name').value || '';
        Commander.setTargetPlayer(id, name);
        render();
      })}</div></div>`;

      const obsVills = Commander.state.observedEnemyVillages;
      const obsKeys = obsVills ? Object.keys(obsVills) : [];
      if (obsKeys.length) {
        html += `<div style="margin:8px 0"><b>Observed Enemy Players:</b></div>`;
        for (const pid of obsKeys) {
          const vills = obsVills[pid];
          if (!Array.isArray(vills)) continue;
          const pname = vills[0] && vills[0].player ? vills[0].player : 'Unknown';
          const isSelected = s.targetPlayerId === pid;
          html += `<div style="margin:3px 0;padding:4px;background:${isSelected ? '#2a3b48' : '#1a1a1a'};borderRadius:3px;border:1px solid ${isSelected ? '#67e480' : '#333'}">
            <b>${esc(pname)}</b> (ID: ${esc(pid)}) — ${vills.length} village${vills.length !== 1 ? 's' : ''}
            ${btn(isSelected ? 'Selected ✓' : 'Select', 'float:right;padding:2px 8px;fontSize:10px;cursor:pointer;background:' + (isSelected ? '#67e480' : '#333') + ';color:' + (isSelected ? '#000' : '#fff') + ';border:none;borderRadius:3px', () => {
              Commander.setTargetPlayer(pid, pname);
              render();
            })}</div>`;
        }
      } else {
        html += `<div style="margin:8px 0;opacity:.7">No enemy players observed yet. Incoming attacks will reveal enemy villages.</div>`;
      }

      const targetVills = Commander.getTargetVillages();
      if (s.targetPlayerId && targetVills.length) {
        html += `<div style="margin:8px 0"><b>Target Villages (${targetVills.length}):</b></div>`;
        for (const v of targetVills) {
          html += `<div style="margin:3px 0;padding:4px;background:#1a1a1a;borderRadius:3px">
            ${esc(v.name || 'Village ' + v.id)} (${v.id}) — (${v.x}|${v.y})
          </div>`;
        }
      } else if (s.targetPlayerId) {
        html += `<div style="margin:8px 0;opacity:.7">No villages observed for this player yet.</div>`;
      }

      if (Object.keys(counts).length) {
        html += `<div style="margin:8px 0"><b>Spy Counts by Village:</b></div>`;
        for (const [vid, cnt] of Object.entries(counts)) {
          if (!cnt) continue;
          const activeHere = Object.values(active).filter(m => m.sourceVillageId === vid).length;
          html += `<div style="margin:3px 0;padding:4px;background:#1a1a1a;borderRadius:3px">
            Village ${esc(vid)}: <b>${cnt.toLocaleString()} spies</b>${activeHere ? ' · ' + activeHere + ' active mission(s)' : ''}
          </div>`;
        }
      }

      if (Object.keys(active).length) {
        html += `<div style="margin:8px 0"><b>Active Missions:</b></div>`;
        for (const [vid, m] of Object.entries(active)) {
          html += `<div style="margin:3px 0;padding:4px;background:#2a3b48;borderRadius:3px;fontSize:11px">
            From ${esc(m.sourceVillageId)} → ${esc(m.targetVillageId)} · ${m.spys} spy${m.spys !== 1 ? 'ies' : ''} · ${fmtAge(m.sentAt)}
          </div>`;
        }
      }

      body.innerHTML = html;
    }

    /* ── View: Targets ───────────────────────────────────────────── */

    function renderTargets() {
      const obsVills = Commander.state.observedEnemyVillages;
      const obsKeys = obsVills ? Object.keys(obsVills) : [];

      let html = `<b>Select Target Player</b><p style="font-size:11px;opacity:.7;margin:4px 0 8px">Choose a player to spy on continuously. Villages are discovered from incoming attacks.</p>`;

      if (!obsKeys.length) {
        html += `<div style="opacity:.7">No enemy players observed yet. Wait for incoming attacks or manually enter a Player ID in the Dashboard tab.</div>`;
      } else {
        html += `<table style="width:100%;borderCollapse:collapse;fontSize:11px"><thead><tr style="borderBottom:1px solid #444"><th style="textAlign:left;padding:5px">Player</th><th style="textAlign:left;padding:5px">ID</th><th style="textAlign:center;padding:5px">Villages</th><th style="textAlign:center;padding:5px">Action</th></tr></thead><tbody>`;
        for (const pid of obsKeys) {
          const vills = obsVills[pid];
          if (!Array.isArray(vills)) continue;
          const pname = vills[0] && vills[0].player ? vills[0].player : 'Unknown';
          const isSelected = Commander.state.settings.targetPlayerId === pid;
          html += `<tr style="borderBottom:1px solid #222;background:${isSelected ? '#2a3b48' : 'transparent'}"><td style="padding:5px">${esc(pname)}</td>` +
            `<td style="padding:5px">${esc(pid)}</td>` +
            `<td style="padding:5px;textAlign:center">${vills.length}</td>` +
            `<td style="padding:5px">${btn(isSelected ? 'Selected ✓' : 'Select', 'padding:3px 8px;fontSize:10px;cursor:pointer;background:' + (isSelected ? '#67e480' : '#273b48') + ';color:' + (isSelected ? '#000' : '#fff') + ';border:none;borderRadius:3px', () => {
              Commander.setTargetPlayer(pid, pname);
              render();
            })}</td></tr>`;
        }
        html += '</tbody></table>';
      }

      body.innerHTML = html;
    }

    /* ── View: History ──────────────────────────────────────────── */

    function renderHistory() {
      const history = Commander.getMissionHistory();
      if (!history.length) {
        body.innerHTML = `<b>Mission History</b><div style="opacity:.7">No missions yet.</div>`;
        return;
      }

      let html = `<b>Mission History</b><p style="font-size:11px;opacity:.7;margin:4px 0 8px">Last ${history.length} spy missions.</p>`;
      html += `<table style="width:100%;borderCollapse:collapse;fontSize:11px"><thead><tr style="borderBottom:1px solid #444"><th style="textAlign:left;padding:5px">Time</th><th style="textAlign:left;padding:5px">From</th><th style="textAlign:left;padding:5px">To</th><th style="textAlign:center;padding:5px">Spies</th><th style="textAlign:center;padding:5px">Type</th><th style="textAlign:left;padding:5px">Status</th></tr></thead><tbody>`;

      for (const m of [...history].reverse()) {
        const statusColor = m.status === 'sent' ? '#ffcf66' : m.status === 'returned' ? '#67e480' : '#888';
        html += `<tr style="borderBottom:1px solid #222"><td style="padding:5px">${fmtTime(m.sentAt)}</td>` +
          `<td style="padding:5px">${esc(m.sourceVillageId)}</td>` +
          `<td style="padding:5px">${esc(m.targetVillageId)}</td>` +
          `<td style="padding:5px;textAlign:center">${m.spys}</td>` +
          `<td style="padding:5px;textAlign:center">${esc(m.type)}</td>` +
          `<td style="padding:5px;color:${statusColor}">${esc(m.status || '?')}</td></tr>`;
      }
      html += '</tbody></table>';

      body.innerHTML = html;
    }

    /* ── View: Settings ──────────────────────────────────────────── */

    function renderSettings() {
      const s = Commander.state.settings;

      let html = `<b>Settings</b><p style="font-size:11px;opacity:.7;margin:4px 0 8px">Adjust continuous spying behavior.</p>`;

      const rows = [
        ['spyCountPerMission', 'Spies per mission', 'count', s.spyCountPerMission],
        ['minSpiesToKeep', 'Minimum spies to keep per village', 'count', s.minSpiesToKeep],
        ['cycleDelayMs', 'Delay between missions', 'ms', s.cycleDelayMs],
      ];

      html += `<table style="width:100%;borderCollapse:collapse;fontSize:11px"><tbody>`;
      for (const [key, label, unit, val] of rows) {
        html += `<tr style="borderBottom:1px solid #222"><td style="padding:6px">${esc(label)}</td>` +
          `<td style="padding:6px;textAlign:right"><input id="sc-set-${esc(key)}" type="number" value="${val}" style="width:70px;padding:2px;fontSize:11px"> <span style="opacity:.6">${esc(unit)}</span></td></tr>`;
      }
      html += '</tbody></table>';

      html += `<div style="marginTop:10px">${btn('Save Settings', 'padding:5px 12px; font-size:11px; cursor:pointer; background:#273b48; color:white; border:1px solid #5a8fbf; borderRadius:4px;', () => {
        const patch = {};
        for (const [key] of rows) {
          const el = document.getElementById('sc-set-' + key);
          if (el) patch[key] = Number(el.value) || 0;
        }
        Commander.updateSettings(patch);
        render();
      })}</div>`;

      html += `<div style="marginTop:6px">${btn('Auto-recruit: ' + (s.autoRecruit ? 'ON' : 'OFF'), 'padding:5px 12px; font-size:11px; cursor:pointer; background:#333; color:white; border:1px solid #555; borderRadius:4px;', () => {
        Commander.updateSettings({ autoRecruit: !s.autoRecruit });
        render();
      })}</div>`;

      body.innerHTML = html;
    }

    /* ── Main render ─────────────────────────────────────────────── */

    function render() {
      if (!panel || panel.style.display === 'none') return;
      if (tab === 'dashboard') renderDashboard();
      else if (tab === 'targets') renderTargets();
      else if (tab === 'history') renderHistory();
      else if (tab === 'settings') renderSettings();
    }

    /* ── Boot ─────────────────────────────────────────────────────── */

    ensureOpener();
    setInterval(() => { if (panel && panel.style.display === 'block') render(); }, 1000);

    window.tw2SpyCommanderUI = {
      version: '1.1',
      render,
      open: () => { const p = ensurePanel(); p.style.display = 'block'; render(); },
      close: () => { const p = document.getElementById(PANEL_ID); if (p) p.style.display = 'none'; },
    };

    console.log('[TW2 Spy Commander UI v1.1 loaded]');
  });
})();
