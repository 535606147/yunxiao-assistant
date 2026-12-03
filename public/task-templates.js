const state = {
  participantConfig: null,
  selectedGroupIds: new Set(),
  selectedMemberUserIds: new Set(),
  participantGroupSelectedMemberUserIds: new Set(),
  editingParticipantGroupId: "",
  projects: [],
  sprints: [],
  requirements: [],
  filteredSprints: [],
  filteredRequirements: [],
  taskTemplates: [],
  ownerUserId: "",
  userPat: "",
};

const OWNER_STORAGE_KEY = "yunxiao.ownerUserId";
const PAT_STORAGE_KEY = "yunxiao.userPat";

const elements = {
  templateForm: document.getElementById("templateForm"),
  userPat: document.getElementById("userPat"),
  templateName: document.getElementById("templateName"),
  templateTitle: document.getElementById("templateTitle"),
  templateProject: document.getElementById("templateProject"),
  templateSprint: document.getElementById("templateSprint"),
  templateRequirementSearch: document.getElementById("templateRequirementSearch"),
  templateRequirementStatus: document.getElementById("templateRequirementStatus"),
  templateRequirementSuggestions: document.getElementById("templateRequirementSuggestions"),
  templateRequirement: document.getElementById("templateRequirement"),
  templateMeta: document.getElementById("templateMeta"),
  templateParticipantConfig: document.getElementById("templateParticipantConfig"),
  templateMemberFilter: document.getElementById("templateMemberFilter"),
  templateMemberChoices: document.getElementById("templateMemberChoices"),
  templateSelectedMemberChoices: document.getElementById("templateSelectedMemberChoices"),
  templateParticipantHint: document.getElementById("templateParticipantHint"),
  templateFormResult: document.getElementById("templateFormResult"),
  participantGroupForm: document.getElementById("participantGroupForm"),
  participantGroupName: document.getElementById("participantGroupName"),
  participantGroupMemberFilter: document.getElementById("participantGroupMemberFilter"),
  participantGroupMemberChoices: document.getElementById("participantGroupMemberChoices"),
  participantGroupSelectedMembers: document.getElementById("participantGroupSelectedMembers"),
  participantGroupFormResult: document.getElementById("participantGroupFormResult"),
  participantGroupList: document.getElementById("participantGroupList"),
  participantGroupSaveButton: document.getElementById("participantGroupSaveButton"),
  participantGroupCancelEditButton: document.getElementById("participantGroupCancelEditButton"),
  participantSyncMeta: document.getElementById("participantSyncMeta"),
  refreshParticipantsBtn: document.getElementById("refreshParticipantsBtn"),
  sideDock: document.getElementById("sideDock"),
  templateList: document.getElementById("templateList"),
  templateListMeta: document.getElementById("templateListMeta"),
  templateDeleteResult: document.getElementById("templateDeleteResult"),
  reloadTemplatesBtn: document.getElementById("reloadTemplatesBtn"),
};

init();

function init() {
  state.ownerUserId = loadOwnerUserId();
  state.userPat = loadUserPat();
  if (elements.userPat) {
    elements.userPat.value = state.userPat;
    elements.userPat.addEventListener("change", handleUserPatChange);
    elements.userPat.addEventListener("blur", handleUserPatChange);
  }

  elements.templateForm?.addEventListener("submit", createTaskTemplate);
  elements.templateProject?.addEventListener("change", handleProjectChange);
  elements.templateSprint?.addEventListener("change", handleSprintChange);
  elements.templateRequirementSearch?.addEventListener("input", handleRequirementSearch);
  elements.templateRequirementStatus?.addEventListener("change", handleRequirementSearch);
  elements.templateRequirement?.addEventListener("change", handleRequirementSelectChange);
  elements.templateMemberFilter?.addEventListener("input", renderTemplateMemberChoices);
  elements.reloadTemplatesBtn?.addEventListener("click", loadTaskTemplates);
  elements.participantGroupForm?.addEventListener("submit", saveParticipantGroup);
  elements.participantGroupCancelEditButton?.addEventListener("click", cancelParticipantGroupEdit);
  elements.participantGroupMemberFilter?.addEventListener("input", renderParticipantGroupMemberChoices);
  elements.refreshParticipantsBtn?.addEventListener("click", () => loadParticipantConfig({ forceSync: true }));

  revealSideDockIfLoggedIn();
  loadParticipantConfig();
  loadProjects();
  loadTaskTemplates();
  updateParticipantHint();
}

async function revealSideDockIfLoggedIn() {
  try {
    const ownerUserId = state.ownerUserId || "local-user";
    const data = await requestJson(`/api/user-binding?ownerUserId=${encodeURIComponent(ownerUserId)}`);
    elements.sideDock?.classList.toggle("is-hidden", !data.hasBinding);
  } catch {
    elements.sideDock?.classList.add("is-hidden");
  }
}

async function loadParticipantConfig({ forceSync = false } = {}) {
  if (forceSync && elements.refreshParticipantsBtn) {
    elements.refreshParticipantsBtn.disabled = true;
    elements.refreshParticipantsBtn.textContent = "正在更新...";
    elements.participantSyncMeta.textContent = "正在从云效更新参与者名单...";
  }
  try {
    const data = await requestJson(`/api/participants/config${forceSync ? "?forceSync=1" : ""}`);
    state.participantConfig = data.config || { departments: [], groups: [] };
    renderParticipantSyncMeta(data.sync);
    renderParticipantGroupList();
    renderParticipantConfig();
    renderParticipantGroupMemberChoices();
    renderParticipantGroupSelectedMembers();
    updateParticipantHint();
  } catch (error) {
    elements.templateParticipantConfig.textContent = error.message;
    renderParticipantSyncMeta({ warning: error.message });
  } finally {
    if (forceSync && elements.refreshParticipantsBtn) {
      elements.refreshParticipantsBtn.disabled = false;
      elements.refreshParticipantsBtn.textContent = "立即更新名单";
    }
  }
}

async function loadProjects() {
  if (!state.ownerUserId && !state.userPat) {
    elements.templateMeta.textContent = "请先回到新建任务页登录。";
    elements.templateProject.disabled = true;
    disableSelect(elements.templateSprint, "请先登录");
    disableSelect(elements.templateRequirement, "请先登录");
    setRequirementSearchDisabled(true, "请先登录");
    return;
  }

  elements.templateMeta.textContent = "正在加载项目配置...";
  elements.templateProject.disabled = true;
  disableSelect(elements.templateSprint, "请先选择项目");
  disableSelect(elements.templateRequirement, "请先选择项目");
  setRequirementSearchDisabled(true, "请先选择项目");

  try {
    const data = await requestJson("/api/projects");
    state.projects = data.items || [];
    renderProjectOptions();
    elements.templateMeta.textContent = `已加载 ${state.projects.length} 个项目。迭代可不预设；需求可直接搜索后关联。`;
  } catch (error) {
    elements.templateMeta.textContent = error.message;
    elements.templateProject.innerHTML = '<option value="">项目加载失败</option>';
  } finally {
    elements.templateProject.disabled = false;
  }
}

async function loadTaskTemplates() {
  elements.templateListMeta.textContent = "正在加载任务模板...";
  try {
    const data = await requestJson("/api/task-templates");
    state.taskTemplates = data.items || [];
    renderTaskTemplateList();
  } catch (error) {
    elements.templateListMeta.textContent = error.message;
    elements.templateList.innerHTML = "";
  }
}

function handleUserPatChange() {
  state.userPat = String(elements.userPat?.value || "").trim();
  if (elements.userPat) {
    elements.userPat.value = state.userPat;
  }
  saveUserPat(state.userPat);
  loadProjects();
}

function renderProjectOptions() {
  const previousValue = elements.templateProject.value;
  const options = [
    '<option value="">请选择项目</option>',
    ...state.projects.map(
      (project) =>
        `<option value="${escapeHtml(project.id)}">${escapeHtml(project.name)}</option>`,
    ),
  ];

  elements.templateProject.innerHTML = options.join("");
  if (state.projects.some((project) => project.id === previousValue)) {
    elements.templateProject.value = previousValue;
  }
}

async function handleProjectChange() {
  if (elements.templateRequirementSearch) {
    elements.templateRequirementSearch.value = "";
  }
  if (elements.templateRequirementStatus) {
    elements.templateRequirementStatus.value = "all";
  }
  await loadProjectDependencies(elements.templateProject.value);
}

function handleSprintChange() {
  renderRequirementOptions(elements.templateSprint.value);
}

function handleRequirementSearch() {
  renderRequirementOptions(elements.templateSprint.value);
}

function handleRequirementSelectChange() {
  const selectedRequirement = state.requirements.find(
    (item) => item.id === elements.templateRequirement.value,
  );
  if (selectedRequirement && elements.templateRequirementSearch) {
    elements.templateRequirementSearch.value = formatRequirementLabel(selectedRequirement);
  }
  renderRequirementSuggestions(state.filteredRequirements, false);
}

async function loadProjectDependencies(projectId) {
  if (!projectId) {
    state.sprints = [];
    state.requirements = [];
    state.filteredSprints = [];
    state.filteredRequirements = [];
    disableSelect(elements.templateSprint, "请先选择项目");
    disableSelect(elements.templateRequirement, "请先选择项目");
    setRequirementSearchDisabled(true, "请先选择项目");
    return;
  }

  elements.templateMeta.textContent = "正在加载迭代和需求...";
  elements.templateSprint.disabled = true;
  elements.templateRequirement.disabled = true;
  setRequirementSearchDisabled(true, "正在加载需求...");

  try {
    const [sprintsData, requirementsData] = await Promise.all([
      requestJson(`/api/sprints?spaceId=${encodeURIComponent(projectId)}`),
      requestJson(`/api/requirements?spaceId=${encodeURIComponent(projectId)}`),
    ]);

    state.sprints = sprintsData.items || [];
    state.requirements = requirementsData.items || [];
    state.filteredSprints = state.sprints.slice();
    renderSprintOptions();
    renderRequirementOptions("");
    updateTemplateMeta();
  } catch (error) {
    state.sprints = [];
    state.requirements = [];
    state.filteredSprints = [];
    state.filteredRequirements = [];
    disableSelect(elements.templateSprint, "迭代加载失败");
    disableSelect(elements.templateRequirement, "需求加载失败");
    setRequirementSearchDisabled(true, "需求加载失败");
    elements.templateMeta.textContent = error.message;
  }
}

function renderSprintOptions() {
  if (state.filteredSprints.length === 0) {
    disableSelect(elements.templateSprint, "当前项目下没有可选迭代");
    renderRequirementOptions("");
    return;
  }

  const options = ['<option value="">不预设迭代</option>'];
  for (const sprint of state.filteredSprints) {
    options.push(`<option value="${escapeHtml(sprint.id)}">${escapeHtml(sprint.name)}</option>`);
  }

  elements.templateSprint.innerHTML = options.join("");
  elements.templateSprint.disabled = false;
}

function renderRequirementOptions(selectedSprintId) {
  const previousRequirementId = elements.templateRequirement?.value || "";

  if (state.requirements.length === 0) {
    state.filteredRequirements = [];
    disableSelect(elements.templateRequirement, "当前项目下没有可选需求");
    setRequirementSearchDisabled(true, "当前项目下没有可选需求");
    renderRequirementSuggestions([], false);
    return;
  }

  setRequirementSearchDisabled(false, "搜索需求标题或编号");

  const keyword = String(elements.templateRequirementSearch?.value || "").trim().toLowerCase();
  const statusMode = elements.templateRequirementStatus?.value || "all";
  state.filteredRequirements = state.requirements
    .filter((item) => {
      if (!selectedSprintId) {
        return true;
      }
      const sprintId = item.raw?.sprint?.id || "";
      return sprintId === selectedSprintId;
    })
    .filter((item) => matchesRequirementStatus(item, statusMode))
    .filter((item) => {
      if (!keyword) {
        return true;
      }
      return formatRequirementLabel(item).toLowerCase().includes(keyword);
    });

  if (state.filteredRequirements.length === 0) {
    const isFilteredView = Boolean(keyword) || statusMode !== "all";
    const emptyText = isFilteredView
      ? "没有匹配的需求"
      : selectedSprintId
        ? "当前迭代下没有关联需求"
        : "当前项目下没有可选需求";
    disableSelect(elements.templateRequirement, emptyText);
    elements.templateRequirement.disabled = false;
    renderRequirementSuggestions([], isFilteredView);
    return;
  }

  const options = ['<option value="">不关联需求</option>'];
  for (const requirement of state.filteredRequirements) {
    options.push(
      `<option value="${escapeHtml(requirement.id)}">${escapeHtml(
        formatRequirementLabel(requirement),
      )}</option>`,
    );
  }

  elements.templateRequirement.innerHTML = options.join("");
  elements.templateRequirement.disabled = false;
  if (state.filteredRequirements.some((requirement) => requirement.id === previousRequirementId)) {
    elements.templateRequirement.value = previousRequirementId;
  }
  renderRequirementSuggestions(state.filteredRequirements, Boolean(keyword) || statusMode !== "all");
}

function renderRequirementSuggestions(requirements, shouldShow) {
  if (!elements.templateRequirementSuggestions) {
    return;
  }

  if (!shouldShow) {
    elements.templateRequirementSuggestions.innerHTML = "";
    return;
  }

  const visibleRequirements = requirements.slice(0, 30);
  const hiddenCount = Math.max(0, requirements.length - visibleRequirements.length);
  elements.templateRequirementSuggestions.innerHTML = visibleRequirements.length > 0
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

  elements.templateRequirementSuggestions
    .querySelectorAll("[data-requirement-id]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        const requirement = state.requirements.find(
          (item) => item.id === button.dataset.requirementId,
        );
        if (!requirement) {
          return;
        }
        elements.templateRequirement.value = requirement.id;
        if (elements.templateRequirementSearch) {
          elements.templateRequirementSearch.value = formatRequirementLabel(requirement);
        }
        renderRequirementOptions(elements.templateSprint.value);
        renderRequirementSuggestions([], false);
      });
    });
}

function setRequirementSearchDisabled(disabled, placeholder) {
  if (!elements.templateRequirementSearch) {
    return;
  }
  elements.templateRequirementSearch.disabled = disabled;
  elements.templateRequirementSearch.placeholder = placeholder;
  if (elements.templateRequirementStatus) {
    elements.templateRequirementStatus.disabled = disabled;
    if (disabled) {
      elements.templateRequirementStatus.value = "all";
    }
  }
  if (disabled) {
    elements.templateRequirementSearch.value = "";
    renderRequirementSuggestions([], false);
  }
}

function updateTemplateMeta() {
  const sprintText = `已加载 ${state.filteredSprints.length} 个可选迭代`;
  const requirementText = `${state.requirements.length} 条需求`;
  elements.templateMeta.textContent = `${sprintText}，${requirementText}。可只存项目，也可继续预设迭代和需求。`;
}

function renderParticipantConfig() {
  if (!state.participantConfig) {
    elements.templateParticipantConfig.textContent = "暂无参与者配置。";
    return;
  }

  const groups = state.participantConfig.groups || [];
  elements.templateParticipantConfig.innerHTML = `
    <div class="group-list">
      ${groups.length > 0
        ? groups
        .map((group) => {
          const memberNames = (group.members || []).map((member) => member.name).filter(Boolean);
          return `
            <div class="group-card">
              <div class="group-card-top">
                <label>
                  <input type="checkbox" data-group-id="${escapeHtml(group.id)}" />
                  <strong>${escapeHtml(group.name)}</strong>
                </label>
                <div class="group-card-actions">
                  <button class="secondary mini-button" type="button" data-edit-participant-group-id="${escapeHtml(group.id)}">修改</button>
                  <button class="secondary mini-button" type="button" data-delete-participant-group-id="${escapeHtml(group.id)}" data-delete-participant-group-name="${escapeHtml(group.name)}">删除</button>
                </div>
              </div>
              <div class="group-card-members">${escapeHtml(memberNames.join("、") || "暂无成员")}</div>
            </div>
          `;
        })
        .join("")
        : ""}
    </div>
  `;

  renderTemplateMemberChoices();
  renderSelectedTemplateMemberChoices();

  bindParticipantSelectionEvents();
  syncParticipantSelectionsToUI();
}

function renderTemplateMemberChoices() {
  if (!elements.templateMemberChoices) {
    return;
  }

  const keyword = String(elements.templateMemberFilter?.value || "").trim().toLowerCase();
  const shouldShowPeople = Boolean(keyword);

  elements.templateMemberChoices.classList.toggle("is-hidden", !shouldShowPeople);
  if (!shouldShowPeople) {
    elements.templateMemberChoices.innerHTML = "";
    return;
  }

  const people = collectPeopleOptions(state.participantConfig || { groups: [], departments: [] })
    .filter((person) => !state.selectedMemberUserIds.has(person.userId))
    .filter((person) => `${person.name} ${person.userId}`.toLowerCase().includes(keyword))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  elements.templateMemberChoices.innerHTML = people.length > 0
    ? people
      .map(
        (person) => `
          <label class="group-pill">
            <input type="checkbox" data-member-user-id="${escapeHtml(person.userId)}" />
            <span>${escapeHtml(person.name)}</span>
          </label>
        `,
      )
      .join("")
    : '<div class="hint">没有匹配的人员</div>';

  bindTemplateMemberChoiceEvents();
  syncParticipantSelectionsToUI();
}

function renderSelectedTemplateMemberChoices() {
  if (!elements.templateSelectedMemberChoices) {
    return;
  }

  const peopleByUserId = new Map(
    collectPeopleOptions(state.participantConfig || { groups: [], departments: [] })
      .map((person) => [person.userId, person]),
  );
  const selectedPeople = Array.from(state.selectedMemberUserIds)
    .map((userId) => peopleByUserId.get(userId))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  elements.templateSelectedMemberChoices.innerHTML = selectedPeople.length > 0
    ? selectedPeople
      .map(
        (person) => `
          <label class="group-pill selected-member-pill">
            <input type="checkbox" checked data-selected-member-user-id="${escapeHtml(person.userId)}" />
            <span>${escapeHtml(person.name)}</span>
          </label>
        `,
      )
      .join("")
    : '<div class="hint compact-empty-hint">未选择人员</div>';

  elements.templateSelectedMemberChoices
    .querySelectorAll("[data-selected-member-user-id]")
    .forEach((checkbox) => {
      checkbox.addEventListener("change", () => {
        const userId = String(checkbox.dataset.selectedMemberUserId || "").trim();
        if (userId && !checkbox.checked) {
          state.selectedMemberUserIds.delete(userId);
          renderTemplateMemberChoices();
          renderSelectedTemplateMemberChoices();
          syncParticipantSelectionsToUI();
          updateParticipantHint();
        }
      });
    });
}

function renderParticipantGroupList() {
  if (!elements.participantGroupList) {
    return;
  }

  const groups = state.participantConfig?.groups || [];
  elements.participantGroupList.innerHTML = groups.length > 0
    ? groups
      .map((group) => {
        const memberNames = (group.members || []).map((member) => member.name).filter(Boolean);
        return `
          <div class="group-card compact-group-card">
            <div class="group-card-top">
              <strong>${escapeHtml(group.name)}</strong>
              <div class="group-card-actions">
                <button class="secondary mini-button" type="button" data-edit-participant-group-id="${escapeHtml(group.id)}">修改</button>
                <button class="secondary mini-button" type="button" data-delete-participant-group-id="${escapeHtml(group.id)}" data-delete-participant-group-name="${escapeHtml(group.name)}">删除</button>
              </div>
            </div>
            <div class="group-card-members">${escapeHtml(memberNames.join("、") || "暂无成员")}</div>
          </div>
        `;
      })
      .join("")
    : '<div class="hint">还没有保存分组。勾选成员后点击“保存参与者分组”。</div>';

  bindParticipantGroupEditEvents(elements.participantGroupList);
  elements.participantGroupList.querySelectorAll("[data-delete-participant-group-id]").forEach((button) => {
    button.addEventListener("click", () => {
      deleteParticipantGroup(button.dataset.deleteParticipantGroupId, button.dataset.deleteParticipantGroupName);
    });
  });
}

function renderParticipantSyncMeta(sync = null) {
  if (!elements.participantSyncMeta) {
    return;
  }

  const participantSync = state.participantConfig?.participantSync || {};
  if (sync?.warning) {
    elements.participantSyncMeta.textContent = `云效参与者同步失败：${sync.warning}`;
    return;
  }

  const count = Number(participantSync.count || 0);
  const lastSyncedAt = participantSync.lastSyncedAt
    ? new Date(participantSync.lastSyncedAt).toLocaleString("zh-CN")
    : "";
  if (sync?.reason === "missing-token") {
    const existingCount = count ? `云效参与者：${count} 人，` : "";
    elements.participantSyncMeta.textContent = `${existingCount}未刷新：没有可用的个人访问令牌。请回首页重新登录${lastSyncedAt ? `；上次同步：${lastSyncedAt}` : ""}。`;
    return;
  }
  if (!count) {
    elements.participantSyncMeta.textContent = "还没有云效参与者名单，请点击“立即更新名单”。";
    return;
  }

  const skippedText = sync?.ok ? "已更新" : "已加载本地名单";
  elements.participantSyncMeta.textContent = `云效参与者：${count} 人，${skippedText}${lastSyncedAt ? `，上次同步：${lastSyncedAt}` : ""}。`;
}

function bindParticipantSelectionEvents() {
  elements.templateParticipantConfig.querySelectorAll("[data-group-id]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      toggleSetValue(state.selectedGroupIds, checkbox.dataset.groupId, checkbox.checked);
      updateParticipantHint();
    });
  });

  bindParticipantGroupEditEvents(elements.templateParticipantConfig);
  elements.templateParticipantConfig.querySelectorAll("[data-delete-participant-group-id]").forEach((button) => {
    button.addEventListener("click", () => {
      deleteParticipantGroup(button.dataset.deleteParticipantGroupId, button.dataset.deleteParticipantGroupName);
    });
  });

}

function bindParticipantGroupEditEvents(container) {
  container?.querySelectorAll("[data-edit-participant-group-id]").forEach((button) => {
    button.addEventListener("click", () => editParticipantGroup(button.dataset.editParticipantGroupId));
  });
}

function bindTemplateMemberChoiceEvents() {
  elements.templateMemberChoices?.querySelectorAll("[data-member-user-id]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      toggleSetValue(state.selectedMemberUserIds, checkbox.dataset.memberUserId, checkbox.checked);
      if (checkbox.checked && elements.templateMemberFilter) {
        elements.templateMemberFilter.value = "";
      }
      renderTemplateMemberChoices();
      renderSelectedTemplateMemberChoices();
      syncParticipantSelectionsToUI();
      updateParticipantHint();
    });
  });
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
    elements.templateParticipantHint.textContent = "";
    elements.templateParticipantHint.classList.add("is-hidden");
    return;
  }

  elements.templateParticipantHint.classList.remove("is-hidden");
  elements.templateParticipantHint.textContent = `当前模板将默认带入：${buildParticipantDetail()}`;
}

function buildParticipantDetail() {
  if (!state.participantConfig) {
    return "已选择参与者";
  }

  const groupNames = (state.participantConfig.groups || [])
    .filter((group) => state.selectedGroupIds.has(group.id))
    .map((group) => group.name);

  const memberNames = collectPeopleOptions(state.participantConfig)
    .filter((person) => state.selectedMemberUserIds.has(person.userId))
    .map((person) => person.name);

  const names = [...groupNames, ...memberNames];
  return names.length > 0 ? names.join("、") : "已选择参与者";
}

function syncParticipantSelectionsToUI() {
  elements.templateParticipantConfig.querySelectorAll("[data-group-id]").forEach((checkbox) => {
    checkbox.checked = state.selectedGroupIds.has(checkbox.dataset.groupId);
  });

  elements.templateMemberChoices.querySelectorAll("[data-member-user-id]").forEach((checkbox) => {
    checkbox.checked = state.selectedMemberUserIds.has(checkbox.dataset.memberUserId);
  });

  elements.templateSelectedMemberChoices?.querySelectorAll("[data-selected-member-user-id]").forEach((checkbox) => {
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

  for (const department of config.departments || []) {
    for (const member of department.extraMembers || []) {
      addMember(member);
    }
  }

  return people;
}

function renderParticipantGroupMemberChoices() {
  if (!elements.participantGroupMemberChoices) {
    return;
  }

  const keyword = String(elements.participantGroupMemberFilter?.value || "").trim().toLowerCase();
  if (!keyword) {
    elements.participantGroupMemberChoices.innerHTML = "";
    elements.participantGroupMemberChoices.classList.add("is-hidden");
    return;
  }

  const people = collectPeopleOptions(state.participantConfig || { groups: [], departments: [] })
    .filter((person) => !keyword || `${person.name} ${person.userId}`.toLowerCase().includes(keyword))
    .filter((person) => !state.participantGroupSelectedMemberUserIds.has(person.userId))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  elements.participantGroupMemberChoices.innerHTML = people.length > 0
    ? people
      .map(
        (person) => `
          <label class="group-pill">
            <input type="checkbox" data-participant-group-member-id="${escapeHtml(person.userId)}" />
            <span>${escapeHtml(person.name)}</span>
          </label>
        `,
      )
      .join("")
    : '<div class="hint">暂无可选成员。可以先保留企微权限位置，后续接入组织架构后会自动丰富这里。</div>';
  elements.participantGroupMemberChoices.classList.remove("is-hidden");
  bindParticipantGroupMemberChoiceEvents();
}

function bindParticipantGroupMemberChoiceEvents() {
  elements.participantGroupMemberChoices?.querySelectorAll("[data-participant-group-member-id]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      if (!checkbox.checked) {
        return;
      }
      const userId = String(checkbox.dataset.participantGroupMemberId || "").trim();
      if (userId) {
        state.participantGroupSelectedMemberUserIds.add(userId);
      }
      if (elements.participantGroupMemberFilter) {
        elements.participantGroupMemberFilter.value = "";
      }
      elements.participantGroupMemberChoices.innerHTML = "";
      elements.participantGroupMemberChoices.classList.add("is-hidden");
      renderParticipantGroupSelectedMembers();
      setParticipantGroupFormResult("", "");
    });
  });
}

function renderParticipantGroupSelectedMembers() {
  if (!elements.participantGroupSelectedMembers) {
    return;
  }

  const peopleByUserId = new Map(
    collectPeopleOptions(state.participantConfig || { groups: [], departments: [] })
      .map((person) => [person.userId, person]),
  );
  const selectedPeople = Array.from(state.participantGroupSelectedMemberUserIds)
    .map((userId) => peopleByUserId.get(userId))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  elements.participantGroupSelectedMembers.innerHTML = selectedPeople.length > 0
    ? selectedPeople
      .map(
        (person) => `
          <label class="group-pill selected-member-pill">
            <input type="checkbox" checked data-selected-participant-group-member-id="${escapeHtml(person.userId)}" />
            <span>${escapeHtml(person.name)}</span>
          </label>
        `,
      )
      .join("")
    : '<div class="hint compact-empty-hint">未选择成员</div>';

  elements.participantGroupSelectedMembers
    .querySelectorAll("[data-selected-participant-group-member-id]")
    .forEach((checkbox) => {
      checkbox.addEventListener("change", () => {
        const userId = String(checkbox.dataset.selectedParticipantGroupMemberId || "").trim();
        if (userId && !checkbox.checked) {
          state.participantGroupSelectedMemberUserIds.delete(userId);
          renderParticipantGroupSelectedMembers();
        }
      });
    });
}

function editParticipantGroup(groupId) {
  const group = (state.participantConfig?.groups || []).find((item) => item.id === groupId);
  if (!group) {
    setParticipantGroupFormResult("error", "没有找到要修改的分组。");
    return;
  }

  state.editingParticipantGroupId = group.id;
  elements.participantGroupName.value = group.name;
  state.participantGroupSelectedMemberUserIds = new Set(
    (group.members || [])
      .map((member) => String(member?.resolution?.userId || member?.userId || "").trim())
      .filter(Boolean),
  );
  elements.participantGroupMemberFilter.value = "";
  renderParticipantGroupMemberChoices();
  renderParticipantGroupSelectedMembers();
  updateParticipantGroupFormMode();
  setParticipantGroupFormResult("", "");
  elements.participantGroupName.focus();
}

function cancelParticipantGroupEdit() {
  resetParticipantGroupForm();
  setParticipantGroupFormResult("", "");
}

function resetParticipantGroupForm() {
  state.editingParticipantGroupId = "";
  elements.participantGroupForm?.reset();
  state.participantGroupSelectedMemberUserIds.clear();
  renderParticipantGroupSelectedMembers();
  renderParticipantGroupMemberChoices();
  updateParticipantGroupFormMode();
}

function updateParticipantGroupFormMode() {
  const isEditing = Boolean(state.editingParticipantGroupId);
  if (elements.participantGroupSaveButton) {
    elements.participantGroupSaveButton.textContent = isEditing ? "保存修改" : "保存参与者分组";
  }
  elements.participantGroupCancelEditButton?.classList.toggle("is-hidden", !isEditing);
}

async function saveParticipantGroup(event) {
  event.preventDefault();
  setParticipantGroupFormResult("", "");

  const name = String(elements.participantGroupName?.value || "").trim();
  const memberUserIds = Array.from(state.participantGroupSelectedMemberUserIds);
  const editingGroupId = state.editingParticipantGroupId;

  if (!name) {
    setParticipantGroupFormResult("error", "请填写分组名称。");
    elements.participantGroupName?.focus();
    return;
  }

  if (memberUserIds.length === 0) {
    setParticipantGroupFormResult("error", "请至少选择一个成员。");
    return;
  }

  setParticipantGroupFormResult("pending", `正在保存参与者分组，共 ${memberUserIds.length} 人...`);
  try {
    await requestJson(
      editingGroupId
        ? `/api/participant-groups/${encodeURIComponent(editingGroupId)}`
        : "/api/participant-groups",
      {
        method: editingGroupId ? "PUT" : "POST",
        body: JSON.stringify({ name, memberUserIds }),
      },
    );
    resetParticipantGroupForm();
    await loadParticipantConfig();
    setParticipantGroupFormResult(
      "success",
      `参与者分组“${name}”已${editingGroupId ? "修改" : "保存"}，共 ${memberUserIds.length} 人。`,
    );
  } catch (error) {
    setParticipantGroupFormResult("error", error.message);
  }
}

async function deleteParticipantGroup(groupId, groupName) {
  setParticipantGroupFormResult("", "");
  if (!window.confirm(`确定删除参与者分组“${groupName}”吗？已使用这个分组的任务模板会自动移除该分组。`)) {
    return;
  }

  try {
    await requestJson(`/api/participant-groups/${encodeURIComponent(groupId)}`, {
      method: "DELETE",
    });
    if (state.editingParticipantGroupId === groupId) {
      resetParticipantGroupForm();
    }
    state.selectedGroupIds.delete(groupId);
    await loadParticipantConfig();
    await loadTaskTemplates();
  } catch (error) {
    setParticipantGroupFormResult("error", error.message);
  }
}

async function createTaskTemplate(event) {
  event.preventDefault();
  setTaskTemplateFormResult("", "");

  const name = elements.templateName.value.trim();
  const title = elements.templateTitle.value.trim();
  const spaceId = elements.templateProject.value;
  const sprintId = elements.templateSprint.value;
  const requirementId = elements.templateRequirement.value;
  const description = "";

  if (!name) {
    setTaskTemplateFormResult("error", "请填写模板名称。");
    return;
  }

  if (!spaceId) {
    setTaskTemplateFormResult("error", "请先选择项目。");
    return;
  }

  const project = state.projects.find((item) => item.id === spaceId);
  const sprint = state.filteredSprints.find((item) => item.id === sprintId) || null;
  const requirement =
    state.filteredRequirements.find((item) => item.id === requirementId) ||
    state.requirements.find((item) => item.id === requirementId) ||
    null;

  setTaskTemplateFormResult("pending", "正在保存任务模板...");

  try {
    await requestJson("/api/task-templates", {
      method: "POST",
      body: JSON.stringify({
        name,
        title,
        spaceId,
        spaceName: project?.name || "",
        sprintId,
        sprintName: sprint?.name || "",
        requirementId,
        requirementLabel: requirement ? formatRequirementLabel(requirement) : "",
        description,
        departmentIds: [],
        groupIds: Array.from(state.selectedGroupIds),
        memberUserIds: Array.from(state.selectedMemberUserIds),
      }),
    });

    setTaskTemplateFormResult("success", `任务模板“${name}”已保存。`);
    resetTaskTemplateForm();
    await loadTaskTemplates();
  } catch (error) {
    setTaskTemplateFormResult("error", error.message);
  }
}

function renderTaskTemplateList() {
  elements.templateListMeta.textContent = `当前共 ${state.taskTemplates.length} 个任务模板。`;

  if (state.taskTemplates.length === 0) {
    elements.templateList.innerHTML = '<div class="template-empty">还没有任务模板，可以先在上方新增一个。</div>';
    return;
  }

  const projectNames = new Map(state.projects.map((item) => [item.id, item.name]));
  elements.templateList.innerHTML = state.taskTemplates
    .map((template) => {
      const projectName = template.spaceName || projectNames.get(template.spaceId) || template.spaceId || "-";
      const sprintName = template.sprintName || template.sprintId || "未预设";
      const requirementName = template.requirementLabel || template.requirementId || "未关联";
      const participantText = describeTaskTemplateParticipants(template);

      return `
        <article class="template-card">
          <div class="template-card-head">
            <div>
              <strong>${escapeHtml(template.name)}</strong>
              <div class="hint">模板 ID：${escapeHtml(template.id)}</div>
            </div>
            <div class="template-card-actions">
              ${
                template.isSystem
                  ? '<button class="secondary" type="button" disabled>默认模板保留</button>'
                  : `<button class="secondary" type="button" data-delete-task-template-id="${escapeHtml(template.id)}" data-delete-task-template-name="${escapeHtml(template.name)}">删除模板</button>`
              }
            </div>
          </div>

          <div class="template-meta-grid task-meta">
            <span>任务标题：${escapeHtml(template.title || "未预设")}</span>
            <span>项目：${escapeHtml(projectName)}</span>
            <span>迭代：${escapeHtml(sprintName)}</span>
            <span>需求：${escapeHtml(requirementName)}</span>
          </div>

          <div class="template-participants hint">默认参与者：${escapeHtml(participantText)}</div>
        </article>
      `;
    })
    .join("");

  elements.templateList.querySelectorAll("[data-delete-task-template-id]").forEach((button) => {
    button.addEventListener("click", () => {
      deleteTaskTemplate(button.dataset.deleteTaskTemplateId, button.dataset.deleteTaskTemplateName);
    });
  });
}

async function deleteTaskTemplate(templateId, templateName) {
  setTaskTemplateDeleteResult("", "");
  if (!window.confirm(`确定删除任务模板“${templateName}”吗？`)) {
    return;
  }

  try {
    await requestJson(`/api/task-templates/${encodeURIComponent(templateId)}`, {
      method: "DELETE",
    });
    setTaskTemplateDeleteResult("success", `任务模板“${templateName}”已删除。`);
    await loadTaskTemplates();
  } catch (error) {
    setTaskTemplateDeleteResult("error", error.message);
  }
}

function describeTaskTemplateParticipants(template) {
  if (!state.participantConfig) {
    return "默认不带参与者";
  }

  const groupNames = new Map(
    (state.participantConfig.groups || []).map((group) => [group.id, group.name]),
  );
  const memberNames = new Map(
    collectPeopleOptions(state.participantConfig).map((person) => [person.userId, person.name]),
  );

  const names = [];
  for (const groupId of template.groupIds || []) {
    names.push(groupNames.get(groupId) || groupId);
  }
  for (const userId of template.memberUserIds || []) {
    names.push(memberNames.get(userId) || userId);
  }

  return names.length > 0 ? names.join("、") : "默认不带参与者";
}

function resetTaskTemplateForm() {
  elements.templateForm.reset();
  state.sprints = [];
  state.requirements = [];
  state.filteredSprints = [];
  state.filteredRequirements = [];
  state.selectedGroupIds = new Set();
  state.selectedMemberUserIds = new Set();
  if (elements.templateMemberFilter) {
    elements.templateMemberFilter.value = "";
  }
  renderProjectOptions();
  disableSelect(elements.templateSprint, "请先选择项目");
  disableSelect(elements.templateRequirement, "请先选择项目");
  setRequirementSearchDisabled(true, "请先选择项目");
  elements.templateProject.disabled = false;
  elements.templateMeta.textContent = `已加载 ${state.projects.length} 个项目。迭代可不预设；需求可直接搜索后关联。`;
  renderTemplateMemberChoices();
  renderSelectedTemplateMemberChoices();
  syncParticipantSelectionsToUI();
  updateParticipantHint();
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

function isRequirementDoneStatus(statusText) {
  const normalized = String(statusText || "").trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  if (/待完成|未完成/.test(normalized)) {
    return false;
  }
  return /已完成|完成$|done|closed|close|resolved|已关闭|归档/.test(normalized);
}

function matchesRequirementStatus(item, mode) {
  if (!mode || mode === "all") {
    return true;
  }

  const statusText = getRequirementStatusText(item);
  const normalized = statusText.toLowerCase();
  if (mode === "open") {
    return !isRequirementDoneStatus(statusText);
  }
  if (!normalized) {
    return false;
  }
  if (mode === "todo") {
    return /待处理|待办|todo|open|new/.test(normalized);
  }
  if (mode === "progress") {
    return /进行|处理中|in.?progress|doing/.test(normalized);
  }
  if (mode === "acceptance") {
    return /验收|待验证|待确认|review/.test(normalized);
  }
  if (mode === "done") {
    return isRequirementDoneStatus(statusText);
  }
  return true;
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

function loadUserPat() {
  try {
    return String(window.localStorage.getItem(PAT_STORAGE_KEY) || "").trim();
  } catch {
    return "";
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

function setTaskTemplateFormResult(type, message) {
  elements.templateFormResult.className = type ? `result ${type}` : "result";
  elements.templateFormResult.textContent = message || "";
}

function setTaskTemplateDeleteResult(type, message) {
  elements.templateDeleteResult.className = type ? `result ${type}` : "result";
  elements.templateDeleteResult.textContent = message || "";
}

function setParticipantGroupFormResult(type, message) {
  if (!elements.participantGroupFormResult) {
    return;
  }
  elements.participantGroupFormResult.className = type ? `result ${type}` : "result";
  elements.participantGroupFormResult.textContent = message || "";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}




