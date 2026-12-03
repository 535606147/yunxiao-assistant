const OWNER_STORAGE_KEY = "yunxiao.ownerUserId";

const state = {
  days: [],
  selectedDate: "",
  draft: null,
};

const elements = {
  averageButton: document.getElementById("averageSelectedTasksBtn"),
  completeDays: document.getElementById("worklogCompleteDays"),
  dayActions: document.getElementById("worklogDayActions"),
  dayGrid: document.getElementById("worklogDayGrid"),
  dayPanel: document.getElementById("worklogDayPanel"),
  dayResult: document.getElementById("worklogDayResult"),
  dayStatusActions: document.getElementById("worklogDayStatusActions"),
  entryActions: document.getElementById("worklogDayEntryActions"),
  existingRecords: document.getElementById("selectedDayExistingRecords"),
  historyRange: document.getElementById("worklogHistoryRange"),
  historyResult: document.getElementById("worklogHistoryResult"),
  loadTasksButton: document.getElementById("loadWorklogTasksBtn"),
  missingDays: document.getElementById("worklogMissingDays"),
  refreshButton: document.getElementById("refreshWorklogHistoryBtn"),
  remaining: document.getElementById("selectedDayRemaining"),
  selectedDate: document.getElementById("selectedWorklogDate"),
  selectedHint: document.getElementById("selectedWorklogHint"),
  sideDock: document.getElementById("sideDock"),
  submitButton: document.getElementById("submitSelectedDayBtn"),
  taskPicker: document.getElementById("selectedDayTaskPicker"),
  totalHours: document.getElementById("worklogTotalHours"),
};

elements.refreshButton.addEventListener("click", loadHistory);
elements.dayGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-worklog-date]");
  if (button) selectDay(button.dataset.worklogDate);
});
elements.averageButton.addEventListener("click", averageSelectedTasks);
elements.loadTasksButton.addEventListener("click", loadDayDraft);
elements.submitButton.addEventListener("click", submitSelectedDay);
elements.taskPicker.addEventListener("change", handleTaskSelectionChange);
elements.taskPicker.addEventListener("input", updateRemaining);
elements.dayStatusActions.addEventListener("click", (event) => {
  const button = event.target.closest("[data-day-status]");
  if (button) markDayStatus(button.dataset.dayStatus);
});

loadHistory();

async function loadHistory() {
  elements.refreshButton.disabled = true;
  setResult(elements.historyResult, "pending", "正在读取云效工时记录...");
  try {
    const data = await requestJson("/api/worklog-history?days=30");
    state.days = Array.isArray(data.days) ? data.days : [];
    renderHistory(data);
    elements.sideDock.classList.remove("is-hidden");
    setResult(elements.historyResult, data.warning ? "pending" : "", data.warning || "");
  } catch (error) {
    elements.dayGrid.innerHTML = `<div class="worklog-history-empty">${escapeHtml(error.message)}</div>`;
    setResult(elements.historyResult, "error", error.message);
  } finally {
    elements.refreshButton.disabled = false;
  }
}

function renderHistory(data) {
  const completeDays = state.days.filter((day) => day.status === "complete").length;
  const missingDays = state.days.filter((day) => ["missing", "workday"].includes(day.status)).length;
  const totalHours = roundToTwo(state.days.reduce((sum, day) => sum + Number(day.hours || 0), 0));
  elements.historyRange.textContent = `${formatDate(data.range?.from)} 至 ${formatDate(data.range?.to)}`;
  elements.totalHours.textContent = `${formatHours(totalHours)} 小时`;
  elements.completeDays.textContent = `${completeDays} 天`;
  elements.missingDays.textContent = `${missingDays} 天`;
  elements.dayGrid.innerHTML = state.days.map((day) => {
    const fill = day.expectedHours > 0 ? Math.min(100, (day.hours / day.expectedHours) * 100) : day.hours > 0 ? 100 : 0;
    return `
      <button
        type="button"
        class="worklog-day-card is-${day.status}${day.date === state.selectedDate ? " is-selected" : ""}"
        data-worklog-date="${escapeHtml(day.date)}"
        aria-label="${escapeHtml(`${formatDate(day.date)}，${statusLabel(day.status)}，${formatHours(day.hours)} 小时`)}"
      >
        <span class="worklog-day-week">${escapeHtml(formatWeekday(day.date))}</span>
        <strong>${escapeHtml(day.date.slice(5))}</strong>
        <span class="worklog-day-bar"><i style="height:${fill}%"></i></span>
        <span class="worklog-day-hours">${formatHours(day.hours)}h</span>
        <span class="worklog-day-status">${statusLabel(day.status)}</span>
      </button>
    `;
  }).join("");
}

function selectDay(date) {
  const day = state.days.find((item) => item.date === date);
  if (!day) return;
  state.selectedDate = date;
  state.draft = null;
  renderHistory({ range: { from: state.days[0]?.date, to: state.days.at(-1)?.date } });
  elements.dayPanel.classList.remove("is-hidden");
  elements.selectedDate.textContent = formatLongDate(date);
  elements.existingRecords.innerHTML = "";
  elements.taskPicker.innerHTML = "";
  elements.dayActions.classList.add("is-hidden");
  elements.dayStatusActions.classList.add("is-hidden");
  elements.entryActions.classList.add("is-hidden");
  elements.loadTasksButton.disabled = false;
  elements.loadTasksButton.textContent = "添加工时";
  setResult(elements.dayResult, "", "");

  if (["leave", "holiday"].includes(day.status)) {
    elements.selectedHint.textContent = day.status === "leave"
      ? "这一天已标记为请假，不再计入漏填。"
      : "这一天已标记为节假日，不再计入漏填。";
    renderDayStatusActions(day.status);
    scrollDayPanelIntoView();
    return;
  }

  if (day.hours > 0) {
    elements.selectedHint.textContent = `已登记 ${formatHours(day.hours)} 小时；已有记录请到云效修改，软件不会重复覆盖。`;
    elements.existingRecords.innerHTML = day.items.length > 0
      ? day.items.map((item) => `
          <div class="worklog-existing-item">
            <span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.project || "")}</small></span>
            <strong>${formatHours(item.hours)} 小时</strong>
          </div>
        `).join("")
      : '<div class="worklog-history-empty">这一天已有工时，但没有可展示的任务明细。</div>';
    scrollDayPanelIntoView();
    return;
  }

  renderDayStatusActions(day.status);
  elements.entryActions.classList.remove("is-hidden");
  elements.selectedHint.textContent = day.status === "rest"
    ? "这一天当前是休息日；如有补班或加班，可改为工作日，或直接添加工时。"
    : day.status === "workday"
      ? "这一天已改为工作日；点击添加工时后才会加载当天任务。"
      : "点击添加工时后，才会加载计划日期覆盖当天、且我是负责人或参与者的任务。";
  scrollDayPanelIntoView();
}

async function loadDayDraft() {
  const date = state.selectedDate;
  if (!date) return;
  elements.loadTasksButton.disabled = true;
  elements.loadTasksButton.textContent = "正在加载...";
  elements.selectedHint.textContent = "正在查找当天我是负责人或参与者、且计划日期覆盖当天的任务...";
  elements.taskPicker.innerHTML = '<div class="worklog-history-empty">正在加载任务...</div>';
  setResult(elements.dayResult, "", "");
  try {
    const data = await requestJson(`/api/worklog-day-draft?date=${encodeURIComponent(date)}`);
    const latestDay = state.days.find((item) => item.date === date);
    if (state.selectedDate !== date || ["leave", "holiday"].includes(latestDay?.status)) return;
    state.draft = data;
    elements.entryActions.classList.add("is-hidden");
    renderTaskPicker();
  } catch (error) {
    elements.taskPicker.innerHTML = "";
    setResult(elements.dayResult, "error", error.message);
  } finally {
    elements.loadTasksButton.disabled = false;
    elements.loadTasksButton.textContent = "添加工时";
  }
}

function renderDayStatusActions(currentStatus) {
  const manualStatus = ["leave", "holiday", "workday"].includes(currentStatus);
  elements.dayStatusActions.classList.remove("is-hidden");
  elements.dayStatusActions.querySelectorAll("[data-day-status]").forEach((button) => {
    const nextStatus = button.dataset.dayStatus;
    const visible = nextStatus === ""
      ? manualStatus
      : nextStatus === "workday"
        ? currentStatus === "rest"
        : !manualStatus;
    button.classList.toggle("is-hidden", !visible);
  });
}

async function markDayStatus(status) {
  const label = status === "leave" ? "请假" : status === "holiday" ? "节假日" : status === "workday" ? "工作日" : "";
  elements.dayStatusActions.querySelectorAll("button").forEach((button) => {
    button.disabled = true;
  });
  setResult(elements.dayResult, "pending", label ? `正在标记为${label}...` : "正在取消标记...");
  try {
    await requestJson("/api/worklog-day-status", {
      method: "POST",
      body: JSON.stringify({ worklogDate: state.selectedDate, status }),
    });
    await loadHistory();
    await selectDay(state.selectedDate);
    setResult(elements.dayResult, "success", label ? `已标记为${label}。` : "已取消日期标记。");
  } catch (error) {
    setResult(elements.dayResult, "error", error.message);
  } finally {
    elements.dayStatusActions.querySelectorAll("button").forEach((button) => {
      button.disabled = false;
    });
  }
}

function renderTaskPicker() {
  const items = state.draft?.items || [];
  elements.selectedHint.textContent = items.length > 0
    ? `请选择当天实际参与的任务，合计需为 ${formatHours(state.draft.totalHours)} 小时。`
    : "没有找到计划日期覆盖当天、且我是负责人或参与者的任务。";
  elements.taskPicker.innerHTML = items.length > 0
    ? items.map((item, index) => `
        <label class="worklog-day-task">
          <input type="checkbox" data-task-select data-index="${index}" />
          <span class="worklog-day-task-copy">
            <strong>${escapeHtml(item.title || `任务 ${index + 1}`)}</strong>
            <small>${escapeHtml(item.project || item.serialNumber || "")}</small>
          </span>
          <span class="worklog-day-hours-input">
            <input type="number" min="0" max="24" step="0.01" data-task-hours data-index="${index}" disabled />
            <span>小时</span>
          </span>
        </label>
      `).join("")
    : "";
  elements.dayActions.classList.toggle("is-hidden", items.length === 0);
  updateRemaining();
}

function handleTaskSelectionChange(event) {
  if (!event.target.matches("[data-task-select]")) return;
  const input = elements.taskPicker.querySelector(`[data-task-hours][data-index="${event.target.dataset.index}"]`);
  input.disabled = !event.target.checked;
  if (!event.target.checked) input.value = "";
  updateRemaining();
}

function averageSelectedTasks() {
  const selected = selectedTaskRows();
  if (selected.length === 0) {
    setResult(elements.dayResult, "error", "请先选择至少一条任务。");
    return;
  }
  const hours = distributeEvenHours(state.draft.totalHours, selected.length);
  selected.forEach((row, index) => {
    row.hoursInput.value = formatInputHours(hours[index]);
  });
  setResult(elements.dayResult, "", "");
  updateRemaining();
}

async function submitSelectedDay() {
  const items = selectedTaskRows().map((row) => ({
    id: state.draft.items[row.index].id,
    hours: Number(row.hoursInput.value || 0),
  })).filter((item) => item.hours > 0);
  if (items.length === 0) {
    setResult(elements.dayResult, "error", "请选择任务并填写工时，或点击“平均分到已选任务”。");
    return;
  }
  const remaining = calculateRemaining();
  if (Math.abs(remaining) > 0.001) {
    setResult(elements.dayResult, "error", `还需分配 ${formatHours(remaining)} 小时。`);
    return;
  }

  elements.submitButton.disabled = true;
  elements.averageButton.disabled = true;
  setResult(elements.dayResult, "pending", "正在补填这一天的工时...");
  try {
    const data = await requestJson("/api/worklog-day-submit", {
      method: "POST",
      body: JSON.stringify({ worklogDate: state.selectedDate, items }),
    });
    setResult(elements.dayResult, "success", `已补填 ${data.count} 条任务，共 ${formatHours(data.totalHours)} 小时。`);
    await loadHistory();
    await selectDay(state.selectedDate);
  } catch (error) {
    setResult(elements.dayResult, "error", error.message);
  } finally {
    elements.submitButton.disabled = false;
    elements.averageButton.disabled = false;
  }
}

function selectedTaskRows() {
  return Array.from(elements.taskPicker.querySelectorAll("[data-task-select]:checked")).map((checkbox) => ({
    index: Number(checkbox.dataset.index),
    hoursInput: elements.taskPicker.querySelector(`[data-task-hours][data-index="${checkbox.dataset.index}"]`),
  }));
}

function updateRemaining() {
  if (!state.draft) return;
  const remaining = calculateRemaining();
  elements.remaining.classList.toggle("is-over", remaining < 0);
  elements.remaining.textContent = remaining < 0
    ? `已超出 ${formatHours(Math.abs(remaining))} 小时`
    : `还需分配 ${formatHours(remaining)} 小时`;
  elements.submitButton.disabled = selectedTaskRows().length === 0 || Math.abs(remaining) > 0.001;
}

function calculateRemaining() {
  const assigned = selectedTaskRows().reduce((sum, row) => sum + Number(row.hoursInput.value || 0), 0);
  return roundToTwo(Number(state.draft?.totalHours || 0) - assigned);
}

function distributeEvenHours(totalHours, count) {
  const totalCents = Math.round(Number(totalHours || 0) * 100);
  if (totalCents <= 0 || count <= 0) return [];
  const baseCents = Math.floor(totalCents / count);
  let assigned = 0;
  return Array.from({ length: count }, (_, index) => {
    const cents = index === count - 1 ? totalCents - assigned : baseCents;
    assigned += cents;
    return cents / 100;
  });
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "x-owner-user-id": loadOwnerUserId() || "local-user",
      ...(options.headers || {}),
    },
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || "请求失败");
  return data;
}

function loadOwnerUserId() {
  try {
    return String(window.localStorage.getItem(OWNER_STORAGE_KEY) || "").trim();
  } catch {
    return "";
  }
}

function scrollDayPanelIntoView() {
  window.setTimeout(() => elements.dayPanel.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
}

function formatDate(value) {
  return value ? value.slice(5).replace("-", "月") + "日" : "—";
}

function formatLongDate(value) {
  const [year, month, day] = String(value || "").split("-");
  return year && month && day ? `${year}年${Number(month)}月${Number(day)}日 · ${formatWeekday(value)}` : value;
}

function formatWeekday(value) {
  return `周${"日一二三四五六"[new Date(`${value}T12:00:00`).getDay()]}`;
}

function statusLabel(status) {
  return {
    complete: "已填写",
    partial: "未填满",
    missing: "未填写",
    rest: "休息日",
    workday: "工作日",
    leave: "请假",
    holiday: "节假日",
  }[status] || "未填写";
}

function formatHours(value) {
  return roundToTwo(value).toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}

function formatInputHours(value) {
  return Number(value || 0).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function roundToTwo(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function setResult(element, type, message) {
  element.className = type ? `result ${type}` : "result";
  element.textContent = message || "";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
