/**
 * 11501 普二文組・3D 複習造島計畫 (Island Review Odyssey) 主應用邏輯
 */

(function () {
  const STORAGE_KEY = "nssh_11501_island_review_v1";
  const CUSTOM_EXAM_KEY = "nssh_11501_custom_exam_v1";
  const CUSTOM_SPRITES_KEY = "nssh_11501_custom_sprites_v1";
  const DATA = window.ISLAND_DATA;

  function restoreLocalExamAndSprites() {
    try {
      const spRaw = localStorage.getItem(CUSTOM_SPRITES_KEY);
      if (spRaw && window.PANTHER_3D_SPRITES) {
        const sp = JSON.parse(spRaw);
        Object.assign(window.PANTHER_3D_SPRITES, sp);
      }
    } catch (e) {}

    try {
      const exRaw = localStorage.getItem(CUSTOM_EXAM_KEY);
      if (!exRaw) return;
      const cfg = JSON.parse(exRaw);
      if (cfg && cfg.meta) Object.assign(DATA.meta, cfg.meta);
      if (Array.isArray(cfg.islands) && cfg.islands.length > 0) DATA.islands = cfg.islands;
      if (Array.isArray(cfg.calendarDays) && cfg.calendarDays.length > 0) DATA.calendarDays = cfg.calendarDays;
      if (cfg.defaultSchedule && typeof cfg.defaultSchedule === "object") DATA.defaultSchedule = cfg.defaultSchedule;
    } catch (e) {}
  }

  restoreLocalExamAndSprites();

  let state = loadState();
  let sceneManager = null;
  let activeIslandId = null;
  let activeQuizCtx = null; // { islandId, nodeId, answers: {} }
  let activeEditCtx = null; // { islandId, nodeId }
  let activeEncounterCtx = null;
  let panelAllExpanded = false;
  let activeLifeTab = "builder"; // builder | backpack | intel
  let activeIntelFilter = "all";
  let activeAdminTab = "gallery"; // gallery | exam
  let adminGallerySex = "m";
  let adminSubjectIdx = 0;
  let nearIslandRef = null;
  let pomodoroMins = 25;
  let pomodoroSecs = 25 * 60;
  let pomodoroTotalSecs = 25 * 60;
  let pomodoroPhase = "focus";
  let pomodoroTimerId = null;
  let pomodoroTargetNodeId = null;
  let focusDistractions = 0;
  let focusOverlayOpen = false;
  let lastDanceRewardAt = 0;
  const celebratedIslands = new Set();
  let celebratedInitDone = false;
  let photoCountdownPreview = false;
  let autoCountdownFx = false;

  let activeLifeState = null;
  const activityCooldownAt = {};
  let arcadeTab = "race";
  let arcadeCard = null;
  let arcadeSelectedLane = 0;
  let arcadeSelectedBet = 3;
  let arcadeSlotState = { spinning: false, reels: ["👑", "🏆", "📚"], lastResult: null };
  let arcadeLastRaceResult = null;
  let arcadeDoubleUpState = null;
  let arcadeRaceActive = null;
  let arcadeRouletteState = {
    spinning: false,
    betType: "red",
    straightNum: 1,
    betAmount: 3,
    rotationDeg: 0,
    pendingOutcome: null,
    lastResult: null,
    timers: []
  };
  let arcadeBjState = {
    phase: "idle",
    bet: 3,
    doubled: false,
    deck: [],
    playerHand: [],
    dealerHand: [],
    result: null
  };
  let arcadeMemoryState = {
    phase: "idle",
    mode: "study",
    cards: [],
    flippedIndices: [],
    locked: false,
    moves: 0,
    matchedPairs: 0,
    result: null,
    timers: []
  };

  const BGM_TRACKS = {
    island_day: { id: "island_day", label: "晴空海島", src: "assets/audio/bgm_island_day.m4a?v=10" },
    cafe_chill: { id: "cafe_chill", label: "海風咖啡", src: "assets/audio/bgm_cafe_chill.m4a?v=10" },
    focus_lofi: { id: "focus_lofi", label: "深度 Lo-Fi", src: "assets/audio/bgm_focus_lofi.m4a?v=10" },
    night_study: { id: "night_study", label: "夜讀星海", src: "assets/audio/bgm_night_study.m4a?v=10" }
  };
  const BGM_TRACK_ORDER = ["auto", "island_day", "cafe_chill", "focus_lofi", "night_study"];
  const bgmPlayers = {};
  let currentBgmTrackId = null;
  let bgmFadeInterval = null;
  let audioUnlocked = false;
  let sfxAudioCtx = null;

  /* ==================== 自訂複習日與情報收集輔助 ==================== */
  function makeDayEntryForDate(dateStr, examStartIso, isExtra = false) {
    const dayNames = ["日", "一", "二", "三", "四", "五", "六"];
    const dt = new Date(`${dateStr}T00:00:00+08:00`);
    const exDt = new Date(`${examStartIso}T00:00:00+08:00`);
    if (Number.isNaN(dt.getTime()) || Number.isNaN(exDt.getTime())) return null;
    const dow = dt.getDay();
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const dd = String(dt.getDate()).padStart(2, "0");
    const offset = Math.round((exDt - dt) / 86400000);
    const countdown = offset > 0 ? `倒數 ${offset} 天` : offset === 0 ? "段考當天" : "自訂複習";
    if (dow === 0 || dow === 6) {
      return {
        date: dateStr,
        label: `${mm}/${dd} (${dayNames[dow]})`,
        phase: isExtra ? "✨ 自訂加排週末複習日" : offset <= 4 ? "☀️ 週末雙時段｜考前總檢" : "☀️ 週末雙時段｜衝刺深耕",
        countdown,
        isExam: false,
        isWeekend: true,
        isExtra,
        dayType: "weekend",
        slots: [
          { id: "am", label: "☀️ 上午 09:00–12:00", mins: 180, defaultOn: true },
          { id: "pm", label: "🌤️ 下午 14:00–17:00", mins: 180, defaultOn: true },
          { id: "night", label: "🌙 晚間 19:30–21:00", mins: 90, defaultOn: false }
        ]
      };
    }
    if (dow === 1 || dow === 2 || dow === 4) {
      return {
        date: dateStr,
        label: `${mm}/${dd} (${dayNames[dow]})`,
        phase: isExtra ? "✨ 自訂加排平日晚自習" : offset === 1 ? "🏫 晚自習考前定錨（早點休息）" : "🏫 晚自習日｜夜間累積",
        countdown,
        isExam: false,
        isWeekend: false,
        isExtra,
        dayType: "mon_tue_thu",
        slots: [
          { id: "study", label: "🏫 晚自習 18:40–20:25", mins: 105, defaultOn: true },
          { id: "home", label: "🌙 返家 21:00–21:50", mins: 50, defaultOn: false }
        ]
      };
    }
    return {
      date: dateStr,
      label: `${mm}/${dd} (${dayNames[dow]})`,
      phase: isExtra ? "✨ 自訂加排彈性複習日" : "🎧 週三/五彈性｜補習/自主",
      countdown,
      isExam: false,
      isWeekend: false,
      isExtra,
      dayType: "wed_fri",
      slots: [
        { id: "flex", label: "🌙 夜間彈性 20:00–21:00", mins: 60, defaultOn: true },
        { id: "extra", label: "✨ 空檔加碼 +30m", mins: 30, defaultOn: false }
      ]
    };
  }

  function getActiveCalendarDays(cfgOverride) {
    const cfg = cfgOverride !== undefined ? cfgOverride : typeof state !== "undefined" && state ? state.customReviewConfig : null;
    if (!cfg) return DATA.calendarDays;

    const defaultExamStart = (DATA.meta && DATA.meta.examDates && DATA.meta.examDates[0]) || "2026-12-01";
    const defaultExamEnd = (DATA.meta && DATA.meta.examDates && DATA.meta.examDates[DATA.meta.examDates.length - 1]) || defaultExamStart;
    const defaultStart = (DATA.meta && DATA.meta.startDate) || (DATA.calendarDays[0] && DATA.calendarDays[0].date) || "2026-11-17";

    const examStart = cfg.examStartDate || defaultExamStart;
    const examEnd = cfg.examEndDate && cfg.examEndDate >= examStart ? cfg.examEndDate : cfg.examStartDate ? examStart : defaultExamEnd;
    const start = cfg.startDate || defaultStart;

    let baseDays;
    if (!cfg.startDate && !cfg.examStartDate && !cfg.examEndDate) {
      baseDays = DATA.calendarDays.map((d) => ({ ...d, slots: (d.slots || []).map((s) => ({ ...s })) }));
    } else {
      const sDt = new Date(`${start}T00:00:00+08:00`);
      const eDt = new Date(`${examStart}T00:00:00+08:00`);
      const diffDays = Number.isNaN(sDt.getTime()) || Number.isNaN(eDt.getTime())
        ? 14
        : Math.max(3, Math.min(45, Math.round((eDt - sDt) / 86400000)));
      baseDays = generateReviewCalendarDays(examStart, examEnd, (DATA.meta && DATA.meta.examName) || "第二次段考", diffDays);
    }

    const byDate = new Map();
    baseDays.forEach((d) => byDate.set(d.date, { ...d }));

    (cfg.extraDates || []).forEach((dStr) => {
      if (!dStr || byDate.has(dStr)) return;
      const extraEntry = makeDayEntryForDate(dStr, examStart, true);
      if (extraEntry) byDate.set(dStr, extraEntry);
    });

    const excluded = new Set(cfg.excludedDates || []);
    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        ...d,
        isRestDay: !d.isExam && excluded.has(d.date)
      }));
  }

  function getActiveExamDates() {
    const cfg = typeof state !== "undefined" && state ? state.customReviewConfig : null;
    if (cfg && cfg.examStartDate) {
      return cfg.examEndDate && cfg.examEndDate > cfg.examStartDate
        ? [cfg.examStartDate, cfg.examEndDate]
        : [cfg.examStartDate];
    }
    return (DATA.meta && Array.isArray(DATA.meta.examDates) && DATA.meta.examDates) || ["2026-12-01", "2026-12-02"];
  }

  /* ==================== 狀態初始化與存取 ==================== */
  function createDefaultDaySlots(cfgOverride = null) {
    const daySlots = {};
    getActiveCalendarDays(cfgOverride).forEach((d) => {
      const slotMap = {};
      (d.slots || []).forEach((s) => {
        slotMap[s.id] = Boolean(s.defaultOn);
      });
      daySlots[d.date] = slotMap;
    });
    return daySlots;
  }

  function createDefaultState() {
    const nodeProgress = {};
    const nodePomodoros = {};
    DATA.islands.forEach((island) => {
      island.nodes.forEach((node) => {
        nodePomodoros[node.id] = 0;
        nodeProgress[node.id] = {
          checked: node.checklist.map(() => false),
          proficiency: "none",
          quizPassed: false,
          quizBestScore: 0,
          note: "",
          customTitle: "",
          customSections: ""
        };
      });
    });

    const schedule = {};
    const customDayMins = {};
    getActiveCalendarDays(null).forEach((d) => {
      schedule[d.date] = Array.isArray(DATA.defaultSchedule[d.date])
        ? [...DATA.defaultSchedule[d.date]]
        : [];
      customDayMins[d.date] = null;
    });

    const catHearts = {};
    const catQuoteIdx = {};
    DATA.islands.forEach((isl) => {
      catHearts[isl.id] = 0;
      catQuoteIdx[isl.id] = 0;
    });

    return {
      student: {
        className: "普二速（文組）",
        seatNo: "",
        name: ""
      },
      nodeProgress,
      nodePomodoros,
      schedule,
      daySlots: createDefaultDaySlots(null),
      customDayMins,
      customReviewConfig: null,
      dailyDone: {},
      checkinDates: [],
      ownedBuildings: [],
      backpack: [],
      collectedIntel: [],
      unlockedAchievements: [],
      wrongBank: [],
      pantherSex: "m",
      gasUrl: (DATA.meta && DATA.meta.defaultGasUrl) || "",
      audio: {
        enabled: true,
        volume: 0.38,
        manualTrack: "auto"
      },
      lifeStats: {
        focusCompleted: 0,
        focusMinutes: 0,
        fishCaught: 0,
        activitiesDone: {}
      },
      catStats: {
        hearts: catHearts,
        quoteIdx: catQuoteIdx,
        spentFish: 0,
        bonusFish: 0,
        walkSteps: 0,
        walkCombo: 0,
        atmosphere: "day"
      },
      arcadeStats: {
        dateKey: "",
        tickets: 3,
        dailyNetWin: 0,
        luckyStars: 0,
        totalRaces: 0,
        totalWins: 0,
        doubleUpsWon: 0,
        ownedRewards: [],
        equippedRewards: []
      }
    };
  }

  function loadState() {
    const base = createDefaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);

      if (parsed.student) base.student = { ...base.student, ...parsed.student };
      if (parsed.nodeProgress) {
        Object.keys(base.nodeProgress).forEach((nodeId) => {
          const saved = parsed.nodeProgress[nodeId];
          if (!saved) return;
          const expectedLen = base.nodeProgress[nodeId].checked.length;
          const checked = Array.isArray(saved.checked)
            ? base.nodeProgress[nodeId].checked.map((_, i) => Boolean(saved.checked[i]))
            : base.nodeProgress[nodeId].checked;
          base.nodeProgress[nodeId] = {
            ...base.nodeProgress[nodeId],
            ...saved,
            checked: checked.slice(0, expectedLen)
          };
        });
      }
      if (parsed.nodePomodoros) base.nodePomodoros = { ...base.nodePomodoros, ...parsed.nodePomodoros };
      if (parsed.customReviewConfig && typeof parsed.customReviewConfig === "object") {
        base.customReviewConfig = {
          startDate: parsed.customReviewConfig.startDate || "",
          examStartDate: parsed.customReviewConfig.examStartDate || "",
          examEndDate: parsed.customReviewConfig.examEndDate || "",
          excludedDates: Array.isArray(parsed.customReviewConfig.excludedDates) ? [...new Set(parsed.customReviewConfig.excludedDates)] : [],
          extraDates: Array.isArray(parsed.customReviewConfig.extraDates) ? [...new Set(parsed.customReviewConfig.extraDates)] : []
        };
      }
      const activeDays = getActiveCalendarDays(base.customReviewConfig);
      base.daySlots = { ...createDefaultDaySlots(base.customReviewConfig), ...base.daySlots };
      if (parsed.schedule) {
        activeDays.forEach((d) => {
          const date = d.date;
          if (!Array.isArray(base.schedule[date])) {
            base.schedule[date] = Array.isArray(DATA.defaultSchedule[date]) ? [...DATA.defaultSchedule[date]] : [];
          }
          if (Array.isArray(parsed.schedule[date])) {
            base.schedule[date] = parsed.schedule[date].filter((id) => Boolean(findNode(id)));
          }
          if (!(date in base.customDayMins)) base.customDayMins[date] = null;
        });
      }
      if (parsed.daySlots) {
        activeDays.forEach((d) => {
          const date = d.date;
          if (parsed.daySlots[date]) {
            base.daySlots[date] = { ...(base.daySlots[date] || {}), ...parsed.daySlots[date] };
          }
        });
      }
      if (parsed.customDayMins) base.customDayMins = { ...base.customDayMins, ...parsed.customDayMins };
      if (parsed.dailyDone && typeof parsed.dailyDone === "object") base.dailyDone = { ...parsed.dailyDone };
      if (Array.isArray(parsed.checkinDates)) base.checkinDates = [...new Set(parsed.checkinDates)];
      if (Array.isArray(parsed.ownedBuildings)) base.ownedBuildings = [...new Set(parsed.ownedBuildings)];
      if (Array.isArray(parsed.backpack)) base.backpack = [...new Set(parsed.backpack)];
      if (Array.isArray(parsed.collectedIntel)) {
        const validIntel = new Set((DATA.intelItems || []).map((it) => it.id));
        base.collectedIntel = [...new Set(parsed.collectedIntel)].filter((id) => validIntel.has(id));
      }
      if (Array.isArray(parsed.unlockedAchievements)) {
        base.unlockedAchievements = [...new Set(parsed.unlockedAchievements)];
      }
      if (Array.isArray(parsed.wrongBank)) {
        const seenWrong = new Set();
        base.wrongBank = parsed.wrongBank
          .filter((item) => {
            if (!item || typeof item.nodeId !== "string" || typeof item.qIdx !== "number") return false;
            const found = findNode(item.nodeId);
            if (!found || !Array.isArray(found.node.quiz) || item.qIdx < 0 || item.qIdx >= found.node.quiz.length) return false;
            const key = `${item.nodeId}::${item.qIdx}`;
            if (seenWrong.has(key)) return false;
            seenWrong.add(key);
            return true;
          })
          .map((item) => ({ nodeId: item.nodeId, qIdx: item.qIdx }));
      }
      if (parsed.pantherSex === "f" || parsed.pantherSex === "m") base.pantherSex = parsed.pantherSex;
      if (typeof parsed.gasUrl === "string" && parsed.gasUrl.trim()) {
        base.gasUrl = parsed.gasUrl.trim();
      } else if (DATA.meta && DATA.meta.defaultGasUrl) {
        base.gasUrl = DATA.meta.defaultGasUrl;
      }
      if (parsed.catStats && typeof parsed.catStats === "object") {
        base.catStats = {
          ...base.catStats,
          ...parsed.catStats,
          hearts: { ...base.catStats.hearts, ...(parsed.catStats.hearts || {}) },
          quoteIdx: { ...base.catStats.quoteIdx, ...(parsed.catStats.quoteIdx || {}) }
        };
      }
      if (parsed.audio && typeof parsed.audio === "object") {
        base.audio = {
          enabled: parsed.audio.enabled !== false,
          volume: typeof parsed.audio.volume === "number" ? Math.max(0, Math.min(1, parsed.audio.volume)) : 0.38,
          manualTrack: typeof parsed.audio.manualTrack === "string" ? parsed.audio.manualTrack : "auto"
        };
      }
      if (parsed.lifeStats && typeof parsed.lifeStats === "object") {
        base.lifeStats = {
          focusCompleted: Number(parsed.lifeStats.focusCompleted) || 0,
          focusMinutes: Number(parsed.lifeStats.focusMinutes) || 0,
          fishCaught: Number(parsed.lifeStats.fishCaught) || 0,
          activitiesDone:
            parsed.lifeStats.activitiesDone && typeof parsed.lifeStats.activitiesDone === "object"
              ? { ...parsed.lifeStats.activitiesDone }
              : {}
        };
      }
      if (parsed.arcadeStats && typeof parsed.arcadeStats === "object") {
        const a = parsed.arcadeStats;
        base.arcadeStats = {
          dateKey: typeof a.dateKey === "string" ? a.dateKey : "",
          tickets: typeof a.tickets === "number" ? Math.max(0, Math.min(20, a.tickets)) : 3,
          dailyNetWin: Number(a.dailyNetWin) || 0,
          luckyStars: Math.max(0, Number(a.luckyStars) || 0),
          totalRaces: Number(a.totalRaces) || 0,
          totalWins: Number(a.totalWins) || 0,
          doubleUpsWon: Number(a.doubleUpsWon) || 0,
          ownedRewards: Array.isArray(a.ownedRewards) ? [...new Set(a.ownedRewards)] : [],
          equippedRewards: Array.isArray(a.equippedRewards) ? [...new Set(a.equippedRewards)] : []
        };
      }
    } catch (err) {
      console.warn("Failed to parse saved state, using defaults:", err);
    }
    return base;
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn("LocalStorage save error:", err);
    }
  }

  /* ==================== 工具查詢與進度計算 ==================== */
  function findIsland(islandId) {
    return DATA.islands.find((isl) => isl.id === islandId) || null;
  }

  function findNode(nodeId) {
    for (const island of DATA.islands) {
      const node = island.nodes.find((n) => n.id === nodeId);
      if (node) return { island, node };
    }
    return null;
  }

  function getNodeDisplayTitle(node) {
    const p = state.nodeProgress[node.id];
    return p && p.customTitle ? p.customTitle : node.title;
  }

  function stripDuplicateCodePrefix(code, title) {
    const cleanCode = code.replace(" ⚠️", "").trim();
    if (title.startsWith(`${cleanCode}：`)) return title.slice(cleanCode.length + 1).trim();
    if (title.startsWith(`${cleanCode} `)) return title.slice(cleanCode.length + 1).trim();
    if (title.startsWith(`${cleanCode}〈`)) return title.slice(cleanCode.length).trim();
    return title;
  }

  function getNodeDisplaySections(node) {
    const p = state.nodeProgress[node.id];
    return p && p.customSections ? p.customSections : node.sections;
  }

  function getNodeStatus(islandId, nodeId) {
    const found = findNode(nodeId);
    const p = state.nodeProgress[nodeId];
    if (!found || !p) {
      return { percent: 0, conquered: false, checkedCount: 0, totalChecks: 0, quizPassed: false, proficiency: "none" };
    }
    const totalChecks = found.node.checklist.length;
    const checkedCount = p.checked.filter(Boolean).length;
    const checkRatio = totalChecks > 0 ? checkedCount / totalChecks : 0;
    const percent = Math.round(checkRatio * 70 + (p.quizPassed ? 30 : 0));
    const conquered = checkedCount === totalChecks && p.quizPassed;
    return {
      percent,
      conquered,
      checkedCount,
      totalChecks,
      quizPassed: p.quizPassed,
      proficiency: p.proficiency
    };
  }

  function getIslandStats(island) {
    let totalPct = 0;
    let conqueredCount = 0;
    island.nodes.forEach((n) => {
      const st = getNodeStatus(island.id, n.id);
      totalPct += st.percent;
      if (st.conquered) conqueredCount += 1;
    });
    const avgPercent = Math.round(totalPct / Math.max(island.nodes.length, 1));
    return {
      avgPercent,
      conqueredCount,
      totalNodes: island.nodes.length,
      allConquered: conqueredCount === island.nodes.length
    };
  }

  function getGlobalStats() {
    let totalNodes = 0;
    let conqueredNodes = 0;
    let totalPctSum = 0;
    let quizPassedCount = 0;
    let masterCount = 0;
    let weakCount = 0;
    let totalChecked = 0;

    DATA.islands.forEach((isl) => {
      isl.nodes.forEach((n) => {
        totalNodes += 1;
        const st = getNodeStatus(isl.id, n.id);
        totalPctSum += st.percent;
        totalChecked += st.checkedCount;
        if (st.conquered) conqueredNodes += 1;
        if (st.quizPassed) quizPassedCount += 1;
        if (st.proficiency === "master") masterCount += 1;
        if (st.proficiency === "weak") weakCount += 1;
      });
    });

    const bonusFish = (state.catStats && state.catStats.bonusFish) || 0;
    const earnedFish = 3 + totalChecked * 2 + quizPassedCount * 5 + bonusFish;
    const spentFish = (state.catStats && state.catStats.spentFish) || 0;
    const availableFish = Math.max(0, earnedFish - spentFish);

    return {
      totalNodes,
      conqueredNodes,
      overallPercent: Math.round(totalPctSum / Math.max(totalNodes, 1)),
      quizPassedCount,
      masterCount,
      weakCount,
      availableFish
    };
  }

  function handleCatInteraction(islandId, useFish = false) {
    const island = findIsland(islandId);
    if (!island || !island.guardianCat) return;

    if (useFish) {
      const stats = getGlobalStats();
      if (stats.availableFish < 1) {
        showToast("🐟 小魚乾不足囉！多勾選複習考點 (+2🐟) 或通過測驗 (+5🐟) 就能獲得！");
        return;
      }
      state.catStats.spentFish = (state.catStats.spentFish || 0) + 1;
      state.catStats.hearts[islandId] = (state.catStats.hearts[islandId] || 0) + 3;
      showToast(`🐟 餵食成功！${island.guardianCat.name} 超開心 (+3 ❤️)`);
    } else {
      state.catStats.hearts[islandId] = (state.catStats.hearts[islandId] || 0) + 1;
      showToast(`🐾 摸了摸 ${island.guardianCat.name} (+1 ❤️)`);
    }

    const quotes = island.guardianCat.quotes || [];
    let spokenQuote = "";
    if (quotes.length > 0) {
      const curIdx = state.catStats.quoteIdx[islandId] || 0;
      spokenQuote = quotes[curIdx % quotes.length];
      state.catStats.quoteIdx[islandId] = (curIdx + 1) % quotes.length;
    }

    playSfx(useFish ? "catch" : "meow");
    saveState();
    renderGlobalHUD();
    if (sceneManager) {
      sceneManager.triggerCatCelebration(islandId);
      if (spokenQuote && typeof sceneManager.showCatSpeech === "function") {
        sceneManager.showCatSpeech(islandId, `${island.guardianCat.emoji || "🐱"} ${island.guardianCat.name}：${spokenQuote}`, 5.2);
      }
    }
    if (activeIslandId === islandId) {
      renderIslandPanel(island);
    }
  }

  function resolveEffectiveAtmosphere(mode) {
    const raw = mode || (state.catStats && state.catStats.atmosphere) || "day";
    if (raw !== "auto") return raw;
    const hr = new Date().getHours();
    if (hr >= 6 && hr <= 15) return "day";
    if (hr >= 16 && hr <= 18) return "sunset";
    return "night";
  }

  function updateAtmosphereButton() {
    const btn = document.getElementById("atmosphere-toggle-btn");
    if (!btn) return;
    const labels = {
      auto: "🕰️ 自動天色",
      day: "☀️ 晴空海域",
      sunset: "🌅 魔法夕陽",
      night: "🌌 星夜螢光海"
    };
    const mode = (state.catStats && state.catStats.atmosphere) || "day";
    btn.textContent = labels[mode] || labels.day;
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("is-visible");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el.classList.remove("is-visible");
    }, 2600);
  }

  /* ==================== 頂部狀態列與快速傳送列 ==================== */
  function formatExamMmDdRange() {
    const dates = getActiveExamDates();
    const sorted = [...dates].sort();
    const fmt = (iso) => {
      const parts = String(iso).split("-");
      return parts.length === 3 ? `${parts[1]}/${parts[2]}` : iso;
    };
    return sorted.length > 1 && sorted[0] !== sorted[sorted.length - 1]
      ? `${fmt(sorted[0])}–${fmt(sorted[sorted.length - 1])}`
      : fmt(sorted[0]);
  }

  function updateCountdown() {
    const el = document.getElementById("exam-countdown-text");
    const subEl = document.querySelector(".brand-sub");
    const dates = getActiveExamDates();
    const sorted = [...dates].sort();
    const startIso = sorted[0];
    const endIso = sorted[sorted.length - 1] || startIso;
    const rangeLabel = formatExamMmDdRange();
    const examName = (DATA.meta && DATA.meta.examName) || "第二次段考";

    if (subEl) {
      subEl.textContent = `南山中學${examName}（${rangeLabel}）六科整合節點確認與闖關系統`;
    }
    if (!el) return;

    const now = new Date();
    const examStart = new Date(`${startIso}T08:00:00+08:00`);
    const diffMs = examStart.getTime() - now.getTime();
    if (diffMs <= 0) {
      const examEnd = new Date(`${endIso}T17:00:00+08:00`);
      if (now <= examEnd) {
        el.textContent = `${examName}進行中！(${rangeLabel})`;
      } else {
        el.textContent = `${examName}已圓滿完成 (${rangeLabel})`;
      }
      autoCountdownFx = now <= examEnd;
      if (sceneManager && typeof sceneManager.setCountdownSpecialFX === "function") {
        sceneManager.setCountdownSpecialFX(autoCountdownFx || photoCountdownPreview);
      }
      return;
    }
    const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    el.textContent = `倒數 ${days} 天 (${rangeLabel})`;
    autoCountdownFx = days <= 3;
    if (sceneManager && typeof sceneManager.setCountdownSpecialFX === "function") {
      sceneManager.setCountdownSpecialFX(autoCountdownFx || photoCountdownPreview);
    }
  }

  function getTodayDateStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function getStreakDays() {
    const dates = [...new Set(state.checkinDates || [])].sort();
    if (dates.length === 0) return 0;
    // Count consecutive days ending at today or yesterday (or simply longest recent streak / total signed days)
    let streak = 1;
    for (let i = dates.length - 1; i > 0; i--) {
      const d1 = new Date(dates[i] + "T00:00:00");
      const d2 = new Date(dates[i - 1] + "T00:00:00");
      const diffDays = Math.round((d1 - d2) / 86400000);
      if (diffDays === 1) streak += 1;
      else break;
    }
    return streak;
  }

  /* ==================== 4 軌情境交叉淡入音樂與 Web Audio 音效 ==================== */
  function getDesiredBgmTrack() {
    if (!state.audio || !state.audio.enabled) return null;
    const manual = state.audio.manualTrack || "auto";
    if (manual !== "auto" && BGM_TRACKS[manual]) return manual;
    if (pomodoroTimerId && pomodoroPhase === "focus") return "focus_lofi";
    if (pomodoroTimerId && pomodoroPhase === "break") return "cafe_chill";
    if (activeLifeState && activeLifeState.act) {
      const t = activeLifeState.act.type;
      if (t === "study") return "focus_lofi";
      if (t === "cafe" || t === "lounge" || t === "fishing") return "cafe_chill";
    }
    const atmo = resolveEffectiveAtmosphere((state.catStats && state.catStats.atmosphere) || "day");
    if (atmo === "sunset") return "cafe_chill";
    if (atmo === "night") return "night_study";
    return "island_day";
  }

  function getOrCreateBgmPlayer(trackId) {
    if (bgmPlayers[trackId]) return bgmPlayers[trackId];
    const meta = BGM_TRACKS[trackId];
    if (!meta || typeof Audio !== "function") return null;
    try {
      const audio = new Audio(meta.src);
      audio.loop = true;
      audio.preload = "none";
      audio.volume = 0;
      bgmPlayers[trackId] = audio;
      return audio;
    } catch (e) {
      return null;
    }
  }

  function updateAudioControlsUI() {
    const enabled = Boolean(state.audio && state.audio.enabled);
    const want = getDesiredBgmTrack() || "island_day";
    const meta = BGM_TRACKS[want] || BGM_TRACKS.island_day;
    const hudBtn = document.getElementById("hud-audio-btn");
    const hudIcon = document.getElementById("hud-audio-icon");
    const hudText = document.getElementById("hud-audio-text");
    if (hudBtn) hudBtn.classList.toggle("is-muted", !enabled);
    if (hudIcon) hudIcon.textContent = enabled ? "🔊" : "🔇";
    if (hudText) hudText.textContent = enabled ? meta.label : "靜音中";

    const trackBtn = document.getElementById("focus-audio-track-btn");
    if (trackBtn) {
      const m = (state.audio && state.audio.manualTrack) || "auto";
      trackBtn.textContent = m === "auto"
        ? `🎵 曲目：自動 (${meta.label})`
        : `🎵 曲目：${(BGM_TRACKS[m] && BGM_TRACKS[m].label) || m}`;
    }
    const muteBtn = document.getElementById("focus-mute-btn");
    if (muteBtn) muteBtn.textContent = enabled ? "🔊 音樂開啟" : "🔇 已靜音";
    const slider = document.getElementById("focus-volume-slider");
    if (slider && state.audio) slider.value = String(Math.round((state.audio.volume || 0.38) * 100));
  }

  function syncBgmTrack() {
    updateAudioControlsUI();
    const wantId = getDesiredBgmTrack();
    const targetVol = state.audio && typeof state.audio.volume === "number" ? state.audio.volume : 0.38;

    if (!wantId) {
      if (bgmFadeInterval) {
        clearInterval(bgmFadeInterval);
        bgmFadeInterval = null;
      }
      currentBgmTrackId = null;
      Object.keys(bgmPlayers).forEach((k) => {
        try {
          bgmPlayers[k].volume = 0;
          bgmPlayers[k].pause();
        } catch (e) {}
      });
      return;
    }

    if (!audioUnlocked) return;
    const targetPlayer = getOrCreateBgmPlayer(wantId);
    if (!targetPlayer) return;

    if (wantId === currentBgmTrackId) {
      if (!bgmFadeInterval) targetPlayer.volume = targetVol;
      if (targetPlayer.paused) {
        const p = targetPlayer.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      }
      return;
    }

    currentBgmTrackId = wantId;
    if (bgmFadeInterval) clearInterval(bgmFadeInterval);

    const starts = {};
    Object.keys(bgmPlayers).forEach((k) => {
      starts[k] = bgmPlayers[k].volume || 0;
    });
    if (!(wantId in starts)) starts[wantId] = 0;

    if (targetPlayer.paused) {
      const p = targetPlayer.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    }

    let step = 0;
    const steps = 20;
    bgmFadeInterval = setInterval(() => {
      step += 1;
      const ratio = step / steps;
      Object.keys(bgmPlayers).forEach((k) => {
        const pl = bgmPlayers[k];
        if (!pl) return;
        const v0 = starts[k] || 0;
        if (k === wantId) {
          pl.volume = Math.max(0, Math.min(1, v0 + (targetVol - v0) * ratio));
        } else {
          pl.volume = Math.max(0, Math.min(1, v0 * (1 - ratio)));
          if (step >= steps) {
            pl.volume = 0;
            try {
              pl.pause();
            } catch (e) {}
          }
        }
      });
      if (step >= steps) {
        clearInterval(bgmFadeInterval);
        bgmFadeInterval = null;
      }
    }, 45);
  }

  function playSfx(kind) {
    if (state.audio && !state.audio.enabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!sfxAudioCtx) sfxAudioCtx = new Ctx();
      if (sfxAudioCtx.state === "suspended") sfxAudioCtx.resume().catch(() => {});
      const now = sfxAudioCtx.currentTime;
      const tone = (freq, start, dur, vol = 0.08, type = "sine") => {
        const osc = sfxAudioCtx.createOscillator();
        const gain = sfxAudioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + start);
        gain.gain.setValueAtTime(0.001, now + start);
        gain.gain.exponentialRampToValueAtTime(vol, now + start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
        osc.connect(gain);
        gain.connect(sfxAudioCtx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.02);
      };
      if (kind === "splash") {
        tone(740, 0, 0.09, 0.09, "triangle");
        tone(987, 0.09, 0.14, 0.1, "triangle");
      } else if (kind === "catch") {
        tone(523.25, 0, 0.1, 0.08);
        tone(659.25, 0.08, 0.1, 0.08);
        tone(783.99, 0.16, 0.12, 0.09);
        tone(1046.5, 0.25, 0.22, 0.1);
      } else if (kind === "complete") {
        tone(523.25, 0, 0.18, 0.09);
        tone(659.25, 0.15, 0.18, 0.09);
        tone(783.99, 0.3, 0.2, 0.09);
        tone(1046.5, 0.45, 0.38, 0.11);
      } else if (kind === "whistle") {
        tone(960, 0, 0.14, 0.08, "triangle");
        tone(1280, 0.14, 0.24, 0.1, "triangle");
      } else if (kind === "slot") {
        tone(760, 0, 0.05, 0.06, "square");
        tone(920, 0.04, 0.06, 0.05, "sine");
      } else if (kind === "jackpot") {
        tone(523.25, 0, 0.12, 0.09);
        tone(659.25, 0.09, 0.12, 0.09);
        tone(783.99, 0.18, 0.14, 0.1);
        tone(1046.5, 0.27, 0.18, 0.11);
        tone(1318.5, 0.4, 0.34, 0.12);
      } else if (kind === "meow") {
        const osc = sfxAudioCtx.createOscillator();
        const gain = sfxAudioCtx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(590, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.24);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.085, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        osc.connect(gain);
        gain.connect(sfxAudioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.28);
      } else {
        tone(620, 0, 0.06, 0.05);
      }
    } catch (e) {}
  }

  /* ==================== 深度灰階專注番茄鐘系統 ==================== */
  function populateFocusNodeSelect() {
    const sel = document.getElementById("focus-node-select");
    if (!sel) return;
    const prev = pomodoroTargetNodeId || "";
    const opts = ['<option value="">🌱 自由複習（不指定單元）</option>'];
    DATA.islands.forEach((isl) => {
      isl.nodes.forEach((n) => {
        const title = (state.nodeProgress[n.id] && state.nodeProgress[n.id].customTitle) || n.title;
        opts.push(`<option value="${n.id}">${escapeHtml(isl.subject)} · ${escapeHtml(n.code)} ${escapeHtml(title)}</option>`);
      });
    });
    sel.innerHTML = opts.join("");
    sel.value = prev;
  }

  function updatePomodoroDisplay() {
    const mins = String(Math.floor(pomodoroSecs / 60)).padStart(2, "0");
    const secs = String(pomodoroSecs % 60).padStart(2, "0");
    const isFocusRunning = Boolean(pomodoroTimerId && pomodoroPhase === "focus");
    const isBreakRunning = Boolean(pomodoroTimerId && pomodoroPhase === "break");
    const found = pomodoroTargetNodeId ? findNode(pomodoroTargetNodeId) : null;

    const btn = document.getElementById("pomodoro-btn");
    if (btn) {
      btn.classList.toggle("is-running", Boolean(pomodoroTimerId));
      if (isBreakRunning) {
        btn.textContent = `☕ 休息 ${mins}:${secs}`;
      } else if (isFocusRunning) {
        const tag = found ? `${found.island.subject}${found.node.code}` : "專注中";
        btn.textContent = `🍅 ${tag} ${mins}:${secs}`;
      } else {
        btn.textContent = `🍅 ${mins}:${secs} 專注`;
      }
    }

    const clockEl = document.getElementById("focus-clock-text");
    if (clockEl) clockEl.textContent = `${mins}:${secs}`;
    const ringEl = document.getElementById("focus-ring-fg");
    if (ringEl) {
      const circ = 603.19;
      const ratio = Math.max(0, Math.min(1, pomodoroSecs / Math.max(pomodoroTotalSecs, 1)));
      ringEl.style.strokeDashoffset = String((circ * (1 - ratio)).toFixed(2));
    }
    const badgeEl = document.getElementById("focus-phase-badge");
    if (badgeEl) {
      badgeEl.classList.toggle("is-break", pomodoroPhase === "break");
      badgeEl.textContent = pomodoroPhase === "break" ? "☕ 5 分鐘大腦休息中" : isFocusRunning ? "🍅 深度專注鎖定中" : "🍅 深度專注模式";
    }
    const tgtLabel = document.getElementById("focus-target-label");
    if (tgtLabel) {
      tgtLabel.textContent = pomodoroPhase === "break" ? "放鬆喝水伸展一下" : found ? `${found.island.subject} · ${found.node.code}` : "自由複習衝刺";
    }
    const distEl = document.getElementById("focus-distract-text");
    if (distEl) {
      distEl.classList.toggle("has-distract", focusDistractions > 0);
      distEl.textContent = focusDistractions > 0 ? `👀 切換分頁：${focusDistractions} 次` : "✨ 零分心專注保持中";
    }
    const startBtn = document.getElementById("focus-start-pause-btn");
    if (startBtn) {
      startBtn.textContent = pomodoroTimerId ? "⏸ 暫停倒數" : pomodoroSecs < pomodoroTotalSecs ? "▶ 繼續專注" : "▶ 開始深度專注";
    }
    document.querySelectorAll(".focus-dur-btn").forEach((b) => {
      const m = Number(b.dataset.mins);
      b.classList.toggle("is-active", pomodoroPhase === "focus" && m === pomodoroMins);
      b.disabled = Boolean(pomodoroTimerId);
    });
    const nodeSel = document.getElementById("focus-node-select");
    if (nodeSel) nodeSel.disabled = Boolean(pomodoroTimerId);

    const deepGray = Boolean(isFocusRunning && focusOverlayOpen);
    document.body.classList.toggle("is-focus-mode", deepGray);
    if (sceneManager && typeof sceneManager.setFocusMode === "function") {
      sceneManager.setFocusMode(deepGray);
    }
  }

  function startFocusCountdown() {
    audioUnlocked = true;
    if (pomodoroTimerId) clearInterval(pomodoroTimerId);
    document.getElementById("focus-break-btn")?.classList.add("is-hidden");

    pomodoroTimerId = setInterval(() => {
      pomodoroSecs -= 1;
      if (pomodoroSecs <= 0) {
        clearInterval(pomodoroTimerId);
        pomodoroTimerId = null;

        if (pomodoroPhase === "focus") {
          const baseReward = pomodoroMins >= 45 ? 8 : pomodoroMins >= 25 ? 4 : 2;
          const bonusZero = focusDistractions === 0 ? 1 : 0;
          const totalFish = baseReward + bonusZero;
          pomodoroSecs = pomodoroMins * 60;
          pomodoroTotalSecs = pomodoroSecs;
          state.catStats.bonusFish = (state.catStats.bonusFish || 0) + totalFish;
          if (!state.lifeStats) state.lifeStats = { focusCompleted: 0, focusMinutes: 0, fishCaught: 0, activitiesDone: {} };
          state.lifeStats.focusCompleted = (state.lifeStats.focusCompleted || 0) + 1;
          state.lifeStats.focusMinutes = (state.lifeStats.focusMinutes || 0) + pomodoroMins;
          if (pomodoroTargetNodeId) {
            state.nodePomodoros[pomodoroTargetNodeId] = (state.nodePomodoros[pomodoroTargetNodeId] || 0) + 1;
          }
          awardArcadeTicket((DATA.arcadeConfig && DATA.arcadeConfig.ticketRewards && DATA.arcadeConfig.ticketRewards.pomodoroComplete) || 2, "番茄鐘專注完成", true);
          saveState();
          renderGlobalHUD();
          if (activeIslandId) {
            renderIslandPanel(findIsland(activeIslandId), null, true);
            if (sceneManager) sceneManager.triggerCatCelebration(activeIslandId);
          }
          if (sceneManager) {
            sceneManager.doPantherAction("cheer");
            if (typeof sceneManager._spawnPantherFX === "function") {
              sceneManager._spawnPantherFX(32, ["#ffd32a", "#ff6b81", "#38bdf8", "#1dd1a1", "#ff9ff3"], 0.65);
            }
            if (typeof sceneManager.showCatSpeech === "function") {
              sceneManager.showCatSpeech("panther", `🎉 專注 ${pomodoroMins} 分鐘完成！+${totalFish} 🐟`, 4.6);
            }
          }
          playSfx("complete");
          document.getElementById("focus-break-btn")?.classList.remove("is-hidden");
          showToast(
            `🍅 ${pomodoroMins} 分鐘專注達成！獲得 +${totalFish} 🐟${bonusZero ? "（含零分心獎勵 +1 🐟）" : ""}，建議休息 5 分鐘！`
          );
        } else {
          pomodoroPhase = "focus";
          pomodoroSecs = pomodoroMins * 60;
          pomodoroTotalSecs = pomodoroSecs;
          document.getElementById("focus-break-btn")?.classList.add("is-hidden");
          playSfx("catch");
          showToast("☕ 5 分鐘休息結束，恢復色彩＆活力迎接下一段衝刺！");
        }
        syncBgmTrack();
      }
      updatePomodoroDisplay();
    }, 1000);

    updatePomodoroDisplay();
    syncBgmTrack();
  }

  function pauseFocusCountdown() {
    if (!pomodoroTimerId) return;
    clearInterval(pomodoroTimerId);
    pomodoroTimerId = null;
    updatePomodoroDisplay();
    syncBgmTrack();
    showToast("⏸ 已暫停計時，畫面恢復彩色");
  }

  function resetFocusCountdown() {
    if (pomodoroTimerId) {
      clearInterval(pomodoroTimerId);
      pomodoroTimerId = null;
    }
    pomodoroPhase = "focus";
    focusDistractions = 0;
    pomodoroTotalSecs = pomodoroMins * 60;
    pomodoroSecs = pomodoroTotalSecs;
    document.getElementById("focus-break-btn")?.classList.add("is-hidden");
    updatePomodoroDisplay();
    syncBgmTrack();
  }

  function startBreakCountdown() {
    if (pomodoroTimerId) clearInterval(pomodoroTimerId);
    pomodoroTimerId = null;
    pomodoroPhase = "break";
    pomodoroTotalSecs = 5 * 60;
    pomodoroSecs = 5 * 60;
    startFocusCountdown();
    showToast("☕ 開始 5 分鐘大腦休息（畫面恢復彩色＋播放咖啡輕音樂）");
  }

  function openFocusOverlay(autoStart = false) {
    focusOverlayOpen = true;
    populateFocusNodeSelect();
    document.getElementById("focus-overlay")?.classList.add("is-open");
    if (autoStart && !pomodoroTimerId) {
      startFocusCountdown();
    } else {
      updatePomodoroDisplay();
      syncBgmTrack();
    }
  }

  function minimizeFocusOverlay() {
    focusOverlayOpen = false;
    document.getElementById("focus-overlay")?.classList.remove("is-open");
    updatePomodoroDisplay();
    syncBgmTrack();
    if (pomodoroTimerId) {
      showToast("🍅 番茄鐘已縮小至頂部繼續倒數（背景運行中）");
    }
  }

  function startNodePomodoro(nodeId) {
    pomodoroTargetNodeId = nodeId;
    if (pomodoroTimerId) {
      clearInterval(pomodoroTimerId);
      pomodoroTimerId = null;
    }
    pomodoroPhase = "focus";
    pomodoroMins = 25;
    pomodoroTotalSecs = 25 * 60;
    pomodoroSecs = pomodoroTotalSecs;
    focusDistractions = 0;
    const found = findNode(nodeId);
    openFocusOverlay(true);
    showToast(found ? `🍅 已為「${found.island.subject} ${found.node.code}」啟動深度灰階專注！` : "🍅 已啟動深度專注番茄鐘！");
  }

  function togglePomodoro() {
    openFocusOverlay(false);
  }

  /* ==================== 島嶼生活互動站 ＆ 釣魚小遊戲 ==================== */
  function findLifeActivity(activityId) {
    const list = (DATA && DATA.lifeActivities) || [];
    return list.find((a) => a.id === activityId) || null;
  }

  function renderLifeActionBar() {
    const bar = document.getElementById("life-action-bar");
    if (!bar) return;
    if (!activeLifeState || !activeLifeState.act) {
      bar.classList.remove("is-open");
      return;
    }
    const { act, phase, statusMsg } = activeLifeState;
    const emojiEl = document.getElementById("life-action-emoji");
    const titleEl = document.getElementById("life-action-title");
    const statusEl = document.getElementById("life-action-status");
    const reelBtn = document.getElementById("fishing-reel-btn");
    const againBtn = document.getElementById("fishing-again-btn");
    const focusBtn = document.getElementById("life-start-focus-btn");

    if (emojiEl) emojiEl.textContent = act.emoji || "🐾";
    if (titleEl) titleEl.textContent = act.name;
    if (statusEl) statusEl.textContent = statusMsg || act.emote || act.desc;
    if (reelBtn) reelBtn.classList.toggle("is-hidden", !(act.type === "fishing" && phase === "bite"));
    if (againBtn) againBtn.classList.toggle("is-hidden", !(act.type === "fishing" && (phase === "caught" || phase === "missed")));
    if (focusBtn) focusBtn.classList.toggle("is-hidden", act.type !== "study");
    bar.classList.add("is-open");
  }

  function stopLifeActivityUI(fromScene = false) {
    if (activeLifeState) {
      if (activeLifeState.timerId) clearTimeout(activeLifeState.timerId);
      if (activeLifeState.biteWindowId) clearTimeout(activeLifeState.biteWindowId);
      activeLifeState = null;
    }
    if (!fromScene && sceneManager && typeof sceneManager.stopPantherActivity === "function") {
      sceneManager.stopPantherActivity();
    }
    renderLifeActionBar();
    syncBgmTrack();
  }

  function castFishingLine() {
    if (!activeLifeState || activeLifeState.act.type !== "fishing") return;
    if (activeLifeState.timerId) clearTimeout(activeLifeState.timerId);
    if (activeLifeState.biteWindowId) clearTimeout(activeLifeState.biteWindowId);
    if (sceneManager && typeof sceneManager.setFishingBite === "function") {
      sceneManager.setFishingBite(false);
    }
    activeLifeState.phase = "waiting_bite";
    activeLifeState.statusMsg = "🎣 甩竿下海囉！緊盯紅白浮標等待訊號…";
    renderLifeActionBar();

    const waitMs = 2200 + Math.round(Math.random() * 2400);
    activeLifeState.timerId = setTimeout(() => {
      if (!activeLifeState || activeLifeState.act.type !== "fishing") return;
      activeLifeState.phase = "bite";
      activeLifeState.statusMsg = "❗ 浮標下沉啦！快按「收竿」或空白鍵 (Space)！";
      if (sceneManager && typeof sceneManager.setFishingBite === "function") {
        sceneManager.setFishingBite(true);
      }
      playSfx("splash");
      renderLifeActionBar();

      activeLifeState.biteWindowId = setTimeout(() => {
        if (!activeLifeState || activeLifeState.phase !== "bite") return;
        activeLifeState.phase = "missed";
        activeLifeState.statusMsg = "💨 哎呀慢了一步，魚群溜走了！可按「再拋一竿」";
        if (sceneManager && typeof sceneManager.setFishingBite === "function") {
          sceneManager.setFishingBite(false);
        }
        renderLifeActionBar();
      }, 2500);
    }, waitMs);
  }

  function reelFishingCatch() {
    if (!activeLifeState || activeLifeState.act.type !== "fishing" || activeLifeState.phase !== "bite") return;
    if (activeLifeState.biteWindowId) clearTimeout(activeLifeState.biteWindowId);
    if (sceneManager && typeof sceneManager.setFishingBite === "function") {
      sceneManager.setFishingBite(false);
    }
    const r = Math.random();
    const catchItem =
      r < 0.08
        ? { label: "🏆 黃金旗魚王", fish: 6 }
        : r < 0.28
          ? { label: "🐡 幸運刺河豚", fish: 4 }
          : r < 0.72
            ? { label: "🐠 繽紛島嶼鯛", fish: 3 }
            : { label: "🐟 銀鱗鮮沙丁", fish: 2 };

    state.catStats.bonusFish = (state.catStats.bonusFish || 0) + catchItem.fish;
    if (!state.lifeStats) state.lifeStats = { focusCompleted: 0, focusMinutes: 0, fishCaught: 0, activitiesDone: {} };
    state.lifeStats.fishCaught = (state.lifeStats.fishCaught || 0) + 1;
    state.lifeStats.activitiesDone.fishing = (state.lifeStats.activitiesDone.fishing || 0) + 1;
    saveState();
    renderGlobalHUD();
    playSfx("catch");
    activeLifeState.phase = "caught";
    activeLifeState.statusMsg = `🎉 釣獲【${catchItem.label}】！小魚乾 +${catchItem.fish} 🐟（累計釣魚 ${state.lifeStats.fishCaught} 條）`;
    renderLifeActionBar();
    showToast(`🎣 太棒了！釣到 ${catchItem.label}，獲得 +${catchItem.fish} 🐟 小魚乾！`);
  }

  function triggerLifeActivity(activityId) {
    const act = findLifeActivity(activityId);
    if (!act) return;
    audioUnlocked = true;
    stopLifeActivityUI(true);

    if (sceneManager && typeof sceneManager.startPantherActivity === "function") {
      sceneManager.startPantherActivity(activityId, act);
    }
    activeLifeState = {
      activityId,
      act,
      phase: "running",
      timerId: null,
      biteWindowId: null,
      statusMsg: act.emote || act.desc
    };
    syncBgmTrack();

    if (act.type === "fishing") {
      castFishingLine();
      return;
    }

    const now = Date.now();
    const lastAt = activityCooldownAt[act.type] || 0;
    const rewardReady = now - lastAt >= 12000;
    activeLifeState.statusMsg = rewardReady
      ? `${act.emote}（稍候片刻即可獲得 +${act.fishReward || 1} 🐟）`
      : `${act.emote}（愜意體驗中～）`;
    renderLifeActionBar();

    if (rewardReady) {
      const waitMs = Math.min(Number(act.durationSec) || 5, 5) * 1000;
      activeLifeState.timerId = setTimeout(() => {
        if (!activeLifeState || activeLifeState.activityId !== activityId) return;
        activityCooldownAt[act.type] = Date.now();
        const gain = Number(act.fishReward) || 1;
        state.catStats.bonusFish = (state.catStats.bonusFish || 0) + gain;
        if (!state.lifeStats) state.lifeStats = { focusCompleted: 0, focusMinutes: 0, fishCaught: 0, activitiesDone: {} };
        state.lifeStats.activitiesDone[act.type] = (state.lifeStats.activitiesDone[act.type] || 0) + 1;
        saveState();
        renderGlobalHUD();
        playSfx("catch");
        activeLifeState.statusMsg = `✨ 體驗完成！獲得 +${gain} 🐟 小魚乾，可隨時起身或繼續放鬆`;
        renderLifeActionBar();
        showToast(`${act.emoji} 完成「${act.name}」！獲得 +${gain} 🐟 小魚乾！`);
      }, waitMs);
    }
  }

  function renderGlobalHUD() {
    const stats = getGlobalStats();
    const pctEl = document.getElementById("global-progress-text");
    const barEl = document.getElementById("global-progress-fill");
    const flagsEl = document.getElementById("global-flags-text");
    const fishEl = document.getElementById("fish-count-text");
    const intelEl = document.getElementById("intel-count-text");
    const stepsEl = document.getElementById("walk-steps-text");
    const checkinBtn = document.getElementById("nav-checkin-btn");

    if (pctEl) pctEl.textContent = `${stats.overallPercent}%`;
    if (barEl) barEl.style.width = `${stats.overallPercent}%`;
    if (flagsEl) flagsEl.textContent = `${stats.conqueredNodes}/${stats.totalNodes} 🏅`;
    if (fishEl) fishEl.textContent = String(stats.availableFish);
    if (intelEl) intelEl.textContent = `${(state.collectedIntel || []).length}/${(DATA.intelItems || []).length}`;
    if (stepsEl) stepsEl.textContent = `${(state.catStats && state.catStats.walkSteps) || 0} 步`;

    if (checkinBtn) {
      const today = getTodayDateStr();
      const signed = (state.checkinDates || []).includes(today);
      const streak = getStreakDays();
      checkinBtn.textContent = signed ? `✅ 已簽到 (${streak}天)` : `📅 簽到 (${streak}天)`;
    }

    const wrongBtn = document.getElementById("nav-wrong-btn");
    if (wrongBtn) {
      const wCnt = Array.isArray(state.wrongBank) ? state.wrongBank.length : 0;
      wrongBtn.textContent = `📕 錯題特訓 (${wCnt})`;
      wrongBtn.classList.toggle("has-wrong-items", wCnt > 0);
    }

    updatePomodoroDisplay();
    updateAtmosphereButton();
    renderQuickDock();
    if (sceneManager) {
      sceneManager.refreshAllStates();
      sceneManager.syncDecorations(state.ownedBuildings || []);
      sceneManager.syncCollectedIntel(state.collectedIntel || []);

      if (!celebratedInitDone) {
        DATA.islands.forEach((isl) => {
          if (getIslandStats(isl).allConquered) celebratedIslands.add(isl.id);
        });
        celebratedInitDone = true;
      } else {
        DATA.islands.forEach((isl) => {
          const conqueredNow = getIslandStats(isl).allConquered;
          if (conqueredNow && !celebratedIslands.has(isl.id)) {
            celebratedIslands.add(isl.id);
            if (typeof sceneManager.playIslandVictoryOrbit === "function") {
              sceneManager.playIslandVictoryOrbit(isl.id);
            }
            playSfx("complete");
            showToast(`🌟 制霸「${isl.name}」！全島燈塔點亮，守護貓慶祝熱舞中！`);
          } else if (!conqueredNow && celebratedIslands.has(isl.id)) {
            celebratedIslands.delete(isl.id);
          }
        });
      }
    }
  }

  function renderQuickDock() {
    const dock = document.getElementById("island-dock-bar");
    if (!dock) return;

    const overviewActive = activeIslandId === null ? "is-active" : "";
    let html = `<button type="button" class="dock-btn ${overviewActive}" data-dock-island="overview" style="--dock-color: #0ea5e9">
      <span>🌊 群島總覽</span>
    </button>`;

    DATA.islands.forEach((isl) => {
      const st = getIslandStats(isl);
      const isAct = activeIslandId === isl.id ? "is-active" : "";
      const icon = st.allConquered ? "🌟" : "";
      html += `<button type="button" class="dock-btn ${isAct}" data-dock-island="${isl.id}" style="--dock-color: ${isl.colors.primary}">
        <span class="dock-dot"></span>
        <span>${isl.subject} ${icon}(${st.conqueredCount}/${st.totalNodes})</span>
      </button>`;
    });

    html += `<button type="button" class="dock-btn" data-dock-island="arcade" style="--dock-color: #e11d48">
      <span>🎪 遊樂城</span>
    </button>`;

    dock.innerHTML = html;
    dock.querySelectorAll("[data-dock-island]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-dock-island");
        if (target === "overview") {
          closeIslandPanel();
        } else if (target === "arcade") {
          openArcadeModalFromNav();
        } else {
          openIsland(target);
        }
      });
    });
  }

  /* ==================== 右側登島指揮所面板 ==================== */
  function updateCameraModeBtn() {
    const btn = document.getElementById("panther-focus-btn");
    if (!btn || !sceneManager) return;
    btn.textContent = sceneManager.cameraMode === "overview" ? "🐆 跟隨" : "🗺️ 鳥瞰";
  }

  function updateIslandFloatPill() {
    const pill = document.getElementById("island-float-pill");
    const title = document.getElementById("island-float-title");
    if (!pill || !title) return;
    const panelOpen = document.getElementById("island-panel")?.classList.contains("is-open");
    if (activeIslandId && !panelOpen) {
      const isl = findIsland(activeIslandId);
      title.textContent = isl ? `🏝️ ${isl.name}` : "🏝️ 探索島嶼";
      const header = document.querySelector(".top-header");
      if (header) {
        const rect = header.getBoundingClientRect();
        if (rect.bottom > 0) {
          pill.style.top = `${Math.ceil(rect.bottom + 8)}px`;
        }
      }
      pill.classList.add("is-visible");
    } else {
      pill.classList.remove("is-visible");
    }
  }

  function collapseIslandPanelTo3D() {
    document.getElementById("island-panel")?.classList.remove("is-open");
    document.body.classList.remove("has-open-panel");
    updateIslandFloatPill();
    if (sceneManager) {
      sceneManager.focusPanther();
      updateCameraModeBtn();
    }
  }

  function openIsland(islandId, focusNodeId = null, skipFly = false) {
    const island = findIsland(islandId);
    if (!island) return;
    activeIslandId = islandId;
    if (sceneManager && !skipFly) {
      sceneManager.flyToIsland(islandId);
    }
    updateCameraModeBtn();
    renderQuickDock();
    renderIslandPanel(island, focusNodeId);
    document.getElementById("island-panel").classList.add("is-open");
    document.body.classList.add("has-open-panel");
    updateIslandFloatPill();
  }

  function closeIslandPanel() {
    activeIslandId = null;
    document.getElementById("island-panel").classList.remove("is-open");
    document.body.classList.remove("has-open-panel");
    updateIslandFloatPill();
    if (sceneManager) {
      sceneManager.flyToOverview();
    }
    updateCameraModeBtn();
    renderQuickDock();
  }

  function renderIslandPanel(island, focusNodeId = null, preserveScroll = false) {
    const stats = getIslandStats(island);
    const headerEl = document.getElementById("panel-header");
    const bodyEl = document.getElementById("panel-body");
    const prevScrollTop = preserveScroll ? bodyEl.scrollTop : 0;

    // Remember which node cards are currently expanded if preserving state
    const expandedIds = new Set();
    if (preserveScroll) {
      bodyEl.querySelectorAll(".node-card.is-expanded").forEach((el) => {
        expandedIds.add(el.id.replace("node-card-", ""));
      });
    } else if (panelAllExpanded) {
      island.nodes.forEach((n) => expandedIds.add(n.id));
    } else {
      expandedIds.add(focusNodeId || island.nodes[0].id);
    }
    if (focusNodeId) expandedIds.add(focusNodeId);

    const lighthouseBadge = stats.allConquered
      ? `<span style="color:#ffd32a;font-size:13px;">💡 主燈塔已點亮！</span>`
      : `<span style="color:#9ec0db;font-size:12px;">完成全部據點即可點亮島嶼燈塔</span>`;

    headerEl.innerHTML = `
      <div class="panel-header-top">
        <div>
          <span class="panel-subject-tag" style="background:${island.colors.primary}">${island.subject} · ${island.subtitle}</span>
          <h2 class="panel-title">${island.name} ${lighthouseBadge}</h2>
          <p class="panel-meta">任課教師：${island.teacher} ｜ 教材：${island.textbook}</p>
        </div>
        <div class="panel-header-btns">
          <button type="button" class="panther-3d-btn" id="collapse-panel-3d-btn" title="收合清單，用方向盤自由操控南山豹逛島">🕹️ 3D走動</button>
          <button type="button" class="close-btn" id="close-panel-btn" title="返回群島總覽">✕</button>
        </div>
      </div>
      <div class="panel-scope-banner">
        <strong>段考範圍：</strong>${island.scopeSummary}
        <div style="margin-top:3px;color:var(--text-muted);font-size:12px;">${island.description}</div>
      </div>
      <div class="panel-island-progress">
        <span>🏫 校園自強進度榜 <strong>${stats.avgPercent}%</strong></span>
        <div class="panel-progress-bar">
          <div class="panel-progress-fill" style="width:${stats.avgPercent}%"></div>
        </div>
        <span>${stats.conqueredCount}/${stats.totalNodes} 站認證 🏅</span>
      </div>
    `;

    document.getElementById("close-panel-btn").addEventListener("click", closeIslandPanel);
    document.getElementById("collapse-panel-3d-btn")?.addEventListener("click", collapseIslandPanelTo3D);

    bodyEl.innerHTML = "";

    // Guardian Cat Card
    if (island.guardianCat) {
      const cat = island.guardianCat;
      const hearts = (state.catStats && state.catStats.hearts && state.catStats.hearts[island.id]) || 0;
      const qIdx = (state.catStats && state.catStats.quoteIdx && state.catStats.quoteIdx[island.id]) || 0;
      const quote = cat.quotes && cat.quotes.length > 0 ? cat.quotes[qIdx % cat.quotes.length] : "";

      const catCard = document.createElement("div");
      catCard.className = "guardian-cat-card";
      catCard.innerHTML = `
        <div class="cat-card-top">
          <div class="cat-identity">
            <div class="cat-avatar">${cat.emoji || "🐱"}</div>
            <div>
              <div class="cat-name">${escapeHtml(cat.name)}</div>
              <div class="cat-role">${escapeHtml(cat.title)}</div>
            </div>
          </div>
          <span class="cat-hearts">❤️ 好感度 ${hearts}</span>
        </div>
        <div class="cat-quote-bubble">💬 「${escapeHtml(quote)}」</div>
        <div class="cat-actions">
          <button type="button" class="cat-btn" id="pet-cat-btn">🐾 擼貓打氣 (+1 ❤️)</button>
          <button type="button" class="cat-btn feed-btn" id="feed-cat-btn">🐟 餵小魚乾 (-1🐟 / +3 ❤️)</button>
        </div>
      `;
      bodyEl.appendChild(catCard);

      catCard.querySelector("#pet-cat-btn").addEventListener("click", () => handleCatInteraction(island.id, false));
      catCard.querySelector("#feed-cat-btn").addEventListener("click", () => handleCatInteraction(island.id, true));
    }

    // 「校園生活自強不息・走路遇點」控制列 + 展開全部按鈕
    const walkBar = document.createElement("div");
    walkBar.className = "walk-encounter-bar";
    walkBar.innerHTML = `
      <div class="walk-stats-text">
        🎒 <strong>自強不息巡禮</strong> · 已走 ${(state.catStats && state.catStats.walkSteps) || 0} 步 · 連勝 ${(state.catStats && state.catStats.walkCombo) || 0} 🔥
      </div>
      <div class="panel-quick-tools">
        <button type="button" class="primary-btn" id="walk-step-btn" style="padding:6px 11px;font-size:12px;">🚶 走路遇點（知識深化）</button>
        <button type="button" class="small-action-btn" id="toggle-expand-all-btn">${panelAllExpanded ? "📁 收合全部" : "📂 展開全部考點"}</button>
      </div>
    `;
    bodyEl.appendChild(walkBar);

    walkBar.querySelector("#walk-step-btn").addEventListener("click", () => triggerWalkStep(island.id));
    walkBar.querySelector("#toggle-expand-all-btn").addEventListener("click", () => {
      panelAllExpanded = !panelAllExpanded;
      renderIslandPanel(island, null, false);
    });

    island.nodes.forEach((node) => {
      const p = state.nodeProgress[node.id];
      const st = getNodeStatus(island.id, node.id);
      const displayTitle = getNodeDisplayTitle(node);
      const displaySections = getNodeDisplaySections(node);
      const isExpanded = expandedIds.has(node.id);

      const card = document.createElement("div");
      card.className = `node-card ${st.conquered ? "is-conquered" : ""} ${isExpanded ? "is-expanded" : ""}`;
      card.id = `node-card-${node.id}`;

      const flagLabel = st.conquered
        ? "🏅 自強認證完成"
        : st.quizPassed
          ? `✅ 小測驗通過 · ${st.checkedCount}/${st.totalChecks}`
          : `📚 ${st.checkedCount}/${st.totalChecks} 學習點`;

      const profWeakCls = p.proficiency === "weak" ? "active-weak" : "";
      const profOkCls = p.proficiency === "ok" ? "active-ok" : "";
      const profMasterCls = p.proficiency === "master" ? "active-master" : "";

      const checklistHtml = node.checklist
        .map((itemText, idx) => {
          const checked = p.checked[idx];
          return `
            <label class="check-item ${checked ? "is-checked" : ""}">
              <input type="checkbox" data-check-node="${node.id}" data-check-idx="${idx}" ${checked ? "checked" : ""} />
              <span>${escapeHtml(itemText)}</span>
            </label>
          `;
        })
        .join("");

      const pomoDone = (state.nodePomodoros && state.nodePomodoros[node.id]) || 0;
      const pomoEst = Math.max(1, Math.ceil((node.estimatedMins || 40) / 25));
      const inBackpack = (state.backpack || []).includes(node.id);

      card.innerHTML = `
        <div class="node-card-head" data-toggle-node="${node.id}">
          <div>
            <div class="node-title-text">
              <span class="node-code">${escapeHtml(node.code)}</span>${escapeHtml(stripDuplicateCodePrefix(node.code, displayTitle))}
            </div>
            <div class="node-sections">${escapeHtml(displaySections)} · 約 ${node.estimatedMins} 分鐘（🍅×${pomoEst} · 已完成 ${pomoDone} 顆）</div>
          </div>
          <div class="node-badges">
            <span class="flag-status ${st.conquered ? "conquered" : ""}">${flagLabel}</span>
            <span style="font-size:11px;color:var(--text-dim);">進度 ${st.percent}%</span>
          </div>
        </div>
        <div class="node-card-body">
          <div class="node-toolbar">
            <div class="proficiency-group" role="group" aria-label="熟練度自評">
              <button type="button" class="prof-btn ${profWeakCls}" data-prof-node="${node.id}" data-prof-val="weak">🔥 待加強</button>
              <button type="button" class="prof-btn ${profOkCls}" data-prof-node="${node.id}" data-prof-val="ok">☀️ 課堂已懂</button>
              <button type="button" class="prof-btn ${profMasterCls}" data-prof-node="${node.id}" data-prof-val="master">🏅 自強精熟</button>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button type="button" class="small-action-btn" data-pomo-node="${node.id}">🍅 專注</button>
              <button type="button" class="small-action-btn" data-backpack-node="${node.id}" style="${inBackpack ? "border-color:#ffd32a;color:#fef08a;" : ""}">${inBackpack ? "🎒 已收行囊" : "🎒 收進行囊"}</button>
              <button type="button" class="small-action-btn" data-edit-node="${node.id}">✏️ 編輯</button>
            </div>
          </div>

          <div class="checklist-box">
            <div class="checklist-label">🏫 南山自強學習清單・考點筆記檢核（${st.checkedCount}/${st.totalChecks}）</div>
            ${checklistHtml}
          </div>

          <div>
            <div class="checklist-label" style="margin-bottom:5px;">📝 個人複習筆記 / 易錯提醒</div>
            <textarea class="node-note-input" data-note-node="${node.id}" placeholder="紀錄老師補充的考點、易錯字詞或待詢問問題...">${escapeHtml(p.note || "")}</textarea>
          </div>

          <div class="quiz-launch-row">
            <span style="font-size:11.5px;color:var(--text-muted);">
              ${p.quizPassed ? "🏆 已通過據點小測驗！" : "答對據點小測驗（共 " + node.quiz.length + " 題）即可升起金旗"}
            </span>
            <button type="button" class="primary-btn ${p.quizPassed ? "is-passed" : ""}" data-quiz-node="${node.id}">
              ${p.quizPassed ? "🔄 再測一次" : "⚔️ 據點闖關測驗"}
            </button>
          </div>
        </div>
      `;

      bodyEl.appendChild(card);
    });

    // Bind events inside panel
    bodyEl.querySelectorAll("[data-toggle-node]").forEach((head) => {
      head.addEventListener("click", () => {
        const card = head.closest(".node-card");
        card.classList.toggle("is-expanded");
        if (card.classList.contains("is-expanded")) {
          setTimeout(() => card.scrollIntoView({ behavior: "smooth", block: "nearest" }), 40);
        }
      });
    });

    bodyEl.querySelectorAll("[data-check-node]").forEach((cb) => {
      cb.addEventListener("change", (e) => {
        const nid = cb.getAttribute("data-check-node");
        const idx = Number(cb.getAttribute("data-check-idx"));
        const wasChecked = Boolean(state.nodeProgress[nid].checked[idx]);
        state.nodeProgress[nid].checked[idx] = e.target.checked;
        if (!wasChecked && e.target.checked) {
          awardArcadeTicket((DATA.arcadeConfig && DATA.arcadeConfig.ticketRewards && DATA.arcadeConfig.ticketRewards.checkPoint) || 1, "勾選考點", true);
        }
        saveState();
        renderGlobalHUD();
        renderIslandPanel(island, null, true);
      });
    });

    bodyEl.querySelectorAll("[data-prof-node]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nid = btn.getAttribute("data-prof-node");
        const val = btn.getAttribute("data-prof-val");
        state.nodeProgress[nid].proficiency = state.nodeProgress[nid].proficiency === val ? "none" : val;
        saveState();
        renderGlobalHUD();
        renderIslandPanel(island, null, true);
      });
    });

    bodyEl.querySelectorAll("[data-note-node]").forEach((ta) => {
      ta.addEventListener("input", () => {
        const nid = ta.getAttribute("data-note-node");
        state.nodeProgress[nid].note = ta.value;
        saveState();
      });
    });

    bodyEl.querySelectorAll("[data-pomo-node]").forEach((btn) => {
      btn.addEventListener("click", () => {
        startNodePomodoro(btn.getAttribute("data-pomo-node"));
      });
    });

    bodyEl.querySelectorAll("[data-backpack-node]").forEach((btn) => {
      btn.addEventListener("click", () => {
        toggleBackpackNode(btn.getAttribute("data-backpack-node"));
        renderIslandPanel(island, null, true);
      });
    });

    bodyEl.querySelectorAll("[data-quiz-node]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nid = btn.getAttribute("data-quiz-node");
        openQuizModal(island.id, nid);
      });
    });

    bodyEl.querySelectorAll("[data-edit-node]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nid = btn.getAttribute("data-edit-node");
        openEditNodeModal(island.id, nid);
      });
    });

    if (preserveScroll) {
      bodyEl.scrollTop = prevScrollTop;
    } else if (focusNodeId) {
      const targetCard = document.getElementById(`node-card-${focusNodeId}`);
      if (targetCard) {
        setTimeout(() => targetCard.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
      }
    }
  }

  /* ==================== 據點闖關小測驗 ==================== */
  function openQuizModal(islandId, nodeId) {
    const found = findNode(nodeId);
    if (!found) return;
    activeQuizCtx = { islandId, nodeId, answers: {}, submitted: false };

    document.getElementById("quiz-modal-title").textContent = `⚔️ ${getNodeDisplayTitle(found.node)} — 闖關測驗`;
    renderQuizBody();
    document.getElementById("quiz-modal").classList.add("is-open");
  }

  function renderQuizBody() {
    const { nodeId, answers, submitted } = activeQuizCtx;
    const found = findNode(nodeId);
    if (!found) return;
    const body = document.getElementById("quiz-modal-body");

    let html = `<p style="font-size:12.5px;color:var(--text-muted);margin-bottom:14px;">
      作答並全數答對即可為此據點插上 🚩 金旗（共 ${found.node.quiz.length} 題）：
    </p>`;

    let score = 0;
    found.node.quiz.forEach((qObj, qIdx) => {
      const picked = answers[qIdx];
      const isRight = picked === qObj.answer;
      if (submitted && isRight) score += 1;

      const optsHtml = qObj.options
        .map((optText, optIdx) => {
          let cls = "";
          if (!submitted && picked === optIdx) cls = "is-selected";
          if (submitted) {
            if (optIdx === qObj.answer) cls = "is-correct";
            else if (picked === optIdx && picked !== qObj.answer) cls = "is-wrong";
          }
          return `<button type="button" class="quiz-opt-btn ${cls}" data-qidx="${qIdx}" data-oidx="${optIdx}" ${submitted ? "disabled" : ""}>
            ${String.fromCharCode(65 + optIdx)}. ${escapeHtml(optText)}
          </button>`;
        })
        .join("");

      html += `
        <div class="quiz-question-block">
          <div class="quiz-q-title">${qIdx + 1}. ${escapeHtml(qObj.q)}</div>
          <div class="quiz-options">${optsHtml}</div>
          ${submitted ? `<div class="quiz-explain"><strong>${isRight ? "✅ 答對了！" : "❌ 解析："}</strong>${escapeHtml(qObj.explain)}</div>` : ""}
        </div>
      `;
    });

    if (!submitted) {
      const answeredCount = Object.keys(answers).length;
      const ready = answeredCount === found.node.quiz.length;
      html += `
        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="secondary-btn" id="quiz-cancel-btn">暫時離開</button>
          <button type="button" class="primary-btn" id="quiz-submit-btn" ${ready ? "" : "disabled style='opacity:0.5;cursor:not-allowed;'"}>
            提交答案 (${answeredCount}/${found.node.quiz.length})
          </button>
        </div>
      `;
    } else {
      const passed = score === found.node.quiz.length;
      html += `
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px;border-radius:10px;background:${passed ? "rgba(16,185,129,0.18)" : "rgba(245,158,11,0.16)"};">
          <div>
            <strong>${passed ? "🎉 恭喜通關！" : "💪 差一點點！"}</strong>
            <span style="font-size:13px;">本次得分：${score} / ${found.node.quiz.length}</span>
          </div>
          <div style="display:flex;gap:8px;">
            ${!passed ? `<button type="button" class="secondary-btn" id="quiz-retry-btn">🔄 重新挑戰</button>` : ""}
            <button type="button" class="primary-btn is-passed" id="quiz-done-btn">返回島嶼</button>
          </div>
        </div>
      `;
    }

    body.innerHTML = html;

    body.querySelectorAll("[data-qidx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (activeQuizCtx.submitted) return;
        const qIdx = Number(btn.getAttribute("data-qidx"));
        const oIdx = Number(btn.getAttribute("data-oidx"));
        activeQuizCtx.answers[qIdx] = oIdx;
        renderQuizBody();
      });
    });

    const cancelBtn = document.getElementById("quiz-cancel-btn");
    if (cancelBtn) cancelBtn.addEventListener("click", closeQuizModal);

    const submitBtn = document.getElementById("quiz-submit-btn");
    if (submitBtn) {
      submitBtn.addEventListener("click", () => {
        activeQuizCtx.submitted = true;
        let correctCount = 0;
        found.node.quiz.forEach((qObj, idx) => {
          if (activeQuizCtx.answers[idx] === qObj.answer) {
            correctCount += 1;
            clearWrongQuestion(nodeId, idx);
          } else {
            recordWrongQuestion(nodeId, idx);
          }
        });
        const passed = correctCount === found.node.quiz.length;
        const p = state.nodeProgress[nodeId];
        p.quizBestScore = Math.max(p.quizBestScore, correctCount);
        if (passed) {
          p.quizPassed = true;
          if (p.proficiency === "none") p.proficiency = "ok";
          const tGain = (DATA.arcadeConfig && DATA.arcadeConfig.ticketRewards && DATA.arcadeConfig.ticketRewards.quizPass) || 2;
          const gotTicket = awardArcadeTicket(tGain, "通過測驗", true);
          playSfx("catch");
          showToast(`🐾 通過「${found.node.code}」據點測驗！獲得 +5 🐟${gotTicket > 0 ? ` ＋ ${gotTicket} 🎟️ 遊樂券` : ""}！`);
          if (sceneManager) {
            sceneManager.triggerCatCelebration(found.island.id);
          }
        } else {
          showToast("📕 答錯題目已收入「錯題特訓」，可隨時集中複習！");
        }
        saveState();
        renderGlobalHUD();
        if (activeIslandId) renderIslandPanel(findIsland(activeIslandId), nodeId);
        renderQuizBody();
      });
    }

    const retryBtn = document.getElementById("quiz-retry-btn");
    if (retryBtn) {
      retryBtn.addEventListener("click", () => {
        activeQuizCtx.answers = {};
        activeQuizCtx.submitted = false;
        renderQuizBody();
      });
    }

    const doneBtn = document.getElementById("quiz-done-btn");
    if (doneBtn) doneBtn.addEventListener("click", closeQuizModal);
  }

  function closeQuizModal() {
    document.getElementById("quiz-modal").classList.remove("is-open");
    activeQuizCtx = null;
  }

  function recordWrongQuestion(nodeId, qIdx) {
    if (!Array.isArray(state.wrongBank)) state.wrongBank = [];
    const exists = state.wrongBank.some((it) => it.nodeId === nodeId && it.qIdx === qIdx);
    if (!exists) {
      state.wrongBank.push({ nodeId, qIdx });
    }
  }

  function clearWrongQuestion(nodeId, qIdx) {
    if (!Array.isArray(state.wrongBank)) return;
    state.wrongBank = state.wrongBank.filter((it) => !(it.nodeId === nodeId && it.qIdx === qIdx));
  }

  function openWrongDrillModal(useChallenge = false) {
    activeQuizCtx = null;
    const modal = document.getElementById("quiz-modal");
    const titleEl = document.getElementById("quiz-modal-title");
    const bodyEl = document.getElementById("quiz-modal-body");
    if (!modal || !titleEl || !bodyEl) return;

    const bankEntries = (state.wrongBank || [])
      .map((entry) => {
        const found = findNode(entry.nodeId);
        if (!found || !found.node.quiz || !found.node.quiz[entry.qIdx]) return null;
        return {
          nodeId: entry.nodeId,
          qIdx: entry.qIdx,
          found,
          qObj: found.node.quiz[entry.qIdx]
        };
      })
      .filter(Boolean);

    let items = bankEntries.slice(0, 8);
    let isChallenge = false;

    if (items.length === 0 && useChallenge) {
      isChallenge = true;
      const pool = [];
      DATA.islands.forEach((isl) => {
        isl.nodes.forEach((n) => {
          (n.quiz || []).forEach((qObj, qIdx) => {
            pool.push({ nodeId: n.id, qIdx, found: { island: isl, node: n }, qObj });
          });
        });
      });
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      items = pool.slice(0, 3);
    }

    if (items.length === 0) {
      titleEl.textContent = "📕 錯題急救包＆弱點特訓";
      bodyEl.innerHTML = `
        <div class="quiz-question-card" style="text-align:center;padding:24px 16px;">
          <div style="font-size:36px;margin-bottom:8px;">✨🎉</div>
          <div style="font-size:16px;font-weight:900;margin-bottom:6px;">目前錯題本是 0 題！太強了！</div>
          <div style="font-size:13px;color:var(--text-muted);line-height:1.55;margin-bottom:16px;">
            平常在各科據點「闖關測驗」或「走路遇點」答錯的題目，都會自動收錄到這裡方便考前集中搶救。
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;">
            <button type="button" class="primary-btn" id="wrong-challenge-btn">🎲 跨科隨機 3 題保溫挑戰 (+3 🐟)</button>
            <button type="button" class="secondary-btn" id="wrong-empty-close-btn">關閉</button>
          </div>
        </div>
      `;
      modal.classList.add("is-open");
      document.getElementById("wrong-challenge-btn")?.addEventListener("click", () => openWrongDrillModal(true));
      document.getElementById("wrong-empty-close-btn")?.addEventListener("click", closeQuizModal);
      return;
    }

    const drillCtx = {
      isChallenge,
      items,
      answers: {},
      submitted: false
    };

    const renderDrillBody = () => {
      titleEl.textContent = isChallenge
        ? "🎲 跨科 3 題保溫綜合挑戰"
        : `📕 錯題急救包特訓（本次 ${items.length} 題 / 總待清 ${(state.wrongBank || []).length} 題）`;

      const qsHtml = drillCtx.items
        .map((it, idx) => {
          const picked = drillCtx.answers[idx];
          const optsHtml = it.qObj.options
            .map((opt, oIdx) => {
              let cls = "";
              if (picked === oIdx && !drillCtx.submitted) cls = "is-selected";
              if (drillCtx.submitted) {
                if (oIdx === it.qObj.answer) cls = "is-correct";
                else if (picked === oIdx && picked !== it.qObj.answer) cls = "is-wrong";
              }
              return `<button type="button" class="quiz-opt-btn ${cls}" data-drill-q="${idx}" data-drill-o="${oIdx}" ${drillCtx.submitted ? "disabled" : ""}>
                ${String.fromCharCode(65 + oIdx)}. ${escapeHtml(opt)}
              </button>`;
            })
            .join("");

          const explainHtml = drillCtx.submitted
            ? `<div class="quiz-explain"><strong>${picked === it.qObj.answer ? "✅ 訂正成功！" : "💡 解析："}</strong>${escapeHtml(it.qObj.explain)}</div>`
            : "";

          return `
            <div class="quiz-question-card">
              <div class="wrong-quiz-meta">🏝️ ${escapeHtml(it.found.island.subject)} · ${escapeHtml(it.found.node.code)}</div>
              <div class="quiz-q-title">Q${idx + 1}. ${escapeHtml(it.qObj.q)}</div>
              <div class="quiz-options">${optsHtml}</div>
              ${explainHtml}
            </div>
          `;
        })
        .join("");

      const allAnswered = drillCtx.items.every((_, idx) => drillCtx.answers[idx] !== undefined);
      let footerHtml = "";
      if (!drillCtx.submitted) {
        footerHtml = `
          <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:12px;">
            <button type="button" class="secondary-btn" id="drill-cancel-btn">暫時離開</button>
            <button type="button" class="primary-btn" id="drill-submit-btn" ${allAnswered ? "" : "disabled"}>送出特訓批改</button>
          </div>
        `;
      } else {
        const rightCnt = drillCtx.items.filter((it, idx) => drillCtx.answers[idx] === it.qObj.answer).length;
        footerHtml = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-top:14px;">
            <strong>本次答對：${rightCnt} / ${drillCtx.items.length} ${isChallenge ? (rightCnt === drillCtx.items.length ? "🎉 全對挑戰成功！" : "💪 繼續保持手感！") : "（答對題目已移出錯題本）"}</strong>
            <div style="display:flex;gap:8px;">
              ${!isChallenge && (state.wrongBank || []).length > 0 ? '<button type="button" class="secondary-btn" id="drill-next-btn">繼續清空剩餘錯題</button>' : ""}
              <button type="button" class="primary-btn" id="drill-done-btn">完成關閉</button>
            </div>
          </div>
        `;
      }

      bodyEl.innerHTML = qsHtml + footerHtml;

      bodyEl.querySelectorAll("[data-drill-q]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (drillCtx.submitted) return;
          const qIdx = Number(btn.getAttribute("data-drill-q"));
          const oIdx = Number(btn.getAttribute("data-drill-o"));
          drillCtx.answers[qIdx] = oIdx;
          renderDrillBody();
        });
      });

      document.getElementById("drill-cancel-btn")?.addEventListener("click", closeQuizModal);
      document.getElementById("drill-done-btn")?.addEventListener("click", closeQuizModal);
      document.getElementById("drill-next-btn")?.addEventListener("click", () => openWrongDrillModal(false));

      document.getElementById("drill-submit-btn")?.addEventListener("click", () => {
        drillCtx.submitted = true;
        let fixedCount = 0;
        drillCtx.items.forEach((it, idx) => {
          const isRight = drillCtx.answers[idx] === it.qObj.answer;
          if (isRight) {
            fixedCount += 1;
            if (!isChallenge) clearWrongQuestion(it.nodeId, it.qIdx);
          } else {
            recordWrongQuestion(it.nodeId, it.qIdx);
          }
        });

        let fishEarned = 0;
        if (isChallenge) {
          fishEarned = fixedCount === drillCtx.items.length ? 3 : fixedCount > 0 ? 1 : 0;
        } else {
          fishEarned = fixedCount + ((state.wrongBank || []).length === 0 && fixedCount > 0 ? 2 : 0);
        }
        if (fishEarned > 0) {
          state.catStats.bonusFish = (state.catStats.bonusFish || 0) + fishEarned;
        }
        if (fixedCount > 0) {
          awardArcadeTicket((DATA.arcadeConfig && DATA.arcadeConfig.ticketRewards && DATA.arcadeConfig.ticketRewards.wrongDrillFix) || 1, "訂正錯題", true);
        }
        saveState();
        renderGlobalHUD();
        if (fixedCount === drillCtx.items.length) {
          playSfx("complete");
          if (sceneManager && sceneManager._spawnPantherFX) {
            sceneManager._spawnPantherFX(24, ["#ffd32a", "#34d399", "#38bdf8", "#ff9ff3"], 0.55);
          }
          showToast(
            isChallenge
              ? `🎉 跨科保溫挑戰全對！獲得 +${fishEarned} 🐟！`
              : (state.wrongBank || []).length === 0
              ? `🎉 錯題本全部清空！獲得總計 +${fishEarned} 🐟 獎勵！`
              : `✅ 本輪訂正 ${fixedCount} 題，獲得 +${fishEarned} 🐟！`
          );
        } else {
          playSfx(fixedCount > 0 ? "catch" : "tap");
          if (fishEarned > 0) showToast(`📘 成功訂正 ${fixedCount} 題！獲得 +${fishEarned} 🐟！`);
        }
        renderDrillBody();
      });
    };

    modal.classList.add("is-open");
    renderDrillBody();
  }

  /* ==================== 編輯據點標題/說明 ==================== */
  function openEditNodeModal(islandId, nodeId) {
    const found = findNode(nodeId);
    if (!found) return;
    activeEditCtx = { islandId, nodeId };

    document.getElementById("edit-node-title").value = getNodeDisplayTitle(found.node);
    document.getElementById("edit-node-sections").value = getNodeDisplaySections(found.node);
    document.getElementById("edit-node-modal").classList.add("is-open");
  }

  function closeEditNodeModal() {
    document.getElementById("edit-node-modal").classList.remove("is-open");
    activeEditCtx = null;
  }

  /* ==================== 「校園生活自強不息・走路遇點」知識深化系統 ==================== */
  function triggerWalkStep(islandId) {
    state.catStats.walkSteps = (state.catStats.walkSteps || 0) + 15;
    saveState();
    renderGlobalHUD();
    if (sceneManager) {
      sceneManager.stepWalkOnIsland(islandId);
    } else {
      const isl = findIsland(islandId);
      if (isl && isl.nodes.length > 0) {
        openWalkEncounter(islandId, isl.nodes[0].id, "encounter");
      }
    }
  }

  function openWalkEncounter(islandId, nodeId, kind = "encounter") {
    const found = findNode(nodeId);
    if (!found) return;

    const p = state.nodeProgress[nodeId];
    const uncheckedIndices = [];
    found.node.checklist.forEach((_, i) => {
      if (!p.checked[i]) uncheckedIndices.push(i);
    });
    const checkIdx =
      uncheckedIndices.length > 0
        ? uncheckedIndices[Math.floor(Math.random() * uncheckedIndices.length)]
        : Math.floor(Math.random() * found.node.checklist.length);

    const quizIdx = Math.floor(Math.random() * found.node.quiz.length);
    const campusList = DATA.campusEncounters || [{ scene: "🌳 校園自強步道", badge: "走路遇點" }];
    const campus = campusList[Math.floor(Math.random() * campusList.length)];

    activeEncounterCtx = {
      islandId,
      nodeId,
      kind,
      checkIdx,
      quizIdx,
      campus,
      revealed: false,
      recallRated: false,
      quizPicked: null
    };

    document.getElementById("encounter-modal-title").textContent =
      `🐾 ${campus.badge}｜${found.island.subject}・${found.node.code}`;
    renderEncounterBody();
    document.getElementById("encounter-modal").classList.add("is-open");
  }

  function renderEncounterBody() {
    if (!activeEncounterCtx) return;
    const { islandId, nodeId, checkIdx, quizIdx, campus, revealed, recallRated, quizPicked } = activeEncounterCtx;
    const found = findNode(nodeId);
    if (!found) return;

    const body = document.getElementById("encounter-modal-body");
    const targetPoint = found.node.checklist[checkIdx] || found.node.sections;
    const qObj = found.node.quiz[quizIdx] || found.node.quiz[0];
    const catQuote =
      found.island.guardianCat && found.island.guardianCat.quotes
        ? found.island.guardianCat.quotes[quizIdx % found.island.guardianCat.quotes.length]
        : found.node.sections;

    let stage1Html = `
      <div class="encounter-scene-banner">
        <strong>${escapeHtml(campus.scene)}</strong>
        <div style="font-size:12px;color:var(--text-muted);margin-top:3px;">
          🎒 自強貓學員走到了「<strong>${escapeHtml(getNodeDisplayTitle(found.node))}</strong>」知識路標！（目前連勝：${state.catStats.walkCombo || 0} 🔥）
        </div>
      </div>

      <div class="encounter-stage-card">
        <div style="font-size:12px;font-weight:700;color:var(--accent-cyan);margin-bottom:6px;">
          階段一｜🧠 主動回憶（Active Recall）：請先試著在腦中複誦這個考點！
        </div>
        <div style="font-size:14px;font-weight:700;line-height:1.5;color:#fff;">
          「${escapeHtml(targetPoint)}」
        </div>
        ${
          !revealed
            ? `<div style="margin-top:12px;">
                <button type="button" class="primary-btn" id="enc-reveal-btn">👀 翻開守護貓提示核對記憶</button>
              </div>`
            : `<div class="recall-answer-box">
                <div><strong>🐱 守護貓筆記提示：</strong>${escapeHtml(catQuote)}</div>
                <div style="margin-top:4px;font-size:12px;color:var(--text-muted);">單元架構：${escapeHtml(found.node.sections)}</div>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
                <button type="button" class="primary-btn is-passed" id="enc-master-btn" ${recallRated ? "disabled" : ""}>
                  ${recallRated === "master" ? "✅ 已完成回憶並勾選此考點" : "💪 記得很熟（自動勾選考點 +1🐟 +25步）"}
                </button>
                <button type="button" class="secondary-btn" id="enc-need-work-btn" ${recallRated ? "disabled" : ""}>
                  ${recallRated === "weak" ? "📌 已標記待加強" : "📌 還需加深（標記待加強 +15步）"}
                </button>
              </div>`
        }
      </div>
    `;

    const optsHtml = qObj.options
      .map((opt, idx) => {
        let cls = "";
        if (quizPicked !== null) {
          if (idx === qObj.answer) cls = "is-correct";
          else if (idx === quizPicked && quizPicked !== qObj.answer) cls = "is-wrong";
        }
        return `<button type="button" class="quiz-opt-btn ${cls}" data-enc-opt="${idx}" ${quizPicked !== null ? "disabled" : ""}>
          ${String.fromCharCode(65 + idx)}. ${escapeHtml(opt)}
        </button>`;
      })
      .join("");

    let stage2Html = `
      <div class="encounter-stage-card">
        <div style="font-size:12px;font-weight:700;color:var(--accent-gold);margin-bottom:8px;">
          階段二｜🔥 知識深化快問（答對 +1 連勝 Combo ＋ 2 🐟 小魚乾）
        </div>
        <div class="quiz-q-title">${escapeHtml(qObj.q)}</div>
        <div class="quiz-options">${optsHtml}</div>
        ${
          quizPicked !== null
            ? `<div class="quiz-explain">
                <strong>${quizPicked === qObj.answer ? "✅ 深化成功！" : "💡 觀念補充："}</strong>${escapeHtml(qObj.explain)}
              </div>`
            : ""
        }
      </div>
      <div style="display:flex;justify-content:flex-end;gap:10px;">
        <button type="button" class="secondary-btn" id="enc-close-btn">完成這次遇點</button>
        <button type="button" class="primary-btn" id="enc-next-walk-btn">🚶 繼續往前走遇下一點</button>
      </div>
    `;

    body.innerHTML = stage1Html + stage2Html;

    const revealBtn = document.getElementById("enc-reveal-btn");
    if (revealBtn) {
      revealBtn.addEventListener("click", () => {
        activeEncounterCtx.revealed = true;
        renderEncounterBody();
      });
    }

    const masterBtn = document.getElementById("enc-master-btn");
    if (masterBtn) {
      masterBtn.addEventListener("click", () => {
        activeEncounterCtx.recallRated = "master";
        state.nodeProgress[nodeId].checked[checkIdx] = true;
        state.catStats.bonusFish = (state.catStats.bonusFish || 0) + 1;
        state.catStats.walkSteps = (state.catStats.walkSteps || 0) + 25;
        saveState();
        renderGlobalHUD();
        if (activeIslandId === islandId) renderIslandPanel(findIsland(islandId), null, true);
        renderEncounterBody();
        showToast("💪 主動回憶成功！已勾選此考點並獲得 +1 🐟 小魚乾！");
      });
    }

    const weakBtn = document.getElementById("enc-need-work-btn");
    if (weakBtn) {
      weakBtn.addEventListener("click", () => {
        activeEncounterCtx.recallRated = "weak";
        state.nodeProgress[nodeId].proficiency = "weak";
        state.catStats.walkSteps = (state.catStats.walkSteps || 0) + 15;
        saveState();
        renderGlobalHUD();
        if (activeIslandId === islandId) renderIslandPanel(findIsland(islandId), null, true);
        renderEncounterBody();
        showToast("📌 已標記為待加強，夜間減壓排程會優先幫你安排複習！");
      });
    }

    body.querySelectorAll("[data-enc-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const picked = Number(btn.getAttribute("data-enc-opt"));
        activeEncounterCtx.quizPicked = picked;
        if (picked === qObj.answer) {
          state.catStats.walkCombo = (state.catStats.walkCombo || 0) + 1;
          state.catStats.bonusFish = (state.catStats.bonusFish || 0) + 2;
          clearWrongQuestion(nodeId, quizIdx);
          playSfx("catch");
          if (sceneManager) sceneManager.triggerCatCelebration(islandId);
          showToast(`🔥 自強連勝 ${state.catStats.walkCombo}！獲得 +2 🐟 小魚乾！`);
        } else {
          state.catStats.walkCombo = 0;
          recordWrongQuestion(nodeId, quizIdx);
          showToast("💡 已收錄至「錯題特訓」，看完解析把觀念記起來就是進步！");
        }
        saveState();
        renderGlobalHUD();
        if (activeIslandId === islandId) renderIslandPanel(findIsland(islandId), null, true);
        renderEncounterBody();
      });
    });

    document.getElementById("enc-close-btn").addEventListener("click", closeEncounterModal);
    document.getElementById("enc-next-walk-btn").addEventListener("click", () => {
      closeEncounterModal();
      triggerWalkStep(islandId);
    });
  }

  function closeEncounterModal() {
    document.getElementById("encounter-modal").classList.remove("is-open");
    activeEncounterCtx = null;
  }

  function collectIntel(intelId) {
    const item = (DATA.intelItems || []).find((it) => it.id === intelId);
    if (!item) return;
    if (sceneManager) sceneManager.setPantherInput(0, 0, false);

    if (!Array.isArray(state.collectedIntel)) state.collectedIntel = [];
    if (!Array.isArray(state.unlockedAchievements)) state.unlockedAchievements = [];
    const isNew = !state.collectedIntel.includes(intelId);
    const newlyUnlocked = [];

    if (isNew) {
      state.collectedIntel.push(intelId);
      state.catStats.bonusFish = (state.catStats.bonusFish || 0) + 2;

      const collectedSet = new Set(state.collectedIntel);
      const totalCollected = state.collectedIntel.length;
      const oceanCollected = (DATA.intelItems || []).filter(
        (x) => x.locationType === "ocean" && collectedSet.has(x.id)
      ).length;

      (DATA.intelAchievements || []).forEach((ach) => {
        if (state.unlockedAchievements.includes(ach.id)) return;
        let hit = false;
        if (ach.kind === "total") hit = totalCollected >= ach.target;
        else if (ach.kind === "ocean") hit = oceanCollected >= ach.target;
        else if (ach.kind === "island") {
          const islCnt = (DATA.intelItems || []).filter(
            (x) => x.islandId === ach.islandId && collectedSet.has(x.id)
          ).length;
          hit = islCnt >= ach.target;
        }
        if (hit) {
          state.unlockedAchievements.push(ach.id);
          state.catStats.bonusFish = (state.catStats.bonusFish || 0) + (ach.fishReward || 0);
          newlyUnlocked.push(ach);
        }
      });

      saveState();
      renderGlobalHUD();
      if (document.getElementById("life-modal")?.classList.contains("is-open")) {
        renderLifeContent();
      }
      if (sceneManager) {
        sceneManager.triggerCatCelebration(item.islandId === "ocean" ? "chinese" : item.islandId);
        sceneManager._setPantherEmote(`📜 收集情報：${item.title} (+2🐟)`, 2.4);
      }
    }

    activeEncounterCtx = null;
    const isOcean = item.locationType === "ocean";
    const islObj = !isOcean ? findIsland(item.islandId) : null;
    const locLabel = isOcean ? "🌊 海域漂流瓶（跨科彩蛋）" : `🏝️ ${islObj ? islObj.name : item.subject}・專屬考點`;

    document.getElementById("encounter-modal-title").textContent =
      `📜 ${isNew ? "發現新情報！" : "情報圖鑑回顧"}｜${item.subject}`;

    const unlockHtml = newlyUnlocked
      .map(
        (ach) => `
          <div style="padding:10px 14px;border-radius:14px;background:linear-gradient(135deg,#fef3c7,#fde68a);border:2px solid #f59e0b;color:#78350f;font-weight:800;font-size:13px;">
            🏆 解鎖成就【${escapeHtml(ach.title)}】！${escapeHtml(ach.desc)}（獎勵 +${ach.fishReward} 🐟）
          </div>
        `
      )
      .join("");

    const body = document.getElementById("encounter-modal-body");
    body.innerHTML = `
      <div class="intel-discovery-card">
        <div class="intel-discovery-badge">${escapeHtml(locLabel)}</div>
        <h3 style="font-size:17px;font-weight:900;color:var(--text-main);">${escapeHtml(item.title)}</h3>
        <div class="intel-fact-box">${escapeHtml(item.fact)}</div>
        <div style="font-size:12.5px;color:var(--text-muted);display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <span>📍 探索座標說明：${escapeHtml(item.hint)}</span>
          <strong style="color:var(--accent-gold);">${isNew ? "🎁 首次收集獎勵：+2 🐟 小魚乾" : "✅ 已收入情報成就圖鑑"}</strong>
        </div>
        ${unlockHtml}
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;">
          <button type="button" class="primary-btn" id="intel-open-codex-btn">📜 查看情報＆成就圖鑑 (${(state.collectedIntel || []).length}/${(DATA.intelItems || []).length})</button>
          ${
            item.nodeId
              ? `<button type="button" class="secondary-btn" id="intel-jump-node-btn">🎯 前往對應單元節點</button>`
              : ""
          }
          <button type="button" class="secondary-btn" id="intel-continue-btn" style="margin-left:auto;">繼續探索</button>
        </div>
      </div>
    `;

    document.getElementById("intel-open-codex-btn")?.addEventListener("click", () => {
      closeEncounterModal();
      openLifeModal("intel");
    });
    document.getElementById("intel-jump-node-btn")?.addEventListener("click", () => {
      closeEncounterModal();
      openIsland(item.islandId, item.nodeId);
    });
    document.getElementById("intel-continue-btn")?.addEventListener("click", closeEncounterModal);
    document.getElementById("encounter-modal").classList.add("is-open");
  }

  /* ==================== 彈性時段＆番茄鐘排程表 ==================== */
  function openScheduleModal() {
    renderScheduleGrid();
    document.getElementById("schedule-modal").classList.add("is-open");
  }

  function closeScheduleModal() {
    document.getElementById("schedule-modal").classList.remove("is-open");
  }

  function getDayBudgetMins(day) {
    if (day.isExam) return 60;
    const custom = state.customDayMins && state.customDayMins[day.date];
    if (typeof custom === "number" && custom >= 0) return custom;
    const slotsMap = (state.daySlots && state.daySlots[day.date]) || {};
    return (day.slots || []).reduce((acc, s) => {
      const enabled = Object.prototype.hasOwnProperty.call(slotsMap, s.id) ? slotsMap[s.id] : s.defaultOn;
      return acc + (enabled ? s.mins : 0);
    }, 0);
  }

  function renderScheduleGrid() {
    const grid = document.getElementById("schedule-grid");
    if (!grid) return;

    const days = getActiveCalendarDays();
    const cfg = state.customReviewConfig || {};
    const defaultStart = (DATA.meta && DATA.meta.startDate) || (DATA.calendarDays[0] && DATA.calendarDays[0].date) || "2026-11-17";
    const defaultExStart = (DATA.meta && DATA.meta.examDates && DATA.meta.examDates[0]) || "2026-12-01";
    const defaultExEnd = (DATA.meta && DATA.meta.examDates && DATA.meta.examDates[DATA.meta.examDates.length - 1]) || defaultExStart;

    const inpStart = document.getElementById("custom-review-start");
    const inpExStart = document.getElementById("custom-exam-start");
    const inpExEnd = document.getElementById("custom-exam-end");
    if (inpStart) inpStart.value = cfg.startDate || defaultStart;
    if (inpExStart) inpExStart.value = cfg.examStartDate || defaultExStart;
    if (inpExEnd) inpExEnd.value = cfg.examEndDate || defaultExEnd;

    const activeReviewCount = days.filter((d) => !d.isExam && !d.isRestDay).length;
    const titleEl = document.getElementById("schedule-modal-title");
    if (titleEl) {
      titleEl.textContent = `📅 考前 ${activeReviewCount} 天彈性時段排程表（支援自訂複習日＆休息日）`;
    }

    const allNodeOptions = DATA.islands
      .map((isl) =>
        isl.nodes
          .map((n) => `<option value="${n.id}">[${isl.subject}] ${escapeHtml(n.code)} ${escapeHtml(getNodeDisplayTitle(n))} (${n.estimatedMins}m)</option>`)
          .join("")
      )
      .join("");

    const todayStr = getTodayDateStr();

    grid.innerHTML = days
      .map((day) => {
        if (!Array.isArray(state.schedule[day.date])) state.schedule[day.date] = [];
        const taskIds = state.schedule[day.date] || [];
        const isToday = day.date === todayStr;
        const budget = day.isRestDay ? 0 : getDayBudgetMins(day);
        const slotsMap = (state.daySlots && state.daySlots[day.date]) || {};
        const customVal = state.customDayMins && state.customDayMins[day.date];

        const slotChipsHtml = (day.slots || [])
          .map((s) => {
            const on = Object.prototype.hasOwnProperty.call(slotsMap, s.id) ? slotsMap[s.id] : s.defaultOn;
            return `<button type="button" class="slot-chip ${on && customVal === null ? "is-on" : ""}" data-toggle-slot="${day.date}::${s.id}" title="點擊開關此時段 (${s.mins}m)">${escapeHtml(s.label)}</button>`;
          })
          .join("");

        let totalMins = 0;
        const tasksHtml =
          taskIds.length === 0
            ? `<div style="font-size:11.5px;color:var(--text-dim);padding:6px 0;">${
                day.isExam
                  ? "🎯 保持作息與考前重點速覽，祝段考順利！"
                  : day.isRestDay
                    ? "🛌 本日設為休息／彈性緩衝日（智慧排程將自動略過）"
                    : "尚未安排據點（可由下方加入）"
              }</div>`
            : taskIds
                .map((nid, idx) => {
                  const found = findNode(nid);
                  if (!found) return "";
                  const mins = found.node.estimatedMins || 40;
                  totalMins += mins;
                  const pomos = Math.max(1, Math.ceil(mins / 25));
                  const key = `${day.date}::${nid}`;
                  const done = Boolean(state.dailyDone[key]);
                  return `
                    <div class="day-task-chip ${done ? "is-done" : ""}" style="--chip-color:${found.island.colors.primary}">
                      <label class="day-task-chip-main">
                        <input type="checkbox" data-day-done="${key}" ${done ? "checked" : ""} />
                        <span><strong>${found.island.subject}</strong> ${escapeHtml(found.node.code)} <em style="color:var(--text-dim);font-style:normal;">(${mins}m·🍅×${pomos})</em></span>
                      </label>
                      <button type="button" class="chip-remove" title="啟動此單元 25m 番茄鐘" data-start-pomo="${nid}" style="color:#fca5a5;">🍅</button>
                      <button type="button" class="chip-remove" title="從當日移除" data-remove-day="${day.date}" data-remove-idx="${idx}">✕</button>
                    </div>
                  `;
                })
                .join("");

        const pomoBudget = Math.floor(budget / 25);
        const pct = budget > 0 ? Math.min(100, Math.round((totalMins / budget) * 100)) : totalMins > 0 ? 100 : 0;
        const budgetCls = totalMins > budget ? "budget-over" : totalMins > budget * 0.85 ? "budget-full" : "budget-ok";
        const overloadWarn = totalMins > budget ? `<span style="color:#fca5a5;font-weight:700;">⚠️ 超載</span>` : "";

        return `
          <div class="day-card ${isToday ? "is-today" : ""} ${day.isExam ? "is-exam" : ""} ${day.isRestDay ? "is-rest-day" : ""}">
            <div class="day-card-head">
              <span class="day-date">${day.label}</span>
              ${
                day.isExam
                  ? ""
                  : `<button type="button" class="day-rest-btn" data-toggle-rest-day="${day.date}" title="切換為休息日或複習日">${day.isRestDay ? "📖 設複習日" : "🛌 改休息"}</button>`
              }
              ${
                day.isExtra
                  ? `<button type="button" class="chip-remove" data-remove-extra-day="${day.date}" title="移除此額外複習日">✕</button>`
                  : ""
              }
              <span class="day-countdown">${day.countdown}</span>
            </div>
            <div class="day-phase">${day.phase}</div>
            ${
              day.isExam || day.isRestDay
                ? ""
                : `<div class="slot-chips-wrap">${slotChipsHtml}</div>
                   <div class="custom-mins-row">
                     <span>或自訂分鐘:</span>
                     <input type="number" min="0" max="600" step="15" class="custom-mins-input" data-custom-mins="${day.date}" placeholder="自動" value="${typeof customVal === "number" ? customVal : ""}" />
                     <span>分 (🍅×${pomoBudget})</span>
                   </div>
                   <div class="day-budget-wrap">
                    <div class="day-budget-label">
                      <span>⏱️ 預估 ${totalMins} / ${budget} 分鐘</span>
                      ${overloadWarn}
                    </div>
                    <div class="day-budget-track">
                      <div class="day-budget-fill ${budgetCls}" style="width:${pct}%"></div>
                    </div>
                  </div>`
            }
            <div class="day-tasks">${tasksHtml}</div>
            ${
              day.isExam || day.isRestDay
                ? ""
                : `<div class="day-add-row">
                    <select class="day-add-select" data-select-day="${day.date}">
                      <option value="">+ 選擇要加入的據點...</option>
                      ${allNodeOptions}
                    </select>
                    <button type="button" class="small-action-btn" data-add-day="${day.date}">加入</button>
                  </div>`
            }
          </div>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-toggle-rest-day]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const dStr = btn.getAttribute("data-toggle-rest-day");
        if (!state.customReviewConfig) {
          state.customReviewConfig = { startDate: "", examStartDate: "", examEndDate: "", excludedDates: [], extraDates: [] };
        }
        const excl = new Set(state.customReviewConfig.excludedDates || []);
        if (excl.has(dStr)) excl.delete(dStr);
        else excl.add(dStr);
        state.customReviewConfig.excludedDates = Array.from(excl);
        saveState();
        renderScheduleGrid();
      });
    });

    grid.querySelectorAll("[data-remove-extra-day]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const dStr = btn.getAttribute("data-remove-extra-day");
        if (state.customReviewConfig && Array.isArray(state.customReviewConfig.extraDates)) {
          state.customReviewConfig.extraDates = state.customReviewConfig.extraDates.filter((x) => x !== dStr);
        }
        saveState();
        renderScheduleGrid();
      });
    });

    grid.querySelectorAll("[data-toggle-slot]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [date, slotId] = btn.getAttribute("data-toggle-slot").split("::");
        if (!state.daySlots[date]) state.daySlots[date] = {};
        state.daySlots[date][slotId] = !state.daySlots[date][slotId];
        state.customDayMins[date] = null;
        saveState();
        renderScheduleGrid();
      });
    });

    grid.querySelectorAll("[data-custom-mins]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const date = inp.getAttribute("data-custom-mins");
        const val = inp.value.trim();
        state.customDayMins[date] = val === "" ? null : Math.max(0, Number(val) || 0);
        saveState();
        renderScheduleGrid();
      });
    });

    grid.querySelectorAll("[data-start-pomo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nid = btn.getAttribute("data-start-pomo");
        closeScheduleModal();
        startNodePomodoro(nid);
      });
    });

    grid.querySelectorAll("[data-day-done]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const key = cb.getAttribute("data-day-done");
        state.dailyDone[key] = cb.checked;
        saveState();
        renderScheduleGrid();
      });
    });

    grid.querySelectorAll("[data-remove-day]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const date = btn.getAttribute("data-remove-day");
        const idx = Number(btn.getAttribute("data-remove-idx"));
        state.schedule[date].splice(idx, 1);
        saveState();
        renderScheduleGrid();
      });
    });

    grid.querySelectorAll("[data-add-day]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const date = btn.getAttribute("data-add-day");
        const sel = grid.querySelector(`[data-select-day="${date}"]`);
        if (sel && sel.value) {
          if (!state.schedule[date].includes(sel.value)) {
            state.schedule[date].push(sel.value);
            saveState();
            renderScheduleGrid();
          } else {
            showToast("該據點已安排在這一天囉！");
          }
        }
      });
    });
  }

  function autoGenerateSchedule(mode) {
    const allDays = getActiveCalendarDays();
    const reviewDays = allDays.filter((d) => !d.isExam && !d.isRestDay);
    const newSchedule = {};
    const usedMins = {};
    allDays.forEach((d) => {
      newSchedule[d.date] = [];
      usedMins[d.date] = 0;
    });

    if (mode === "default") {
      allDays.forEach((d) => {
        newSchedule[d.date] = !d.isRestDay && Array.isArray(DATA.defaultSchedule[d.date])
          ? [...DATA.defaultSchedule[d.date]]
          : [];
      });
      allDays.forEach((d) => {
        state.schedule[d.date] = newSchedule[d.date] || [];
      });
      saveState();
      renderScheduleGrid();
      showToast("↺ 已恢復夜間減壓預設建議排程！");
      return;
    }

    if (reviewDays.length === 0) {
      showToast("⚠️ 目前沒有啟用的複習日，請先取消部分休息日再排程！");
      return;
    }

    const allNodes = [];
    DATA.islands.forEach((isl) => {
      isl.nodes.forEach((n) => {
        const st = getNodeStatus(isl.id, n.id);
        allNodes.push({
          id: n.id,
          mins: n.estimatedMins || 40,
          weakScore:
            st.proficiency === "weak" ? 0 : st.proficiency === "ok" ? 1 : st.proficiency === "none" ? 2 : 3,
          conquered: st.conquered ? 1 : 0
        });
      });
    });

    // Helper: fit nodes into active review days while keeping the final eve day slightly lighter
    const lastDayDate = reviewDays[reviewDays.length - 1].date;
    const placeIntoBudget = (items, allowEndDays = true) => {
      const targetDays = allowEndDays || reviewDays.length <= 1 ? reviewDays : reviewDays.slice(0, reviewDays.length - 1);
      items.forEach((item) => {
        let bestDay = null;
        let bestScore = Infinity;
        for (const d of targetDays) {
          const cap = getDayBudgetMins(d);
          const cur = usedMins[d.date];
          const overflow = cur + item.mins > cap ? (cur + item.mins - cap) * 10 : 0;
          const loadRatio = (cur + item.mins) / Math.max(cap, 1);
          const lastDayPenalty = d.date === lastDayDate ? 0.4 : 0;
          const score = overflow + loadRatio + lastDayPenalty;
          if (score < bestScore) {
            bestScore = score;
            bestDay = d;
          }
        }
        if (bestDay && !newSchedule[bestDay.date].includes(item.id)) {
          newSchedule[bestDay.date].push(item.id);
          usedMins[bestDay.date] += item.mins;
        }
      });
    };

    if (mode === "weakFirst") {
      allNodes.sort((a, b) => a.conquered - b.conquered || a.weakScore - b.weakScore || b.mins - a.mins);
      const pending = allNodes.filter((n) => !n.conquered || n.weakScore <= 1);
      placeIntoBudget(pending.length > 0 ? pending : allNodes, true);
    } else {
      const heavy = allNodes.filter((n) => n.mins >= 45);
      const light = allNodes.filter((n) => n.mins < 45);
      const interleaved = [];
      const maxLen = Math.max(heavy.length, light.length);
      for (let i = 0; i < maxLen; i++) {
        if (i < heavy.length) interleaved.push(heavy[i]);
        if (i < light.length) interleaved.push(light[i]);
      }
      placeIntoBudget(interleaved, false);

      const reviewPool = allNodes.filter((n) => n.weakScore < 3).slice(0, 6);
      const tailSpan = Math.min(3, reviewDays.length);
      reviewPool.forEach((n, idx) => {
        const d = reviewDays[Math.max(0, reviewDays.length - tailSpan + (idx % tailSpan))];
        if (!newSchedule[d.date].includes(n.id) && usedMins[d.date] + n.mins <= getDayBudgetMins(d)) {
          newSchedule[d.date].push(n.id);
          usedMins[d.date] += n.mins;
        }
      });
    }

    allDays.forEach((d) => {
      state.schedule[d.date] = newSchedule[d.date] || [];
    });
    saveState();
    renderScheduleGrid();
    showToast(`✨ 已完成 ${reviewDays.length} 天智慧複習排程！`);
  }

  /* ==================== 自強不息・每日簽到與連勝徽章 ==================== */
  function openCheckinModal() {
    renderCheckinContent();
    document.getElementById("checkin-modal").classList.add("is-open");
  }

  function closeCheckinModal() {
    document.getElementById("checkin-modal").classList.remove("is-open");
  }

  function performDailyCheckin() {
    const today = getTodayDateStr();
    if (!Array.isArray(state.checkinDates)) state.checkinDates = [];
    if (state.checkinDates.includes(today)) {
      showToast("✅ 今天已經簽到過囉！明天記得再來登島！");
      return;
    }
    state.checkinDates.push(today);
    state.catStats.bonusFish = (state.catStats.bonusFish || 0) + 5;
    state.catStats.walkSteps = (state.catStats.walkSteps || 0) + 100;
    saveState();
    renderGlobalHUD();
    renderCheckinContent();
    if (sceneManager) {
      sceneManager.triggerCatCelebration(activeIslandId || "chinese");
    }
    showToast(`🐾 今日簽到完成！連勝 ${getStreakDays()} 天，獲得 +5 🐟 與 +100 自強步數！`);
  }

  function renderCheckinContent() {
    const body = document.getElementById("checkin-modal-body");
    if (!body) return;
    const today = getTodayDateStr();
    const signedDates = new Set(state.checkinDates || []);
    const signedToday = signedDates.has(today);
    const streak = getStreakDays();
    const totalSigned = signedDates.size;

    const badgesHtml = (DATA.streakBadges || [])
      .map((b) => {
        const unlocked = streak >= b.days || totalSigned >= b.days;
        return `
          <div class="streak-badge-card ${unlocked ? "is-unlocked" : ""}">
            <div style="font-size:14px;font-weight:800;">${b.title}</div>
            <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">${b.desc}</div>
            <div style="font-size:11px;margin-top:5px;color:${unlocked ? "#ffd32a" : "var(--text-dim)"};">
              ${unlocked ? "🏆 已解鎖" : `需累積/連勝 ${b.days} 天`}
            </div>
          </div>
        `;
      })
      .join("");

    const activeDays = getActiveCalendarDays();
    const stampsHtml = activeDays
      .map((d) => {
        const stamped = signedDates.has(d.date);
        const isToday = d.date === today;
        return `
          <div class="checkin-stamp ${stamped ? "is-stamped" : ""}" style="${isToday ? "border-color:#38bdf8;" : ""}">
            <div style="font-weight:700;">${d.label}</div>
            <div style="font-size:20px;margin:4px 0;">${stamped ? "🐾" : d.isExam ? "⚔️" : d.isRestDay ? "🛌" : "⬜"}</div>
            <div style="font-size:10.5px;color:var(--text-muted);">${stamped ? "已蓋章" : isToday ? "今日待簽" : d.isExam ? "段考日" : d.isRestDay ? "休息日" : "未簽到"}</div>
          </div>
        `;
      })
      .join("");

    const rangeStartLbl = activeDays[0] ? activeDays[0].label.split(" ")[0] : "";
    const rangeEndLbl = activeDays.length ? activeDays[activeDays.length - 1].label.split(" ")[0] : "";

    body.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;padding:14px;border-radius:12px;background:rgba(255,211,42,0.1);border:1px solid rgba(255,211,42,0.35);">
        <div>
          <div style="font-size:16px;font-weight:800;">🔥 目前自強連勝：${streak} 天（累積簽到 ${totalSigned} 天）</div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:3px;">今日日期：${today} ｜ 每次簽到送 +5 🐟 小魚乾、+100 步</div>
        </div>
        <button type="button" class="primary-btn ${signedToday ? "is-passed" : ""}" id="do-checkin-btn" ${signedToday ? "disabled" : ""}>
          ${signedToday ? "✅ 今日已蓋貓掌章" : "🐾 立即每日簽到 (+5🐟)"}
        </button>
      </div>
      <h3 style="font-size:14px;margin-bottom:8px;">🏅 自強不息榮譽徽章</h3>
      <div class="streak-badge-row">${badgesHtml}</div>
      <h3 style="font-size:14px;margin-bottom:8px;">📅 ${rangeStartLbl}～${rangeEndLbl} 登島簽到印章卡</h3>
      <div class="checkin-calendar-grid">${stampsHtml}</div>
    `;

    const doBtn = document.getElementById("do-checkin-btn");
    if (doBtn) doBtn.addEventListener("click", performDailyCheckin);
  }

  /* ==================== 群島建設圖鑑、隨身行囊與跨島搜尋 ==================== */
  function openLifeModal(defaultTab = "builder") {
    activeLifeTab = defaultTab;
    renderLifeContent();
    document.getElementById("life-modal").classList.add("is-open");
  }

  function closeLifeModal() {
    document.getElementById("life-modal").classList.remove("is-open");
  }

  /* ==================== 🎪 喵喵小魚乾遊樂城（3D 競速＋拉霸＋錯題 Double Up） ==================== */
  function getArcadeCfg() {
    return (
      DATA.arcadeConfig || {
        dailyFreeTickets: 3,
        maxTickets: 12,
        betChoices: [1, 3, 5, 10],
        maxBet: 10,
        slotCost: 2,
        dailyNetWinCap: 40,
        luckyPityTarget: 5,
        doubleUpSec: 20,
        racers: [],
        raceEvents: [],
        slotSymbols: [],
        rewards: []
      }
    );
  }

  function ensureArcadeDailyState() {
    const cfg = getArcadeCfg();
    if (!state.arcadeStats || typeof state.arcadeStats !== "object") {
      state.arcadeStats = {
        dateKey: "",
        tickets: cfg.dailyFreeTickets || 3,
        dailyNetWin: 0,
        luckyStars: 0,
        totalRaces: 0,
        totalWins: 0,
        doubleUpsWon: 0,
        ownedRewards: [],
        equippedRewards: []
      };
    }
    const arc = state.arcadeStats;
    const today = getTodayDateStr();
    if (arc.dateKey !== today) {
      arc.dateKey = today;
      arc.dailyNetWin = 0;
      arc.tickets = Math.max(Number(arc.tickets) || 0, cfg.dailyFreeTickets || 3);
      saveState();
    }
    if (!Array.isArray(arc.ownedRewards)) arc.ownedRewards = [];
    if (!Array.isArray(arc.equippedRewards)) arc.equippedRewards = [];
    return arc;
  }

  function awardArcadeTicket(amount = 1, reason = "", quiet = false) {
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const maxT = cfg.maxTickets || 12;
    const before = Number(arc.tickets) || 0;
    const next = Math.min(maxT, before + Math.max(0, amount));
    const gained = next - before;
    if (gained > 0) {
      arc.tickets = next;
      if (!quiet) {
        showToast(`🎟️ ${reason ? reason + "！" : ""}獲得 +${gained} 張喵喵遊樂券（目前 ${next} 張）`);
      }
      if (document.getElementById("arcade-modal")?.classList.contains("is-open")) {
        renderArcadeContent();
      }
    }
    return gained;
  }

  function hasArcadeRaceIntel(racer) {
    if (!racer) return false;
    if (racer.islandId === "ocean") {
      const seaCnt = (state.collectedIntel || []).filter((id) => String(id).startsWith("intel-sea-")).length;
      return seaCnt >= 2;
    }
    const isl = findIsland(racer.islandId);
    if (!isl) return false;
    const st = getIslandStats(isl);
    const hasIslIntel = (DATA.intelItems || []).some(
      (it) => it.islandId === racer.islandId && (state.collectedIntel || []).includes(it.id)
    );
    return st.percent >= 25 || hasIslIntel;
  }

  function pickShuffled(arr, count) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, count);
  }

  function generateArcadeRaceCard(forceNew = true) {
    if (arcadeCard && !forceNew) return arcadeCard;
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const isPityGold = (arc.luckyStars || 0) >= (cfg.luckyPityTarget || 5);
    const picked = pickShuffled(cfg.racers || [], 4);
    const oddsPool = pickShuffled([2, 3, 4, 5, 6], 4).sort((a, b) => a - b);

    const racers = picked.map((r, idx) => {
      const roll = Math.random();
      const mood = roll < 0.34 ? "hot" : roll < 0.72 ? "normal" : "sleepy";
      const baseOdds = oddsPool[idx] || 3;
      const odds = isPityGold ? baseOdds + 1 : baseOdds;
      const oddsAdj = baseOdds >= 5 ? 0.96 : baseOdds <= 2 ? 1.03 : 1.0;
      const moodSpeed = mood === "hot" ? 1.05 : mood === "sleepy" ? 0.95 : 1.0;
      return {
        ...r,
        laneIdx: idx,
        mood,
        odds,
        effBaseSpeed: (r.baseSpeed || 1.0) * oddsAdj * moodSpeed
      };
    });
    arcadeCard = { racers, isPityGold };
    if (arcadeSelectedLane >= racers.length) arcadeSelectedLane = 0;
    return arcadeCard;
  }

  function creditArcadeWinnings(payout) {
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const headroom = Math.max(0, (cfg.dailyNetWinCap || 40) - (arc.dailyNetWin || 0));
    const actualPayout = Math.min(payout, headroom);
    if (actualPayout > 0) {
      state.catStats.bonusFish = (state.catStats.bonusFish || 0) + actualPayout;
      arc.dailyNetWin = (arc.dailyNetWin || 0) + actualPayout;
    }
    return { actualPayout, capped: actualPayout < payout };
  }

  function clearArcadeDoubleUpTimer() {
    if (arcadeDoubleUpState && arcadeDoubleUpState.timerId) {
      clearInterval(arcadeDoubleUpState.timerId);
      arcadeDoubleUpState.timerId = null;
    }
  }

  function clearArcadeRouletteTimers() {
    (arcadeRouletteState.timers || []).forEach((id) => clearTimeout(id));
    arcadeRouletteState.timers = [];
  }

  function clearArcadeMemoryTimers(interrupt = false) {
    (arcadeMemoryState.timers || []).forEach((id) => clearTimeout(id));
    arcadeMemoryState.timers = [];
    if (interrupt) {
      if (arcadeMemoryState.phase === "preview") {
        arcadeMemoryState.cards.forEach((c) => {
          if (!c.matched) c.flipped = false;
        });
        arcadeMemoryState.phase = "playing";
        arcadeMemoryState.locked = false;
      } else if (arcadeMemoryState.phase === "playing" && arcadeMemoryState.locked && arcadeMemoryState.flippedIndices.length === 2) {
        arcadeMemoryState.flippedIndices.forEach((idx) => {
          const card = arcadeMemoryState.cards[idx];
          if (card && !card.matched) card.flipped = false;
        });
        arcadeMemoryState.flippedIndices = [];
        arcadeMemoryState.locked = false;
      }
    }
  }

  function isArcadeRoundLocked() {
    return Boolean(
      (arcadeDoubleUpState && arcadeDoubleUpState.stage === "active") ||
      arcadeSlotState.spinning ||
      arcadeRouletteState.spinning ||
      arcadeBjState.phase === "playing" ||
      arcadeMemoryState.phase === "preview" ||
      (arcadeMemoryState.phase === "playing" && arcadeMemoryState.locked)
    );
  }

  function pickDoubleUpQuestion(excludeKeys = []) {
    const excludeSet = new Set(excludeKeys || []);
    const bank = (state.wrongBank || [])
      .map((entry) => {
        const key = `${entry.nodeId}:${entry.qIdx}`;
        if (excludeSet.has(key)) return null;
        const found = findNode(entry.nodeId);
        if (!found || !found.node.quiz || !found.node.quiz[entry.qIdx]) return null;
        return { key, nodeId: entry.nodeId, qIdx: entry.qIdx, found, qObj: found.node.quiz[entry.qIdx], fromWrongBank: true };
      })
      .filter(Boolean);
    if (bank.length > 0) {
      return bank[Math.floor(Math.random() * bank.length)];
    }

    const pool = [];
    const fallbackPool = [];
    (DATA.islands || []).forEach((isl) => {
      isl.nodes.forEach((n) => {
        (n.quiz || []).forEach((qObj, qIdx) => {
          const key = `${n.id}:${qIdx}`;
          const obj = { key, nodeId: n.id, qIdx, found: { island: isl, node: n }, qObj, fromWrongBank: false };
          fallbackPool.push(obj);
          if (!excludeSet.has(key)) pool.push(obj);
        });
      });
    });
    const source = pool.length > 0 ? pool : fallbackPool;
    if (source.length === 0) return null;
    return source[Math.floor(Math.random() * source.length)];
  }

  function prepareDoubleUpChallenge(basePayout, sourceLabel, sourceTab = null) {
    clearArcadeDoubleUpTimer();
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    if (basePayout < 2 || (arc.dailyNetWin || 0) >= (cfg.dailyNetWinCap || 40)) {
      arcadeDoubleUpState = null;
      return;
    }
    const item = pickDoubleUpQuestion([]);
    if (!item) {
      arcadeDoubleUpState = null;
      return;
    }
    const secList = Array.isArray(cfg.doubleUpSecByStage) && cfg.doubleUpSecByStage.length > 0 ? cfg.doubleUpSecByStage : [cfg.doubleUpSec || 20, 18, 15];
    const firstSec = secList[0] || cfg.doubleUpSec || 20;
    arcadeDoubleUpState = {
      stage: "ready",
      step: 1,
      maxSteps: cfg.doubleUpMaxStages || 3,
      initialPayout: basePayout,
      currentPot: basePayout,
      basePayout,
      sourceLabel,
      sourceTab: sourceTab || arcadeTab,
      item,
      usedKeys: [item.key],
      timeLeft: firstSec,
      maxSec: firstSec,
      answeredIdx: null,
      won: false,
      extraAwarded: 0,
      totalExtraAwarded: 0,
      penaltyPaid: 0,
      timerId: null
    };
  }

  function openArcadeModal(defaultTab = null) {
    ensureArcadeDailyState();
    if (defaultTab && !isArcadeRoundLocked()) {
      arcadeTab = defaultTab;
    } else if (arcadeDoubleUpState && arcadeDoubleUpState.stage === "active" && arcadeDoubleUpState.sourceTab) {
      arcadeTab = arcadeDoubleUpState.sourceTab;
    }
    if (!arcadeCard) generateArcadeRaceCard(true);
    closeScheduleModal();
    closeReportModal();
    closeCheckinModal();
    closeLifeModal();
    closeAdminModal();
    renderArcadeContent();
    document.getElementById("arcade-modal")?.classList.add("is-open");
    if (arcadeDoubleUpState && arcadeDoubleUpState.stage === "active" && !arcadeDoubleUpState.timerId && typeof resumeArcadeDoubleUpTimer === "function") {
      resumeArcadeDoubleUpTimer();
    }
  }

  function openArcadeModalFromNav() {
    if (sceneManager && typeof sceneManager.flyToArcade === "function" && !arcadeRaceActive) {
      sceneManager.flyToArcade();
    }
    openArcadeModal("race");
  }

  function closeArcadeModal(stopRace = true) {
    clearArcadeDoubleUpTimer();
    if (arcadeRouletteState.spinning && typeof settleArcadeRoulette === "function") {
      settleArcadeRoulette(true);
    } else {
      clearArcadeRouletteTimers();
    }
    clearArcadeMemoryTimers(true);
    document.getElementById("arcade-modal")?.classList.remove("is-open");
    if (stopRace && !arcadeRaceActive && sceneManager && typeof sceneManager.stopArcadeRace3D === "function") {
      sceneManager.stopArcadeRace3D(false);
    }
  }

  function renderArcadeRaceHud(tick) {
    const hud = document.getElementById("arcade-race-hud");
    const statusEl = document.getElementById("arcade-race-hud-status");
    const lanesEl = document.getElementById("arcade-race-hud-lanes");
    const logEl = document.getElementById("arcade-race-hud-log");
    if (!hud || !statusEl || !lanesEl || !logEl) return;

    if (!tick) {
      hud.classList.remove("is-visible");
      return;
    }
    hud.classList.add("is-visible");
    if (tick.phase === "countdown") {
      const sec = Math.max(1, Math.ceil(tick.countdownLeft || 1));
      statusEl.textContent = `🚦 即將開跑 (${sec})… 應援第 ${(arcadeRaceActive?.pickedLane ?? 0) + 1} 道`;
    } else if (tick.phase === "finishing") {
      statusEl.textContent = "🏁 衝破終點！慶祝煙火施放中…";
    } else {
      statusEl.textContent = `🏃 實況轉播・第 ${(arcadeRaceActive?.pickedLane ?? 0) + 1} 道應援中`;
    }

    lanesEl.innerHTML = (tick.standings || [])
      .map((st, rank) => {
        const picked = arcadeRaceActive && st.idx === arcadeRaceActive.pickedLane;
        const laneNum = ["①", "②", "③", "④"][st.idx] || String(st.idx + 1);
        return `<div class="arcade-hud-lane ${picked ? "is-picked" : ""}">
          <div style="display:flex;justify-content:space-between;gap:4px;">
            <span>#${rank + 1} ${laneNum} ${st.emoji}${escapeHtml(st.name.slice(0, 4))}${picked ? "⭐" : ""}</span>
            <span>${st.effectTag || st.progress + "%"}</span>
          </div>
          <div class="arcade-hud-bar-track">
            <div class="arcade-hud-bar-fill" style="width:${st.progress}%;background:${st.color};"></div>
          </div>
        </div>`;
      })
      .join("");

    logEl.textContent = tick.logText || "選手奔馳中！";
  }

  function buildRaceEventsForRacer(racer, isPityGold, picked) {
    const cfg = getArcadeCfg();
    const allEvs = cfg.raceEvents || [];
    const boosts = allEvs.filter((e) => e.type === "boost" || e.type === "surge");
    const stumbles = allEvs.filter((e) => e.type === "stumble");
    const out = [];
    const count = 2 + (Math.random() < 0.45 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const atFrac = Number((0.18 + i * 0.27 + Math.random() * 0.14).toFixed(2));
      let pickBoostProb = racer.mood === "hot" ? 0.78 : racer.mood === "sleepy" ? 0.34 : 0.56;
      if (isPityGold && picked) pickBoostProb = 0.92;
      const pool = Math.random() < pickBoostProb ? boosts : stumbles;
      const tpl = pool[Math.floor(Math.random() * pool.length)];
      if (!tpl) continue;
      out.push({
        atFrac: Math.min(0.88, atFrac),
        type: tpl.type,
        tag: tpl.tag,
        mult: tpl.mult,
        dur: tpl.dur,
        color: tpl.color,
        msg: tpl.msg.replace("{name}", `${racer.emoji} ${racer.name}`)
      });
    }
    return out.sort((a, b) => a.atFrac - b.atFrac);
  }

  function startCatRace() {
    if (arcadeRaceActive) return;
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const stats = getGlobalStats();
    const card = generateArcadeRaceCard(false);
    const bet = arcadeSelectedBet;

    if ((arc.tickets || 0) < 1) {
      showToast("🎟️ 遊樂券不足！勾選考點、過測驗或完成番茄鐘即可免費賺取！");
      return;
    }
    if ((arc.dailyNetWin || 0) >= (cfg.dailyNetWinCap || 40)) {
      showToast("🛡️ 今日淨贏已達 +40 🐟 防沉迷上限，歡迎先去兌換獎勵或明天再戰！");
      return;
    }
    if (stats.availableFish < bet) {
      showToast(`🐟 小魚乾不足 ${bet} 條，先去各島答題或釣魚吧！`);
      return;
    }

    arc.tickets -= 1;
    state.catStats.spentFish = (state.catStats.spentFish || 0) + bet;
    arc.dailyNetWin = (arc.dailyNetWin || 0) - bet;
    arc.totalRaces = (arc.totalRaces || 0) + 1;
    arcadeLastRaceResult = null;
    clearArcadeDoubleUpTimer();
    arcadeDoubleUpState = null;
    saveState();
    renderGlobalHUD();

    const pickedLane = Math.max(0, Math.min(card.racers.length - 1, arcadeSelectedLane));
    const planRacers = card.racers.map((r, idx) => ({
      ...r,
      baseSpeed: r.effBaseSpeed,
      pityBonus: card.isPityGold && idx === pickedLane ? 1.12 : 1.0,
      phaseSeed: Math.random() * 6.28,
      events: buildRaceEventsForRacer(r, card.isPityGold, idx === pickedLane)
    }));

    arcadeRaceActive = {
      pickedLane,
      bet,
      card,
      planRacers
    };

    closeArcadeModal(false);
    playSfx("whistle");

    if (sceneManager && typeof sceneManager.startArcadeRace3D === "function") {
      sceneManager.startArcadeRace3D(
        { racers: planRacers },
        {
          onTick: (tick) => renderArcadeRaceHud(tick),
          onFinish: ({ ranking, winnerLane }) => {
            const active = arcadeRaceActive;
            arcadeRaceActive = null;
            renderArcadeRaceHud(null);
            if (!active) return;

            const winner = active.card.racers[winnerLane];
            const pickedRacer = active.card.racers[active.pickedLane];
            const won = winnerLane === active.pickedLane;
            const pityTarget = cfg.luckyPityTarget || 5;

            let actualPayout = 0;
            let capped = false;
            if (won) {
              const rawPayout = active.bet * winner.odds;
              const credited = creditArcadeWinnings(rawPayout);
              actualPayout = credited.actualPayout;
              capped = credited.capped;
              arc.totalWins = (arc.totalWins || 0) + 1;
              arc.luckyStars = 0;
              playSfx("jackpot");
              if (sceneManager && typeof sceneManager.playArcadeCelebration === "function") {
                sceneManager.playArcadeCelebration(true);
              }
              prepareDoubleUpChallenge(actualPayout, `${winner.emoji} ${winner.name} 奪冠`, "race");
            } else {
              arc.luckyStars = Math.min(pityTarget, (arc.luckyStars || 0) + 1);
              playSfx("tap");
            }

            arcadeLastRaceResult = {
              won,
              bet: active.bet,
              payout: actualPayout,
              capped,
              winner,
              pickedRacer,
              ranking: (ranking || []).map((idx) => active.card.racers[idx]).filter(Boolean),
              luckyStars: arc.luckyStars
            };

            arcadeCard = null; // 準備下一場新陣容
            saveState();
            renderGlobalHUD();
            openArcadeModal("race");
          }
        }
      );
    }
  }

  function pickWeightedSlotSymbol() {
    const cfg = getArcadeCfg();
    const list = cfg.slotSymbols || [];
    const total = list.reduce((s, it) => s + (it.weight || 1), 0) || 1;
    let roll = Math.random() * total;
    for (const sym of list) {
      roll -= sym.weight || 1;
      if (roll <= 0) return sym;
    }
    return list[0] || { id: "fish", icon: "🐟", label: "鮮味魚乾", tripleMult: 2 };
  }

  function spinArcadeSlot() {
    if (arcadeSlotState.spinning) return;
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const stats = getGlobalStats();
    const cost = cfg.slotCost || 2;

    if ((arc.tickets || 0) < 1) {
      showToast("🎟️ 遊樂券不足！勾選考點、過測驗或完成番茄鐘就能賺取！");
      return;
    }
    if ((arc.dailyNetWin || 0) >= (cfg.dailyNetWinCap || 40)) {
      showToast("🛡️ 今日淨贏已達 +40 🐟 防沉迷上限，歡迎明天再來或兌換獎勵！");
      return;
    }
    if (stats.availableFish < cost) {
      showToast(`🐟 每次轉輪需 ${cost} 條小魚乾！`);
      return;
    }

    arc.tickets -= 1;
    state.catStats.spentFish = (state.catStats.spentFish || 0) + cost;
    arc.dailyNetWin = (arc.dailyNetWin || 0) - cost;
    clearArcadeDoubleUpTimer();
    arcadeDoubleUpState = null;
    arcadeSlotState.lastResult = null;
    arcadeSlotState.spinning = true;
    saveState();
    renderGlobalHUD();
    renderArcadeContent();

    const syms = cfg.slotSymbols || [];
    const pityTarget = cfg.luckyPityTarget || 5;
    const isPityGold = (arc.luckyStars || 0) >= pityTarget;

    let finalSyms;
    if (isPityGold) {
      const guaranteed = syms[Math.floor(Math.random() * Math.min(3, syms.length))] || pickWeightedSlotSymbol();
      finalSyms = [guaranteed, guaranteed, guaranteed];
    } else {
      finalSyms = [pickWeightedSlotSymbol(), pickWeightedSlotSymbol(), pickWeightedSlotSymbol()];
    }

    const spinTicks = setInterval(() => {
      if (!arcadeSlotState.spinning || syms.length === 0) return;
      const reelEls = document.querySelectorAll("#arcade-modal-body .arcade-slot-reel");
      reelEls.forEach((el) => {
        if (el.classList.contains("is-spinning")) {
          el.textContent = syms[Math.floor(Math.random() * syms.length)].icon;
        }
      });
    }, 85);

    const stopReel = (idx, delay) => {
      setTimeout(() => {
        arcadeSlotState.reels[idx] = finalSyms[idx].icon;
        const reelEl = document.getElementById(`arcade-reel-${idx}`);
        if (reelEl) {
          reelEl.classList.remove("is-spinning");
          reelEl.textContent = finalSyms[idx].icon;
        }
        playSfx("slot");
        if (idx === 2) {
          clearInterval(spinTicks);
          arcadeSlotState.spinning = false;

          const [a, b, c] = finalSyms;
          let rawPayout = 0;
          let outcomeTitle = "差一點點！";
          if (a.id === b.id && b.id === c.id) {
            rawPayout = cost * (a.tripleMult || 3);
            outcomeTitle = `🎉 三連大獎【${a.icon} ${a.label}】！`;
          } else if (a.id === b.id || b.id === c.id || a.id === c.id) {
            rawPayout = Math.max(2, Math.round(cost * 1.5));
            outcomeTitle = "✨ 二連小幸運！小魚乾回補！";
          }

          let actualPayout = 0;
          let capped = false;
          if (rawPayout > 0) {
            const credited = creditArcadeWinnings(rawPayout);
            actualPayout = credited.actualPayout;
            capped = credited.capped;
            arc.luckyStars = 0;
            arc.totalWins = (arc.totalWins || 0) + 1;
            const bigWin = actualPayout >= cost * 4;
            playSfx(bigWin ? "jackpot" : "catch");
            if (sceneManager && typeof sceneManager.playArcadeCelebration === "function") {
              sceneManager.playArcadeCelebration(bigWin);
            }
            prepareDoubleUpChallenge(actualPayout, outcomeTitle, "slot");
          } else {
            arc.luckyStars = Math.min(pityTarget, (arc.luckyStars || 0) + 1);
            playSfx("tap");
          }

          arcadeSlotState.lastResult = {
            won: rawPayout > 0,
            cost,
            payout: actualPayout,
            capped,
            title: outcomeTitle,
            icons: finalSyms.map((s) => s.icon)
          };
          saveState();
          renderGlobalHUD();
          renderArcadeContent();
        }
      }, delay);
    };

    stopReel(0, 480);
    stopReel(1, 900);
    stopReel(2, 1320);
  }

  function resumeArcadeDoubleUpTimer() {
    clearArcadeDoubleUpTimer();
    const dup = arcadeDoubleUpState;
    if (!dup || dup.stage !== "active") return;
    dup.timerId = setInterval(() => {
      if (!arcadeDoubleUpState || arcadeDoubleUpState.stage !== "active") {
        clearArcadeDoubleUpTimer();
        return;
      }
      arcadeDoubleUpState.timeLeft = Math.max(0, arcadeDoubleUpState.timeLeft - 1);
      const secEl = document.getElementById("arcade-dup-sec");
      const fillEl = document.getElementById("arcade-dup-fill");
      if (secEl) secEl.textContent = `${arcadeDoubleUpState.timeLeft}s`;
      if (fillEl) fillEl.style.width = `${(arcadeDoubleUpState.timeLeft / (arcadeDoubleUpState.maxSec || 20)) * 100}%`;
      if (arcadeDoubleUpState.timeLeft <= 0) {
        finishDoubleUp(-1, true);
      }
    }, 1000);
  }

  function finishDoubleUp(pickedIdx, timedOut = false) {
    const dup = arcadeDoubleUpState;
    if (!dup || dup.stage !== "active") return;
    clearArcadeDoubleUpTimer();
    dup.answeredIdx = pickedIdx;

    const isRight = !timedOut && pickedIdx === dup.item.qObj.answer;
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();

    if (isRight) {
      dup.won = true;
      const credited = creditArcadeWinnings(dup.currentPot);
      dup.extraAwarded = credited.actualPayout;
      dup.totalExtraAwarded = (dup.totalExtraAwarded || 0) + credited.actualPayout;
      dup.currentPot = (dup.currentPot || 0) + credited.actualPayout;
      arc.doubleUpsWon = (arc.doubleUpsWon || 0) + 1;
      if (dup.item.fromWrongBank) {
        clearWrongQuestion(dup.item.nodeId, dup.item.qIdx);
      }
      playSfx("jackpot");
      if (sceneManager && typeof sceneManager.playArcadeCelebration === "function") {
        sceneManager.playArcadeCelebration(true);
      }
      const canNextStage =
        dup.step < (dup.maxSteps || 3) &&
        !credited.capped &&
        (arc.dailyNetWin || 0) < (cfg.dailyNetWinCap || 40);
      dup.stage = canNextStage ? "stage_won" : "done";
      const multNow = Math.pow(2, dup.step);
      showToast(
        canNextStage
          ? `🔥 第 ${dup.step} 關翻倍成功 (×${multNow})！獎金累積 +${dup.currentPot} 🐟！可選見好就收或再拚！`
          : `👑 連環翻倍大滿貫 (×${multNow})！累積賺取 +${dup.currentPot} 🐟！`
      );
    } else {
      dup.stage = "done";
      dup.won = false;
      const avail = getGlobalStats().availableFish;
      const halfBack = Math.min(Math.floor((dup.currentPot || dup.basePayout || 0) / 2), avail);
      dup.penaltyPaid = halfBack;
      if (halfBack > 0) {
        state.catStats.spentFish = (state.catStats.spentFish || 0) + halfBack;
        arc.dailyNetWin = (arc.dailyNetWin || 0) - halfBack;
      }
      recordWrongQuestion(dup.item.nodeId, dup.item.qIdx);
      playSfx("tap");
      showToast(timedOut ? "⌛ 時間到！扣回半額獎金並收錄進錯題本！" : "📘 答錯收錄錯題本！已保留一半累積獎金！");
    }
    saveState();
    renderGlobalHUD();
    renderArcadeContent();
  }

  function startArcadeDoubleUp() {
    const dup = arcadeDoubleUpState;
    if (!dup || dup.stage !== "ready") return;
    dup.stage = "active";
    dup.timeLeft = dup.maxSec || 20;
    renderArcadeContent();
    setTimeout(() => {
      document.querySelector("#arcade-modal-body .arcade-doubleup-card")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 30);
    resumeArcadeDoubleUpTimer();
  }

  function continueArcadeDoubleUp() {
    const dup = arcadeDoubleUpState;
    if (!dup || dup.stage !== "stage_won") return;
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    if (dup.step >= (dup.maxSteps || 3) || (arc.dailyNetWin || 0) >= (cfg.dailyNetWinCap || 40)) {
      dup.stage = "done";
      renderArcadeContent();
      return;
    }
    const nextItem = pickDoubleUpQuestion(dup.usedKeys || []);
    if (!nextItem) {
      dup.stage = "done";
      renderArcadeContent();
      return;
    }
    const nextStep = dup.step + 1;
    const secList = Array.isArray(cfg.doubleUpSecByStage) && cfg.doubleUpSecByStage.length > 0 ? cfg.doubleUpSecByStage : [20, 18, 15];
    const nextSec = secList[Math.min(nextStep - 1, secList.length - 1)] || 15;
    dup.step = nextStep;
    dup.item = nextItem;
    if (!Array.isArray(dup.usedKeys)) dup.usedKeys = [];
    dup.usedKeys.push(nextItem.key);
    dup.answeredIdx = null;
    dup.won = false;
    dup.extraAwarded = 0;
    dup.penaltyPaid = 0;
    dup.maxSec = nextSec;
    dup.timeLeft = nextSec;
    dup.stage = "active";
    renderArcadeContent();
    setTimeout(() => {
      document.querySelector("#arcade-modal-body .arcade-doubleup-card")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 30);
    resumeArcadeDoubleUpTimer();
  }

  /* ==================== 🎯 賭場幸運輪盤（Roulette） ==================== */
  function evalRouletteWin(slot, betType, straightNum) {
    if (!slot) return { won: false, mult: 0, betLabel: "" };
    if (betType === "red") return { won: slot.color === "red", mult: 2, betLabel: "🔴 紅格 (2x)" };
    if (betType === "black") return { won: slot.color === "black", mult: 2, betLabel: "⚫ 黑格 (2x)" };
    if (betType === "odd") return { won: slot.num > 0 && slot.num % 2 === 1, mult: 2, betLabel: "🔢 單數 (2x)" };
    if (betType === "even") return { won: slot.num > 0 && slot.num % 2 === 0, mult: 2, betLabel: "💠 雙數 (2x)" };
    if (betType === "low") return { won: slot.num >= 1 && slot.num <= 4, mult: 3, betLabel: "1–4 區 (3x)" };
    if (betType === "mid") return { won: slot.num >= 5 && slot.num <= 8, mult: 3, betLabel: "5–8 區 (3x)" };
    if (betType === "high") return { won: slot.num >= 9 && slot.num <= 12, mult: 3, betLabel: "9–12 區 (3x)" };
    if (betType === "gold0") return { won: slot.num === 0, mult: 10, betLabel: "👑 幸運 0 (10x)" };
    if (betType === "straight") {
      const target = Number(straightNum) || 1;
      return { won: slot.num === target, mult: 8, betLabel: `🎯 單號 ${target} (8x)` };
    }
    return { won: false, mult: 0, betLabel: "" };
  }

  function renderRouletteWheelSvg(wheel, deg) {
    const n = wheel.length || 13;
    const slice = 360 / n;
    const cx = 130;
    const cy = 130;
    const r = 114;
    const toXY = (angleDeg, radius) => {
      const rad = ((angleDeg - 90) * Math.PI) / 180;
      return [cx + radius * Math.cos(rad), cy + radius * Math.sin(rad)];
    };

    const slicesHtml = wheel
      .map((slot, i) => {
        const mid = i * slice;
        const a0 = mid - slice / 2;
        const a1 = mid + slice / 2;
        const [x0, y0] = toXY(a0, r);
        const [x1, y1] = toXY(a1, r);
        const fill = slot.color === "gold" ? "#f59e0b" : slot.color === "red" ? "#dc2626" : "#1e293b";
        const textFill = slot.color === "gold" ? "#451a03" : "#ffffff";
        const [tx, ty] = toXY(mid, r * 0.75);
        const txt = slot.num === 0 ? "0👑" : String(slot.num);
        return `
          <path d="M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z"
                fill="${fill}" stroke="#fbbf24" stroke-width="1.5" />
          <text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" fill="${textFill}" font-size="${slot.num === 0 ? "11" : "13"}" font-weight="900"
                text-anchor="middle" dominant-baseline="central" transform="rotate(${mid.toFixed(2)} ${tx.toFixed(2)} ${ty.toFixed(2)})">${txt}</text>
        `;
      })
      .join("");

    return `
      <div class="arcade-roulette-stage">
        <div class="arcade-roulette-pointer">▼</div>
        <svg id="arcade-roulette-svg" class="arcade-roulette-svg" viewBox="0 0 260 260"
             style="transform: rotate(${deg.toFixed(2)}deg);">
          <circle cx="${cx}" cy="${cy}" r="${r + 7}" fill="#78350f" stroke="#facc15" stroke-width="4" />
          ${slicesHtml}
          <circle cx="${cx}" cy="${cy}" r="24" fill="#fef08a" stroke="#b45309" stroke-width="3" />
          <text x="${cx}" y="${cy}" fill="#78350f" font-size="14" font-weight="900" text-anchor="middle" dominant-baseline="central">🐾</text>
        </svg>
      </div>
    `;
  }

  function settleArcadeRoulette(quiet = false) {
    clearArcadeRouletteTimers();
    const out = arcadeRouletteState.pendingOutcome;
    arcadeRouletteState.pendingOutcome = null;
    arcadeRouletteState.spinning = false;
    if (!out) {
      if (!quiet) renderArcadeContent();
      return;
    }

    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const pityTarget = cfg.luckyPityTarget || 5;
    let actualPayout = 0;
    let capped = false;
    if (out.won) {
      const credited = creditArcadeWinnings(out.rawPayout);
      actualPayout = credited.actualPayout;
      capped = credited.capped;
      arc.luckyStars = 0;
      arc.totalWins = (arc.totalWins || 0) + 1;
      if (!quiet) {
        const bigWin = out.mult >= 8 || actualPayout >= 12;
        playSfx(bigWin ? "jackpot" : "catch");
        if (sceneManager && typeof sceneManager.playArcadeCelebration === "function") {
          sceneManager.playArcadeCelebration(bigWin);
        }
      }
      prepareDoubleUpChallenge(
        actualPayout,
        `🎯 轉盤命中 ${out.winSlot.color === "gold" ? "👑 0" : (out.winSlot.color === "red" ? "🔴" : "⚫") + " " + out.winSlot.num}`,
        "roulette"
      );
    } else {
      arc.luckyStars = Math.min(pityTarget, (arc.luckyStars || 0) + 1);
      if (!quiet) playSfx("tap");
    }

    arcadeRouletteState.lastResult = {
      won: out.won,
      winSlot: out.winSlot,
      betLabel: out.betLabel,
      betAmount: out.betAmount,
      mult: out.mult,
      payout: actualPayout,
      capped
    };
    saveState();
    renderGlobalHUD();
    if (!quiet) renderArcadeContent();
  }

  function spinArcadeRoulette() {
    if (arcadeRouletteState.spinning) return;
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const stats = getGlobalStats();
    const wheel = cfg.rouletteWheel || [];
    const bet = arcadeRouletteState.betAmount || 3;
    if (wheel.length === 0) return;

    if ((arc.tickets || 0) < 1) {
      showToast("🎟️ 遊樂券不足！勾選考點、過測驗或完成番茄鐘就能賺取！");
      return;
    }
    if ((arc.dailyNetWin || 0) >= (cfg.dailyNetWinCap || 40)) {
      showToast("🛡️ 今日淨贏已達 +40 🐟 防沉迷上限，歡迎明天再來或兌換獎勵！");
      return;
    }
    if (stats.availableFish < bet) {
      showToast(`🐟 小魚乾不足 ${bet} 條！`);
      return;
    }

    arc.tickets -= 1;
    state.catStats.spentFish = (state.catStats.spentFish || 0) + bet;
    arc.dailyNetWin = (arc.dailyNetWin || 0) - bet;
    clearArcadeDoubleUpTimer();
    arcadeDoubleUpState = null;
    arcadeRouletteState.lastResult = null;
    arcadeRouletteState.spinning = true;
    saveState();
    renderGlobalHUD();

    const pityTarget = cfg.luckyPityTarget || 5;
    const isPityGold = (arc.luckyStars || 0) >= pityTarget;
    let winIdx = Math.floor(Math.random() * wheel.length);
    if (isPityGold) {
      const candidates = wheel
        .map((s, idx) => (evalRouletteWin(s, arcadeRouletteState.betType, arcadeRouletteState.straightNum).won ? idx : -1))
        .filter((i) => i >= 0);
      if (candidates.length > 0) {
        winIdx = candidates[Math.floor(Math.random() * candidates.length)];
      }
    }
    const winSlot = wheel[winIdx];
    const check = evalRouletteWin(winSlot, arcadeRouletteState.betType, arcadeRouletteState.straightNum);
    const rawPayout = check.won ? bet * check.mult : 0;

    const sliceDeg = 360 / wheel.length;
    const oldDeg = arcadeRouletteState.rotationDeg || 0;
    const currentMod = ((oldDeg % 360) + 360) % 360;
    const jitter = (Math.random() - 0.5) * sliceDeg * 0.54;
    const centerTargetMod = (360 - ((winIdx * sliceDeg) % 360) + jitter + 360) % 360;
    const deltaMod = (centerTargetMod - currentMod + 360) % 360;
    const targetDeg = oldDeg + 360 * 5 + deltaMod;

    arcadeRouletteState.renderDeg = oldDeg;
    arcadeRouletteState.rotationDeg = targetDeg;
    arcadeRouletteState.pendingOutcome = {
      winIdx,
      winSlot,
      won: check.won,
      mult: check.mult,
      betLabel: check.betLabel,
      rawPayout,
      betAmount: bet
    };

    renderArcadeContent();
    playSfx("slot");
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const svg = document.getElementById("arcade-roulette-svg");
        if (svg) {
          svg.style.transition = "transform 2.8s cubic-bezier(0.12, 0.85, 0.22, 1)";
          svg.style.transform = `rotate(${targetDeg.toFixed(2)}deg)`;
        }
      });
    });

    const t1 = setTimeout(() => playSfx("slot"), 700);
    const t2 = setTimeout(() => playSfx("slot"), 1500);
    const t3 = setTimeout(() => settleArcadeRoulette(false), 2880);
    arcadeRouletteState.timers = [t1, t2, t3];
  }

  /* ==================== 🃏 喵喵 21 點（Blackjack） ==================== */
  function createShuffledDeck() {
    const suits = ["♠", "♥", "♦", "♣"];
    const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
    const deck = [];
    suits.forEach((suit) => {
      ranks.forEach((rank) => {
        deck.push({ suit, rank, isRed: suit === "♥" || suit === "♦" });
      });
    });
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck;
  }

  function evalBlackjackHand(cards) {
    let total = 0;
    let aces = 0;
    (cards || []).forEach((c) => {
      if (c.rank === "A") {
        aces += 1;
        total += 11;
      } else if (c.rank === "J" || c.rank === "Q" || c.rank === "K") {
        total += 10;
      } else {
        total += Number(c.rank) || 0;
      }
    });
    let softAces = aces;
    while (total > 21 && softAces > 0) {
      total -= 10;
      softAces -= 1;
    }
    const isNaturalBj = (cards || []).length === 2 && total === 21;
    return { total, isSoft: softAces > 0, isNaturalBj, isBust: total > 21 };
  }

  function renderPlayingCardHtml(card, hidden = false) {
    if (hidden) {
      return `<div class="arcade-card-face is-back">🐾</div>`;
    }
    return `
      <div class="arcade-card-face ${card.isRed ? "is-red" : ""}">
        <span class="arcade-card-corner">${escapeHtml(card.rank)}${card.suit}</span>
        <span class="arcade-card-center">${card.suit}</span>
      </div>
    `;
  }

  function resolveBlackjackOutcome(outcomeType) {
    const bj = arcadeBjState;
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const pityTarget = cfg.luckyPityTarget || 5;
    const stake = bj.bet * (bj.doubled ? 2 : 1);
    bj.phase = "done";

    let rawPayout = 0;
    let title = "";
    let isWin = false;
    let isPush = false;
    if (outcomeType === "bj") {
      rawPayout = Math.max(stake + 1, Math.round(stake * 2.5));
      title = "👑 天胡 Blackjack！(2.5x)";
      isWin = true;
    } else if (outcomeType === "charlie") {
      rawPayout = stake * 3;
      title = "🐉 五小龍達成！(3x)";
      isWin = true;
    } else if (outcomeType === "win") {
      rawPayout = stake * 2;
      title = "🎉 擊敗館長莊家！(2x)";
      isWin = true;
    } else if (outcomeType === "push") {
      isPush = true;
      title = "🤝 平手退還本金！";
    } else if (outcomeType === "bust") {
      title = "💥 爆牌了（超過 21 點）！";
    } else {
      title = "😿 館長點數較高，差一點點！";
    }

    let actualPayout = 0;
    let capped = false;
    if (isWin) {
      const credited = creditArcadeWinnings(rawPayout);
      actualPayout = credited.actualPayout;
      capped = credited.capped;
      arc.luckyStars = 0;
      arc.totalWins = (arc.totalWins || 0) + 1;
      playSfx(outcomeType === "bj" || outcomeType === "charlie" ? "jackpot" : "catch");
      if (sceneManager && typeof sceneManager.playArcadeCelebration === "function") {
        sceneManager.playArcadeCelebration(outcomeType === "bj" || outcomeType === "charlie");
      }
      prepareDoubleUpChallenge(actualPayout, title, "blackjack");
    } else if (isPush) {
      state.catStats.spentFish = Math.max(0, (state.catStats.spentFish || 0) - stake);
      arc.dailyNetWin = (arc.dailyNetWin || 0) + stake;
      actualPayout = stake;
      playSfx("splash");
    } else {
      arc.luckyStars = Math.min(pityTarget, (arc.luckyStars || 0) + 1);
      playSfx("tap");
    }

    bj.result = {
      isWin,
      isPush,
      stake,
      payout: actualPayout,
      capped,
      title
    };
    saveState();
    renderGlobalHUD();
    renderArcadeContent();
  }

  function startBlackjackRound() {
    if (arcadeBjState.phase === "playing") return;
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const stats = getGlobalStats();
    const bet = arcadeBjState.bet || 3;

    if ((arc.tickets || 0) < 1) {
      showToast("🎟️ 遊樂券不足！勾選考點、過測驗或完成番茄鐘就能賺取！");
      return;
    }
    if ((arc.dailyNetWin || 0) >= (cfg.dailyNetWinCap || 40)) {
      showToast("🛡️ 今日淨贏已達 +40 🐟 防沉迷上限，歡迎明天再來或兌換獎勵！");
      return;
    }
    if (stats.availableFish < bet) {
      showToast(`🐟 小魚乾不足 ${bet} 條！`);
      return;
    }

    arc.tickets -= 1;
    state.catStats.spentFish = (state.catStats.spentFish || 0) + bet;
    arc.dailyNetWin = (arc.dailyNetWin || 0) - bet;
    clearArcadeDoubleUpTimer();
    arcadeDoubleUpState = null;

    const deck = createShuffledDeck();
    const pityTarget = cfg.luckyPityTarget || 5;
    const isPityGold = (arc.luckyStars || 0) >= pityTarget;
    let playerHand;
    let dealerHand;

    if (isPityGold) {
      const aIdx = deck.findIndex((c) => c.rank === "A");
      const aCard = aIdx >= 0 ? deck.splice(aIdx, 1)[0] : deck.pop();
      const tIdx = deck.findIndex((c) => ["10", "J", "Q", "K"].includes(c.rank));
      const tCard = tIdx >= 0 ? deck.splice(tIdx, 1)[0] : deck.pop();
      playerHand = [aCard, tCard];
      const lowIdx = deck.findIndex((c) => ["4", "5", "6", "7", "8"].includes(c.rank));
      const d1 = lowIdx >= 0 ? deck.splice(lowIdx, 1)[0] : deck.pop();
      const d2 = deck.pop();
      dealerHand = [d1, d2];
    } else {
      playerHand = [deck.pop(), deck.pop()];
      dealerHand = [deck.pop(), deck.pop()];
    }

    arcadeBjState = {
      phase: "playing",
      bet,
      doubled: false,
      deck,
      playerHand,
      dealerHand,
      result: null
    };
    playSfx("tap");

    const pEval = evalBlackjackHand(playerHand);
    const dEval = evalBlackjackHand(dealerHand);
    if (pEval.isNaturalBj) {
      resolveBlackjackOutcome(dEval.isNaturalBj ? "push" : "bj");
      return;
    }
    saveState();
    renderGlobalHUD();
    renderArcadeContent();
  }

  function hitBlackjack() {
    const bj = arcadeBjState;
    if (bj.phase !== "playing" || bj.deck.length === 0) return;
    bj.playerHand.push(bj.deck.pop());
    playSfx("tap");
    const pEval = evalBlackjackHand(bj.playerHand);
    if (pEval.isBust) {
      resolveBlackjackOutcome("bust");
      return;
    }
    if (bj.playerHand.length >= 5) {
      resolveBlackjackOutcome("charlie");
      return;
    }
    if (pEval.total === 21) {
      standBlackjack();
      return;
    }
    renderArcadeContent();
  }

  function standBlackjack() {
    const bj = arcadeBjState;
    if (bj.phase !== "playing") return;
    while (evalBlackjackHand(bj.dealerHand).total < 17 && bj.deck.length > 0) {
      bj.dealerHand.push(bj.deck.pop());
    }
    const pEval = evalBlackjackHand(bj.playerHand);
    const dEval = evalBlackjackHand(bj.dealerHand);
    if (dEval.isBust || pEval.total > dEval.total) {
      resolveBlackjackOutcome("win");
    } else if (pEval.total === dEval.total) {
      resolveBlackjackOutcome("push");
    } else {
      resolveBlackjackOutcome("lose");
    }
  }

  function doubleBlackjack() {
    const bj = arcadeBjState;
    if (bj.phase !== "playing" || bj.playerHand.length !== 2 || bj.doubled) return;
    const stats = getGlobalStats();
    if (stats.availableFish < bj.bet) {
      showToast(`🐟 加倍下注需再補 ${bj.bet} 條小魚乾！`);
      return;
    }
    const arc = ensureArcadeDailyState();
    state.catStats.spentFish = (state.catStats.spentFish || 0) + bj.bet;
    arc.dailyNetWin = (arc.dailyNetWin || 0) - bj.bet;
    bj.doubled = true;
    bj.playerHand.push(bj.deck.pop());
    playSfx("slot");
    const pEval = evalBlackjackHand(bj.playerHand);
    if (pEval.isBust) {
      resolveBlackjackOutcome("bust");
      return;
    }
    standBlackjack();
  }

  /* ==================== 🧠 考點記憶牌卡（Memory Flip） ==================== */
  function startMemoryGame() {
    if (arcadeMemoryState.phase === "preview" || arcadeMemoryState.phase === "playing") return;
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const stats = getGlobalStats();
    const cost = cfg.memoryCost || 2;

    if ((arc.tickets || 0) < 1) {
      showToast("🎟️ 遊樂券不足！勾選考點、過測驗或完成番茄鐘就能賺取！");
      return;
    }
    if ((arc.dailyNetWin || 0) >= (cfg.dailyNetWinCap || 40)) {
      showToast("🛡️ 今日淨贏已達 +40 🐟 防沉迷上限，歡迎明天再來或兌換獎勵！");
      return;
    }
    if (stats.availableFish < cost) {
      showToast(`🐟 每局記憶牌卡需 ${cost} 條小魚乾！`);
      return;
    }

    clearArcadeMemoryTimers(false);
    clearArcadeDoubleUpTimer();
    arcadeDoubleUpState = null;

    arc.tickets -= 1;
    state.catStats.spentFish = (state.catStats.spentFish || 0) + cost;
    arc.dailyNetWin = (arc.dailyNetWin || 0) - cost;

    const mode = arcadeMemoryState.mode === "icons" ? "icons" : "study";
    const pool = (mode === "icons" ? cfg.memoryIconPairs : cfg.memoryStudyPairs) || [];
    const shuffledPool = [...pool];
    for (let i = shuffledPool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledPool[i], shuffledPool[j]] = [shuffledPool[j], shuffledPool[i]];
    }
    const chosen = shuffledPool.slice(0, 6);
    const deckCards = [];
    chosen.forEach((pair) => {
      if (mode === "icons") {
        deckCards.push({
          pairId: pair.id,
          side: "A",
          subject: pair.sub,
          color: "#e11d48",
          icon: pair.icon,
          mainText: pair.label,
          flipped: true,
          matched: false
        });
        deckCards.push({
          pairId: pair.id,
          side: "B",
          subject: pair.sub,
          color: "#e11d48",
          icon: pair.icon,
          mainText: pair.label,
          flipped: true,
          matched: false
        });
      } else {
        deckCards.push({
          pairId: pair.id,
          side: "概念",
          subject: pair.subject,
          color: pair.color || "#3b82f6",
          icon: "",
          mainText: pair.a,
          flipped: true,
          matched: false
        });
        deckCards.push({
          pairId: pair.id,
          side: "重點",
          subject: pair.subject,
          color: pair.color || "#3b82f6",
          icon: "",
          mainText: pair.b,
          flipped: true,
          matched: false
        });
      }
    });
    for (let i = deckCards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deckCards[i], deckCards[j]] = [deckCards[j], deckCards[i]];
    }

    arcadeMemoryState = {
      phase: "preview",
      mode,
      cards: deckCards,
      flippedIndices: [],
      locked: true,
      moves: 0,
      matchedPairs: 0,
      result: null,
      timers: []
    };
    saveState();
    renderGlobalHUD();
    renderArcadeContent();
    playSfx("splash");

    const tid = setTimeout(() => {
      if (arcadeMemoryState.phase !== "preview") return;
      arcadeMemoryState.cards.forEach((c) => {
        if (!c.matched) c.flipped = false;
      });
      arcadeMemoryState.phase = "playing";
      arcadeMemoryState.locked = false;
      renderArcadeContent();
    }, 1800);
    arcadeMemoryState.timers = [tid];
  }

  function finishMemoryGame() {
    clearArcadeMemoryTimers(false);
    const mem = arcadeMemoryState;
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const pityTarget = cfg.luckyPityTarget || 5;
    const isPityGold = (arc.luckyStars || 0) >= pityTarget;

    mem.phase = "done";
    mem.locked = false;

    let grade = "C";
    let rawPayout = 1;
    let label = "🌱 完賽鼓勵獎";
    if (mem.moves <= 9) {
      grade = "S";
      rawPayout = 8;
      label = "👑 S 級閃電記憶！";
    } else if (mem.moves <= 13) {
      grade = "A";
      rawPayout = 5;
      label = "🌟 A 級學霸配對！";
    } else if (mem.moves <= 17) {
      grade = "B";
      rawPayout = 3;
      label = "👍 B 級穩健過關！";
    }

    if (isPityGold) {
      rawPayout += 2;
      arc.luckyStars = 0;
      label += "（⭐ 保底 +2 🐟！）";
    } else if (grade === "C") {
      arc.luckyStars = Math.min(pityTarget, (arc.luckyStars || 0) + 1);
    } else {
      arc.luckyStars = 0;
      arc.totalWins = (arc.totalWins || 0) + 1;
    }

    const credited = creditArcadeWinnings(rawPayout);
    const actualPayout = credited.actualPayout;
    playSfx(grade === "S" ? "jackpot" : "catch");
    if (grade === "S" || grade === "A") {
      if (sceneManager && typeof sceneManager.playArcadeCelebration === "function") {
        sceneManager.playArcadeCelebration(grade === "S");
      }
      if (actualPayout >= 2) {
        prepareDoubleUpChallenge(actualPayout, `${label} (${mem.moves} 步)`, "memory");
      }
    }

    mem.result = {
      grade,
      moves: mem.moves,
      label,
      payout: actualPayout,
      capped: credited.capped
    };
    saveState();
    renderGlobalHUD();
    renderArcadeContent();
  }

  function flipMemoryCard(idx) {
    const mem = arcadeMemoryState;
    if (mem.phase !== "playing" || mem.locked) return;
    const card = mem.cards[idx];
    if (!card || card.flipped || card.matched) return;

    card.flipped = true;
    mem.flippedIndices.push(idx);
    playSfx("tap");

    if (mem.flippedIndices.length < 2) {
      renderArcadeContent();
      return;
    }

    mem.moves += 1;
    const [i0, i1] = mem.flippedIndices;
    const c0 = mem.cards[i0];
    const c1 = mem.cards[i1];

    if (c0 && c1 && c0.pairId === c1.pairId) {
      c0.matched = true;
      c1.matched = true;
      mem.flippedIndices = [];
      mem.matchedPairs += 1;
      playSfx("splash");
      if (mem.matchedPairs >= 6) {
        finishMemoryGame();
      } else {
        renderArcadeContent();
      }
    } else {
      mem.locked = true;
      renderArcadeContent();
      const tid = setTimeout(() => {
        if (c0 && !c0.matched) c0.flipped = false;
        if (c1 && !c1.matched) c1.flipped = false;
        mem.flippedIndices = [];
        mem.locked = false;
        renderArcadeContent();
      }, 720);
      mem.timers.push(tid);
    }
  }

  function redeemArcadeReward(rewardId) {
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const reward = (cfg.rewards || []).find((r) => r.id === rewardId);
    if (!reward) return;
    const owned = arc.ownedRewards.includes(rewardId);

    if (!owned) {
      const stats = getGlobalStats();
      if (stats.availableFish < reward.cost) {
        showToast(`🐟 還差 ${reward.cost - stats.availableFish} 條小魚乾！`);
        return;
      }
      state.catStats.spentFish = (state.catStats.spentFish || 0) + reward.cost;
      arc.ownedRewards.push(rewardId);
      if (reward.kind === "cosmetic" && !arc.equippedRewards.includes(rewardId)) {
        arc.equippedRewards.push(rewardId);
      }
      saveState();
      renderGlobalHUD();
      playSfx("jackpot");
      if (sceneManager) {
        if (typeof sceneManager.syncArcadeCosmetics === "function") {
          sceneManager.syncArcadeCosmetics(arc.equippedRewards);
        }
        if (typeof sceneManager.playArcadeCelebration === "function") {
          sceneManager.playArcadeCelebration(true);
        }
      }
      showToast(`🎁 成功兌換【${reward.name}】！`);
      renderArcadeContent();
      return;
    }

    if (reward.kind === "cosmetic") {
      const idx = arc.equippedRewards.indexOf(rewardId);
      if (idx >= 0) {
        arc.equippedRewards.splice(idx, 1);
        showToast(`已取下【${reward.name}】`);
      } else {
        arc.equippedRewards.push(rewardId);
        showToast(`✨ 已裝備【${reward.name}】！`);
      }
      saveState();
      if (sceneManager && typeof sceneManager.syncArcadeCosmetics === "function") {
        sceneManager.syncArcadeCosmetics(arc.equippedRewards);
      }
      renderArcadeContent();
    } else if (reward.kind === "action") {
      closeArcadeModal(true);
      playSfx("jackpot");
      if (sceneManager && typeof sceneManager.playArcadeCelebration === "function") {
        sceneManager.playArcadeCelebration(true);
      }
      showToast("🎆 派對煙火禮砲施放中！");
    }
  }

  function renderArcadeDoubleUpBlock(forTab) {
    const dup = arcadeDoubleUpState;
    if (!dup || (forTab && dup.sourceTab !== forTab)) return "";
    const curStep = dup.step || 1;
    const maxSteps = dup.maxSteps || 3;
    const nextMult = Math.pow(2, curStep);
    const chainPills = Array.from({ length: maxSteps }, (_, i) => {
      const stepNum = i + 1;
      const mult = Math.pow(2, stepNum);
      const isDoneStep = stepNum < curStep || (stepNum === curStep && (dup.stage === "stage_won" || (dup.stage === "done" && dup.won)));
      const isCur = stepNum === curStep && dup.stage === "active";
      return `<span class="arcade-chain-badge ${isDoneStep ? "is-cleared" : isCur ? "is-current" : ""}">第 ${stepNum} 關 ×${mult}</span>`;
    }).join("");

    if (dup.stage === "ready") {
      return `
        <div class="arcade-doubleup-card" style="margin-top:12px;">
          <div class="arcade-chain-strip">${chainPills}</div>
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
            <div>
              <div style="font-size:15px;font-weight:900;color:#b45309;">🃏 DQ 連環錯題翻倍（×2 → ×4 → ×8）！</div>
              <div style="font-size:12.5px;color:#475569;margin-top:2px;">
                限時 <strong>${dup.maxSec} 秒</strong>答對 1 題（${dup.item.fromWrongBank ? "優先自你的錯題本出題！" : "錯題本為 0 改出跨科隨機挑戰！"}），目前獎金 <strong>+${dup.currentPot} 🐟 直接翻倍 (×2)</strong>！答對可再挑戰下一關或見好就收！
              </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="primary-btn" id="arcade-start-dup-btn">🔥 拚翻倍 (×2)！</button>
              <button type="button" class="secondary-btn" id="arcade-keep-win-btn">🐟 見好就收</button>
            </div>
          </div>
        </div>
      `;
    }

    const q = dup.item.qObj;
    const isStageWon = dup.stage === "stage_won";
    const isDone = dup.stage === "done";
    const showOutcome = isStageWon || isDone;
    const pct = Math.max(0, Math.min(100, (dup.timeLeft / (dup.maxSec || 20)) * 100));
    const optsHtml = (q.options || [])
      .map((optText, oIdx) => {
        let cls = "";
        if (showOutcome) {
          if (oIdx === q.answer) cls = "is-correct";
          else if (dup.answeredIdx === oIdx && oIdx !== q.answer) cls = "is-wrong";
        }
        return `<button type="button" class="quiz-opt-btn ${cls}" data-dup-opt="${oIdx}" ${showOutcome ? "disabled" : ""}>
          ${String.fromCharCode(65 + oIdx)}. ${escapeHtml(optText)}
        </button>`;
      })
      .join("");

    const nextStepMult = Math.pow(2, curStep + 1);
    return `
      <div class="arcade-doubleup-card" style="margin-top:12px;">
        <div class="arcade-chain-strip">${chainPills}<span class="arcade-chain-pot">累積彩金：+${dup.currentPot} 🐟</span></div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <strong style="font-size:14px;color:#0f172a;">
            🃏 第 ${curStep} 關 (×${nextMult})（${escapeHtml(dup.item.found.island.subject)}・${dup.item.fromWrongBank ? "📕 錯題" : "🎲 隨機"}）
          </strong>
          <strong id="arcade-dup-sec" style="color:${dup.timeLeft <= 5 ? "#dc2626" : "#b45309"};">${dup.timeLeft}s</strong>
        </div>
        <div class="arcade-timer-track"><div class="arcade-timer-fill" id="arcade-dup-fill" style="width:${pct}%;"></div></div>
        <div style="font-size:14px;font-weight:800;margin-bottom:10px;line-height:1.5;">${escapeHtml(q.q || q.question || "")}</div>
        <div style="display:flex;flex-direction:column;gap:6px;">${optsHtml}</div>
        ${
          isStageWon
            ? `<div style="margin-top:10px;padding:12px;border-radius:12px;background:#ecfdf5;border:1.5px solid #6ee7b7;font-size:12.5px;line-height:1.55;">
                <strong>🎉 第 ${curStep} 關翻倍成功 (×${nextMult})！本關 +${dup.extraAwarded} 🐟，目前累積 +${dup.currentPot} 🐟！</strong><br/>
                💡 解析：${escapeHtml(q.explain || q.explanation || "")}
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
                  <button type="button" class="primary-btn" id="arcade-next-dup-btn">🔥 再翻倍！(第 ${curStep + 1} 關 ×${nextStepMult})</button>
                  <button type="button" class="secondary-btn" id="arcade-keep-win-btn">🐟 見好就收 (+${dup.currentPot} 🐟)</button>
                </div>
              </div>`
            : isDone
            ? `<div style="margin-top:10px;padding:10px;border-radius:10px;background:${dup.won ? "#ecfdf5" : "#fff1f2"};font-size:12.5px;line-height:1.5;">
                <strong>${dup.won ? `👑 連環翻倍達成！總計累積 +${dup.currentPot} 🐟！` : `😅 差一點！扣回半額 -${dup.penaltyPaid} 🐟（保留一半彩金）`}</strong><br/>
                💡 解析：${escapeHtml(q.explain || q.explanation || "")}
              </div>`
            : ""
        }
      </div>
    `;
  }

  function renderArcadeContent() {
    const body = document.getElementById("arcade-modal-body");
    if (!body) return;
    const cfg = getArcadeCfg();
    const arc = ensureArcadeDailyState();
    const stats = getGlobalStats();
    const pityTarget = cfg.luckyPityTarget || 5;
    const isPityGold = (arc.luckyStars || 0) >= pityTarget;

    const statusHtml = `
      <div class="arcade-status-strip">
        <span class="arcade-pill">🐟 小魚乾：<strong>${stats.availableFish}</strong></span>
        <span class="arcade-pill">🎟️ 遊樂券：<strong>${arc.tickets} / ${cfg.maxTickets || 12}</strong></span>
        <span class="arcade-pill">🛡️ 今日淨贏：<strong>${arc.dailyNetWin >= 0 ? "+" : ""}${arc.dailyNetWin} / +${cfg.dailyNetWinCap || 40} 🐟</strong></span>
        <span class="arcade-pill ${isPityGold ? "is-gold" : ""}">⭐ 幸運保底：<strong>${arc.luckyStars}/${pityTarget}</strong></span>
      </div>
      ${
        isPityGold
          ? `<div class="arcade-pity-banner">✨ 幸運保底已集滿 ${pityTarget} 顆星！下局【競速 / 拉霸 / 輪盤 / 21點 / 記憶牌卡】享超強好運加持或保底大獎！</div>`
          : ""
      }
      <div class="arcade-tabs">
        <button type="button" class="arcade-tab-btn ${arcadeTab === "race" ? "is-active" : ""}" data-arcade-tab="race">🐱 3D 競速</button>
        <button type="button" class="arcade-tab-btn ${arcadeTab === "slot" ? "is-active" : ""}" data-arcade-tab="slot">🎰 轉轉樂</button>
        <button type="button" class="arcade-tab-btn ${arcadeTab === "roulette" ? "is-active" : ""}" data-arcade-tab="roulette">🎯 幸運轉盤</button>
        <button type="button" class="arcade-tab-btn ${arcadeTab === "blackjack" ? "is-active" : ""}" data-arcade-tab="blackjack">🃏 21 點</button>
        <button type="button" class="arcade-tab-btn ${arcadeTab === "memory" ? "is-active" : ""}" data-arcade-tab="memory">🧠 記憶牌卡</button>
        <button type="button" class="arcade-tab-btn ${arcadeTab === "rewards" ? "is-active" : ""}" data-arcade-tab="rewards">🎁 限定兌換 (${(arc.ownedRewards || []).length}/${(cfg.rewards || []).length})</button>
      </div>
    `;

    let panelHtml = "";
    if (arcadeTab === "race") {
      const card = generateArcadeRaceCard(false);
      const laneBadges = ["①", "②", "③", "④"];
      let resultBanner = "";
      if (arcadeLastRaceResult) {
        const res = arcadeLastRaceResult;
        resultBanner = `
          <div class="arcade-result-card" style="margin-bottom:12px;">
            <div style="font-size:16px;font-weight:900;color:${res.won ? "#b45309" : "#334155"};">
              ${res.won ? `🏆 應援成功！${res.winner.emoji} ${res.winner.name} 奪冠，賺回 +${res.payout} 🐟！` : `🏁 ${res.winner.emoji} ${res.winner.name} 衝線奪冠！你的 ${res.pickedRacer.emoji} ${res.pickedRacer.name} 獲得幸運 ⭐ +1（累積 ${res.luckyStars}/${pityTarget}）`}
              ${res.capped ? "（已達今日 +40 🐟 上限）" : ""}
            </div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">
              名次：${res.ranking.map((r, i) => `#${i + 1} ${r.emoji}${r.name}`).join(" ＞ ")}
            </div>
            ${renderArcadeDoubleUpBlock("race")}
          </div>
        `;
      }

      const cardsHtml = card.racers
        .map((r, idx) => {
          const isSel = arcadeSelectedLane === idx;
          const unlocked = hasArcadeRaceIntel(r);
          const tipText = unlocked
            ? r.mood === "hot"
              ? r.insiderHot
              : r.mood === "sleepy"
              ? r.insiderSleepy
              : `📖 情報：${r.name}狀態平穩，憑臨場加速節奏決勝負！`
            : `🔒 ${r.islandLabel}進度達 25% 或撿情報即解鎖賽前提示`;
          return `
            <button type="button" class="arcade-racer-card ${isSel ? "is-selected" : ""}" data-race-lane="${idx}">
              <div class="arcade-racer-head">
                <span class="arcade-racer-lane">
                  <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${r.color};"></span>
                  ${laneBadges[idx]} ${r.emoji} ${escapeHtml(r.name)}
                </span>
                <span class="arcade-odds-badge">${r.odds}x</span>
              </div>
              <div class="arcade-racer-meta">${escapeHtml(r.styleTag)}・所屬：${escapeHtml(r.islandLabel)}</div>
              <div class="arcade-intel-tip ${unlocked ? "is-unlocked" : "is-locked"}">${escapeHtml(tipText)}</div>
            </button>
          `;
        })
        .join("");

      const betBtns = (cfg.betChoices || [1, 3, 5, 10])
        .map(
          (val) => `<button type="button" class="arcade-bet-btn ${arcadeSelectedBet === val ? "is-active" : ""}" data-race-bet="${val}">${val} 🐟</button>`
        )
        .join("");
      const pickedName = card.racers[arcadeSelectedLane] ? `${card.racers[arcadeSelectedLane].emoji} ${card.racers[arcadeSelectedLane].name}` : "";

      panelHtml = `
        ${resultBanner}
        <div class="arcade-section-bar">
          <div style="font-size:13px;font-weight:800;color:#0f172a;">🏁 選擇 1 位參賽貓咪並在 3D 四線跑道實況開跑（消耗 1 🎟️）</div>
          <button type="button" class="secondary-btn small-action-btn" id="arcade-shuffle-card-btn">🎲 換一組選手</button>
        </div>
        <div class="arcade-racer-grid">${cardsHtml}</div>
        <div class="arcade-bet-bar">
          <div class="arcade-bet-choices">
            <span style="font-size:12.5px;font-weight:800;color:#334155;">應援魚乾（單場上限 ${cfg.maxBet || 10} 🐟）：</span>
            ${betBtns}
          </div>
          <button type="button" class="primary-btn" id="arcade-start-race-btn">🏁 應援 ${escapeHtml(pickedName)} 開跑！</button>
        </div>
        <p style="font-size:11.5px;color:var(--text-muted);margin-top:8px;">
          💡 遊樂券獲取：每日自動領 3 張，或透過勾選考點 (+1)、通過測驗 (+2)、錯題訂正 (+1)、完成番茄鐘 (+2) 賺取！
        </p>
      `;
    } else if (arcadeTab === "slot") {
      const slotRes = arcadeSlotState.lastResult;
      const payHtml = (cfg.slotSymbols || [])
        .map((s) => `<span class="arcade-pay-chip">${s.icon}×3 = ${s.tripleMult}x</span>`)
        .join("");

      panelHtml = `
        <div class="arcade-slot-machine">
          <div style="font-size:16px;font-weight:900;">🎰 考運轉轉樂・三連滿分金盃最高 ${(cfg.slotSymbols[0] && cfg.slotSymbols[0].tripleMult) || 12} 倍！</div>
          <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">每次消耗 1 🎟️ ＋ ${cfg.slotCost || 2} 🐟，二連即回補、三連爆大獎！</div>
          <div class="arcade-slot-reels">
            ${[0, 1, 2]
              .map(
                (i) =>
                  `<div class="arcade-slot-reel ${arcadeSlotState.spinning ? "is-spinning" : ""}" id="arcade-reel-${i}">${arcadeSlotState.reels[i] || "👑"}</div>`
              )
              .join("")}
          </div>
          <button type="button" class="primary-btn" id="arcade-slot-spin-btn" ${arcadeSlotState.spinning ? "disabled" : ""}>
            ${arcadeSlotState.spinning ? "🎰 轉動開獎中…" : `🎰 拉霸一轉！（1 🎟️ + ${cfg.slotCost || 2} 🐟）`}
          </button>
          <div class="arcade-paytable">${payHtml}<span class="arcade-pay-chip">任二相同 = 3 🐟</span></div>
        </div>
        ${
          slotRes
            ? `<div class="arcade-result-card">
                <div style="font-size:15px;font-weight:900;color:${slotRes.won ? "#b45309" : "#334155"};">
                  ${slotRes.won ? `${slotRes.title} 獲得 +${slotRes.payout} 🐟！` : `😅 開出 ${slotRes.icons.join(" ")}，幸運星 +1（${arc.luckyStars}/${pityTarget}）！`}
                  ${slotRes.capped ? "（已達今日 +40 🐟 上限）" : ""}
                </div>
                ${renderArcadeDoubleUpBlock("slot")}
              </div>`
            : ""
        }
      `;
    } else if (arcadeTab === "roulette") {
      const wheel = cfg.rouletteWheel || [];
      const bets = cfg.rouletteBets || [];
      const rState = arcadeRouletteState;
      const rRes = rState.lastResult;
      const wheelDeg = rState.spinning && typeof rState.renderDeg === "number" ? rState.renderDeg : rState.rotationDeg || 0;

      const outsideBtns = bets
        .map(
          (b) => `<button type="button" class="arcade-roul-btn ${rState.betType === b.id ? "is-active" : ""}" data-roul-bet="${b.id}" ${rState.spinning ? "disabled" : ""}>${escapeHtml(b.label)}</button>`
        )
        .join("");

      const numBtns = Array.from({ length: 12 }, (_, idx) => {
        const num = idx + 1;
        const slot = wheel.find((w) => w.num === num);
        const colCls = slot && slot.color === "red" ? "is-red" : "is-black";
        const actCls = rState.betType === "straight" && Number(rState.straightNum) === num ? "is-active" : "";
        return `<button type="button" class="arcade-roul-num ${colCls} ${actCls}" data-roul-num="${num}" ${rState.spinning ? "disabled" : ""}>${num}</button>`;
      }).join("");

      const chipBtns = (cfg.betChoices || [1, 3, 5, 10])
        .map(
          (val) => `<button type="button" class="arcade-bet-btn ${rState.betAmount === val ? "is-active" : ""}" data-roul-chip="${val}" ${rState.spinning ? "disabled" : ""}>${val} 🐟</button>`
        )
        .join("");

      panelHtml = `
        <div class="arcade-roulette-layout">
          <div class="arcade-roulette-wheel-col">
            ${renderRouletteWheelSvg(wheel, wheelDeg)}
          </div>
          <div class="arcade-roulette-bet-col">
            <div style="font-size:14px;font-weight:900;color:#0f172a;margin-bottom:6px;">🎯 選擇押注類型（消耗 1 🎟️）</div>
            <div class="arcade-roul-grid">${outsideBtns}</div>
            <div style="font-size:12px;font-weight:800;color:#475569;margin:10px 0 6px;">或精準直押單一幸運號（命中 <strong>8x</strong>！）：</div>
            <div class="arcade-roul-numgrid">${numBtns}</div>
            <div class="arcade-bet-bar" style="margin-top:10px;">
              <div class="arcade-bet-choices">${chipBtns}</div>
              <button type="button" class="primary-btn" id="arcade-roulette-spin-btn" ${rState.spinning ? "disabled" : ""}>
                ${rState.spinning ? "🎯 輪盤飛轉中…" : `🎯 開始旋轉！（${rState.betAmount} 🐟）`}
              </button>
            </div>
          </div>
        </div>
        ${
          rRes
            ? `<div class="arcade-result-card" style="margin-top:12px;">
                <div style="font-size:15px;font-weight:900;color:${rRes.won ? "#b45309" : "#334155"};">
                  ${rRes.won
                    ? `🎊 指針停在 ${rRes.winSlot.color === "gold" ? "👑 0" : (rRes.winSlot.color === "red" ? "🔴" : "⚫") + " " + rRes.winSlot.num}！命中【${escapeHtml(rRes.betLabel)}】贏得 +${rRes.payout} 🐟！`
                    : `😅 開出 ${rRes.winSlot.color === "gold" ? "👑 0" : (rRes.winSlot.color === "red" ? "🔴" : "⚫") + " " + rRes.winSlot.num}，幸運星 +1（${arc.luckyStars}/${pityTarget}）！`}
                  ${rRes.capped ? "（已達今日 +40 🐟 上限）" : ""}
                </div>
                ${renderArcadeDoubleUpBlock("roulette")}
              </div>`
            : ""
        }
      `;
    } else if (arcadeTab === "blackjack") {
      const bj = arcadeBjState;
      const isPlaying = bj.phase === "playing";
      const pEval = evalBlackjackHand(bj.playerHand);
      const dEval = evalBlackjackHand(bj.dealerHand);
      const dealerShownText =
        bj.phase === "idle"
          ? "待發牌"
          : isPlaying
          ? `明牌 ${evalBlackjackHand([bj.dealerHand[0]]).total} + ？`
          : `${dEval.total} 點${dEval.isBust ? "（爆牌！）" : dEval.isNaturalBj ? "（Blackjack！）" : ""}`;
      const playerShownText =
        bj.phase === "idle"
          ? "待發牌"
          : `${pEval.total} 點${pEval.isSoft ? "（含 A=11）" : ""}${pEval.isBust ? "（爆牌！）" : pEval.isNaturalBj ? "（Blackjack！）" : ""}`;

      const betBtns = (cfg.betChoices || [1, 3, 5, 10])
        .map(
          (val) => `<button type="button" class="arcade-bet-btn ${bj.bet === val ? "is-active" : ""}" data-bj-bet="${val}" ${isPlaying ? "disabled" : ""}>${val} 🐟</button>`
        )
        .join("");

      panelHtml = `
        <div class="arcade-bj-table">
          <div class="arcade-bj-row">
            <div class="arcade-bj-label">🎩 館長莊家：<span class="arcade-bj-score">${dealerShownText}</span></div>
            <div class="arcade-bj-cards">
              ${
                bj.dealerHand.length > 0
                  ? bj.dealerHand.map((c, idx) => renderPlayingCardHtml(c, isPlaying && idx === 1)).join("")
                  : `<span style="color:#bbf7d0;font-size:12.5px;">莊家點數小於 17 必補牌；A 可算 1 或 11 點</span>`
              }
            </div>
          </div>
          <hr class="arcade-bj-divider" />
          <div class="arcade-bj-row">
            <div class="arcade-bj-label">🐆 你的手牌：<span class="arcade-bj-score">${playerShownText}</span></div>
            <div class="arcade-bj-cards">
              ${
                bj.playerHand.length > 0
                  ? bj.playerHand.map((c) => renderPlayingCardHtml(c, false)).join("")
                  : `<span style="color:#bbf7d0;font-size:12.5px;">起手 21 點 2.5x｜過五關（五小龍）3x｜一般勝利 2x｜平手退注</span>`
              }
            </div>
          </div>
        </div>
        <div class="arcade-bet-bar" style="margin-top:12px;">
          <div class="arcade-bet-choices">
            <span style="font-size:12.5px;font-weight:800;color:#334155;">本局押注（1 🎟️）：</span>
            ${betBtns}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${
              isPlaying
                ? `<button type="button" class="primary-btn" id="arcade-bj-hit-btn">🃏 要牌 (Hit)</button>
                   <button type="button" class="secondary-btn" id="arcade-bj-stand-btn">✋ 停牌 (Stand)</button>
                   ${bj.playerHand.length === 2 && !bj.doubled ? `<button type="button" class="secondary-btn" id="arcade-bj-double-btn">⚡ 加倍下注</button>` : ""}`
                : `<button type="button" class="primary-btn" id="arcade-bj-deal-btn">🃏 發牌開局！（${bj.bet} 🐟）</button>`
            }
          </div>
        </div>
        ${
          bj.result
            ? `<div class="arcade-result-card" style="margin-top:12px;">
                <div style="font-size:15px;font-weight:900;color:${bj.result.isWin ? "#b45309" : bj.result.isPush ? "#0369a1" : "#334155"};">
                  ${bj.result.title} ${bj.result.isWin ? `贏得 +${bj.result.payout} 🐟！` : bj.result.isPush ? `已退回 ${bj.result.stake} 🐟` : `幸運星 +1（${arc.luckyStars}/${pityTarget}）`}
                  ${bj.result.capped ? "（已達今日 +40 🐟 上限）" : ""}
                </div>
                ${renderArcadeDoubleUpBlock("blackjack")}
              </div>`
            : ""
        }
      `;
    } else if (arcadeTab === "memory") {
      const mem = arcadeMemoryState;
      const inRound = mem.phase === "preview" || mem.phase === "playing";
      const cost = cfg.memoryCost || 2;

      const cardsHtml = mem.cards
        .map((c, idx) => {
          const isOpen = c.flipped || c.matched;
          return `
            <button type="button" class="arcade-mem-card ${isOpen ? "is-open" : ""} ${c.matched ? "is-matched" : ""}" data-mem-card="${idx}" ${mem.phase !== "playing" || mem.locked || isOpen ? "disabled" : ""}>
              ${
                isOpen
                  ? `<div class="arcade-mem-inner">
                      <span class="arcade-mem-badge" style="background:${c.color};">${escapeHtml(c.subject)}</span>
                      ${c.icon ? `<span class="arcade-mem-icon">${c.icon}</span>` : ""}
                      <span class="arcade-mem-text">${escapeHtml(c.mainText)}</span>
                    </div>`
                  : `<div class="arcade-mem-back">🐾<span>記憶牌卡</span></div>`
              }
            </button>
          `;
        })
        .join("");

      panelHtml = `
        <div class="arcade-section-bar">
          <div>
            <div style="font-size:13.5px;font-weight:900;color:#0f172a;">🧠 12 張配對記憶挑戰（消耗 1 🎟️ + ${cost} 🐟｜先記 1.8 秒再翻牌）</div>
            <div style="font-size:11.5px;color:#475569;margin-top:2px;">評等：≤9 步 S 級 (+8 🐟＋翻倍)｜10–13 步 A 級 (+5 🐟＋翻倍)｜14–17 步 B 級 (+3 🐟)｜≥18 步 (+1 🐟)</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <button type="button" class="arcade-bet-btn ${mem.mode === "study" ? "is-active" : ""}" data-mem-mode="study" ${inRound ? "disabled" : ""}>📚 六科考點配對</button>
            <button type="button" class="arcade-bet-btn ${mem.mode === "icons" ? "is-active" : ""}" data-mem-mode="icons" ${inRound ? "disabled" : ""}>🐱 貓咪徽章版</button>
            <button type="button" class="primary-btn small-action-btn" id="arcade-mem-start-btn" ${inRound ? "disabled" : ""}>
              ${mem.phase === "preview" ? "👀 記憶預覽中…" : mem.phase === "playing" ? `配對中 (${mem.matchedPairs}/6・${mem.moves} 步)` : `🧠 開始配對！（1 🎟️ + ${cost} 🐟）`}
            </button>
          </div>
        </div>
        ${
          mem.cards.length > 0
            ? `<div style="display:flex;gap:12px;font-size:12.5px;font-weight:800;color:#334155;margin-bottom:8px;">
                <span>已配對：<strong>${mem.matchedPairs} / 6 對</strong></span>
                <span>翻牌步數：<strong>${mem.moves} 步</strong></span>
                <span>${mem.phase === "preview" ? "⏳ 快記住每張考點位置！" : mem.phase === "playing" ? "✨ 請點選配對的兩張卡片" : "🏁 本局已完成！"}</span>
              </div>
              <div class="arcade-memory-grid">${cardsHtml}</div>`
            : `<div class="arcade-memory-empty">請選擇上方模式並點「開始配對！」，一次翻開 12 張卡片記憶 1.8 秒後正式計步！</div>`
        }
        ${
          mem.result
            ? `<div class="arcade-result-card" style="margin-top:12px;">
                <div style="font-size:15px;font-weight:900;color:${mem.result.grade === "C" ? "#334155" : "#b45309"};">
                  ${mem.result.label} 共用 ${mem.result.moves} 步，獲得 +${mem.result.payout} 🐟！
                  ${mem.result.capped ? "（已達今日 +40 🐟 上限）" : ""}
                </div>
                ${renderArcadeDoubleUpBlock("memory")}
              </div>`
            : ""
        }
      `;
    } else {
      const rewardsHtml = (cfg.rewards || [])
        .map((r) => {
          const owned = (arc.ownedRewards || []).includes(r.id);
          const equipped = (arc.equippedRewards || []).includes(r.id);
          const btnLabel = !owned
            ? `🐟 ${r.cost} 條魚乾兌換`
            : r.kind === "action"
            ? "🎆 立即施放煙火！"
            : equipped
            ? "✅ 穿戴中（點擊卸下）"
            : "✨ 點擊穿戴到南山豹";
          return `
            <div class="arcade-reward-card">
              <div>
                <div style="font-size:15px;font-weight:900;color:#0f172a;">${escapeHtml(r.name)}</div>
                <p style="font-size:12.5px;color:#475569;margin-top:6px;line-height:1.5;">${escapeHtml(r.desc)}</p>
              </div>
              <button type="button" class="${owned && equipped ? "secondary-btn" : "primary-btn"}" data-arcade-reward="${r.id}">
                ${btnLabel}
              </button>
            </div>
          `;
        })
        .join("");

      panelHtml = `
        <div style="font-size:13px;color:#475569;margin-bottom:10px;">
          贏來的小魚乾除了餵貓和蓋島，還能在此兌換「南山豹 3D 專屬裝備」與派對煙火禮砲！
        </div>
        <div class="arcade-rewards-grid">${rewardsHtml}</div>
      `;
    }

    body.innerHTML = statusHtml + panelHtml;

    body.querySelectorAll("[data-arcade-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (isArcadeRoundLocked()) {
          showToast("⏳ 請先完成目前進行中的遊戲回合再切換分頁喔！");
          return;
        }
        arcadeTab = btn.getAttribute("data-arcade-tab");
        renderArcadeContent();
      });
    });

    body.querySelectorAll("[data-race-lane]").forEach((btn) => {
      btn.addEventListener("click", () => {
        arcadeSelectedLane = Number(btn.getAttribute("data-race-lane")) || 0;
        renderArcadeContent();
      });
    });

    body.querySelectorAll("[data-race-bet]").forEach((btn) => {
      btn.addEventListener("click", () => {
        arcadeSelectedBet = Number(btn.getAttribute("data-race-bet")) || 3;
        renderArcadeContent();
      });
    });

    document.getElementById("arcade-shuffle-card-btn")?.addEventListener("click", () => {
      arcadeLastRaceResult = null;
      generateArcadeRaceCard(true);
      renderArcadeContent();
    });
    document.getElementById("arcade-start-race-btn")?.addEventListener("click", startCatRace);
    document.getElementById("arcade-slot-spin-btn")?.addEventListener("click", spinArcadeSlot);

    body.querySelectorAll("[data-roul-bet]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (arcadeRouletteState.spinning) return;
        arcadeRouletteState.betType = btn.getAttribute("data-roul-bet") || "red";
        renderArcadeContent();
      });
    });
    body.querySelectorAll("[data-roul-num]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (arcadeRouletteState.spinning) return;
        arcadeRouletteState.betType = "straight";
        arcadeRouletteState.straightNum = Number(btn.getAttribute("data-roul-num")) || 1;
        renderArcadeContent();
      });
    });
    body.querySelectorAll("[data-roul-chip]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (arcadeRouletteState.spinning) return;
        arcadeRouletteState.betAmount = Number(btn.getAttribute("data-roul-chip")) || 3;
        renderArcadeContent();
      });
    });
    document.getElementById("arcade-roulette-spin-btn")?.addEventListener("click", spinArcadeRoulette);

    body.querySelectorAll("[data-bj-bet]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (arcadeBjState.phase === "playing") return;
        arcadeBjState.bet = Number(btn.getAttribute("data-bj-bet")) || 3;
        renderArcadeContent();
      });
    });
    document.getElementById("arcade-bj-deal-btn")?.addEventListener("click", startBlackjackRound);
    document.getElementById("arcade-bj-hit-btn")?.addEventListener("click", hitBlackjack);
    document.getElementById("arcade-bj-stand-btn")?.addEventListener("click", standBlackjack);
    document.getElementById("arcade-bj-double-btn")?.addEventListener("click", doubleBlackjack);

    body.querySelectorAll("[data-mem-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (arcadeMemoryState.phase === "preview" || arcadeMemoryState.phase === "playing") return;
        arcadeMemoryState.mode = btn.getAttribute("data-mem-mode") || "study";
        renderArcadeContent();
      });
    });
    document.getElementById("arcade-mem-start-btn")?.addEventListener("click", startMemoryGame);
    body.querySelectorAll("[data-mem-card]").forEach((btn) => {
      btn.addEventListener("click", () => {
        flipMemoryCard(Number(btn.getAttribute("data-mem-card")));
      });
    });

    document.getElementById("arcade-start-dup-btn")?.addEventListener("click", startArcadeDoubleUp);
    document.getElementById("arcade-next-dup-btn")?.addEventListener("click", continueArcadeDoubleUp);
    document.getElementById("arcade-keep-win-btn")?.addEventListener("click", () => {
      clearArcadeDoubleUpTimer();
      arcadeDoubleUpState = null;
      showToast("🐟 已安全收下累積獎金！");
      renderArcadeContent();
    });
    body.querySelectorAll("[data-dup-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        finishDoubleUp(Number(btn.getAttribute("data-dup-opt")), false);
      });
    });
    body.querySelectorAll("[data-arcade-reward]").forEach((btn) => {
      btn.addEventListener("click", () => {
        redeemArcadeReward(btn.getAttribute("data-arcade-reward"));
      });
    });
  }

  function toggleBackpackNode(nodeId) {
    if (!Array.isArray(state.backpack)) state.backpack = [];
    const idx = state.backpack.indexOf(nodeId);
    if (idx >= 0) {
      state.backpack.splice(idx, 1);
      showToast("🎒 已從隨身行囊移除");
    } else {
      state.backpack.push(nodeId);
      showToast("🎒 已收入考前隨身行囊！");
    }
    saveState();
  }

  function buyBuilding(bldId) {
    const item = (DATA.buildingCatalog || []).find((b) => b.id === bldId);
    if (!item) return;
    if (!Array.isArray(state.ownedBuildings)) state.ownedBuildings = [];
    if (state.ownedBuildings.includes(bldId)) {
      showToast(`✅ 「${item.name}」已經建造在島上囉！`);
      return;
    }
    const stats = getGlobalStats();
    if (stats.availableFish < item.cost) {
      showToast(`🐟 還差 ${item.cost - stats.availableFish} 條小魚乾！多做考點、番茄鐘或簽到就能賺取！`);
      return;
    }
    state.catStats.spentFish = (state.catStats.spentFish || 0) + item.cost;
    state.ownedBuildings.push(bldId);
    saveState();
    renderGlobalHUD();
    renderLifeContent();
    if (sceneManager) {
      sceneManager.triggerCatCelebration(item.target === "hub" ? "chinese" : item.target);
    }
    showToast(`🎉 建造完成！${item.emoji}「${item.name}」已出現在 3D 島嶼上！`);
  }

  function renderLifeContent(searchTerm = "") {
    const body = document.getElementById("life-modal-body");
    if (!body) return;
    const stats = getGlobalStats();
    const ownedSet = new Set(state.ownedBuildings || []);
    const collectedIntelSet = new Set(state.collectedIntel || []);
    const totalIntel = (DATA.intelItems || []).length;

    const tabsHtml = `
      <div class="subtabs-row">
        <button type="button" class="nav-btn ${activeLifeTab === "builder" ? "is-active" : ""}" id="tab-life-builder">🏕️ 群島建設圖鑑 (${ownedSet.size}/${(DATA.buildingCatalog || []).length})</button>
        <button type="button" class="nav-btn ${activeLifeTab === "intel" ? "is-active" : ""}" id="tab-life-intel">📜 情報＆成就 (${collectedIntelSet.size}/${totalIntel})</button>
        <button type="button" class="nav-btn ${activeLifeTab === "backpack" ? "is-active" : ""}" id="tab-life-backpack">🎒 隨身行囊 (${(state.backpack || []).length}) ＆ 跨島搜尋</button>
        <span style="margin-left:auto;align-self:center;font-size:13px;color:var(--accent-gold);font-weight:700;">🐟 可用小魚乾：${stats.availableFish}</span>
      </div>
    `;

    let contentHtml = "";
    if (activeLifeTab === "builder") {
      const cardsHtml = (DATA.buildingCatalog || [])
        .map((b) => {
          const isOwned = ownedSet.has(b.id);
          const locName = b.target === "hub" ? "中央自強廣場島" : (findIsland(b.target) || {}).name || "群島";
          return `
            <div class="builder-card ${isOwned ? "is-owned" : ""}">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="font-size:28px;">${b.emoji}</span>
                <span class="flag-status ${isOwned ? "conquered" : ""}">${isOwned ? "✅ 已建造" : `🐟 ${b.cost} 條`}</span>
              </div>
              <div style="font-size:14.5px;font-weight:800;">${escapeHtml(b.name)}</div>
              <div style="font-size:11.5px;color:var(--accent-cyan);">📍 建造位置：${escapeHtml(locName)}</div>
              <div style="font-size:12px;color:var(--text-muted);line-height:1.45;flex:1;">${escapeHtml(b.desc)}</div>
              <button type="button" class="primary-btn ${isOwned ? "is-passed" : ""}" data-buy-bld="${b.id}" ${isOwned ? "disabled" : ""}>
                ${isOwned ? "✨ 已在 3D 島嶼展示" : `🔨 兌換建造 (-${b.cost} 🐟)`}
              </button>
            </div>
          `;
        })
        .join("");
      contentHtml = `<div class="builder-grid">${cardsHtml}</div>`;
    } else if (activeLifeTab === "intel") {
      const unlockedSet = new Set(state.unlockedAchievements || []);
      const allAch = DATA.intelAchievements || [];
      const intelPct = totalIntel > 0 ? Math.round((collectedIntelSet.size / totalIntel) * 100) : 0;

      const achHtml = allAch
        .map((ach) => {
          const unlocked = unlockedSet.has(ach.id);
          return `
            <div class="achievement-card ${unlocked ? "is-unlocked" : ""}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <strong style="font-size:13px;">${escapeHtml(ach.title)}</strong>
                <span style="font-size:11px;font-weight:800;color:${unlocked ? "#b45309" : "var(--text-dim)"};">+${ach.fishReward}🐟</span>
              </div>
              <div style="font-size:11.5px;color:var(--text-muted);line-height:1.4;">${escapeHtml(ach.desc)}</div>
              <div style="font-size:11px;font-weight:800;color:${unlocked ? "#059669" : "var(--text-dim)"};margin-top:2px;">
                ${unlocked ? "🏆 已解鎖" : "🔒 待達成"}
              </div>
            </div>
          `;
        })
        .join("");

      const filterDefs = [
        { id: "all", label: `🌐 全部 (${collectedIntelSet.size}/${totalIntel})` },
        ...DATA.islands.map((isl) => {
          const subItems = (DATA.intelItems || []).filter((x) => x.islandId === isl.id);
          const got = subItems.filter((x) => collectedIntelSet.has(x.id)).length;
          return { id: isl.id, label: `${isl.name} (${got}/${subItems.length})` };
        }),
        {
          id: "ocean",
          label: `🌊 海域漂流瓶 (${(DATA.intelItems || []).filter((x) => x.locationType === "ocean" && collectedIntelSet.has(x.id)).length}/${(DATA.intelItems || []).filter((x) => x.locationType === "ocean").length})`
        }
      ];

      const filterPillsHtml = filterDefs
        .map(
          (f) =>
            `<button type="button" class="intel-filter-pill ${activeIntelFilter === f.id ? "is-active" : ""}" data-intel-filter="${f.id}">${escapeHtml(f.label)}</button>`
        )
        .join("");

      const filteredIntel = (DATA.intelItems || []).filter((it) => {
        if (activeIntelFilter === "all") return true;
        if (activeIntelFilter === "ocean") return it.locationType === "ocean";
        return it.islandId === activeIntelFilter;
      });

      const intelCardsHtml = filteredIntel
        .map((it) => {
          const got = collectedIntelSet.has(it.id);
          return `
            <div class="intel-card ${got ? "" : "is-locked"}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <span class="intel-discovery-badge">${escapeHtml(it.subject)}</span>
                <span style="font-size:11px;font-weight:800;color:${got ? "#059669" : "var(--text-dim)"};">${got ? "✅ 已收集 (+2🐟)" : "🔒 未發現"}</span>
              </div>
              <div style="font-size:14px;font-weight:900;">${got ? escapeHtml(it.title) : "？？？待收集的知識情報"}</div>
              <div style="font-size:12px;color:${got ? "var(--text-main)" : "var(--text-muted)"};line-height:1.5;">
                ${got ? escapeHtml(it.fact) : `📍 探索線索：前往「${escapeHtml(it.hint)}」附近拾取閃光情報！`}
              </div>
              <div class="intel-card-actions">
                <button type="button" class="intel-locate-btn" data-locate-intel="${it.id}">🧭 導航前往</button>
              </div>
            </div>
          `;
        })
        .join("");

      contentHtml = `
        <div class="intel-summary-banner">
          <div style="flex:1;min-width:220px;">
            <div style="font-size:15px;font-weight:900;">📜 島嶼＆海域情報收集進度：${collectedIntelSet.size} / ${totalIntel}（${intelPct}%）</div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">已解鎖探險成就：${unlockedSet.size} / ${allAch.length} ｜ 各島情報皆為該科專屬考點，海域則藏有跨科彩蛋！</div>
            <div class="intel-progress-track"><div class="intel-progress-fill" style="width:${intelPct}%"></div></div>
          </div>
        </div>
        <h3 style="font-size:14px;margin-bottom:8px;">🏆 知識情報成就徽章</h3>
        <div class="achievement-grid">${achHtml}</div>
        <h3 style="font-size:14px;margin-bottom:8px;">🗂️ 已收錄情報與線索一覽</h3>
        <div class="intel-filter-row">${filterPillsHtml}</div>
        <div class="intel-grid">${intelCardsHtml}</div>
      `;
    } else {
      const q = searchTerm.trim().toLowerCase();
      const backpackItems = (state.backpack || [])
        .map((nid) => findNode(nid))
        .filter(Boolean)
        .map(
          ({ island, node }) => `
            <div class="day-task-chip" style="--chip-color:${island.colors.primary};padding:8px 10px;">
              <span style="cursor:pointer;flex:1;" data-jump-node="${island.id}::${node.id}">
                <strong>[${island.subject}]</strong> ${escapeHtml(getNodeDisplayTitle(node))} <em style="color:var(--text-muted);font-style:normal;">(點擊飛往該島)</em>
              </span>
              <button type="button" class="chip-remove" data-unbag-node="${node.id}">移除</button>
            </div>
          `
        )
        .join("");

      const searchResults = [];
      DATA.islands.forEach((isl) => {
        isl.nodes.forEach((n) => {
          const hay = `${isl.subject} ${n.code} ${getNodeDisplayTitle(n)} ${n.sections} ${n.checklist.join(" ")}`.toLowerCase();
          if (!q || hay.includes(q)) {
            searchResults.push({ island: isl, node: n });
          }
        });
      });

      const resultsHtml = searchResults
        .slice(0, 12)
        .map(({ island, node }) => {
          const bagged = (state.backpack || []).includes(node.id);
          return `
            <div class="day-task-chip" style="--chip-color:${island.colors.primary};padding:8px 10px;">
              <span style="cursor:pointer;flex:1;" data-jump-node="${island.id}::${node.id}">
                <strong>[${island.subject}]</strong> ${escapeHtml(getNodeDisplayTitle(node))}
                <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">${escapeHtml(node.sections)}</div>
              </span>
              <button type="button" class="small-action-btn" data-bag-toggle="${node.id}">${bagged ? "🎒 已收" : "+ 放入行囊"}</button>
            </div>
          `;
        })
        .join("");

      contentHtml = `
        <h3 style="font-size:14px;margin-bottom:8px;">🎒 我的考前隨身行囊（共 ${(state.backpack || []).length} 個重點據點）</h3>
        <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:18px;">
          ${backpackItems || `<div style="font-size:12.5px;color:var(--text-dim);">目前行囊是空的，可在下方搜尋或各島面板點擊「🎒 收進行囊」！</div>`}
        </div>
        <h3 style="font-size:14px;margin-bottom:8px;">🔍 跨島考點即時搜尋</h3>
        <div class="search-box-row">
          <input type="text" id="cross-island-search" class="search-input" placeholder="輸入關鍵字搜尋六科範圍（例如：火山、勞山、L6、卡特爾、口述歷史...）" value="${escapeHtml(searchTerm)}" />
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${resultsHtml}
        </div>
      `;
    }

    body.innerHTML = tabsHtml + contentHtml;

    document.getElementById("tab-life-builder").addEventListener("click", () => {
      activeLifeTab = "builder";
      renderLifeContent();
    });
    document.getElementById("tab-life-intel").addEventListener("click", () => {
      activeLifeTab = "intel";
      renderLifeContent();
    });
    document.getElementById("tab-life-backpack").addEventListener("click", () => {
      activeLifeTab = "backpack";
      renderLifeContent();
    });

    body.querySelectorAll("[data-intel-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeIntelFilter = btn.getAttribute("data-intel-filter") || "all";
        renderLifeContent();
      });
    });

    body.querySelectorAll("[data-locate-intel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const intelId = btn.getAttribute("data-locate-intel");
        const item = (DATA.intelItems || []).find((x) => x.id === intelId);
        closeLifeModal();
        if (item && item.locationType === "ocean") {
          closeIslandPanel();
        } else if (activeIslandId) {
          collapseIslandPanelTo3D();
        }
        if (sceneManager && typeof sceneManager.focusIntelItem === "function") {
          sceneManager.focusIntelItem(intelId);
        }
        if (item) {
          showToast(`🧭 已鎖定「${item.hint || item.title}」，跟著畫面中的金黃光柱去探索吧！`);
        }
      });
    });

    body.querySelectorAll("[data-buy-bld]").forEach((btn) => {
      btn.addEventListener("click", () => buyBuilding(btn.getAttribute("data-buy-bld")));
    });

    const searchInp = document.getElementById("cross-island-search");
    if (searchInp) {
      searchInp.addEventListener("input", (e) => {
        renderLifeContent(e.target.value);
        const ref = document.getElementById("cross-island-search");
        if (ref) {
          ref.focus();
          ref.setSelectionRange(ref.value.length, ref.value.length);
        }
      });
    }

    body.querySelectorAll("[data-jump-node]").forEach((el) => {
      el.addEventListener("click", () => {
        const [islId, nId] = el.getAttribute("data-jump-node").split("::");
        closeLifeModal();
        openIsland(islId, nId);
      });
    });

    body.querySelectorAll("[data-unbag-node]").forEach((btn) => {
      btn.addEventListener("click", () => {
        toggleBackpackNode(btn.getAttribute("data-unbag-node"));
        renderLifeContent(searchTerm);
      });
    });

    body.querySelectorAll("[data-bag-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        toggleBackpackNode(btn.getAttribute("data-bag-toggle"));
        renderLifeContent(searchTerm);
      });
    });
  }

  /* ==================== Google Apps Script (GAS) 雲端同步 ==================== */
  function buildGasPayload() {
    const g = getGlobalStats();
    let totalPomos = 0;
    Object.values(state.nodePomodoros || {}).forEach((v) => {
      totalPomos += Number(v) || 0;
    });

    const subjectProgress = {};
    DATA.islands.forEach((isl) => {
      subjectProgress[isl.subject] = getIslandStats(isl).avgPercent;
    });

    const collectedSet = new Set(state.collectedIntel || []);
    const oceanIntelCount = (DATA.intelItems || []).filter((x) => x.locationType === "ocean" && collectedSet.has(x.id)).length;
    const achMap = new Map((DATA.intelAchievements || []).map((a) => [a.id, a.title]));
    const unlockedList = (state.unlockedAchievements || []).map((id) => achMap.get(id) || id).join("、");
    const cCfg = state.customReviewConfig;
    const activeDays = getActiveCalendarDays();
    const customRangeStr = cCfg && (cCfg.startDate || cCfg.examStartDate || (cCfg.excludedDates && cCfg.excludedDates.length) || (cCfg.extraDates && cCfg.extraDates.length))
      ? `${activeDays[0]?.date || ""}~${activeDays[activeDays.length - 1]?.date || ""} (${activeDays.filter((d) => !d.isExam && !d.isRestDay).length}天)`
      : "預設 (14天)";

    return {
      action: "sync",
      className: state.student.className || "普二速",
      seatNo: state.student.seatNo || "",
      name: state.student.name || "",
      overallPercent: g.overallPercent,
      conqueredNodes: `${g.conqueredNodes}/${g.totalNodes}`,
      quizPassed: g.quizPassedCount,
      availableFish: g.availableFish,
      walkSteps: (state.catStats && state.catStats.walkSteps) || 0,
      streakDays: getStreakDays(),
      totalPomodoros: totalPomos,
      ownedBuildings: (state.ownedBuildings || []).length,
      collectedIntelCount: (state.collectedIntel || []).length,
      totalIntelCount: (DATA.intelItems || []).length,
      oceanIntelCount,
      unlockedAchievementsCount: (state.unlockedAchievements || []).length,
      unlockedAchievementsList: unlockedList,
      customReviewRange: customRangeStr,
      subjectProgress,
      stateSnapshot: state
    };
  }

  async function syncToGas() {
    const statusEl = document.getElementById("gas-sync-status");
    const url = (state.gasUrl || "").trim();
    const payload = buildGasPayload();

    if (!payload.seatNo || !payload.name) {
      showToast("⚠️ 請先填寫「座號」與「姓名」再同步至雲端！");
      return;
    }

    if (window.google && window.google.script && window.google.script.run) {
      if (statusEl) statusEl.textContent = "⏳ 正在同步至 Google 試算表...";
      window.google.script.run
        .withSuccessHandler((res) => {
          const msg = `✅ 已同步 (${new Date().toLocaleTimeString("zh-TW")})`;
          if (statusEl) statusEl.textContent = msg;
          showToast("☁️ 造島進度已成功寫入 Google 試算表！");
        })
        .withFailureHandler((err) => {
          if (statusEl) statusEl.textContent = "❌ 同步失敗";
          showToast("⚠️ 同步失敗：" + err.message);
        })
        .syncStudentState(payload);
      return;
    }

    if (!url) {
      showToast("⚠️ 尚未設定 GAS Web App 網址，請先部署 GAS 後填入網址！");
      return;
    }

    try {
      if (statusEl) statusEl.textContent = "⏳ 傳送至 GAS 中...";
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (json && json.ok) {
        if (statusEl) statusEl.textContent = `✅ 已同步 (${new Date().toLocaleTimeString("zh-TW")})`;
        showToast("☁️ 已成功同步至 Google 試算表！");
      } else {
        throw new Error((json && json.error) || "回傳格式異常");
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = "⚠️ 連線失敗（請檢查 GAS 權限是否設為任何人可存取）";
      showToast("⚠️ 無法連線至 GAS：" + err.message);
    }
  }

  async function loadFromGas() {
    const statusEl = document.getElementById("gas-sync-status");
    const url = (state.gasUrl || "").trim();
    const className = (state.student.className || "").trim();
    const seatNo = (state.student.seatNo || "").trim();

    if (!seatNo) {
      showToast("⚠️ 請先輸入座號以載入雲端進度！");
      return;
    }

    const applySnapshot = (snapshot) => {
      if (!snapshot || !snapshot.nodeProgress) {
        showToast("ℹ️ 雲端尚未找到您的紀錄");
        return;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      state = loadState();
      renderGlobalHUD();
      renderReportContent();
      if (activeIslandId) renderIslandPanel(findIsland(activeIslandId));
      if (statusEl) statusEl.textContent = `📥 已從雲端還原 (${new Date().toLocaleTimeString("zh-TW")})`;
      showToast("📥 已從 Google 試算表成功載入您的造島進度！");
    };

    if (window.google && window.google.script && window.google.script.run) {
      window.google.script.run
        .withSuccessHandler((res) => applySnapshot(res && res.stateSnapshot))
        .withFailureHandler((err) => showToast("⚠️ 載入失敗：" + err.message))
        .loadStudentState(className, seatNo);
      return;
    }

    if (!url) {
      showToast("⚠️ 尚未設定 GAS Web App 網址！");
      return;
    }

    try {
      if (statusEl) statusEl.textContent = "⏳ 讀取雲端紀錄中...";
      const qUrl = `${url}${url.includes("?") ? "&" : "?"}action=load&className=${encodeURIComponent(className)}&seatNo=${encodeURIComponent(seatNo)}`;
      const res = await fetch(qUrl);
      const json = await res.json();
      if (json && json.ok && json.stateSnapshot) {
        applySnapshot(json.stateSnapshot);
      } else {
        if (statusEl) statusEl.textContent = "ℹ️ 查無該座號雲端紀錄";
        showToast("ℹ️ 雲端尚未找到此座號紀錄");
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = "⚠️ 載入失敗";
      showToast("⚠️ 雲端載入失敗：" + err.message);
    }
  }

  /* ==================== 南山豹 3D 八向圖鑑 ＆ 下次段考一鍵改版中心 ==================== */
  function generateReviewCalendarDays(examStartIso, examEndIso, examName, reviewDays = 14) {
    const dayNames = ["日", "一", "二", "三", "四", "五", "六"];
    const startDt = new Date(`${examStartIso}T00:00:00+08:00`);
    const endDt = new Date(`${examEndIso || examStartIso}T00:00:00+08:00`);
    if (Number.isNaN(startDt.getTime())) return DATA.calendarDays;

    const toIso = (dt) => {
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, "0");
      const d = String(dt.getDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    };
    const toMmDd = (dt) => `${String(dt.getMonth() + 1).padStart(2, "0")}/${String(dt.getDate()).padStart(2, "0")}`;

    const daysList = [];
    const safeDays = Math.max(3, Math.min(45, Number(reviewDays) || 14));
    for (let offset = safeDays; offset >= 1; offset--) {
      const dt = new Date(startDt);
      dt.setDate(startDt.getDate() - offset);
      const dow = dt.getDay();
      const dateStr = toIso(dt);
      const label = `${toMmDd(dt)} (${dayNames[dow]})`;
      const countdown = `倒數 ${offset} 天`;

      if (dow === 0 || dow === 6) {
        daysList.push({
          date: dateStr,
          label,
          phase: offset <= 4 ? "☀️ 週末雙時段｜考前總檢" : "☀️ 週末雙時段｜衝刺深耕",
          countdown,
          isExam: false,
          isWeekend: true,
          dayType: "weekend",
          slots: [
            { id: "am", label: "☀️ 上午 09:00–12:00", mins: 180, defaultOn: true },
            { id: "pm", label: "🌤️ 下午 14:00–17:00", mins: 180, defaultOn: true },
            { id: "night", label: "🌙 晚間 19:30–21:00", mins: 90, defaultOn: false }
          ]
        });
      } else if (dow === 1 || dow === 2 || dow === 4) {
        daysList.push({
          date: dateStr,
          label,
          phase: offset === 1 ? "🏫 晚自習考前定錨（早點休息）" : "🏫 晚自習日｜夜間累積",
          countdown,
          isExam: false,
          isWeekend: false,
          dayType: "mon_tue_thu",
          slots: [
            { id: "study", label: "🏫 晚自習 18:40–20:25", mins: 105, defaultOn: true },
            { id: "home", label: "🌙 返家 21:00–21:50", mins: 50, defaultOn: false }
          ]
        });
      } else {
        daysList.push({
          date: dateStr,
          label,
          phase: "🎧 週三/五彈性｜補習/自主",
          countdown,
          isExam: false,
          isWeekend: false,
          dayType: "wed_fri",
          slots: [
            { id: "flex", label: "🌙 夜間彈性 20:00–21:00", mins: 60, defaultOn: true },
            { id: "extra", label: "✨ 空檔加碼 +30m", mins: 30, defaultOn: false }
          ]
        });
      }
    }

    const totalExamDays = Math.max(1, Math.min(4, Math.round((endDt - startDt) / 86400000) + 1));
    for (let eIdx = 0; eIdx < totalExamDays; eIdx++) {
      const dt = new Date(startDt);
      dt.setDate(startDt.getDate() + eIdx);
      const dow = dt.getDay();
      daysList.push({
        date: toIso(dt),
        label: `${toMmDd(dt)} (${dayNames[dow]})`,
        phase: `⚔️ ${examName || "段考"} Day ${eIdx + 1}`,
        countdown: `段考第 ${eIdx + 1} 天`,
        isExam: true,
        isWeekend: dow === 0 || dow === 6,
        slots: []
      });
    }
    return daysList;
  }

  function buildBalancedDefaultSchedule(islands, calendarDays) {
    const sched = {};
    const reviewDates = calendarDays.filter((d) => !d.isExam);
    calendarDays.forEach((d) => {
      sched[d.date] = [];
    });
    if (reviewDates.length === 0) return sched;

    const allNodeIds = [];
    const maxLen = Math.max(...islands.map((i) => i.nodes.length), 1);
    for (let round = 0; round < maxLen; round++) {
      islands.forEach((isl) => {
        if (isl.nodes[round]) allNodeIds.push(isl.nodes[round].id);
      });
    }
    allNodeIds.forEach((nId, idx) => {
      const targetDay = reviewDates[idx % reviewDates.length];
      sched[targetDay.date].push(nId);
    });
    return sched;
  }

  function ensureStateMatchesData() {
    if (!state.nodeProgress) state.nodeProgress = {};
    if (!state.nodePomodoros) state.nodePomodoros = {};
    if (!state.daySlots) state.daySlots = {};
    if (!state.customDayMins) state.customDayMins = {};
    if (!state.schedule) state.schedule = {};

    DATA.islands.forEach((island) => {
      island.nodes.forEach((node) => {
        const existing = state.nodeProgress[node.id];
        const expectedLen = (node.checklist || []).length;
        if (!existing) {
          state.nodeProgress[node.id] = {
            checked: (node.checklist || []).map(() => false),
            proficiency: "none",
            quizPassed: false,
            quizBestScore: 0,
            note: "",
            customTitle: "",
            customSections: ""
          };
          state.nodePomodoros[node.id] = 0;
        } else if ((existing.checked || []).length !== expectedLen) {
          existing.checked = (node.checklist || []).map((_, idx) => Boolean(existing.checked && existing.checked[idx]));
        }
      });
    });

    getActiveCalendarDays().forEach((d) => {
      if (!state.daySlots[d.date]) {
        const sm = {};
        (d.slots || []).forEach((s) => {
          sm[s.id] = Boolean(s.defaultOn);
        });
        state.daySlots[d.date] = sm;
      }
      if (!Array.isArray(state.schedule[d.date])) {
        state.schedule[d.date] = Array.isArray(DATA.defaultSchedule[d.date]) ? [...DATA.defaultSchedule[d.date]] : [];
      }
      if (!(d.date in state.customDayMins)) state.customDayMins[d.date] = null;
    });
  }

  function applyExamConfig(cfg, persistLocal = true) {
    if (!cfg) return;
    if (cfg.meta) Object.assign(DATA.meta, cfg.meta);
    if (Array.isArray(cfg.islands) && cfg.islands.length > 0) DATA.islands = cfg.islands;
    if (Array.isArray(cfg.calendarDays) && cfg.calendarDays.length > 0) DATA.calendarDays = cfg.calendarDays;
    if (cfg.defaultSchedule && typeof cfg.defaultSchedule === "object") DATA.defaultSchedule = cfg.defaultSchedule;

    ensureStateMatchesData();
    saveState();

    if (persistLocal) {
      try {
        localStorage.setItem(
          CUSTOM_EXAM_KEY,
          JSON.stringify({
            updatedAt: cfg.updatedAt || new Date().toISOString(),
            meta: DATA.meta,
            islands: DATA.islands,
            calendarDays: DATA.calendarDays,
            defaultSchedule: DATA.defaultSchedule
          })
        );
      } catch (e) {}
    }

    updateCountdown();
    renderGlobalHUD();
    if (activeIslandId) {
      const cur = findIsland(activeIslandId);
      if (cur) renderIslandPanel(cur, null, true);
    }
    if (sceneManager) {
      sceneManager.refreshAllStates();
    }
  }

  async function fetchCloudExamConfig(silent = false) {
    const applyLoaded = (res) => {
      if (!res || !res.ok || !res.examConfig) {
        if (!silent) showToast("ℹ️ 雲端尚未發布自訂段考範圍（目前使用系統內建範圍）");
        return;
      }
      applyExamConfig({ ...res.examConfig, updatedAt: res.updatedAt }, true);
      if (!silent) showToast(`☁️ 已載入雲端段考範圍：${res.examConfig.meta?.examName || "最新段考"}`);
    };

    if (window.google && window.google.script && window.google.script.run) {
      window.google.script.run
        .withSuccessHandler(applyLoaded)
        .withFailureHandler((err) => {
          if (!silent) showToast("⚠️ 讀取雲端段考失敗：" + err.message);
        })
        .loadExamConfig();
      return;
    }

    const url = (state.gasUrl || "").trim();
    if (!url) {
      if (!silent) showToast("⚠️ 尚未設定 GAS Web App 網址！");
      return;
    }
    try {
      const qUrl = `${url}${url.includes("?") ? "&" : "?"}action=examConfig`;
      const res = await fetch(qUrl);
      const json = await res.json();
      applyLoaded(json);
    } catch (err) {
      if (!silent) showToast("⚠️ 無法連線雲端段考設定：" + err.message);
    }
  }

  async function publishExamConfigToGas(passcode) {
    const cleanCode = String(passcode || "").trim();
    if (!cleanCode) {
      showToast("⚠️ 請先輸入教師發布通關密語！");
      return;
    }
    const payload = {
      action: "saveExamConfig",
      passcode: cleanCode,
      examConfig: {
        meta: DATA.meta,
        islands: DATA.islands,
        calendarDays: DATA.calendarDays,
        defaultSchedule: DATA.defaultSchedule
      }
    };

    if (window.google && window.google.script && window.google.script.run) {
      window.google.script.run
        .withSuccessHandler((res) => {
          if (res && res.ok) showToast(`☁️ 已發布為全班雲端段考範圍！（${res.updatedAt || "剛剛"}）`);
          else showToast("❌ 發布失敗：" + ((res && res.error) || "密語錯誤"));
        })
        .withFailureHandler((err) => showToast("⚠️ 發布失敗：" + err.message))
        .saveExamConfig(payload);
      return;
    }

    const url = (state.gasUrl || "").trim();
    if (!url) {
      showToast("⚠️ 尚未設定 GAS 網址，已先儲存在本機與提供下載 data.js！");
      return;
    }
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (json && json.ok) {
        showToast(`☁️ 已發布為全班雲端段考範圍！（${json.updatedAt || "剛剛"}）`);
      } else {
        showToast("❌ 發布失敗：" + ((json && json.error) || "請檢查密語或權限"));
      }
    } catch (err) {
      showToast("⚠️ 發布失敗：" + err.message);
    }
  }

  function downloadDataJsFile() {
    const header = [
      "/**",
      ` * ${DATA.meta.semester || "115學年度"}・${DATA.meta.examName || "段考"}「3D 複習造島計畫」課程資料庫`,
      ` * 段考日期：${(DATA.meta.examDates || []).join(" ~ ")}`,
      " */",
      ""
    ].join("\n");
    const content = `${header}window.ISLAND_DATA = ${JSON.stringify(DATA, null, 2)};\n`;
    const blob = new Blob([content], { type: "application/javascript;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "data.js";
    a.click();
    URL.revokeObjectURL(url);
    showToast("📥 已匯出最新 data.js！（覆蓋專案中的 data.js 並執行 deploy-gas.sh 即可永久發布）");
  }

  function download8DirPngSheet(sex) {
    const s = sex === "f" ? "f" : "m";
    const sprites = window.PANTHER_3D_SPRITES || {};
    const defs = [
      { key: `${s}_front`, mirror: false, label: "1. 正前 (front · 0°)" },
      { key: `${s}_fr`, mirror: false, label: "2. 右前 (fr · 45°)" },
      { key: `${s}_right`, mirror: false, label: "3. 正右 (right · 90°)" },
      { key: `${s}_br`, mirror: false, label: "4. 右後 (br · 135°)" },
      { key: `${s}_back`, mirror: false, label: "5. 正後 (back · 180°)" },
      { key: `${s}_br`, mirror: true, label: "6. 左後 (bl · 225°)" },
      { key: `${s}_right`, mirror: true, label: "7. 正左 (left · 270°)" },
      { key: `${s}_fr`, mirror: true, label: "8. 左前 (fl · 315°)" }
    ];

    const loadedImgs = [];
    let pending = defs.length;
    defs.forEach((d, idx) => {
      const img = new Image();
      img.onload = () => {
        loadedImgs[idx] = img;
        pending -= 1;
        if (pending === 0) renderCanvas();
      };
      img.onerror = () => {
        pending -= 1;
        if (pending === 0) renderCanvas();
      };
      img.src = sprites[d.key] || sprites[`${s}_front`] || "";
    });

    function renderCanvas() {
      const cw = 260;
      const ch = 320;
      const cols = 4;
      const cv = document.createElement("canvas");
      cv.width = cw * cols + 40;
      cv.height = ch * 2 + 90;
      const ctx = cv.getContext("2d");
      ctx.fillStyle = "#0b2239";
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = "#ffffff";
      ctx.font = 'bold 24px "Noto Sans TC", sans-serif';
      ctx.fillText(`南山豹 3D 八向立繪圖鑑（${s === "f" ? "女裝百褶裙" : "男裝灰短褲"}）`, 24, 42);

      defs.forEach((d, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const bx = 20 + col * cw;
        const by = 64 + row * ch;
        ctx.fillStyle = "#143554";
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(bx + 8, by + 8, cw - 16, ch - 16, 16);
        ctx.fill();
        ctx.stroke();

        const img = loadedImgs[idx];
        if (img) {
          const scale = Math.min((cw - 48) / img.width, (ch - 76) / img.height);
          const dw = img.width * scale;
          const dh = img.height * scale;
          ctx.save();
          ctx.translate(bx + cw / 2, by + 18 + (ch - 76));
          if (d.mirror) ctx.scale(-1, 1);
          ctx.drawImage(img, -dw / 2, -dh, dw, dh);
          ctx.restore();
        }
        ctx.fillStyle = "#ffd32a";
        ctx.font = 'bold 16px "Noto Sans TC", sans-serif';
        ctx.textAlign = "center";
        ctx.fillText(d.label, bx + cw / 2, by + ch - 24);
        ctx.textAlign = "left";
      });

      const a = document.createElement("a");
      a.download = `nanshan_panther_8dir_${s}.png`;
      a.href = cv.toDataURL("image/png");
      a.click();
      showToast(`📥 已下載「南山豹 ${s === "f" ? "女裝" : "男裝"} 8 向圖鑑 PNG」！`);
    }
  }

  function openAdminModal(defaultTab = "gallery") {
    activeAdminTab = defaultTab;
    renderAdminModal();
    document.getElementById("admin-modal").classList.add("is-open");
  }

  function closeAdminModal() {
    document.getElementById("admin-modal").classList.remove("is-open");
  }

  function renderAdminModal() {
    const body = document.getElementById("admin-modal-body");
    if (!body) return;

    const tabsHtml = `
      <div class="subtabs-row">
        <button type="button" class="dock-btn ${activeAdminTab === "gallery" ? "is-active" : ""}" id="tab-admin-gallery">🐆 南山豹 3D 八向圖鑑</button>
        <button type="button" class="dock-btn ${activeAdminTab === "exam" ? "is-active" : ""}" id="tab-admin-exam">📝 下次段考怎麼改？（範圍改版器）</button>
      </div>
    `;

    let innerHtml = "";
    if (activeAdminTab === "gallery") {
      const s = adminGallerySex;
      const sprites = window.PANTHER_3D_SPRITES || {};
      const dirs = [
        { dir: "front", base: `${s}_front`, mirror: false, title: "1. 正前 (0°)", sub: "dir = front" },
        { dir: "fr", base: `${s}_fr`, mirror: false, title: "2. 右前 (45°)", sub: "dir = fr" },
        { dir: "right", base: `${s}_right`, mirror: false, title: "3. 正右 (90°)", sub: "dir = right" },
        { dir: "br", base: `${s}_br`, mirror: false, title: "4. 右後 (135°)", sub: "dir = br" },
        { dir: "back", base: `${s}_back`, mirror: false, title: "5. 正後 (180°)", sub: "dir = back" },
        { dir: "bl", base: `${s}_br`, mirror: true, title: "6. 左後 (225°)", sub: "dir = bl (鏡像)" },
        { dir: "left", base: `${s}_right`, mirror: true, title: "7. 正左 (270°)", sub: "dir = left (鏡像)" },
        { dir: "fl", base: `${s}_fr`, mirror: true, title: "8. 左前 (315°)", sub: "dir = fl (鏡像)" }
      ];

      const cards = dirs
        .map((d) => {
          const src = sprites[d.base] || sprites[`${s}_front`] || "";
          const uploadTarget = d.mirror ? "" : `<label class="sprite-upload-btn">📤 替換此向<input type="file" accept="image/*" data-upload-pose="${d.base}" style="display:none" /></label>`;
          return `
            <div class="sprite-8dir-card">
              <div class="sprite-8dir-label">${d.title}</div>
              <img src="${src}" alt="${d.title}" class="sprite-8dir-img ${d.mirror ? "is-mirrored" : ""}" />
              <div class="sprite-8dir-sub">${d.sub}</div>
              ${uploadTarget || `<span class="sprite-8dir-sub">自動由對應右向鏡像</span>`}
            </div>
          `;
        })
        .join("");

      const curMode = sceneManager ? sceneManager.pantherRenderMode : "sprite";
      const glbSlotOpts = [
        `<option value="panther">🐾 主角：南山豹 (panther)</option>`,
        `<option value="hub">🏛️ 中央：自強廣場鐘樓 (hub)</option>`,
        ...DATA.islands.map((isl) => `<option value="${isl.id}">🏝️ ${escapeHtml(isl.subject)} (${isl.id})</option>`)
      ].join("");

      innerHtml = `
        <div class="admin-guide-box">
          <strong>🐾 已恢復原本 Higgsfield 八向南山豹公仔 ＋ 新增 SVG / .glb 轉 3D 模型掛載！</strong><br />
          主島與六座學科島均已擴大至原本約 3 倍空間，並搭配校園生活「自強不息」學習站與公佈欄。您在 Higgsfield 用 <code>GPT Image 2.6</code> / <code>Nano Banana Pro</code> 生圖後，搭配 <code>Ideogram Vector 1.0</code> 轉出的 <code>.svg</code> 向量檔或 Blender <code>.glb</code> 檔，都可以直接在下方匯入即時擠出為 3D 模型預覽！
        </div>
        <div class="admin-section-card" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;">
            <strong>🐾 南山豹顯示引擎切換：</strong>
            <div style="display:flex;flex-wrap:wrap;gap:8px;">
              <button type="button" class="dock-btn ${curMode === "glb" ? "is-active" : ""}" id="mode-glb-btn">🐆 3D 骨架南山豹</button>
              <button type="button" class="dock-btn ${curMode === "sprite" ? "is-active" : ""}" id="mode-sprite-btn">🃏 Higgsfield 8向公仔</button>
              <button type="button" class="dock-btn ${curMode === "mesh" ? "is-active" : ""}" id="mode-mesh-btn">🤖 幾何積木 3D</button>
            </div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding-top:8px;border-top:1px solid rgba(255,255,255,0.12);">
            <strong>🧱 SVG / Blender .glb 轉 3D 模型掛載：</strong>
            <select id="adm-glb-slot" class="admin-input" style="max-width:240px;">${glbSlotOpts}</select>
            <label class="sprite-upload-btn" style="cursor:pointer;">📦 匯入 .svg / .glb 模型<input type="file" accept=".svg,.glb,.gltf" id="adm-glb-file" style="display:none" /></label>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button type="button" class="dock-btn ${s === "m" ? "is-active" : ""}" id="gal-sex-m">👔 男裝 (藍襯衫/灰褲)</button>
            <button type="button" class="dock-btn ${s === "f" ? "is-active" : ""}" id="gal-sex-f">👚 女裝 (粉襯衫/百褶裙)</button>
          </div>
          <button type="button" class="primary-btn" id="dl-8dir-png-btn">📥 下載此款 8 向總表 (PNG)</button>
        </div>
        <div class="sprite-8dir-grid">${cards}</div>
      `;
    } else {
      const dates = (DATA.meta && DATA.meta.examDates) || ["2026-12-01", "2026-12-02"];
      const isl = DATA.islands[adminSubjectIdx] || DATA.islands[0];

      const subjTabs = DATA.islands
        .map(
          (item, i) => `
          <button type="button" class="dock-btn ${i === adminSubjectIdx ? "is-active" : ""}" data-adm-subj="${i}" style="--dock-color:${item.colors.primary}">
            <span class="dock-dot"></span><span>${escapeHtml(item.subject)} (${item.nodes.length})</span>
          </button>`
        )
        .join("");

      const nodesHtml = isl.nodes
        .map(
          (n, idx) => `
          <div class="admin-node-item" data-node-idx="${idx}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <strong>單元 #${idx + 1} (${escapeHtml(n.id)})</strong>
              ${
                isl.nodes.length > 1
                  ? `<button type="button" class="small-action-btn" data-adm-del-node="${idx}" style="color:#fca5a5;">🗑️ 刪除此單元</button>`
                  : ""
              }
            </div>
            <div class="admin-form-grid">
              <label class="admin-field">代號 (如 L9 / 主題七)
                <input type="text" class="admin-input" data-nf="code" data-ni="${idx}" value="${escapeHtml(n.code)}" />
              </label>
              <label class="admin-field">預估複習分鐘數
                <input type="number" min="10" max="240" class="admin-input" data-nf="estimatedMins" data-ni="${idx}" value="${Number(n.estimatedMins || 45)}" />
              </label>
            </div>
            <label class="admin-field">單元標題
              <input type="text" class="admin-input" data-nf="title" data-ni="${idx}" value="${escapeHtml(n.title)}" />
            </label>
            <label class="admin-field">章節／副標重點
              <input type="text" class="admin-input" data-nf="sections" data-ni="${idx}" value="${escapeHtml(n.sections)}" />
            </label>
            <label class="admin-field">課本考點檢核清單（每行一個考點）
              <textarea class="admin-textarea" data-nf="checklist" data-ni="${idx}">${escapeHtml((n.checklist || []).join("\n"))}</textarea>
            </label>
          </div>`
        )
        .join("");

      innerHtml = `
        <div class="admin-guide-box">
          <strong>📝 下次段考（如：第三次段考／期末考）如何改版？三步驟超簡單：</strong><br />
          1️⃣ 修改下方「段考名稱與新日期」→ 點擊 <strong>「📅 自動生成考前排程」</strong>（系統會依新日期自動套用週一二四晚自習＋週末雙時段）。<br />
          2️⃣ 切換下方 6 科頁籤修改「段考範圍」與「各單元考點清單」。<br />
          3️⃣ 若要讓<strong>全班學生打開原本網址就同步切換新段考</strong>，輸入教師密語按 <strong>「☁️ 發布為全班雲端段考範圍」</strong>；或按 <strong>「📥 下載新版 data.js」</strong> 覆蓋專案檔案再部署！
        </div>

        <div class="admin-section-card">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
            <strong style="font-size:15px;">🗓️ 步驟 1：段考基本資訊與新日期設定</strong>
            <button type="button" class="secondary-btn" id="adm-check-cloud-btn">☁️ 檢查雲端最新發布範圍</button>
          </div>
          <div class="admin-form-grid">
            <label class="admin-field">段考名稱（如：第三次段考）
              <input type="text" id="adm-exam-name" class="admin-input" value="${escapeHtml(DATA.meta.examName || "")}" />
            </label>
            <label class="admin-field">班級名稱
              <input type="text" id="adm-class-group" class="admin-input" value="${escapeHtml(DATA.meta.classGroup || "")}" />
            </label>
            <label class="admin-field">段考第 1 天日期
              <input type="date" id="adm-exam-start" class="admin-input" value="${escapeHtml(dates[0] || "2026-12-01")}" />
            </label>
            <label class="admin-field">段考結束日期
              <input type="date" id="adm-exam-end" class="admin-input" value="${escapeHtml(dates[dates.length - 1] || dates[0] || "2026-12-02")}" />
            </label>
            <label class="admin-field">考前衝刺天數
              <input type="number" id="adm-review-days" class="admin-input" min="3" max="30" value="${Number(DATA.meta.totalReviewDays || 14)}" />
            </label>
          </div>
          <div>
            <button type="button" class="primary-btn" id="adm-regen-cal-btn">📅 依新日期自動重算考前排程日曆與預設分配</button>
          </div>
        </div>

        <div class="admin-section-card">
          <strong style="font-size:15px;">🏝️ 步驟 2：調整六科段考範圍與據點內容</strong>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">${subjTabs}</div>
          <div class="admin-form-grid">
            <label class="admin-field">段考範圍總覽 (顯示於面板)
              <input type="text" id="adm-subj-scope" class="admin-input" value="${escapeHtml(isl.scopeSummary || "")}" />
            </label>
            <label class="admin-field">任課教師
              <input type="text" id="adm-subj-teacher" class="admin-input" value="${escapeHtml(isl.teacher || "")}" />
            </label>
            <label class="admin-field">教材名稱
              <input type="text" id="adm-subj-textbook" class="admin-input" value="${escapeHtml(isl.textbook || "")}" />
            </label>
          </div>
          <div style="display:flex;flex-direction:column;gap:10px;">${nodesHtml}</div>
          <div>
            <button type="button" class="secondary-btn" id="adm-add-node-btn">➕ 為【${escapeHtml(isl.subject)}】新增一個單元節點</button>
          </div>
        </div>

        <div class="admin-section-card">
          <strong style="font-size:15px;">🚀 步驟 3：套用本機 ／ 全班雲端發布 ／ 匯出備份</strong>
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
            <input type="password" id="adm-passcode" class="admin-input" style="max-width:220px;" placeholder="教師雲端發布通關密語" />
            <button type="button" class="primary-btn" id="adm-save-local-btn">💾 套用並暫存於本機</button>
            <button type="button" class="primary-btn" id="adm-publish-gas-btn" style="background:linear-gradient(135deg,#0ea5e9,#0284c7);">☁️ 發布為全班雲端段考範圍</button>
            <button type="button" class="secondary-btn" id="adm-download-data-btn">📥 下載新版 data.js</button>
            <button type="button" class="secondary-btn" id="adm-reset-progress-btn" style="color:#fca5a5;">🔄 清空舊段考打勾（迎戰新段考）</button>
          </div>
        </div>
      `;
    }

    body.innerHTML = tabsHtml + innerHtml;

    document.getElementById("tab-admin-gallery")?.addEventListener("click", () => {
      activeAdminTab = "gallery";
      renderAdminModal();
    });
    document.getElementById("tab-admin-exam")?.addEventListener("click", () => {
      activeAdminTab = "exam";
      renderAdminModal();
    });

    if (activeAdminTab === "gallery") {
      document.getElementById("mode-glb-btn")?.addEventListener("click", () => {
        if (!sceneManager) return;
        if (sceneManager.panther && sceneManager.panther.customGlbGroup) {
          sceneManager.setPantherRenderMode("glb");
          renderAdminModal();
        } else {
          showToast("⏳ 正在載入 3D 骨架南山豹...");
          sceneManager.loadPantherRig("assets/panther_3d.glb?v=2", (err) => {
            if (err) showToast("⚠️ 3D 模型載入失敗，維持插畫版");
            renderAdminModal();
          });
        }
      });
      document.getElementById("mode-mesh-btn")?.addEventListener("click", () => {
        if (sceneManager) sceneManager.setPantherRenderMode("mesh");
        renderAdminModal();
      });
      document.getElementById("mode-sprite-btn")?.addEventListener("click", () => {
        if (sceneManager) sceneManager.setPantherRenderMode("sprite");
        renderAdminModal();
      });
      document.getElementById("adm-glb-file")?.addEventListener("change", (e) => {
        const slot = document.getElementById("adm-glb-slot")?.value || "panther";
        const file = e.target.files && e.target.files[0];
        if (!file || !sceneManager) return;
        const cb = (err) => {
          if (err) {
            showToast(`⚠️ 模型載入失敗：${err.message || err}`);
          } else {
            showToast(`✨ 已載入並立體化套用至【${slot}】！`);
            renderAdminModal();
          }
        };
        if (/\.svg$/i.test(file.name)) {
          sceneManager.loadSVGModel(slot, file, cb);
        } else {
          sceneManager.loadGLBModel(slot, file, cb);
        }
      });
      document.getElementById("gal-sex-m")?.addEventListener("click", () => {
        adminGallerySex = "m";
        renderAdminModal();
      });
      document.getElementById("gal-sex-f")?.addEventListener("click", () => {
        adminGallerySex = "f";
        renderAdminModal();
      });
      document.getElementById("dl-8dir-png-btn")?.addEventListener("click", () => download8DirPngSheet(adminGallerySex));
      body.querySelectorAll("[data-upload-pose]").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          const poseKey = inp.getAttribute("data-upload-pose");
          const file = e.target.files && e.target.files[0];
          if (!poseKey || !file) return;
          const reader = new FileReader();
          reader.onload = () => {
            if (!window.PANTHER_3D_SPRITES) window.PANTHER_3D_SPRITES = {};
            window.PANTHER_3D_SPRITES[poseKey] = String(reader.result);
            try {
              const saved = JSON.parse(localStorage.getItem(CUSTOM_SPRITES_KEY) || "{}");
              saved[poseKey] = String(reader.result);
              localStorage.setItem(CUSTOM_SPRITES_KEY, JSON.stringify(saved));
            } catch (err) {}
            if (sceneManager) sceneManager._preloadFigurineSprites();
            renderAdminModal();
            showToast(`✨ 已套用新圖至【${poseKey}】並即時更新 3D 南山豹！`);
          };
          reader.readAsDataURL(file);
        });
      });
      return;
    }

    // Bind Exam Config Editor events
    const commitCurrentEditorFields = () => {
      const exName = document.getElementById("adm-exam-name")?.value.trim();
      const clsGrp = document.getElementById("adm-class-group")?.value.trim();
      const sDate = document.getElementById("adm-exam-start")?.value;
      const eDate = document.getElementById("adm-exam-end")?.value || sDate;
      const rDays = Number(document.getElementById("adm-review-days")?.value) || 14;
      if (exName) DATA.meta.examName = exName;
      if (clsGrp) DATA.meta.classGroup = clsGrp;
      if (sDate) DATA.meta.examDates = eDate && eDate !== sDate ? [sDate, eDate] : [sDate];
      DATA.meta.totalReviewDays = rDays;

      const curIsl = DATA.islands[adminSubjectIdx];
      if (curIsl) {
        curIsl.scopeSummary = document.getElementById("adm-subj-scope")?.value.trim() || curIsl.scopeSummary;
        curIsl.teacher = document.getElementById("adm-subj-teacher")?.value.trim() || curIsl.teacher;
        curIsl.textbook = document.getElementById("adm-subj-textbook")?.value.trim() || curIsl.textbook;

        curIsl.nodes.forEach((n, idx) => {
          const codeEl = body.querySelector(`[data-nf="code"][data-ni="${idx}"]`);
          const minsEl = body.querySelector(`[data-nf="estimatedMins"][data-ni="${idx}"]`);
          const titleEl = body.querySelector(`[data-nf="title"][data-ni="${idx}"]`);
          const secEl = body.querySelector(`[data-nf="sections"][data-ni="${idx}"]`);
          const chkEl = body.querySelector(`[data-nf="checklist"][data-ni="${idx}"]`);
          if (codeEl) n.code = codeEl.value.trim() || n.code;
          if (minsEl) n.estimatedMins = Math.max(10, Number(minsEl.value) || 45);
          if (titleEl) n.title = titleEl.value.trim() || n.title;
          if (secEl) n.sections = secEl.value.trim() || n.sections;
          if (chkEl) {
            const lines = chkEl.value
              .split("\n")
              .map((l) => l.trim())
              .filter(Boolean);
            if (lines.length > 0) n.checklist = lines;
          }
        });
      }
    };

    body.querySelectorAll("[data-adm-subj]").forEach((btn) => {
      btn.addEventListener("click", () => {
        commitCurrentEditorFields();
        adminSubjectIdx = Number(btn.getAttribute("data-adm-subj")) || 0;
        renderAdminModal();
      });
    });

    body.querySelectorAll("[data-adm-del-node]").forEach((btn) => {
      btn.addEventListener("click", () => {
        commitCurrentEditorFields();
        const ni = Number(btn.getAttribute("data-adm-del-node"));
        const curIsl = DATA.islands[adminSubjectIdx];
        if (curIsl && curIsl.nodes.length > 1) {
          curIsl.nodes.splice(ni, 1);
          renderAdminModal();
        }
      });
    });

    document.getElementById("adm-add-node-btn")?.addEventListener("click", () => {
      commitCurrentEditorFields();
      const curIsl = DATA.islands[adminSubjectIdx];
      if (!curIsl) return;
      const num = curIsl.nodes.length + 1;
      curIsl.nodes.push({
        id: `${curIsl.id.slice(0, 3)}-u${Date.now().toString().slice(-4)}`,
        code: `U${num}`,
        title: `新增第 ${num} 單元複習`,
        sections: "自訂段考範圍單元",
        estimatedMins: 45,
        checklist: ["掌握本單元核心概念與定義", "完成課本練習與歷屆常考題型"],
        quiz: [
          {
            question: `已完成「${curIsl.subject} 第 ${num} 單元」自我檢核了嗎？`,
            options: ["是的，已完成關鍵考點整理", "尚未開始，先看課本大標", "只看標題尚未熟練", "需要再做一輪練習"],
            answerIndex: 0,
            explanation: "建議先完成課本考點勾選與番茄鐘專注複習再來挑戰！"
          }
        ]
      });
      renderAdminModal();
      showToast(`➕ 已為【${curIsl.subject}】新增單元節點！`);
    });

    document.getElementById("adm-regen-cal-btn")?.addEventListener("click", () => {
      commitCurrentEditorFields();
      const sDate = DATA.meta.examDates[0];
      const eDate = DATA.meta.examDates[DATA.meta.examDates.length - 1] || sDate;
      DATA.calendarDays = generateReviewCalendarDays(sDate, eDate, DATA.meta.examName, DATA.meta.totalReviewDays);
      DATA.defaultSchedule = buildBalancedDefaultSchedule(DATA.islands, DATA.calendarDays);
      DATA.meta.startDate = DATA.calendarDays[0]?.date || sDate;
      // 更新舊排程中已不存在的日期至新排程
      state.daySlots = createDefaultDaySlots();
      DATA.calendarDays.forEach((d) => {
        state.schedule[d.date] = [...(DATA.defaultSchedule[d.date] || [])];
        state.customDayMins[d.date] = null;
      });
      applyExamConfig(DATA, true);
      showToast(`📅 已重新計算【${DATA.meta.examName}】前 ${DATA.meta.totalReviewDays} 天排程日曆！`);
    });

    document.getElementById("adm-save-local-btn")?.addEventListener("click", () => {
      commitCurrentEditorFields();
      applyExamConfig(DATA, true);
      showToast("💾 已套用新段考範圍與設定並儲存於本機！");
    });

    document.getElementById("adm-publish-gas-btn")?.addEventListener("click", () => {
      commitCurrentEditorFields();
      applyExamConfig(DATA, true);
      const code = document.getElementById("adm-passcode")?.value || "";
      publishExamConfigToGas(code);
    });

    document.getElementById("adm-download-data-btn")?.addEventListener("click", () => {
      commitCurrentEditorFields();
      downloadDataJsFile();
    });

    document.getElementById("adm-check-cloud-btn")?.addEventListener("click", () => fetchCloudExamConfig(false));

    document.getElementById("adm-reset-progress-btn")?.addEventListener("click", () => {
      if (!confirm("確定要清空所有單元打勾與測驗過關狀態以迎接下次段考嗎？（您的小魚乾、連勝簽到與島嶼建設將會保留！）")) {
        return;
      }
      DATA.islands.forEach((isl) => {
        isl.nodes.forEach((n) => {
          state.nodeProgress[n.id] = {
            checked: (n.checklist || []).map(() => false),
            proficiency: "none",
            quizPassed: false,
            quizBestScore: 0,
            note: "",
            customTitle: "",
            customSections: ""
          };
          state.nodePomodoros[n.id] = 0;
        });
      });
      state.wrongBank = [];
      saveState();
      renderGlobalHUD();
      if (activeIslandId) renderIslandPanel(findIsland(activeIslandId), null, false);
      showToast("🔄 已重設新段考單元進度（小魚乾與造島建設已保留）！");
    });
  }

  /* ==================== 造島成果報告 & 列印/匯出 ==================== */
  function openReportModal() {
    renderReportContent();
    document.getElementById("report-modal").classList.add("is-open");
  }

  function closeReportModal() {
    document.getElementById("report-modal").classList.remove("is-open");
  }

  function renderReportContent() {
    document.getElementById("stu-class").value = state.student.className || "";
    document.getElementById("stu-seat").value = state.student.seatNo || "";
    document.getElementById("stu-name").value = state.student.name || "";
    const gasInput = document.getElementById("gas-url-input");
    if (gasInput) gasInput.value = state.gasUrl || "";

    const g = getGlobalStats();
    document.getElementById("report-kpis").innerHTML = `
      <div class="report-kpi"><div class="report-kpi-val">${g.overallPercent}%</div><div class="report-kpi-label">總體造島完成度</div></div>
      <div class="report-kpi"><div class="report-kpi-val">${g.conqueredNodes}/${g.totalNodes}</div><div class="report-kpi-label">已插旗認證據點</div></div>
      <div class="report-kpi"><div class="report-kpi-val">${g.quizPassedCount}/${g.totalNodes}</div><div class="report-kpi-label">通過闖關測驗</div></div>
      <div class="report-kpi"><div class="report-kpi-val">${g.weakCount}</div><div class="report-kpi-label">標記「待加強」據點</div></div>
    `;

    const profTextMap = {
      none: "尚未自評",
      weak: "🔴 待加強",
      ok: "🟡 普通",
      master: "🟢 精熟"
    };

    const rowsHtml = DATA.islands
      .map((isl) => {
        const islStats = getIslandStats(isl);
        return isl.nodes
          .map((n, idx) => {
            const st = getNodeStatus(isl.id, n.id);
            const p = state.nodeProgress[n.id];
            return `
              <tr>
                ${idx === 0 ? `<td rowspan="${isl.nodes.length}"><strong>${isl.subject}</strong><br><span style="font-size:11px;color:var(--text-muted);">${isl.teacher}<br>進度 ${islStats.avgPercent}%</span></td>` : ""}
                <td>${escapeHtml(getNodeDisplayTitle(n))}</td>
                <td>${st.checkedCount}/${st.totalChecks}</td>
                <td>${p.quizPassed ? "✅ 通過" : "—"}</td>
                <td>${profTextMap[p.proficiency]}</td>
                <td>${escapeHtml(p.note || "—")}</td>
              </tr>
            `;
          })
          .join("");
      })
      .join("");

    document.getElementById("report-table-body").innerHTML = rowsHtml;
  }

  function buildPrintableReportAndPrint() {
    const g = getGlobalStats();
    const profTextMap = {
      none: "尚未自評",
      weak: "待加強",
      ok: "普通",
      master: "精熟"
    };

    const subjectRows = DATA.islands
      .map((isl) =>
        isl.nodes
          .map((n) => {
            const st = getNodeStatus(isl.id, n.id);
            const p = state.nodeProgress[n.id];
            return `
              <tr>
                <td>${isl.subject}</td>
                <td>${escapeHtml(getNodeDisplayTitle(n))}</td>
                <td>${st.checkedCount}/${st.totalChecks} 項 (${st.percent}%)</td>
                <td>${p.quizPassed ? "通過" : "未通過"}</td>
                <td>${profTextMap[p.proficiency]}</td>
                <td>${escapeHtml(p.note || "")}</td>
              </tr>
            `;
          })
          .join("")
      )
      .join("");

    const activeDays = getActiveCalendarDays();
    const activeReviewCount = activeDays.filter((d) => !d.isExam && !d.isRestDay).length;
    const scheduleRows = activeDays
      .map((day) => {
        const items = (state.schedule[day.date] || [])
          .map((nid) => {
            const found = findNode(nid);
            if (!found) return "";
            const done = state.dailyDone[`${day.date}::${nid}`] ? "☑" : "☐";
            return `${done} [${found.island.subject}] ${found.node.code}`;
          })
          .join("　");
        return `
          <tr>
            <td>${day.label}</td>
            <td>${day.countdown}</td>
            <td>${items || (day.isExam ? "第二次段考日" : day.isRestDay ? "自訂休息日" : "自由複習／補漏")}</td>
          </tr>
        `;
      })
      .join("");

    const printRoot = document.getElementById("print-report-root");
    printRoot.innerHTML = `
      <div class="print-header">
        <h2>11501 普二文組（普二速）・第二次段考「複習造島」學習檢核與排程報告</h2>
        <p>班級：${escapeHtml(state.student.className || "普二速")}　座號：${escapeHtml(state.student.seatNo || "____")}　姓名：${escapeHtml(state.student.name || "________")}　段考日：${formatExamMmDdRange()}</p>
        <p>總體造島完成度：<strong>${g.overallPercent}%</strong> ｜ 已插旗認證據點：<strong>${g.conqueredNodes}/${g.totalNodes}</strong> ｜ 已收集情報：<strong>${(state.collectedIntel || []).length}/${(DATA.intelItems || []).length}</strong> ｜ 列印時間：${new Date().toLocaleString("zh-TW")}</p>
      </div>
      <h3>一、六大學科島嶼與 25 個據點確認明細</h3>
      <table class="print-table">
        <thead>
          <tr><th>學科</th><th>單元據點</th><th>節點檢核</th><th>測驗</th><th>熟練度</th><th>個人筆記 / 備忘</th></tr>
        </thead>
        <tbody>${subjectRows}</tbody>
      </table>
      <h3>二、考前 ${activeReviewCount} 天複習排程與段考日總表</h3>
      <table class="print-table">
        <thead>
          <tr><th>日期</th><th>倒數</th><th>排定複習據點</th></tr>
        </thead>
        <tbody>${scheduleRows}</tbody>
      </table>
    `;

    window.print();
  }

  function exportJsonBackup() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `11501_普二文組_複習造島備份_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("💾 已下載 JSON 進度備份檔！");
  }

  function importJsonBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed.nodeProgress) throw new Error("格式不符");
        localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
        state = loadState();
        renderGlobalHUD();
        renderReportContent();
        if (activeIslandId) renderIslandPanel(findIsland(activeIslandId));
        showToast("📂 成功匯入進度備份！");
      } catch (err) {
        showToast("⚠️ 匯入失敗：請確認為有效的造島備份 JSON 檔");
      }
    };
    reader.readAsText(file);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /* ==================== 啟動與事件綁定 ==================== */
  function bindGraphicsQuality(scene) {
    const select = document.getElementById("graphics-level");
    if (!select) return;
    // 各裝置的繪圖能力不同，畫質獨立於學習存檔與雲端同步。
    const key = "island-review.graphics.v1";
    try { scene.setGraphicsLevel(localStorage.getItem(key)); } catch (_) {}
    select.value = scene.graphicsLevel;
    select.addEventListener("change", () => {
      scene.setGraphicsLevel(select.value);
      let saved = true;
      try { localStorage.setItem(key, scene.graphicsLevel); } catch (_) { saved = false; }
      showToast("畫質已設為" + select.selectedOptions[0].textContent +
        (scene.isWebGL ? "" : "，進入 3D 時生效") + (saved ? "" : "（僅限本次）"));
    });
  }

  function bootstrap() {
    updateCountdown();

    const canvasContainer = document.getElementById("canvas-container");
    const labelsContainer = document.getElementById("island-labels");

    sceneManager = new window.IslandSceneManager(canvasContainer, labelsContainer, {
      onSelectIsland: (islandId) => openIsland(islandId),
      onSelectNode: (islandId, nodeId) => openIsland(islandId, nodeId),
      onPetCat: (islandId) => {
        openIsland(islandId);
        handleCatInteraction(islandId, false);
      },
      onWalkEncounter: (islandId, nodeId, kind) => {
        openWalkEncounter(islandId, nodeId, kind);
      },
      onCollectIntel: (intelId) => collectIntel(intelId),
      onSelectHub: (clickedCat) => {
        if (clickedCat && sceneManager && typeof sceneManager.showCatSpeech === "function") {
          playSfx("meow");
          const hubTips = [
            "🎀 布偶史珂：每天來中央廣場簽到拿連勝小魚乾，段考自強不息！",
            "🎀 布偶史珂：選單裡的「錯題特訓」可以集中複習曾經答錯的考題喔！",
            "🎀 布偶史珂：衝浪碰觸海域 4 座浮標，就能完成海上巡航領 +3 🐟！"
          ];
          const pick = hubTips[Math.floor(Math.random() * hubTips.length)];
          sceneManager.showCatSpeech("hub", pick, 4.6);
        }
        closeScheduleModal();
        closeReportModal();
        closeLifeModal();
        closeArcadeModal();
        openCheckinModal();
      },
      onPetSalmon: () => {
        playSfx("meow");
        const salmonTips = [
          "🍣 櫻鮭貓福：悠哉仰漂複習效率最好～點擊海域漂流瓶也能收集跨科考點！",
          "🍣 櫻鮭貓福：翻滾一圈送你滿滿好運，段考考卷寫起來順風順水！"
        ];
        const tip = salmonTips[Math.floor(Math.random() * salmonTips.length)];
        if (sceneManager && typeof sceneManager.showCatSpeech === "function") {
          sceneManager.showCatSpeech("salmon", tip, 4.6);
        }
        showToast(tip);
      },
      onPetCaptain: () => {
        playSfx("meow");
        const capTip = "⚓ 海盜船長貓：開著南山豹在水面衝浪、點亮航道 4 座浮標，我立刻送你 +3 🐟！";
        if (sceneManager && typeof sceneManager.showCatSpeech === "function") {
          sceneManager.showCatSpeech("captain", capTip, 4.8);
        }
        showToast(capTip);
      },
      onPetWalker: () => {
        playSfx("meow");
        const walkTip = "🎒 巡邏探險貓：靠近各島信箱或寶箱點「互動」，觸發主動回憶超加分！";
        if (sceneManager && typeof sceneManager.showCatSpeech === "function") {
          sceneManager.showCatSpeech("walker", walkTip, 4.6);
        }
        showToast(walkTip);
      },
      onBuoyPatrolProgress: (count, total, completed) => {
        playSfx(completed ? "complete" : "splash");
        if (completed) {
          state.catStats.bonusFish = (state.catStats.bonusFish || 0) + 3;
          saveState();
          renderGlobalHUD();
          const doneMsg = "⚓ 太厲害了！完成航道 4 座浮標巡航一圈，海盜船長貓贈送 +3 🐟！";
          if (sceneManager && typeof sceneManager.showCatSpeech === "function") {
            sceneManager.showCatSpeech("captain", doneMsg, 5.0);
          }
          showToast(doneMsg);
        } else {
          showToast(`⚓ 海上浮標巡航點亮 (${count}/${total})！再找下一座發光浮標！`);
        }
      },
      onNearInteractable: (spot) => {
        const interactBtn = document.getElementById("panther-interact-btn");
        if (!interactBtn) return;
        if (spot) {
          interactBtn.textContent = spot.label;
          interactBtn.classList.add("is-ready");
        } else {
          interactBtn.textContent = "🙌 歡呼應援";
          interactBtn.classList.remove("is-ready");
        }
      },
      onPantherAction: (actionType) => {
        if (actionType === "dance") {
          const now = Date.now();
          if (now - lastDanceRewardAt >= 4500) {
            lastDanceRewardAt = now;
            state.catStats.bonusFish = (state.catStats.bonusFish || 0) + 1;
            saveState();
            renderGlobalHUD();
            showToast("💃 南山豹熱舞應援！獲得應援小魚乾 +1 🐟");
          } else {
            showToast("💃 南山豹閃亮熱舞中！（自強不息～）");
          }
        } else if (actionType === "cheer") {
          showToast("🐾 南山豹：自強不息！段考加油！");
        }
      },
      onNearIsland: (island) => {
        nearIslandRef = island;
        const banner = document.getElementById("near-island-banner");
        const txt = document.getElementById("near-island-text");
        if (!banner || !txt) return;
        if (island && !activeIslandId) {
          txt.textContent = `🐾 南山豹已抵達【${island.name}】！`;
          banner.classList.add("is-visible");
        } else {
          banner.classList.remove("is-visible");
        }
      },
      onTriggerActivity: (activityId) => triggerLifeActivity(activityId),
      onStopActivity: () => stopLifeActivityUI(true),
      onOpenArcade: (tab) => openArcadeModal(tab || null)
    });
    window.sceneManager = sceneManager;
    bindGraphicsQuality(sceneManager);
    sceneManager.pantherState.sex = state.pantherSex || "m";
    ensureArcadeDailyState();
    try {
      sceneManager.init(DATA.islands, getNodeStatus);
      sceneManager.setPantherSex(state.pantherSex || "m", true);
      sceneManager.setAtmosphereMode(resolveEffectiveAtmosphere((state.catStats && state.catStats.atmosphere) || "day"));
      if (typeof sceneManager.setCountdownSpecialFX === "function") {
        sceneManager.setCountdownSpecialFX(autoCountdownFx || photoCountdownPreview);
      }
      if (typeof sceneManager.syncArcadeCosmetics === "function") {
        sceneManager.syncArcadeCosmetics((state.arcadeStats && state.arcadeStats.equippedRewards) || []);
      }
    } catch (sceneErr) {
      console.warn("場景初始化發生例外，維持基礎介面運作：", sceneErr);
    }

    renderGlobalHUD();
    updateAudioControlsUI();
    updatePomodoroDisplay();
    setTimeout(() => sceneManager && sceneManager.onResize(), 150);
    setTimeout(() => sceneManager && sceneManager.onResize(), 600);

    // 若是在 GAS Web App 網址內執行，自動同步雲端發布的最新段考範圍（如有更新）並回報啟動成功
    if (window.google && window.google.script && window.google.script.run) {
      fetchCloudExamConfig(true);
      if (typeof window.google.script.run.pingBootSuccess === "function") {
        try {
          window.google.script.run.pingBootSuccess({
            webgl: Boolean(sceneManager && sceneManager.isWebGL),
            dockCount: document.querySelectorAll("#island-dock-bar button").length
          });
        } catch (pingErr) {}
      }
    }

    // Daily Check-in, Island Builder, Arcade & Admin Modals
    document.getElementById("nav-checkin-btn").addEventListener("click", () => {
      closeScheduleModal();
      closeReportModal();
      closeLifeModal();
      closeArcadeModal();
      closeAdminModal();
      openCheckinModal();
    });
    document.getElementById("close-checkin-btn").addEventListener("click", closeCheckinModal);

    document.getElementById("nav-life-btn").addEventListener("click", () => {
      closeScheduleModal();
      closeReportModal();
      closeCheckinModal();
      closeArcadeModal();
      closeAdminModal();
      openLifeModal("builder");
    });
    document.getElementById("nav-arcade-btn")?.addEventListener("click", openArcadeModalFromNav);
    document.getElementById("close-arcade-btn")?.addEventListener("click", () => closeArcadeModal(true));
    document.getElementById("arcade-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "arcade-modal") {
        if (isArcadeRoundLocked()) return;
        closeArcadeModal(true);
      }
    });
    document.getElementById("arcade-race-skip-btn")?.addEventListener("click", () => {
      if (sceneManager && typeof sceneManager.skipArcadeRace3D === "function") {
        sceneManager.skipArcadeRace3D();
      }
    });
    document.getElementById("nav-wrong-btn")?.addEventListener("click", () => {
      closeScheduleModal();
      closeReportModal();
      closeCheckinModal();
      closeLifeModal();
      closeArcadeModal();
      closeAdminModal();
      openWrongDrillModal(false);
    });
    document.getElementById("hud-intel-btn")?.addEventListener("click", () => {
      closeScheduleModal();
      closeReportModal();
      closeCheckinModal();
      closeArcadeModal();
      closeAdminModal();
      openLifeModal("intel");
    });
    document.getElementById("close-life-btn").addEventListener("click", closeLifeModal);

    document.getElementById("nav-admin-btn")?.addEventListener("click", () => {
      closeScheduleModal();
      closeReportModal();
      closeCheckinModal();
      closeLifeModal();
      closeArcadeModal();
      openAdminModal("gallery");
    });
    document.getElementById("close-admin-btn")?.addEventListener("click", closeAdminModal);

    // Near Island Dock Prompt & Collapsed Island Float Pill
    document.getElementById("near-island-dock-btn").addEventListener("click", () => {
      if (nearIslandRef) openIsland(nearIslandRef.id);
    });
    document.getElementById("reopen-panel-btn")?.addEventListener("click", () => {
      if (activeIslandId) openIsland(activeIslandId, null, true);
    });
    document.getElementById("float-walk-step-btn")?.addEventListener("click", () => {
      if (activeIslandId) triggerWalkStep(activeIslandId);
    });

    // Ensure keyboard focus works smoothly inside GAS sandboxed iframe
    const focusAppWindow = (e) => {
      const tag = (e && e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      try {
        window.focus();
      } catch (err) {}
    };
    focusAppWindow();
    window.addEventListener("pointerdown", focusAppWindow, { passive: true });
    window.addEventListener("touchstart", focusAppWindow, { passive: true });

    // Q-Version Nanshan Panther Joystick (#joy + #knob), Keyboard WASD & Action Controls
    const keysHeld = new Set();
    const joyV = { x: 0, y: 0 };

    const syncPantherInput = () => {
      let kx = 0;
      let ky = 0;
      if (keysHeld.has("KeyW") || keysHeld.has("ArrowUp")) ky += 1;
      if (keysHeld.has("KeyS") || keysHeld.has("ArrowDown")) ky -= 1;
      if (keysHeld.has("KeyA") || keysHeld.has("ArrowLeft")) kx -= 1;
      if (keysHeld.has("KeyD") || keysHeld.has("ArrowRight")) kx += 1;
      const sprintHeld = keysHeld.has("ShiftLeft") || keysHeld.has("ShiftRight");
      sceneManager.setPantherInput(kx + joyV.x, ky + joyV.y, sprintHeld);
      updateCameraModeBtn();
    };

    const joyEl = document.getElementById("joy");
    const knobEl = document.getElementById("knob");
    if (joyEl && knobEl) {
      let dragPointerId = null;
      let activeTouchId = null;
      let joyStartTime = 0;
      const maxR = 42;

      const updateJoyPos = (clientX, clientY) => {
        if (window.innerWidth <= 780 && document.body.classList.contains("has-open-panel")) {
          collapseIslandPanelTo3D();
        }
        const rect = joyEl.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        let dx = clientX - cx;
        let dy = clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
        joyV.x = dx / maxR;
        joyV.y = -dy / maxR;
        syncPantherInput();
      };

      const finishJoy = () => {
        const heldMs = Date.now() - joyStartTime;
        const tapVx = joyV.x;
        const tapVy = joyV.y;
        dragPointerId = null;
        activeTouchId = null;
        knobEl.style.transform = "translate(0px, 0px)";
        joyV.x = 0;
        joyV.y = 0;
        syncPantherInput();
        // Quick tap on a cardinal direction gives Panther an unmistakable forward stride
        if (heldMs < 280 && Math.hypot(tapVx, tapVy) > 0.2) {
          sceneManager.nudgePanther(tapVx, tapVy);
        }
      };

      // Native touch events guarantee zero dropped drags on mobile browsers / GAS iframes
      joyEl.addEventListener(
        "touchstart",
        (e) => {
          e.preventDefault();
          const t = e.changedTouches[0];
          if (!t) return;
          activeTouchId = t.identifier;
          joyStartTime = Date.now();
          updateJoyPos(t.clientX, t.clientY);
        },
        { passive: false }
      );
      window.addEventListener(
        "touchmove",
        (e) => {
          if (activeTouchId === null) return;
          for (const t of e.changedTouches) {
            if (t.identifier === activeTouchId) {
              e.preventDefault();
              updateJoyPos(t.clientX, t.clientY);
              break;
            }
          }
        },
        { passive: false }
      );
      window.addEventListener("touchend", (e) => {
        if (activeTouchId === null) return;
        for (const t of e.changedTouches) {
          if (t.identifier === activeTouchId) {
            finishJoy();
            break;
          }
        }
      });
      window.addEventListener("touchcancel", (e) => {
        if (activeTouchId === null) return;
        for (const t of e.changedTouches) {
          if (t.identifier === activeTouchId) {
            finishJoy();
            break;
          }
        }
      });

      // Mouse / Pointer events (window-level move/up so dragging outside the circle never drops)
      joyEl.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "touch") return;
        e.preventDefault();
        dragPointerId = e.pointerId;
        joyStartTime = Date.now();
        updateJoyPos(e.clientX, e.clientY);
      });
      window.addEventListener("pointermove", (e) => {
        if (dragPointerId !== null && e.pointerId === dragPointerId) {
          updateJoyPos(e.clientX, e.clientY);
        }
      });
      window.addEventListener("pointerup", (e) => {
        if (dragPointerId !== null && e.pointerId === dragPointerId) finishJoy();
      });
      window.addEventListener("pointercancel", (e) => {
        if (dragPointerId !== null && e.pointerId === dragPointerId) finishJoy();
      });
    }

    const updateSexBtnUI = () => {
      const btn = document.getElementById("panther-sex-btn");
      if (!btn) return;
      btn.textContent = (state.pantherSex || "m") === "f" ? "👚 女裝" : "👔 男裝";
    };
    updateSexBtnUI();
    updateCameraModeBtn();

    document.getElementById("panther-jump-btn")?.addEventListener("click", () => sceneManager.jumpPanther());
    document.getElementById("panther-cheer-btn")?.addEventListener("click", () => sceneManager.doPantherAction("cheer"));
    document.getElementById("panther-dance-btn")?.addEventListener("click", () => sceneManager.doPantherAction("dance"));
    document.getElementById("panther-interact-btn")?.addEventListener("click", () => sceneManager.interactNearest());
    document.getElementById("panther-focus-btn")?.addEventListener("click", () => {
      sceneManager.toggleCameraMode();
      updateCameraModeBtn();
    });
    document.getElementById("panther-home-btn")?.addEventListener("click", () => {
      closeIslandPanel();
      sceneManager.resetPantherToHub();
      updateCameraModeBtn();
    });
    document.getElementById("panther-sprint-btn")?.addEventListener("click", (e) => {
      const on = sceneManager.togglePantherSprint();
      e.currentTarget.classList.toggle("is-active", on);
      showToast(on ? "⚡ 南山豹衝刺模式已開啟！" : "🐾 恢復一般散步速度");
    });
    const toggleChaseCamUI = () => {
      const on = sceneManager.toggleChaseCam();
      document.getElementById("panther-chase-btn")?.classList.toggle("is-active", on);
      showToast(on ? "🏃 跑酷追逐視角：跑動時鏡頭會跟到背後" : "🎥 自由軌道視角：用滑鼠拖曳轉鏡頭");
    };
    document.getElementById("panther-chase-btn")?.addEventListener("click", toggleChaseCamUI);
    window.__toggleChaseCamUI = toggleChaseCamUI;
    document.getElementById("panther-sex-btn")?.addEventListener("click", () => {
      state.pantherSex = (state.pantherSex || "m") === "f" ? "m" : "f";
      saveState();
      updateSexBtnUI();
      sceneManager.setPantherSex(state.pantherSex);
    });

    // Pomodoro Button
    const pomoBtn = document.getElementById("pomodoro-btn");
    if (pomoBtn) {
      pomoBtn.addEventListener("click", togglePomodoro);
    }

    // BGM 解鎖與音訊／專注／生活互動事件綁定
    const unlockAudioOnce = () => {
      if (audioUnlocked) return;
      audioUnlocked = true;
      syncBgmTrack();
    };
    window.addEventListener("pointerdown", unlockAudioOnce, { once: true, passive: true });
    window.addEventListener("keydown", unlockAudioOnce, { once: true, passive: true });

    const toggleAudioEnabled = () => {
      audioUnlocked = true;
      if (!state.audio) state.audio = { enabled: true, volume: 0.38, manualTrack: "auto" };
      state.audio.enabled = !state.audio.enabled;
      saveState();
      syncBgmTrack();
      showToast(state.audio.enabled ? "🔊 已開啟海島情境背景音樂" : "🔇 已切換為靜音模式");
    };
    document.getElementById("hud-audio-btn")?.addEventListener("click", toggleAudioEnabled);
    document.getElementById("focus-mute-btn")?.addEventListener("click", toggleAudioEnabled);

    document.getElementById("focus-audio-track-btn")?.addEventListener("click", () => {
      audioUnlocked = true;
      if (!state.audio) state.audio = { enabled: true, volume: 0.38, manualTrack: "auto" };
      const cur = state.audio.manualTrack || "auto";
      const next = BGM_TRACK_ORDER[(BGM_TRACK_ORDER.indexOf(cur) + 1) % BGM_TRACK_ORDER.length];
      state.audio.manualTrack = next;
      state.audio.enabled = true;
      saveState();
      syncBgmTrack();
    });

    document.getElementById("focus-volume-slider")?.addEventListener("input", (e) => {
      audioUnlocked = true;
      if (!state.audio) state.audio = { enabled: true, volume: 0.38, manualTrack: "auto" };
      state.audio.volume = Math.max(0, Math.min(1, Number(e.target.value) / 100));
      saveState();
      syncBgmTrack();
    });

    document.getElementById("focus-start-pause-btn")?.addEventListener("click", () => {
      if (pomodoroTimerId) pauseFocusCountdown();
      else startFocusCountdown();
    });
    document.getElementById("focus-reset-btn")?.addEventListener("click", resetFocusCountdown);
    document.getElementById("focus-break-btn")?.addEventListener("click", startBreakCountdown);
    document.getElementById("focus-minimize-btn")?.addEventListener("click", minimizeFocusOverlay);

    document.querySelectorAll(".focus-dur-btn").forEach((b) => {
      b.addEventListener("click", () => {
        if (pomodoroTimerId) return;
        const mins = Number(b.dataset.mins);
        if (![15, 25, 45].includes(mins)) return;
        pomodoroPhase = "focus";
        pomodoroMins = mins;
        pomodoroTotalSecs = mins * 60;
        pomodoroSecs = pomodoroTotalSecs;
        focusDistractions = 0;
        updatePomodoroDisplay();
      });
    });

    document.getElementById("focus-node-select")?.addEventListener("change", (e) => {
      if (pomodoroTimerId) return;
      pomodoroTargetNodeId = e.target.value || null;
      updatePomodoroDisplay();
    });

    document.addEventListener("visibilitychange", () => {
      if (!pomodoroTimerId || pomodoroPhase !== "focus") return;
      if (document.hidden) {
        focusDistractions += 1;
      } else {
        updatePomodoroDisplay();
        showToast(`👀 偵測到切換離開專注畫面（累計 ${focusDistractions} 次），回來繼續衝刺！`);
      }
    });

    document.getElementById("fishing-reel-btn")?.addEventListener("click", reelFishingCatch);
    document.getElementById("fishing-again-btn")?.addEventListener("click", castFishingLine);
    document.getElementById("life-start-focus-btn")?.addEventListener("click", () => {
      stopLifeActivityUI(false);
      openFocusOverlay(true);
    });
    document.getElementById("life-stop-btn")?.addEventListener("click", () => stopLifeActivityUI(false));

    // Postcard Photo Mode (D4)
    const enterPhotoMode = () => {
      closeScheduleModal();
      closeReportModal();
      closeCheckinModal();
      closeLifeModal();
      closeAdminModal();
      closeQuizModal();
      closeEncounterModal();
      if (activeIslandId && document.body.classList.contains("has-open-panel")) {
        collapseIslandPanelTo3D();
      }
      document.body.classList.add("is-photo-mode");
      const fxBtn = document.getElementById("photo-fx-toggle-btn");
      if (fxBtn) {
        fxBtn.classList.toggle("is-fx-on", photoCountdownPreview || autoCountdownFx);
      }
      showToast("📷 已進入拍照明信片模式！自由旋轉好角度後點下方快門即可下載紀念圖");
    };

    const exitPhotoMode = () => {
      document.body.classList.remove("is-photo-mode");
    };

    const capturePostcardPng = () => {
      if (!sceneManager || typeof sceneManager.captureSnapshotDataUrl !== "function") return;
      const flashEl = document.getElementById("photo-flash-overlay");
      if (flashEl) {
        flashEl.classList.add("is-flash");
        requestAnimationFrame(() => setTimeout(() => flashEl.classList.remove("is-flash"), 45));
      }
      playSfx("catch");

      const snapUrl = sceneManager.captureSnapshotDataUrl();
      if (!snapUrl) {
        showToast("⚠️ 無法擷取 3D 畫面，請稍後再試");
        return;
      }

      const img = new Image();
      img.onload = () => {
        const W = 1280;
        const H = 820;
        const cv = document.createElement("canvas");
        cv.width = W;
        cv.height = H;
        const ctx = cv.getContext("2d");

        // Warm cream postcard frame
        ctx.fillStyle = "#fffcf5";
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = "#e2d6c3";
        ctx.lineWidth = 4;
        ctx.strokeRect(10, 10, W - 20, H - 20);

        // Rounded clip for the 3D scene capture (cover fit)
        const px = 28;
        const py = 26;
        const pw = W - 56;
        const ph = 668;
        ctx.save();
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(px, py, pw, ph, 20);
        else ctx.rect(px, py, pw, ph);
        ctx.clip();

        const srcAspect = img.width / Math.max(img.height, 1);
        const dstAspect = pw / ph;
        let sx = 0;
        let sy = 0;
        let sw = img.width;
        let sh = img.height;
        if (srcAspect > dstAspect) {
          sw = img.height * dstAspect;
          sx = (img.width - sw) * 0.5;
        } else {
          sh = img.width / dstAspect;
          sy = (img.height - sh) * 0.5;
        }
        ctx.drawImage(img, sx, sy, sw, sh, px, py, pw, ph);
        ctx.restore();

        // Bottom caption strip & seal
        const g = getGlobalStats();
        const intelGot = (state.collectedIntel || []).length;
        const intelAll = (DATA.intelItems || []).length;
        const todayStr = getTodayDateStr();

        ctx.fillStyle = "#24374d";
        ctx.font = '900 28px "Zen Maru Gothic", "Noto Sans TC", sans-serif';
        ctx.fillText("🏝️ 11501 普二文組・3D 複習造島紀念明信片", 34, 744);

        ctx.fillStyle = "#5c7089";
        ctx.font = '700 19px "Zen Maru Gothic", "Noto Sans TC", sans-serif';
        ctx.fillText(
          `📅 ${todayStr}   ｜   🔥 總進度 ${g.overallPercent}%   ｜   🏅 插旗 ${g.conqueredNodes}/${g.totalNodes}   ｜   📜 情報 ${intelGot}/${intelAll}`,
          34,
          782
        );

        // Vermilion square seal stamp
        const sx0 = W - 114;
        const sy0 = 710;
        ctx.save();
        ctx.translate(sx0 + 38, sy0 + 42);
        ctx.rotate(-0.06);
        ctx.fillStyle = "#b91c1c";
        ctx.strokeStyle = "#991b1b";
        ctx.lineWidth = 3;
        if (typeof ctx.roundRect === "function") {
          ctx.beginPath();
          ctx.roundRect(-36, -38, 72, 76, 10);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillRect(-36, -38, 72, 76);
        }
        ctx.fillStyle = "#fff7ed";
        ctx.font = '900 24px "Zen Maru Gothic", "Noto Sans TC", sans-serif';
        ctx.textAlign = "center";
        ctx.fillText("自強", 0, -6);
        ctx.fillText("不息", 0, 24);
        ctx.restore();

        const outUrl = cv.toDataURL("image/png");
        const a = document.createElement("a");
        a.href = outUrl;
        a.download = `island_postcard_${todayStr}.png`;
        a.click();
        showToast("📸 專屬自強明信片已合成下載！");
      };
      img.src = snapUrl;
    };

    document.getElementById("nav-photo-btn")?.addEventListener("click", enterPhotoMode);
    document.getElementById("photo-exit-btn")?.addEventListener("click", exitPhotoMode);
    document.getElementById("photo-snap-btn")?.addEventListener("click", capturePostcardPng);
    document.getElementById("photo-fx-toggle-btn")?.addEventListener("click", () => {
      photoCountdownPreview = !photoCountdownPreview;
      if (sceneManager && typeof sceneManager.setCountdownSpecialFX === "function") {
        sceneManager.setCountdownSpecialFX(autoCountdownFx || photoCountdownPreview);
      }
      const btn = document.getElementById("photo-fx-toggle-btn");
      if (btn) btn.classList.toggle("is-fx-on", photoCountdownPreview || autoCountdownFx);
      showToast(photoCountdownPreview ? "🌸 已開啟櫻花／流星慶典天象預覽！" : "🌤️ 已恢復依考前倒數天數自動判斷天象");
    });

    // Atmosphere Cycle Button (auto -> day -> sunset -> night)
    const atmoBtn = document.getElementById("atmosphere-toggle-btn");
    if (atmoBtn) {
      atmoBtn.addEventListener("click", () => {
        const order = ["auto", "day", "sunset", "night"];
        const cur = (state.catStats && state.catStats.atmosphere) || "day";
        const idx = order.indexOf(cur);
        const next = order[(idx >= 0 ? idx + 1 : 0) % order.length];
        state.catStats.atmosphere = next;
        saveState();
        updateAtmosphereButton();
        sceneManager.setAtmosphereMode(resolveEffectiveAtmosphere(next));
        syncBgmTrack();
        if (next === "auto") {
          const eff = resolveEffectiveAtmosphere("auto");
          showToast(`🕰️ 已切為自動時段天色（目前依時刻顯示：${eff === "day" ? "晴空" : eff === "sunset" ? "夕陽" : "星夜"}）`);
        }
      });
    }

    setInterval(() => {
      if (state.catStats && state.catStats.atmosphere === "auto" && sceneManager) {
        const targetMode = resolveEffectiveAtmosphere("auto");
        if (sceneManager.atmosphereMode !== targetMode) {
          sceneManager.setAtmosphereMode(targetMode);
          syncBgmTrack();
        }
      }
    }, 60000);

    // Unified Keyboard WASD / Arrows + Jump(Space) + Actions(Q/R/E/Shift)
    const normalizeKeyCode = (e) => {
      const k = (e.key || "").toLowerCase();
      if (e.code === "KeyW" || e.code === "ArrowUp" || k === "w" || k === "arrowup") return e.code.startsWith("Arrow") ? "ArrowUp" : "KeyW";
      if (e.code === "KeyS" || e.code === "ArrowDown" || k === "s" || k === "arrowdown") return e.code.startsWith("Arrow") ? "ArrowDown" : "KeyS";
      if (e.code === "KeyA" || e.code === "ArrowLeft" || k === "a" || k === "arrowleft") return e.code.startsWith("Arrow") ? "ArrowLeft" : "KeyA";
      if (e.code === "KeyD" || e.code === "ArrowRight" || k === "d" || k === "arrowright") return e.code.startsWith("Arrow") ? "ArrowRight" : "KeyD";
      if (e.code === "ShiftLeft" || e.code === "ShiftRight" || k === "shift") return "ShiftLeft";
      return e.code;
    };

    window.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (document.body.classList.contains("is-photo-mode") && e.key === "Escape") {
        e.preventDefault();
        exitPhotoMode();
        return;
      }
      const focusEl = document.getElementById("focus-overlay");
      if (focusEl && focusEl.classList.contains("is-open")) {
        if (e.key === "Escape") {
          e.preventDefault();
          minimizeFocusOverlay();
        }
        return;
      }
      if (document.querySelector(".modal-overlay.is-open")) return;

      const norm = normalizeKeyCode(e);
      const k = (e.key || "").toLowerCase();
      if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft"].includes(norm)) {
        if (norm !== "ShiftLeft") e.preventDefault();
        keysHeld.add(norm);
        syncPantherInput();
      } else if (e.code === "Space" || k === " ") {
        e.preventDefault();
        if (activeLifeState && activeLifeState.act.type === "fishing" && activeLifeState.phase === "bite") {
          reelFishingCatch();
          return;
        }
        sceneManager.jumpPanther();
      } else if (e.code === "KeyQ" || k === "q") {
        e.preventDefault();
        sceneManager.doPantherAction("cheer");
      } else if (e.code === "KeyR" || k === "r") {
        e.preventDefault();
        sceneManager.doPantherAction("dance");
      } else if (e.code === "KeyC" || k === "c") {
        e.preventDefault();
        if (window.__toggleChaseCamUI) window.__toggleChaseCamUI();
      } else if (e.code === "KeyE" || k === "e" || e.code === "Enter") {
        e.preventDefault();
        sceneManager.interactNearest();
      }
    });

    window.addEventListener("keyup", (e) => {
      const norm = normalizeKeyCode(e);
      if (keysHeld.has(norm) || keysHeld.has(e.code)) {
        keysHeld.delete(norm);
        keysHeld.delete(e.code);
        syncPantherInput();
      }
    });

    window.addEventListener("blur", () => {
      if (keysHeld.size > 0) {
        keysHeld.clear();
        syncPantherInput();
      }
    });

    // Top Navigation Buttons
    document.getElementById("nav-explore-btn").addEventListener("click", () => {
      closeScheduleModal();
      closeReportModal();
      closeCheckinModal();
      closeLifeModal();
      closeArcadeModal();
      closeAdminModal();
    });
    document.getElementById("nav-schedule-btn").addEventListener("click", () => {
      closeReportModal();
      closeCheckinModal();
      closeLifeModal();
      closeArcadeModal();
      closeAdminModal();
      openScheduleModal();
    });
    document.getElementById("nav-report-btn").addEventListener("click", () => {
      closeScheduleModal();
      closeCheckinModal();
      closeLifeModal();
      closeArcadeModal();
      closeAdminModal();
      openReportModal();
    });

    // Modal Close Buttons
    document.getElementById("close-schedule-btn").addEventListener("click", closeScheduleModal);
    document.getElementById("close-report-btn").addEventListener("click", closeReportModal);

    // 3 組摺疊資料夾收納邏輯（功能選單／科目傳送／動作視角）
    const folders = [
      { btn: document.getElementById("menu-folder-btn"), drawer: document.getElementById("menu-folder-drawer"), closeOnItem: true },
      { btn: document.getElementById("subject-folder-btn"), drawer: document.getElementById("island-dock-bar"), closeOnItem: true },
      { btn: document.getElementById("action-folder-btn"), drawer: document.getElementById("action-folder-drawer"), closeOnItem: false },
    ].filter((f) => f.btn && f.drawer);

    const setFolderOpen = (target, open) => {
      target.drawer.classList.toggle("is-folder-open", open);
      target.btn.classList.toggle("is-open", open);
      target.btn.setAttribute("aria-expanded", open ? "true" : "false");
    };

    folders.forEach((f) => {
      f.btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nextOpen = !f.drawer.classList.contains("is-folder-open");
        folders.forEach((other) => {
          if (other !== f) setFolderOpen(other, false);
        });
        setFolderOpen(f, nextOpen);
      });
      if (f.closeOnItem) {
        f.drawer.addEventListener("click", (e) => {
          if (e.target.closest("button")) setFolderOpen(f, false);
        });
      }
    });

    document.addEventListener("click", (e) => {
      folders.forEach((f) => {
        if (f.drawer.classList.contains("is-folder-open") && !f.drawer.contains(e.target) && !f.btn.contains(e.target)) {
          setFolderOpen(f, false);
        }
      });
    });
    document.getElementById("close-quiz-btn").addEventListener("click", closeQuizModal);
    document.getElementById("close-edit-btn").addEventListener("click", closeEditNodeModal);
    document.getElementById("close-encounter-btn").addEventListener("click", closeEncounterModal);

    // Reset Slots & Custom Review Days Controls
    const resetSlotsBtn = document.getElementById("reset-slots-btn");
    if (resetSlotsBtn) {
      resetSlotsBtn.addEventListener("click", () => {
        state.daySlots = createDefaultDaySlots();
        getActiveCalendarDays().forEach((d) => {
          state.customDayMins[d.date] = null;
        });
        saveState();
        renderScheduleGrid();
        showToast("↺ 已重設為週一二四晚自習 (18:40–20:25) 與週末雙時段預設！");
      });
    }

    document.getElementById("apply-custom-review-btn")?.addEventListener("click", () => {
      const sVal = document.getElementById("custom-review-start")?.value || "";
      const esVal = document.getElementById("custom-exam-start")?.value || "";
      const eeVal = document.getElementById("custom-exam-end")?.value || esVal;
      if (sVal && esVal && sVal >= esVal) {
        showToast("⚠️ 開始複習日必須早於段考起始日喔！");
        return;
      }
      const prev = state.customReviewConfig || {};
      state.customReviewConfig = {
        startDate: sVal,
        examStartDate: esVal,
        examEndDate: eeVal && eeVal >= esVal ? eeVal : esVal,
        excludedDates: prev.excludedDates || [],
        extraDates: prev.extraDates || []
      };
      ensureStateMatchesData();
      saveState();
      updateCountdown();
      renderGlobalHUD();
      renderScheduleGrid();
      showToast("✅ 已套用自訂複習日與段考日期範圍！");
    });

    document.getElementById("reset-custom-review-btn")?.addEventListener("click", () => {
      state.customReviewConfig = null;
      ensureStateMatchesData();
      saveState();
      updateCountdown();
      renderGlobalHUD();
      renderScheduleGrid();
      showToast("↺ 已恢復系統預設複習日與段考日程");
    });

    document.getElementById("add-extra-review-date-btn")?.addEventListener("click", () => {
      const exInp = document.getElementById("extra-review-date");
      const dStr = exInp ? exInp.value : "";
      if (!dStr) {
        showToast("⚠️ 請先在左側選擇要加排的日期！");
        return;
      }
      const prev = state.customReviewConfig || { startDate: "", examStartDate: "", examEndDate: "", excludedDates: [], extraDates: [] };
      const extras = new Set(prev.extraDates || []);
      extras.add(dStr);
      const excl = new Set(prev.excludedDates || []);
      excl.delete(dStr);
      state.customReviewConfig = { ...prev, extraDates: Array.from(extras), excludedDates: Array.from(excl) };
      ensureStateMatchesData();
      saveState();
      renderScheduleGrid();
      showToast(`✨ 已新增自訂複習日 ${dStr}！`);
    });

    // GAS Sync Controls
    const gasInp = document.getElementById("gas-url-input");
    if (gasInp) {
      gasInp.addEventListener("input", () => {
        state.gasUrl = gasInp.value.trim();
        saveState();
      });
    }
    document.getElementById("gas-sync-btn").addEventListener("click", syncToGas);
    document.getElementById("gas-load-btn").addEventListener("click", loadFromGas);
    document.getElementById("gas-teacher-btn").addEventListener("click", () => {
      const url = (state.gasUrl || "").trim();
      if (!url) {
        showToast("⚠️ 尚未設定 GAS Web App 網址！");
        return;
      }
      window.open(`${url}${url.includes("?") ? "&" : "?"}page=teacher`, "_blank");
    });

    // Schedule Actions
    document.getElementById("sched-balance-btn").addEventListener("click", () => autoGenerateSchedule("balanced"));
    document.getElementById("sched-weak-btn").addEventListener("click", () => autoGenerateSchedule("weakFirst"));
    document.getElementById("sched-default-btn").addEventListener("click", () => autoGenerateSchedule("default"));

    // Edit Node Save
    document.getElementById("save-edit-node-btn").addEventListener("click", () => {
      if (!activeEditCtx) return;
      const { islandId, nodeId } = activeEditCtx;
      const tVal = document.getElementById("edit-node-title").value.trim();
      const sVal = document.getElementById("edit-node-sections").value.trim();
      state.nodeProgress[nodeId].customTitle = tVal;
      state.nodeProgress[nodeId].customSections = sVal;
      saveState();
      closeEditNodeModal();
      renderIslandPanel(findIsland(islandId), nodeId);
      showToast("✏️ 已更新據點內容！");
    });

    // Report Inputs & Actions
    ["stu-class", "stu-seat", "stu-name"].forEach((id) => {
      document.getElementById(id).addEventListener("input", () => {
        state.student.className = document.getElementById("stu-class").value;
        state.student.seatNo = document.getElementById("stu-seat").value;
        state.student.name = document.getElementById("stu-name").value;
        saveState();
      });
    });

    document.getElementById("print-report-btn").addEventListener("click", buildPrintableReportAndPrint);
    document.getElementById("export-json-btn").addEventListener("click", exportJsonBackup);
    document.getElementById("import-json-input").addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) {
        importJsonBackup(e.target.files[0]);
      }
    });
    document.getElementById("reset-all-btn").addEventListener("click", () => {
      if (confirm("確定要重設所有複習造島紀錄與排程嗎？此動作無法復原。")) {
        localStorage.removeItem(STORAGE_KEY);
        state = createDefaultState();
        renderGlobalHUD();
        renderReportContent();
        if (activeIslandId) renderIslandPanel(findIsland(activeIslandId));
        showToast("🗑️ 已重設所有進度");
      }
    });
  }

  let isBootstrapped = false;
  function safeBootstrap() {
    if (isBootstrapped) return;
    if (!document.getElementById("canvas-container")) return;
    isBootstrapped = true;
    bootstrap();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", safeBootstrap);
    window.addEventListener("load", safeBootstrap);
    setTimeout(safeBootstrap, 250);
  } else {
    safeBootstrap();
  }
})();
