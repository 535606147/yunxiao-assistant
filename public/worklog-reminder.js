const state = {
  worklogDate: "",
  totalHours: 8,
  items: [],
  submitted: false,
  expired: false,
};

const OWNER_STORAGE_KEY = "yunxiao.ownerUserId";
export const POPUP_LIFETIME_MS = 2 * 60 * 1000;
const POPUP_EDGE_GAP = 12;

const elements = typeof document === "undefined" ? {} : {
  averageButton: document.getElementById("averageWorklogBtn"),
  countdown: document.getElementById("popupCountdown"),
  remaining: document.getElementById("remainingHours"),
  result: document.getElementById("worklogReminderResult"),
  submitButton: document.getElementById("submitWorklogBtn"),
  tasks: document.getElementById("worklogReminderTasks"),
};

if (typeof document !== "undefined") {
  init();
}

export function distributeEvenHours(totalHours, count) {
  const totalCents = Math.round(Number(totalHours || 0) * 100);
  const itemCount = Number(count || 0);
  if (totalCents <= 0 || !Number.isInteger(itemCount) || itemCount <= 0) {
    return [];
  }

  const baseCents = Math.floor(totalCents / itemCount);
  let allocatedCents = 0;
  return Array.from({ length: itemCount }, (_, index) => {
    const cents = index === itemCount - 1 ? totalCents - allocatedCents : baseCents;
    allocatedCents += cents;
    return cents / 100;
  });
}

export function calculatePopupBounds(screenInfo = {}) {
  const availLeft = Number(screenInfo.availLeft || 0);
  const availTop = Number(screenInfo.availTop || 0);
  const availWidth = Number(screenInfo.availWidth || 0);
  const availHeight = Number(screenInfo.availHeight || 0);
  const width = Math.max(480, Math.round(availWidth * 0.26));
  const height = Math.max(440, Math.round(availHeight * 0.4));
  return {
    width,
    height,
    left: Math.max(availLeft, availLeft + availWidth - width - POPUP_EDGE_GAP),
    top: Math.max(availTop, availTop + availHeight - height - POPUP_EDGE_GAP),
  };
}

function init() {
  positionPopupWindow();
  elements.averageButton?.addEventListener("click", distributeCurrentTasksEvenly);
  elements.submitButton?.addEventListener("click", submitWorklog);
  startPopupCountdown();
  loadDraft();
}

function positionPopupWindow() {
  const bounds = calculatePopupBounds(window.screen);
  try {
    window.resizeTo(bounds.width, bounds.height);
    window.moveTo(bounds.left, bounds.top);
  } catch {
    // Edge 可能按系统策略忽略窗口位置，启动参数仍会保持紧凑尺寸。
  }
}

function startPopupCountdown() {
  const expiresAt = Date.now() + POPUP_LIFETIME_MS;
  const timer = window.setInterval(() => {
    const seconds = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
    elements.countdown.textContent = seconds > 0
      ? `此窗口将在 ${seconds} 秒后自动关闭`
      : "提醒已结束，正在关闭窗口...";
    if (seconds > 0) {
      return;
    }

    window.clearInterval(timer);
    expirePopup();
  }, 1000);
}

function expirePopup() {
  state.expired = true;
  elements.averageButton.disabled = true;
  elements.submitButton.disabled = true;
  elements.tasks.querySelectorAll("input").forEach((input) => {
    input.disabled = true;
  });
  window.close();
  window.setTimeout(() => {
    if (!window.closed) {
      elements.countdown.textContent = "提醒已保留 2 分钟，请关闭此窗口。";
      if (!state.submitted) {
        setResult("pending", "当前提醒已结束，不能继续提交。请等待下次提醒或从工时页面进入。");
      }
    }
  }, 100);
}

async function loadDraft() {
  setResult("", "");
  try {
    const queryDate = new URL(window.location.href).searchParams.get("date") || "";
    const query = queryDate ? `?date=${encodeURIComponent(queryDate)}` : "";
    const data = await requestJson(`/api/worklog-reminder-draft${query}`);
    state.worklogDate = data.worklogDate;
    state.totalHours = Number(data.totalHours || 8);
    state.items = Array.isArray(data.items) ? data.items : [];
    renderTasks();
    updateRemainingHours();
  } catch (error) {
    elements.tasks.innerHTML = `<div class="worklog-reminder-empty">${escapeHtml(error.message)}</div>`;
    setResult("error", error.message);
  }
}

function renderTasks() {
  if (state.items.length === 0) {
    elements.tasks.innerHTML = '<div class="worklog-reminder-empty">今天没有需要填报工时的任务。</div>';
    elements.averageButton.disabled = true;
    elements.submitButton.disabled = true;
    return;
  }

  elements.tasks.innerHTML = state.items
    .map(
      (item, index) => `
        <label class="worklog-reminder-task">
          <span class="worklog-reminder-task-title">${escapeHtml(item.title || `任务 ${index + 1}`)}</span>
          <span class="worklog-reminder-hours-field">
            <input
              type="number"
              min="0"
              max="24"
              step="0.01"
              inputmode="decimal"
              data-worklog-hours
              data-index="${index}"
              aria-label="${escapeHtml(item.title || `任务 ${index + 1}`)}工时"
            />
            <span>小时</span>
          </span>
        </label>
      `,
    )
    .join("");

  elements.tasks.querySelectorAll("[data-worklog-hours]").forEach((input) => {
    input.addEventListener("input", updateRemainingHours);
    input.disabled = state.expired;
  });
  elements.averageButton.disabled = state.expired;
  elements.submitButton.disabled = state.expired;
}

function distributeCurrentTasksEvenly() {
  const hours = distributeEvenHours(state.totalHours, state.items.length);
  elements.tasks.querySelectorAll("[data-worklog-hours]").forEach((input, index) => {
    input.value = formatInputHours(hours[index]);
  });
  updateRemainingHours();
}

function updateRemainingHours() {
  const remaining = roundToTwo(state.totalHours - readHours().reduce((sum, hours) => sum + hours, 0));
  elements.remaining.classList.toggle("is-over", remaining < 0);
  elements.remaining.textContent = remaining < 0
    ? `工时已超出 ${formatHours(Math.abs(remaining))} 小时`
    : `一共工时剩余 ${formatHours(remaining)} 小时`;
  if (!state.submitted && !state.expired) {
    elements.submitButton.disabled = state.items.length === 0 || Math.abs(remaining) > 0.001;
  }
}

async function submitWorklog() {
  if (state.expired) {
    return;
  }

  const hours = readHours();
  const items = state.items
    .map((item, index) => ({ id: item.id, title: item.title, hours: hours[index] }))
    .filter((item) => item.hours > 0);

  if (items.length === 0) {
    setResult("error", "请先填写工时，或点击“平均分”。");
    return;
  }

  elements.submitButton.disabled = true;
  elements.averageButton.disabled = true;
  setResult("pending", "正在提交今日工时...");
  try {
    const data = await requestJson("/api/worklog-reminder-submit", {
      method: "POST",
      body: JSON.stringify({ worklogDate: state.worklogDate, items }),
    });
    state.submitted = true;
    elements.tasks.querySelectorAll("input").forEach((input) => {
      input.disabled = true;
    });
    setResult("success", `已提交 ${data.count} 条任务，共 ${formatHours(data.totalHours)} 小时。`);
    elements.countdown.textContent = "工时提交成功，正在关闭窗口...";
    window.close();
    window.setTimeout(() => {
      if (!window.closed) {
        elements.countdown.textContent = "工时已提交，请关闭此窗口。";
      }
    }, 100);
  } catch (error) {
    elements.submitButton.disabled = state.expired;
    elements.averageButton.disabled = state.expired;
    setResult("error", error.message);
  }
}

function readHours() {
  return Array.from(elements.tasks.querySelectorAll("[data-worklog-hours]"))
    .map((input) => Math.max(0, Number(input.value || 0)));
}

async function requestJson(url, options = {}) {
  const ownerUserId = loadOwnerUserId() || "local-user";
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "x-owner-user-id": ownerUserId,
      ...(options.headers || {}),
    },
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

function formatInputHours(value) {
  return Number(value || 0).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function formatHours(value) {
  return roundToTwo(value).toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}

function roundToTwo(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function setResult(type, message) {
  elements.result.className = type ? `result ${type}` : "result";
  elements.result.textContent = message || "";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
