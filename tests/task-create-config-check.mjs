import assert from "node:assert/strict";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  normalizeDomain,
  orderApiAttemptsForDomain,
  resolveYunxiaoDomain,
} from "../src/yunxiao-client.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const templatePage = await fs.readFile(path.join(repoRoot, "public", "task-templates.html"), "utf8");
const templatePageScript = await fs.readFile(path.join(repoRoot, "public", "task-templates.js"), "utf8");
const mainPage = await fs.readFile(path.join(repoRoot, "public", "index.html"), "utf8");
const mainPageScript = await fs.readFile(path.join(repoRoot, "public", "app.js"), "utf8");
const mainStyles = await fs.readFile(path.join(repoRoot, "public", "styles.css"), "utf8");
const worklogPage = await fs.readFile(path.join(repoRoot, "public", "worklog-templates.html"), "utf8");
const worklogRecordsPage = await fs.readFile(path.join(repoRoot, "public", "worklog-records.html"), "utf8");
const worklogRecordsScript = await fs.readFile(path.join(repoRoot, "public", "worklog-records.js"), "utf8");
const worklogReminderPage = await fs.readFile(path.join(repoRoot, "public", "worklog-reminder.html"), "utf8");
const worklogReminderScript = await fs.readFile(path.join(repoRoot, "public", "worklog-reminder.js"), "utf8");
const packageJson = JSON.parse(await fs.readFile(path.join(repoRoot, "package.json"), "utf8"));
const dailyLauncher = await fs.readFile(path.join(repoRoot, "启动云效助手.cmd"), "utf8");
const restartLauncher = await fs.readFile(path.join(repoRoot, "重启云效助手.cmd"), "utf8");
const hiddenLauncher = await fs.readFile(path.join(repoRoot, "start-hidden.vbs"), "utf8");
const trayLauncher = await fs.readFile(path.join(repoRoot, "start-tray.vbs"), "utf8");
const trayScript = await fs.readFile(path.join(repoRoot, "tray.ps1"), "utf8");
const localStartScript = await fs.readFile(path.join(repoRoot, "scripts", "start-local.mjs"), "utf8");
const portableBuildScript = await fs.readFile(path.join(repoRoot, "scripts", "build-portable-dist.mjs"), "utf8");
const desktopMainScript = await fs.readFile(path.join(repoRoot, "desktop", "main.cjs"), "utf8");
const desktopBuildScript = await fs.readFile(path.join(repoRoot, "scripts", "build-desktop.mjs"), "utf8");
const serverScript = await fs.readFile(path.join(repoRoot, "src", "server.mjs"), "utf8");
const tutorialScript = await fs.readFile(path.join(repoRoot, "public", "tutorial.js"), "utf8");
const tutorialAssetText = (await Promise.all([
  "pat-step-1-profile.svg",
  "pat-step-2-new-token.svg",
  "pat-step-3-permissions.svg",
  "pat-step-4-copy.svg",
].map((filename) => fs.readFile(path.join(repoRoot, "public", "assets", "tutorial-clean", filename), "utf8")))).join("\n");
const participantRequirements = await fs.readFile(path.join(repoRoot, "docs", "participant-groups-requirements.md"), "utf8");
assert.match(tutorialScript, /pat-step-1-profile\.svg/);
assert.match(tutorialScript, /pat-step-2-new-token\.svg/);
assert.match(tutorialScript, /pat-step-3-permissions\.svg/);
assert.match(tutorialScript, /pat-step-4-copy\.svg/);
assert.match(tutorialScript, /“组织管理”“项目协作”“效能洞察”三项权限设为“读写”/);
assert.doesNotMatch(tutorialScript, /pat-update-step-/);
assert.doesNotMatch(tutorialAssetText, /pt-[A-Za-z0-9_-]{10,}/);
assert.match(participantRequirements, /不保存真实成员姓名、账号、部门或内部 ID/);
assert.match(templatePageScript, /"x-owner-user-id": state\.ownerUserId/);
assert.match(templatePageScript, /data-edit-participant-group-id/);
assert.match(templatePageScript, /method: editingGroupId \? "PUT" : "POST"/);
assert.match(templatePageScript, /未刷新：没有可用的个人访问令牌/);
assert.match(templatePage, /id="refreshParticipantsBtn"/);
assert.match(templatePage, /id="templateTitle"/);
assert.match(templatePageScript, /const title = elements\.templateTitle\.value\.trim\(\)/);
assert.match(templatePageScript, /forceSync \? "\?forceSync=1" : ""/);
assert.doesNotMatch(mainPage, /id="ownerUserId"/);
assert.doesNotMatch(mainPage, /id="profileMemberSearch"/);
assert.doesNotMatch(mainPage, /createTaskRequirementStatus/);
assert.match(mainPage, /需求（选填）/);
assert.doesNotMatch(mainPageScript, /createTaskRequirementStatus|matchesRequirementStatus/);
assert.doesNotMatch(mainPageScript, /当前账号暂无任务模板/);
assert.match(mainPageScript, /if \(!selectedSprintId\)[\s\S]*请先选择迭代/);
assert.doesNotMatch(mainPage, /展开分组和单人补充|已选单人|本次新建任务将自动带入的参与者/);
assert.match(mainPage, /participant-picker[\s\S]*搜索参与者[\s\S]*已保存分组[\s\S]*已选参与者/);
assert.match(mainPageScript, /data-group-member-toggle/);
assert.match(mainPageScript, /classList\.toggle\("is-expanded", expanded\)/);
assert.match(mainPageScript, /if \(template\.title\)[\s\S]*createTaskTitle\.value = template\.title/);
assert.match(mainPageScript, /collectSelectedParticipantPeople\(\)[\s\S]*selectedMemberChoices/);
assert.match(mainPage, /id="sideDock" class="side-dock is-hidden"/);
assert.match(mainPage, /id="wecomAibotPanel"/);
assert.match(mainPage, /id="saveWecomAibotBtn"/);
assert.match(mainPageScript, /addEventListener\("click", bindWecomAibot\)/);
assert.match(mainStyles, /\.side-dock:hover/);
assert.match(mainStyles, /translateX\(calc\(100% - 22px\)\)/);
assert.match(mainPage, /id="bindProfileBtn"[^>]*>登录</);
assert.match(templatePage, /id="sideDock" class="side-dock side-dock-compact is-hidden"/);
assert.match(worklogPage, /id="sideDock" class="side-dock side-dock-compact is-hidden"/);
assert.match(worklogPage, /先推送提醒，再打开保留 2 分钟的今日工时窗口/);
assert.match(worklogRecordsPage, /id="worklogDayGrid"/);
assert.match(worklogRecordsPage, /标记为请假或节假日/);
assert.match(worklogRecordsPage, /data-day-status="leave"/);
assert.match(worklogRecordsPage, /data-day-status="holiday"/);
assert.match(worklogRecordsPage, /data-day-status="workday"/);
assert.match(worklogRecordsPage, /id="loadWorklogTasksBtn"/);
assert.match(worklogRecordsScript, /\/api\/worklog-history\?days=30/);
assert.match(worklogRecordsScript, /\/api\/worklog-day-submit/);
assert.match(worklogRecordsScript, /\/api\/worklog-day-status/);
assert.match(worklogRecordsScript, /\["missing", "workday"\]\.includes\(day\.status\)/);
const selectDaySource = worklogRecordsScript.slice(
  worklogRecordsScript.indexOf("function selectDay"),
  worklogRecordsScript.indexOf("async function loadDayDraft"),
);
assert.doesNotMatch(selectDaySource, /\/api\/worklog-day-draft/);
assert.match(worklogRecordsScript, /async function loadDayDraft\(\)[\s\S]*\/api\/worklog-day-draft/);
assert.match(worklogReminderPage, /id="averageWorklogBtn"/);
assert.match(worklogReminderPage, /id="remainingHours"/);
assert.match(worklogReminderPage, /id="popupCountdown"/);
assert.match(worklogReminderScript, /window\.close\(\)/);
assert.match(worklogReminderScript, /setResult\("success"[\s\S]*工时提交成功，正在关闭窗口[\s\S]*window\.close\(\)/);
assert.match(serverScript, /await trySendConfiguredWorklogReminder\([\s\S]*openWorklogReminderPopup/);
const {
  calculatePopupBounds,
  distributeEvenHours,
  POPUP_LIFETIME_MS,
} = await import("../public/worklog-reminder.js");
assert.equal(POPUP_LIFETIME_MS, 2 * 60 * 1000);
assert.deepEqual(
  calculatePopupBounds({ availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1136 }),
  { width: 499, height: 454, left: 1409, top: 670 },
);
assert.deepEqual(distributeEvenHours(8, 3), [2.66, 2.66, 2.68]);
assert.equal(distributeEvenHours(7.5, 4).reduce((sum, hours) => sum + hours, 0), 7.5);
assert.match(mainPageScript, /const LOCAL_OWNER_USER_ID = "local-user"/);
assert.equal(packageJson.scripts.start, "node scripts/start-local.mjs");
assert.equal(packageJson.scripts.postinstall, "node node_modules/electron/install.js");
assert.match(dailyLauncher, /start-hidden\.vbs/);
assert.match(hiddenLauncher, /start-local\.cmd/);
assert.match(hiddenLauncher, /start-tray\.vbs/);
assert.match(trayLauncher, /tray\.ps1/);
assert.match(trayScript, /System\.Windows\.Forms\.NotifyIcon/);
assert.match(trayScript, /打开云效助手/);
assert.match(localStartScript, /process\.env\.APP_WINDOW_MODE \|\|= "1"/);
assert.match(localStartScript, /process\.env\.APP_PID_FILE \|\|=/);
assert.match(localStartScript, /probeExistingAssistant/);
assert.match(portableBuildScript, /const readonlyConfigFiles = \[\]/);
assert.equal(packageJson.scripts["build:desktop"], "node scripts/build-desktop.mjs");
assert.match(desktopMainScript, /new BrowserWindow/);
assert.match(desktopMainScript, /new Tray/);
assert.match(desktopMainScript, /setWindowOpenHandler[\s\S]*openAuxiliaryWindow\(url\)/);
assert.match(desktopMainScript, /async function ensureMainWindow\(\)[\s\S]*mainWindow = createWindow\(\{ show: false \}\)[\s\S]*loadURL\(baseUrl\)/);
assert.match(desktopMainScript, /async function verifyWindowLifecycle\(\)[\s\S]*mainWindow\.destroy\(\)[\s\S]*openAuxiliaryWindow\(`\$\{baseUrl\}\/tutorial\.html\?guide=pat`/);
assert.match(desktopMainScript, /nativeImage\.createFromDataURL\(APP_ICON_DATA_URL\)/);
assert.match(desktopMainScript, /app\.getFileIcon\(process\.execPath/);
assert.match(desktopMainScript, /appIcon\.isEmpty\(\)/);
assert.match(desktopMainScript, /--background/);
assert.match(desktopMainScript, /--smoke-test/);
assert.match(desktopMainScript, /test-cn-shenzhen\.devops\.aliyuncs\.com/);
assert.match(desktopBuildScript, /云效助手\.exe/);
assert.match(desktopBuildScript, /process\.env\.YUNXIAO_DESKTOP_OUTPUT_DIR/);
assert.doesNotMatch(desktopBuildScript, /config[\\/]participant-groups|config[\\/]projects\.json/);
assert.match(restartLauncher, /scripts\/start-local\.mjs/);
assert.match(serverScript, /globalThis\.__yunxiaoOpenDesktopWindow/);
assert.match(serverScript, /process\.env\.APP_STARTUP_TARGET/);
assert.match(serverScript, /`--app=\$\{targetUrl\}`/);
assert.match(serverScript, /edgeArgs\.push\("--window-size=500,450"\)/);
assert.match(serverScript, /openAssistantPage\(targetUrl, \{ reminderPopup: true \}\)/);
assert.match(serverScript, /url\.pathname === "\/worklog-reminder\.html"/);
assert.match(serverScript, /url\.pathname === "\/worklog-reminder\.js"/);
assert.match(serverScript, /url\.pathname === "\/worklog-records\.html"/);
assert.match(serverScript, /url\.pathname === "\/api\/worklog-history"/);
assert.match(serverScript, /url\.pathname === "\/api\/worklog-day-status"/);
assert.doesNotMatch(serverScript, /PARTICIPANT_SYNC_INTERVAL_MS/);
assert.doesNotMatch(serverScript, /participant startup sync/);
assert.equal(normalizeDomain("your-domain.devops.aliyuncs.com"), "openapi-rdc.aliyuncs.com");
assert.doesNotMatch(await fs.readFile(path.join(repoRoot, "src", "yunxiao-client.mjs"), "utf8"), /替换为云效组织ID/);
assert.equal(normalizeDomain("test-cn-shenzhen.devops.aliyuncs.com"), "test-cn-shenzhen.devops.aliyuncs.com");
assert.equal(normalizeDomain("example-cn-shanghai.devops.aliyuncs.com"), "example-cn-shanghai.devops.aliyuncs.com");
assert.deepEqual(
  orderApiAttemptsForDomain("example-cn-shanghai.devops.aliyuncs.com", [
    { pathname: "/oapi/v1/projex/organizations/org-1/projects:search" },
    { pathname: "/oapi/v1/projex/projects:search" },
    { pathname: "/organization/org-1/listProjects" },
  ]).map((attempt) => attempt.pathname),
  ["/oapi/v1/projex/projects:search"],
);
assert.equal(
  resolveYunxiaoDomain({
    environmentDomain: "example-cn-shanghai.devops.aliyuncs.com",
    bindingDomain: "openapi-rdc.aliyuncs.com",
  }),
  "example-cn-shanghai.devops.aliyuncs.com",
);
assert.equal(
  resolveYunxiaoDomain({
    environmentDomain: "openapi-rdc.aliyuncs.com",
    bindingDomain: "example-cn-shanghai.devops.aliyuncs.com",
  }),
  "example-cn-shanghai.devops.aliyuncs.com",
);
const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "yunxiao-task-fields-"));
const port = await getFreePort();
const nativeFetch = globalThis.fetch;
const createRequests = [];
const fieldConfigRequests = [];
const projectListTokens = [];
const sprintListTokens = [];
const participantSyncTokens = [];
const effortRequests = [];
let runningServer = null;
let shutdownServer = null;

process.env.PORT = String(port);
process.env.AUTO_OPEN_BROWSER = "0";
process.env.APP_DATA_DIR = dataDir;
process.env.APP_RESOURCE_DIR = repoRoot;
process.env.YUNXIAO_DOMAIN = "openapi-rdc.aliyuncs.com";
process.env.YUNXIAO_PAT = "";
process.env.YUNXIAO_ORGANIZATION_ID = "org-1";
process.env.YUNXIAO_OUTPUT_DIR = "artifacts";

await fs.mkdir(path.join(dataDir, "config"), { recursive: true });
await fs.writeFile(
  path.join(dataDir, "config", "user-bindings.json"),
  `${JSON.stringify({
    items: [
      {
        ownerUserId: "tester@example.com",
        pat: "test-bound-user-pat",
        domain: "openapi-rdc.aliyuncs.com",
        yunxiaoUserId: "user-owner",
        resolvedOrganizationId: "org-1",
      },
    ],
  }, null, 2)}\n`,
  "utf8",
);
const participantConfigPath = path.join(
  dataDir,
  "config",
  "participant-groups.202604.resolved.json",
);
await fs.writeFile(
  participantConfigPath,
  `${JSON.stringify({
    participantSync: { idSourceVersion: 2 },
    departments: [
      {
        id: "test-department",
        name: "Test",
        extraMembers: [
          { name: "Alice", resolution: { status: "matched", userId: "user-alice" } },
          { name: "Bob", resolution: { status: "matched", userId: "user-bob" } },
        ],
      },
    ],
    groups: [
      {
        id: "group-existing",
        name: "Old group",
        members: [
          { name: "Alice", resolution: { status: "matched", userId: "user-alice" } },
        ],
      },
    ],
  }, null, 2)}\n`,
  "utf8",
);

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input instanceof URL ? input.href : typeof input === "string" ? input : input.url);
  if (url.hostname !== "openapi-rdc.aliyuncs.com") {
    return nativeFetch(input, init);
  }

  const method = String(init.method || "GET").toUpperCase();
  const pathname = url.pathname;
  const projectId = pathname.match(/\/projects\/([^/]+)\/workitemTypes/)?.[1] || "";

  if (method === "GET" && pathname === "/oapi/v1/platform/user") {
    const token = init.headers?.["x-yunxiao-token"] || "";
    return token === "test-invalid-user-pat"
      ? jsonResponse(401, { errorCode: "InvalidToken", errorMessage: "Invalid token." })
      : jsonResponse(200, { id: "user-owner", name: "Test User", lastOrganization: "org-1" });
  }

  if (method === "POST" && pathname.endsWith("/projects:search")) {
    projectListTokens.push(init.headers?.["x-yunxiao-token"] || "");
    return jsonResponse(200, [{ id: "project-test", name: "自测项目" }]);
  }
  if (method === "POST" && pathname.endsWith("/members:search")) {
    participantSyncTokens.push(init.headers?.["x-yunxiao-token"] || "");
    return jsonResponse(200, [
      { id: "member-alice", userId: "user-alice", name: "Alice" },
      { id: "member-bob", userId: "user-bob", name: "Bob" },
    ]);
  }
  if (method === "GET" && pathname.endsWith("/sprints")) {
    sprintListTokens.push(init.headers?.["x-yunxiao-token"] || "");
    return jsonResponse(200, [{ id: "sprint-test", name: "自测迭代" }]);
  }

  if (method === "GET" && pathname.includes("/organizations/") && pathname.endsWith("/workitemTypes")) {
    return jsonResponse(404, { message: "central unavailable" });
  }
  if (method === "GET" && pathname.endsWith("/workitemTypes")) {
    return jsonResponse(200, [
      { id: "type-first", name: "普通任务", defaultType: false },
      { id: "type-default", name: "默认任务", defaultType: true },
    ]);
  }
  if (method === "GET" && pathname.includes("/fields")) {
    fieldConfigRequests.push(pathname);
    if (projectId === "project-failure") {
      return jsonResponse(500, { message: "field config unavailable" });
    }
    if (pathname.includes("/organizations/")) {
      return jsonResponse(404, { message: "central unavailable" });
    }
    return jsonResponse(200, fieldsForProject(projectId));
  }
  if (method === "POST" && pathname.endsWith("/workitems:search")) {
    return jsonResponse(200, [
      {
        id: "worklog-task-1",
        subject: "今日任务一",
        assignedTo: { id: "user-owner" },
        status: { name: "进行中" },
        plannedStartDate: "2000-01-01",
        plannedEndDate: "2099-12-31",
        space: { id: "project-test", name: "自测项目" },
      },
      {
        id: "worklog-task-2",
        subject: "今日任务二",
        assignedTo: { id: "user-owner" },
        status: { name: "待处理" },
        plannedStartDate: "2000-01-01",
        plannedEndDate: "2099-12-31",
        space: { id: "project-test", name: "自测项目" },
      },
    ]);
  }
  if (method === "GET" && pathname.endsWith("/effortRecords")) {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const worklogDate = formatLocalDate(yesterday);
    return pathname.includes("worklog-task-1")
      ? jsonResponse(200, [{
          id: "existing-effort-1",
          actualTime: 8,
          gmtStart: `${worklogDate}T09:00:00+08:00`,
          gmtEnd: `${worklogDate}T17:00:00+08:00`,
          owner: { id: "user-owner", name: "Test User" },
          workitemId: "worklog-task-1",
        }])
      : jsonResponse(200, []);
  }
  if (method === "POST" && pathname.endsWith("/effortRecords")) {
    effortRequests.push({ pathname, body: JSON.parse(String(init.body || "{}")) });
    return jsonResponse(200, { id: `effort-${effortRequests.length}` });
  }
  if (method === "POST" && pathname.includes("/workitems")) {
    const body = JSON.parse(String(init.body || "{}"));
    createRequests.push({ pathname, body });
    if (pathname.includes("/organizations/")) {
      return jsonResponse(404, { message: "central unavailable" });
    }
    return jsonResponse(200, { id: "task-created" });
  }

  throw new Error(`Unexpected Yunxiao request: ${method} ${pathname}`);
};

try {
  const serverModule = await import("../src/server.mjs");
  const { server } = serverModule;
  runningServer = server;
  shutdownServer = serverModule.shutdownServer;
  await waitForHealth(port);
  const { probeExistingAssistant } = await import("../scripts/start-local.mjs");
  assert.equal(await probeExistingAssistant(`http://127.0.0.1:${port}`), "assistant");
  const startup = await api(port, "/api/runtime/startup");
  assert.equal(startup.status, 200);
  assert.equal(startup.data.startup.launcherExists, true);
  assert.match(startup.data.startup.targetPath, /start-hidden\.vbs$/i);
  assert.equal(participantSyncTokens.length, 0, "启动时不应自动更新参与者名单");

  const cachedParticipants = await api(port, "/api/participants/config");
  assert.equal(cachedParticipants.status, 200);
  assert.equal(cachedParticipants.data.sync?.reason, "manual-only");
  assert.equal(participantSyncTokens.length, 0, "普通读取不应自动更新参与者名单");

  const participants = await api(port, "/api/participants/config?forceSync=1");
  assert.equal(participants.status, 200);
  assert.equal(participants.data.config.participantSync?.count, 2);
  assert.ok(participants.data.config.participantSync?.lastSyncedAt);
  assert.ok(participantSyncTokens.length >= 1);
  assert.ok(participantSyncTokens.every((token) => token === "test-bound-user-pat"));
  const participantSyncCountAfterManualUpdate = participantSyncTokens.length;

  const legacyBinding = await api(port, "/api/user-binding?ownerUserId=local-user");
  assert.equal(legacyBinding.status, 200);
  assert.equal(legacyBinding.data.hasBinding, true);
  assert.equal(legacyBinding.data.item?.ownerUserId, "tester@example.com");

  const invalidBinding = await api(port, "/api/user-binding", {
    method: "POST",
    body: { pat: "test-invalid-user-pat" },
  });
  assert.equal(invalidBinding.status, 401);
  assert.match(invalidBinding.data.error, /个人访问令牌无效/);

  const reboundWithoutWecomAccount = await api(port, "/api/user-binding", {
    method: "POST",
    body: {
      pat: "test-bound-user-pat",
    },
  });
  assert.equal(reboundWithoutWecomAccount.status, 200);
  assert.equal(reboundWithoutWecomAccount.data.ownerUserId, "tester@example.com");
  const savedBindings = JSON.parse(
    await fs.readFile(path.join(dataDir, "config", "user-bindings.json"), "utf8"),
  );
  assert.equal(savedBindings.items.length, 1);
  assert.equal(savedBindings.items[0]?.ownerUserId, "tester@example.com");
  assert.equal(savedBindings.items[0]?.yunxiaoUserId, "user-owner");
  assert.equal(
    participantSyncTokens.length,
    participantSyncCountAfterManualUpdate,
    "登录时不应自动更新参与者名单",
  );

  const taskTemplate = await api(port, "/api/task-templates", {
    method: "POST",
    body: {
      name: "Participant group reference",
      title: "模板任务标题",
      spaceId: "project-test",
      groupIds: ["group-existing"],
    },
  });
  assert.equal(taskTemplate.status, 201);
  assert.equal(taskTemplate.data.item?.title, "模板任务标题");

  const updatedGroup = await api(port, "/api/participant-groups/group-existing", {
    method: "PUT",
    body: {
      name: "Updated group",
      memberUserIds: ["user-bob"],
    },
  });
  assert.equal(updatedGroup.status, 200);
  assert.equal(updatedGroup.data.item.id, "group-existing");
  assert.equal(updatedGroup.data.item.name, "Updated group");
  assert.equal(updatedGroup.data.item.members[0]?.resolution?.userId, "user-bob");
  const savedParticipantConfig = JSON.parse(await fs.readFile(participantConfigPath, "utf8"));
  assert.equal(savedParticipantConfig.groups[0]?.id, "group-existing");
  assert.equal(savedParticipantConfig.groups[0]?.members[0]?.name, "Bob");
  const templatesAfterGroupUpdate = await api(port, "/api/task-templates");
  assert.deepEqual(templatesAfterGroupUpdate.data.items[0]?.groupIds, ["group-existing"]);
  assert.equal(templatesAfterGroupUpdate.data.items[0]?.title, "模板任务标题");

  const projects = await api(port, "/api/projects", {
    headers: { "x-owner-user-id": "tester@example.com" },
  });
  assert.equal(projects.status, 200);
  assert.equal(projects.data.count, 1);
  assert.equal(projects.data.items[0]?.name, "自测项目");
  assert.deepEqual(projectListTokens, ["test-bound-user-pat"]);

  const sprints = await api(port, "/api/sprints?spaceId=project-test", {
    headers: { "x-owner-user-id": "tester@example.com" },
  });
  assert.equal(sprints.status, 200);
  assert.equal(sprints.data.count, 1);
  assert.equal(sprints.data.items[0]?.name, "自测迭代");
  assert.deepEqual(sprintListTokens, ["test-bound-user-pat"]);

  const config = await api(port, "/api/task-create-config?spaceId=project-ok");
  assert.equal(config.status, 200);
  assert.equal(config.data.workitemType.id, "type-default");
  assert.equal(config.data.workitemType.name, "默认任务");
  assert.equal(config.data.fields.find((field) => field.id === "subject")?.supported, true);
  assert.equal(config.data.fields.find((field) => field.id === "priority")?.hasDefault, true);
  assert.equal(config.data.fields.find((field) => field.id === "cf_multi")?.kind, "multiList");
  assert.equal(config.data.fields.find((field) => field.id === "cf_user")?.kind, "user");

  const bypassedValidation = await api(port, "/api/tasks/create", {
    method: "POST",
    body: {
      assignedTo: "user-owner",
      plannedEndDate: "2026-07-19",
      plannedStartDate: "2026-07-09",
      spaceId: "project-ok",
      title: "缺少动态字段",
      workitemTypeId: "type-default",
    },
  });
  assert.equal(bypassedValidation.status, 400);
  assert.equal(bypassedValidation.data.code, "TASK_CREATE_REQUIRED_FIELDS_MISSING");
  assert.equal(createRequests.length, 0, "绕过页面校验时服务端也不能调用创建接口");

  const staleConfig = await api(port, "/api/tasks/create", {
    method: "POST",
    body: {
      assignedTo: "user-owner",
      spaceId: "project-ok",
      title: "旧任务类型",
      workitemTypeId: "type-first",
    },
  });
  assert.equal(staleConfig.status, 409);
  assert.equal(staleConfig.data.code, "TASK_CREATE_CONFIG_CHANGED");
  assert.equal(createRequests.length, 0);

  const created = await api(port, "/api/tasks/create", {
    method: "POST",
    body: {
      assignedTo: "user-owner",
      customFieldValues: {
        cf_date: "2026-07-14",
        cf_datetime: "2026-07-14T09:30",
        cf_multi: ["multi-a", "multi-b"],
        cf_number: "3",
        cf_select: "select-a",
        cf_tag: ["tag-a", "tag-b"],
        cf_text: "补充内容",
        cf_user: "user-2",
        cf_version: ["version-1"],
      },
      plannedEndDate: "2026-07-19",
      plannedStartDate: "2026-07-09",
      spaceId: "project-ok",
      title: "测试动态字段",
      workitemTypeId: "type-default",
    },
  });
  assert.equal(created.status, 200);
  assert.equal(created.data.workitemId, "task-created");
  assert.equal(createRequests.length, 2, "中心版 404 后应只回退一次 Region 版创建接口");
  const createBody = createRequests[1].body;
  assert.equal(createBody.workitemTypeId, "type-default");
  assert.equal(createBody.assignedTo, "user-owner");
  assert.equal(createBody.customFieldValues["79"], "2026-07-09 00:00:00");
  assert.equal(createBody.customFieldValues["80"], "2026-07-19 23:59:59");
  assert.equal(createBody.customFieldValues.priority, "priority-normal");
  assert.equal(createBody.customFieldValues.cf_text, "补充内容");
  assert.equal(createBody.customFieldValues.cf_number, "3");
  assert.equal(createBody.customFieldValues.cf_date, "2026-07-14");
  assert.equal(createBody.customFieldValues.cf_datetime, "2026-07-14 09:30");
  assert.equal(createBody.customFieldValues.cf_select, "select-a");
  assert.equal(createBody.customFieldValues.cf_multi, "multi-a,multi-b");
  assert.equal(createBody.customFieldValues.cf_user, "user-2");
  assert.equal(createBody.customFieldValues.cf_tag, "tag-a,tag-b");
  assert.equal(createBody.customFieldValues.cf_version, "version-1");

  const dateOnlyConfig = await api(port, "/api/task-create-config?spaceId=project-dates");
  assert.equal(dateOnlyConfig.status, 200);
  const dateOnlyCreated = await api(port, "/api/tasks/create", {
    method: "POST",
    body: {
      assignedTo: "user-owner",
      plannedEndDate: "2026-07-19",
      plannedStartDate: "2026-07-09",
      spaceId: "project-dates",
      title: "旧项目日期任务",
      workitemTypeId: "type-default",
    },
  });
  assert.equal(dateOnlyCreated.status, 200);
  assert.equal(createRequests.length, 4);

  const blockedConfig = await api(port, "/api/task-create-config?spaceId=project-blocked");
  assert.equal(blockedConfig.status, 200);
  assert.equal(blockedConfig.data.fields.find((field) => field.id === "attachment")?.supported, false);

  const createCountBeforeBlocked = createRequests.length;
  const blocked = await api(port, "/api/tasks/create", {
    method: "POST",
    body: {
      assignedTo: "user-owner",
      spaceId: "project-blocked",
      title: "不应创建",
      workitemTypeId: "type-default",
    },
  });
  assert.equal(blocked.status, 400);
  assert.equal(blocked.data.code, "TASK_CREATE_UNSUPPORTED_REQUIRED_FIELDS");
  assert.deepEqual(blocked.data.fields, ["附件"]);
  assert.equal(createRequests.length, createCountBeforeBlocked, "不支持的必填字段不能调用创建接口");

  const failedConfig = await api(port, "/api/task-create-config?spaceId=project-failure");
  assert.equal(failedConfig.status, 502);
  assert.equal(failedConfig.data.code, "TASK_CREATE_CONFIG_FAILED");
  assert.ok(fieldConfigRequests.length >= 16, "项目选择和最终提交都应重新读取字段配置并执行 Region 回退");

  const reminderDraft = await api(port, "/api/worklog-reminder-draft");
  assert.equal(reminderDraft.status, 200);
  assert.equal(reminderDraft.data.totalHours, 8);
  assert.deepEqual(reminderDraft.data.items.map((item) => item.title), ["今日任务一", "今日任务二"]);

  const reminderSubmit = await api(port, "/api/worklog-reminder-submit", {
    method: "POST",
    body: {
      worklogDate: reminderDraft.data.worklogDate,
      items: [
        { id: "worklog-task-1", hours: 4 },
        { id: "worklog-task-2", hours: 4 },
      ],
    },
  });
  assert.equal(reminderSubmit.status, 200);
  assert.equal(reminderSubmit.data.totalHours, 8);
  assert.equal(reminderSubmit.data.count, 2);
  assert.deepEqual(effortRequests.map((item) => item.body.actualTime), [4, 4]);

  const history = await api(port, "/api/worklog-history?days=30");
  assert.equal(history.status, 200);
  assert.equal(history.data.days.length, 30);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const recordedDay = history.data.days.find((item) => item.date === formatLocalDate(yesterday));
  assert.equal(recordedDay.hours, 8);
  assert.equal(recordedDay.status, "complete");

  const leaveDateValue = new Date();
  leaveDateValue.setDate(leaveDateValue.getDate() - 3);
  const leaveDate = formatLocalDate(leaveDateValue);
  const markedLeave = await api(port, "/api/worklog-day-status", {
    method: "POST",
    body: { worklogDate: leaveDate, status: "leave" },
  });
  assert.equal(markedLeave.status, 200);
  assert.equal(markedLeave.data.status, "leave");
  const historyAfterLeave = await api(port, "/api/worklog-history?days=30");
  const leaveDay = historyAfterLeave.data.days.find((item) => item.date === leaveDate);
  assert.equal(leaveDay.status, "leave");
  assert.equal(leaveDay.expectedHours, 0);
  const clearedLeave = await api(port, "/api/worklog-day-status", {
    method: "POST",
    body: { worklogDate: leaveDate, status: "" },
  });
  assert.equal(clearedLeave.status, 200);
  assert.equal(clearedLeave.data.status, "");
  const historyAfterClear = await api(port, "/api/worklog-history?days=30");
  const clearedDay = historyAfterClear.data.days.find((item) => item.date === leaveDate);
  assert.ok(["missing", "rest"].includes(clearedDay.status));

  const restDay = historyAfterClear.data.days.find((item) => item.status === "rest");
  assert.ok(restDay, "最近 30 天应包含可改为工作日的休息日");
  const markedWorkday = await api(port, "/api/worklog-day-status", {
    method: "POST",
    body: { worklogDate: restDay.date, status: "workday" },
  });
  assert.equal(markedWorkday.status, 200);
  const historyAfterWorkday = await api(port, "/api/worklog-history?days=30");
  const workday = historyAfterWorkday.data.days.find((item) => item.date === restDay.date);
  assert.equal(workday.status, "workday");
  assert.equal(workday.expectedHours, 8);

  const backfillDateValue = new Date();
  backfillDateValue.setDate(backfillDateValue.getDate() - 2);
  const backfillDate = formatLocalDate(backfillDateValue);
  const backfillDraft = await api(port, `/api/worklog-day-draft?date=${backfillDate}`);
  assert.equal(backfillDraft.status, 200);
  assert.equal(backfillDraft.data.items.length, 2);
  const backfillSubmit = await api(port, "/api/worklog-day-submit", {
    method: "POST",
    body: {
      worklogDate: backfillDate,
      items: [
        { id: "worklog-task-1", hours: 4 },
        { id: "worklog-task-2", hours: 4 },
      ],
    },
  });
  assert.equal(backfillSubmit.status, 200);
  assert.equal(backfillSubmit.data.totalHours, 8);
  assert.deepEqual(effortRequests.map((item) => item.body.actualTime), [4, 4, 4, 4]);

  console.log("task-create-config integration check passed");
  await fs.rm(dataDir, { recursive: true, force: true });
  await shutdownServer();
} catch (error) {
  console.error(error?.stack || error);
  if (shutdownServer) {
    await shutdownServer();
  } else if (runningServer?.listening) {
    await new Promise((resolve) => runningServer.close(resolve));
  }
  process.exitCode = 1;
}

function formatLocalDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function supportedFields() {
  return [
    field("subject", "标题", "input", "NativeField"),
    field("assignedTo", "负责人", "user", "NativeField"),
    field("79", "计划开始时间", "date", "SystemCustomField"),
    field("80", "计划完成时间", "date", "SystemCustomField"),
    field("priority", "优先级", "list", "SystemCustomField", {
      defaultValue: "priority-normal",
      options: [{ id: "priority-normal", displayValue: "普通" }],
    }),
    field("cf_text", "文本", "string", "CustomField"),
    field("cf_number", "数字", "int", "CustomField"),
    field("cf_date", "日期", "date", "CustomField"),
    field("cf_datetime", "日期时间", "dateTime", "CustomField"),
    field("cf_select", "单选", "list", "CustomField", {
      options: [{ id: "select-a", displayValue: "选项 A" }],
    }),
    field("cf_multi", "多选", "multiList", "CustomField", {
      options: [
        { id: "multi-a", displayValue: "多选 A" },
        { id: "multi-b", displayValue: "多选 B" },
      ],
    }),
    field("cf_user", "人员", "user", "CustomField"),
    field("cf_tag", "标签", "tag", "CustomField", {
      options: [
        { id: "tag-a", displayValue: "标签 A" },
        { id: "tag-b", displayValue: "标签 B" },
      ],
    }),
    field("cf_version", "版本", "version", "CustomField", {
      options: [{ id: "version-1", displayValue: "V1" }],
    }),
  ];
}

function blockedFields() {
  return [
    field("subject", "任务标题", "string", "NativeField"),
    field("assignedTo", "负责人", "user", "NativeField"),
    field("attachment", "附件", "file", "CustomField"),
  ];
}

function dateOnlyFields() {
  return [
    field("subject", "任务标题", "string", "NativeField"),
    field("assignedTo", "负责人", "user", "NativeField"),
    field("79", "计划开始时间", "date", "SystemCustomField"),
    field("80", "计划完成时间", "date", "SystemCustomField"),
  ];
}

function fieldsForProject(projectId) {
  if (projectId === "project-blocked") return blockedFields();
  if (projectId === "project-dates") return dateOnlyFields();
  return supportedFields();
}

function field(id, name, format, type, extra = {}) {
  return {
    id,
    name,
    format,
    type,
    required: true,
    showWhenCreate: true,
    defaultValue: "",
    options: [],
    ...extra,
  };
}

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function api(port, pathname, options = {}) {
  const response = await nativeFetch(`http://127.0.0.1:${port}${pathname}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-owner-user-id": "local-user",
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return { status: response.status, data: await response.json() };
}

async function waitForHealth(port) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await nativeFetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return;
    } catch {
      // The server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("server health check timed out");
}

async function getFreePort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const address = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return address.port;
}
