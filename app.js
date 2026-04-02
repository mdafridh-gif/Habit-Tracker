const qs = (sel, parent = document) => parent.querySelector(sel);
const qsa = (sel, parent = document) => Array.from(parent.querySelectorAll(sel));
let bottomNavHideTimer = null;

const API_BASE = "api";

const quotes = [
  "Small steps done daily create the biggest shifts.",
  "Consistency is a quiet form of confidence.",
  "A focused day beats a perfect plan.",
  "Your routines decide your results.",
  "Progress is just a series of good mornings.",
];

const plannerImageDefaults = {
  banner: "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=1800&q=80",
};

const plannerImageKeys = {
  banner: "rp_banner_image_forest",
};

let liveClockTimer = null;

const state = {
  user: null,
  habits: [],
  checks: {},
  goals: [],
  analytics: [],
  charts: {},
  currentView: "dashboard",
  editingHabitId: null,
  monthOffset: 0,
  analyticsTrend: "daily",
  syncErrorShown: false,
};

const daysShort = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

const apiFetch = async (path, options = {}) => {
  const response = await fetch(`${API_BASE}/${path}`, {
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || "Request failed");
  }
  return data;
};

const toLocalISO = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const getTodayISO = () => toLocalISO(new Date());

const formatReadable = (iso) => {
  if (!iso) return "";
  const date = new Date(`${iso}T00:00:00`);
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
};

const formatShort = (date) => date.toLocaleDateString(undefined, { month: "short", day: "numeric" });

const uuid = () => crypto.randomUUID();

const loadUserData = async () => {
  const payload = await apiFetch("bootstrap.php");
  state.user = payload.user;
  state.habits = payload.habits || [];
  state.checks = Object.entries(payload.checks || {}).reduce((acc, [iso, entries]) => {
    acc[iso] = Object.entries(entries || {}).reduce((dayAcc, [habitId, entry]) => {
      dayAcc[habitId] = {
        done: Boolean(entry?.done),
        enabled: entry?.enabled === undefined ? true : Boolean(entry?.enabled),
      };
      return dayAcc;
    }, {});
    return acc;
  }, {});
  state.goals = payload.goals || [];
  state.analytics = payload.analytics || [];
};

const saveUserData = async () => {
  if (!state.user) return;
  ensureTrackingRecords();

  const todayIso = getTodayISO();
  const habitById = Object.fromEntries(state.habits.map((habit) => [habit.id, habit]));
  let checksPayload = {};

  Object.entries(state.checks || {}).forEach(([iso, entries]) => {
    if (!entries || typeof entries !== "object") return;
    const dayIdx = new Date(`${iso}T00:00:00`).getDay();
    const dayEntries = {};

    Object.entries(entries).forEach(([habitId, entry]) => {
      const habit = habitById[habitId];
      if (!habit) return;
      const defaultEnabled = habit ? Boolean(habit.enabledDays?.[dayIdx]) : true;
      const done = Boolean(entry?.done);
      const enabled = entry?.enabled === undefined ? defaultEnabled : Boolean(entry?.enabled);
      const isFutureDate = iso > todayIso;
      const keepEntry = !isFutureDate || done || enabled !== defaultEnabled;
      if (!keepEntry) return;
      dayEntries[habitId] = { done, enabled };
    });

    if (Object.keys(dayEntries).length > 0) {
      checksPayload[iso] = dayEntries;
    }
  });

  if (Object.keys(checksPayload).length === 0 && state.habits.length > 0) {
    const iso = getTodayISO();
    checksPayload = { [iso]: {} };
    state.habits.forEach((habit) => {
      checksPayload[iso][habit.id] = { done: false, enabled: true };
    });
  }
  state.checks = checksPayload;
  return apiFetch("sync.php", {
    method: "POST",
    body: { user: state.user, habits: state.habits, checks: checksPayload, goals: state.goals },
  });
};

const showSyncError = (err) => {
  if (state.syncErrorShown) return;
  state.syncErrorShown = true;
  window.alert(`Sync failed: ${err.message || err}`);
};

const syncAuthVisibilityState = () => {
  const authScreen = qs("#authScreen");
  const bottomNav = qs("#bottomNav");
  if (!authScreen || !bottomNav) return;
  const authVisible = !authScreen.classList.contains("hidden");
  bottomNav.classList.toggle("hidden", authVisible);
};

const ensureTrackingRecords = () => {
  let mutated = false;
  if (!state.user) return;
  if (!state.user.startDay && state.user.createdAt) {
    state.user.startDay = state.user.createdAt;
    mutated = true;
  }
  if (!state.user.startDay) {
    state.user.startDay = getTodayISO();
    mutated = true;
  }
  const startDate = new Date(`${state.user.startDay}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let d = new Date(startDate); d <= today; d.setDate(d.getDate() + 1)) {
    const iso = toLocalISO(d);
    state.habits.forEach((habit) => {
      if (!state.checks[iso] || !state.checks[iso][habit.id]) {
        ensureDayRecord(iso);
        state.checks[iso][habit.id] = {
          done: false,
          enabled: habit.enabledDays[d.getDay()],
        };
        mutated = true;
      }
    });
  }
  if (Object.keys(state.checks).length === 0 && state.habits.length > 0) {
    const iso = getTodayISO();
    ensureDayRecord(iso);
    state.habits.forEach((habit) => {
      if (!state.checks[iso][habit.id]) {
        state.checks[iso][habit.id] = { done: false, enabled: true };
        mutated = true;
      }
    });
  }
  return mutated;
};

const ensureDayRecord = (iso) => {
  if (!state.checks[iso]) state.checks[iso] = {};
};

const peekDayRecord = (iso, habitId) => {
  const existing = state.checks?.[iso]?.[habitId];
  if (existing) {
    return {
      done: Boolean(existing.done),
      enabled: existing.enabled === undefined ? true : Boolean(existing.enabled),
    };
  }
  const habit = state.habits.find((h) => h.id === habitId);
  const dayIdx = new Date(`${iso}T00:00:00`).getDay();
  return {
    done: false,
    enabled: habit ? Boolean(habit.enabledDays?.[dayIdx]) : true,
  };
};

const getDayRecord = (iso, habitId) => {
  ensureDayRecord(iso);
  if (!state.checks[iso][habitId]) {
    state.checks[iso][habitId] = peekDayRecord(iso, habitId);
  }
  return state.checks[iso][habitId];
};

const setDayRecord = (iso, habitId, data) => {
  ensureDayRecord(iso);
  state.checks[iso][habitId] = { ...state.checks[iso][habitId], ...data };
};

const getHabitsEnabledForDate = (date) => {
  const dayIdx = date.getDay();
  return state.habits.filter((habit) => habit.enabledDays[dayIdx]);
};

const computeTodayStats = () => {
  const todayISO = getTodayISO();
  let total = 0;
  let completed = 0;
  state.habits.forEach((habit) => {
    const record = getDayRecord(todayISO, habit.id);
    if (record.enabled) total += 1;
    if (record.enabled && record.done) completed += 1;
  });
  const remaining = Math.max(total - completed, 0);
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
  return { total, completed, remaining, percent };
};

const computeConsistency = () => {
  const today = new Date();
  let total = 0;
  let completed = 0;
  for (let i = 6; i >= 0; i -= 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - i);
    const iso = toLocalISO(date);
    state.habits.forEach((habit) => {
      const record = getDayRecord(iso, habit.id);
      if (record.enabled) total += 1;
      if (record.enabled && record.done) completed += 1;
    });
  }
  return total === 0 ? 0 : Math.round((completed / total) * 100);
};

const computeStreak = (habitId) => {
  const today = new Date();
  let streak = 0;
  for (let i = 0; i < 90; i += 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - i);
    const iso = toLocalISO(date);
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) break;
    if (!habit.enabledDays[date.getDay()]) continue;
    const record = getDayRecord(iso, habitId);
    if (record.enabled && record.done) {
      streak += 1;
    } else {
      break;
    }
  }
  return streak;
};

const updateLiveClock = () => {
  const now = new Date();
  const hourNode = qs("#liveClockHour");
  const minuteNode = qs("#liveClockMinute");
  const secondsNode = qs("#liveClockSeconds");
  const meridiemNode = qs("#liveClockMeridiem");
  const weekdayNode = qs("#liveClockWeekday");
  const dateNode = qs("#todayDate");
  const monthNode = qs("#liveMonthText");
  const hours24 = now.getHours();
  const hours12 = String((hours24 % 12) || 12).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const seconds = String(now.getSeconds()).padStart(2, "0");
  if (hourNode) hourNode.textContent = hours12;
  if (minuteNode) minuteNode.textContent = minutes;
  if (secondsNode) secondsNode.textContent = seconds;
  if (meridiemNode) meridiemNode.textContent = hours24 >= 12 ? "PM" : "AM";
  if (weekdayNode) {
    weekdayNode.textContent = now
      .toLocaleDateString(undefined, { weekday: "long" })
      .toUpperCase();
  }
  if (dateNode) {
    dateNode.textContent = now.toLocaleDateString(undefined, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }
  if (monthNode) {
    monthNode.textContent = now.toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });
  }
};

const startLiveClock = () => {
  updateLiveClock();
  if (liveClockTimer) clearInterval(liveClockTimer);
  liveClockTimer = setInterval(updateLiveClock, 1000);
};

const applyDashboardImages = () => {
  const banner = qs("#plannerBanner");
  const bannerImage = localStorage.getItem(plannerImageKeys.banner) || plannerImageDefaults.banner;
  if (banner) banner.style.backgroundImage = `url("${bannerImage}")`;
};

const handleDashboardImageUpload = (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    localStorage.setItem(plannerImageKeys.banner, reader.result);
    applyDashboardImages();
  };
  reader.readAsDataURL(file);
};

const updateStatsUI = () => {
  const todayStats = computeTodayStats();
  qs("#todayStats").innerHTML = renderStats([
    { label: "Total Habits", value: todayStats.total },
    { label: "Completed", value: todayStats.completed },
    { label: "Remaining", value: todayStats.remaining },
    { label: "Completion", value: `${todayStats.percent}%` },
  ]);

  qs("#quickStats").innerHTML = [
    { label: "Completed", value: todayStats.completed },
    { label: "Remaining", value: todayStats.remaining },
    { label: "Completion", value: `${todayStats.percent}%` },
  ]
    .map(
      (stat) => `
        <div class="stat-pill">
          <span>${stat.label}</span>
          <strong>${stat.value}</strong>
        </div>
      `
    )
    .join("");

  const headerProgressFill = qs("#headerProgressFill");
  const headerProgressText = qs("#headerProgressText");
  if (headerProgressFill) headerProgressFill.style.width = `${todayStats.percent}%`;
  if (headerProgressText) headerProgressText.textContent = `${todayStats.percent}%`;

  qs("#analyticsStats").innerHTML = renderStats([
    { label: "Habits Completed", value: todayStats.completed },
    { label: "Habits Remaining", value: todayStats.remaining },
    { label: "Daily Completion", value: `${todayStats.percent}%` },
    { label: "Weekly Completion", value: `${computeConsistency()}%` },
  ]);

  const profileStats = getProfileStats();
  qs("#profileStats").innerHTML = renderStats(profileStats);
};

const renderStats = (stats) =>
  stats
    .map(
      (stat) => `
    <div class="stat">
      <h4>${stat.label}</h4>
      <span>${stat.value}</span>
    </div>
  `
    )
    .join("");

const updateHeader = () => {
  qs("#welcomeTitle").textContent = `Hello, ${state.user.name}`;
  const now = new Date();
  qs("#todayDate").textContent = now.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const monthText = qs("#liveMonthText");
  if (monthText) {
    monthText.textContent = now.toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });
  }
  const avatar = state.user.profileImage || "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=facearea&w=200&h=200";
  const headerAvatar = qs("#headerAvatar");
  const profileAvatar = qs("#profileAvatar");
  if (headerAvatar) headerAvatar.src = avatar;
  if (profileAvatar) profileAvatar.src = avatar;
};

const updateMotivation = () => {
  const quote = quotes[Math.floor(Math.random() * quotes.length)];
  qs("#motivationQuote").textContent = `"${quote}"`;
};

const renderHabits = () => {
  const container = qs("#dailyHabitList");
  const todayISO = getTodayISO();
  if (state.habits.length === 0) {
    container.innerHTML = "<p>No habits yet. Add your first habit.</p>";
    return;
  }
  container.innerHTML = state.habits
    .map((habit) => {
      const record = getDayRecord(todayISO, habit.id);
      const disabledClass = record.enabled ? "" : "disabled";
      return `
      <div class="habit-row ${disabledClass}" data-id="${habit.id}">
        <input type="checkbox" ${record.done ? "checked" : ""} ${record.enabled ? "" : "disabled"} />
        <div>
          <strong>${habit.name}</strong>
          <p class="muted">${habit.enabledDays.map((on, idx) => (on ? daysShort[idx] : null)).filter(Boolean).join(" ")}</p>
        </div>
        <div class="habit-actions">
          <button class="ghost-btn" data-action="toggle">${record.enabled ? "Disable" : "Enable"}</button>
          <button class="ghost-btn" data-action="edit">Edit</button>
          <button class="ghost-btn" data-action="delete">Delete</button>
        </div>
      </div>
    `;
    })
    .join("");
};

const renderMonthlyTracker = () => {
  const wrapper = qs("#monthlyTable");
  if (!wrapper) return;
  const base = new Date();
  base.setDate(1);
  base.setMonth(base.getMonth() + state.monthOffset);
  const month = base.getMonth();
  const year = base.getFullYear();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  qs("#sheetMonthLabel").textContent = base.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  let totalEnabled = 0;
  let totalDone = 0;

  const firstDay = new Date(year, month, 1).getDay();
  const weeks = [];
  let currentWeek = { label: "Week 1", count: 0 };
  for (let d = 1; d <= daysInMonth; d += 1) {
    const offset = firstDay + (d - 1);
    const weekIndex = Math.floor(offset / 7) + 1;
    if (weekIndex !== weeks.length + 1) {
      weeks.push(currentWeek);
      currentWeek = { label: `Week ${weekIndex}`, count: 0 };
    }
    currentWeek.count += 1;
  }
  weeks.push(currentWeek);

  const weekHeader = weeks
    .map((week, index) => `<th class="week-band week-${(index % 4) + 1}" colspan="${week.count}">${week.label}</th>`)
    .join("");

  const dayHeader = Array.from({ length: daysInMonth })
    .map((_, idx) => {
      const date = new Date(year, month, idx + 1);
      const isWeekend = [0, 6].includes(date.getDay());
      const weekIndex = Math.floor((firstDay + idx) / 7);
      const isWeekSep = (firstDay + idx) % 7 === 0;
      return `<th class="${isWeekend ? "is-weekend" : ""} week-${(weekIndex % 4) + 1} ${isWeekSep ? "week-sep" : ""}"><span>${idx + 1}</span><small>${daysShort[date.getDay()]}</small></th>`;
    })
    .join("");

  const weekBuckets = weeks.map(() => ({ completed: 0, total: 0, start: null, end: null }));
  for (let d = 1; d <= daysInMonth; d += 1) {
    const date = new Date(year, month, d);
    const weekIndex = Math.floor((firstDay + (d - 1)) / 7);
    const iso = toLocalISO(date);
    if (!weekBuckets[weekIndex].start) weekBuckets[weekIndex].start = new Date(date);
    weekBuckets[weekIndex].end = new Date(date);
    state.habits.forEach((habit) => {
      const record = peekDayRecord(iso, habit.id);
      if (record.enabled) weekBuckets[weekIndex].total += 1;
      if (record.enabled && record.done) weekBuckets[weekIndex].completed += 1;
    });
  }

  const weeklyTrendRow = `
    <tr class="weekly-trend-row">
      <th class="row-label">Weekly Trend</th>
      ${weeks
        .map((week, index) => {
          const bucket = weekBuckets[index];
          const percent = bucket.total === 0 ? 0 : Math.round((bucket.completed / bucket.total) * 100);
          const range = bucket.start && bucket.end
            ? `${bucket.start.toLocaleDateString(undefined, { month: "short", day: "numeric" })} - ${bucket.end.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
            : "No data";
          return `
            <td class="weekly-trend-cell week-${(index % 4) + 1}" colspan="${week.count}">
              <div class="weekly-ring" style="background: conic-gradient(#8db560 ${percent * 3.6}deg, #e6f0da ${percent * 3.6}deg);">
                <span>${percent}%</span>
              </div>
              <small>${range}</small>
            </td>
          `;
        })
        .join("")}
    </tr>
  `;

  const weeklySpacerRow = `
    <tr class="weekly-spacer">
      <th class="row-label"></th>
      <td colspan="${daysInMonth}"></td>
    </tr>
  `;

  const rows = state.habits
    .map((habit) => {
      const cells = Array.from({ length: daysInMonth })
        .map((_, idx) => {
          const date = new Date(year, month, idx + 1);
          const iso = toLocalISO(date);
          const record = peekDayRecord(iso, habit.id);
          if (record.enabled) totalEnabled += 1;
          if (record.enabled && record.done) totalDone += 1;
          const disabledAttr = record.enabled ? "" : "disabled";
          const doneClass = record.done ? "is-done" : "";
          const isWeekend = [0, 6].includes(date.getDay());
          const weekIndex = Math.floor((firstDay + idx) / 7);
          const isWeekSep = (firstDay + idx) % 7 === 0;
          return `
            <td class="${doneClass} ${isWeekend ? "is-weekend" : ""} week-${(weekIndex % 4) + 1} ${isWeekSep ? "week-sep" : ""}">
              <input type="checkbox" data-date="${iso}" data-id="${habit.id}" ${record.done ? "checked" : ""} ${disabledAttr} />
            </td>
          `;
        })
        .join("");
      return `
        <tr>
          <th class="row-label">${habit.name}</th>
          ${cells}
        </tr>
      `;
    })
    .join("");

  wrapper.innerHTML = `
    <table class="sheet-grid">
      <thead>
        <tr>
          <th class="corner" rowspan="2">Habits</th>
          ${weekHeader}
        </tr>
        <tr>
          ${dayHeader}
        </tr>
      </thead>
      <tbody>
        ${rows}
        ${weeklySpacerRow}
        ${weeklyTrendRow}
      </tbody>
    </table>
  `;

  const percent = totalEnabled === 0 ? 0 : Math.round((totalDone / totalEnabled) * 100);
  qs("#monthlySummary").innerHTML = `
    <div class="sheet-summary-table">
      <div class="sheet-summary-row">
        <span>Completed</span>
        <strong>${totalDone}</strong>
      </div>
      <div class="sheet-summary-row">
        <span>Not Completed</span>
        <strong>${Math.max(totalEnabled - totalDone, 0)}</strong>
      </div>
      <div class="sheet-summary-row">
        <span>% Completed</span>
        <strong>${percent}%</strong>
      </div>
    </div>
  `;

};

const renderStreaks = () => {
  const container = qs("#streakList");
  if (state.habits.length === 0) {
    container.innerHTML = "<p>No streaks yet.</p>";
    return;
  }
  container.innerHTML = state.habits
    .map((habit) => {
      const streak = computeStreak(habit.id);
      const enabledPerWeek = habit.enabledDays.filter(Boolean).length;
      return `
        <div class="list-item streak-item">
          <div class="streak-meta">
            <span>${habit.name}</span>
          </div>
          <div class="goal-meta">
            <p>${enabledPerWeek} days scheduled</p>
            <strong>${streak} day streak</strong>
          </div>
        </div>
      `;
    })
    .join("");
};

const getProfileStats = () => {
  const totalHabits = state.habits.length;
  const totalChecks = Object.values(state.checks).reduce((acc, day) => {
    return acc + Object.values(day).filter((item) => item.done).length;
  }, 0);
  const totalPossible = Object.values(state.checks).reduce((acc, day) => {
    return acc + Object.values(day).filter((item) => item.enabled).length;
  }, 0);
  const percent = totalPossible === 0 ? 0 : Math.round((totalChecks / totalPossible) * 100);
  return [
    { label: "Account Created", value: formatReadable(state.user.createdAt) },
    { label: "Total Habits", value: totalHabits },
    { label: "Habit Completion", value: `${percent}%` },
    { label: "Tracking Start", value: formatReadable(state.user.startDay) },
  ];
};

const updateConsistencyUI = () => {
  const score = computeConsistency();
  const today = new Date();
  const weekStart = new Date(today);
  const mondayOffset = (today.getDay() + 6) % 7;
  weekStart.setDate(today.getDate() - mondayOffset);

  let weekDone = 0;
  let weekTotal = 0;
  const daysMarkup = [];
  for (let i = 0; i < 7; i += 1) {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + i);
    const iso = toLocalISO(date);
    let dayDone = 0;
    let dayTotal = 0;
    state.habits.forEach((habit) => {
      const record = peekDayRecord(iso, habit.id);
      if (record.enabled) dayTotal += 1;
      if (record.enabled && record.done) dayDone += 1;
    });
    weekDone += dayDone;
    weekTotal += dayTotal;
    const isComplete = dayTotal > 0 && dayDone === dayTotal;
    const label = date.toLocaleDateString(undefined, { weekday: "short" });
    daysMarkup.push(`
      <div class="consistency-day ${isComplete ? "done" : ""}">
        <div class="consistency-dot">${isComplete ? "?" : ""}</div>
        <span>${label}</span>
      </div>
    `);
  }

  const streakDays = state.habits.reduce((max, habit) => Math.max(max, computeStreak(habit.id)), 0);
  qs("#streakDays").textContent = `${streakDays}`;
  qs("#consistencyDone").textContent = `${weekDone}`;
  qs("#consistencyTotal").textContent = `${weekTotal}`;
  qs("#consistencyFill").style.width = `${score}%`;
  qs("#consistencyScore").textContent = `${score}% this week`;
  qs("#consistencyWeek").innerHTML = daysMarkup.join("");
};

const updateGoals = () => {
  const list = qs("#goalList");
  if (state.goals.length === 0) {
    list.innerHTML = "<p>No goals set yet.</p>";
    return;
  }
  const today = new Date();
  list.innerHTML = state.goals
    .map((goal) => {
      const habit = state.habits.find((h) => h.id === goal.habitId);
      const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
      const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      const monthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
      if (goal.monthKey !== monthKey) {
        goal.monthKey = monthKey;
        goal.createdAt = getTodayISO();
      }
      let completed = 0;
      Object.entries(state.checks).forEach(([iso, entries]) => {
        const date = new Date(`${iso}T00:00:00`);
        if (date >= monthStart && date <= monthEnd) {
          if (entries[goal.habitId]?.done) completed += 1;
        }
      });
      const percent = goal.target === 0 ? 0 : Math.min(100, Math.round((completed / goal.target) * 100));
      const daysRemaining = Math.max(0, Math.ceil((monthEnd - today) / (1000 * 60 * 60 * 24)));
      return `
        <div class="list-item">
          <div>
            <strong>${habit ? habit.name : "Habit"}</strong>
            <p class="muted">Target ${goal.target} days</p>
            <div class="progress-bar"><div class="progress-fill" style="width:${percent}%"></div></div>
          </div>
          <div>
            <strong>${percent}%</strong>
            <p class="muted">${daysRemaining} days left</p>
          </div>
        </div>
      `;
    })
    .join("");
  saveUserData().catch(showSyncError);
};

const updateCharts = () => {
  if (!window.Chart) return;
  const today = new Date();
  const dailyLabels = [];
  const dailyData = [];
  const startISO = state.user?.startDay || state.user?.createdAt || getTodayISO();
  const startDate = new Date(`${startISO}T00:00:00`);
  let endDate = new Date(today);
  const checkDates = Object.keys(state.checks);
  if (checkDates.length > 0) {
    const maxIso = checkDates.reduce((max, iso) => (iso > max ? iso : max), checkDates[0]);
    const maxDate = new Date(`${maxIso}T00:00:00`);
    if (maxDate > endDate) endDate = maxDate;
  }
  if (Object.keys(state.checks).length === 0 && state.analytics.length > 0) {
    state.analytics
      .filter((row) => row.chartKey === "daily_progress")
      .forEach((row) => {
        dailyLabels.push(row.periodLabel);
        dailyData.push(row.percentage);
      });
  } else {
    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      const iso = toLocalISO(d);
      let total = 0;
      let done = 0;
      state.habits.forEach((habit) => {
        const record = peekDayRecord(iso, habit.id);
        if (record.enabled) total += 1;
        if (record.enabled && record.done) done += 1;
      });
      dailyLabels.push(formatShort(d));
      dailyData.push(total === 0 ? 0 : Math.round((done / total) * 100));
    }
  }

  const weeklyData = [];
  const weeklyLabels = [];
  if (Object.keys(state.checks).length === 0 && state.analytics.length > 0) {
    state.analytics
      .filter((row) => row.chartKey === "weekly_progress")
      .forEach((row) => {
        weeklyLabels.push(row.periodLabel);
        weeklyData.push(row.percentage);
      });
  } else {
    const weekBuckets = {};
    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      const iso = toLocalISO(d);
      const dayOfWeek = d.getDay(); // 0=Sun
      const weekStart = new Date(d);
      weekStart.setDate(d.getDate() - dayOfWeek);
      const weekKey = toLocalISO(weekStart);
      if (!weekBuckets[weekKey]) {
        weekBuckets[weekKey] = { completed: 0, total: 0 };
      }
      state.habits.forEach((habit) => {
        const record = peekDayRecord(iso, habit.id);
        if (record.enabled) weekBuckets[weekKey].total += 1;
        if (record.enabled && record.done) weekBuckets[weekKey].completed += 1;
      });
    }
    Object.keys(weekBuckets)
      .sort()
      .forEach((weekKey) => {
        const vals = weekBuckets[weekKey];
        const label = `Wk of ${new Date(`${weekKey}T00:00:00`).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        })}`;
        weeklyLabels.push(label);
        weeklyData.push(vals.total === 0 ? 0 : Math.round((vals.completed / vals.total) * 100));
      });
  }

  const monthTotal = getHabitsEnabledForDate(today).length * new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  let monthDone = 0;
  Object.entries(state.checks).forEach(([iso, entries]) => {
    const date = new Date(`${iso}T00:00:00`);
    if (date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear()) {
      monthDone += Object.values(entries).filter((entry) => entry.done).length;
    }
  });
  const monthPercent = monthTotal === 0 ? 0 : Math.round((monthDone / monthTotal) * 100);

  const css = getComputedStyle(document.body);
  const axisColor = css.getPropertyValue("--text-muted").trim() || "rgba(201, 216, 203, 0.58)";
  const gridColor = css.getPropertyValue("--line").trim() || "rgba(255, 255, 255, 0.08)";
  const textColor = css.getPropertyValue("--text").trim() || "#f3f7f2";
  const accent = css.getPropertyValue("--accent-soft").trim() || "#86efac";
  const trendAxis = "rgba(190, 214, 198, 0.72)";
  const trendGrid = "rgba(140, 167, 154, 0.20)";
  const trendZeroLine = "rgba(208, 226, 214, 0.55)";

  const makeBarGradient = (ctx, topColor, bottomColor) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 280);
    gradient.addColorStop(0, topColor);
    gradient.addColorStop(1, bottomColor);
    return gradient;
  };

  const makeLineGradient = (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 220);
    gradient.addColorStop(0, "rgba(134, 239, 172, 0.24)");
    gradient.addColorStop(1, "rgba(134, 239, 172, 0.02)");
    return gradient;
  };

  const shadowPlugin = {
    id: "shadow",
    beforeDatasetsDraw(chart) {
      const { ctx } = chart;
      ctx.save();
      ctx.shadowColor = "rgba(15, 23, 42, 0.22)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 6;
    },
    afterDatasetsDraw(chart) {
      chart.ctx.restore();
    },
  };

  const chartConfig = (type, el, data, labels, opts = {}) => {
    const canvas = qs(el);
    if (!canvas) return;
    if (state.charts[el]) state.charts[el].destroy();
    const isTrendBars = Boolean(opts.trendBars);
    const ctx = canvas.getContext("2d");
    let datasets = [];

    if (type === "bar") {
      if (isTrendBars) {
        const barGradient = makeBarGradient(ctx, "rgba(84, 246, 175, 0.95)", "rgba(22, 158, 109, 0.46)");
        const reflectionGradient = makeBarGradient(ctx, "rgba(73, 232, 163, 0.23)", "rgba(73, 232, 163, 0)");
        datasets = [
          {
            data: data.map((value) => -Math.round(value * 0.7)),
            backgroundColor: data.map(() => reflectionGradient),
            borderWidth: 0,
            grouped: false,
            order: 2,
            barPercentage: 0.58,
            categoryPercentage: 0.72,
          },
          {
            data,
            backgroundColor: data.map(() => barGradient),
            borderColor: "rgba(130, 255, 197, 0.85)",
            borderWidth: 1,
            borderRadius: 6,
            borderSkipped: false,
            grouped: false,
            order: 1,
            barPercentage: 0.58,
            categoryPercentage: 0.72,
          },
        ];
      } else {
        const weeklyPalette = [
          ["rgba(248, 113, 113, 0.9)", "rgba(248, 113, 113, 0.25)"],
          ["rgba(96, 165, 250, 0.9)", "rgba(96, 165, 250, 0.25)"],
          ["rgba(52, 211, 153, 0.9)", "rgba(52, 211, 153, 0.25)"],
          ["rgba(250, 204, 21, 0.9)", "rgba(250, 204, 21, 0.25)"],
        ];
        datasets = [
          {
            data,
            backgroundColor: data.map((_, idx) => makeBarGradient(ctx, weeklyPalette[idx % weeklyPalette.length][0], weeklyPalette[idx % weeklyPalette.length][1])),
            borderColor: data.map((_, idx) => weeklyPalette[idx % weeklyPalette.length][0]),
            borderWidth: 1,
            borderRadius: 8,
            borderSkipped: false,
          },
        ];
      }
    } else if (type === "doughnut") {
      datasets = [
        {
          data,
          backgroundColor: ["rgba(17, 24, 39, 0.85)", "rgba(17, 24, 39, 0.08)"],
          borderWidth: 1,
        },
      ];
    } else {
      datasets = [
        {
          data,
          borderColor: accent,
          backgroundColor: makeLineGradient(ctx),
          borderWidth: 2,
          tension: 0.4,
          fill: true,
          pointBackgroundColor: textColor,
          pointBorderColor: accent,
        }
      ];
    }

    state.charts[el] = new Chart(canvas, {
      type,
      data: {
        labels,
        datasets,
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: type === "doughnut"
          ? {}
          : isTrendBars
            ? {
                x: {
                  ticks: { color: trendAxis, maxRotation: 0, autoSkip: true, autoSkipPadding: 12 },
                  grid: { color: trendGrid, lineWidth: 0.8 },
                  border: { color: trendGrid },
                },
                y: {
                  min: -100,
                  max: 100,
                  ticks: {
                    color: trendAxis,
                    callback(value) {
                      return value < 0 ? "" : value;
                    },
                  },
                  grid: {
                    color(ctx2) {
                      return ctx2.tick.value === 0 ? trendZeroLine : trendGrid;
                    },
                    lineWidth(ctx2) {
                      return ctx2.tick.value === 0 ? 1.4 : 0.8;
                    },
                  },
                  border: { color: trendGrid },
                },
              }
            : {
                x: {
                  ticks: { color: axisColor },
                  grid: { color: gridColor },
                  border: { color: gridColor },
                },
                y: {
                  beginAtZero: true,
                  max: 100,
                  ticks: { color: axisColor },
                  grid: { color: gridColor },
                  border: { color: gridColor },
                },
              },
        elements: {
          bar: { borderSkipped: false, borderWidth: 1, borderRadius: 6 },
          line: { borderWidth: 2 },
          point: { radius: 4, hoverRadius: 6 },
        },
      },
      plugins: [shadowPlugin],
    });
  };

  const monthlyLabels = [];
  const monthlyData = [];
  if (Object.keys(state.checks).length === 0 && state.analytics.length > 0) {
    state.analytics
      .filter((row) => row.chartKey === "monthly_progress")
      .forEach((row) => {
        monthlyLabels.push(row.periodLabel);
        monthlyData.push(row.percentage);
      });
  } else {
    const monthBuckets = {};
    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (!monthBuckets[monthKey]) {
        monthBuckets[monthKey] = { completed: 0, total: 0, date: new Date(d.getFullYear(), d.getMonth(), 1) };
      }
      const iso = toLocalISO(d);
      state.habits.forEach((habit) => {
        const record = peekDayRecord(iso, habit.id);
        if (record.enabled) monthBuckets[monthKey].total += 1;
        if (record.enabled && record.done) monthBuckets[monthKey].completed += 1;
      });
    }
    Object.keys(monthBuckets)
      .sort()
      .forEach((monthKey) => {
        const bucket = monthBuckets[monthKey];
        monthlyLabels.push(bucket.date.toLocaleDateString(undefined, { month: "short", year: "numeric" }));
        monthlyData.push(bucket.total === 0 ? 0 : Math.round((bucket.completed / bucket.total) * 100));
      });
  }

  chartConfig("line", "#dailyLine", dailyData, dailyLabels);
  chartConfig("bar", "#weeklyBar", weeklyData, weeklyLabels);
  chartConfig("doughnut", "#monthlyDonut", [monthPercent, 100 - monthPercent], ["Completed", "Remaining"]);
  const trendDailyLabels = dailyLabels.slice(-12);
  const trendDailyData = dailyData.slice(-12);
  const trendWeeklyLabels = weeklyLabels.slice(-12);
  const trendWeeklyData = weeklyData.slice(-12);
  const trendMonthlyLabels = monthlyLabels.slice(-12);
  const trendMonthlyData = monthlyData.slice(-12);
  chartConfig("bar", "#monthlyTrend", trendMonthlyData, trendMonthlyLabels, { trendBars: true });
  chartConfig("bar", "#weeklyTrend", trendWeeklyData, trendWeeklyLabels, { trendBars: true });
  chartConfig("bar", "#dailyTrend", trendDailyData, trendDailyLabels, { trendBars: true });
};

const updateEverything = () => {
  updateHeader();
  updateDashboardHeaderVisibility();
  updateMotivation();
  renderHabits();
  renderMonthlyTracker();
  renderStreaks();
  updateConsistencyUI();
  updateStatsUI();
  updateGoals();
  updateCharts();
  setAnalyticsTrend(state.analyticsTrend);
};

const setAnalyticsTrend = (trend) => {
  state.analyticsTrend = trend;
  qsa(".trend-tab").forEach((btn) => btn.classList.toggle("active", btn.dataset.trend === trend));
  const map = {
    daily: "#dailyTrend",
    weekly: "#weeklyTrend",
    monthly: "#monthlyTrend",
  };
  Object.entries(map).forEach(([key, selector]) => {
    const el = qs(selector);
    if (el) {
      const shouldHide = key !== trend;
      el.classList.toggle("hidden", shouldHide);
    }
  });
  queueChartRefresh();
};

const updateDashboardHeaderVisibility = () => {
  const header = qs("#dashboardHeader");
  if (!header) return;
  header.classList.toggle("hidden", state.currentView !== "dashboard");
};

const queueChartRefresh = () => {
  requestAnimationFrame(() => {
    setTimeout(() => {
      updateCharts();
    }, 0);
  });
};

const renderWeeklyTrendCards = (containerSelector, baseDate = new Date()) => {
  const container = qs(containerSelector);
  if (!container) return;
  const today = new Date();
  const startISO = state.user?.startDay || state.user?.createdAt || getTodayISO();
  const startDate = new Date(`${startISO}T00:00:00`);
  const monthStart = new Date(baseDate.getFullYear(), baseDate.getMonth(), 1);
  const daysInMonth = new Date(baseDate.getFullYear(), baseDate.getMonth() + 1, 0).getDate();
  const firstDay = monthStart.getDay();
  const totalWeeks = Math.ceil((firstDay + daysInMonth) / 7);
  const buckets = Array.from({ length: totalWeeks }, () => ({ completed: 0, total: 0, start: null, end: null }));

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(baseDate.getFullYear(), baseDate.getMonth(), day);
    if (date < startDate) continue;
    const weekIndex = Math.floor((firstDay + (day - 1)) / 7);
    if (!buckets[weekIndex].start) buckets[weekIndex].start = new Date(date);
    buckets[weekIndex].end = new Date(date);
    const iso = toLocalISO(date);
    state.habits.forEach((habit) => {
      const record = peekDayRecord(iso, habit.id);
      if (record.enabled) buckets[weekIndex].total += 1;
      if (record.enabled && record.done) buckets[weekIndex].completed += 1;
    });
  }

  container.innerHTML = buckets
    .map((bucket, idx) => {
      const percent = bucket.total === 0 ? 0 : Math.round((bucket.completed / bucket.total) * 100);
      const label = `Week ${idx + 1}`;
      const range = bucket.start && bucket.end
        ? `${bucket.start.toLocaleDateString(undefined, { month: "short", day: "numeric" })} - ${bucket.end.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
        : "No data";
      return `
        <div class="weekly-card">
          <div class="weekly-card-header">${label}</div>
          <div class="weekly-card-body">
            <div class="weekly-ring" style="background: conic-gradient(#8db560 ${percent * 3.6}deg, #e6f0da ${percent * 3.6}deg);">
              <span>${percent}%</span>
            </div>
            <small>${range}</small>
          </div>
        </div>
      `;
    })
    .join("");
};

const handleLogin = async (event) => {
  event.preventDefault();
  const form = event.target;
  const name = form.name.value.trim();
  const password = form.password.value.trim();
  try {
    await apiFetch("login.php", { method: "POST", body: { name, password } });
    await loadUserData();
    startApp();
  } catch (err) {
    showAuthMessage(err.message);
  }
};

const handleRegister = async (event) => {
  event.preventDefault();
  const form = event.target;
  const name = form.name.value.trim();
  const password = form.password.value.trim();
  const gender = form.gender.value;
  const age = Number(form.age.value);
  const dob = form.dob.value;
  try {
    await apiFetch("register.php", { method: "POST", body: { name, password, gender, age, dob } });
    showAuthMessage("Registered successfully. Log in to continue.");
    form.reset();
    switchAuthTab("login");
  } catch (err) {
    showAuthMessage(err.message);
  }
};

const startApp = () => {
  if (!state.user) return;
  qs("#authScreen").classList.add("hidden");
  qs("#appShell").classList.remove("hidden");
  syncAuthVisibilityState();
  state.currentView = "dashboard";
  startLiveClock();
  updateProfileForm();
  updateEverything();
};

const logout = async () => {
  await apiFetch("logout.php", { method: "POST" }).catch(() => {});
  state.user = null;
  if (liveClockTimer) {
    clearInterval(liveClockTimer);
    liveClockTimer = null;
  }
  qs("#authScreen").classList.remove("hidden");
  qs("#appShell").classList.add("hidden");
  syncAuthVisibilityState();
};

const switchAuthTab = (tab) => {
  qsa(".tab-btn").forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tab));
  qs("#loginPanel").classList.toggle("hidden", tab !== "login");
  qs("#registerPanel").classList.toggle("hidden", tab !== "register");
};

const showAuthMessage = (text) => {
  qs("#authMessage").textContent = text;
};

const openHabitModal = (habit) => {
  state.editingHabitId = habit ? habit.id : null;
  qs("#habitModalTitle").textContent = habit ? "Edit Habit" : "Add Habit";
  qs("#habitForm").habitName.value = habit ? habit.name : "";
  const toggle = qs("#weekToggle");
  toggle.innerHTML = daysShort
    .map((day, idx) => {
      const active = habit ? habit.enabledDays[idx] : true;
      return `<button type="button" data-day="${idx}" class="${active ? "active" : ""}">${day}</button>`;
    })
    .join("");
  toggle.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => btn.classList.toggle("active"));
  });
  qs("#habitModal").classList.remove("hidden");
};

const closeHabitModal = () => {
  qs("#habitModal").classList.add("hidden");
  state.editingHabitId = null;
};

const openGoalModal = () => {
  const select = qs("#goalForm select[name=habitId]");
  select.innerHTML = state.habits.map((habit) => `<option value="${habit.id}">${habit.name}</option>`).join("");
  qs("#goalModal").classList.remove("hidden");
};

const closeGoalModal = () => {
  qs("#goalModal").classList.add("hidden");
};

const saveHabit = (event) => {
  event.preventDefault();
  const name = event.target.habitName.value.trim();
  const enabledDays = qsa("#weekToggle button").map((btn) => btn.classList.contains("active"));
  if (enabledDays.every((val) => !val)) {
    window.alert("Pick at least one day for this habit.");
    return;
  }
  if (state.editingHabitId) {
    const habit = state.habits.find((h) => h.id === state.editingHabitId);
    if (habit) {
      habit.name = name;
      habit.enabledDays = enabledDays;
    }
  } else {
    state.habits.push({ id: uuid(), name, enabledDays, createdAt: getTodayISO() });
  }
  ensureTrackingRecords();
  saveUserData().catch(showSyncError);
  closeHabitModal();
  updateEverything();
};

const saveGoal = (event) => {
  event.preventDefault();
  const habitId = event.target.habitId.value;
  const target = Number(event.target.target.value);
  const monthKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
  state.goals.push({ id: uuid(), habitId, target, monthKey, createdAt: getTodayISO() });
  saveUserData().catch(showSyncError);
  closeGoalModal();
  updateGoals();
};

const updateProfile = (event) => {
  event.preventDefault();
  state.user.name = event.target.name.value.trim();
  state.user.gender = event.target.gender.value;
  state.user.age = Number(event.target.age.value);
  state.user.dob = event.target.dob.value;
  saveUserData().catch(() => {});
  updateHeader();
  updateStatsUI();
};

const updateProfileForm = () => {
  const form = qs("#profileForm");
  form.name.value = state.user.name;
  form.gender.value = state.user.gender;
  form.age.value = state.user.age;
  form.dob.value = state.user.dob;
};

const handleAvatarUpload = (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    state.user.profileImage = reader.result;
    saveUserData().catch(showSyncError);
    updateHeader();
  };
  reader.readAsDataURL(file);
};

const handleHabitActions = (event) => {
  const row = event.target.closest(".habit-row");
  if (!row) return;
  const habitId = row.dataset.id;
  const action = event.target.dataset.action;
  if (!action) return;
  const todayISO = getTodayISO();
  if (action === "toggle") {
    const record = getDayRecord(todayISO, habitId);
    setDayRecord(todayISO, habitId, { enabled: !record.enabled });
  }
  if (action === "edit") {
    const habit = state.habits.find((h) => h.id === habitId);
    if (habit) openHabitModal(habit);
  }
  if (action === "delete") {
    state.habits = state.habits.filter((h) => h.id !== habitId);
    Object.values(state.checks).forEach((day) => delete day[habitId]);
  }
  saveUserData().catch(showSyncError);
  updateEverything();
};

const handleDailyCheck = async (event) => {
  if (event.target.type !== "checkbox") return;
  const row = event.target.closest(".habit-row");
  if (!row) return;
  const habitId = row.dataset.id;
  const todayISO = getTodayISO();
  setDayRecord(todayISO, habitId, { done: event.target.checked, enabled: true });
  updateEverything();
  try {
    await saveUserData();
  } catch (err) {
    showSyncError(err);
  }
};

const handleMonthlyCheck = async (event) => {
  if (event.target.type !== "checkbox") return;
  const habitId = event.target.dataset.id;
  const iso = event.target.dataset.date;
  setDayRecord(iso, habitId, { done: event.target.checked, enabled: true });
  updateEverything();
  try {
    await saveUserData();
  } catch (err) {
    showSyncError(err);
  }
};

const setBottomNavExpanded = (expanded) => {
  const bottomNav = qs("#bottomNav");
  const moreBtn = qs("#bottomMoreBtn");
  const extraLinks = qs("#bottomExtraLinks");
  if (!bottomNav || !moreBtn || !extraLinks) return;
  if (bottomNavHideTimer) {
    clearTimeout(bottomNavHideTimer);
    bottomNavHideTimer = null;
  }
  if (expanded) {
    extraLinks.hidden = false;
    extraLinks.setAttribute("aria-hidden", "false");
    requestAnimationFrame(() => bottomNav.classList.add("expanded"));
  } else {
    bottomNav.classList.remove("expanded");
    extraLinks.setAttribute("aria-hidden", "true");
    bottomNavHideTimer = setTimeout(() => {
      if (!bottomNav.classList.contains("expanded")) {
        extraLinks.hidden = true;
      }
    }, 320);
  }
  moreBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
};

const toggleBottomNavExpanded = () => {
  const bottomNav = qs("#bottomNav");
  if (!bottomNav) return;
  setBottomNavExpanded(!bottomNav.classList.contains("expanded"));
};

const handleNavigation = (event) => {
  const trigger = event.target.closest("[data-view]");
  if (!trigger) return;
  const view = trigger.dataset.view;
  if (!view) return;
  state.currentView = view;
  qsa(".nav-link").forEach((btn) => btn.classList.toggle("active", btn.dataset.view === view));
  qsa(".view").forEach((section) => section.classList.toggle("hidden", section.id !== `view-${view}`));
  updateDashboardHeaderVisibility();
  if (view === "analytics") {
    setAnalyticsTrend(state.analyticsTrend);
    queueChartRefresh();
  }
  if (trigger.closest("#bottomNav")) {
    setBottomNavExpanded(false);
  }
};

const toggleTheme = () => {
  document.body.classList.toggle("theme-light");
  document.body.classList.toggle("theme-dark");
  const theme = document.body.classList.contains("theme-light") ? "light" : "dark";
  localStorage.setItem("rp_theme", theme);
  applyDashboardImages();
  updateCharts();
};

const exportCsv = () => {
  const rows = [["date", "habit", "done"]];
  Object.entries(state.checks).forEach(([iso, entries]) => {
    Object.entries(entries).forEach(([habitId, entry]) => {
      const habit = state.habits.find((h) => h.id === habitId);
      if (habit) rows.push([iso, habit.name, entry.done ? "yes" : "no"]);
    });
  });
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "routine-data.csv";
  link.click();
};

const exportPdf = () => {
  window.print();
};

const attachListeners = () => {
  qsa(".tab-btn").forEach((btn) => btn.addEventListener("click", () => switchAuthTab(btn.dataset.tab)));
  qs("#loginForm").addEventListener("submit", handleLogin);
  qs("#registerForm").addEventListener("submit", handleRegister);
  qs("#logoutBtn").addEventListener("click", logout);
  const logoutBtnSettings = qs("#logoutBtnSettings");
  if (logoutBtnSettings) logoutBtnSettings.addEventListener("click", logout);
  qs("#addHabitBtn").addEventListener("click", () => openHabitModal());
  qs("#closeHabitModal").addEventListener("click", closeHabitModal);
  qs("#habitForm").addEventListener("submit", saveHabit);
  qs("#dailyHabitList").addEventListener("click", handleHabitActions);
  qs("#dailyHabitList").addEventListener("change", handleDailyCheck);
  qs("#monthlyTable").addEventListener("change", handleMonthlyCheck);
  qsa(".nav, .bottom-nav, .topbar").forEach((navEl) => navEl.addEventListener("click", handleNavigation));
  const bottomMoreBtn = qs("#bottomMoreBtn");
  if (bottomMoreBtn) {
    bottomMoreBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleBottomNavExpanded();
    });
  }
  document.addEventListener("click", (event) => {
    const bottomNav = qs("#bottomNav");
    if (!bottomNav || !bottomNav.classList.contains("expanded")) return;
    if (!event.target.closest("#bottomNav")) {
      setBottomNavExpanded(false);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      setBottomNavExpanded(false);
    }
  });
  qs("#profileForm").addEventListener("submit", updateProfile);
  qs("#avatarInput").addEventListener("change", handleAvatarUpload);
  qs("#addGoalBtn").addEventListener("click", openGoalModal);
  qs("#closeGoalModal").addEventListener("click", closeGoalModal);
  qs("#goalForm").addEventListener("submit", saveGoal);
  const changeBannerBtn = qs("#changeBannerBtn");
  const bannerImageInput = qs("#bannerImageInput");
  if (changeBannerBtn && bannerImageInput) {
    changeBannerBtn.addEventListener("click", () => bannerImageInput.click());
    bannerImageInput.addEventListener("change", handleDashboardImageUpload);
  }
  const analyticsTabs = qs("#analyticsTrendTabs");
  if (analyticsTabs) {
    analyticsTabs.addEventListener("click", (event) => {
      const btn = event.target.closest(".trend-tab");
      if (!btn) return;
      setAnalyticsTrend(btn.dataset.trend);
      updateCharts();
    });
  }
  qs("#toggleThemeBtn").addEventListener("click", toggleTheme);
  qs("#exportCsvBtn").addEventListener("click", exportCsv);
  qs("#exportPdfBtn").addEventListener("click", exportPdf);
  qs("#monthPrevBtn").addEventListener("click", () => {
    state.monthOffset -= 1;
    renderMonthlyTracker();
  });
  qs("#monthNextBtn").addEventListener("click", () => {
    state.monthOffset += 1;
    renderMonthlyTracker();
  });
};

const bootstrap = async () => {
  attachListeners();
  setBottomNavExpanded(false);
  syncAuthVisibilityState();
  const theme = localStorage.getItem("rp_theme");
  if (theme === "light") {
    document.body.classList.add("theme-light");
    document.body.classList.remove("theme-dark");
  }
  try {
    await loadUserData();
    ensureTrackingRecords();
    if (state.habits.length > 0 || Object.keys(state.checks).length > 0) {
      saveUserData().catch(showSyncError);
    }
    applyDashboardImages();
    startApp();
  } catch (err) {
    qs("#authScreen").classList.remove("hidden");
    qs("#appShell").classList.add("hidden");
    syncAuthVisibilityState();
  }
};

window.addEventListener("DOMContentLoaded", bootstrap);
window.addEventListener("focus", updateLiveClock);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    updateLiveClock();
  }
});



