/* TW2 Spy Commander v1.1
 * ========================================================================
 * Continuous spying system. Select a target player; the commander learns
 * Scouting/sendCommand templates from observed socket traffic, tracks spy
 * counts per village, and continuously sends spy missions to that player's
 * villages as soon as spies return. Planning/execution only uses learned
 * game commands — no invented commands, no unsupported mechanics.
 *
 * Waits for TW2 Intel (window.tw2Intel) to be ready before hooking in,
 * so it works regardless of document-start script execution order.
 * ======================================================================== */

(() => {
  'use strict';

  if (window.tw2SpyCommander?.version === '1.1')
    return;

  /* ── Constants ──────────────────────────────────────────────────── */

  const STORAGE_KEY = 'tw2Intel.spyCommander.v1';
  const SCOUT_COMMAND_TYPE = 'Scouting/sendCommand';

  const DEFAULT_SETTINGS = {
    enabled: false,
    targetPlayerId: null,
    targetPlayerName: '',
    spyCountPerMission: 1,
    spyTypes: ['buildings', 'units'],
    minSpiesToKeep: 5,
    cycleDelayMs: 3000,
    autoRecruit: true,
  };

  /* ── State ──────────────────────────────────────────────────────── */

  const state = {
    version: '1.1',
    settings: { ...DEFAULT_SETTINGS },
    templates: [],
    spyCounts: new Map(),
    targetVillages: [],
    activeMissions: new Map(),
    missionHistory: [],
    observedEnemyVillages: new Map(),
    lastStatus: 'Waiting for TW2 Intel...',
    busy: false,
    ready: false,
  };

  /* ── Helpers ────────────────────────────────────────────────────── */

  function loadJSON(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function saveState() {
    if (!state.ready) return;
    const payload = {
      settings: state.settings,
      templates: state.templates,
      spyCounts: Object.fromEntries(state.spyCounts),
      targetVillages: state.targetVillages,
      missionHistory: state.missionHistory,
      observedEnemyVillages: Object.fromEntries(state.observedEnemyVillages),
    };
    saveJSON(STORAGE_KEY, payload);
  }

  function loadState() {
    const payload = loadJSON(STORAGE_KEY, null);
    if (!payload) return;
    if (payload.settings) state.settings = { ...DEFAULT_SETTINGS, ...payload.settings };
    if (payload.templates) state.templates = payload.templates;
    if (payload.spyCounts)
      for (const [k, v] of Object.entries(payload.spyCounts))
        state.spyCounts.set(k, Number(v));
    if (payload.targetVillages) state.targetVillages = payload.targetVillages;
    if (payload.missionHistory) state.missionHistory = payload.missionHistory;
    if (payload.observedEnemyVillages)
      for (const [k, v] of Object.entries(payload.observedEnemyVillages))
        state.observedEnemyVillages.set(k, v);
  }

  function esc(t) {
    return String(t ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ── Wait for TW2 Intel ─────────────────────────────────────────── */

  let intelResolve = null;
  const intelReady = new Promise(resolve => { intelResolve = resolve; });

  function waitForIntel() {
    let attempts = 0;
    function check() {
      attempts++;
      const tw2Intel = window.tw2Intel;
      if (tw2Intel && typeof tw2Intel.send === 'function') {
        intelResolve(tw2Intel);
        return true;
      }
      if (attempts < 200) {
        setTimeout(check, 100);
      } else {
        state.lastStatus = 'TW2 Intel not available — spy functions disabled';
        intelResolve(null);
      }
    }
    check();
  }

  /* ── Learn scouting templates from socket traffic ───────────────── */

  function learnScoutingTemplate(msg) {
    if (!msg || typeof msg !== 'object') return;
    const type = String(msg.type || '');
    if (type !== SCOUT_COMMAND_TYPE) return;
    const data = msg.data;
    if (!data || typeof data !== 'object') return;

    const startVillage = Number(data.startVillage ?? data.start_village ?? data.village_id);
    const targetVillage = Number(data.targetVillage ?? data.target_village);
    const spys = Number(data.spys ?? data.spies ?? 1);

    if (!Number.isSafeInteger(startVillage) || startVillage <= 0) return;
    if (!Number.isSafeInteger(targetVillage) || targetVillage <= 0) return;
    if (!Number.isSafeInteger(spys) || spys < 1) return;

    const scoutType = data.type || data.scout_type || 'units';

    const exists = state.templates.some(t =>
      t.startVillage === startVillage &&
      t.targetVillage === targetVillage &&
      t.scoutType === scoutType
    );
    if (exists) return;

    state.templates.push({
      startVillage,
      targetVillage,
      spys,
      scoutType,
      tokenEmit: data.tokenEmit || null,
      userAgent: data.userAgent || null,
      rawData: data,
      learnedAt: Date.now(),
    });

    if (state.templates.length > 200)
      state.templates = state.templates.slice(-200);

    saveState();
  }

  function getTemplatesForVillage(villageId, scoutType) {
    const vid = Number(villageId);
    return state.templates.filter(t =>
      t.startVillage === vid &&
      (!scoutType || t.scoutType === scoutType)
    );
  }

  /* ── Track spy counts from observed village data ────────────────── */

  function updateSpyCountFromData(villageId, data) {
    if (!villageId || !data || typeof data !== 'object') return;
    const vid = String(villageId);

    const spyKeys = ['spys', 'spies', 'spy_count', 'spies_available', 'available_spies'];
    for (const key of spyKeys) {
      if (key in data && Number.isFinite(Number(data[key]))) {
        state.spyCounts.set(vid, Number(data[key]));
        saveState();
        return;
      }
    }

    for (const k of Object.keys(data)) {
      const v = data[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        updateSpyCountFromData(villageId, v);
      }
    }
  }

  function getSpyCount(villageId) {
    return state.spyCounts.get(String(villageId)) || 0;
  }

  function setSpyCount(villageId, count) {
    state.spyCounts.set(String(villageId), Number(count));
    saveState();
  }

  function decrementSpyCount(villageId, amount) {
    const vid = String(villageId);
    const current = state.spyCounts.get(vid) || 0;
    const next = Math.max(0, current - amount);
    state.spyCounts.set(vid, next);
    saveState();
  }

  function incrementSpyCount(villageId, amount) {
    const vid = String(villageId);
    const current = state.spyCounts.get(vid) || 0;
    state.spyCounts.set(vid, current + amount);
    saveState();
  }

  /* ── Track enemy player villages from incoming attacks ──────────── */

  function observeEnemyVillagesFromAttacks() {
    const tw2Intel = window.tw2Intel;
    if (!tw2Intel || !tw2Intel.incoming) return;

    for (const [cmdId, attack] of tw2Intel.incoming.entries()) {
      if (!attack || attack.command_type !== 'attack') continue;
      const playerId = attack.origin_character_id;
      const villageId = attack.origin_village_id;
      if (!playerId || !villageId) continue;

      const pid = String(playerId);
      let villages = state.observedEnemyVillages.get(pid);
      if (!villages) {
        villages = [];
        state.observedEnemyVillages.set(pid, villages);
      }

      const exists = villages.some(v => v.id === String(villageId));
      if (!exists) {
        villages.push({
          id: String(villageId),
          name: attack.origin_village_name || 'Village ' + villageId,
          x: Number(attack.origin_x) || 0,
          y: Number(attack.origin_y) || 0,
          player: attack.origin_character_name || 'Unknown',
          lastSeen: Date.now(),
        });
      }
    }
    saveState();
  }

  function getTargetPlayerVillages() {
    if (!state.settings.targetPlayerId) return [];
    return state.observedEnemyVillages.get(String(state.settings.targetPlayerId)) || [];
  }

  /* ── Spy mission execution ──────────────────────────────────────── */

  function buildScoutData(template, targetVillageId) {
    const data = { ...template.rawData };
    data.startVillage = template.startVillage;
    data.targetVillage = Number(targetVillageId);
    data.spys = state.settings.spyCountPerMission;
    data.type = template.scoutType;
    return data;
  }

  async function sendSpyMission(sourceVillageId, targetVillageId, scoutType) {
    const templates = getTemplatesForVillage(sourceVillageId, scoutType);
    if (!templates.length) return { success: false, error: 'No scouting template for this village' };

    const template = templates[0];
    const currentSpies = getSpyCount(sourceVillageId);
    if (currentSpies < state.settings.spyCountPerMission + state.settings.minSpiesToKeep) {
      return { success: false, error: 'Not enough spies available' };
    }

    const data = buildScoutData(template, targetVillageId);

    const tw2Intel = window.tw2Intel;
    if (!tw2Intel || typeof tw2Intel.send !== 'function') {
      return { success: false, error: 'TW2 Intel socket not available' };
    }

    try {
      const response = await tw2Intel.send(SCOUT_COMMAND_TYPE, data, 15000);
      if (response && response.error) {
        return { success: false, error: String(response.error) };
      }

      decrementSpyCount(sourceVillageId, state.settings.spyCountPerMission);

      state.activeMissions.set(String(sourceVillageId), {
        targetVillageId: String(targetVillageId),
        spys: state.settings.spyCountPerMission,
        type: scoutType,
        sentAt: Date.now(),
      });

      state.missionHistory.push({
        sourceVillageId: String(sourceVillageId),
        targetVillageId: String(targetVillageId),
        spys: state.settings.spyCountPerMission,
        type: scoutType,
        sentAt: Date.now(),
        status: 'sent',
      });
      if (state.missionHistory.length > 50) state.missionHistory.shift();

      saveState();
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error.message || error) };
    }
  }

  /* ── Main spy cycle ─────────────────────────────────────────────── */

  async function spyCycle() {
    if (!state.settings.enabled) return;
    if (state.busy) return;
    const tw2Intel = window.tw2Intel;
    if (!tw2Intel || !tw2Intel.worker || !tw2Intel.tokenEmit) {
      state.lastStatus = 'Waiting for game connection';
      return;
    }

    state.busy = true;
    try {
      observeEnemyVillagesFromAttacks();

      // Check for returning spies (missions complete)
      checkReturningMissions();

      const targetVillages = getTargetPlayerVillages();
      if (!targetVillages.length) {
        state.lastStatus = 'No target villages observed for selected player';
        return;
      }

      // Find our villages with scouting templates and available spies
      const sourceVillages = [];
      for (const template of state.templates) {
        const vid = String(template.startVillage);
        if (sourceVillages.some(s => s.id === vid)) continue;
        const spies = getSpyCount(vid);
        if (spies >= state.settings.spyCountPerMission + state.settings.minSpiesToKeep) {
          if (!state.activeMissions.has(vid)) {
            sourceVillages.push({ id: vid, spies, template });
          }
        }
      }

      if (!sourceVillages.length) {
        state.lastStatus = 'No villages with available spies and templates';
        return;
      }

      // Send missions to target villages, round-robin
      let sent = 0;
      const maxPerCycle = 5;
      let ti = 0;
      for (const source of sourceVillages) {
        if (sent >= maxPerCycle) break;
        if (!state.settings.enabled) break;

        // Skip targets with non-numeric village IDs
        let target = null;
        for (let attempt = 0; attempt < targetVillages.length; attempt++) {
          const candidate = targetVillages[ti % targetVillages.length];
          ti++;
          if (!Number.isNaN(Number(candidate.id))) {
            target = candidate;
            break;
          }
        }
        if (!target) break;

        const scoutType = state.settings.spyTypes[sent % state.settings.spyTypes.length];
        const result = await sendSpyMission(source.id, target.id, scoutType);

        if (result.success) {
          sent++;
          state.lastStatus = `Sent spy from ${source.id} to ${target.id}`;
          await new Promise(r => setTimeout(r, state.settings.cycleDelayMs));
        } else {
          state.lastStatus = `Failed: ${result.error}`;
        }
      }

      if (sent === 0) {
        state.lastStatus = 'No missions sent this cycle';
      }
    } catch (error) {
      state.lastStatus = 'Error: ' + String(error.message || error);
    } finally {
      state.busy = false;
      saveState();
    }
  }

  function checkReturningMissions() {
    const now = Date.now();
    const missionTimeout = 10 * 60 * 1000;

    for (const [vid, mission] of state.activeMissions.entries()) {
      const age = now - mission.sentAt;
      if (age > missionTimeout) {
        incrementSpyCount(vid, mission.spys);
        state.missionHistory.push({
          sourceVillageId: vid,
          targetVillageId: mission.targetVillageId,
          spys: mission.spys,
          type: mission.type,
          sentAt: mission.sentAt,
          returnedAt: now,
          status: 'returned',
        });
        if (state.missionHistory.length > 50) state.missionHistory.shift();
        state.activeMissions.delete(vid);
      }
    }
  }

  /* ── Public API ─────────────────────────────────────────────────── */

  window.tw2SpyCommander = {
    version: '1.1',
    state,

    setTargetPlayer(playerId, playerName) {
      state.settings.targetPlayerId = String(playerId);
      state.settings.targetPlayerName = playerName || '';
      state.targetVillages = getTargetPlayerVillages();
      saveState();
    },

    setEnabled(enabled) {
      state.settings.enabled = enabled;
      saveState();
    },

    updateSettings(patch) {
      Object.assign(state.settings, patch);
      saveState();
    },

    getTemplates() {
      return state.templates;
    },

    getSpyCounts() {
      return Object.fromEntries(state.spyCounts);
    },

    getTargetVillages() {
      return getTargetPlayerVillages();
    },

    getActiveMissions() {
      return Object.fromEntries(state.activeMissions);
    },

    getMissionHistory() {
      return state.missionHistory;
    },

    getStatus() {
      return state.lastStatus;
    },

    async runCycle() {
      return spyCycle();
    },

    learnTemplate(msg) {
      learnScoutingTemplate(msg);
    },

    updateSpyCount(villageId, count) {
      setSpyCount(villageId, count);
    },
  };

  /* ── Auto-learn from socket messages (once TW2 Intel is ready) ──── */

  intelReady.then(tw2Intel => {
    if (!tw2Intel) return;

    state.ready = true;
    state.lastStatus = 'Idle';

    // Hook learnRequest to capture Scouting/sendCommand templates
    if (typeof learnRequest === 'function') {
      const originalLearnRequest = learnRequest;
      learnRequest = function(msg) {
        originalLearnRequest(msg);
        learnScoutingTemplate(msg);

        if (msg && msg.data && typeof msg.data === 'object') {
          updateSpyCountFromData(msg.data.village_id ?? msg.data.villageId, msg.data);
          if (msg.data && msg.data.village_id !== undefined) {
            updateSpyCountFromData(msg.data.village_id, msg.data);
          }
        }
      };
    }

    // Also observe responses for spy count updates
    if (typeof scan === 'function') {
      const originalScan = scan;
      scan = function(obj, depth) {
        if (obj && typeof obj === 'object') {
          if (obj.data && typeof obj.data === 'object') {
            const vid = obj.data.village_id ?? obj.data.villageId;
            if (vid) updateSpyCountFromData(vid, obj.data);
          }
        }
        return originalScan(obj, depth);
      };
    }

    loadState();

    // Initial enemy village observation
    setTimeout(() => {
      observeEnemyVillagesFromAttacks();
    }, 1000);

    // Run the spy cycle periodically when enabled
    setInterval(() => {
      if (state.settings.enabled) spyCycle();
    }, 10000);

    console.log('[TW2 Spy Commander v1.1 loaded] — continuous spying system');
  });

  // Start waiting for TW2 Intel immediately
  waitForIntel();
})();
