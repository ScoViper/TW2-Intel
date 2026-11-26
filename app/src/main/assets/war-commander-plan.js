/* TW2 War Commander Planner v1.0
 * ========================================================================
 * Planning engine ONLY. Reads observed village/troop data (or sample data),
 * generates attack/recruitment/post-conquest plans, and exposes them for
 * review. Sends NO game commands. All execution decisions remain with the
 * user via the review/approval screen.
 *
 * Integrates with the existing TW2 Intel architecture:
 *   - Reads owned village IDs from village-collector (tw2Intel.ownedVillages.v3)
 *   - Reads per-village snapshots from village-collector (tw2Intel.snapshots.v4)
 *   - Reads village names/coords from village-inventory (tw2Intel.inventory.v04)
 *   - Reuses speed classes from tw2-intel.js SPEEDS
 * ======================================================================== */

(() => {
  'use strict';

  if (window.tw2WarCommanderPlan?.version === '1.0')
    return;

  /* ── Constants ──────────────────────────────────────────────────── */

  const PLAN_KEY = 'tw2Intel.warCommander.plan.v1';
  const SETTINGS_KEY = 'tw2Intel.warCommander.settings.v1';

  // Speed classes (min/field), matching tw2-intel.js SPEEDS.
  const SPEED = {
    infantry: 14,
    sword: 18,
    ram: 24,
    catapult: 24,
    noble: 35,
    trebuchet: 50,
    cavalry: 8
  };

  const OFFENSIVE_TROOPS = ['axe', 'lightcavalry', 'ram', 'catapult', 'trebuchet'];
  const DEFENSIVE_TROOPS = ['spear', 'sword', 'archer', 'heavycavalry'];

  const DEFAULT_SETTINGS = {
    wallBreakerRamTarget: 2000,
    nobleEscortPerAttack: 200,
    noblesPerTarget: 5,
    nobleSpacingSeconds: 1,
    initialDefensiveReinforcement: 2000,
    trebuchetSpeedMode: false,
    autoClassify: true,
    organizeByProvince: true,
    maxAttackVillages: 8,
    minTroopsForAttack: 100,
    firstNobleBufferMinutes: 10
  };

  /* ── State ──────────────────────────────────────────────────────── */

  const state = {
    version: '1.0',
    settings: { ...DEFAULT_SETTINGS },
    villages: new Map(),         // id -> VillageRecord
    classifications: new Map(),  // id -> role string
    recruitmentTargets: new Map(), // id -> { troop: targetCount }
    plans: [],                   // attack plans
    postConquest: [],            // post-conquest plans
    sampleMode: false,
    loaded: false,
    lastError: null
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

  function distance(v1, v2) {
    return Math.hypot(Number(v1.x) - Number(v2.x), Number(v1.y) - Number(v2.y));
  }

  function travelTimeMinutes(dist, speed) {
    if (!dist || !speed || !Number.isFinite(dist) || !Number.isFinite(speed))
      return null;
    return dist / speed;
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function normTroopKey(k) {
    return String(k).toLowerCase().replace(/\s+/g, '');
  }

  /* ── Load observed data from sibling collectors ─────────────────── */

  function loadObservedVillages() {
    const owned = loadJSON('tw2Intel.ownedVillages.v3', { ids: [], complete: false });
    const snaps = loadJSON('tw2Intel.snapshots.v4', {});
    const inv = loadJSON('tw2Intel.inventory.v04', { villages: [] });

    const invById = {};
    for (const v of (inv.villages || []))
      if (v && v.id) invById[String(v.id)] = v;

    const villages = new Map();
    const ids = Array.isArray(owned.ids) ? owned.ids : [];

    for (const id of ids) {
      const vid = String(id);
      const snap = snaps[vid];
      const invData = invById[vid];

      const v = {
        id: vid,
        name: (invData && invData.name) ? String(invData.name) : 'Village ' + id,
        x: null,
        y: null,
        province: null,
        provinceId: null,
        troops: {},
        buildings: {},
        provisions: 0,
        capacity: 0,
        source: 'observed'
      };

      if (invData) {
        v.x = invData.x !== undefined ? Number(invData.x) : null;
        v.y = invData.y !== undefined ? Number(invData.y) : null;
        v.province = invData.province || null;
        v.provinceId = invData.province_id || null;
      }

      if (snap) {
        for (const rec of Object.values(snap)) {
          if (!rec || !rec.data || typeof rec.data !== 'object') continue;
          const d = rec.data;
          const t = String(rec.type || '');

          // Troops / recruitment / queue
          if (/unit|troop|army|recruit|queue/i.test(t)) {
            for (const k of Object.keys(d)) {
              const nk = normTroopKey(k);
              if (OFFENSIVE_TROOPS.includes(nk) || DEFENSIVE_TROOPS.includes(nk) ||
                  nk === 'noble' || nk === 'spy' || nk === 'paladin') {
                const n = Number(d[k]);
                if (Number.isFinite(n)) v.troops[nk] = n;
              }
            }
          }
          // Buildings
          if (/building|research|academy|barrack/i.test(t)) {
            for (const k of Object.keys(d)) {
              const nk = normTroopKey(k);
              if (/wood|clay|iron|warehouse|barracks|stable|academy|smith|place|wall/i.test(nk)) {
                const n = Number(d[k]);
                if (Number.isFinite(n)) v.buildings[nk] = n;
              }
            }
          }
          // Resources / provisions
          if (/resource|storage|production|provision|farm/i.test(t)) {
            if (d.provisions !== undefined) v.provisions = Number(d.provisions) || 0;
            if (d.capacity !== undefined) v.capacity = Number(d.capacity) || 0;
          }
        }
      }

      villages.set(vid, v);
    }

    return villages;
  }

  /* ── Classification ─────────────────────────────────────────────── */

  function classifyVillage(v) {
    const t = v.troops;
    const b = v.buildings;

    const off = (t.axe || 0) + (t.lightcavalry || 0) + (t.ram || 0) +
                (t.catapult || 0) + (t.trebuchet || 0);
    const def = (t.spear || 0) + (t.sword || 0) + (t.archer || 0) +
                (t.heavycavalry || 0);
    const nobles = t.noble || 0;
    const rams = t.ram || 0;
    const stable = b.stable || 0;
    const barracks = b.barracks || 0;

    // Noble village: has nobles plus buildings to support escort troops.
    if (nobles > 0 && (barracks > 0 || stable > 0))
      return 'noble';
    // Wall-breaker: significant ram strength.
    if (rams >= 500)
      return 'wallbreaker';
    // Offensive: offensive troops dominate.
    if (off > def && off > 0)
      return 'offensive';
    // Defensive: defensive troops dominate.
    if (def > off && def > 0)
      return 'defensive';
    // Fall back to building bias.
    if (stable > barracks) return 'offensive';
    if (barracks > stable) return 'defensive';
    return 'unassigned';
  }

  function classifyAll() {
    state.classifications.clear();
    for (const [id, v] of state.villages)
      state.classifications.set(id, classifyVillage(v));
  }

  /* ── Recruitment targets ────────────────────────────────────────── */

  function recruitmentTargetsFor(v, role) {
    const s = state.settings;
    const target = {};
    const provisions = v.provisions || 0;
    const capacity = v.capacity || 0;

    if (role === 'offensive') {
      target.axe = clamp(Math.min(5000, provisions), 0, provisions);
      target.lightcavalry = clamp(Math.min(3000, Math.floor(provisions / 2)), 0, provisions);
      target.ram = clamp(Math.min(s.wallBreakerRamTarget, Math.floor(provisions / 4)), 0, provisions);
    } else if (role === 'defensive') {
      target.spear = clamp(Math.min(5000, provisions), 0, provisions);
      target.sword = clamp(Math.min(3000, Math.floor(provisions / 2)), 0, provisions);
      target.heavycavalry = clamp(Math.min(2000, Math.floor(provisions / 4)), 0, provisions);
    } else if (role === 'wallbreaker') {
      target.ram = clamp(Math.min(s.wallBreakerRamTarget, provisions), 0, provisions);
      target.catapult = clamp(Math.min(1000, Math.floor(provisions / 4)), 0, provisions);
    } else if (role === 'noble') {
      target.noble = clamp(Math.min(s.noblesPerTarget * 2, Math.floor(provisions / 10)), 0, provisions);
      target.escort = clamp(Math.min(2000, provisions), 0, provisions);
    }

    // Cap total at carrying capacity.
    let total = 0;
    for (const n of Object.values(target)) total += n;
    if (total > capacity && capacity > 0) {
      const scale = capacity / total;
      for (const k of Object.keys(target)) target[k] = Math.floor(target[k] * scale);
    }

    return target;
  }

  function calculateRecruitmentTargets() {
    state.recruitmentTargets.clear();
    for (const [id, v] of state.villages) {
      const role = state.classifications.get(id) || 'unassigned';
      state.recruitmentTargets.set(id, recruitmentTargetsFor(v, role));
    }
  }

  /* ── Attack planner ─────────────────────────────────────────────── */

  function selectAttackers(target, options = {}) {
    const s = state.settings;
    const maxVillages = options.maxVillages || s.maxAttackVillages;
    const trebuchetMode = options.trebuchetMode || s.trebuchetSpeedMode;

    const candidates = [];
    for (const [id, v] of state.villages) {
      if (id === String(target.id)) continue;
      if (v.x == null || v.y == null || target.x == null || target.y == null) continue;
      const role = state.classifications.get(id) || 'unassigned';
      const t = v.troops;

      // Role-aware minimum: nobles only need 1 noble, wall-breakers need 1 ram,
      // offensive/defensive need the configured troop minimum.
      let qualifies = false;
      if (role === 'noble') {
        qualifies = (t.noble || 0) >= 1;
      } else if (role === 'wallbreaker') {
        qualifies = (t.ram || 0) >= 1;
      } else {
        const total = Object.values(v.troops).reduce((a, b) => a + b, 0);
        qualifies = total >= s.minTroopsForAttack;
      }
      if (!qualifies) continue;

      const dist = distance(v, target);
      const speed = trebuchetMode ? SPEED.trebuchet :
        (role === 'offensive' ? SPEED.cavalry : SPEED.infantry);

      candidates.push({ village: v, dist, speed, role, totalTroops: Object.values(v.troops).reduce((a, b) => a + b, 0) });
    }

    candidates.sort((a, b) => a.dist - b.dist || b.totalTroops - a.totalTroops);
    return candidates.slice(0, maxVillages);
  }

  function planAttack(target, options = {}) {
    const s = state.settings;
    const noblesPerTarget = options.noblesPerTarget || s.noblesPerTarget;
    const escortPerNoble = options.nobleEscort || s.nobleEscortPerAttack;
    const spacing = options.spacingSeconds || s.nobleSpacingSeconds;
    const trebuchetMode = options.trebuchetMode || s.trebuchetSpeedMode;

    const attackers = selectAttackers(target, options);
    if (!attackers.length) return null;

    const plan = {
      id: 'plan_' + Date.now(),
      target: { ...target },
      createdAt: Date.now(),
      trebuchetMode,
      waves: [],
      nobles: [],
      notes: []
    };

    // ── Wave 1: Wall-breaker (rams) ──
    const wbCandidates = attackers.filter(
      a => a.role === 'wallbreaker' || (a.village.troops.ram || 0) > 0
    ).slice(0, 2);

    if (wbCandidates.length) {
      const wave = { name: 'Wall-breaker', type: 'wallbreaker', attacks: [] };
      for (const a of wbCandidates) {
        const rams = Math.min(a.village.troops.ram || 0, 2000);
        if (rams > 0) {
          const travel = travelTimeMinutes(a.dist, SPEED.ram);
          wave.attacks.push({
            village: a.village,
            troops: { ram: rams },
            travelMinutes: travel
          });
        }
      }
      if (wave.attacks.length) plan.waves.push(wave);
      else plan.notes.push('No wall-breaker villages with rams available.');
    } else {
      plan.notes.push('No wall-breaker villages identified; skipping ram wave.');
    }

    // ── Wave 2: Full offensive armies ──
    const offCandidates = attackers.filter(a => a.role === 'offensive').slice(0, 4);
    if (offCandidates.length) {
      const wave = { name: 'Offensive', type: 'offensive', attacks: [] };
      for (const a of offCandidates) {
        const troops = {};
        if (a.village.troops.axe) troops.axe = a.village.troops.axe;
        if (a.village.troops.lightcavalry) troops.lightcavalry = a.village.troops.lightcavalry;
        const speed = trebuchetMode ? SPEED.trebuchet : SPEED.cavalry;
        const travel = travelTimeMinutes(a.dist, speed);
        wave.attacks.push({ village: a.village, troops, travelMinutes: travel });
      }
      if (wave.attacks.length) plan.waves.push(wave);
    }

    // ── Wave 3: Noble attacks, 1-second spaced arrivals ──
    const nobleCandidates = attackers.filter(
      a => a.role === 'noble' || (a.village.troops.noble || 0) > 0
    ).slice(0, noblesPerTarget);

    if (nobleCandidates.length) {
      const nowSec = Date.now() / 1000;
      const firstArrivalSec = nowSec + (s.firstNobleBufferMinutes * 60);

      for (let i = 0; i < nobleCandidates.length; i++) {
        const a = nobleCandidates[i];
        const arrivalSec = firstArrivalSec + i * spacing;
        const travel = travelTimeMinutes(a.dist, SPEED.noble);
        const departureSec = arrivalSec - travel * 60;

        plan.nobles.push({
          index: i + 1,
          village: a.village,
          troops: { noble: 1, escort: escortPerNoble },
          arrivalSec,
          departureSec,
          travelMinutes: travel,
          arrivalTime: new Date(arrivalSec * 1000).toLocaleTimeString([], {
            hour: '2-digit', minute: '2-digit', second: '2-digit'
          }),
          departureTime: new Date(departureSec * 1000).toLocaleTimeString([], {
            hour: '2-digit', minute: '2-digit', second: '2-digit'
          })
        });
      }
      plan.waves.push({ name: 'Nobles', type: 'noble', attacks: plan.nobles });
    } else {
      plan.notes.push('No noble villages available for noble attacks.');
    }

    state.plans.push(plan);
    return plan;
  }

  /* ── Post-conquest management ───────────────────────────────────── */

  function planPostConquest(villageId) {
    const s = state.settings;
    const v = state.villages.get(String(villageId));
    if (!v) return null;

    const plan = {
      id: 'post_' + Date.now(),
      village: { ...v },
      initialReinforcement: s.initialDefensiveReinforcement,
      suggestedRole: 'defensive',
      notes: [
        'Send initial defensive reinforcement of 2,000 troops.',
        'Reclassify after observing troop production and building levels.'
      ]
    };

    state.postConquest.push(plan);
    return plan;
  }

  /* ── Sample data for testing ────────────────────────────────────── */

  function loadSampleData() {
    state.sampleMode = true;
    state.villages.clear();
    state.plans = [];
    state.postConquest = [];
    state.classifications.clear();
    state.recruitmentTargets.clear();

    const samples = [
      {
        id: '1001', name: 'Offensive Village', x: 100, y: 100, province: 'A1', provinceId: '1',
        troops: { spear: 100, sword: 50, axe: 3000, archer: 0, lightcavalry: 2000, mountedarcher: 0, heavycavalry: 0, ram: 0, catapult: 0, trebuchet: 0, noble: 0, spy: 0, paladin: 0 },
        buildings: { barracks: 25, stable: 20, warehouse: 30 }, provisions: 50000, capacity: 60000
      },
      {
        id: '1002', name: 'Defensive Village', x: 105, y: 105, province: 'A1', provinceId: '1',
        troops: { spear: 4000, sword: 3000, axe: 0, archer: 1000, lightcavalry: 0, mountedarcher: 0, heavycavalry: 2000, ram: 0, catapult: 0, trebuchet: 0, noble: 0, spy: 0, paladin: 0 },
        buildings: { barracks: 30, stable: 25, warehouse: 30 }, provisions: 40000, capacity: 60000
      },
      {
        id: '1003', name: 'Wall Breaker', x: 110, y: 110, province: 'A2', provinceId: '2',
        troops: { spear: 0, sword: 0, axe: 0, archer: 0, lightcavalry: 0, mountedarcher: 0, heavycavalry: 0, ram: 2500, catapult: 500, trebuchet: 0, noble: 0, spy: 0, paladin: 0 },
        buildings: { barracks: 10, stable: 10, warehouse: 30 }, provisions: 30000, capacity: 40000
      },
      {
        id: '1004', name: 'Noble Village', x: 115, y: 115, province: 'A2', provinceId: '2',
        troops: { spear: 0, sword: 0, axe: 0, archer: 0, lightcavalry: 0, mountedarcher: 0, heavycavalry: 0, ram: 0, catapult: 0, trebuchet: 0, noble: 10, spy: 0, paladin: 0 },
        buildings: { barracks: 20, stable: 20, warehouse: 30 }, provisions: 20000, capacity: 40000
      },
      {
        id: '1005', name: 'Target Village', x: 150, y: 150, province: 'B1', provinceId: '3',
        troops: {}, buildings: {}, provisions: 0, capacity: 0
      }
    ];

    for (const s of samples) state.villages.set(s.id, s);
    classifyAll();
    calculateRecruitmentTargets();
    state.loaded = true;
    return summary();
  }

  function runSelfTest() {
    const before = state.plans.length;
    loadSampleData();
    const sum = summary();
    const target = state.villages.get('1005');
    const plan = planAttack(target, { trebuchetMode: false });
    planPostConquest('1005');

    return {
      sampleLoaded: state.sampleMode && state.villages.size === 5,
      classifications: sum.classifications,
      planCreated: !!plan && state.plans.length === before + 1,
      nobleCount: plan ? plan.nobles.length : 0,
      waveCount: plan ? plan.waves.length : 0,
      postConquestCount: state.postConquest.length,
      summary: sum,
      plan: plan
    };
  }

  /* ── Export / summary ───────────────────────────────────────────── */

  function summary() {
    const roles = {};
    for (const r of state.classifications.values())
      roles[r] = (roles[r] || 0) + 1;

    return {
      version: state.version,
      villages: state.villages.size,
      classifications: roles,
      plans: state.plans.length,
      postConquest: state.postConquest.length,
      settings: { ...state.settings },
      sampleMode: state.sampleMode,
      loaded: state.loaded
    };
  }

  /* ── Persistence ────────────────────────────────────────────────── */

  function savePlan() {
    const payload = {
      settings: state.settings,
      plans: state.plans,
      postConquest: state.postConquest,
      classifications: Object.fromEntries(state.classifications),
      recruitmentTargets: Object.fromEntries(state.recruitmentTargets)
    };
    saveJSON(PLAN_KEY, payload);
  }

  function loadPlan() {
    const payload = loadJSON(PLAN_KEY, null);
    if (!payload) return;
    if (payload.settings) state.settings = { ...DEFAULT_SETTINGS, ...payload.settings };
    if (payload.plans) state.plans = payload.plans;
    if (payload.postConquest) state.postConquest = payload.postConquest;
    if (payload.classifications)
      for (const [k, v] of Object.entries(payload.classifications))
        state.classifications.set(k, v);
    if (payload.recruitmentTargets)
      for (const [k, v] of Object.entries(payload.recruitmentTargets))
        state.recruitmentTargets.set(k, v);
  }

  /* ── Public API ─────────────────────────────────────────────────── */

  window.tw2WarCommanderPlan = {
    version: '1.0',
    state,
    settings: state.settings,
    updateSettings: (patch) => {
      Object.assign(state.settings, patch);
      calculateRecruitmentTargets();
      savePlan();
    },
    loadObservedVillages,
    loadSampleData,
    runSelfTest,
    classifyAll,
    classifyVillage,
    calculateRecruitmentTargets,
    recruitmentTargetsFor,
    selectAttackers,
    planAttack,
    planPostConquest,
    summary,
    savePlan,
    loadPlan,
    getVillages: () => [...state.villages.values()],
    getClassifications: () => [...state.classifications.entries()],
    getPlans: () => state.plans,
    getPostConquest: () => state.postConquest,
    getRecruitmentTargets: () => [...state.recruitmentTargets.entries()],
    distance,
    travelTimeMinutes
  };

  // Auto-load saved plan + observed data when ready.
  loadPlan();
  function tryLoad() {
    const loaded = loadObservedVillages();
    if (loaded.size) {
      state.villages = loaded;
      classifyAll();
      calculateRecruitmentTargets();
      state.loaded = true;
    }
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', tryLoad);
  else
    setTimeout(tryLoad, 1000);

  console.log('[TW2 War Commander Planner v1.0 loaded] — planning engine only, no game commands');
})();
