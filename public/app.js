const state = {
  tasks: [],
  filteredTasks: [],
  selectedTasks: new Map(),
  participantConfig: null,
  selectedGroupIds: new Set(),
  selectedMemberUserIds: new Set(),
  projects: [],
  sprints: [],
  requirements: [],
  filteredSprints: [],
  filteredRequirements: [],
  taskCreateConfig: null,
  taskCreateConfigError: null,
  taskCreateConfigLoading: false,
  taskCreateParticipantRequired: false,
  taskTemplates: [],
  ownerUserId: "",
  wecomUserId: "",
  linkedWecomUserIdFromUrl: "",
  userPat: "",
  wecomAibotBotId: "",
  wecomAibotSecret: "",
  bindingReady: false,
  yunxiaoUserId: "",
  profilePeople: [],
  runtimeEnvironment: null,
  profileSwitching: false,
  startupStatus: null,
};

const OWNER_STORAGE_KEY = "yunxiao.ownerUserId";
const WECOM_USER_STORAGE_KEY = "yunxiao.wecomUserId";
const PAT_STORAGE_KEY = "yunxiao.userPat";
const WECOM_AIBOT_BOT_ID_STORAGE_KEY = "yunxiao.wecomAibotBotId";
const WECOM_AIBOT_SECRET_STORAGE_KEY = "yunxiao.wecomAibotSecret";
const ENVIRONMENT_REDIRECT_STORAGE_KEY = "yunxiao.environmentRedirectTarget";
// ponytail: 便携包按单人使用；一台服务供多人使用时再增加账号选择器。
const LOCAL_OWNER_USER_ID = "local-user";

const elements = {
  participantConfig: document.getElementById("participantConfig"),
  participantSelectionHint: document.getElementById("participantSelectionHint"),
  memberFilter: document.getElementById("memberFilter"),
  memberChoices: document.getElementById("memberChoices"),
  selectedMemberChoices: document.getElementById("selectedMemberChoices"),
  effortForm: document.getElementById("effortForm"),
  createTaskForm: document.getElementById("createTaskForm"),
  userPat: document.getElementById("userPat"),
  wecomAibotBotId: document.getElementById("wecomAibotBotId"),
  wecomAibotSecret: document.getElementById("wecomAibotSecret"),
  saveWecomAibotBtn: document.getElementById("saveWecomAibotBtn"),
  wecomAibotResult: document.getElementById("wecomAibotResult"),
  wecomAibotPanel: document.getElementById("wecomAibotPanel"),
  profileMemberSearch: document.getElementById("profileMemberSearch"),
  profileMemberSuggestionBox: document.getElementById("profileMemberSuggestionBox"),
  bindProfileBtn: document.getElementById("bindProfileBtn"),
  profileBindingResult: document.getElementById("profileBindingResult"),
  runtimeEnvironmentPanel: document.getElementById("runtimeEnvironmentPanel"),
  runtimeEnvironmentMeta: document.getElementById("runtimeEnvironmentMeta"),
  runtimeEnvironmentActions: document.getElementById("runtimeEnvironmentActions"),
  onboardingGate: document.getElementById("onboardingGate"),
  appWorkspace: document.getElementById("appWorkspace"),
  sideDock: document.getElementById("sideDock"),
  activeProfileMeta: document.getElementById("activeProfileMeta"),
  switchProfileBtn: document.getElementById("switchProfileBtn"),
  startupEnabled: document.getElementById("startupEnabled"),
  startupStatus: document.getElementById("startupStatus"),
  createTaskTemplate: document.getElementById("createTaskTemplate"),
  createTaskTemplateHint: document.getElementById("createTaskTemplateHint"),
  createTaskProject: document.getElementById("createTaskProject"),
  createTaskSprint: document.getElementById("createTaskSprint"),
  createTaskRequirementSearch: document.getElementById("createTaskRequirementSearch"),
  createTaskRequirementSuggestions: document.getElementById("createTaskRequirementSuggestions"),
  createTaskRequirement: document.getElementById("createTaskRequirement"),
  createTaskPlannedStart: document.getElementById("createTaskPlannedStart"),
  createTaskPlannedEnd: document.getElementById("createTaskPlannedEnd"),
  createTaskMeta: document.getElementById("createTaskMeta"),
  createTaskRequiredCard: document.getElementById("createTaskRequiredCard"),
  createTaskRequiredSummary: document.getElementById("createTaskRequiredSummary"),
  createTaskRequiredFields: document.getElementById("createTaskRequiredFields"),
  createTaskParticipantSummary: document.getElementById("createTaskParticipantSummary"),
  createTaskTitle: document.getElementById("createTaskTitle"),
  createTaskDescription: document.getElementById("createTaskDescription"),
  createTaskResult: document.getElementById("createTaskResult"),
  worklogDate: document.getElementById("worklogDate"),
  defaultHours: document.getElementById("defaultHours"),
  description: document.getElementById("description"),
  submitResult: document.getElementById("submitResult"),
};

init();

function init() {
  loadRuntimeEnvironment();
  loadStartupStatus();
  state.ownerUserId = loadOwnerUserId() || LOCAL_OWNER_USER_ID;
  saveOwnerUserId(state.ownerUserId);
  state.wecomUserId = loadWecomUserId();
  const linkedWecomUserId = readWecomUserIdFromUrl();
  if (linkedWecomUserId) {
    state.linkedWecomUserIdFromUrl = linkedWecomUserId;
    state.wecomUserId = linkedWecomUserId;
    saveWecomUserId(state.wecomUserId);
  }
  state.userPat = loadUserPat();
  state.wecomAibotBotId = loadWecomAibotBotId();
  state.wecomAibotSecret = loadWecomAibotSecret();
  if (elements.userPat) {
    elements.userPat.value = state.userPat;
    elements.userPat.addEventListener("change", handleUserPatChange);
    elements.userPat.addEventListener("blur", handleUserPatChange);
  }
  if (elements.wecomAibotBotId) {
    elements.wecomAibotBotId.value = state.wecomAibotBotId;
    elements.wecomAibotBotId.addEventListener("change", handleWecomAibotConfigChange);
    elements.wecomAibotBotId.addEventListener("blur", handleWecomAibotConfigChange);
  }
  if (elements.wecomAibotSecret) {
    elements.wecomAibotSecret.value = state.wecomAibotSecret;
    elements.wecomAibotSecret.addEventListener("change", handleWecomAibotConfigChange);
    elements.wecomAibotSecret.addEventListener("blur", handleWecomAibotConfigChange);
  }
  elements.saveWecomAibotBtn?.addEventListener("click", bindWecomAibot);
  if (elements.profileMemberSearch) {
    elements.profileMemberSearch.addEventListener("input", handleProfileMemberSearchInput);
    elements.profileMemberSearch.addEventListener("focus", handleProfileMemberSearchFocus);
    elements.profileMemberSearch.addEventListener("change", handleProfileMemberSearchChange);
    elements.profileMemberSearch.addEventListener("blur", handleProfileMemberSearchBlur);
  }
  if (elements.profileMemberSuggestionBox) {
    elements.profileMemberSuggestionBox.addEventListener("mousedown", handleProfileMemberSuggestionMouseDown);
  }
  if (elements.bindProfileBtn) {
    elements.bindProfileBtn.addEventListener("click", bindProfile);
  }
  document.querySelectorAll("[data-field-help-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = document.getElementById(button.dataset.fieldHelpToggle);
      target?.classList.toggle("is-hidden");
    });
  });
  document.querySelectorAll(".field-help-image").forEach((image) => {
    image.addEventListener("error", () => {
      const missingText = image.dataset.missingImage;
      if (missingText) {
        const placeholder = document.createElement("div");
        placeholder.className = "field-help-image-missing";
        placeholder.textContent = `${missingText}。请把对应截图放到 public/assets 后重新启动。`;
        image.replaceWith(placeholder);
        return;
      }
      image.remove();
    });
  });
  if (elements.switchProfileBtn) {
    elements.switchProfileBtn.addEventListener("click", switchProfile);
  }
  if (elements.startupEnabled) {
    elements.startupEnabled.addEventListener("change", handleStartupToggleChange);
  }

  if (elements.worklogDate) {
    elements.worklogDate.value = new Date().toISOString().slice(0, 10);
  }
  if (elements.effortForm) {
    elements.effortForm.addEventListener("submit", submitEffort);
  }
  if (elements.createTaskForm) {
    elements.createTaskForm.addEventListener("submit", createTask);
  }
  if (elements.createTaskTemplate) {
    elements.createTaskTemplate.addEventListener("change", handleTaskTemplateChange);
  }
  if (elements.createTaskProject) {
    elements.createTaskProject.addEventListener("change", handleProjectChange);
  }
  if (elements.createTaskSprint) {
    elements.createTaskSprint.addEventListener("change", handleSprintChange);
  }
  if (elements.createTaskRequirementSearch) {
    elements.createTaskRequirementSearch.addEventListener("input", handleRequirementSearch);
  }
  if (elements.createTaskRequirement) {
    elements.createTaskRequirement.addEventListener("change", handleRequirementSelectChange);
  }
  if (elements.memberFilter) {
    elements.memberFilter.addEventListener("input", renderMemberChoices);
  }

  loadWecomAibotConfig();
  loadBindingStatus();
  updateParticipantHint();
}

async function loadWecomAibotConfig() {
  if (!elements.wecomAibotBotId || !elements.wecomAibotSecret) {
    return;
  }

  try {
    const data = await requestJson("/api/wecom/aibot-config", { headers: {} });
    const serverBotId = String(data.config?.botId || "").trim();
    const serverSecret = String(data.config?.secret || "").trim();
    const botId = serverBotId || state.wecomAibotBotId;
    const secret = serverSecret || state.wecomAibotSecret;
    applyWecomAibotConfigToInputs(botId, secret);
    saveWecomAibotConfigToBrowser(botId, secret);
    setWecomAibotResult(
      data.config?.configured ? "success" : "",
      data.config?.configured ? "企业微信机器人已绑定。" : "",
    );
  } catch (error) {
    if (state.wecomAibotBotId || state.wecomAibotSecret) {
      setWecomAibotResult("pending", `配置读取失败，已保留本机填写内容：${error.message}`);
      return;
    }
    setWecomAibotResult("error", `机器人配置读取失败：${error.message}`);
  }
}

async function bindWecomAibot() {
  const botId = String(elements.wecomAibotBotId?.value || "").trim();
  const secret = String(elements.wecomAibotSecret?.value || "").trim();
  if (!botId || !secret) {
    setWecomAibotResult("error", "请同时填写 Bot ID 和 Secret。");
    return;
  }

  elements.saveWecomAibotBtn.disabled = true;
  setWecomAibotResult("pending", "正在保存企业微信机器人配置...");
  try {
    const saved = await saveWecomAibotConfig();
    setWecomAibotResult(
      saved?.configured ? "success" : "error",
      saved?.configured ? "企业微信机器人已绑定。" : "绑定失败。",
    );
  } catch (error) {
    setWecomAibotResult("error", error.message);
  } finally {
    elements.saveWecomAibotBtn.disabled = false;
  }
}

async function saveWecomAibotConfig() {
  state.wecomAibotBotId = String(elements.wecomAibotBotId?.value || "").trim();
  state.wecomAibotSecret = String(elements.wecomAibotSecret?.value || "").trim();
  saveWecomAibotConfigToBrowser(state.wecomAibotBotId, state.wecomAibotSecret);

  if (!state.wecomAibotBotId && !state.wecomAibotSecret) {
    return null;
  }

  if (!state.wecomAibotBotId || !state.wecomAibotSecret) {
    throw new Error("Bot ID 和 Secret 需要同时填写；如果暂时不用机器人，可以两个都留空。");
  }

  const data = await requestJson("/api/wecom/aibot-config", {
    method: "POST",
    headers: {},
    body: JSON.stringify({
      enabled: true,
      botId: state.wecomAibotBotId,
      secret: state.wecomAibotSecret,
    }),
  });

  return data.config;
}

function handleWecomAibotConfigChange() {
  const botId = String(elements.wecomAibotBotId?.value || "").trim();
  const secret = String(elements.wecomAibotSecret?.value || "").trim();
  applyWecomAibotConfigToInputs(botId, secret);
  saveWecomAibotConfigToBrowser(botId, secret);
  setWecomAibotResult("", "");
}

function applyWecomAibotConfigToInputs(botId, secret) {
  state.wecomAibotBotId = String(botId || "").trim();
  state.wecomAibotSecret = String(secret || "").trim();
  if (elements.wecomAibotBotId) {
    elements.wecomAibotBotId.value = state.wecomAibotBotId;
  }
  if (elements.wecomAibotSecret) {
    elements.wecomAibotSecret.value = state.wecomAibotSecret;
  }
}

async function loadRuntimeEnvironment() {
  if (!elements.runtimeEnvironmentMeta || !elements.runtimeEnvironmentActions) {
    return;
  }

  try {
    const data = await requestJson(`/api/runtime/environment?pathname=${encodeURIComponent(window.location.pathname)}`, {
      headers: {},
    });
    state.runtimeEnvironment = data.environment || null;
    renderRuntimeEnvironment();
  } catch (error) {
    elements.runtimeEnvironmentMeta.textContent = `环境识别失败：${error.message}`;
    elements.runtimeEnvironmentActions.innerHTML = "";
  }
}

function renderRuntimeEnvironment() {
  const environment = state.runtimeEnvironment;
  if (!environment || !elements.runtimeEnvironmentMeta || !elements.runtimeEnvironmentActions) {
    return;
  }

  const lines = [];
  lines.push(`设备：${environment.hostname || "未知主机"} / ${environment.platform || "unknown"}`);
  if (environment.username) {
    lines.push(`当前账号：${environment.username}`);
  }
  if ((environment.privateIpv4Addresses || []).length > 0) {
    lines.push(`本地网络：${environment.privateIpv4Addresses.join("、")}`);
  }
  elements.runtimeEnvironmentMeta.innerHTML = lines.map((line) => `<div>${escapeHtml(line)}</div>`).join("");

  const pages = Array.isArray(environment.pages) ? environment.pages : [];
  elements.runtimeEnvironmentActions.innerHTML = pages
    .map((page) => {
      const isRecommended = page.pathname === environment.targetPath;
      const classes = isRecommended ? "primary action-link" : "secondary action-link";
      return `<a class="${classes}" href="${escapeHtml(page.pathname)}">${escapeHtml(page.label)}</a>`;
    })
    .join("");

  maybeRedirectToRecommendedPage(environment);
}

async function loadStartupStatus() {
  if (!elements.startupEnabled || !elements.startupStatus) {
    return;
  }

  try {
    const data = await requestJson("/api/runtime/startup", { headers: {} });
    state.startupStatus = data.startup || null;
    renderStartupStatus();
  } catch (error) {
    elements.startupEnabled.disabled = true;
    elements.startupStatus.textContent = `开机启动状态读取失败：${error.message}`;
  }
}

function renderStartupStatus(message = "") {
  const status = state.startupStatus || {};
  if (!elements.startupEnabled || !elements.startupStatus) {
    return;
  }

  const supported = status.supported !== false;
  elements.startupEnabled.disabled = !supported;
  elements.startupEnabled.checked = Boolean(status.enabled);

  if (!supported) {
    elements.startupStatus.textContent = "当前系统暂不支持自动写入 Windows 启动项。";
    return;
  }

  if (message) {
    elements.startupStatus.textContent = message;
    return;
  }

  if (status.enabled) {
    elements.startupStatus.textContent = "已开启：登录 Windows 后会自动启动本地服务。";
    return;
  }

  if (status.existingTarget && !status.pointsToCurrentPackage) {
    elements.startupStatus.textContent = "启动项指向旧目录；勾选后会改为当前本地目录。";
    return;
  }

  elements.startupStatus.textContent = "未开启：需要手动启动云效助手。";
}

async function handleStartupToggleChange() {
  if (!elements.startupEnabled || !elements.startupStatus) {
    return;
  }

  const enabled = Boolean(elements.startupEnabled.checked);
  const previous = Boolean(state.startupStatus?.enabled);
  elements.startupEnabled.disabled = true;
  elements.startupStatus.textContent = enabled ? "正在开启开机自动启动..." : "正在关闭开机自动启动...";

  try {
    const data = await requestJson("/api/runtime/startup", {
      method: "POST",
      headers: {},
      body: JSON.stringify({ enabled }),
    });
    state.startupStatus = data.startup || null;
    renderStartupStatus(enabled ? "已开启：下次登录 Windows 会自动启动。" : "已关闭：下次登录 Windows 不会自动启动。");
  } catch (error) {
    elements.startupEnabled.checked = previous;
    elements.startupStatus.textContent = `开机启动设置失败：${error.message}`;
  } finally {
    if (state.startupStatus?.supported !== false) {
      elements.startupEnabled.disabled = false;
    }
  }
}

function maybeRedirectToRecommendedPage(environment) {
  if (shouldSuppressEnvironmentRedirect()) {
    clearEnvironmentRedirectTarget();
    return;
  }

  const targetPath = String(environment?.targetPath || "").trim();
  const currentPathname = String(environment?.currentPathname || "").trim() || "/";
  if (!targetPath || targetPath === currentPathname) {
    clearEnvironmentRedirectTarget();
    return;
  }

  const lastRedirectTarget = loadEnvironmentRedirectTarget();
  if (lastRedirectTarget === `${currentPathname}->${targetPath}`) {
    return;
  }

  saveEnvironmentRedirectTarget(`${currentPathname}->${targetPath}`);
  window.location.replace(targetPath);
}

function shouldSuppressEnvironmentRedirect() {
  if (state.profileSwitching) {
    return true;
  }

  return window.location.pathname === "/" && !state.bindingReady;
}

function loadEnvironmentRedirectTarget() {
  try {
    return String(window.sessionStorage.getItem(ENVIRONMENT_REDIRECT_STORAGE_KEY) || "").trim();
  } catch {
    return "";
  }
}

function saveEnvironmentRedirectTarget(value) {
  try {
    if (value) {
      window.sessionStorage.setItem(ENVIRONMENT_REDIRECT_STORAGE_KEY, value);
    } else {
      window.sessionStorage.removeItem(ENVIRONMENT_REDIRECT_STORAGE_KEY);
    }
  } catch {
    // Ignore sessionStorage failures.
  }
}

function clearEnvironmentRedirectTarget() {
  saveEnvironmentRedirectTarget("");
}

async function loadParticipantConfig() {
  try {
    const data = await requestJson("/api/participants/config");
    state.participantConfig = data.config || { departments: [], groups: [] };
    renderParticipantConfig();
    renderProfileMemberOptions();
    renderTaskCreateConfig();
    updateParticipantHint();
  } catch (error) {
    elements.participantConfig.textContent = error.message;
  }
}

async function loadProfileMemberOptions() {
  try {
    const data = await requestJson("/api/participants/config");
    state.participantConfig = data.config || { departments: [], groups: [] };
    renderProfileMemberOptions();
  } catch {
    if (elements.profileMemberSearch) {
      state.profilePeople = [];
      elements.profileMemberSearch.value = "";
      elements.profileMemberSearch.placeholder = "输入自己的姓名，选择匹配项";
      renderProfileMemberSuggestions("");
      hideProfileMemberSuggestions();
    }
  }
}

async function loadProjects() {
  if (!state.bindingReady) {
    elements.createTaskMeta.textContent = "请先登录。";
    elements.createTaskProject.disabled = true;
    disableSelect(elements.createTaskSprint, "请先登录");
    disableSelect(elements.createTaskRequirement, "请先登录");
    setRequirementSearchDisabled(true, "请先登录");
    return;
  }

  elements.createTaskMeta.textContent = "正在加载项目配置...";
  elements.createTaskProject.disabled = true;
  disableSelect(elements.createTaskSprint, "请先选择项目");
  disableSelect(elements.createTaskRequirement, "请先选择项目");
  setRequirementSearchDisabled(true, "请先选择项目");

  try {
    const data = await requestJson("/api/projects");
    state.projects = data.items || [];
    renderProjectOptions();
    const sourceText = data.source === "fallback" ? "默认配置" : "当前账号权限";
    elements.createTaskMeta.textContent = `已按${sourceText}加载 ${state.projects.length} 个项目。先选项目，再选迭代；需求可不选。`;
  } catch (error) {
    elements.createTaskMeta.textContent = error.message;
    elements.createTaskProject.innerHTML = '<option value="">项目加载失败</option>';
  } finally {
    elements.createTaskProject.disabled = false;
  }
}

async function loadTaskTemplates() {
  if (!state.ownerUserId) {
    state.taskTemplates = [];
    renderTaskTemplateOptions();
    elements.createTaskTemplateHint.textContent = "请先填写当前模板归属人，再加载个人模板。";
    return;
  }

  try {
    const data = await requestJson("/api/task-templates");
    state.taskTemplates = data.items || [];
    renderTaskTemplateOptions();
    elements.createTaskTemplateHint.textContent = "";
  } catch (error) {
    elements.createTaskTemplateHint.textContent = `模板加载失败：${error.message}`;
  }
}

function handleUserPatChange() {
  state.userPat = String(elements.userPat?.value || "").trim();
  if (elements.userPat) {
    elements.userPat.value = state.userPat;
  }
  saveUserPat(state.userPat);
  state.bindingReady = false;
  applyWorkspaceAccess(false);
  setProfileBindingResult("", "");
  loadProjects();
}

function readYunxiaoUserIdInput() {
  state.yunxiaoUserId = resolveProfileYunxiaoUserId();
  syncProfileMemberSearchByUserId();
}

async function loadBindingStatus() {
  if (!state.ownerUserId) {
    state.bindingReady = false;
    applyWorkspaceAccess(false);
    setProfileBindingResult("", "");
    updateActiveProfileMeta();
    return;
  }

  try {
    const data = await requestJson(`/api/user-binding?ownerUserId=${encodeURIComponent(state.ownerUserId)}`);
    if (data.hasBinding) {
      state.ownerUserId = normalizeOwnerUserId(data.item?.ownerUserId || state.ownerUserId);
      saveOwnerUserId(state.ownerUserId);
      if (
        state.linkedWecomUserIdFromUrl &&
        state.linkedWecomUserIdFromUrl !== String(data.item?.wecomUserId || "").trim()
      ) {
        const linked = await linkCurrentWecomUserId();
        if (linked?.item) {
          data.item = linked.item;
        }
      }
      state.yunxiaoUserId = String(data.item?.yunxiaoUserId || "").trim();
      syncProfileMemberSearchByUserId();
      state.profileSwitching = false;
      state.bindingReady = true;
      applyWorkspaceAccess(true);
      bootstrapWorkspace();
      const displayName = data.item?.displayName ? `（${data.item.displayName}）` : "";
      const profileHint = state.yunxiaoUserId ? "" : "未自动识别云效用户，部分默认负责人功能可能不可用。";
      setProfileBindingResult(
        "success",
        `已登录${displayName}。${profileHint}之后可在本地页面建任务。`,
      );
      updateActiveProfileMeta();
      return;
    }

    state.bindingReady = false;
    applyWorkspaceAccess(false);
    setProfileBindingResult("pending", "请输入个人访问令牌登录。");
    updateActiveProfileMeta();
  } catch (error) {
    state.bindingReady = false;
    applyWorkspaceAccess(false);
    setProfileBindingResult("error", `登录状态读取失败：${error.message}`);
    updateActiveProfileMeta();
  }
}

async function linkCurrentWecomUserId() {
  if (!state.ownerUserId || !state.linkedWecomUserIdFromUrl) {
    return null;
  }

  return requestJson("/api/user-binding/wecom-link", {
    method: "POST",
    body: JSON.stringify({
      ownerUserId: state.ownerUserId,
      wecomUserId: state.linkedWecomUserIdFromUrl,
    }),
  });
}

function bootstrapWorkspace() {
  loadParticipantConfig();
  loadProjects();
  loadTaskTemplates();
}

function applyWorkspaceAccess(allowed) {
  elements.sideDock?.classList.toggle("is-hidden", !allowed);
  if (allowed && window.location.hash === "#wecomAibotPanel" && elements.wecomAibotPanel) {
    elements.wecomAibotPanel.open = true;
  }
  if (elements.onboardingGate) {
    elements.onboardingGate.style.display = allowed ? "none" : "";
  }
  if (elements.appWorkspace) {
    if (allowed) {
      elements.appWorkspace.classList.remove("is-hidden");
    } else {
      elements.appWorkspace.classList.add("is-hidden");
    }
  }
}

function updateActiveProfileMeta() {
  if (!elements.activeProfileMeta) {
    return;
  }

  elements.activeProfileMeta.textContent = state.bindingReady ? "已登录" : "未登录";
}

function switchProfile() {
  state.profileSwitching = true;
  state.ownerUserId = LOCAL_OWNER_USER_ID;
  state.userPat = "";
  state.yunxiaoUserId = "";
  state.bindingReady = false;
  clearEnvironmentRedirectTarget();
  saveOwnerUserId(state.ownerUserId);
  saveUserPat("");
  applyWorkspaceAccess(false);
  updateActiveProfileMeta();
  if (elements.userPat) {
    elements.userPat.value = "";
  }
  if (elements.profileMemberSearch) {
    elements.profileMemberSearch.value = "";
  }
  hideProfileMemberSuggestions();
  setProfileBindingResult("pending", "请重新填写个人访问令牌并登录。企业微信机器人可不填写。");
  elements.userPat?.focus();
}

function handleProfileMemberSearchInput() {
  const keyword = String(elements.profileMemberSearch?.value || "").trim();
  const selectedPerson = state.profilePeople.find((person) => person.userId === state.yunxiaoUserId);
  if (!selectedPerson || selectedPerson.name !== keyword) {
    state.yunxiaoUserId = "";
  }
  renderProfileMemberSuggestions(keyword);
}

function handleProfileMemberSearchFocus() {
  const keyword = String(elements.profileMemberSearch?.value || "").trim();
  if (keyword) {
    renderProfileMemberSuggestions(keyword);
  }
}

function handleProfileMemberSearchChange() {
  const keyword = String(elements.profileMemberSearch?.value || "").trim();
  const matched = findProfilePersonByKeyword(keyword);
  if (!matched) {
    return;
  }

  applyProfileMemberSelectionByUserId(matched.userId);
}

function handleProfileMemberSearchBlur() {
  window.setTimeout(() => {
    hideProfileMemberSuggestions();
  }, 120);
}

function handleProfileMemberSuggestionMouseDown(event) {
  const option = event.target.closest("[data-member-user-id]");
  if (!option) {
    return;
  }

  event.preventDefault();
  applyProfileMemberSelectionByUserId(option.dataset.memberUserId || "");
}

function applyProfileMemberSelectionByUserId(userId) {
  const normalizedUserId = String(userId || "").trim();
  if (!normalizedUserId) {
    return;
  }

  const matched = state.profilePeople.find((person) => person.userId === normalizedUserId);
  if (!matched) {
    return;
  }

  state.yunxiaoUserId = matched.userId;
  if (elements.profileMemberSearch) {
    elements.profileMemberSearch.value = matched.name;
  }
  hideProfileMemberSuggestions();
  setProfileBindingResult("", "");
}

function findProfilePersonByKeyword(keyword) {
  const normalized = String(keyword || "").trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  const exact = state.profilePeople.find((person) => {
    const name = String(person.name || "").trim().toLowerCase();
    const label = String(person.label || "").trim().toLowerCase();
    return normalized === name || normalized === label;
  });
  if (exact) {
    return exact;
  }

  return state.profilePeople.find((person) => {
    const name = String(person.name || "").trim().toLowerCase();
    return name.includes(normalized);
  }) || null;
}

async function bindProfile() {
  setProfileBindingResult("", "");

  if (!state.userPat) {
    setProfileBindingResult("error", "请先填写个人访问令牌。");
    elements.userPat?.focus();
    return;
  }

  if (elements.bindProfileBtn) {
    elements.bindProfileBtn.disabled = true;
  }
  setProfileBindingResult("pending", "正在验证个人访问令牌...");

  try {
    const data = await requestJson("/api/user-binding", {
      method: "POST",
      body: JSON.stringify({
        ownerUserId: state.ownerUserId,
        wecomUserId: state.wecomUserId,
        pat: state.userPat,
        departmentId: "",
      }),
    });

    const displayName = data.item?.displayName ? `（${data.item.displayName}）` : "";
    state.profileSwitching = false;
    await loadBindingStatus();
    setProfileBindingResult(
      "success",
      `登录成功${displayName}。${data.warning ? "（账号信息读取接口受限，不影响本地任务功能）" : ""}`,
    );
  } catch (error) {
    setProfileBindingResult("error", error.message);
  } finally {
    if (elements.bindProfileBtn) {
      elements.bindProfileBtn.disabled = false;
    }
  }
}

async function handleTaskTemplateChange() {
  const templateId = elements.createTaskTemplate.value;
  const template = state.taskTemplates.find((item) => item.id === templateId);

  if (!template) {
    elements.createTaskTemplateHint.textContent =
      "模板只做快捷带出，你仍然可以继续修改项目、迭代、需求、参与者和标题。";
    return;
  }

  await applyTaskTemplate(template);
}

async function handleProjectChange() {
  if (elements.createTaskRequirementSearch) {
    elements.createTaskRequirementSearch.value = "";
  }
  await loadProjectDependencies(elements.createTaskProject.value);
}

function handleSprintChange() {
  renderRequirementOptions(elements.createTaskSprint.value);
}

function handleRequirementSearch() {
  renderRequirementOptions(elements.createTaskSprint.value);
}

function handleRequirementSelectChange() {
  const selectedRequirement = state.requirements.find(
    (item) => item.id === elements.createTaskRequirement.value,
  );
  if (selectedRequirement && elements.createTaskRequirementSearch) {
    elements.createTaskRequirementSearch.value = formatRequirementLabel(selectedRequirement);
  }
  renderRequirementSuggestions(state.filteredRequirements, false);
}

async function loadProjectDependencies(projectId) {
  resetTaskCreateConfig();
  if (!projectId) {
    state.sprints = [];
    state.requirements = [];
    state.filteredSprints = [];
    state.filteredRequirements = [];
    disableSelect(elements.createTaskSprint, "请先选择项目");
    disableSelect(elements.createTaskRequirement, "请先选择项目");
    setRequirementSearchDisabled(true, "请先选择项目");
    renderTaskCreateConfig();
    return;
  }

  state.taskCreateConfigLoading = true;
  renderTaskCreateConfig();
  elements.createTaskMeta.textContent = "正在加载迭代、需求和项目必填字段...";
  elements.createTaskSprint.disabled = true;
  elements.createTaskRequirement.disabled = true;
  setRequirementSearchDisabled(true, "正在加载需求...");

  const [sprintsResult, requirementsResult, configResult] = await Promise.allSettled([
      requestJson(`/api/sprints?spaceId=${encodeURIComponent(projectId)}`),
      requestJson(`/api/requirements?spaceId=${encodeURIComponent(projectId)}`),
      requestJson(`/api/task-create-config?spaceId=${encodeURIComponent(projectId)}`),
  ]);

  if (elements.createTaskProject.value !== projectId) {
    return;
  }
  state.taskCreateConfigLoading = false;
  if (configResult.status === "fulfilled") {
    state.taskCreateConfig = configResult.value;
  } else {
    state.taskCreateConfigError = configResult.reason;
  }
  renderTaskCreateConfig();

  if (sprintsResult.status === "fulfilled") {
    state.sprints = sprintsResult.value.items || [];
    state.filteredSprints = filterSprintsByMode(state.sprints);
    renderSprintOptions();
  } else {
    state.sprints = [];
    state.filteredSprints = [];
    disableSelect(elements.createTaskSprint, "迭代加载失败");
  }

  if (requirementsResult.status === "fulfilled") {
    state.requirements = requirementsResult.value.items || [];
    state.filteredRequirements = [];
    renderRequirementOptions("");
  } else {
    state.requirements = [];
    state.filteredRequirements = [];
    disableSelect(elements.createTaskRequirement, "需求加载失败");
    setRequirementSearchDisabled(true, "需求加载失败");
  }

  updateCreateTaskMeta({
    sprintError: sprintsResult.status === "rejected" ? sprintsResult.reason : null,
    requirementError: requirementsResult.status === "rejected" ? requirementsResult.reason : null,
  });
}

function updateCreateTaskMeta({ sprintError = null, requirementError = null } = {}) {
  if (state.taskCreateConfigError) {
    elements.createTaskMeta.textContent = "项目必填字段读取失败，已阻止创建。可重新选择项目后重试。";
    return;
  }
  const sprintText = `已加载 ${state.filteredSprints.length} 个可选迭代`;
  const requirementText = `${state.requirements.length} 条需求`;
  const warnings = [
    sprintError ? "迭代加载失败" : "",
    requirementError ? "需求加载失败" : "",
  ].filter(Boolean);
  elements.createTaskMeta.textContent = `${sprintText}，${requirementText}。${warnings.length ? `${warnings.join("、")}。` : ""}已按项目默认任务类型加载必填规则。`;
}

function resetTaskCreateConfig() {
  state.taskCreateConfig = null;
  state.taskCreateConfigError = null;
  state.taskCreateConfigLoading = false;
  state.taskCreateParticipantRequired = false;
}

function renderTaskCreateConfig() {
  if (!elements.createTaskRequiredCard) {
    return;
  }

  elements.createTaskDescription.required = false;
  elements.createTaskSprint.required = false;
  elements.createTaskPlannedStart.required = false;
  elements.createTaskPlannedEnd.required = false;
  state.taskCreateParticipantRequired = false;

  const projectId = elements.createTaskProject?.value || "";
  if (!projectId) {
    elements.createTaskRequiredCard.classList.add("is-hidden");
    elements.createTaskRequiredSummary.innerHTML = "";
    elements.createTaskRequiredFields.innerHTML = "";
    return;
  }

  elements.createTaskRequiredCard.classList.remove("is-hidden");
  if (state.taskCreateConfigLoading) {
    elements.createTaskRequiredSummary.innerHTML = '<div class="task-required-note">正在读取项目必填字段...</div>';
    elements.createTaskRequiredFields.innerHTML = "";
    return;
  }

  if (state.taskCreateConfigError) {
    const projectUrl = state.taskCreateConfigError.details?.projectUrl || "";
    elements.createTaskRequiredSummary.innerHTML = `
      <div class="task-required-note error">
        <div>${escapeHtml(state.taskCreateConfigError.message)}，当前已阻止创建。</div>
        ${renderYunxiaoProjectLink(projectUrl)}
      </div>
    `;
    elements.createTaskRequiredFields.innerHTML = "";
    return;
  }

  const config = state.taskCreateConfig;
  if (!config || config.projectId !== projectId) {
    elements.createTaskRequiredSummary.innerHTML = '<div class="task-required-note error">项目必填字段尚未加载，当前已阻止创建。</div>';
    elements.createTaskRequiredFields.innerHTML = "";
    return;
  }

  const fields = config.fields || [];
  for (const field of fields) {
    if (!field.supported || field.hasDefault) {
      continue;
    }
    if (field.target === "description") elements.createTaskDescription.required = true;
    if (field.target === "sprint") elements.createTaskSprint.required = true;
    if (field.target === "plannedStartDate") elements.createTaskPlannedStart.required = true;
    if (field.target === "plannedEndDate") elements.createTaskPlannedEnd.required = true;
    if (field.target === "participants") state.taskCreateParticipantRequired = true;
  }

  const unsupported = fields.filter((field) => !field.supported);
  const defaults = fields.filter((field) => field.supported && field.hasDefault);
  const existingRequired = fields.filter(
    (field) => field.supported && !field.hasDefault && field.usesExistingControl,
  );
  const dynamicFields = fields.filter(
    (field) => field.supported && !field.hasDefault && !field.usesExistingControl,
  );
  const summaries = [
    `<div>默认任务类型：${escapeHtml(config.workitemType?.name || "任务")}</div>`,
  ];

  if (defaults.length > 0) {
    summaries.push(
      `<div>已使用项目默认值：${defaults.map(formatTaskFieldDefaultSummary).join("；")}</div>`,
    );
  }
  if (existingRequired.length > 0) {
    summaries.push(
      `<div>请在现有区域填写：${escapeHtml(existingRequired.map((field) => field.name).join("、"))}</div>`,
    );
  }
  if (unsupported.length > 0) {
    summaries.push(
      `<div class="error">本工具无法安全填写：${escapeHtml(unsupported.map((field) => field.name).join("、"))}，当前已阻止创建。</div>`,
    );
    summaries.push(renderYunxiaoProjectLink(config.projectUrl));
  } else if (fields.length === 0) {
    summaries.push("<div>该项目没有额外必填字段。</div>");
  }

  elements.createTaskRequiredSummary.innerHTML = `<div class="task-required-note${unsupported.length ? " error" : ""}">${summaries.join("")}</div>`;
  elements.createTaskRequiredFields.innerHTML = dynamicFields.map(renderTaskFieldInput).join("");
}

function renderTaskFieldInput(field) {
  const fieldId = escapeHtml(field.id);
  const label = `${escapeHtml(field.name)}（必填）`;
  const dataAttribute = `data-task-create-field="${fieldId}"`;

  if (field.kind === "text") {
    return `<label>${label}<textarea ${dataAttribute} rows="3" required></textarea></label>`;
  }
  if (["int", "float"].includes(field.kind)) {
    return `<label>${label}<input ${dataAttribute} type="number" step="${field.kind === "int" ? "1" : "any"}" required /></label>`;
  }
  if (["date", "dateTime"].includes(field.kind)) {
    return `<label>${label}<input ${dataAttribute} type="${field.kind === "date" ? "date" : "datetime-local"}" required /></label>`;
  }
  if (["list", "multiList", "tag", "version", "user", "multiUser"].includes(field.kind)) {
    const multiple = ["multiList", "multiUser", "tag", "version"].includes(field.kind);
    const options = getTaskFieldOptions(field);
    return `
      <label>${label}
        <select ${dataAttribute} ${multiple ? "multiple" : ""} required>
          ${multiple ? "" : '<option value="">请选择</option>'}
          ${options.map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join("")}
        </select>
      </label>
    `;
  }
  return `<label>${label}<input ${dataAttribute} type="text" required /></label>`;
}

function getTaskFieldOptions(field) {
  const options = Array.isArray(field.options) ? field.options.slice() : [];
  if (!["user", "multiUser"].includes(field.kind)) {
    return options;
  }

  const seen = new Set(options.map((option) => option.value));
  for (const person of collectPeopleOptions(state.participantConfig || { groups: [] })) {
    if (!seen.has(person.userId)) {
      options.push({ value: person.userId, label: person.name });
      seen.add(person.userId);
    }
  }
  return options;
}

function formatTaskFieldDefaultSummary(field) {
  const values = toTaskFieldValues(field.defaultValue);
  const labelsByValue = new Map(getTaskFieldOptions(field).map((option) => [option.value, option.label]));
  const display = values.map((value) => labelsByValue.get(String(value)) || String(value)).join("、");
  return `${escapeHtml(field.name)}=${escapeHtml(display)}`;
}

function renderYunxiaoProjectLink(projectUrl) {
  return projectUrl
    ? `<div><a href="${escapeHtml(projectUrl)}" target="_blank" rel="noreferrer">去云效项目中创建</a></div>`
    : "";
}

function toTaskFieldValues(value) {
  if (Array.isArray(value)) {
    return value.flatMap(toTaskFieldValues);
  }
  if (typeof value === "string" && value.includes(",")) {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return value === null || value === undefined || String(value).trim() === "" ? [] : [value];
}

function collectTaskCreateFieldValues() {
  const values = {};
  elements.createTaskRequiredFields
    ?.querySelectorAll("[data-task-create-field]")
    .forEach((control) => {
      const fieldId = control.dataset.taskCreateField;
      const value = control.multiple
        ? Array.from(control.selectedOptions).map((option) => option.value).filter(Boolean)
        : control.value;
      if (toTaskFieldValues(value).length > 0) {
        values[fieldId] = value;
      }
    });
  return values;
}

function renderProjectOptions() {
  const previousValue = elements.createTaskProject.value;
  const options = [
    '<option value="">请选择项目</option>',
    ...state.projects.map(
      (project) =>
        `<option value="${escapeHtml(project.id)}">${escapeHtml(project.name)}</option>`,
    ),
  ];

  elements.createTaskProject.innerHTML = options.join("");
  if (state.projects.some((project) => project.id === previousValue)) {
    elements.createTaskProject.value = previousValue;
  }
}

function renderTaskTemplateOptions() {
  elements.createTaskTemplate.innerHTML = [
    '<option value="">不使用模板，手动填写</option>',
    ...state.taskTemplates.map(
      (template) =>
        `<option value="${escapeHtml(template.id)}">${escapeHtml(template.name)}</option>`,
    ),
  ].join("");
}

function renderSprintOptions() {
  if (state.filteredSprints.length === 0) {
    disableSelect(elements.createTaskSprint, "当前项目下没有可选迭代");
    renderRequirementOptions("");
    return;
  }

  const options = ['<option value="">不指定迭代</option>'];
  for (const sprint of state.filteredSprints) {
    options.push(`<option value="${escapeHtml(sprint.id)}">${escapeHtml(sprint.name)}</option>`);
  }

  elements.createTaskSprint.innerHTML = options.join("");
  elements.createTaskSprint.disabled = false;
}

function renderRequirementOptions(selectedSprintId) {
  const previousRequirementId = elements.createTaskRequirement?.value || "";

  if (!selectedSprintId) {
    state.filteredRequirements = [];
    disableSelect(elements.createTaskRequirement, "请先选择迭代");
    setRequirementSearchDisabled(true, "请先选择迭代");
    renderRequirementSuggestions([], false);
    return;
  }

  if (state.requirements.length === 0) {
    state.filteredRequirements = [];
    disableSelect(elements.createTaskRequirement, "当前项目下没有可选需求");
    setRequirementSearchDisabled(true, "当前项目下没有可选需求");
    renderRequirementSuggestions([], false);
    return;
  }

  setRequirementSearchDisabled(false, "搜索需求标题或编号");

  const keyword = String(elements.createTaskRequirementSearch?.value || "").trim().toLowerCase();
  const filtered = state.requirements
    .filter((item) => {
      const sprintId = item.raw?.sprint?.id || "";
      return sprintId === selectedSprintId;
    })
    .filter((item) => {
      if (!keyword) {
        return true;
      }
      return formatRequirementLabel(item).toLowerCase().includes(keyword);
    });

  state.filteredRequirements = filtered;

  if (filtered.length === 0) {
    const isFilteredView = Boolean(keyword);
    const emptyText = isFilteredView
      ? "没有匹配的需求"
      : selectedSprintId
        ? "当前迭代下没有关联需求"
        : "当前项目下没有可选需求";
    disableSelect(elements.createTaskRequirement, emptyText);
    elements.createTaskRequirement.disabled = false;
    renderRequirementSuggestions([], isFilteredView);
    return;
  }

  const options = ['<option value="">不关联需求</option>'];
  for (const requirement of filtered) {
    options.push(
      `<option value="${escapeHtml(requirement.id)}">${escapeHtml(
        formatRequirementLabel(requirement),
      )}</option>`,
    );
  }

  elements.createTaskRequirement.innerHTML = options.join("");
  elements.createTaskRequirement.disabled = false;
  if (filtered.some((requirement) => requirement.id === previousRequirementId)) {
    elements.createTaskRequirement.value = previousRequirementId;
  }
  renderRequirementSuggestions(filtered, Boolean(keyword));
}

function renderRequirementSuggestions(requirements, shouldShow) {
  if (!elements.createTaskRequirementSuggestions) {
    return;
  }

  if (!shouldShow) {
    elements.createTaskRequirementSuggestions.innerHTML = "";
    return;
  }

  const visibleRequirements = requirements.slice(0, 30);
  const hiddenCount = Math.max(0, requirements.length - visibleRequirements.length);
  elements.createTaskRequirementSuggestions.innerHTML = visibleRequirements.length > 0
    ? [
      ...visibleRequirements
      .map((requirement) => `
        <button
          type="button"
          class="requirement-suggestion"
          data-requirement-id="${escapeHtml(requirement.id)}"
        >
          ${escapeHtml(formatRequirementLabel(requirement))}
        </button>
      `),
      hiddenCount > 0
        ? `<div class="requirement-suggestion-more">还有 ${hiddenCount} 条结果，继续输入关键词可缩小范围。</div>`
        : "",
    ].join("")
    : '<div class="hint compact-empty-hint">没有匹配的需求</div>';

  elements.createTaskRequirementSuggestions
    .querySelectorAll("[data-requirement-id]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        const requirement = state.requirements.find(
          (item) => item.id === button.dataset.requirementId,
        );
        if (!requirement) {
          return;
        }
        elements.createTaskRequirement.value = requirement.id;
        if (elements.createTaskRequirementSearch) {
          elements.createTaskRequirementSearch.value = formatRequirementLabel(requirement);
        }
        renderRequirementOptions(elements.createTaskSprint.value);
        renderRequirementSuggestions([], false);
      });
    });
}

function setRequirementSearchDisabled(disabled, placeholder) {
  if (!elements.createTaskRequirementSearch) {
    return;
  }
  elements.createTaskRequirementSearch.disabled = disabled;
  elements.createTaskRequirementSearch.placeholder = placeholder;
  if (disabled) {
    elements.createTaskRequirementSearch.value = "";
  }
  if (disabled) {
    renderRequirementSuggestions([], false);
  }
}

function filterSprintsByMode(sprints) {
  return sprints.slice();
}

function renderParticipantConfig() {
  if (!state.participantConfig) {
    elements.participantConfig.textContent = "暂无参与者配置。";
    return;
  }

  const groups = state.participantConfig.groups || [];
  elements.participantConfig.innerHTML = `
    <div class="group-list">
      ${groups.length > 0
        ? groups
        .map(
          (group, index) => {
            const memberNames = (group.members || []).map((member) => member.name).filter(Boolean);
            return `
            <div class="group-card group-tree">
              <div class="group-card-top">
                <label class="group-checkline task-group-checkline">
                  <input type="checkbox" data-group-id="${escapeHtml(group.id)}" />
                  <strong>${escapeHtml(group.name)}</strong>
                </label>
                <button
                  class="group-member-toggle"
                  type="button"
                  data-group-member-toggle
                  aria-expanded="false"
                  aria-controls="task-group-members-${index}"
                  aria-label="展开${escapeHtml(group.name)}成员"
                >⌄</button>
              </div>
              <div id="task-group-members-${index}" class="group-member-list">
                ${memberNames.length > 0
                  ? memberNames.map((name) => `<span class="group-member-chip">${escapeHtml(name)}</span>`).join("")
                  : '<span class="group-member-empty">暂无成员</span>'}
              </div>
            </div>
          `;
          },
        )
        .join("")
        : '<div class="hint">还没有保存分组</div>'}
    </div>
  `;

  renderMemberChoices();
  renderSelectedMemberChoices();
  bindParticipantSelectionEvents();
  syncParticipantSelectionsToUI();
}

function renderMemberChoices() {
  if (!elements.memberChoices) {
    return;
  }

  const keyword = String(elements.memberFilter?.value || "").trim().toLowerCase();
  const shouldShowPeople = Boolean(keyword);

  elements.memberChoices.classList.toggle("is-hidden", !shouldShowPeople);
  if (!shouldShowPeople) {
    elements.memberChoices.innerHTML = "";
    return;
  }

  const people = collectPeopleOptions(state.participantConfig || { groups: [] })
    .filter((person) => !state.selectedMemberUserIds.has(person.userId))
    .filter((person) => `${person.name} ${person.userId}`.toLowerCase().includes(keyword));

  elements.memberChoices.innerHTML = people
    .map(
      (person) => `
        <label class="group-pill">
          <input type="checkbox" data-member-user-id="${escapeHtml(person.userId)}" />
          <span>${escapeHtml(person.name)}</span>
        </label>
      `,
    )
    .join("") || '<div class="hint">没有匹配的人员</div>';

  bindMemberChoiceEvents();
  syncParticipantSelectionsToUI();
}

function bindParticipantSelectionEvents() {
  elements.participantConfig.querySelectorAll("[data-group-id]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      toggleSetValue(state.selectedGroupIds, checkbox.dataset.groupId, checkbox.checked);
      renderSelectedMemberChoices();
      syncParticipantSelectionsToUI();
      updateParticipantHint();
    });
  });

  elements.participantConfig.querySelectorAll("[data-group-member-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const card = button.closest(".group-tree");
      const expanded = !card?.classList.contains("is-expanded");
      card?.classList.toggle("is-expanded", expanded);
      button.setAttribute("aria-expanded", String(expanded));
      button.setAttribute("aria-label", expanded ? "收起分组成员" : "展开分组成员");
      button.textContent = expanded ? "⌃" : "⌄";
    });
  });
}

function bindMemberChoiceEvents(root = elements.memberChoices) {
  root?.querySelectorAll("[data-member-user-id]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      toggleSetValue(state.selectedMemberUserIds, checkbox.dataset.memberUserId, checkbox.checked);
      updateParticipantHint();
      if (checkbox.checked && elements.memberFilter) {
        elements.memberFilter.value = "";
      }
      renderMemberChoices();
      renderSelectedMemberChoices();
      syncParticipantSelectionsToUI();
    });
  });
}

function renderSelectedMemberChoices() {
  if (!elements.selectedMemberChoices) {
    return;
  }

  const selectedPeople = collectSelectedParticipantPeople()
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  elements.selectedMemberChoices.innerHTML = selectedPeople.length > 0
    ? selectedPeople
      .map(
        (person) => `
          <label class="group-pill selected-member-pill${state.selectedMemberUserIds.has(person.userId) ? "" : " is-from-group"}">
            ${state.selectedMemberUserIds.has(person.userId)
              ? `<input type="checkbox" checked data-selected-member-user-id="${escapeHtml(person.userId)}" />`
              : ""}
            <span>${escapeHtml(person.name)}</span>
          </label>
        `,
      )
      .join("")
    : '<div class="hint">还没有选择参与者</div>';

  elements.selectedMemberChoices.querySelectorAll("[data-selected-member-user-id]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      const userId = String(checkbox.dataset.selectedMemberUserId || "").trim();
      if (userId && !checkbox.checked) {
        state.selectedMemberUserIds.delete(userId);
        renderMemberChoices();
        renderSelectedMemberChoices();
        syncParticipantSelectionsToUI();
        updateParticipantHint();
      }
    });
  });
}

async function submitEffort(event) {
  event.preventDefault();
  setResult("", "");

  if (!state.bindingReady) {
    setResult("error", "请先登录。");
    return;
  }

  if (state.selectedTasks.size === 0) {
    setResult("error", "请至少选择一个任务。");
    return;
  }

  const worklogDate = elements.worklogDate.value;
  const description = elements.description.value.trim();
  const entries = Array.from(state.selectedTasks.values());

  if (entries.some((entry) => !entry.hours || entry.hours <= 0)) {
    setResult("error", "工时必须大于 0。");
    return;
  }

  setResult("pending", "正在提交工时...");

  try {
    const results = [];
    for (const entry of entries) {
      const data = await requestJson("/api/effort/submit", {
        method: "POST",
        body: JSON.stringify({
          workitemId: entry.task.id,
          actualTime: entry.hours,
          worklogDate,
          description: description || `${entry.task.title} 工时登记`,
        }),
      });

      results.push({
        title: entry.task.title,
        id: data.response?.id || "",
      });
    }

    setResult(
      "success",
      `提交成功，共 ${results.length} 条：${results.map((item) => item.title).join("、")}`,
    );
  } catch (error) {
    setResult("error", error.message);
  }
}

async function createTask(event) {
  event.preventDefault();
  setCreateTaskResult("", "");

  if (!state.bindingReady) {
    setCreateTaskResult("error", "请先登录。");
    return;
  }

  const title = elements.createTaskTitle.value.trim();
  const description = elements.createTaskDescription.value.trim();
  const spaceId = elements.createTaskProject.value;
  const sprintId = elements.createTaskSprint.value;
  const requirementId = elements.createTaskRequirement.value;
  const plannedStartDate = elements.createTaskPlannedStart.value;
  const plannedEndDate = elements.createTaskPlannedEnd.value;

  if (!spaceId) {
    setCreateTaskResult("error", "请先选择项目。");
    return;
  }

  if (state.taskCreateConfigLoading) {
    setCreateTaskResult("error", "项目必填字段仍在加载，请稍后再试。");
    return;
  }
  if (state.taskCreateConfigError) {
    renderCreateTaskResult({
      type: "error",
      message: `${state.taskCreateConfigError.message}，当前已阻止创建。`,
      taskUrl: state.taskCreateConfigError.details?.projectUrl || "",
    });
    return;
  }
  if (!state.taskCreateConfig || state.taskCreateConfig.projectId !== spaceId) {
    setCreateTaskResult("error", "项目必填字段尚未加载，请重新选择项目后再试。");
    return;
  }
  const unsupportedFields = (state.taskCreateConfig.fields || []).filter((field) => !field.supported);
  if (unsupportedFields.length > 0) {
    renderCreateTaskResult({
      type: "error",
      message: `当前项目包含本工具无法安全填写的必填字段：${unsupportedFields.map((field) => field.name).join("、")}。`,
      taskUrl: state.taskCreateConfig.projectUrl || "",
    });
    return;
  }
  const assigneeRequired = (state.taskCreateConfig.fields || []).some(
    (field) => field.supported && !field.hasDefault && field.target === "assignedTo",
  );
  if (assigneeRequired && !state.yunxiaoUserId) {
    setCreateTaskResult("error", "当前项目要求填写负责人，请先在个人信息中选择并绑定云效用户。");
    return;
  }

  if (!title) {
    setCreateTaskResult("error", "请填写任务标题。");
    return;
  }
  if (plannedStartDate && plannedEndDate && plannedEndDate < plannedStartDate) {
    setCreateTaskResult("error", "计划完成时间不能早于计划开始时间。");
    return;
  }
  if (state.taskCreateParticipantRequired && !hasParticipantSelection()) {
    setCreateTaskResult("error", "当前项目要求填写参与者，请至少选择一人。");
    return;
  }

  setCreateTaskResult("pending", "正在创建任务...");

  try {
    const data = await requestJson("/api/tasks/create", {
      method: "POST",
      body: JSON.stringify({
        title,
        description,
        spaceId,
        sprintId,
        requirementId,
        plannedStartDate,
        plannedEndDate,
        workitemTypeId: state.taskCreateConfig.workitemType?.id || "",
        customFieldValues: collectTaskCreateFieldValues(),
        ...buildParticipantPayload(),
      }),
    });

    const participantText = hasParticipantSelection()
      ? data.participantWarning
        ? `，但参与者写入失败：${data.participantWarning}`
        : "，参与者已自动写入"
      : "";
    const taskUrl = buildTaskUrl(data.workitemUrl);
    renderCreateTaskResult({
      type: data.participantWarning ? "pending" : "success",
      message: `任务已创建，编号 ${data.workitemId}${participantText}`,
      taskUrl,
      participantNames: data.participantNames || [],
      participantFillScript: data.participantFillScript || "",
      showFillTools: Boolean(data.participantWarning && (data.participantNames || []).length > 0),
    });

    elements.createTaskTitle.value = "";
    elements.createTaskDescription.value = "";
    elements.createTaskPlannedStart.value = "";
    elements.createTaskPlannedEnd.value = "";
    elements.createTaskRequiredFields
      ?.querySelectorAll("[data-task-create-field]")
      .forEach((control) => {
        control.value = "";
        if (control.multiple) {
          Array.from(control.options).forEach((option) => {
            option.selected = false;
          });
        }
      });
  } catch (error) {
    if (error.details?.projectUrl) {
      renderCreateTaskResult({
        type: "error",
        message: error.message,
        taskUrl: error.details.projectUrl,
      });
    } else {
      setCreateTaskResult("error", error.message);
    }
  }
}

async function applyTaskTemplate(template) {
  if (template.title) {
    elements.createTaskTitle.value = template.title;
  }

  if (template.spaceId) {
    elements.createTaskProject.value = template.spaceId;
    await loadProjectDependencies(template.spaceId);
  }

  if (template.sprintId && state.filteredSprints.some((item) => item.id === template.sprintId)) {
    elements.createTaskSprint.value = template.sprintId;
    renderRequirementOptions(template.sprintId);
  } else {
    renderRequirementOptions("");
  }

  if (
    template.requirementId &&
    state.filteredRequirements.some((item) => item.id === template.requirementId)
  ) {
    elements.createTaskRequirement.value = template.requirementId;
    const requirement = state.filteredRequirements.find((item) => item.id === template.requirementId);
    if (requirement && elements.createTaskRequirementSearch) {
      elements.createTaskRequirementSearch.value = formatRequirementLabel(requirement);
    }
  }

  elements.createTaskDescription.value = template.description || "";
  elements.createTaskPlannedStart.value = "";
  elements.createTaskPlannedEnd.value = "";
  state.selectedGroupIds = new Set(template.groupIds || []);
  state.selectedMemberUserIds = new Set(template.memberUserIds || []);
  renderSelectedMemberChoices();
  renderMemberChoices();
  syncParticipantSelectionsToUI();
  updateParticipantHint();

  const loadedFields = [];
  if (template.title) loadedFields.push("标题");
  if (template.spaceId) loadedFields.push("项目");
  if (template.sprintId) loadedFields.push("迭代");
  if (template.requirementId) loadedFields.push("需求");
  if (template.description) loadedFields.push("描述");
  if (
    (template.groupIds || []).length > 0 ||
    (template.memberUserIds || []).length > 0
  ) {
    loadedFields.push("参与者");
  }

  elements.createTaskTemplateHint.textContent =
    `已套用模板“${template.name}”，已带出：${loadedFields.join("、") || "基础配置"}。计划开始时间和计划完成时间仍需要你自己确认填写。`;
}

function buildParticipantPayload(extra = {}) {
  return {
    ...extra,
    departmentIds: [],
    groupIds: Array.from(state.selectedGroupIds),
    includeLeader: false,
    memberUserIds: Array.from(state.selectedMemberUserIds),
  };
}

function hasParticipantSelection() {
  return (
    state.selectedGroupIds.size > 0 ||
    state.selectedMemberUserIds.size > 0
  );
}

function updateParticipantHint() {
  const summary = [];
  if (state.selectedGroupIds.size > 0) {
    summary.push(`分组 ${state.selectedGroupIds.size} 个`);
  }
  if (state.selectedMemberUserIds.size > 0) {
    summary.push(`单人 ${state.selectedMemberUserIds.size} 个`);
  }

  if (summary.length === 0) {
    elements.createTaskParticipantSummary.textContent = "还没有选择参与者。";
    return;
  }

  const detail = buildParticipantDetail();
  elements.createTaskParticipantSummary.textContent = `${summary.join("、")}，共 ${detail.count} 人`;
}

function buildParticipantDetail() {
  if (!state.participantConfig) {
    return { count: 0, names: [] };
  }

  const people = collectSelectedParticipantPeople();
  return {
    count: people.length,
    names: people.map((person) => person.name),
  };
}

function collectSelectedParticipantPeople() {
  const peopleByUserId = new Map();

  for (const group of state.participantConfig?.groups || []) {
    if (!state.selectedGroupIds.has(group.id)) {
      continue;
    }
    for (const member of group.members || []) {
      const userId = String(member?.resolution?.userId || member?.userId || member?.id || "").trim();
      const name = String(member?.name || "").trim();
      if (userId && name && !peopleByUserId.has(userId)) {
        peopleByUserId.set(userId, { userId, name });
      }
    }
  }

  const peopleOptions = collectPeopleOptions(state.participantConfig || { groups: [], departments: [] });
  for (const person of peopleOptions) {
    if (!state.selectedMemberUserIds.has(person.userId) || peopleByUserId.has(person.userId)) {
      continue;
    }
    peopleByUserId.set(person.userId, {
      userId: person.userId,
      name: person.name,
    });
  }

  return Array.from(peopleByUserId.values());
}

function syncParticipantSelectionsToUI() {
  elements.participantConfig?.querySelectorAll("[data-group-id]").forEach((checkbox) => {
    checkbox.checked = state.selectedGroupIds.has(checkbox.dataset.groupId);
  });

  elements.memberChoices?.querySelectorAll("[data-member-user-id]").forEach((checkbox) => {
    checkbox.checked = state.selectedMemberUserIds.has(checkbox.dataset.memberUserId);
  });

  elements.selectedMemberChoices?.querySelectorAll("[data-selected-member-user-id]").forEach((checkbox) => {
    checkbox.checked = state.selectedMemberUserIds.has(checkbox.dataset.selectedMemberUserId);
  });
}

function collectPeopleOptions(config) {
  const people = [];
  const seen = new Set();

  const addMember = (member) => {
    const userId = String(member?.resolution?.userId || member?.userId || member?.id || "").trim();
    const name = String(member?.name || "").trim();
    if (!userId || !name || seen.has(userId)) {
      return;
    }
    seen.add(userId);
    people.push({
      userId,
      name,
      label: name,
    });
  };

  for (const group of config?.groups || []) {
    for (const member of group.members || []) {
      addMember(member);
    }
  }

  for (const department of config?.departments || []) {
    for (const member of department.extraMembers || []) {
      addMember(member);
    }
  }

  return people;
}

function renderProfileMemberOptions() {
  if (!elements.profileMemberSearch) {
    return;
  }

  const people = collectPeopleOptions(state.participantConfig || { groups: [], departments: [] });
  if (people.length === 0) {
    state.profilePeople = [];
    elements.profileMemberSearch.value = "";
    elements.profileMemberSearch.placeholder = "输入自己的姓名，选择匹配项";
    renderProfileMemberSuggestions("");
    hideProfileMemberSuggestions();
    return;
  }

  state.profilePeople = people.slice().sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  elements.profileMemberSearch.placeholder = "输入自己的姓名，选择匹配项";
  renderProfileMemberSuggestions("");
  hideProfileMemberSuggestions();
  syncProfileMemberSearchByUserId();
}

function renderProfileMemberSuggestions(keyword) {
  if (!elements.profileMemberSuggestionBox) {
    return;
  }

  const normalized = String(keyword || "").trim().toLowerCase();
  if (!normalized) {
    hideProfileMemberSuggestions();
    return;
  }

  const matched = state.profilePeople
    .filter((person) => String(person.name || "").trim().toLowerCase().includes(normalized))
    .slice(0, 12);

  if (matched.length === 0) {
    hideProfileMemberSuggestions();
    return;
  }

  elements.profileMemberSuggestionBox.innerHTML = matched
    .map(
      (person) => `
        <button type="button" class="member-suggest-item" data-member-user-id="${escapeHtml(person.userId)}">
          <span>${escapeHtml(person.name)}</span>
        </button>
      `,
    )
    .join("");
  elements.profileMemberSuggestionBox.classList.remove("is-hidden");
}

function hideProfileMemberSuggestions() {
  if (!elements.profileMemberSuggestionBox) {
    return;
  }

  elements.profileMemberSuggestionBox.innerHTML = "";
  elements.profileMemberSuggestionBox.classList.add("is-hidden");
}

function syncProfileMemberSearchByUserId() {
  if (!elements.profileMemberSearch) {
    return;
  }

  const targetUserId = String(state.yunxiaoUserId || "").trim();
  if (!targetUserId) {
    elements.profileMemberSearch.value = "";
    return;
  }

  const matched = state.profilePeople.find((person) => person.userId === targetUserId);
  elements.profileMemberSearch.value = matched ? matched.name : "";
  hideProfileMemberSuggestions();
}

function resolveProfileYunxiaoUserId() {
  const keyword = String(elements.profileMemberSearch?.value || "").trim();
  const currentUserId = String(state.yunxiaoUserId || "").trim();
  const selectedPerson = state.profilePeople.find((person) => person.userId === currentUserId);
  if (selectedPerson && selectedPerson.name === keyword) {
    return selectedPerson.userId;
  }

  const normalized = keyword.toLowerCase();
  const matched = state.profilePeople.find((person) => {
    const name = String(person.name || "").trim().toLowerCase();
    const label = String(person.label || "").trim().toLowerCase();
    return normalized === name || normalized === label;
  });
  return matched?.userId || "";
}

function formatRequirementLabel(item) {
  const parts = [item.serialNumber, item.title].filter(Boolean);
  if (item.status) {
    parts.push(`(${item.status})`);
  }
  return parts.join(" ");
}

function getRequirementStatusText(item) {
  return String(
    item?.status ||
      item?.statusName ||
      item?.raw?.status?.name ||
      item?.raw?.statusName ||
      item?.raw?.statusIdentifier ||
      item?.raw?.status ||
      "",
  ).trim();
}

function buildTaskUrl(explicitUrl) {
  return explicitUrl || "";
}

function findDataQualityProject() {
  return state.projects.find((item) => item.name.includes("数据中心共享")) || null;
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...(state.ownerUserId ? { "x-owner-user-id": state.ownerUserId } : {}),
      ...(state.userPat ? { "x-yunxiao-token": state.userPat } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await response.json();
  if (!response.ok || !data.ok) {
    const error = new Error(data.error || "请求失败");
    error.details = data;
    throw error;
  }

  return data;
}

function loadOwnerUserId() {
  try {
    return normalizeOwnerUserId(window.localStorage.getItem(OWNER_STORAGE_KEY) || "");
  } catch {
    return "";
  }
}

function loadWecomUserId() {
  try {
    return normalizeWecomUserId(window.localStorage.getItem(WECOM_USER_STORAGE_KEY) || "");
  } catch {
    return "";
  }
}

function readWecomUserIdFromUrl() {
  try {
    return normalizeWecomUserId(new URL(window.location.href).searchParams.get("wecomUserId") || "");
  } catch {
    return "";
  }
}

function loadUserPat() {
  try {
    return String(window.localStorage.getItem(PAT_STORAGE_KEY) || "").trim();
  } catch {
    return "";
  }
}

function loadWecomAibotBotId() {
  try {
    return String(window.localStorage.getItem(WECOM_AIBOT_BOT_ID_STORAGE_KEY) || "").trim();
  } catch {
    return "";
  }
}

function loadWecomAibotSecret() {
  try {
    return String(window.localStorage.getItem(WECOM_AIBOT_SECRET_STORAGE_KEY) || "").trim();
  } catch {
    return "";
  }
}

function saveOwnerUserId(value) {
  try {
    if (value) {
      window.localStorage.setItem(OWNER_STORAGE_KEY, value);
    } else {
      window.localStorage.removeItem(OWNER_STORAGE_KEY);
    }
  } catch {
    // Ignore localStorage failures.
  }
}

function saveWecomUserId(value) {
  try {
    if (value) {
      window.localStorage.setItem(WECOM_USER_STORAGE_KEY, value);
    } else {
      window.localStorage.removeItem(WECOM_USER_STORAGE_KEY);
    }
  } catch {
    // Ignore localStorage failures.
  }
}

function saveUserPat(value) {
  try {
    if (value) {
      window.localStorage.setItem(PAT_STORAGE_KEY, value);
    } else {
      window.localStorage.removeItem(PAT_STORAGE_KEY);
    }
  } catch {
    // Ignore localStorage failures.
  }
}

function saveWecomAibotConfigToBrowser(botId, secret) {
  try {
    if (botId) {
      window.localStorage.setItem(WECOM_AIBOT_BOT_ID_STORAGE_KEY, botId);
    } else {
      window.localStorage.removeItem(WECOM_AIBOT_BOT_ID_STORAGE_KEY);
    }

    if (secret) {
      window.localStorage.setItem(WECOM_AIBOT_SECRET_STORAGE_KEY, secret);
    } else {
      window.localStorage.removeItem(WECOM_AIBOT_SECRET_STORAGE_KEY);
    }
  } catch {
    // Ignore localStorage failures.
  }
}

function normalizeOwnerUserId(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeWecomUserId(value) {
  return String(value || "").trim();
}

function disableSelect(select, placeholder) {
  select.innerHTML = `<option value="">${escapeHtml(placeholder)}</option>`;
  select.disabled = true;
  select.value = "";
}

function toggleSetValue(targetSet, id, enabled) {
  if (!id) {
    return;
  }

  if (enabled) {
    targetSet.add(id);
  } else {
    targetSet.delete(id);
  }
}

function setResult(type, message) {
  if (!elements.submitResult) {
    return;
  }
  elements.submitResult.className = type ? `result ${type}` : "result";
  elements.submitResult.textContent = message || "";
}

function setCreateTaskResult(type, message) {
  if (!elements.createTaskResult) {
    return;
  }
  elements.createTaskResult.className = type ? `result ${type}` : "result";
  elements.createTaskResult.textContent = message || "";
}

function renderCreateTaskResult({
  type = "",
  message = "",
  taskUrl = "",
  participantNames = [],
  participantFillScript = "",
  showFillTools = false,
} = {}) {
  if (!elements.createTaskResult) {
    return;
  }
  elements.createTaskResult.className = type ? `result ${type}` : "result";
  const namesText = participantNames.join("、");
  elements.createTaskResult.innerHTML = `
    <div>${escapeHtml(message)}</div>
    ${taskUrl ? `<div><a href="${escapeHtml(taskUrl)}" target="_blank" rel="noreferrer">打开云效任务页</a></div>` : ""}
    ${
      showFillTools
        ? `
          <div class="assist-tools">
            <div>已按助手分组选出参与者：${escapeHtml(namesText)}</div>
            <button type="button" class="secondary small" data-copy-participant-names>复制中文名单</button>
            <button type="button" class="secondary small" data-copy-participant-script>复制云效页面填入脚本</button>
            <div class="hint">用法：打开云效任务页，点参与者输入框，然后在浏览器地址栏粘贴脚本执行。后续可升级成书签一键运行。</div>
          </div>
        `
        : ""
    }
  `;
  elements.createTaskResult
    .querySelector("[data-copy-participant-names]")
    ?.addEventListener("click", () => copyTextToClipboard(namesText));
  elements.createTaskResult
    .querySelector("[data-copy-participant-script]")
    ?.addEventListener("click", () => copyTextToClipboard(`javascript:${participantFillScript}`));
}

async function copyTextToClipboard(text) {
  const value = String(text || "");
  if (!value) {
    return;
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "readonly");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}

function setProfileBindingResult(type, message) {
  if (!elements.profileBindingResult) {
    return;
  }

  elements.profileBindingResult.className = type ? `result ${type}` : "result";
  elements.profileBindingResult.textContent = message || "";
}

function setWecomAibotResult(type, message) {
  if (!elements.wecomAibotResult) {
    return;
  }

  elements.wecomAibotResult.className = type ? `result ${type}` : "result";
  elements.wecomAibotResult.textContent = message || "";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}



