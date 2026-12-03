const state = {
  totalHours: 8,
  reminder: {
    enabled: false,
    time: "17:00",
    rule: "workdays",
  },
};

const OWNER_STORAGE_KEY = "yunxiao.ownerUserId";

const elements = {
  form: document.getElementById("worklogHoursForm"),
  hours: document.getElementById("worklogHours"),
  hint: document.getElementById("worklogHoursHint"),
  reminderEnabled: document.getElementById("worklogReminderEnabled"),
  reminderTime: document.getElementById("worklogReminderTime"),
  reminderRule: document.getElementById("worklogReminderRule"),
  reminderHint: document.getElementById("worklogReminderHint"),
  result: document.getElementById("worklogHoursResult"),
  sideDock: document.getElementById("sideDock"),
};

init();

function init() {
  elements.form?.addEventListener("submit", saveWorklogHours);
  elements.hours?.addEventListener("input", syncHintFromInput);
  elements.reminderEnabled?.addEventListener("change", syncReminderHintFromInput);
  elements.reminderTime?.addEventListener("input", syncReminderHintFromInput);
  elements.reminderRule?.addEventListener("change", syncReminderHintFromInput);
  document.querySelectorAll("[data-hour-value]").forEach((button) => {
    button.addEventListener("click", () => {
      elements.hours.value = button.dataset.hourValue || "8";
      syncHintFromInput();
    });
  });

  revealSideDockIfLoggedIn();
  loadWorklogHours();
}

async function revealSideDockIfLoggedIn() {
  try {
    const ownerUserId = loadOwnerUserId() || "local-user";
    const data = await requestJson(`/api/user-binding?ownerUserId=${encodeURIComponent(ownerUserId)}`);
    elements.sideDock?.classList.toggle("is-hidden", !data.hasBinding);
  } catch {
    elements.sideDock?.classList.add("is-hidden");
  }
}

async function loadWorklogHours() {
  setResult("", "");

  try {
    const data = await requestJson("/api/worklog-hours");
    state.totalHours = Number(data.totalHours || 8);
    state.reminder = normalizeReminder(data.reminder);
    elements.hours.value = String(state.totalHours);
    renderReminderForm();
    renderHint();
  } catch (error) {
    setResult("error", `工时读取失败：${error.message}`);
    renderReminderForm();
    renderHint();
  }
}

async function saveWorklogHours(event) {
  event.preventDefault();
  setResult("", "");

  const totalHours = Number(elements.hours.value || 0);
  if (!Number.isFinite(totalHours) || totalHours <= 0 || totalHours > 24) {
    setResult("error", "工时时长必须在 0 到 24 小时之间。");
    return;
  }

  setResult("pending", "正在保存工时时长...");
  syncReminderHintFromInput();

  try {
    const data = await requestJson("/api/worklog-hours", {
      method: "POST",
      body: JSON.stringify({
        totalHours,
        reminderEnabled: state.reminder.enabled,
        reminderTime: state.reminder.time,
        reminderRule: state.reminder.rule,
      }),
    });
    state.totalHours = Number(data.totalHours || totalHours);
    state.reminder = normalizeReminder(data.reminder);
    elements.hours.value = String(state.totalHours);
    renderReminderForm();
    renderHint();
    setResult(
      "success",
      `已保存：今日按 ${formatHours(state.totalHours)} 小时分配，明天自动恢复 8 小时。${formatReminderResult()}`,
    );
  } catch (error) {
    setResult("error", error.message);
  }
}

function syncHintFromInput() {
  const totalHours = Number(elements.hours.value || 0);
  if (Number.isFinite(totalHours) && totalHours > 0) {
    state.totalHours = totalHours;
  }
  renderHint();
}

function renderHint() {
  elements.hint.textContent = `今日生效工时：${formatHours(state.totalHours || 8)} 小时`;
}

function renderReminderForm() {
  if (elements.reminderEnabled) {
    elements.reminderEnabled.checked = Boolean(state.reminder.enabled);
  }
  if (elements.reminderTime) {
    elements.reminderTime.value = state.reminder.time || "17:00";
  }
  if (elements.reminderRule) {
    elements.reminderRule.value = state.reminder.rule || "workdays";
  }
  renderReminderHint();
}

function syncReminderHintFromInput() {
  state.reminder = {
    enabled: Boolean(elements.reminderEnabled?.checked),
    time: normalizeReminderTime(elements.reminderTime?.value),
    rule: elements.reminderRule?.value === "everyday" ? "everyday" : "workdays",
  };
  renderReminderHint();
}

function renderReminderHint() {
  if (!elements.reminderHint) {
    return;
  }

  if (!state.reminder.enabled) {
    elements.reminderHint.textContent = "当前未启用工时提醒。";
    return;
  }

  elements.reminderHint.textContent = `已启用：${formatReminderRule(state.reminder.rule)} ${state.reminder.time} 先尝试企业微信推送，再打开 2 分钟工时窗口。`;
}

function normalizeReminder(input) {
  return {
    enabled: Boolean(input?.enabled),
    time: normalizeReminderTime(input?.time),
    rule: input?.rule === "everyday" ? "everyday" : "workdays",
  };
}

function normalizeReminderTime(value) {
  const text = String(value || "").trim();
  return /^\d{2}:\d{2}$/.test(text) ? text : "17:00";
}

function formatReminderRule(rule) {
  return rule === "everyday" ? "每天" : "仅工作日";
}

function formatReminderResult() {
  if (!state.reminder.enabled) {
    return " 当前未启用提醒。";
  }

  return ` ${formatReminderRule(state.reminder.rule)} ${state.reminder.time} 会先尝试企业微信推送，再打开 2 分钟工时窗口。`;
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await response.json();
  if (!response.ok || !data.ok) {
    throw new Error(data.error || "请求失败");
  }

  return data;
}

function loadOwnerUserId() {
  try {
    return String(window.localStorage.getItem(OWNER_STORAGE_KEY) || "").trim();
  } catch {
    return "";
  }
}

function formatHours(value) {
  const numberValue = Number(value || 0);
  return Number.isInteger(numberValue) ? String(numberValue) : String(numberValue.toFixed(1)).replace(/\.0$/, "");
}

function setResult(type, message) {
  elements.result.className = type ? `result ${type}` : "result";
  elements.result.textContent = message || "";
}
