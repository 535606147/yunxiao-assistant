import fs from "node:fs/promises";
import fsSync from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  createYunxiaoClient,
  resolveYunxiaoDomain,
  loadConfigFromEnv,
  writeArtifact,
} from "./yunxiao-client.mjs";
import {
  createWecomClient,
  loadWecomConfigFromEnv,
} from "./wecom-client.mjs";
import {
  createWecomAibotClient,
  loadWecomAibotConfigFromEnv,
} from "./wecom-aibot-client.mjs";

const envConfig = loadConfigFromEnv(process.env);
const wecomConfig = loadWecomConfigFromEnv(process.env);
const wecomAibotConfig = loadWecomAibotConfigFromEnv(process.env);
const port = Number(process.env.PORT || 3000);
// ponytail: 便携包按单人使用；一台服务供多人使用时再增加账号选择器。
const LOCAL_OWNER_USER_ID = "local-user";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isPackagedRuntime = Boolean(process.pkg);
const appRootDir = isPackagedRuntime ? path.dirname(process.execPath) : path.resolve(__dirname, "..");
const resourceRootDir = String(process.env.APP_RESOURCE_DIR || "").trim()
  ? path.resolve(process.env.APP_RESOURCE_DIR)
  : isPackagedRuntime
    ? path.join(appRootDir, "resources")
    : appRootDir;
const dataRootDir = String(process.env.APP_DATA_DIR || "").trim()
  ? path.resolve(process.env.APP_DATA_DIR)
  : isPackagedRuntime
    ? path.join(appRootDir, "data")
    : appRootDir;
const publicDir = path.resolve(resourceRootDir, "public");
const participantConfigPath = resolveWritableConfigPath("participant-groups.202604.resolved.json", {
  month: "",
  participantSync: {},
  departments: [],
  groups: [],
});
const projectConfigPath = resolveReadonlyConfigPath("projects.json");
const organizationDepartmentConfigPath = resolveReadonlyConfigPath("organization-departments.json");
const environmentRulesConfigPath = resolveReadonlyConfigPath("environment-rules.json");
const taskTemplateConfigPath = resolveWritableConfigPath("task-templates.json", { items: [] });
const worklogTemplateConfigPath = resolveWritableConfigPath("worklog-templates.json", {
  selectedTemplateId: "",
  selectedTemplateIds: {},
  items: [],
});
const worklogReminderStatePath = resolveWritableConfigPath("worklog-reminder-state.json", {
  lastSentDates: {},
});
const worklogDailyHoursStatePath = resolveWritableConfigPath("worklog-daily-hours.json", {
  items: {},
});
const worklogDayStatusPath = resolveWritableConfigPath("worklog-day-status.json", {
  items: {},
});
const userBindingConfigPath = resolveWritableConfigPath("user-bindings.json", {
  items: [],
});
const wecomAibotConfigPath = resolveWritableConfigPath("wecom-aibot.json", {
  enabled: false,
  botId: "",
  secret: "",
});
const wecomAibotChatStatePath = resolveWritableConfigPath("wecom-aibot-chats.json", {
  items: [],
});
const defaultTemplateOwnerUserId = normalizeOwnerUserId(
  process.env.DEFAULT_TEMPLATE_OWNER_USER_ID || wecomConfig.defaultToUser || "",
);
const storageBackend = normalizeStorageBackend(process.env.STORAGE_BACKEND);
const mysqlConfig = loadMySqlConfigFromEnv(process.env);
let mysqlPool = null;
let mysqlModulePromise = null;
envConfig.outputDir = resolveRuntimeOutputDir(envConfig.outputDir);

let participantConfig = loadJsonConfig(participantConfigPath, {
  month: "",
  participantSync: {},
  departments: [],
  groups: [],
});
const fallbackProjects = loadProjectConfig(projectConfigPath, envConfig);
const organizationDepartmentConfig = loadJsonConfig(organizationDepartmentConfigPath, { items: [] });
const environmentRulesConfig = loadJsonConfig(environmentRulesConfigPath, {
  defaultTargetPath: "/",
  pages: [],
  rules: [],
});
const DEFAULT_REMINDER_TIME = "17:00";
let taskTemplates = loadJsonConfig(taskTemplateConfigPath, { items: [] }).items || [];
let worklogTemplateConfig = loadJsonConfig(worklogTemplateConfigPath, {
  selectedTemplateId: "",
  selectedTemplateIds: {},
  items: [],
});
taskTemplates = taskTemplates.map(applyTaskTemplateDefaults);
let worklogTemplates = (worklogTemplateConfig.items || []).map(applyWorklogTemplateDefaults);
let selectedWorklogTemplateId =
  worklogTemplateConfig.selectedTemplateId || worklogTemplates[0]?.id || "";
let selectedWorklogTemplateIds = normalizeSelectedWorklogTemplateIds(
  worklogTemplateConfig.selectedTemplateIds,
  worklogTemplateConfig.selectedTemplateId,
);
let worklogReminderState = loadJsonConfig(worklogReminderStatePath, {
  lastSentDates: {},
});
let worklogDailyHoursState = loadJsonConfig(worklogDailyHoursStatePath, {
  items: {},
});
let worklogDayStatusState = loadJsonConfig(worklogDayStatusPath, {
  items: {},
});
let userBindingConfig = loadJsonConfig(userBindingConfigPath, {
  items: [],
});
let userBindings = normalizeUserBindings(userBindingConfig.items);
let wecomAibotLocalConfig = loadJsonConfig(wecomAibotConfigPath, {
  enabled: false,
  botId: "",
  secret: "",
});
let wecomAibotChats = normalizeWecomAibotChats(loadJsonConfig(wecomAibotChatStatePath, {
  items: [],
}).items);
Object.assign(wecomAibotConfig, normalizeWecomAibotLocalConfig(wecomAibotLocalConfig, wecomAibotConfig));
let wecomAibot = createWecomAibotClient(wecomAibotConfig, {
  onTextMessage: handleWecomAibotTextMessage,
  onEvent: handleWecomAibotEventMessage,
});
const wecomBotSessions = new Map();
const wecomEffortDraftCache = new Map();
const BOT_DEFAULT_TOTAL_HOURS = 8;
const BOT_EFFORT_SEARCH_PER_PAGE = 100;
const BOT_WORKBENCH_SEARCH_PER_PAGE = Number(process.env.BOT_WORKBENCH_SEARCH_PER_PAGE || 8);
const BOT_EFFORT_SEARCH_MAX_PAGES = Number(process.env.BOT_EFFORT_SEARCH_MAX_PAGES || 3);
const BOT_EFFORT_FALLBACK_SEARCH_MAX_PAGES = Number(process.env.BOT_EFFORT_FALLBACK_SEARCH_MAX_PAGES || 20);
const BOT_EFFORT_CACHE_TTL_MS = Number(process.env.BOT_EFFORT_CACHE_TTL_MS || 3 * 60 * 1000);
const PLANNED_START_FIELD_NAMES = ["计划开始时间", "计划开始日期", "开始时间", "开始日期"];
const PLANNED_END_FIELD_NAMES = ["计划完成时间", "计划完成日期", "完成时间", "完成日期", "截止时间"];
const PLANNED_START_FIELD_IDENTIFIERS = ["plannedStartDate", "plannedStartTime", "startDate", "startTime"];
const PLANNED_END_FIELD_IDENTIFIERS = ["plannedEndDate", "plannedEndTime", "endDate", "endTime", "dueDate"];
const PARTICIPANT_ID_SOURCE_VERSION = 2;
const YUNXIAO_MEMBER_LIBRARY_DEPARTMENT_ID = "yunxiao-member-library";
const BOT_WORKBENCH_SEARCH_MAX_PAGES = Number(
  process.env.BOT_WORKBENCH_SEARCH_MAX_PAGES || BOT_EFFORT_SEARCH_MAX_PAGES,
);
const BOT_ENTRY_HINT = "我收到了你的消息。你登录成功，你可以先发送：工时、新建任务。";
const listenHost = String(process.env.SERVICE_LISTEN_HOST || "127.0.0.1").trim() || "127.0.0.1";
const autoOpenBrowser = !["0", "false", "no", "off"].includes(
  String(process.env.AUTO_OPEN_BROWSER || "true").trim().toLowerCase(),
);
const appWindowMode = ["1", "true", "yes", "on"].includes(
  String(process.env.APP_WINDOW_MODE || "").trim().toLowerCase(),
);
const pidFilePath = String(process.env.APP_PID_FILE || "").trim();
const serviceBaseUrl = resolveServiceBaseUrl({
  explicitBaseUrl: process.env.SERVICE_BASE_URL,
  port,
});
const WINDOWS_STARTUP_ENTRY_NAME = "Yunxiao Assistant.vbs";
const REMINDER_TIMEZONE = "Asia/Shanghai";
let reminderTimer = null;
let reminderTickRunning = false;
let participantSyncPromise = null;

const server = http.createServer(async (req, res) => {
  setCorsHeaders(res);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      return sendFile(res, path.join(publicDir, "index.html"), "text/html; charset=utf-8");
    }

    if (req.method === "GET" && (url.pathname === "/templates" || url.pathname === "/templates.html")) {
      return sendFile(res, path.join(publicDir, "templates.html"), "text/html; charset=utf-8");
    }

    if (
      req.method === "GET" &&
      (url.pathname === "/task-templates" || url.pathname === "/task-templates.html")
    ) {
      return sendFile(res, path.join(publicDir, "task-templates.html"), "text/html; charset=utf-8");
    }

    if (
      req.method === "GET" &&
      (url.pathname === "/worklog-templates" || url.pathname === "/worklog-templates.html")
    ) {
      return sendFile(
        res,
        path.join(publicDir, "worklog-templates.html"),
        "text/html; charset=utf-8",
      );
    }

    if (
      req.method === "GET" &&
      (url.pathname === "/worklog-reminder" || url.pathname === "/worklog-reminder.html")
    ) {
      return sendFile(
        res,
        path.join(publicDir, "worklog-reminder.html"),
        "text/html; charset=utf-8",
      );
    }

    if (
      req.method === "GET" &&
      (url.pathname === "/worklog-records" || url.pathname === "/worklog-records.html")
    ) {
      return sendFile(
        res,
        path.join(publicDir, "worklog-records.html"),
        "text/html; charset=utf-8",
      );
    }

    if (req.method === "GET" && (url.pathname === "/tutorial" || url.pathname === "/tutorial.html")) {
      return sendFile(res, path.join(publicDir, "tutorial.html"), "text/html; charset=utf-8");
    }

    if (req.method === "GET" && url.pathname === "/app.js") {
      return sendFile(res, path.join(publicDir, "app.js"), "text/javascript; charset=utf-8");
    }

    if (req.method === "GET" && url.pathname === "/task-templates.js") {
      return sendFile(
        res,
        path.join(publicDir, "task-templates.js"),
        "text/javascript; charset=utf-8",
      );
    }

    if (req.method === "GET" && url.pathname === "/worklog-templates.js") {
      return sendFile(
        res,
        path.join(publicDir, "worklog-templates.js"),
        "text/javascript; charset=utf-8",
      );
    }

    if (req.method === "GET" && url.pathname === "/worklog-reminder.js") {
      return sendFile(
        res,
        path.join(publicDir, "worklog-reminder.js"),
        "text/javascript; charset=utf-8",
      );
    }

    if (req.method === "GET" && url.pathname === "/worklog-records.js") {
      return sendFile(
        res,
        path.join(publicDir, "worklog-records.js"),
        "text/javascript; charset=utf-8",
      );
    }

    if (req.method === "GET" && url.pathname === "/tutorial.js") {
      return sendFile(res, path.join(publicDir, "tutorial.js"), "text/javascript; charset=utf-8");
    }

    if (req.method === "GET" && url.pathname === "/styles.css") {
      return sendFile(res, path.join(publicDir, "styles.css"), "text/css; charset=utf-8");
    }

    if (req.method === "GET" && url.pathname.startsWith("/assets/")) {
      const assetPath = path.resolve(publicDir, `.${decodeURIComponent(url.pathname)}`);
      if (!assetPath.startsWith(path.join(publicDir, "assets"))) {
        return sendJson(res, 403, {
          ok: false,
          error: "Forbidden asset path.",
        });
      }
      return sendFile(res, assetPath, getStaticContentType(assetPath));
    }

    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, {
        ok: true,
        service: "yunxiao-assistant-poc",
        time: new Date().toISOString(),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/participants/config") {
      const syncResult = url.searchParams.get("forceSync") === "1"
        ? await syncYunxiaoParticipants({ body: {}, headers: req.headers })
        : {
            skipped: true,
            reason: "manual-only",
            lastSyncedAt: participantConfig.participantSync?.lastSyncedAt || "",
          };
      return sendJson(res, 200, {
        ok: true,
        config: participantConfig,
        sync: syncResult,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/participant-groups") {
      const body = await readJsonBody(req);
      const created = normalizeParticipantGroupInput(body);

      if (participantConfig.groups.some((group) => group.id === created.id)) {
        throw new Error("分组 ID 重复，请换一个分组名称。");
      }

      participantConfig = {
        ...participantConfig,
        groups: [...(participantConfig.groups || []), created],
      };
      await saveParticipantConfig();

      return sendJson(res, 201, {
        ok: true,
        item: created,
      });
    }

    if (req.method === "PUT" && url.pathname.startsWith("/api/participant-groups/")) {
      const groupId = decodeURIComponent(url.pathname.replace("/api/participant-groups/", "")).trim();
      if (!groupId) {
        throw new Error("缺少分组 ID。");
      }

      const groups = participantConfig.groups || [];
      if (!groups.some((group) => group.id === groupId)) {
        return sendJson(res, 404, {
          ok: false,
          error: "没有找到要修改的分组。",
        });
      }

      const updated = normalizeParticipantGroupInput({
        ...(await readJsonBody(req)),
        id: groupId,
      });
      participantConfig = {
        ...participantConfig,
        groups: groups.map((group) => (group.id === groupId ? updated : group)),
      };
      await saveParticipantConfig();

      return sendJson(res, 200, {
        ok: true,
        item: updated,
      });
    }

    if (req.method === "DELETE" && url.pathname.startsWith("/api/participant-groups/")) {
      const groupId = decodeURIComponent(url.pathname.replace("/api/participant-groups/", "")).trim();
      if (!groupId) {
        throw new Error("缺少分组 ID。");
      }

      const existing = (participantConfig.groups || []).find((group) => group.id === groupId);
      if (!existing) {
        return sendJson(res, 404, {
          ok: false,
          error: "没有找到要删除的分组。",
        });
      }

      participantConfig = {
        ...participantConfig,
        groups: (participantConfig.groups || []).filter((group) => group.id !== groupId),
      };
      taskTemplates = taskTemplates.map((template) => ({
        ...template,
        groupIds: (template.groupIds || []).filter((id) => id !== groupId),
      }));
      await saveParticipantConfig();
      await saveTaskTemplateConfig();

      return sendJson(res, 200, {
        ok: true,
        deletedId: groupId,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/organization/departments") {
      return sendJson(res, 200, {
        ok: true,
        items: organizationDepartmentConfig.items || [],
      });
    }

    if (req.method === "GET" && url.pathname === "/api/runtime/environment") {
      return sendJson(res, 200, {
        ok: true,
        environment: detectRuntimeEnvironment(url.searchParams.get("pathname") || "/"),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/runtime/startup") {
      return sendJson(res, 200, {
        ok: true,
        startup: getWindowsStartupStatus(),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/runtime/startup") {
      const body = await readJsonBody(req);
      const enabled = normalizeBoolean(body?.enabled);
      const startup = await setWindowsStartupEnabled(enabled);

      return sendJson(res, 200, {
        ok: true,
        startup,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/task-templates") {
      return sendJson(res, 200, {
        ok: true,
        count: taskTemplates.length,
        ownerUserId: "",
        items: taskTemplates,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/worklog-templates") {
      return sendJson(res, 200, {
        ok: true,
        count: worklogTemplates.length,
        ownerUserId: "",
        selectedTemplateId: getSelectedWorklogTemplateId(),
        items: worklogTemplates,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/task-templates") {
      const body = await readJsonBody(req);
      const template = normalizeTaskTemplateInput(body);
      const created = applyTaskTemplateDefaults({
        id: body.id ? String(body.id).trim() : buildTaskTemplateId(template.name),
        ...template,
      });

      if (taskTemplates.some((item) => item.id === created.id)) {
        throw new Error("模板 ID 重复，请换一个模板名称后再试。");
      }

      taskTemplates = [...taskTemplates, created];
      await saveTaskTemplateConfig();

      return sendJson(res, 201, {
        ok: true,
        ownerUserId: "",
        item: created,
      });
    }

    if (req.method === "DELETE" && url.pathname.startsWith("/api/task-templates/")) {
      const templateId = decodeURIComponent(url.pathname.replace("/api/task-templates/", "")).trim();
      if (!templateId) {
        throw new Error("缺少模板 ID。");
      }

      const existing = taskTemplates.find((item) => item.id === templateId);
      if (!existing) {
        return sendJson(res, 404, {
          ok: false,
          error: "没有找到要删除的模板。",
        });
      }

      if (existing.isSystem) {
        throw new Error("默认模板不能删除。");
      }

      taskTemplates = taskTemplates.filter((item) => item.id !== templateId);
      await saveTaskTemplateConfig();

      return sendJson(res, 200, {
        ok: true,
        ownerUserId: "",
        deletedId: templateId,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/worklog-hours") {
      const template = ensureDefaultWorklogTemplate();
      await saveWorklogTemplateConfig();
      const worklogDate = toDateOnly(new Date());

      return sendJson(res, 200, {
        ok: true,
        worklogDate,
        defaultHours: BOT_DEFAULT_TOTAL_HOURS,
        totalHours: getEffectiveWorklogTotalHours(worklogDate),
        reminder: {
          enabled: Boolean(template.reminderEnabled),
          time: template.reminderTime || DEFAULT_REMINDER_TIME,
          rule: normalizeReminderRule(template.reminderRule),
        },
      });
    }

    if (req.method === "POST" && url.pathname === "/api/worklog-hours") {
      const body = await readJsonBody(req);
      const totalHours = Number(body?.totalHours ?? BOT_DEFAULT_TOTAL_HOURS);
      if (!Number.isFinite(totalHours) || totalHours <= 0 || totalHours > 24) {
        throw new Error("工时时长必须在 0 到 24 小时之间。");
      }

      const template = ensureDefaultWorklogTemplate();
      const previousReminderSignature = getWorklogReminderSignature(template);
      template.reminderEnabled = normalizeBoolean(body?.reminderEnabled);
      template.reminderTime = normalizeReminderTime(body?.reminderTime, DEFAULT_REMINDER_TIME);
      template.reminderRule = normalizeReminderRule(body?.reminderRule);
      const worklogDate = toDateOnly(new Date());
      const reminderChanged = previousReminderSignature !== getWorklogReminderSignature(template);
      if (reminderChanged && worklogReminderState.lastSentDates?.[template.id] === worklogDate) {
        const nextLastSentDates = {
          ...(worklogReminderState.lastSentDates || {}),
        };
        delete nextLastSentDates[template.id];
        worklogReminderState = {
          ...(worklogReminderState || {}),
          lastSentDates: nextLastSentDates,
        };
        await saveWorklogReminderState();
        console.log(
          `[INFO] worklog reminder state cleared after settings change template=${template.id} date=${worklogDate}`,
        );
      }
      setDailyWorklogHours(worklogDate, totalHours);
      await saveWorklogTemplateConfig();
      await saveWorklogDailyHoursState();
      triggerWorklogReminderCheck("settings-saved");

      return sendJson(res, 200, {
        ok: true,
        worklogDate,
        defaultHours: BOT_DEFAULT_TOTAL_HOURS,
        totalHours: getEffectiveWorklogTotalHours(worklogDate),
        reminder: {
          enabled: Boolean(template.reminderEnabled),
          time: template.reminderTime || DEFAULT_REMINDER_TIME,
          rule: normalizeReminderRule(template.reminderRule),
        },
      });
    }

    if (req.method === "GET" && url.pathname === "/api/worklog-reminder-draft") {
      const ownerUserId = getRequestOwnerUserId(url, null, req.headers) || LOCAL_OWNER_USER_ID;
      const worklogDate = String(url.searchParams.get("date") || toDateOnly(new Date())).trim();
      if (worklogDate !== toDateOnly(new Date())) {
        throw new Error("这个工时提醒窗口已经过期，请等待今天的提醒或重新打开。");
      }
      const client = createClientForBoundOwnerUser(ownerUserId);
      const draft = await buildWecomEffortDraft(client, {
        organizationId: envConfig.organizationId,
        worklogDate,
        assigneeHint: ownerUserId,
      });

      return sendJson(res, 200, {
        ok: true,
        worklogDate,
        totalHours: getEffectiveWorklogTotalHours(worklogDate),
        count: draft.items.length,
        items: draft.items.map(({ hours, ...item }) => item),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/worklog-reminder-submit") {
      const body = await readJsonBody(req);
      const ownerUserId = getRequestOwnerUserId(null, body, req.headers) || LOCAL_OWNER_USER_ID;
      const worklogDate = String(body?.worklogDate || toDateOnly(new Date())).trim();
      if (worklogDate !== toDateOnly(new Date())) {
        throw new Error("这个工时提醒窗口已经过期，请关闭后使用今天的提醒窗口。");
      }
      const totalHours = getEffectiveWorklogTotalHours(worklogDate);
      const client = createClientForBoundOwnerUser(ownerUserId);
      const draft = await buildWecomEffortDraft(client, {
        organizationId: envConfig.organizationId,
        worklogDate,
        assigneeHint: ownerUserId,
      });
      const items = normalizeSubmittedEffortItems(draft.items, body?.items, totalHours);

      const template = getSelectedWorklogTemplate(ownerUserId);
      const result = await submitEffortDraft(
        client,
        {
          worklogDate,
          totalHours,
          descriptionTemplate: template?.descriptionTemplate || "",
          items,
        },
        "本地工时提醒确认填报",
      );

      return sendJson(res, 200, {
        ok: true,
        worklogDate: result.worklogDate,
        count: result.results.length,
        totalHours: roundToTwo(result.totalHours),
        items: result.results.map(({ id, title, hours }) => ({ id, title, hours })),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/worklog-history") {
      const ownerUserId = getRequestOwnerUserId(url, null, req.headers) || LOCAL_OWNER_USER_ID;
      const client = createClientForBoundOwnerUser(ownerUserId);
      const history = await buildWorklogHistory(client, {
        ownerUserId,
        days: normalizeWorklogHistoryDays(url.searchParams.get("days")),
      });
      return sendJson(res, 200, { ok: true, ...history });
    }

    if (req.method === "POST" && url.pathname === "/api/worklog-day-status") {
      const body = await readJsonBody(req);
      const ownerUserId = getRequestOwnerUserId(null, body, req.headers) || LOCAL_OWNER_USER_ID;
      const worklogDate = validateBackfillWorklogDate(body?.worklogDate);
      const status = normalizeWorklogDayStatus(body?.status);
      if (body?.status && !status) {
        throw new Error("日期状态只能设置为工作日、请假或节假日。");
      }
      if (status) {
        const client = createClientForBoundOwnerUser(ownerUserId);
        const history = await buildWorklogHistory(client, { ownerUserId, days: 30 });
        const day = history.days.find((item) => item.date === worklogDate);
        if (Number(day?.hours || 0) > 0) {
          throw new Error("这一天已经有工时记录，不能再调整日期状态。");
        }
      }
      setWorklogDayStatus(ownerUserId, worklogDate, status);
      await saveWorklogDayStatusState();
      return sendJson(res, 200, { ok: true, worklogDate, status });
    }

    if (req.method === "GET" && url.pathname === "/api/worklog-day-draft") {
      const ownerUserId = getRequestOwnerUserId(url, null, req.headers) || LOCAL_OWNER_USER_ID;
      const worklogDate = validateBackfillWorklogDate(url.searchParams.get("date"));
      const client = createClientForBoundOwnerUser(ownerUserId);
      const draft = await buildWecomEffortDraft(client, {
        organizationId: envConfig.organizationId,
        worklogDate,
        assigneeHint: ownerUserId,
      });
      return sendJson(res, 200, {
        ok: true,
        worklogDate,
        totalHours: getEffectiveWorklogTotalHours(worklogDate),
        count: draft.items.length,
        items: draft.items.map(({ hours, ...item }) => item),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/worklog-day-submit") {
      const body = await readJsonBody(req);
      const ownerUserId = getRequestOwnerUserId(null, body, req.headers) || LOCAL_OWNER_USER_ID;
      const worklogDate = validateBackfillWorklogDate(body?.worklogDate);
      const client = createClientForBoundOwnerUser(ownerUserId);
      const history = await buildWorklogHistory(client, { ownerUserId, days: 30 });
      const day = history.days.find((item) => item.date === worklogDate);
      if (Number(day?.hours || 0) > 0) {
        throw new Error("这一天已经有工时记录。为避免重复填报，请在云效中修改原记录。");
      }

      const totalHours = getEffectiveWorklogTotalHours(worklogDate);
      const draft = await buildWecomEffortDraft(client, {
        organizationId: envConfig.organizationId,
        worklogDate,
        assigneeHint: ownerUserId,
      });
      const items = normalizeSubmittedEffortItems(draft.items, body?.items, totalHours);
      const template = getSelectedWorklogTemplate(ownerUserId);
      const result = await submitEffortDraft(
        client,
        {
          worklogDate,
          totalHours,
          descriptionTemplate: template?.descriptionTemplate || "",
          items,
        },
        "本地工时记录补填",
      );
      clearEffortDraftCache();
      if (getWorklogDayStatus(ownerUserId, worklogDate)) {
        setWorklogDayStatus(ownerUserId, worklogDate, "");
        await saveWorklogDayStatusState();
      }

      return sendJson(res, 200, {
        ok: true,
        worklogDate: result.worklogDate,
        count: result.results.length,
        totalHours: roundToTwo(result.totalHours),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/worklog-templates") {
      const body = await readJsonBody(req);
      const template = normalizeWorklogTemplateInput(body);
      const created = applyWorklogTemplateDefaults({
        id: body.id ? String(body.id).trim() : buildWorklogTemplateId(template.name),
        ...template,
      });

      if (worklogTemplates.some((item) => item.id === created.id)) {
        throw new Error("工时模板 ID 重复，请换一个模板名称后再试。");
      }

      worklogTemplates = [...worklogTemplates, created];
      setSelectedWorklogTemplateId("", getSelectedWorklogTemplateId() || created.id);
      await saveWorklogTemplateConfig();

      return sendJson(res, 201, {
        ok: true,
        ownerUserId: "",
        selectedTemplateId: getSelectedWorklogTemplateId(),
        item: created,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/worklog-templates/selected") {
      const body = await readJsonBody(req);
      const templateId = String(body.templateId || "").trim();

      if (!templateId) {
        throw new Error("缺少要选中的工时模板 ID。");
      }

      const existing = worklogTemplates.find((item) => item.id === templateId);
      if (!existing) {
        throw new Error("没有找到要选中的工时模板。");
      }

      setSelectedWorklogTemplateId("", templateId);
      await saveWorklogTemplateConfig();

      return sendJson(res, 200, {
        ok: true,
        ownerUserId: "",
        selectedTemplateId: getSelectedWorklogTemplateId(),
        item: existing,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/worklog-templates/test-reminder") {
      const body = await readJsonBody(req);
      const template = getSelectedWorklogTemplate();
      if (!template) {
        throw new Error("还没有可用的工时模板。");
      }

      const nowInfo = getTimezoneClock(new Date(), REMINDER_TIMEZONE);
      const reason = String(body?.reason || "manual-test").trim() || "manual-test";
      const wecom = await trySendConfiguredWorklogReminder({
        template,
        localDate: nowInfo.date,
        reason,
      });
      const popup = openWorklogReminderPopup({
        template,
        localDate: nowInfo.date,
        reason,
      });

      return sendJson(res, 200, {
        ok: true,
        item: { popup, wecom },
      });
    }

    if (req.method === "DELETE" && url.pathname.startsWith("/api/worklog-templates/")) {
      const templateId = decodeURIComponent(url.pathname.replace("/api/worklog-templates/", "")).trim();
      if (!templateId) {
        throw new Error("缺少工时模板 ID。");
      }

      const existing = worklogTemplates.find((item) => item.id === templateId);
      if (!existing) {
        return sendJson(res, 404, {
          ok: false,
          error: "没有找到要删除的工时模板。",
        });
      }

      if (existing.isSystem) {
        throw new Error("默认模板不能删除。");
      }

      worklogTemplates = worklogTemplates.filter((item) => item.id !== templateId);
      if (getSelectedWorklogTemplateId() === templateId) {
        setSelectedWorklogTemplateId("", worklogTemplates[0]?.id || "");
      }
      await saveWorklogTemplateConfig();

      return sendJson(res, 200, {
        ok: true,
        deletedId: templateId,
        ownerUserId: "",
        selectedTemplateId: getSelectedWorklogTemplateId(),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/wecom/config") {
      return sendJson(res, 200, {
        ok: true,
        config: {
          robotWebhookConfigured: Boolean(wecomConfig.robotWebhook),
          appConfigured: Boolean(
            wecomConfig.corpId && wecomConfig.agentId && wecomConfig.secret,
          ),
          aibotConfigured: Boolean(wecomAibotConfig.botId && wecomAibotConfig.secret),
          aibotEnabled: Boolean(wecomAibotConfig.enabled),
          defaultToUser: wecomConfig.defaultToUser || "",
        },
      });
    }

    if (req.method === "GET" && url.pathname === "/api/wecom/aibot-config") {
      return sendJson(res, 200, {
        ok: true,
        config: toWecomAibotConfigSummary(wecomAibotConfig),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/wecom/aibot-config") {
      const body = await readJsonBody(req);
      const nextConfig = normalizeWecomAibotLocalConfig(body, wecomAibotConfig);
      wecomAibotLocalConfig = {
        enabled: nextConfig.enabled,
        botId: nextConfig.botId,
        secret: nextConfig.secret,
      };
      Object.assign(wecomAibotConfig, nextConfig);
      await saveWecomAibotConfig();
      restartWecomAibot();

      return sendJson(res, 200, {
        ok: true,
        config: toWecomAibotConfigSummary(wecomAibotConfig),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/wecom/robot/test") {
      const body = await readJsonBody(req);
      const client = createWecomClient(wecomConfig);
      const content =
        String(body.content || "").trim() ||
        `云效助手测试消息\n时间：${new Date().toLocaleString("zh-CN", { hour12: false })}`;
      const msgtype = body.msgtype === "text" ? "text" : "markdown";

      const response =
        msgtype === "text"
          ? await client.sendRobotText({ content })
          : await client.sendRobotMarkdown({ content });

      return sendJson(res, 200, {
        ok: true,
        response,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/wecom/app/test") {
      const body = await readJsonBody(req);
      const client = createWecomClient(wecomConfig);
      const toUser = String(body.toUser || wecomConfig.defaultToUser || "").trim();
      const content =
        String(body.content || "").trim() ||
        `云效助手应用消息测试\n时间：${new Date().toLocaleString("zh-CN", { hour12: false })}`;

      if (!toUser) {
        throw new Error("缺少 toUser，且未配置 WECOM_DEFAULT_TO_USER。");
      }

      const response = await client.sendAppTextMessage({
        toUser,
        content,
      });

      return sendJson(res, 200, {
        ok: true,
        response,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/projects") {
      const ownerUserId = getRequestOwnerUserId(url, null, req.headers);
      const binding = ownerUserId ? getUserBinding(ownerUserId) : null;
      const hasPersonalProjectContext = Boolean(
        ownerUserId && (binding?.pat || req.headers["x-yunxiao-token"]),
      );
      const client = createClientFromRequest({}, req.headers);
      let items = [];
      let source = "yunxiao";

      try {
        const response = await client.listProjects({
          organizationId: url.searchParams.get("organizationId") || envConfig.organizationId,
          maxResults: Number(url.searchParams.get("maxResults") || 100),
        });
        items = normalizeProjectList(response);
      } catch (error) {
        if (hasPersonalProjectContext) {
          console.warn(`[WARN] listProjects failed for owner=${ownerUserId}: ${error.message}`);
          if (isInvalidYunxiaoTokenError(error)) {
            return sendJson(res, 401, {
              ok: false,
              error: "个人访问令牌无效，请点击重新登录并填写新的令牌。",
            });
          }
          throw new Error(`按当前用户权限加载项目失败：${error.message}`);
        }
        source = "fallback";
        console.warn(`[WARN] listProjects failed, using fallback config: ${error.message}`);
      }

      if (items.length === 0 && !hasPersonalProjectContext) {
        source = "fallback";
        items = fallbackProjects;
      }

      return sendJson(res, 200, {
        ok: true,
        ownerUserId,
        source,
        count: items.length,
        items,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/sprints") {
      const client = createClientFromRequest({}, req.headers);
      const spaceId = url.searchParams.get("spaceId") || envConfig.defaults.spaceId;

      if (!spaceId) {
        throw new Error("缺少 spaceId。");
      }

      const response = await client.listSprints({
        organizationId: url.searchParams.get("organizationId") || envConfig.organizationId,
        spaceIdentifier: spaceId,
        spaceType: url.searchParams.get("spaceType") || envConfig.defaults.spaceType,
      });

      return sendJson(res, 200, {
        ok: true,
        count: normalizeSprintList(response).length,
        items: normalizeSprintList(response),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/task-create-config") {
      const client = createClientFromRequest({}, req.headers);
      const projectId = String(url.searchParams.get("spaceId") || envConfig.defaults.spaceId || "").trim();
      const organizationId = url.searchParams.get("organizationId") || envConfig.organizationId;
      const projectUrl = buildYunxiaoProjectUrl(resolveRequestDomain({}, req.headers), projectId);

      if (!projectId) {
        return sendJson(res, 400, {
          ok: false,
          code: "TASK_CREATE_PROJECT_REQUIRED",
          error: "缺少 spaceId。",
          projectUrl,
        });
      }

      try {
        const config = await loadTaskCreateConfig(client, {
          organizationId,
          projectId,
          category: url.searchParams.get("category") || "Task",
          spaceType: url.searchParams.get("spaceType") || envConfig.defaults.spaceType || "Project",
        });

        return sendJson(res, 200, {
          ok: true,
          projectId,
          projectUrl,
          workitemType: config.workitemType,
          fields: config.fields,
        });
      } catch (error) {
        return sendJson(res, 502, {
          ok: false,
          code: "TASK_CREATE_CONFIG_FAILED",
          error: `读取项目必填字段失败：${error.message}`,
          projectUrl,
        });
      }
    }

    if (req.method === "GET" && url.pathname === "/api/requirements") {
      const client = createClientFromRequest({}, req.headers);
      const spaceId = url.searchParams.get("spaceId") || envConfig.defaults.spaceId;

      if (!spaceId) {
        throw new Error("缺少 spaceId。");
      }

      const workitems = await client.searchWorkitems({
        organizationId: url.searchParams.get("organizationId") || envConfig.organizationId,
        category: url.searchParams.get("category") || "Req",
        spaceId,
        spaceType: url.searchParams.get("spaceType") || envConfig.defaults.spaceType,
        page: Number(url.searchParams.get("page") || 1),
        perPage: Number(url.searchParams.get("perPage") || 100),
        onlyAssignedToMe: false,
      });

      const items = workitems.map(toRequirementOption);
      return sendJson(res, 200, {
        ok: true,
        count: items.length,
        items,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/bind/yunxiao-token") {
      const body = await readJsonBody(req);
      const client = createClientFromRequest(body, req.headers);
      let user = null;
      try {
        user = await client.validateToken();
      } catch (error) {
        return sendJson(res, isInvalidYunxiaoTokenError(error) ? 401 : 502, {
          ok: false,
          error: formatYunxiaoTokenValidationError(error),
        });
      }

      return sendJson(res, 200, {
        ok: true,
        user,
        resolvedOrganizationId: user?.lastOrganization || envConfig.organizationId || null,
        warning: null,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/user-binding") {
      const requestedOwnerUserId = getRequestOwnerUserId(url, null, req.headers) || LOCAL_OWNER_USER_ID;
      const binding = getUserBinding(requestedOwnerUserId);
      return sendJson(res, 200, {
        ok: true,
        ownerUserId: binding?.ownerUserId || requestedOwnerUserId,
        hasBinding: Boolean(binding?.pat),
        item: binding ? toUserBindingSummary(binding) : null,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/user-binding/wecom-link") {
      const body = await readJsonBody(req);
      const requestedOwnerUserId = getRequestOwnerUserId(url, body, req.headers) || LOCAL_OWNER_USER_ID;
      const wecomUserId = normalizeWecomUserId(body?.wecomUserId || "");
      const binding = getUserBinding(requestedOwnerUserId);
      const ownerUserId = binding?.ownerUserId || requestedOwnerUserId;

      if (!wecomUserId) {
        throw new Error("缺少企业微信用户 ID。");
      }
      if (!binding?.pat) {
        throw new Error("当前账号还未登录。");
      }

      upsertUserBinding({
        ...binding,
        wecomUserId,
        updatedAt: new Date().toISOString(),
      });
      await saveUserBindingConfig();
      console.log(`[INFO] user-binding linked wecom user for owner=${ownerUserId}`);

      return sendJson(res, 200, {
        ok: true,
        ownerUserId,
        item: toUserBindingSummary(getUserBinding(ownerUserId)),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/user-binding") {
      const body = await readJsonBody(req);
      const requestedOwnerUserId = getRequestOwnerUserId(url, body, req.headers) || LOCAL_OWNER_USER_ID;
      const pat = String(body?.pat || "").trim();
      const existingBinding = getUserBinding(requestedOwnerUserId);
      let yunxiaoUserId = String(body?.yunxiaoUserId || existingBinding?.yunxiaoUserId || "").trim();
      const ownerUserId = existingBinding?.ownerUserId || requestedOwnerUserId;
      const wecomUserId =
        normalizeWecomUserId(body?.wecomUserId || "") ||
        normalizeWecomUserId(existingBinding?.wecomUserId || "");
      const departmentId = String(body?.departmentId || "").trim();
      const department = findOrganizationDepartmentById(departmentId);
      const domain = resolveYunxiaoDomain({
        explicitDomain: body?.domain,
        environmentDomain: envConfig.domain,
        bindingDomain: existingBinding?.domain,
      });

      if (!pat) {
        throw new Error("请先填写个人访问令牌。");
      }
      const client = createYunxiaoClient({
        ...envConfig,
        pat,
        domain,
      });
      let user = null;
      try {
        user = await client.validateToken();
        yunxiaoUserId = yunxiaoUserId || extractYunxiaoUserIdFromUser(user);
      } catch (error) {
        return sendJson(res, isInvalidYunxiaoTokenError(error) ? 401 : 502, {
          ok: false,
          error: formatYunxiaoTokenValidationError(error),
        });
      }

      upsertUserBinding({
        ownerUserId,
        pat,
        domain,
        wecomUserId,
        yunxiaoUserId,
        departmentId: department?.id || "",
        departmentName: department?.name || "",
        displayName: user?.name || user?.nickName || "",
        resolvedOrganizationId: user?.lastOrganization || envConfig.organizationId || "",
        updatedAt: new Date().toISOString(),
      });
      await saveUserBindingConfig();

      return sendJson(res, 200, {
        ok: true,
        ownerUserId,
        hasBinding: true,
        item: toUserBindingSummary(getUserBinding(ownerUserId)),
        warning: null,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/tasks/recommended") {
      const client = createClientFromRequest({}, req.headers);
      const query = url.searchParams;
      const ownerUserId = getRequestOwnerUserId(url, null, req.headers);
      const workitems = await client.searchWorkitems({
        organizationId: query.get("organizationId") || envConfig.organizationId,
        category: query.get("category") || envConfig.defaults.category,
        spaceId: query.get("spaceId") || envConfig.defaults.spaceId,
        spaceType: query.get("spaceType") || envConfig.defaults.spaceType,
        page: Number(query.get("page") || envConfig.defaults.page),
        perPage: Number(query.get("perPage") || envConfig.defaults.perPage),
        conditionsJson: query.get("conditionsJson") || envConfig.defaults.conditionsJson,
        onlyAssignedToMe: query.has("assignedToMe")
          ? query.get("assignedToMe") !== "0"
          : envConfig.defaults.onlyAssignedToMe,
        includeParticipant: query.has("includeParticipant")
          ? query.get("includeParticipant") !== "0"
          : true,
        assigneeHint: ownerUserId,
      });

      const items = workitems.map(toRecommendedTask);
      const includeRaw = query.get("includeRaw") === "1";

      return sendJson(res, 200, {
        ok: true,
        count: items.length,
        items: includeRaw ? items : items.map(stripRawTask),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/effort/submit") {
      const body = await readJsonBody(req);
      const client = createClientFromRequest(body, req.headers);
      const requestPayload = {
        organizationId: body.organizationId || envConfig.organizationId,
        workitemId: body.workitemId || envConfig.defaults.workitemId,
        actualTime: body.actualTime || envConfig.defaults.actualTime,
        worklogDate: body.worklogDate || envConfig.defaults.worklogDate,
        description: body.description ?? envConfig.defaults.worklogDescription ?? "",
        workType: body.workType ?? envConfig.defaults.workType ?? "",
        gmtStart: body.gmtStart || envConfig.defaults.gmtStart,
        gmtEnd: body.gmtEnd || envConfig.defaults.gmtEnd,
      };

      const response = await client.createEffortRecord(requestPayload);
      const artifact = writeArtifact(envConfig.outputDir, "api-effort-submit", {
        request: requestPayload,
        response,
      });

      return sendJson(res, 200, {
        ok: true,
        response,
        artifact,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/participants/apply") {
      const body = await readJsonBody(req);
      const client = createClientFromRequest(body, req.headers);
      const workitemIds = Array.isArray(body.workitemIds) ? body.workitemIds : [];
      if (hasParticipantSelection(body)) {
        await ensureParticipantLibraryReadyForWrite();
      }
      const targetParticipants = resolveParticipantsFromSelection(body);

      if (workitemIds.length === 0) {
        throw new Error("缺少 workitemIds。");
      }
      if (targetParticipants.length === 0) {
        throw new Error("请至少选择一个参与者。");
      }

      const results = [];
      for (const workitemId of workitemIds) {
        const current = await client.getWorkitemOpenapi({
          organizationId: body.organizationId || envConfig.organizationId,
          workitemId,
        });

        const existing = extractExistingParticipantUserIds(current);
        const merged = uniqueStrings([...existing, ...targetParticipants]);

        const response = await updateWorkitemParticipants(client, {
          organizationId: body.organizationId || envConfig.organizationId,
          workitemId,
          userIds: merged,
        });

        results.push({
          workitemId,
          existingCount: existing.length,
          addedCount: merged.length - existing.length,
          participants: merged,
          response,
        });
      }

      const artifact = writeArtifact(envConfig.outputDir, "api-participants-apply", {
        request: body,
        results,
      });

      return sendJson(res, 200, {
        ok: true,
        results,
        artifact,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/tasks/create") {
      const body = await readJsonBody(req);
      const client = createClientFromRequest(body, req.headers);
      const ownerUserId = getRequestOwnerUserId(url, body, req.headers);
      const binding = ownerUserId ? getUserBinding(ownerUserId) : null;
      const assigneeUserId = String(body.assignedTo || binding?.yunxiaoUserId || "").trim();

      const organizationId = body.organizationId || envConfig.organizationId;
      const spaceId = String(body.spaceId || envConfig.defaults.spaceId || "").trim();
      const spaceType = String(body.spaceType || envConfig.defaults.spaceType || "Project").trim();
      const title = String(body.title || "").trim();
      const description = String(body.description || "").trim();
      const sprintId = String(body.sprintId || "").trim();
      const requirementId = String(body.requirementId || "").trim();
      const plannedStartDate = String(body.plannedStartDate || "").trim();
      const plannedEndDate = String(body.plannedEndDate || "").trim();

      if (!title) {
        throw new Error("缺少任务标题。");
      }
      if (!spaceId) {
        throw new Error("缺少项目。");
      }
      if (plannedStartDate && plannedEndDate && plannedEndDate < plannedStartDate) {
        throw new Error("计划完成时间不能早于计划开始时间。");
      }

      const projectUrl = buildYunxiaoProjectUrl(resolveRequestDomain(body, req.headers), spaceId);
      let taskCreateConfig;
      try {
        taskCreateConfig = await loadTaskCreateConfig(client, {
          organizationId,
          projectId: spaceId,
          category: body.category || "Task",
          spaceType,
        });
      } catch (error) {
        return sendJson(res, 502, {
          ok: false,
          code: "TASK_CREATE_CONFIG_FAILED",
          error: `读取项目必填字段失败：${error.message}`,
          projectUrl,
        });
      }

      const workitemTypeId = taskCreateConfig.workitemType.id;
      const submittedWorkitemTypeId = String(
        body.workitemTypeId || body.workitemTypeIdentifier || "",
      ).trim();
      if (submittedWorkitemTypeId && submittedWorkitemTypeId !== workitemTypeId) {
        return sendJson(res, 409, {
          ok: false,
          code: "TASK_CREATE_CONFIG_CHANGED",
          error: "项目默认任务类型已变化，请重新选择项目后再提交。",
          projectUrl,
        });
      }

      let targetParticipants = resolveParticipantsFromSelection(body);
      const fieldResolution = resolveTaskCreateFieldValues(taskCreateConfig.allFields, {
        assignedTo: assigneeUserId,
        description,
        participants: targetParticipants,
        plannedEndDate,
        plannedStartDate,
        sprint: sprintId,
        subject: title,
      }, body.customFieldValues);

      if (fieldResolution.unsupportedFields.length > 0) {
        const fieldNames = fieldResolution.unsupportedFields.map((field) => field.name);
        return sendJson(res, 400, {
          ok: false,
          code: "TASK_CREATE_UNSUPPORTED_REQUIRED_FIELDS",
          error: `当前项目包含本工具无法安全填写的必填字段：${fieldNames.join("、")}。请前往云效项目页面创建。`,
          fields: fieldNames,
          projectUrl,
        });
      }

      if (fieldResolution.missingFields.length > 0) {
        const fieldNames = fieldResolution.missingFields.map((field) => field.name);
        return sendJson(res, 400, {
          ok: false,
          code: "TASK_CREATE_REQUIRED_FIELDS_MISSING",
          error: `请填写项目必填字段：${fieldNames.join("、")}。`,
          fields: fieldNames,
          projectUrl,
        });
      }

      if (hasParticipantSelection(body)) {
        await ensureParticipantLibraryReadyForWrite();
        targetParticipants = resolveParticipantsFromSelection(body);
        if (targetParticipants.length > 0) {
          fieldResolution.nativeValues.participants = targetParticipants;
        }
      }

      const createPayload = {
        customFieldValues: fieldResolution.customFieldValues,
        description,
        formatType: "MARKDOWN",
        spaceId,
        subject: title,
        workitemTypeId,
      };

      applyTaskCreateNativeValues(createPayload, {
        assignedTo: assigneeUserId,
        sprint: sprintId,
        ...fieldResolution.nativeValues,
      });

      if (requirementId) {
        createPayload.parentId = requirementId;
      }

      const createResponse = await client.createWorkitemOpenapi({
        organizationId,
        body: createPayload,
      });

      const createdWorkitemId = extractCreatedWorkitemId(createResponse);
      if (!createdWorkitemId) {
        throw new Error("任务已创建，但接口未返回工作项 ID。");
      }

      targetParticipants = uniqueStrings(
        toTaskFieldArray(createPayload.participants).concat(targetParticipants),
      );
      const targetParticipantNames = resolveParticipantNamesFromUserIds(targetParticipants);
      let participantUpdate = null;
      let participantWarning = "";

      if (targetParticipants.length > 0) {
        try {
          participantUpdate = await updateWorkitemParticipants(client, {
            organizationId,
            workitemId: createdWorkitemId,
            userIds: uniqueStrings(targetParticipants),
            allowSequentialFallback: true,
          });
          if (participantUpdate?.warning) {
            participantWarning = participantUpdate.warning;
          }
        } catch (error) {
          participantWarning = error.message;
          console.warn(`[WARN] task created but participant update failed: ${error.message}`);
        }
      }

      clearEffortDraftCache();
      const artifact = writeArtifact(envConfig.outputDir, "api-task-create", {
        request: body,
        createPayload,
        createResponse,
        createdWorkitemId,
        plannedStartDate,
        plannedEndDate,
        targetParticipants,
        targetParticipantNames,
        participantUpdate,
        participantWarning,
      });

      return sendJson(res, 200, {
        ok: true,
        workitemId: createdWorkitemId,
        workitemUrl: buildYunxiaoWorkitemUrl(
          body.domain || envConfig.domain,
          spaceId,
          createdWorkitemId,
        ),
        createResponse,
        participantUpdate,
        participantWarning: participantWarning || null,
        participantNames: targetParticipantNames,
        participantFillScript: targetParticipantNames.length > 0
          ? buildYunxiaoParticipantFillScript(targetParticipantNames)
          : "",
        artifact,
      });
    }

    return sendJson(res, 404, {
      ok: false,
      error: `Route not found: ${req.method} ${url.pathname}`,
    });
  } catch (error) {
    return sendJson(res, 500, {
      ok: false,
      error: error.message,
    });
  }
});

export { server, shutdownServer };

startServer().catch((error) => {
  console.error(`[FATAL] failed to start service: ${error?.stack || error?.message || error}`);
  process.exit(1);
});

async function startServer() {
  await initializePersistentStorage();
  await new Promise((resolve, reject) => {
    const handleListenError = (error) => reject(error);
    server.once("error", handleListenError);
    server.listen(port, listenHost, () => {
      server.off("error", handleListenError);
      writePidFileSync(pidFilePath);
      console.log(
        `Yunxiao assistant service listening on ${serviceBaseUrl} (storage=${storageBackend})`,
      );
      console.log(
        `[INFO] runtime packaged=${isPackagedRuntime} resources=${resourceRootDir} data=${dataRootDir} artifacts=${envConfig.outputDir}`,
      );
      if (autoOpenBrowser) {
        openAssistantPage(buildAssistantPageUrl("/"));
      }
      if (wecomAibotConfig.enabled) {
        try {
          wecomAibot.start();
        } catch (error) {
          console.error(`[ERROR] WeCom AI Bot startup failed: ${error.message}`);
        }
      }
      startWorklogReminderScheduler();
      resolve();
    });
  });
}

process.on("uncaughtException", (error) => {
  console.error(`[FATAL] uncaughtException: ${error?.stack || error?.message || error}`);
});

process.on("unhandledRejection", (reason) => {
  console.error(`[FATAL] unhandledRejection: ${reason?.stack || reason?.message || reason}`);
});

process.on("beforeExit", (code) => {
  console.warn(`[WARN] process beforeExit with code ${code}`);
});

process.on("exit", (code) => {
  removePidFileSync(pidFilePath);
  console.warn(`[WARN] process exit with code ${code}`);
});

process.on("SIGINT", () => {
  console.warn("[WARN] received SIGINT, shutting down service");
  removePidFileSync(pidFilePath);
  stopWorklogReminderScheduler();
  wecomAibot.stop();
  closePersistentStorage();
  process.exit(0);
});

process.on("SIGTERM", () => {
  console.warn("[WARN] received SIGTERM, shutting down service");
  removePidFileSync(pidFilePath);
  stopWorklogReminderScheduler();
  wecomAibot.stop();
  closePersistentStorage();
  process.exit(0);
});

process.on("SIGHUP", () => {
  console.warn("[WARN] received SIGHUP, shutting down service");
  removePidFileSync(pidFilePath);
  stopWorklogReminderScheduler();
  wecomAibot.stop();
  closePersistentStorage();
  process.exit(0);
});

async function shutdownServer() {
  removePidFileSync(pidFilePath);
  stopWorklogReminderScheduler();
  wecomAibot.stop();
  await closePersistentStorage();
  if (server.listening) {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

function createClientFromRequest(body, headers) {
  const ownerUserId = normalizeOwnerUserId(body?.ownerUserId || headers["x-owner-user-id"] || "");
  const binding = ownerUserId ? getUserBinding(ownerUserId) : null;
  const pat = body?.pat || headers["x-yunxiao-token"] || binding?.pat || envConfig.pat;
  const domain = body?.domain || headers["x-yunxiao-domain"] || binding?.domain || envConfig.domain;

  return createYunxiaoClient({
    ...envConfig,
    pat,
    domain,
  });
}

function resolveRequestDomain(body, headers) {
  const ownerUserId = normalizeOwnerUserId(body?.ownerUserId || headers["x-owner-user-id"] || "");
  const binding = ownerUserId ? getUserBinding(ownerUserId) : null;
  return resolveYunxiaoDomain({
    explicitDomain: body?.domain || headers["x-yunxiao-domain"],
    environmentDomain: envConfig.domain,
    bindingDomain: binding?.domain,
  });
}

function createClientForBoundOwnerUser(ownerUserId) {
  const binding = getUserBinding(ownerUserId);
  if (!binding?.pat) {
    throw new Error(
      `你还没有登录。请先打开 ${buildAssistantPageUrl("/")} ，填写个人访问令牌并登录。`,
    );
  }

  return createYunxiaoClient({
    ...envConfig,
    pat: binding.pat,
    domain: resolveYunxiaoDomain({
      environmentDomain: envConfig.domain,
      bindingDomain: binding.domain,
    }),
  });
}

function resolveServiceBaseUrl({ explicitBaseUrl, port }) {
  const normalizedExplicitBaseUrl = String(explicitBaseUrl || "").trim();
  if (normalizedExplicitBaseUrl) {
    return normalizedExplicitBaseUrl.replace(/\/+$/, "");
  }

  return `http://127.0.0.1:${port}`;
}

function writePidFileSync(filePath) {
  if (!filePath) {
    return;
  }

  try {
    fsSync.mkdirSync(path.dirname(filePath), { recursive: true });
    fsSync.writeFileSync(filePath, `${process.pid}\n`, "utf8");
  } catch (error) {
    console.warn(`[WARN] failed to write pid file: ${error.message}`);
  }
}

function removePidFileSync(filePath) {
  if (!filePath) {
    return;
  }

  try {
    if (fsSync.existsSync(filePath)) {
      fsSync.unlinkSync(filePath);
    }
  } catch (error) {
    console.warn(`[WARN] failed to remove pid file: ${error.message}`);
  }
}

function resolveReadonlyConfigPath(filename) {
  return path.resolve(resourceRootDir, "config", filename);
}

function resolveWritableConfigPath(filename, fallbackValue) {
  if (!isPackagedRuntime && !String(process.env.APP_DATA_DIR || "").trim()) {
    return resolveReadonlyConfigPath(filename);
  }

  const targetPath = path.resolve(dataRootDir, "config", filename);
  ensureJsonFileSync(targetPath, resolveReadonlyConfigPath(filename), fallbackValue);
  return targetPath;
}

function ensureJsonFileSync(targetPath, seedPath, fallbackValue) {
  if (fsSync.existsSync(targetPath)) {
    return;
  }

  fsSync.mkdirSync(path.dirname(targetPath), { recursive: true });
  if (seedPath && fsSync.existsSync(seedPath)) {
    fsSync.copyFileSync(seedPath, targetPath);
    return;
  }

  fsSync.writeFileSync(targetPath, `${JSON.stringify(fallbackValue, null, 2)}\n`, "utf8");
}

function resolveRuntimeOutputDir(outputDir) {
  const normalizedOutputDir = String(outputDir || "").trim();
  if (!normalizedOutputDir) {
    return path.resolve(dataRootDir, "artifacts");
  }

  if (path.isAbsolute(normalizedOutputDir)) {
    return normalizedOutputDir;
  }

  return path.resolve(dataRootDir, normalizedOutputDir);
}

function detectRuntimeEnvironment(currentPathname = "/") {
  const hostname = String(os.hostname() || "").trim();
  const username = normalizeText(String(os.userInfo?.().username || "").trim());
  const interfaces = os.networkInterfaces();
  const ipv4Entries = [];

  for (const [name, items] of Object.entries(interfaces || {})) {
    for (const item of items || []) {
      if (!item || item.internal || item.family !== "IPv4") {
        continue;
      }

      const address = String(item.address || "").trim();
      if (!address) {
        continue;
      }

      ipv4Entries.push({
        name: String(name || "").trim(),
        address,
      });
    }
  }

  const privateIpv4Entries = ipv4Entries.filter((item) => isPrivateIpv4(item.address));
  const pages = normalizeEnvironmentPages(environmentRulesConfig.pages);
  const defaultTargetPath = normalizeEnvironmentTargetPath(environmentRulesConfig.defaultTargetPath || "/");
  const rules = normalizeEnvironmentRules(environmentRulesConfig.rules, defaultTargetPath);
  const matchedRule = matchEnvironmentRule(
    {
      hostname,
      hostnameNormalized: normalizeText(hostname),
      username,
      platform: normalizeText(process.platform),
      currentPathname: normalizeEnvironmentTargetPath(currentPathname || "/"),
      ipv4Addresses: ipv4Entries.map((item) => item.address),
      interfaceNames: ipv4Entries.map((item) => item.name),
    },
    rules,
  );
  const targetPath = matchedRule?.targetPath || defaultTargetPath;
  const matchedPage = pages.find((item) => item.pathname === targetPath) || null;

  return {
    hostname,
    username,
    platform: process.platform,
    currentPathname: normalizeEnvironmentTargetPath(currentPathname || "/"),
    targetPath,
    targetLabel: matchedPage?.label || targetPath,
    matchedRule: matchedRule
      ? {
          id: matchedRule.id,
          name: matchedRule.name,
          priority: matchedRule.priority,
        }
      : null,
    privateIpv4Addresses: privateIpv4Entries.map((item) => item.address),
    interfaces: privateIpv4Entries,
    pages,
  };
}

function getWindowsStartupStatus() {
  const supported = process.platform === "win32" && Boolean(process.env.APPDATA);
  const startupDir = supported ? getWindowsStartupDir() : "";
  const startupFile = startupDir ? path.join(startupDir, WINDOWS_STARTUP_ENTRY_NAME) : "";
  const targetPath = getWindowsStartupTargetPath();
  const launcherExists = targetPath ? fsSync.existsSync(targetPath) : false;
  const existingContent = startupFile && fsSync.existsSync(startupFile)
    ? readStartupLauncherText(startupFile)
    : "";
  const existingTarget = extractStartupTarget(existingContent);
  const pointsToCurrentPackage = Boolean(
    existingTarget && targetPath && pathsEqual(existingTarget, targetPath),
  );

  return {
    supported,
    enabled: supported && pointsToCurrentPackage && launcherExists,
    startupFile,
    targetPath,
    existingTarget,
    pointsToCurrentPackage,
    launcherExists,
  };
}

async function setWindowsStartupEnabled(enabled) {
  const status = getWindowsStartupStatus();
  if (!status.supported) {
    throw new Error("当前系统不支持写入 Windows 当前用户启动项。");
  }

  if (enabled) {
    if (!status.launcherExists) {
      throw new Error("没有找到云效助手启动程序，请确认本地程序文件完整。");
    }
    await fs.mkdir(path.dirname(status.startupFile), { recursive: true });
    await fs.writeFile(
      status.startupFile,
      encodeUtf16LeWithBom(buildWindowsStartupLauncherVbs(status.targetPath)),
    );
    console.log(`[INFO] Windows startup enabled: ${status.startupFile} -> ${status.targetPath}`);
  } else if (fsSync.existsSync(status.startupFile)) {
    await fs.unlink(status.startupFile);
    console.log(`[INFO] Windows startup disabled: ${status.startupFile}`);
  }

  return getWindowsStartupStatus();
}

function getWindowsStartupDir() {
  return path.join(
    process.env.APPDATA || "",
    "Microsoft",
    "Windows",
    "Start Menu",
    "Programs",
    "Startup",
  );
}

function getWindowsStartupTargetPath() {
  return String(process.env.APP_STARTUP_TARGET || "").trim() || path.join(appRootDir, "start-hidden.vbs");
}

function buildWindowsStartupLauncherVbs(targetPath) {
  const targetArgs = String(process.env.APP_STARTUP_ARGS || "").trim();
  return [
    'Set shell = CreateObject("WScript.Shell")',
    `target = "${escapeVbsString(targetPath)}"`,
    `shell.Run Chr(34) & target & Chr(34) & "${targetArgs ? ` ${escapeVbsString(targetArgs)}` : ""}", 0, False`,
    "",
  ].join("\r\n");
}

function escapeVbsString(value) {
  return String(value || "").replace(/"/g, '""');
}

function encodeUtf16LeWithBom(text) {
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(String(text || ""), "utf16le")]);
}

function readStartupLauncherText(filePath) {
  try {
    const content = fsSync.readFileSync(filePath);
    if (content.length >= 2 && content[0] === 0xff && content[1] === 0xfe) {
      return content.subarray(2).toString("utf16le");
    }
    return content.toString("utf8");
  } catch {
    return "";
  }
}

function extractStartupTarget(content) {
  const text = String(content || "").replace(/\u0000/g, "");
  const targetMatch = text.match(/target\s*=\s*"([^"]+)"/i);
  if (targetMatch?.[1]) {
    return normalizeStartupPathText(targetMatch[1]);
  }

  const fallbackMatch = text.match(/([A-Z]:\\[^"\r\n]*start-hidden\.vbs)/i);
  return fallbackMatch?.[1] ? normalizeStartupPathText(fallbackMatch[1]) : "";
}

function normalizeStartupPathText(value) {
  return String(value || "").trim().replace(/\\\\/g, "\\");
}

function pathsEqual(left, right) {
  try {
    return path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase();
  } catch {
    return normalizeStartupPathText(left).toLowerCase() === normalizeStartupPathText(right).toLowerCase();
  }
}

function normalizeEnvironmentPages(pages) {
  const fallbackPages = [
    { id: "task-home", label: "新建任务页", pathname: "/" },
    { id: "task-templates", label: "任务模板页", pathname: "/task-templates.html" },
    { id: "worklog-templates", label: "工时模板页", pathname: "/worklog-templates.html" },
  ];
  const source = Array.isArray(pages) && pages.length > 0 ? pages : fallbackPages;
  return source
    .map((item) => ({
      id: String(item?.id || "").trim(),
      label: String(item?.label || item?.pathname || "").trim(),
      pathname: normalizeEnvironmentTargetPath(item?.pathname || "/"),
    }))
    .filter((item) => item.id && item.label && item.pathname);
}

function normalizeEnvironmentRules(rules, defaultTargetPath) {
  return (Array.isArray(rules) ? rules : [])
    .map((rule, index) => ({
      id: String(rule?.id || `environment-rule-${index + 1}`).trim(),
      name: String(rule?.name || rule?.id || `环境规则 ${index + 1}`).trim(),
      priority: Number.isFinite(Number(rule?.priority)) ? Number(rule.priority) : 0,
      targetPath: normalizeEnvironmentTargetPath(rule?.targetPath || defaultTargetPath),
      match: rule?.match && typeof rule.match === "object" ? rule.match : {},
      order: index,
    }))
    .sort((left, right) => {
      if (left.priority !== right.priority) {
        return right.priority - left.priority;
      }
      return left.order - right.order;
    });
}

function matchEnvironmentRule(context, rules) {
  for (const rule of rules) {
    if (matchesEnvironmentRule(context, rule.match)) {
      return rule;
    }
  }
  return null;
}

function matchesEnvironmentRule(context, match) {
  return (
    matchesTextPatterns(context.hostnameNormalized, match.hostnameIncludes) &&
    matchesTextPatterns(context.username, match.usernameIncludes) &&
    matchesTextPatterns(context.platform, match.platformIncludes) &&
    matchesCollectionPatterns(context.ipv4Addresses, match.ipStartsWith, "startsWith") &&
    matchesCollectionPatterns(context.ipv4Addresses, match.ipIncludes, "includes") &&
    matchesCollectionPatterns(context.interfaceNames, match.interfaceNameIncludes, "includes")
  );
}

function matchesTextPatterns(value, patterns) {
  const normalizedValue = normalizeText(value);
  const normalizedPatterns = normalizeTextArray(patterns);
  if (normalizedPatterns.length === 0) {
    return true;
  }

  return normalizedPatterns.some((pattern) => normalizedValue.includes(pattern));
}

function matchesCollectionPatterns(values, patterns, mode) {
  const normalizedPatterns = normalizeTextArray(patterns);
  if (normalizedPatterns.length === 0) {
    return true;
  }

  const normalizedValues = uniqueStrings(values.map((item) => normalizeText(item)));
  return normalizedPatterns.some((pattern) =>
    normalizedValues.some((value) =>
      mode === "startsWith" ? value.startsWith(pattern) : value.includes(pattern),
    ),
  );
}

function normalizeEnvironmentTargetPath(value) {
  const text = String(value || "/").trim();
  if (!text || text === "/") {
    return "/";
  }
  return text.startsWith("/") ? text : `/${text}`;
}

function isPrivateIpv4(address) {
  const normalizedAddress = String(address || "").trim();
  return (
    normalizedAddress.startsWith("10.") ||
    normalizedAddress.startsWith("192.168.") ||
    normalizedAddress.startsWith("172.16.") ||
    normalizedAddress.startsWith("172.17.") ||
    normalizedAddress.startsWith("172.18.") ||
    normalizedAddress.startsWith("172.19.") ||
    normalizedAddress.startsWith("172.20.") ||
    normalizedAddress.startsWith("172.21.") ||
    normalizedAddress.startsWith("172.22.") ||
    normalizedAddress.startsWith("172.23.") ||
    normalizedAddress.startsWith("172.24.") ||
    normalizedAddress.startsWith("172.25.") ||
    normalizedAddress.startsWith("172.26.") ||
    normalizedAddress.startsWith("172.27.") ||
    normalizedAddress.startsWith("172.28.") ||
    normalizedAddress.startsWith("172.29.") ||
    normalizedAddress.startsWith("172.30.") ||
    normalizedAddress.startsWith("172.31.")
  );
}

function normalizeText(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeTextArray(values) {
  return uniqueStrings(
    (Array.isArray(values) ? values : [])
      .map((item) => normalizeText(item))
      .filter(Boolean),
  );
}

async function handleWecomAibotTextMessage(frame, helpers) {
  const body = frame?.body || {};
  const text = String(body?.text?.content || "").trim();
  const normalized = normalizeBotText(text);
  const fromUserId = extractWecomFromUserId(body);
  rememberWecomAibotChat(body);
  try {
    await autoLinkWecomUserToSingleLocalBinding(fromUserId);
  } catch (error) {
    console.warn(`[WARN] user-binding auto-link failed: ${error.message}`);
  }
  const session = fromUserId ? wecomBotSessions.get(fromUserId) : null;

  if (!isWecomUserBound(fromUserId)) {
    if (fromUserId) {
      wecomBotSessions.delete(fromUserId);
    }
    await helpers.replyText(frame, formatWecomLoginRequiredReply(fromUserId));
    return true;
  }

  if (session?.type === "effort-select") {
    if (matchesBotCommand(normalized, ["取消", "退出", "结束"])) {
      wecomBotSessions.delete(fromUserId);
      await helpers.replyText(frame, "已取消本次工时分配。需要时再发“工时”重新开始。");
      return true;
    }

    if (matchesBotCommand(normalized, ["模板", "工时模板", "查看模板", "查看当前工时模板"])) {
      await helpers.replyText(
        frame,
        formatWecomWorklogTemplateReply("当前工时模板如下。", fromUserId),
      );
      return true;
    }

    const manualHourAssignments = parseBotManualHoursSelection(text, { plusOnly: true });
    if (manualHourAssignments.length > 0) {
      const applied = applyManualEffortHoursFromAvailable(session, manualHourAssignments);
      if (!applied.ok) {
        await helpers.replyText(frame, applied.error || "自选任务分配格式有误，请用“1+2、3+6”。");
        return true;
      }

      session.type = "effort-draft";
      await helpers.replyText(
        frame,
        formatWecomEffortDraftReply(
          session,
          `已按自选任务分配 ${applied.labels.join("、")}，请确认后提交。`,
        ),
      );
      return true;
    }

    const confirmAllSelected =
      matchesBotCommand(normalized, ["全选", "全部", "全部任务"]) || isBotZeroShortcut(text);
    const selectedIndexes = confirmAllSelected ?
      session.availableItems.map((_, index) => index + 1) :
      parseBotTaskIndexSelection(text);

    if (selectedIndexes.length === 0) {
      await helpers.replyText(
        frame,
        "请回复要分配工时的任务编号，例如：1,3,4；如果当前任务都要，直接回复 0。",
      );
      return true;
    }

    const selectedItems = pickEffortDraftItems(session.availableItems, selectedIndexes);
    if (selectedItems.length === 0) {
      await helpers.replyText(
        frame,
        `没有匹配到可选任务。当前任务编号范围是 1-${session.availableItems.length}。`,
      );
      return true;
    }

    session.items = rebalanceEffortItems(selectedItems, session.totalHours || BOT_DEFAULT_TOTAL_HOURS);

    if (confirmAllSelected) {
      const client = createClientForBoundOwnerUser(fromUserId);
      const result = await submitEffortDraft(client, session);
      wecomBotSessions.delete(fromUserId);
      await helpers.replyText(frame, formatWecomEffortSubmitReply(result));
      return true;
    }

    session.type = "effort-draft";
    await helpers.replyText(
      frame,
      formatWecomEffortDraftReply(
        session,
        `已按工时模板“${session.templateName}”选择 ${session.items.length} 条任务并完成工时分配。`,
      ),
    );
    return true;
  }

  if (session?.type === "effort-draft") {
    if (matchesBotCommand(normalized, ["重选", "重选任务", "重新选任务"])) {
      session.type = "effort-select";
      session.items = [];
      await helpers.replyText(
        frame,
        formatWecomTaskSelectionReply(session, "已回到任务选择阶段，请重新回复任务编号。"),
      );
      return true;
    }

    if (matchesBotCommand(normalized, ["明细", "草稿", "查看草稿", "今天任务", "今日任务"])) {
      await helpers.replyText(
        frame,
        formatWecomEffortDraftReply(session, "这是你当前保留的工时草稿。"),
      );
      return true;
    }

    if (matchesBotCommand(normalized, ["取消", "退出", "结束"])) {
      wecomBotSessions.delete(fromUserId);
      await helpers.replyText(frame, "已取消本次填工时草稿。需要时再发“工时”重新开始。");
      return true;
    }

    const manualHourAssignments = parseBotManualHoursSelection(text);
    if (manualHourAssignments.length > 0) {
      const applied = applyManualEffortHours(session, manualHourAssignments);
      if (!applied.ok) {
        await helpers.replyText(frame, applied.error || "手动工时格式有误，请用“1、5”或“2:1.5”。");
        return true;
      }

      await helpers.replyText(
        frame,
        formatWecomEffortDraftReply(
          session,
          `已手动设置 ${applied.labels.join("、")}，其余任务已按剩余 ${formatHours(applied.remainingHours)}h 自动分配。`,
        ),
      );
      return true;
    }

    if (matchesBotCommand(normalized, ["确认", "确定", "确认提交", "提交", "同意"])) {
      const client = createClientForBoundOwnerUser(fromUserId);
      const result = await submitEffortDraft(client, session);
      wecomBotSessions.delete(fromUserId);
      await helpers.replyText(frame, formatWecomEffortSubmitReply(result));
      return true;
    }

    if (isBotZeroShortcut(text)) {
      const client = createClientForBoundOwnerUser(fromUserId);
      const result = await submitEffortDraft(client, session);
      wecomBotSessions.delete(fromUserId);
      await helpers.replyText(frame, formatWecomEffortSubmitReply(result));
      return true;
    }

    if (matchesBotCommand(normalized, ["保留", "全部保留", "不删"])) {
      await helpers.replyText(
        frame,
        formatWecomEffortDraftReply(session, "当前任务保持不变，回复“确认”即可提交。"),
      );
      return true;
    }

    if (matchesBotCommand(normalized, ["重算", "重新分配", "重新计算"])) {
      session.items = rebalanceEffortItems(session.items, session.totalHours || BOT_DEFAULT_TOTAL_HOURS);
      await helpers.replyText(
        frame,
        formatWecomEffortDraftReply(
          session,
          `我已按总工时 ${formatHours(session.totalHours || BOT_DEFAULT_TOTAL_HOURS)} 小时重新平均分配。`,
        ),
      );
      return true;
    }

    const updatedTotalHours = parseBotHoursCommand(text);
    if (updatedTotalHours !== null) {
      if (updatedTotalHours <= 0 || updatedTotalHours > 24) {
        await helpers.replyText(frame, "总工时请输入 0 到 24 之间的数字，例如：改总工时 6.5");
        return true;
      }

      session.totalHours = roundToTwo(updatedTotalHours);
      session.items = rebalanceEffortItems(session.items, session.totalHours);
      await helpers.replyText(
        frame,
        formatWecomEffortDraftReply(
          session,
          `已把今日总工时改为 ${formatHours(session.totalHours)} 小时，并重新平均分配。`,
        ),
      );
      return true;
    }

    const removedIndexes = parseBotRemoveSelection(text);
    if (removedIndexes.length > 0) {
      const applied = removeEffortDraftItems(session, removedIndexes);
      if (applied.removedCount === 0) {
        await helpers.replyText(frame, `没有匹配到可移除的序号。当前可选范围是 1-${session.items.length}。`);
        return true;
      }

      if (session.items.length === 0) {
        wecomBotSessions.delete(fromUserId);
        await helpers.replyText(frame, "你已把任务全部移除，本次不提交工时。需要时再发“工时”重新开始。");
        return true;
      }

      await helpers.replyText(
        frame,
        formatWecomEffortDraftReply(
          session,
          `已移除 ${applied.removedLabels.join("、")}，我已重新按 ${formatHours(session.totalHours || BOT_DEFAULT_TOTAL_HOURS)} 小时平均分配。`,
        ),
      );
      return true;
    }

    if (parseBotIndexSelection(text).length > 0) {
      await helpers.replyText(
        frame,
        "当前在工时草稿阶段。要删任务请回复“删 2”，要重新选任务请回复“重选”。",
      );
      return true;
    }
  }

  if (matchesBotCommand(normalized, ["帮助", "菜单", "开始", "首页", "功能", "快捷", "快捷方式", "快速开始", "1"])) {
    await helpers.replyText(frame, BOT_ENTRY_HINT);
    return true;
  }

  if (matchesBotCommand(normalized, ["新建任务", "建任务", "创建任务", "新任务"])) {
    await helpers.replyText(
      frame,
      [
        `新建任务入口：${buildAssistantPageUrl("/")}`,
        `任务模板页：${buildAssistantPageUrl("/task-templates.html")}`,
        "首次使用请先在新建任务页填写个人访问令牌，并保存绑定；企业微信身份会自动识别。",
      ].join("\n"),
    );
    return true;
  }

  if (matchesBotCommand(normalized, ["状态", "能力", "功能状态"])) {
    await helpers.replyText(
      frame,
      [
        "当前可直接用：",
        "- 工时",
        "- 新建任务页面入口",
        "",
        "建议先发：工时",
      ].join("\n"),
    );
    return true;
  }

  if (matchesBotCommand(normalized, ["模板", "模板列表", "查模板", "看模板"])) {
    await helpers.replyText(frame, "模板已放到页面里处理。请发送：新建任务。");
    return true;
  }

  if (matchesBotCommand(normalized, ["项目", "项目列表", "查项目", "看项目"])) {
    await helpers.replyText(frame, "项目、迭代和需求已放到新建任务页面里处理。请发送：新建任务。");
    return true;
  }

  if (matchesBotCommand(normalized, ["参与者", "成员", "加参与者", "选人"])) {
    await helpers.replyText(frame, "参与者已放到新建任务页面里处理。请发送：新建任务。");
    return true;
  }

  if (matchesBotCommand(normalized, ["工时模板", "填工时模板", "报工模板"])) {
    await helpers.replyText(
      frame,
      formatWecomWorklogTemplateReply("当前可用工时模板如下。", fromUserId),
    );
    return true;
  }

  if (
    matchesBotCommand(normalized, [
      "工时",
      "填工时",
      "报工",
      "记工时",
      "开始填工时",
      "今天任务",
      "今日任务",
      "今天工时",
      "工时草稿",
    ])
  ) {
    await beginWecomEffortDraft({ frame, helpers, fromUserId });
    return true;
  }

  if (matchesBotCommand(normalized, ["确认工时", "工时确认", "已完成工时", "工时已完成"])) {
    await helpers.replyText(
      frame,
      [
        "好的，已收到你今天的工时确认。",
        `如需再次打开工时模板页：${buildAssistantPageUrl("/worklog-templates.html")}`,
      ].join("\n"),
    );
    return true;
  }

  if (matchesBotCommand(normalized, ["明细", "草稿", "查看草稿", "重算", "重新分配", "重新计算"])) {
    await helpers.replyText(
      frame,
      "你当前还没有开始本次工时分配。先发“工时”，我会把当前模板和今日任务发给你。",
    );
    return true;
  }

  if (parseBotHoursCommand(text) !== null) {
    await helpers.replyText(
      frame,
      "你当前还没有开始本次工时分配。先发“工时”，再调整总工时。",
    );
    return true;
  }

  await helpers.replyText(frame, BOT_ENTRY_HINT);
  return true;
}

async function handleWecomAibotEventMessage(frame) {
  const body = frame?.body || {};
  const eventType = String(
    body?.event?.type ||
      body?.event?.event_type ||
      body?.event?.eventtype ||
      "",
  ).trim();
  const fromUserId = extractWecomFromUserId(body);
  rememberWecomAibotChat(body);
  try {
    await autoLinkWecomUserToSingleLocalBinding(fromUserId);
  } catch (error) {
    console.warn(`[WARN] user-binding auto-link from event failed: ${error.message}`);
  }

  if (fromUserId) {
    console.log(
      `[INFO] WeCom AI Bot remembered event user suffix=${fromUserId.slice(-6)} event=${eventType || "unknown"}`,
    );
  }
  return false;
}

async function beginWecomEffortDraft({ frame, helpers, fromUserId }) {
  if (!fromUserId) {
    await helpers.replyText(frame, "没有识别到你的企业微信账号，暂时无法读取个人任务。");
    return;
  }

  let client;
  try {
    client = createClientForBoundOwnerUser(fromUserId);
  } catch (error) {
    await helpers.replyText(frame, error.message);
    return;
  }

  const worklogDate = toDateOnly(new Date());
  const draft = await buildWecomEffortDraft(client, {
    organizationId: envConfig.organizationId,
    worklogDate,
    assigneeHint: fromUserId,
  });
  const selectedTemplate = getSelectedWorklogTemplate(fromUserId);
  const effectiveTotalHours = getEffectiveWorklogTotalHours(worklogDate);

  if (draft.items.length === 0) {
    const emptyReasonLines = draft.meta?.collected === 0
      ? [
          "已连接云效，但工作项 API 没有返回候选任务。",
          `项目扫描：${draft.meta.projects || 0} 个项目，成功扫描 ${draft.meta.scannedProjects || 0} 个，失败 ${draft.meta.failedProjects || 0} 个。`,
        ]
      : [
          `候选任务：共 ${draft.meta?.collected || 0} 条，当前用户相关 ${draft.meta?.userScoped || 0} 条，未完成 ${draft.meta?.open || 0} 条，日期命中 ${draft.meta?.active || 0} 条。`,
        ];
    await helpers.replyText(
      frame,
      [
        `今天（${worklogDate}）没有筛到计划时间覆盖当天的任务。`,
        "筛选规则：计划开始时间 <= 今天 <= 计划完成时间。",
        "状态规则：待处理/进行中等未完成状态会纳入，只排除已完成。",
        ...emptyReasonLines,
        "如果今天确实要报工，可以先去本地页面手动处理，后续我再给你补“手动补选任务”能力。",
      ].join("\n"),
    );
    return;
  }

  if (!selectedTemplate) {
    await helpers.replyText(
      frame,
      [
        "当前还没有可用的工时模板。",
        `请先打开工时模板页新增并选中一个：${buildAssistantPageUrl("/worklog-templates.html")}`,
      ].join("\n"),
    );
    return;
  }

  if (fromUserId) {
    wecomBotSessions.set(fromUserId, {
      type: "effort-select",
      worklogDate,
      templateId: selectedTemplate.id,
      templateName: selectedTemplate.name,
      totalHours: effectiveTotalHours,
      descriptionTemplate: selectedTemplate.descriptionTemplate || "",
      availableItems: draft.items.map((item) => ({ ...item, hours: undefined })),
      items: [],
    });
  }

  await helpers.replyText(
    frame,
    formatWecomTaskSelectionReply(
      fromUserId ? wecomBotSessions.get(fromUserId) : {
        type: "effort-select",
        worklogDate,
        templateId: selectedTemplate.id,
        templateName: selectedTemplate.name,
        totalHours: effectiveTotalHours,
        descriptionTemplate: selectedTemplate.descriptionTemplate || "",
        availableItems: draft.items.map((item) => ({ ...item, hours: undefined })),
      },
      "",
    ),
  );
}

function normalizeBotText(text) {
  return String(text || "").trim().replace(/\s+/g, "").toLowerCase();
}

function matchesBotCommand(normalized, keywords) {
  return keywords.some((keyword) => normalizeBotText(keyword) === normalized);
}

function findProjectNameById(spaceId) {
  const project = fallbackProjects.find((item) => item.id === spaceId);
  return project?.name || spaceId || "未配置";
}

function describeTemplateParticipants(template) {
  const names = [];
  const departmentNames = new Map(
    (participantConfig.departments || []).map((department) => [department.id, department.name]),
  );

  for (const departmentId of template.departmentIds || []) {
    names.push(departmentNames.get(departmentId) || departmentId);
  }

  for (const userId of template.memberUserIds || []) {
    names.push(userId);
  }

  return names.length > 0 ? names.join("、") : "默认不带参与者";
}

function getRequestOwnerUserId(url, body, headers) {
  return normalizeOwnerUserId(
    body?.ownerUserId ||
      headers?.["x-owner-user-id"] ||
      url?.searchParams?.get("ownerUserId") ||
      "",
  );
}

function normalizeUserBindings(items) {
  if (!Array.isArray(items)) {
    return [];
  }

  return items
    .map((item) => {
      const ownerUserId = normalizeOwnerUserId(item?.ownerUserId);
      const pat = String(item?.pat || "").trim();

      if (!ownerUserId || !pat) {
        return null;
      }

      return {
        ownerUserId,
        pat,
        domain: String(item?.domain || envConfig.domain || "").trim(),
        wecomUserId: normalizeWecomUserId(item?.wecomUserId || ""),
        yunxiaoUserId: String(item?.yunxiaoUserId || "").trim(),
        departmentId: String(item?.departmentId || "").trim(),
        departmentName: String(item?.departmentName || "").trim(),
        displayName: String(item?.displayName || "").trim(),
        resolvedOrganizationId: String(item?.resolvedOrganizationId || "").trim(),
        updatedAt: String(item?.updatedAt || "").trim(),
      };
    })
    .filter(Boolean);
}

function normalizeWecomAibotChats(items) {
  if (!Array.isArray(items)) {
    return [];
  }

  return items
    .map((item) => {
      const wecomUserId = normalizeWecomUserId(item?.wecomUserId || item?.fromUserId || "");
      const chatId = String(item?.chatId || "").trim();
      if (!wecomUserId || !chatId) {
        return null;
      }

      return {
        wecomUserId,
        chatId,
        chatType: String(item?.chatType || "").trim(),
        source: String(item?.source || "saved").trim(),
        updatedAt: String(item?.updatedAt || "").trim(),
      };
    })
    .filter(Boolean);
}

function getUserBinding(ownerUserId = "") {
  const normalizedOwnerUserId = normalizeOwnerUserId(ownerUserId);
  const normalizedWecomUserId = normalizeWecomUserId(ownerUserId);
  if (!normalizedOwnerUserId && !normalizedWecomUserId) {
    return null;
  }

  const exact = userBindings.find((item) => {
    if (normalizedOwnerUserId && item.ownerUserId === normalizedOwnerUserId) {
      return true;
    }
    return (
      normalizedWecomUserId &&
      normalizeWecomUserId(item.wecomUserId || "") === normalizedWecomUserId
    );
  }) || null;
  if (exact) {
    return exact;
  }
  return normalizedOwnerUserId === LOCAL_OWNER_USER_ID && userBindings.length === 1
    ? userBindings[0]
    : null;
}

function upsertUserBinding(binding) {
  const normalizedBinding = normalizeUserBindings([binding])[0];
  if (!normalizedBinding) {
    throw new Error("个人绑定信息不完整。");
  }

  userBindings = userBindings.filter((item) => {
    if (item.ownerUserId === normalizedBinding.ownerUserId) {
      return false;
    }
    return !(
      normalizedBinding.wecomUserId &&
      normalizeWecomUserId(item.wecomUserId || "") === normalizedBinding.wecomUserId
    );
  });
  userBindings.push(normalizedBinding);
}

function toUserBindingSummary(binding) {
  if (!binding) {
    return null;
  }

  return {
    ownerUserId: binding.ownerUserId,
    domain: binding.domain,
    wecomUserId: binding.wecomUserId || "",
    yunxiaoUserId: binding.yunxiaoUserId || "",
    departmentId: binding.departmentId || "",
    departmentName: binding.departmentName || "",
    displayName: binding.displayName,
    resolvedOrganizationId: binding.resolvedOrganizationId,
    updatedAt: binding.updatedAt,
  };
}

function extractYunxiaoUserIdFromUser(user) {
  return String(
    user?.userId ||
      user?.id ||
      user?.accountId ||
      user?.accountID ||
      user?.aliyunPk ||
      user?.pk ||
      "",
  ).trim();
}

function findOrganizationDepartmentById(departmentId) {
  const targetId = String(departmentId || "").trim();
  if (!targetId) {
    return null;
  }

  const stack = [...(organizationDepartmentConfig.items || [])];
  while (stack.length > 0) {
    const item = stack.shift();
    if (item?.id === targetId) {
      return item;
    }
    stack.push(...(item?.children || []));
  }

  return null;
}

function getTaskTemplatesForOwner(ownerUserId = "") {
  return taskTemplates;
}

function getWorklogTemplatesForOwner(ownerUserId = "") {
  return worklogTemplates;
}

function canAccessTemplate(template, ownerUserId = "") {
  return Boolean(template);
}

function extractWecomFromUserId(body) {
  return String(
    body?.from?.userid ||
      body?.from?.user_id ||
      body?.from_userid ||
      body?.sender?.userid ||
      body?.sender?.user_id ||
      "",
  ).trim();
}

function extractWecomChatId(body) {
  return String(
    body?.chatid ||
      body?.chat_id ||
      body?.conversation_id ||
      body?.conversationId ||
      body?.chat?.id ||
      "",
  ).trim();
}

function rememberWecomAibotChat(body) {
  const wecomUserId = normalizeWecomUserId(extractWecomFromUserId(body));
  if (!wecomUserId) {
    return;
  }

  const explicitChatId = extractWecomChatId(body);
  const chatType = String(body?.chattype || body?.chat_type || "").trim();
  const messageType = String(body?.msgtype || body?.message_type || "").trim();
  const hasTextMessage = messageType === "text" || Boolean(body?.text?.content);
  const eventType = String(
    body?.event?.type ||
      body?.event?.event_type ||
      body?.event?.eventtype ||
      "",
  ).trim();
  const chatId =
    explicitChatId || (chatType === "single" || eventType === "enter_chat" || hasTextMessage ? wecomUserId : "");
  if (!chatId) {
    return;
  }

  const item = {
    wecomUserId,
    chatId,
    chatType,
    source: explicitChatId
      ? "callback-chatid"
      : eventType
        ? `event-${eventType}`
        : hasTextMessage
          ? "text-userid-fallback"
          : "single-userid-fallback",
    updatedAt: new Date().toISOString(),
  };

  wecomAibotChats = [
    ...wecomAibotChats.filter((entry) => entry.wecomUserId !== wecomUserId),
    item,
  ];
  saveWecomAibotChatState().catch((error) => {
    console.warn(`[WARN] save WeCom AI Bot chat state failed: ${error.message}`);
  });
  console.log(`[INFO] WeCom AI Bot remembered chat target suffix=${wecomUserId.slice(-6)} source=${item.source}`);
}

async function autoLinkWecomUserToSingleLocalBinding(fromUserId) {
  const wecomUserId = normalizeWecomUserId(fromUserId);
  if (!wecomUserId) {
    return null;
  }

  const existing = getUserBinding(wecomUserId);
  if (existing?.pat) {
    return existing;
  }

  const candidates = userBindings.filter(
    (item) => item?.pat && !normalizeWecomUserId(item.wecomUserId || ""),
  );
  if (candidates.length !== 1) {
    return null;
  }

  const binding = candidates[0];
  upsertUserBinding({
    ...binding,
    wecomUserId,
    updatedAt: new Date().toISOString(),
  });
  await saveUserBindingConfig();
  console.log(
    `[INFO] user-binding auto-linked WeCom user for owner=${binding.ownerUserId} suffix=${wecomUserId.slice(-6)}`,
  );
  return getUserBinding(wecomUserId);
}

function isWecomUserBound(ownerUserId) {
  const binding = ownerUserId ? getUserBinding(ownerUserId) : null;
  return Boolean(binding?.pat);
}

function formatWecomLoginRequiredReply(fromUserId = "") {
  const wecomUserId = normalizeWecomUserId(fromUserId);
  const loginPath = wecomUserId
    ? `/?wecomUserId=${encodeURIComponent(wecomUserId)}&bindTs=${Date.now()}`
    : "/";
  return [
    "你还没有登录绑定。",
    `请先打开登录页面：${buildAssistantPageUrl(loginPath)}`,
    "完成个人访问令牌和云效用户绑定后，再发送：工时、新建任务。企业微信身份会自动识别。",
  ].join("\n");
}

function parseBotIndexSelection(text) {
  const matches = String(text || "").match(/\d+/g) || [];
  return matches.map((value) => Number(value)).filter((value) => Number.isInteger(value) && value > 0);
}

function stripBotTerminalPunctuation(text) {
  return String(text || "")
    .trim()
    .replace(/[。．.!！]+$/g, "")
    .trim();
}

function parseBotTaskIndexSelection(text) {
  const content = stripBotTerminalPunctuation(text);
  if (!content || /[+＋:：=]/.test(content)) {
    return [];
  }

  const normalized = content
    .replace(/[，,、；;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!/^\d+(?: \d+)*$/.test(normalized)) {
    return [];
  }

  return Array.from(new Set(parseBotIndexSelection(normalized)));
}

function parseBotHoursCommand(text) {
  const matched = String(text || "")
    .trim()
    .match(/(?:改总工时|总工时|改工时|工时改为|工时设为|设为)\s*[:：]?\s*(\d+(?:\.\d+)?)/i);
  if (!matched) {
    return null;
  }

  const value = Number(matched[1]);
  return Number.isFinite(value) ? value : null;
}

function isBotZeroShortcut(text) {
  return stripBotTerminalPunctuation(text) === "0";
}

function parseBotRemoveSelection(text) {
  const matched = String(text || "")
    .trim()
    .match(/^(?:删|删除|移除|去掉)\s*[:：]?\s*(.+)$/i);
  if (!matched) {
    return [];
  }

  return parseBotIndexSelection(matched[1]);
}

function parseBotManualHoursSelection(text, options = {}) {
  const content = stripBotTerminalPunctuation(text);
  if (!content) {
    return [];
  }

  if (options.plusOnly) {
    const normalized = content
      .replace(/[，,、；;]+/g, "、")
      .replace(/\s+/g, "")
      .trim();
    if (!/^\d+\+\d+(?:\.\d+)?(?:、\d+\+\d+(?:\.\d+)?)*$/.test(normalized)) {
      return [];
    }
  }

  const assignments = [];
  const parseContent = options.plusOnly ? content.replace(/[，,、；;]+/g, "、") : content;
  const matcher = options.plusOnly
    ? /(\d+)\s*\+\s*(\d+(?:\.\d+)?)/g
    : /(\d+)\s*(?:\+|、|,|，|:|：|=)\s*(\d+(?:\.\d+)?)/g;
  let matched;
  while ((matched = matcher.exec(parseContent)) !== null) {
    const index = Number(matched[1]);
    const hours = Number(matched[2]);
    if (!Number.isInteger(index) || index <= 0 || !Number.isFinite(hours)) {
      continue;
    }

    assignments.push({
      index,
      hours: roundToTwo(hours),
    });
  }

  if (assignments.length === 0) {
    return [];
  }

  // Keep the last assignment when the same index is specified repeatedly.
  const latestByIndex = new Map();
  for (const item of assignments) {
    latestByIndex.set(item.index, item.hours);
  }

  return Array.from(latestByIndex.entries()).map(([index, hours]) => ({ index, hours }));
}

function applyManualEffortHoursFromAvailable(session, assignments) {
  const availableItems = Array.isArray(session?.availableItems) ? session.availableItems : [];
  if (availableItems.length === 0) {
    return {
      ok: false,
      error: "当前没有可选任务，请先重新发送“工时”。",
    };
  }

  const selectedItems = [];
  const selectedAssignments = [];
  for (const assignment of assignments) {
    if (assignment.index < 1 || assignment.index > availableItems.length) {
      return {
        ok: false,
        error: `序号 ${assignment.index} 超出范围。当前可选范围是 1-${availableItems.length}。`,
      };
    }

    selectedItems.push(availableItems[assignment.index - 1]);
    selectedAssignments.push({
      index: selectedItems.length,
      hours: assignment.hours,
      originalIndex: assignment.index,
    });
  }

  session.items = selectedItems.map((item) => ({ ...item }));
  const applied = applyManualEffortHours(session, selectedAssignments);
  if (!applied.ok) {
    return applied;
  }

  return {
    ...applied,
    labels: selectedAssignments.map(
      (assignment) => `${assignment.originalIndex}=>${formatHours(assignment.hours)}h`,
    ),
  };
}

function applyManualEffortHours(session, assignments) {
  const items = Array.isArray(session?.items) ? session.items : [];
  if (items.length === 0) {
    return {
      ok: false,
      error: "当前没有可分配任务，请先重选任务。",
    };
  }

  const totalHours = roundToTwo(session.totalHours || BOT_DEFAULT_TOTAL_HOURS);
  const assignedMap = new Map();
  for (const assignment of assignments) {
    if (assignment.index < 1 || assignment.index > items.length) {
      return {
        ok: false,
        error: `序号 ${assignment.index} 超出范围。当前可选范围是 1-${items.length}。`,
      };
    }

    if (assignment.hours <= 0 || assignment.hours > 24) {
      return {
        ok: false,
        error: `序号 ${assignment.index} 的工时无效。单条任务工时需在 0 到 24 之间。`,
      };
    }

    assignedMap.set(assignment.index - 1, roundToTwo(assignment.hours));
  }

  let fixedHours = 0;
  for (const hours of assignedMap.values()) {
    fixedHours = roundToTwo(fixedHours + hours);
  }

  if (fixedHours > totalHours) {
    return {
      ok: false,
      error: `手动指定总工时 ${formatHours(fixedHours)}h 超过当前总工时 ${formatHours(totalHours)}h。请先改总工时或降低指定值。`,
    };
  }

  const remainingIndexes = items
    .map((_, index) => index)
    .filter((index) => !assignedMap.has(index));
  const remainingHours = roundToTwo(totalHours - fixedHours);

  if (remainingIndexes.length === 0 && remainingHours !== 0) {
    return {
      ok: false,
      error: `你已指定全部任务工时，但合计是 ${formatHours(fixedHours)}h，和总工时 ${formatHours(totalHours)}h 不一致。`,
    };
  }

  const nextItems = items.map((item, index) => {
    if (assignedMap.has(index)) {
      return {
        ...item,
        hours: assignedMap.get(index),
      };
    }
    return { ...item };
  });

  if (remainingIndexes.length > 0) {
    const base = Math.floor((remainingHours / remainingIndexes.length) * 100) / 100;
    let allocated = 0;
    remainingIndexes.forEach((index, idx) => {
      const hours =
        idx === remainingIndexes.length - 1
          ? roundToTwo(remainingHours - allocated)
          : roundToTwo(base);
      allocated = roundToTwo(allocated + hours);
      nextItems[index].hours = hours;
    });
  }

  session.items = nextItems;
  return {
    ok: true,
    labels: Array.from(assignedMap.entries()).map(
      ([index, hours]) => `${index + 1}=>${formatHours(hours)}h`,
    ),
    remainingHours,
  };
}

function removeEffortDraftItems(session, indexes) {
  const selectedIndexes = new Set(indexes);
  const removedLabels = [];
  const remaining = [];

  session.items.forEach((item, index) => {
    const itemIndex = index + 1;
    if (selectedIndexes.has(itemIndex)) {
      removedLabels.push(String(itemIndex));
      return;
    }
    remaining.push(item);
  });

  session.items = rebalanceEffortItems(remaining, session.totalHours || BOT_DEFAULT_TOTAL_HOURS);
  return {
    removedCount: removedLabels.length,
    removedLabels,
  };
}

async function buildWecomEffortDraft(client, { organizationId, worklogDate, assigneeHint = "" }) {
  const cacheKey = getEffortDraftCacheKey(assigneeHint, worklogDate);
  const cachedDraft = getCachedEffortDraft(cacheKey);
  if (cachedDraft) {
    console.log(
      `[INFO] bot effort draft cache hit date=${worklogDate} active=${cachedDraft.items.length}`,
    );
    return cachedDraft;
  }

  const projectIds = await resolveEffortProjectIds(client, organizationId);
  const binding = getUserBinding(assigneeHint);
  const boundYunxiaoUserId = String(binding?.yunxiaoUserId || "").trim();
  const prefilterConditions = buildEffortPrefilterConditions(boundYunxiaoUserId);
  let scanResult = createEmptyEffortScanResult(projectIds.length);

  if (envConfig.defaults.workbenchTasksPath) {
    try {
      console.log(`[INFO] bot effort draft: trying workbench fast path ${envConfig.defaults.workbenchTasksPath}`);
      let lastPageSignature = "";
      for (let page = 1; page <= BOT_WORKBENCH_SEARCH_MAX_PAGES; page += 1) {
        const items = await client.searchWorkbenchWorkitems({
          organizationId,
          category: envConfig.defaults.category || "Task",
          page,
          perPage: BOT_WORKBENCH_SEARCH_PER_PAGE,
          userId: boundYunxiaoUserId,
        });
        const currentItems = Array.isArray(items) ? items : [];
        scanResult.collected.push(...currentItems);

        if (currentItems.length === 0) {
          break;
        }

        const currentSignature = currentItems
          .map((item) => String(item?.id || ""))
          .filter(Boolean)
          .join(",");
        if (currentSignature && currentSignature === lastPageSignature) {
          break;
        }
        lastPageSignature = currentSignature;
      }
      if (scanResult.collected.length > 0) {
        console.log(`[INFO] bot effort draft: loaded ${scanResult.collected.length} items from workbench fast path`);
      } else {
        console.warn("[WARN] bot effort draft workbench fast path returned 0 items, falling back to project search");
      }
    } catch (error) {
      console.warn(`[WARN] bot effort draft workbench fast path failed, falling back to project search: ${error.message}`);
    }
  } else {
    console.warn("[WARN] bot effort draft workbench fast path is not configured, using project search");
  }

  if (scanResult.collected.length === 0) {
    scanResult = await scanEffortProjectWorkitems(client, {
      organizationId,
      projectIds,
      assigneeHint,
      conditions: prefilterConditions,
      maxPages: BOT_EFFORT_SEARCH_MAX_PAGES,
      mode: prefilterConditions ? "prefilter" : "open",
    });
  }

  let filtered = filterEffortDraftSourceItems(scanResult.collected, {
    boundYunxiaoUserId,
    worklogDate,
    projectIds,
    scannedProjectCount: scanResult.scannedProjectCount,
    failedProjectCount: scanResult.failedProjectCount,
    source: scanResult.mode,
  });

  if (prefilterConditions && filtered.activeSourceItems.length === 0) {
    console.warn("[WARN] bot effort prefilter returned no active tasks, falling back to broad project scan");
    const fallbackScan = await scanEffortProjectWorkitems(client, {
      organizationId,
      projectIds,
      assigneeHint,
      conditions: undefined,
      maxPages: BOT_EFFORT_FALLBACK_SEARCH_MAX_PAGES,
      mode: "fallback",
    });
    scanResult = fallbackScan;
    filtered = filterEffortDraftSourceItems(fallbackScan.collected, {
      boundYunxiaoUserId,
      worklogDate,
      projectIds,
      scannedProjectCount: fallbackScan.scannedProjectCount,
      failedProjectCount: fallbackScan.failedProjectCount,
      source: fallbackScan.mode,
    });
  }

  console.log(
    [
      `[INFO] bot effort draft filter summary date=${worklogDate}`,
      `source=${filtered.meta.source}`,
      `collected=${filtered.meta.collected}`,
      `deduped=${filtered.meta.deduped}`,
      `userScoped=${filtered.meta.userScoped}`,
      `open=${filtered.meta.open}`,
      `active=${filtered.meta.active}`,
      `projects=${projectIds.length}`,
      `scannedProjects=${filtered.meta.scannedProjects}`,
      `failedProjects=${filtered.meta.failedProjects}`,
    ].join(" "),
  );

  const activeItems = filtered.activeSourceItems
    .map((item) => ({
      id: item.id,
      title: item.subject || item.serialNumber || item.id,
      serialNumber: item.serialNumber || "",
      project: item.space?.name || findProjectNameById(item.space?.id || ""),
      worklogDate,
      plannedStartDate: extractWorkitemPlannedDate(item, envConfig.defaults.plannedStartFieldId),
      plannedEndDate: extractWorkitemPlannedDate(item, envConfig.defaults.plannedEndFieldId, true),
    }));

  const draft = {
    worklogDate,
    totalHours: BOT_DEFAULT_TOTAL_HOURS,
    items: rebalanceEffortItems(activeItems, BOT_DEFAULT_TOTAL_HOURS),
    meta: {
      projects: projectIds.length,
      scannedProjects: filtered.meta.scannedProjects,
      failedProjects: filtered.meta.failedProjects,
      collected: filtered.meta.collected,
      deduped: filtered.meta.deduped,
      userScoped: filtered.meta.userScoped,
      open: filtered.meta.open,
      active: filtered.meta.active,
      source: filtered.meta.source,
    },
  };
  setCachedEffortDraft(cacheKey, draft);
  return draft;
}

function getEffortDraftCacheKey(ownerUserId, worklogDate) {
  const binding = getUserBinding(ownerUserId);
  return [
    normalizeWecomUserId(ownerUserId) || normalizeOwnerUserId(ownerUserId),
    normalizeOwnerUserId(binding?.ownerUserId || ""),
    String(binding?.yunxiaoUserId || "").trim(),
    String(worklogDate || "").trim(),
  ].join("|");
}

function getCachedEffortDraft(cacheKey) {
  const cached = wecomEffortDraftCache.get(cacheKey);
  if (!cached) {
    return null;
  }

  if (Date.now() - cached.createdAt > BOT_EFFORT_CACHE_TTL_MS) {
    wecomEffortDraftCache.delete(cacheKey);
    return null;
  }

  return {
    ...cached.draft,
    items: (cached.draft.items || []).map((item) => ({ ...item })),
    meta: {
      ...(cached.draft.meta || {}),
      cache: "hit",
    },
  };
}

function setCachedEffortDraft(cacheKey, draft) {
  if (!cacheKey) {
    return;
  }

  wecomEffortDraftCache.set(cacheKey, {
    createdAt: Date.now(),
    draft: {
      ...draft,
      items: (draft.items || []).map((item) => ({ ...item })),
      meta: { ...(draft.meta || {}) },
    },
  });
}

function clearEffortDraftCache() {
  wecomEffortDraftCache.clear();
}

function createEmptyEffortScanResult(projectCount = 0) {
  return {
    mode: "empty",
    collected: [],
    projectCount,
    scannedProjectCount: 0,
    failedProjectCount: 0,
  };
}

async function scanEffortProjectWorkitems(
  client,
  { organizationId, projectIds, assigneeHint, conditions, maxPages, mode },
) {
  const result = createEmptyEffortScanResult(projectIds.length);
  result.mode = mode;

  for (const projectId of projectIds) {
    if (!projectId) {
      continue;
    }

    try {
      let lastPageSignature = "";
      let projectCollectedCount = 0;
      result.scannedProjectCount += 1;
      for (let page = 1; page <= maxPages; page += 1) {
        const items = await client.searchWorkitems({
          organizationId,
          category: envConfig.defaults.category || "Task",
          spaceId: projectId,
          spaceType: envConfig.defaults.spaceType || "Project",
          page,
          perPage: BOT_EFFORT_SEARCH_PER_PAGE,
          conditions,
          onlyAssignedToMe: false,
          assigneeHint,
          includeParticipant: false,
        });
        const currentItems = Array.isArray(items) ? items : [];
        result.collected.push(...currentItems);
        projectCollectedCount += currentItems.length;

        if (currentItems.length === 0) {
          break;
        }

        const currentSignature = currentItems
          .map((item) => String(item?.id || ""))
          .filter(Boolean)
          .join(",");
        if (currentSignature && currentSignature === lastPageSignature) {
          break;
        }
        lastPageSignature = currentSignature;
      }
      console.log(`[INFO] bot effort project scan mode=${mode} project=${projectId} items=${projectCollectedCount}`);
    } catch (error) {
      result.failedProjectCount += 1;
      console.warn(`[WARN] bot effort draft search failed mode=${mode} project=${projectId}: ${error.message}`);
    }
  }

  return result;
}

function filterEffortDraftSourceItems(
  sourceItems,
  { boundYunxiaoUserId, worklogDate, projectIds, scannedProjectCount, failedProjectCount, source },
) {
  const deduped = Array.from(
    new Map(sourceItems.filter((item) => item?.id).map((item) => [item.id, item])).values(),
  );

  const scopedItems = boundYunxiaoUserId
    ? deduped.filter((item) => isWorkitemForUser(item, boundYunxiaoUserId))
    : deduped;
  const openItems = scopedItems.filter((item) => !isDoneStatus(item.status?.name || item.status || ""));
  const dateSourceItems = worklogDate < toDateOnly(new Date()) ? scopedItems : openItems;
  const activeSourceItems = dateSourceItems.filter((item) => isWorkitemActiveOnDate(item, worklogDate));

  return {
    activeSourceItems,
    meta: {
      source,
      projects: projectIds.length,
      scannedProjects: scannedProjectCount,
      failedProjects: failedProjectCount,
      collected: sourceItems.length,
      deduped: deduped.length,
      userScoped: scopedItems.length,
      open: openItems.length,
      active: activeSourceItems.length,
    },
  };
}

function buildEffortPrefilterConditions(userId) {
  const normalizedUserId = String(userId || "").trim();
  if (!normalizedUserId) {
    return undefined;
  }

  const userFields = ["assignedTo", "participants"];
  return {
    conditionGroups: userFields.map((fieldIdentifier) => [
      {
        fieldIdentifier,
        operator: "CONTAINS",
        value: [normalizedUserId],
        toValue: null,
        className: "user",
        format: "list",
      },
    ]),
  };
}

async function resolveEffortProjectIds(client, organizationId) {
  const configuredProjectIds = uniqueStrings([
    envConfig.defaults.spaceId,
    ...fallbackProjects.map((item) => item.id),
  ]);

  try {
    const response = await client.listProjects({
      organizationId,
      maxResults: Number(process.env.BOT_EFFORT_PROJECT_MAX_RESULTS || 100),
    });
    const apiProjects = normalizeProjectList(response);
    const apiProjectIds = apiProjects.map((item) => item.id);
    const projectIds = uniqueStrings([...configuredProjectIds, ...apiProjectIds]);
    console.log(
      `[INFO] bot effort project source apiProjects=${apiProjectIds.length} configuredProjects=${configuredProjectIds.length} total=${projectIds.length}`,
    );
    return projectIds;
  } catch (error) {
    console.warn(`[WARN] bot effort list projects failed, using fallback config: ${error.message}`);
    return configuredProjectIds;
  }
}

function normalizeWorklogHistoryDays(value) {
  const days = Number(value || 30);
  return Number.isInteger(days) && days >= 1 && days <= 30 ? days : 30;
}

function normalizeWorklogDayStatus(value) {
  const status = String(value || "").trim().toLowerCase();
  return ["workday", "leave", "holiday"].includes(status) ? status : "";
}

function getWorklogDayStatus(ownerUserId, worklogDate) {
  const ownerKey = normalizeOwnerUserId(ownerUserId) || LOCAL_OWNER_USER_ID;
  return normalizeWorklogDayStatus(worklogDayStatusState?.items?.[ownerKey]?.[worklogDate]);
}

function setWorklogDayStatus(ownerUserId, worklogDate, status) {
  const ownerKey = normalizeOwnerUserId(ownerUserId) || LOCAL_OWNER_USER_ID;
  const ownerStatuses = { ...(worklogDayStatusState?.items?.[ownerKey] || {}) };
  if (status) {
    ownerStatuses[worklogDate] = status;
  } else {
    delete ownerStatuses[worklogDate];
  }
  worklogDayStatusState = {
    items: {
      ...(worklogDayStatusState?.items || {}),
      [ownerKey]: ownerStatuses,
    },
  };
}

function validateBackfillWorklogDate(value) {
  const input = String(value || "").trim();
  const normalized = normalizeDateOnly(input);
  const today = toDateOnly(new Date());
  const oldest = shiftDateOnly(today, -29);
  if (!normalized || normalized !== input) {
    throw new Error("请选择有效的工时日期。");
  }
  if (normalized > today || normalized < oldest) {
    throw new Error("只能补填最近 30 天（含今天）的工时。");
  }
  return normalized;
}

function shiftDateOnly(dateText, dayOffset) {
  const date = new Date(`${dateText}T12:00:00`);
  date.setDate(date.getDate() + dayOffset);
  return toDateOnly(date);
}

async function buildWorklogHistory(client, { ownerUserId, days = 30 }) {
  const normalizedDays = normalizeWorklogHistoryDays(days);
  const binding = getUserBinding(ownerUserId);
  const userId = String(binding?.yunxiaoUserId || "").trim();
  if (!userId) {
    throw new Error("当前登录信息缺少云效用户 ID，请重新登录后再查看工时记录。");
  }

  const today = toDateOnly(new Date());
  const dateKeys = Array.from(
    { length: normalizedDays },
    (_, index) => shiftDateOnly(today, index - normalizedDays + 1),
  );
  const dateSet = new Set(dateKeys);
  const projectIds = await resolveEffortProjectIds(client, envConfig.organizationId);
  let scan = await scanEffortProjectWorkitems(client, {
    organizationId: envConfig.organizationId,
    projectIds,
    assigneeHint: ownerUserId,
    conditions: buildEffortPrefilterConditions(userId),
    maxPages: BOT_EFFORT_FALLBACK_SEARCH_MAX_PAGES,
    mode: "history",
  });
  if (scan.collected.length === 0) {
    scan = await scanEffortProjectWorkitems(client, {
      organizationId: envConfig.organizationId,
      projectIds,
      assigneeHint: ownerUserId,
      conditions: undefined,
      maxPages: BOT_EFFORT_FALLBACK_SEARCH_MAX_PAGES,
      mode: "history-fallback",
    });
  }

  const workitems = Array.from(
    new Map(
      scan.collected
        .filter((item) => item?.id && isWorkitemForUser(item, userId))
        .map((item) => [String(item.id), item]),
    ).values(),
  );
  const recordResults = await mapWithConcurrency(workitems, 6, async (item) => {
    try {
      return {
        item,
        records: await client.listEffortRecords({
          organizationId: envConfig.organizationId,
          workitemId: item.id,
        }),
      };
    } catch (error) {
      return { item, records: [], error: error.message };
    }
  });

  const grouped = new Map(dateKeys.map((date) => [date, []]));
  let failedTaskCount = 0;
  for (const result of recordResults) {
    if (result.error) {
      failedTaskCount += 1;
      continue;
    }
    for (const record of result.records) {
      const recordOwnerId = String(
        record?.owner?.id || record?.owner?.userId || record?.creator?.id || record?.creator?.userId || "",
      ).trim();
      const date = normalizeDateOnly(record?.gmtStart || record?.gmtEnd || "");
      const hours = roundToTwo(record?.actualTime);
      if (recordOwnerId !== userId || !dateSet.has(date) || hours <= 0) {
        continue;
      }
      grouped.get(date).push({
        id: String(record?.id || ""),
        workitemId: String(result.item.id),
        title: result.item.subject || result.item.serialNumber || result.item.id,
        project: result.item.space?.name || findProjectNameById(result.item.space?.id || ""),
        hours,
      });
    }
  }

  return {
    range: { from: dateKeys[0], to: today, days: normalizedDays },
    warning: failedTaskCount > 0
      ? `${failedTaskCount} 条任务的工时明细读取失败，当前统计可能不完整。`
      : "",
    days: dateKeys.map((date) => {
      const items = grouped.get(date) || [];
      const hours = roundToTwo(items.reduce((sum, item) => sum + item.hours, 0));
      const weekday = new Date(`${date}T12:00:00`).getDay();
      const manualStatus = hours === 0 ? getWorklogDayStatus(ownerUserId, date) : "";
      const expectedHours = ["leave", "holiday"].includes(manualStatus)
        || (!manualStatus && (weekday === 0 || weekday === 6))
        ? 0
        : getEffectiveWorklogTotalHours(date);
      const status = hours > 0 && (expectedHours === 0 || hours >= expectedHours)
        ? "complete"
        : hours > 0
          ? "partial"
          : manualStatus
            ? manualStatus
            : expectedHours === 0
              ? "rest"
              : "missing";
      return { date, hours, expectedHours, status, items };
    }),
  };
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

function isWorkitemForUser(item, userId) {
  const normalizedUserId = String(userId || "").trim();
  if (!normalizedUserId) {
    return true;
  }

  const assigneeId = String(
    item?.assignedTo?.id || item?.assignedTo?.userId || item?.assignedTo?.memberId || "",
  ).trim();
  if (assigneeId && assigneeId === normalizedUserId) {
    return true;
  }

  const participants = Array.isArray(item?.participants) ? item.participants : [];
  return participants.some((participant) => {
    const participantId = String(
      participant?.id || participant?.userId || participant?.memberId || "",
    ).trim();
    return participantId && participantId === normalizedUserId;
  });
}

function normalizeSubmittedEffortItems(availableDraftItems, submittedItems, totalHours) {
  const availableItems = new Map(
    (availableDraftItems || []).map((item) => [String(item.id), item]),
  );
  const seenIds = new Set();
  const items = (Array.isArray(submittedItems) ? submittedItems : []).map((item) => {
    const id = String(item?.id || "").trim();
    const available = availableItems.get(id);
    const hours = roundToTwo(item?.hours);
    if (!available || seenIds.has(id)) {
      throw new Error("提交内容包含无效或重复的任务，请刷新页面后重试。");
    }
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24) {
      throw new Error("每条任务的工时必须大于 0 且不超过 24 小时。");
    }
    seenIds.add(id);
    return { ...available, hours };
  });

  if (items.length === 0) {
    throw new Error("请至少选择一条任务并填写工时。");
  }
  const submittedTotal = roundToTwo(items.reduce((sum, item) => sum + item.hours, 0));
  if (submittedTotal !== roundToTwo(totalHours)) {
    throw new Error(`当前合计 ${formatHours(submittedTotal)} 小时，应为 ${formatHours(totalHours)} 小时。`);
  }
  return items;
}

async function submitEffortDraft(client, session, fallbackDescription = "企业微信机器人确认填报") {
  const results = [];

  for (const item of session.items) {
    const descriptionPrefix = session.descriptionTemplate || fallbackDescription;
    const response = await client.createEffortRecord({
      organizationId: envConfig.organizationId,
      workitemId: item.id,
      actualTime: item.hours,
      worklogDate: session.worklogDate,
      description: `${descriptionPrefix}：${item.title}`,
    });

    results.push({
      id: item.id,
      title: item.title,
      hours: item.hours,
      response,
    });
  }

  return {
    worklogDate: session.worklogDate,
    totalHours: session.items.reduce((sum, item) => sum + Number(item.hours || 0), 0),
    results,
  };
}

function rebalanceEffortItems(items, totalHours) {
  if (items.length === 0) {
    return [];
  }

  const base = Math.floor((totalHours / items.length) * 100) / 100;
  let allocated = 0;

  return items.map((item, index) => {
    const hours =
      index === items.length - 1
        ? roundToTwo(totalHours - allocated)
        : roundToTwo(base);

    allocated = roundToTwo(allocated + hours);
    return {
      ...item,
      hours,
    };
  });
}

function pickEffortDraftItems(items, indexes) {
  const wanted = new Set(indexes);
  return items.filter((_, index) => wanted.has(index + 1));
}

function formatWecomTaskSelectionReply(session, introText = "") {
  const lines = [`今日工时任务选择（${session.worklogDate}）`];
  const previewItems = rebalanceEffortItems(
    session.availableItems,
    session.totalHours || BOT_DEFAULT_TOTAL_HOURS,
  );

  if (introText) {
    lines.push(introText);
  }

  lines.push(`当前模板：${session.templateName} | ${formatHours(session.totalHours || BOT_DEFAULT_TOTAL_HOURS)}h`);
  lines.push(`今日可选任务共 ${session.availableItems.length} 条（计划时间内 + 状态为未完成）：`);

  for (const [index, item] of previewItems.entries()) {
    lines.push(`[${index + 1}] ${item.title} - ${formatHours(item.hours)}h`);
  }

  lines.push("");
  lines.push("回复方式：");
  lines.push("一、1、2等。（选择任务平均分配）");
  lines.push("二、0 。直接确认提交（全选）");
  lines.push("三、取消。");
  lines.push("");
  lines.push("━━━━━━━━━━━━");
  lines.push(`一、工时模板：${buildAssistantPageUrl("/worklog-templates.html")}`);
  lines.push("二、自选任务分配（以8小时为例，1+2、3+6等组合）");
  return lines.join("\n");
}

function formatWecomEffortDraftReply(session, introText = "") {
  const lines = [`模板预分配预览（${session.worklogDate}）`];
  const totalHours = roundToTwo(session.totalHours || BOT_DEFAULT_TOTAL_HOURS);

  if (introText) {
    lines.push(introText);
  }

  lines.push(`总工时：${formatHours(totalHours)}h`);
  for (const [index, item] of session.items.entries()) {
    lines.push(`[${index + 1}] ${item.title} - ${formatHours(item.hours)}h`);
  }

  lines.push("");
  lines.push("说明：确认请回复 0；不提交就回复 取消。");
  lines.push("回复方式：");
  lines.push("一、0。 （确定提交）");
  lines.push("二、重选。");
  lines.push("三、取消。");
  return lines.join("\n");
}

function formatWecomEffortSubmitReply(result) {
  const lines = [`已提交 ${result.worklogDate} 工时，共 ${result.results.length} 条，合计 ${formatHours(result.totalHours)}h：`];
  for (const item of result.results) {
    lines.push(`- ${item.title}：${formatHours(item.hours)}h`);
  }
  return lines.join("\n");
}

function formatWecomWorklogTemplateReply(introText = "", ownerUserId = "") {
  const lines = [];
  const binding = getUserBinding(ownerUserId);
  const worklogDate = toDateOnly(new Date());
  const effectiveTotalHours = getEffectiveWorklogTotalHours(worklogDate);

  if (introText) {
    lines.push(introText);
  }

  lines.push(`工时设置页：${buildAssistantPageUrl("/worklog-templates.html")}`);
  if (!binding && ownerUserId) {
    lines.push(`首次使用请先打开 ${buildAssistantPageUrl("/")} ，填写个人访问令牌并保存绑定。`);
  }

  lines.push(`默认工时：${formatHours(BOT_DEFAULT_TOTAL_HOURS)}h`);
  lines.push(`今日生效：${formatHours(effectiveTotalHours)}h`);

  lines.push("");
  lines.push("页面里改的数字只在当天有效；第二天会自动回到默认 8h。");
  lines.push("回机器人发：工时，即可按今日生效工时分配。");
  return lines.join("\n");
}

function buildAssistantPageUrl(pathname = "/") {
  return `${serviceBaseUrl}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
}

function openAssistantPage(url, { reminderPopup = false } = {}) {
  const targetUrl = String(url || "").trim();
  if (!targetUrl) {
    return;
  }

  if (typeof globalThis.__yunxiaoOpenDesktopWindow === "function") {
    globalThis.__yunxiaoOpenDesktopWindow(targetUrl, { reminderPopup });
    return;
  }

  try {
    let child = null;
    if (process.platform === "win32") {
      const edgePath = appWindowMode ? findMicrosoftEdgeExecutable() : "";
      if (edgePath) {
        const edgeArgs = [`--app=${targetUrl}`];
        if (reminderPopup) {
          edgeArgs.push("--window-size=500,450");
        }
        child = spawn(edgePath, edgeArgs, {
          detached: true,
          stdio: "ignore",
        });
      } else {
        if (appWindowMode) {
          console.warn("[WARN] Microsoft Edge was not found; opening the default browser instead.");
        }
        const cmdPath = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "cmd.exe");
        child = spawn(cmdPath, ["/c", "start", "", targetUrl], {
          detached: true,
          stdio: "ignore",
        });
      }
    } else if (process.platform === "darwin") {
      child = spawn("open", [targetUrl], {
        detached: true,
        stdio: "ignore",
      });
    } else {
      child = spawn("xdg-open", [targetUrl], {
        detached: true,
        stdio: "ignore",
      });
    }

    child.on("error", (error) => {
      console.warn(`[WARN] auto open browser failed: ${error.message}`);
    });
    child.unref();
  } catch (error) {
    console.warn(`[WARN] auto open browser failed: ${error.message}`);
  }
}

function findMicrosoftEdgeExecutable() {
  const candidates = [
    process.env["ProgramFiles(x86)"],
    process.env.ProgramFiles,
    process.env.LOCALAPPDATA,
  ]
    .filter(Boolean)
    .map((root) => path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"));
  return candidates.find((candidate) => fsSync.existsSync(candidate)) || "";
}

function getSelectedWorklogTemplateId(ownerUserId = "") {
  return selectedWorklogTemplateId;
}

function setSelectedWorklogTemplateId(ownerUserId = "", templateId = "") {
  selectedWorklogTemplateId = templateId;
}

function getSelectedWorklogTemplate(ownerUserId = "") {
  ensureDefaultWorklogTemplate();
  const visibleTemplates = getWorklogTemplatesForOwner(ownerUserId);
  const selectedTemplateId = getSelectedWorklogTemplateId(ownerUserId);
  return (
    visibleTemplates.find((template) => template.id === selectedTemplateId) ||
    visibleTemplates[0] ||
    null
  );
}

function ensureDefaultWorklogTemplate() {
  const defaultId = "default-worklog-hours";
  let template = worklogTemplates.find((item) => item.id === defaultId);
  if (!template) {
    template = applyWorklogTemplateDefaults({
      id: defaultId,
      name: `${BOT_DEFAULT_TOTAL_HOURS} 小时`,
      ownerUserId: "",
      isSystem: true,
      totalHours: BOT_DEFAULT_TOTAL_HOURS,
      descriptionTemplate: "",
      note: "",
      reminderEnabled: false,
      reminderTime: DEFAULT_REMINDER_TIME,
      reminderRule: "workdays",
    });
    worklogTemplates = [template, ...worklogTemplates.filter((item) => item.id !== defaultId)];
  }
  template.name = `${BOT_DEFAULT_TOTAL_HOURS} 小时`;
  template.totalHours = BOT_DEFAULT_TOTAL_HOURS;
  template.descriptionTemplate = "";
  template.note = "";
  template.reminderEnabled = normalizeBoolean(template.reminderEnabled);
  template.reminderTime = normalizeReminderTime(template.reminderTime, DEFAULT_REMINDER_TIME);
  template.reminderRule = normalizeReminderRule(template.reminderRule);
  setSelectedWorklogTemplateId("", template.id);
  return template;
}

function getEffectiveWorklogTotalHours(worklogDate = toDateOnly(new Date())) {
  const dateKey = String(worklogDate || "").trim();
  const override = Number(worklogDailyHoursState?.items?.[dateKey]);
  if (Number.isFinite(override) && override > 0 && override <= 24) {
    return roundToTwo(override);
  }
  return BOT_DEFAULT_TOTAL_HOURS;
}

function setDailyWorklogHours(worklogDate, totalHours) {
  const dateKey = String(worklogDate || "").trim();
  if (!dateKey) {
    return;
  }
  worklogDailyHoursState = {
    items: {
      ...(worklogDailyHoursState?.items || {}),
      [dateKey]: roundToTwo(totalHours),
    },
  };
}

function normalizeBoolean(value) {
  return value === true || value === "true" || value === 1 || value === "1" || value === "on";
}

function isInvalidYunxiaoTokenError(error) {
  return /HTTP\s+401\b|InvalidToken|Invalid token/i.test(String(error?.message || error || ""));
}

function formatYunxiaoTokenValidationError(error) {
  return isInvalidYunxiaoTokenError(error)
    ? "个人访问令牌无效，请重新生成并复制完整令牌。"
    : `个人访问令牌验证失败：${error.message}`;
}

function normalizeOwnerUserId(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeWecomUserId(value) {
  return String(value || "").trim();
}

function applyTaskTemplateDefaults(template) {
  if (!template || typeof template !== "object") {
    return template;
  }

  return {
    ...template,
    title: String(template.title || "").trim(),
    ownerUserId: normalizeOwnerUserId(template.ownerUserId || ""),
    isSystem: template.isSystem === true,
  };
}

function applyWorklogTemplateDefaults(template) {
  if (!template || typeof template !== "object") {
    return template;
  }

  return {
    ...template,
    ownerUserId: normalizeOwnerUserId(template.ownerUserId || ""),
    isSystem: template.isSystem === true,
    reminderEnabled: normalizeBoolean(template.reminderEnabled),
    reminderTime: normalizeReminderTime(template.reminderTime, DEFAULT_REMINDER_TIME),
    reminderRule: normalizeReminderRule(template.reminderRule),
  };
}

function normalizeSelectedWorklogTemplateIds(selectedTemplateIds, legacySelectedTemplateId) {
  const normalized = {};

  if (selectedTemplateIds && typeof selectedTemplateIds === "object") {
    for (const [ownerUserId, templateId] of Object.entries(selectedTemplateIds)) {
      const normalizedOwnerUserId = normalizeOwnerUserId(ownerUserId);
      const normalizedTemplateId = String(templateId || "").trim();
      if (normalizedOwnerUserId && normalizedTemplateId) {
        normalized[normalizedOwnerUserId] = normalizedTemplateId;
      }
    }
  }

  if (
    defaultTemplateOwnerUserId &&
    legacySelectedTemplateId &&
    !normalized[defaultTemplateOwnerUserId]
  ) {
    normalized[defaultTemplateOwnerUserId] = String(legacySelectedTemplateId).trim();
  }

  return normalized;
}

function startWorklogReminderScheduler() {
  stopWorklogReminderScheduler();
  reminderTimer = setInterval(() => {
    processWorklogReminderTick("scheduled").catch((error) => {
      console.error(`[ERROR] worklog reminder tick failed: ${error.message}`);
    });
  }, 30 * 1000);

  processWorklogReminderTick("startup").catch((error) => {
    console.error(`[ERROR] initial worklog reminder tick failed: ${error.message}`);
  });
}

function stopWorklogReminderScheduler() {
  if (reminderTimer) {
    clearInterval(reminderTimer);
    reminderTimer = null;
  }
}

function triggerWorklogReminderCheck(reason = "manual") {
  processWorklogReminderTick(reason).catch((error) => {
    console.error(`[ERROR] worklog reminder ${reason} check failed: ${error.message}`);
  });
}

async function processWorklogReminderTick(reason = "scheduled") {
  if (reminderTickRunning) {
    return;
  }

  reminderTickRunning = true;
  try {
    const template = getSelectedWorklogTemplate();
    if (!template?.reminderEnabled) {
      return;
    }

    const nowInfo = getTimezoneClock(new Date(), REMINDER_TIMEZONE);
    if (!shouldSendReminderToday(template, nowInfo.weekday)) {
      return;
    }

    const reminderClock = parseReminderTime(template.reminderTime || DEFAULT_REMINDER_TIME);
    if (!reminderClock) {
      return;
    }

    if (!isReminderClockDue(nowInfo, reminderClock)) {
      return;
    }

    const alreadySentDate = worklogReminderState.lastSentDates?.[template.id] || "";
    if (alreadySentDate === nowInfo.date) {
      return;
    }

    await trySendConfiguredWorklogReminder({
      template,
      localDate: nowInfo.date,
      reason,
    });
    openWorklogReminderPopup({
      template,
      localDate: nowInfo.date,
      reason,
    });

    worklogReminderState.lastSentDates = {
      ...(worklogReminderState.lastSentDates || {}),
      [template.id]: nowInfo.date,
    };
    await saveWorklogReminderState();
    console.log(
      `[INFO] worklog reminder popup opened for template=${template.id} date=${nowInfo.date}`,
    );
  } finally {
    reminderTickRunning = false;
  }
}

function openWorklogReminderPopup({ template, localDate, reason }) {
  const targetUrl = buildAssistantPageUrl(`/worklog-reminder.html?date=${encodeURIComponent(localDate)}`);
  openAssistantPage(targetUrl, { reminderPopup: true });
  console.log(
    `[INFO] worklog reminder opened locally reason=${reason} template=${template.id} date=${localDate}`,
  );
  return {
    channel: "local-popup",
    templateId: template.id,
    templateName: template.name,
    localDate,
    targetUrl,
  };
}

async function trySendConfiguredWorklogReminder({ template, localDate, reason }) {
  const hasAibot = Boolean(
    wecomAibotConfig.enabled && wecomAibotConfig.botId && wecomAibotConfig.secret,
  );
  const hasApp = Boolean(wecomConfig.corpId && wecomConfig.agentId && wecomConfig.secret);
  if (!hasAibot && !hasApp) {
    return null;
  }

  const toUser = getWorklogReminderTargetUserId();
  if (!toUser) {
    console.warn(`[WARN] configured WeCom reminder skipped: no recipient reason=${reason}`);
    return null;
  }

  try {
    return await sendWorklogReminderNow({ template, localDate, toUser });
  } catch (error) {
    console.warn(`[WARN] configured WeCom reminder failed: ${error.message}`);
    return null;
  }
}

async function sendWorklogReminderNow({ template, localDate, toUser }) {
  const content = buildWorklogReminderMessage(template, localDate);
  const aibotTarget = getWorklogReminderAibotTarget(toUser);
  let aibotError = "";

  if (aibotTarget) {
    try {
      await wecomAibot.sendMarkdown(aibotTarget.chatId, content);
      return {
        channel: "aibot",
        toUser,
        chatId: aibotTarget.chatId,
        chatSource: aibotTarget.source,
        templateId: template.id,
        templateName: template.name,
        localDate,
      };
    } catch (error) {
      aibotError = error.message;
      console.warn(`[WARN] WeCom AI Bot reminder failed; trying app channel: ${error.message}`);
    }
  }

  if (!wecomConfig.corpId || !wecomConfig.agentId || !wecomConfig.secret) {
    throw new Error(aibotError || "没有可用的企业微信提醒发送通道。");
  }

  const client = createWecomClient(wecomConfig);
  const response = await client.sendAppTextMessage({ toUser, content });
  return {
    channel: "wecom-app",
    toUser,
    templateId: template.id,
    templateName: template.name,
    localDate,
    response,
  };
}

function buildWorklogReminderMessage(template, localDate) {
  const rule = normalizeReminderRule(template.reminderRule) === "everyday" ? "每天" : "仅工作日";
  return [
    `工时提醒（${localDate}）`,
    "今天记得填工时，可以回复：工时 开始。",
    `当前默认工时：${formatHours(template.totalHours || BOT_DEFAULT_TOTAL_HOURS)} 小时`,
    `提醒规则：${rule} ${template.reminderTime || DEFAULT_REMINDER_TIME}（中国时间）`,
    `本地工时设置：${buildAssistantPageUrl("/worklog-templates.html")}`,
  ].join("\n");
}

function getWorklogReminderTargetUserId() {
  const configured = String(wecomConfig.defaultToUser || "").trim();
  if (configured) {
    return configured;
  }

  const binding = userBindings.find((item) => normalizeWecomUserId(item?.wecomUserId || ""));
  if (binding) {
    return normalizeWecomUserId(binding.wecomUserId);
  }

  const latestChat = [...wecomAibotChats]
    .filter((item) => normalizeWecomUserId(item?.wecomUserId || ""))
    .sort((left, right) => String(right.updatedAt || "").localeCompare(String(left.updatedAt || "")))[0];
  return normalizeWecomUserId(latestChat?.wecomUserId || "");
}

function getWorklogReminderAibotTarget(toUser) {
  if (!wecomAibotConfig.enabled || !wecomAibotConfig.botId || !wecomAibotConfig.secret) {
    return null;
  }

  const wecomUserId = normalizeWecomUserId(toUser);
  if (!wecomUserId) {
    return null;
  }

  const savedChat = wecomAibotChats.find((item) => item.wecomUserId === wecomUserId);
  return savedChat?.chatId
    ? { chatId: savedChat.chatId, source: savedChat.source || "saved" }
    : { chatId: wecomUserId, source: "binding-wecom-userid-fallback" };
}

function getTimezoneClock(date, timeZone) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const getPart = (type) => parts.find((part) => part.type === type)?.value || "";
  const weekdayMap = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 0,
  };

  return {
    date: `${getPart("year")}-${getPart("month")}-${getPart("day")}`,
    weekday: weekdayMap[getPart("weekday")] ?? -1,
    hour: Number(getPart("hour") || 0),
    minute: Number(getPart("minute") || 0),
  };
}

function isReminderWorkday(weekday) {
  return weekday >= 1 && weekday <= 5;
}

function shouldSendReminderToday(template, weekday) {
  const reminderRule = normalizeReminderRule(template?.reminderRule);
  if (reminderRule === "everyday") {
    return true;
  }

  return isReminderWorkday(weekday);
}

function parseReminderTime(value) {
  const matched = String(value || "").trim().match(/^(\d{2}):(\d{2})$/);
  if (!matched) {
    return null;
  }

  const hour = Number(matched[1]);
  const minute = Number(matched[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  return { hour, minute };
}

function isReminderClockDue(nowInfo, reminderClock) {
  const nowMinutes = Number(nowInfo?.hour || 0) * 60 + Number(nowInfo?.minute || 0);
  const reminderMinutes = Number(reminderClock?.hour || 0) * 60 + Number(reminderClock?.minute || 0);
  return nowMinutes >= reminderMinutes;
}

function extractWorkitemPlannedDate(item, fieldId, isEnd = false) {
  const directKeys = isEnd
    ? ["plannedEndDate", "plannedEndTime", "endDate", "endTime", "dueDate"]
    : ["plannedStartDate", "plannedStartTime", "startDate", "startTime"];
  for (const key of directKeys) {
    const directDate = normalizeDateOnly(item?.[key]);
    if (directDate) {
      return directDate;
    }
  }

  const expectedFieldNames = isEnd ? PLANNED_END_FIELD_NAMES : PLANNED_START_FIELD_NAMES;
  const expectedIdentifiers = isEnd ? PLANNED_END_FIELD_IDENTIFIERS : PLANNED_START_FIELD_IDENTIFIERS;
  const fields = Array.isArray(item?.customFieldValues) ? item.customFieldValues : [];
  const field = fields.find((entry) => {
    const entryFieldId = String(entry?.fieldId || "").trim();
    const entryFieldName = String(entry?.fieldName || "").trim();
    const entryFieldIdentifier = String(entry?.fieldIdentifier || entry?.identifier || "").trim();
    return (
      (fieldId && entryFieldId === String(fieldId)) ||
      expectedFieldNames.includes(entryFieldName) ||
      expectedIdentifiers.includes(entryFieldIdentifier)
    );
  });

  const candidateValues = [
    field?.value,
    field?.displayValue,
    field?.identifier,
    field?.values?.[0]?.displayValue,
    field?.values?.[0]?.identifier,
    field?.values?.[0]?.value,
  ];
  for (const value of candidateValues) {
    const normalized = normalizeDateOnly(value);
    if (normalized) {
      return normalized;
    }
  }

  return "";
}

function isWorkitemActiveOnDate(item, targetDate) {
  const startDate = extractWorkitemPlannedDate(item, envConfig.defaults.plannedStartFieldId);
  const endDate = extractWorkitemPlannedDate(item, envConfig.defaults.plannedEndFieldId, true);

  if (!startDate || !endDate) {
    return false;
  }

  return startDate <= targetDate && targetDate <= endDate;
}

function normalizeDateOnly(value) {
  if (value === null || value === undefined || value === "") {
    return "";
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : toDateOnly(date);
  }

  const content = String(value || "").trim();
  const matched = content.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!matched) {
    return "";
  }

  const year = matched[1];
  const month = matched[2].padStart(2, "0");
  const day = matched[3].padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isDoneStatus(status) {
  return ["已完成", "done", "closed"].includes(String(status || "").trim().toLowerCase());
}

function toDateOnly(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function roundToTwo(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function formatHours(value) {
  return roundToTwo(value).toFixed(2).replace(/\.00$/, "");
}

function normalizeProjectList(response) {
  const rawItems = pickArray(response, ["items", "projects", "result", "data", "records", "list"]);
  return rawItems
    .map((item) => ({
      id: item.id || item.identifier || "",
      name: item.name || item.title || "",
      description: item.description || "",
      status: item.status?.name || item.status || "",
      raw: item,
    }))
    .filter((item) => item.id && item.name);
}

function normalizeSprintList(response) {
  const rawItems = pickArray(response, [
    "items",
    "sprints",
    "result",
    "data",
    "records",
    "values",
  ]);

  return rawItems
    .map((item) => ({
      id: item.id || item.identifier || "",
      name: item.name || item.title || "",
      status: item.status?.name || item.status || "",
      startDate: item.startDate || item.gmtStart || item.startTime || "",
      endDate: item.endDate || item.gmtEnd || item.endTime || "",
      raw: item,
    }))
    .filter((item) => item.id && item.name);
}

function toRequirementOption(item) {
  return {
    id: item.id,
    serialNumber: item.serialNumber || "",
    title: item.subject || "",
    status: item.status?.name || "",
    raw: item,
  };
}

function toRecommendedTask(item) {
  const actualHoursSummary = findCustomFieldDisplayValue(
    item,
    ["sumActualLaborHour", "101587"],
    ["实际工时汇总", "实际工时"],
  );
  const priority = findCustomFieldDisplayValue(item, ["priority"], ["优先级"]);

  return {
    id: item.id,
    serialNumber: item.serialNumber || "",
    title: item.subject || "",
    status: item.status?.name || "",
    assignee: item.assignedTo?.name || "",
    project: item.space?.name || "",
    actualHoursSummary,
    priority,
    participants: (item.participants || []).map((participant) => ({
      name: participant.name || "",
      userId: participant.id || participant.userId || "",
    })),
    raw: item,
  };
}

function extractExistingParticipantUserIds(workitem) {
  const participants = Array.isArray(workitem?.participants)
    ? workitem.participants
    : workitem?.result?.participants || [];

  return participants
    .map((participant) => participant.id || participant.userId || participant.memberId)
    .filter(Boolean);
}

async function updateWorkitemParticipants(
  client,
  { organizationId, workitemId, userIds, allowSequentialFallback = false },
) {
  const participants = uniqueStrings(userIds);
  if (participants.length === 0) {
    return null;
  }

  const attempts = [
    {
      name: "participants:json-string",
      body: {
        participants: JSON.stringify(participants),
      },
    },
    {
      name: "ak.issue.member:json-string",
      body: {
        "ak.issue.member": JSON.stringify(participants),
      },
    },
    {
      name: "participants:semicolon-string",
      body: {
        participants: participants.join(";"),
      },
    },
  ];

  if (participants.length === 1) {
    // Yunxiao accepts a single user id array, but multiple ids are parsed as one comma-joined value.
    attempts.push({
      name: "participants:single-string-array",
      body: {
        participants,
      },
    });
  } else {
    attempts.push(
      {
        name: "participants:string-array",
        body: {
          participants,
        },
      },
      {
        name: "ak.issue.member:string-array",
        body: {
          "ak.issue.member": participants,
        },
      },
    );
  }

  const errors = [];
  for (const attempt of attempts) {
    try {
      const response = await client.updateWorkitemOpenapi({
        organizationId,
        workitemId,
        body: attempt.body,
      });
      return {
        strategy: attempt.name,
        participants,
        response,
      };
    } catch (error) {
      errors.push(`${attempt.name}: ${error.message}`);
    }
  }

  if (allowSequentialFallback && participants.length > 1) {
    try {
      const updates = [];
      for (const participant of participants) {
        const response = await client.updateWorkitemOpenapi({
          organizationId,
          workitemId,
          body: {
            participants: [participant],
          },
        });
        updates.push({ participant, response });
      }

      const latest = await client.getWorkitemOpenapi({
        organizationId,
        workitemId,
      });
      const persisted = new Set(extractExistingParticipantUserIds(latest));
      const missing = participants.filter((participant) => !persisted.has(participant));

      return {
        strategy: "participants:sequential-single-string-array",
        participants,
        persistedParticipants: Array.from(persisted),
        missingParticipants: missing,
        warning:
          missing.length > 0
            ? `云效接口逐个写入会覆盖旧参与者，当前仅确认保留 ${participants.length - missing.length}/${participants.length} 人。`
            : "",
        response: updates,
      };
    } catch (error) {
      errors.push(`participants:sequential-single-string-array: ${error.message}`);
    }
  }

  throw new Error(`参与者写入失败：${summarizeParticipantUpdateErrors(errors)}`);
}

function summarizeParticipantUpdateErrors(errors) {
  const compact = [];
  for (const error of errors) {
    const message = String(error || "");
    const strategy = message.split(": HTTP ")[0] || "unknown";
    const invalidValue =
      message.match(/用户值不合法,\s*值为:\s*([^"\n]+)/)?.[1] ||
      message.match(/用户值不合法.*?值为:\s*([^"\n]+)/)?.[1] ||
      "";
    if (invalidValue) {
      compact.push(`${strategy}: 用户值不合法 ${invalidValue}`);
      continue;
    }
    const firstLine = message.split("\n").find(Boolean) || message;
    compact.push(firstLine.slice(0, 180));
  }
  return compact.slice(-3).join(" | ");
}

function resolveParticipantsFromSelection(body) {
  const selectedGroupIds = new Set(Array.isArray(body.groupIds) ? body.groupIds : []);
  const selectedDepartmentIds = new Set(Array.isArray(body.departmentIds) ? body.departmentIds : []);
  const directNames = Array.isArray(body.memberNames) ? body.memberNames : [];
  const directUserIds = Array.isArray(body.memberUserIds) ? body.memberUserIds : [];
  const userIds = new Set(directUserIds.filter(Boolean));
  const groupsById = new Map((participantConfig.groups || []).map((group) => [group.id, group]));

  const addUserIdFromMember = (member) => {
    const userId = member?.resolution?.userId;
    if (userId) {
      userIds.add(userId);
    }
  };

  for (const department of participantConfig.departments || []) {
    if (!selectedDepartmentIds.has(department.id)) {
      continue;
    }

    for (const groupId of department.groupIds || []) {
      selectedGroupIds.add(groupId);
    }

    for (const member of department.extraMembers || []) {
      addUserIdFromMember(member);
    }
  }

  for (const groupId of selectedGroupIds) {
    const group = groupsById.get(groupId);
    if (!group) {
      continue;
    }

    for (const member of group.members || []) {
      addUserIdFromMember(member);
    }
  }

  for (const name of directNames) {
    const resolved = findMemberByName(name);
    if (resolved?.resolution?.userId) {
      userIds.add(resolved.resolution.userId);
    }
  }

  return Array.from(userIds);
}

function resolveParticipantNamesFromUserIds(userIds) {
  const peopleByUserId = collectParticipantPeopleByUserId();
  return uniqueStrings(userIds)
    .map((userId) => peopleByUserId.get(userId)?.name || "")
    .filter(Boolean);
}

function buildYunxiaoParticipantFillScript(names) {
  const participantNames = uniqueStrings(names).filter(Boolean);
  return `(() => {
  const names = ${JSON.stringify(participantNames)};
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const visible = (el) => {
    const box = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    return !!box && box.width > 0 && box.height > 0;
  };
  const textOf = (el) => (el.innerText || el.textContent || "").trim();
  const findInput = () => {
    const inputs = [...document.querySelectorAll("input, textarea")].filter(visible);
    return inputs.find((input) => {
      const hint = [input.placeholder, input.ariaLabel, input.name, input.id].join(" ");
      return /参与|成员|人员|协同|搜索/.test(hint);
    }) || document.activeElement;
  };
  const setValue = (input, value) => {
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: value.slice(-1) || "a" }));
  };
  const clickSuggestion = (name) => {
    const candidates = [...document.querySelectorAll('[role="option"], .next-menu-item, .ant-select-item, .ant-select-dropdown * , .semi-select-option, li, div')]
      .filter(visible)
      .filter((el) => textOf(el).includes(name));
    const target = candidates.find((el) => textOf(el) === name) || candidates[0];
    if (!target) return false;
    target.click();
    return true;
  };
  (async () => {
    for (const name of names) {
      const input = findInput();
      if (!input) {
        alert("没有找到参与者搜索输入框，请先点一下云效的参与者输入框再运行。");
        return;
      }
      setValue(input, name);
      await wait(700);
      if (!clickSuggestion(name)) {
        console.warn("未找到参与者候选：", name);
      }
      await wait(300);
    }
    alert("参与者填入脚本已执行，请检查云效页面后保存。");
  })();
})();`;
}

function findMemberByName(name) {
  for (const group of participantConfig.groups || []) {
    for (const member of group.members || []) {
      if (member.name === name) {
        return member;
      }
    }
  }

  for (const department of participantConfig.departments || []) {
    for (const member of department.extraMembers || []) {
      if (member.name === name) {
        return member;
      }
    }

    if (department.leader?.name === name) {
      return department.leader;
    }
  }

  return null;
}

function uniqueStrings(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

async function loadTaskCreateConfig(
  client,
  { organizationId, projectId, category = "Task", spaceType = "Project" },
) {
  const workitemType = await resolveWorkitemType(client, {
    organizationId,
    projectId,
    category,
    spaceType,
  });
  if (!workitemType.id) {
    throw new Error("无法识别项目默认任务类型。");
  }

  const response = await client.getWorkitemTypeFieldConfig({
    organizationId,
    projectId,
    workitemTypeId: workitemType.id,
  });
  const rawFields = pickArray(response, ["fields", "items", "result", "data", "records"]);
  const allFields = rawFields.map(normalizeTaskCreateField);

  return {
    workitemType,
    fields: allFields.filter((field) => field.required),
    allFields,
  };
}

async function resolveWorkitemType(client, { organizationId, projectId, category, spaceType }) {
  let listError = null;
  try {
    const response = await client.listProjectWorkitemTypes({
      organizationId,
      projectId,
      category,
    });
    const items = pickArray(response, ["items", "result", "data", "records"]);
    const preferred =
      items.find((item) => item?.defaultType === true) ||
      items.find((item) => item?.default === true || item?.isDefault === true) ||
      items[0];
    const id = String(preferred?.identifier || preferred?.id || "").trim();
    if (id) {
      return {
        id,
        name: String(preferred?.name || preferred?.displayName || "任务").trim() || "任务",
      };
    }
  } catch (error) {
    listError = error;
  }

  const inferredId = await inferWorkitemTypeId(client, {
    organizationId,
    spaceId: projectId,
    category,
    spaceType,
  });
  const fallbackId = inferredId || String(envConfig.defaults.workitemTypeIdentifier || "").trim();
  if (fallbackId) {
    return { id: fallbackId, name: "任务" };
  }

  if (listError) {
    throw listError;
  }
  throw new Error("项目没有可用的任务类型。");
}

function normalizeTaskCreateField(field) {
  const id = String(field?.id || field?.identifier || "").trim();
  const name = String(field?.name || field?.displayName || id || "未命名字段").trim();
  const format = String(field?.format || "").trim();
  const type = String(field?.type || "").trim();
  const defaultValue = normalizeTaskFieldValue(field?.defaultValue);
  const hasDefault = hasTaskFieldValue(defaultValue);
  const options = (Array.isArray(field?.options) ? field.options : [])
    .map((option) => ({
      label: String(option?.displayValue || option?.value || option?.valueEn || option?.name || option?.id || "").trim(),
      value: String(option?.id || option?.value || option?.identifier || "").trim(),
    }))
    .filter((option) => option.value);
  const kind = resolveTaskFieldKind(format);
  const target = resolveTaskFieldTarget({ id, name, format, type });
  const usesExistingControl = [
    "assignedTo",
    "description",
    "participants",
    "plannedEndDate",
    "plannedStartDate",
    "sprint",
    "subject",
  ].includes(target);
  let unsupportedReason = "";

  if (!id) {
    unsupportedReason = "字段缺少 id";
  } else if (target === "unsupported") {
    unsupportedReason = "无法安全映射该云效原生字段";
  } else if (!usesExistingControl && ["file", "cascading"].includes(kind)) {
    unsupportedReason = kind === "file" ? "附件字段需要在云效页面上传" : "层级字段需要在云效页面选择";
  } else if (!usesExistingControl && kind === "unknown") {
    unsupportedReason = `暂不支持字段格式 ${format || "unknown"}`;
  } else if (!usesExistingControl && field?.showWhenCreate === false && !hasDefault) {
    unsupportedReason = "字段创建时不可见且没有默认值";
  } else if (!usesExistingControl && ["list", "multiList", "tag", "version"].includes(kind) && options.length === 0 && !hasDefault) {
    unsupportedReason = "字段没有可用选项";
  }

  return {
    id,
    name,
    format,
    type,
    kind,
    target,
    required: field?.required === true,
    showWhenCreate: field?.showWhenCreate !== false,
    defaultValue,
    hasDefault,
    options,
    supported: !unsupportedReason,
    unsupportedReason,
    usesExistingControl,
  };
}

function resolveTaskFieldKind(format) {
  const normalized = String(format || "").trim().toLowerCase();
  const supported = new Set([
    "cascading",
    "date",
    "datetime",
    "file",
    "float",
    "int",
    "list",
    "multilist",
    "multiuser",
    "sprint",
    "string",
    "tag",
    "text",
    "user",
    "version",
  ]);
  if (!supported.has(normalized)) {
    return "unknown";
  }
  const labels = {
    datetime: "dateTime",
    multilist: "multiList",
    multiuser: "multiUser",
  };
  return labels[normalized] || normalized;
}

function resolveTaskFieldTarget({ id, name, format, type }) {
  const idKey = normalizeTaskFieldKey(id);
  const nameKey = normalizeTaskFieldKey(name);
  const keys = new Set([idKey, nameKey]);
  const hasKey = (...values) => values.some((value) => keys.has(normalizeTaskFieldKey(value)));

  if (
    id === String(envConfig.defaults.plannedStartFieldId || "") ||
    PLANNED_START_FIELD_NAMES.includes(name) ||
    PLANNED_START_FIELD_IDENTIFIERS.some((value) => hasKey(value))
  ) {
    return "plannedStartDate";
  }
  if (
    id === String(envConfig.defaults.plannedEndFieldId || "") ||
    PLANNED_END_FIELD_NAMES.includes(name) ||
    PLANNED_END_FIELD_IDENTIFIERS.some((value) => hasKey(value))
  ) {
    return "plannedEndDate";
  }
  const normalizedType = String(type || "").trim().toLowerCase();
  if (["customfield", "systemcustomfield"].includes(normalizedType)) {
    return "custom";
  }
  if (hasKey("subject", "title", "标题", "任务标题")) return "subject";
  if (hasKey("description", "document", "描述", "任务描述")) return "description";
  if (hasKey("assignedTo", "assignee", "负责人", "指派人")) return "assignedTo";
  if (hasKey("sprint", "sprintId", "迭代")) return "sprint";
  if (hasKey("participants", "participant", "ak.issue.member", "参与人", "参与者")) return "participants";
  if (hasKey("verifier", "验证人")) return "verifier";
  if (hasKey("trackers", "tracker", "抄送人")) return "trackers";
  if (hasKey("labels", "label", "tags", "tag", "标签") || String(format).toLowerCase() === "tag") return "labels";
  if (hasKey("versions", "version", "版本") || String(format).toLowerCase() === "version") return "versions";
  if (hasKey("priority", "优先级")) return "custom";
  return "unsupported";
}

function normalizeTaskFieldKey(value) {
  return String(value || "").trim().toLowerCase().replace(/[\s_.-]+/g, "");
}

function normalizeTaskFieldValue(value) {
  if (Array.isArray(value)) {
    return value.map(normalizeTaskFieldValue).filter(hasTaskFieldValue);
  }
  if (value && typeof value === "object") {
    if (Array.isArray(value.values)) {
      return normalizeTaskFieldValue(value.values);
    }
    return normalizeTaskFieldValue(
      value.id ?? value.identifier ?? value.value ?? value.userId ?? value.displayValue ?? "",
    );
  }
  return value ?? "";
}

function hasTaskFieldValue(value) {
  if (Array.isArray(value)) {
    return value.some(hasTaskFieldValue);
  }
  return value !== null && value !== undefined && String(value).trim() !== "";
}

function resolveTaskCreateFieldValues(fields, context, submittedValues = {}) {
  const customFieldValues = {};
  const nativeValues = {};
  const missingFields = [];
  const unsupportedFields = [];
  const submitted = submittedValues && typeof submittedValues === "object" ? submittedValues : {};

  for (const field of fields) {
    if (!field.supported) {
      if (field.required) {
        unsupportedFields.push(field);
      }
      continue;
    }

    let value = field.usesExistingControl ? context[field.target] : undefined;
    const hasSubmittedValue = Object.hasOwn(submitted, field.id) && hasTaskFieldValue(submitted[field.id]);
    if (!hasTaskFieldValue(value) && hasSubmittedValue) {
      value = submitted[field.id];
    }
    if (!field.required && !hasTaskFieldValue(value) && !hasSubmittedValue) {
      continue;
    }
    if (!hasTaskFieldValue(value) && field.hasDefault) {
      value = field.defaultValue;
    }
    if (!hasTaskFieldValue(value)) {
      if (field.required) {
        missingFields.push(field);
      }
      continue;
    }

    if (["plannedStartDate", "plannedEndDate"].includes(field.target)) {
      customFieldValues[field.id] = formatPlannedDateValue(
        String(value).slice(0, 10),
        field.target === "plannedEndDate",
      );
    } else if (field.target === "custom") {
      customFieldValues[field.id] = formatTaskCustomFieldValue(field, value);
    } else if (!["subject", "description"].includes(field.target)) {
      nativeValues[field.target] = formatTaskNativeFieldValue(field.target, value);
    }
  }

  return { customFieldValues, nativeValues, missingFields, unsupportedFields };
}

function formatTaskCustomFieldValue(field, value) {
  const values = toTaskFieldArray(value).map((item) => String(item).trim()).filter(Boolean);
  if (["multiList", "multiUser", "tag", "version"].includes(field.kind)) {
    return values.join(",");
  }
  const scalar = values[0] || "";
  if (field.kind === "dateTime") {
    return scalar.replace("T", " ");
  }
  return scalar;
}

function formatTaskNativeFieldValue(target, value) {
  if (["labels", "participants", "trackers", "versions"].includes(target)) {
    return toTaskFieldArray(value).map((item) => String(item).trim()).filter(Boolean);
  }
  return String(toTaskFieldArray(value)[0] ?? "").trim();
}

function toTaskFieldArray(value) {
  if (Array.isArray(value)) {
    return value.flatMap(toTaskFieldArray);
  }
  if (typeof value === "string" && value.includes(",")) {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return hasTaskFieldValue(value) ? [value] : [];
}

function applyTaskCreateNativeValues(payload, values) {
  for (const key of ["assignedTo", "sprint", "verifier"]) {
    if (hasTaskFieldValue(values[key])) {
      payload[key] = String(values[key]).trim();
    }
  }
  for (const key of ["labels", "participants", "trackers", "versions"]) {
    const items = toTaskFieldArray(values[key]).map((item) => String(item).trim()).filter(Boolean);
    if (items.length > 0) {
      payload[key] = uniqueStrings(items);
    }
  }
}

async function inferWorkitemTypeId(client, { organizationId, spaceId, category, spaceType }) {
  if (!spaceId || !category) {
    return "";
  }

  try {
    const workitems = await client.searchWorkitems({
      organizationId,
      category,
      spaceId,
      spaceType,
      page: 1,
      perPage: 1,
      onlyAssignedToMe: false,
    });

    return workitems?.[0]?.workitemType?.id || "";
  } catch {
    return "";
  }
}

function extractCreatedWorkitemId(createResponse) {
  return (
    createResponse?.id ||
    createResponse?.identifier ||
    createResponse?.workitemId ||
    createResponse?.workitemIdentifier ||
    createResponse?.workitem?.id ||
    createResponse?.workitem?.identifier ||
    createResponse?.result?.id ||
    createResponse?.result?.identifier ||
    ""
  );
}

function loadJsonConfig(filePath, fallbackValue) {
  try {
    const rawText = fsSync.readFileSync(filePath, "utf8");
    return JSON.parse(stripBom(rawText));
  } catch {
    return fallbackValue;
  }
}

async function saveJsonConfig(filePath, payloadObject) {
  const payload = `${JSON.stringify(payloadObject, null, 2)}\n`;
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, payload, "utf8");
}

async function saveParticipantConfig() {
  participantConfig = {
    ...participantConfig,
    participantSync: participantConfig.participantSync || {},
    departments: Array.isArray(participantConfig.departments) ? participantConfig.departments : [],
    groups: Array.isArray(participantConfig.groups) ? participantConfig.groups : [],
  };
  await saveJsonConfig(participantConfigPath, participantConfig);
}

function hasParticipantSelection(body = {}) {
  return [
    body?.groupIds,
    body?.departmentIds,
    body?.memberNames,
    body?.memberUserIds,
  ].some((value) => Array.isArray(value) && value.filter(Boolean).length > 0);
}

function isParticipantLibraryCurrent() {
  return Number(participantConfig.participantSync?.idSourceVersion || 0) >= PARTICIPANT_ID_SOURCE_VERSION;
}

async function ensureParticipantLibraryReadyForWrite() {
  if (isParticipantLibraryCurrent()) {
    return;
  }

  throw new Error(
    [
      "云效参与者名单需要先刷新为新版用户 ID，当前仍是旧成员 ID，直接建任务会导致参与者写入失败。",
      "请进入“任务模板”页，点击“立即更新名单”后再重试。",
    ].join(""),
  );
}

async function syncYunxiaoParticipants({ body = {}, headers = {} } = {}) {
  const ownerUserId = getRequestOwnerUserId(null, body, headers) || LOCAL_OWNER_USER_ID;
  const binding = getUserBinding(ownerUserId);
  const hasToken = Boolean(
    body?.pat || headers["x-yunxiao-token"] || binding?.pat || envConfig.pat,
  );
  if (!hasToken) {
    return {
      skipped: true,
      reason: "missing-token",
      lastSyncedAt: participantConfig.participantSync?.lastSyncedAt || "",
    };
  }

  if (participantSyncPromise) {
    return participantSyncPromise;
  }

  participantSyncPromise = (async () => {
    try {
      const client = createClientFromRequest(body, {
        ...headers,
        "x-owner-user-id": ownerUserId,
      });
      return await syncYunxiaoParticipantsFromClient(client, { force: true });
    } catch (error) {
      participantConfig = {
        ...participantConfig,
        participantSync: {
          ...(participantConfig.participantSync || {}),
          lastError: error.message,
          lastTriedAt: new Date().toISOString(),
        },
      };
      await saveParticipantConfig();
      return {
        skipped: true,
        reason: "sync-failed",
        warning: error.message,
        lastSyncedAt: participantConfig.participantSync?.lastSyncedAt || "",
      };
    }
  })();

  try {
    return await participantSyncPromise;
  } finally {
    participantSyncPromise = null;
  }
}

async function syncYunxiaoParticipantsFromClient(client, { force = false } = {}) {
  const members = await fetchYunxiaoMemberLibrary(client);
  const previousPeople = collectParticipantPeopleByUserId();
  const peopleByUserId = new Map();
  const peopleByMemberId = new Map();

  for (const member of members) {
    const person = normalizeYunxiaoMemberForParticipant(member);
    if (!person || peopleByUserId.has(person.userId)) {
      continue;
    }
    peopleByUserId.set(person.userId, person);
    if (person.memberId) {
      peopleByMemberId.set(person.memberId, person);
    }
  }

  if (peopleByUserId.size === 0) {
    throw new Error("云效成员列表为空，暂未更新本地参与者列表。");
  }

  const syncedUserIds = new Set(peopleByUserId.keys());
  const syncedDepartment = {
    id: YUNXIAO_MEMBER_LIBRARY_DEPARTMENT_ID,
    name: "云效成员库",
    source: "yunxiao",
    syncedAt: new Date().toISOString(),
    extraMembers: Array.from(peopleByUserId.values())
      .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))
      .map((person) => ({
        name: person.name,
        userId: person.userId,
        memberId: person.memberId || "",
        resolution: {
          status: "matched",
          userId: person.userId,
          memberId: person.memberId || "",
        },
      })),
  };

  const previousDepartments = Array.isArray(participantConfig.departments) ? participantConfig.departments : [];
  const preservedDepartments = previousDepartments.filter(
    (department) => department.id !== YUNXIAO_MEMBER_LIBRARY_DEPARTMENT_ID,
  );
  const prunedGroups = pruneParticipantGroupsByUserIds(
    participantConfig.groups || [],
    syncedUserIds,
    peopleByUserId,
    peopleByMemberId,
  );

  participantConfig = {
    ...participantConfig,
    participantSync: {
      source: "yunxiao-members",
      idSourceVersion: PARTICIPANT_ID_SOURCE_VERSION,
      lastSyncedAt: syncedDepartment.syncedAt,
      lastTriedAt: syncedDepartment.syncedAt,
      lastError: "",
      count: syncedDepartment.extraMembers.length,
    },
    departments: [syncedDepartment, ...preservedDepartments],
    groups: prunedGroups.groups,
  };
  await saveParticipantConfig();

  return {
    ok: true,
    forced: Boolean(force),
    count: syncedDepartment.extraMembers.length,
    added: syncedDepartment.extraMembers.filter((member) => !previousPeople.has(member.resolution.userId)).length,
    removedFromGroups: prunedGroups.removedCount,
    lastSyncedAt: syncedDepartment.syncedAt,
  };
}

async function fetchYunxiaoMemberLibrary(client) {
  const perPage = 100;
  const maxPages = 20;
  const members = [];
  const seenSignatures = new Set();

  for (let page = 1; page <= maxPages; page += 1) {
    const response = await client.searchMembers({
      query: "",
      page,
      perPage,
      statuses: ["ENABLED"],
    });
    const items = extractArrayFromApiResponse(response);
    if (items.length === 0) {
      break;
    }

    const signature = items
      .map((item) => String(item?.id || item?.userId || item?.memberId || ""))
      .filter(Boolean)
      .join(",");
    if (signature && seenSignatures.has(signature)) {
      break;
    }
    if (signature) {
      seenSignatures.add(signature);
    }

    members.push(...items);
    if (items.length < perPage) {
      break;
    }
  }

  return members;
}

function normalizeYunxiaoMemberForParticipant(member) {
  const userId = String(
    member?.userId ||
      member?.memberId ||
      member?.accountId ||
      member?.accountID ||
      member?.id ||
      "",
  ).trim();
  const memberId = String(member?.id || member?.memberId || "").trim();
  const name = String(
    member?.name ||
      member?.nickName ||
      member?.displayName ||
      member?.realName ||
      member?.email ||
      member?.loginName ||
      "",
  ).trim();
  if (!userId || !name) {
    return null;
  }
  return { userId, memberId, name };
}

function pruneParticipantGroupsByUserIds(groups, validUserIds, peopleByUserId, peopleByMemberId = new Map()) {
  let removedCount = 0;
  const prunedGroups = (Array.isArray(groups) ? groups : []).map((group) => {
    const seen = new Set();
    const members = [];
    for (const member of group.members || []) {
      const storedUserId = String(member?.resolution?.userId || member?.userId || member?.id || "").trim();
      const storedMemberId = String(member?.resolution?.memberId || member?.memberId || "").trim();
      const person =
        peopleByUserId.get(storedUserId) ||
        peopleByMemberId.get(storedUserId) ||
        peopleByMemberId.get(storedMemberId);
      const userId = person?.userId || storedUserId;
      if (!userId || seen.has(userId) || !validUserIds.has(userId)) {
        removedCount += storedUserId ? 1 : 0;
        continue;
      }
      seen.add(userId);
      members.push({
        name: person?.name || member.name || userId,
        userId,
        memberId: person?.memberId || storedMemberId || "",
        resolution: {
          status: "matched",
          userId,
          memberId: person?.memberId || storedMemberId || "",
        },
      });
    }
    return {
      ...group,
      members,
    };
  });
  return { groups: prunedGroups, removedCount };
}

function extractArrayFromApiResponse(response) {
  if (Array.isArray(response)) {
    return response;
  }

  for (const key of ["items", "data", "result", "records", "list", "members"]) {
    const value = response?.[key];
    if (Array.isArray(value)) {
      return value;
    }
    if (value && typeof value === "object") {
      for (const nestedKey of ["items", "data", "records", "list", "members"]) {
        if (Array.isArray(value[nestedKey])) {
          return value[nestedKey];
        }
      }
    }
  }

  return [];
}

async function saveTaskTemplateConfig() {
  taskTemplates = taskTemplates.map(applyTaskTemplateDefaults);
  if (storageBackend === "mysql") {
    await replaceTaskTemplatesInMySql();
    return;
  }
  await saveJsonConfig(taskTemplateConfigPath, {
    items: taskTemplates,
  });
}

async function saveWorklogTemplateConfig() {
  worklogTemplates = worklogTemplates.map(applyWorklogTemplateDefaults);
  if (storageBackend === "mysql") {
    await replaceWorklogTemplatesInMySql();
    return;
  }
  await saveJsonConfig(worklogTemplateConfigPath, {
    selectedTemplateId: selectedWorklogTemplateId,
    selectedTemplateIds: selectedWorklogTemplateIds,
    items: worklogTemplates,
  });
}

async function saveWorklogReminderState() {
  if (storageBackend === "mysql") {
    await replaceWorklogReminderStateInMySql();
    return;
  }
  await saveJsonConfig(worklogReminderStatePath, worklogReminderState);
}

async function saveWorklogDailyHoursState() {
  worklogDailyHoursState = {
    items: worklogDailyHoursState?.items && typeof worklogDailyHoursState.items === "object"
      ? worklogDailyHoursState.items
      : {},
  };
  await saveJsonConfig(worklogDailyHoursStatePath, worklogDailyHoursState);
}

async function saveWorklogDayStatusState() {
  await saveJsonConfig(worklogDayStatusPath, worklogDayStatusState);
}

async function saveUserBindingConfig() {
  userBindings = normalizeUserBindings(userBindings);
  userBindingConfig = {
    items: userBindings,
  };
  if (storageBackend === "mysql") {
    await replaceUserBindingsInMySql();
    return;
  }
  await saveJsonConfig(userBindingConfigPath, userBindingConfig);
}

async function saveWecomAibotConfig() {
  await saveJsonConfig(wecomAibotConfigPath, wecomAibotLocalConfig);
}

async function saveWecomAibotChatState() {
  wecomAibotChats = normalizeWecomAibotChats(wecomAibotChats);
  await saveJsonConfig(wecomAibotChatStatePath, {
    items: wecomAibotChats,
  });
}

function restartWecomAibot() {
  try {
    wecomAibot.stop();
  } catch (error) {
    console.warn(`[WARN] WeCom AI Bot stop failed before restart: ${error.message}`);
  }

  wecomAibot = createWecomAibotClient(wecomAibotConfig, {
    onTextMessage: handleWecomAibotTextMessage,
    onEvent: handleWecomAibotEventMessage,
  });

  if (!wecomAibotConfig.enabled) {
    return;
  }

  try {
    wecomAibot.start();
  } catch (error) {
    console.error(`[ERROR] WeCom AI Bot restart failed: ${error.message}`);
  }
}

function normalizeWecomAibotLocalConfig(input, fallbackConfig = {}) {
  const hasInputBotId = Object.prototype.hasOwnProperty.call(input || {}, "botId");
  const hasInputSecret = Object.prototype.hasOwnProperty.call(input || {}, "secret");
  const botId = hasInputBotId
    ? String(input?.botId || "").trim()
    : String(fallbackConfig.botId || "").trim();
  const secret = hasInputSecret
    ? String(input?.secret || "").trim()
    : String(fallbackConfig.secret || "").trim();
  const explicitEnabled = Object.prototype.hasOwnProperty.call(input || {}, "enabled");
  const enabled = explicitEnabled
    ? Boolean(input.enabled)
    : Boolean(botId && secret);

  return {
    ...fallbackConfig,
    enabled: Boolean(enabled && botId && secret),
    botId,
    secret,
  };
}

function toWecomAibotConfigSummary(config) {
  return {
    enabled: Boolean(config?.enabled),
    configured: Boolean(config?.botId && config?.secret),
    botId: config?.botId || "",
    secret: config?.secret || "",
    secretMasked: maskSecret(config?.secret || ""),
  };
}

function maskSecret(value) {
  const text = String(value || "");
  if (!text) {
    return "";
  }
  if (text.length <= 8) {
    return "*".repeat(text.length);
  }
  return `${text.slice(0, 4)}${"*".repeat(Math.min(12, text.length - 8))}${text.slice(-4)}`;
}

function normalizeTaskTemplateInput(body) {
  const name = String(body?.name || "").trim();
  const spaceId = String(body?.spaceId || "").trim();
  const ownerUserId = normalizeOwnerUserId(body?.ownerUserId);

  if (!name) {
    throw new Error("请填写模板名称。");
  }

  if (!spaceId) {
    throw new Error("请先选择模板所属项目。");
  }

  return {
    name,
    title: String(body?.title || "").trim(),
    ownerUserId,
    spaceId,
    spaceName: String(body?.spaceName || "").trim(),
    sprintId: String(body?.sprintId || "").trim(),
    sprintName: String(body?.sprintName || "").trim(),
    requirementId: String(body?.requirementId || "").trim(),
    requirementLabel: String(body?.requirementLabel || "").trim(),
    departmentIds: uniqueStrings(Array.isArray(body?.departmentIds) ? body.departmentIds : []),
    groupIds: uniqueStrings(Array.isArray(body?.groupIds) ? body.groupIds : []),
    includeLeader: false,
    memberUserIds: uniqueStrings(Array.isArray(body?.memberUserIds) ? body.memberUserIds : []),
    description: String(body?.description || "").trim(),
  };
}

function normalizeParticipantGroupInput(body) {
  const name = String(body?.name || "").trim();
  const memberUserIds = uniqueStrings(Array.isArray(body?.memberUserIds) ? body.memberUserIds : []);

  if (!name) {
    throw new Error("请填写分组名称。");
  }

  if (memberUserIds.length === 0) {
    throw new Error("请至少选择一个参与者。");
  }

  const peopleByUserId = collectParticipantPeopleByUserId();
  const members = memberUserIds.map((userId) => {
    const person = peopleByUserId.get(userId);
    if (!person) {
      throw new Error(`没有找到参与者：${userId}`);
    }

    return {
      name: person.name,
      resolution: {
        status: "matched",
        userId,
      },
    };
  });

  return {
    id: body?.id ? String(body.id).trim() : buildParticipantGroupId(name),
    name,
    members,
  };
}

function collectParticipantPeopleByUserId() {
  const people = new Map();
  const addMember = (member) => {
    const userId = String(member?.resolution?.userId || member?.userId || member?.id || "").trim();
    const name = String(member?.name || "").trim();
    if (!userId || !name || people.has(userId)) {
      return;
    }
    people.set(userId, { userId, name });
  };

  for (const group of participantConfig.groups || []) {
    for (const member of group.members || []) {
      addMember(member);
    }
  }

  for (const department of participantConfig.departments || []) {
    for (const member of department.extraMembers || []) {
      addMember(member);
    }
  }

  return people;
}

function buildParticipantGroupId(name) {
  const base = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fa5-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return `${base || "participant-group"}-${Date.now().toString(36)}`;
}

function buildTaskTemplateId(name) {
  const base = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fa5-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return `${base || "task-template"}-${Date.now().toString(36)}`;
}

function normalizeWorklogTemplateInput(body) {
  const name = String(body?.name || "").trim();
  const ownerUserId = normalizeOwnerUserId(body?.ownerUserId);
  const totalHours = Number(body?.totalHours ?? BOT_DEFAULT_TOTAL_HOURS);

  if (!name) {
    throw new Error("请填写工时模板名称。");
  }

  if (!Number.isFinite(totalHours) || totalHours <= 0 || totalHours > 24) {
    throw new Error("工时模板的总工时必须在 0 到 24 之间。");
  }

  return {
    name,
    ownerUserId,
    totalHours: roundToTwo(totalHours),
    descriptionTemplate: String(body?.descriptionTemplate || "").trim(),
    note: String(body?.note || "").trim(),
    reminderEnabled: normalizeBoolean(body?.reminderEnabled),
    reminderTime: normalizeReminderTime(body?.reminderTime, DEFAULT_REMINDER_TIME),
    reminderRule: normalizeReminderRule(body?.reminderRule),
  };
}

function normalizeReminderRule(value) {
  return String(value || "").trim().toLowerCase() === "everyday" ? "everyday" : "workdays";
}

function getWorklogReminderSignature(template) {
  return [
    normalizeBoolean(template?.reminderEnabled) ? "1" : "0",
    normalizeReminderTime(template?.reminderTime, DEFAULT_REMINDER_TIME),
    normalizeReminderRule(template?.reminderRule),
  ].join("|");
}

function normalizeReminderTime(value, fallback = DEFAULT_REMINDER_TIME) {
  const text = String(value || "").trim();
  const matched = text.match(/^(\d{1,2}):(\d{2})$/);
  if (!matched) {
    return fallback;
  }

  const hour = Number(matched[1]);
  const minute = Number(matched[2]);
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return fallback;
  }

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function buildWorklogTemplateId(name) {
  const base = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fa5-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return `${base || "worklog-template"}-${Date.now().toString(36)}`;
}

function normalizeStorageBackend(value) {
  return String(value || "").trim().toLowerCase() === "mysql" ? "mysql" : "file";
}

function loadMySqlConfigFromEnv(env) {
  const port = Number(env.MYSQL_PORT || 3306);
  const connectionLimit = Number(env.MYSQL_CONNECTION_LIMIT || 10);
  return {
    host: String(env.MYSQL_HOST || "").trim(),
    port: Number.isFinite(port) ? port : 3306,
    user: String(env.MYSQL_USER || "").trim(),
    password: String(env.MYSQL_PASSWORD || "").trim(),
    database: String(env.MYSQL_DATABASE || "").trim(),
    charset: String(env.MYSQL_CHARSET || "utf8mb4").trim(),
    connectionLimit: Number.isFinite(connectionLimit) ? connectionLimit : 10,
  };
}

async function initializePersistentStorage() {
  if (storageBackend !== "mysql") {
    return;
  }

  await ensureMysqlPool();
  await ensureMySqlSchema();
  await loadStateFromMySql();
}

function closePersistentStorage() {
  if (!mysqlPool) {
    return;
  }

  mysqlPool.end().catch((error) => {
    console.error(`[WARN] close mysql pool failed: ${error.message}`);
  });
}

async function ensureMysqlPool() {
  if (mysqlPool) {
    return mysqlPool;
  }

  if (!mysqlConfig.host || !mysqlConfig.user || !mysqlConfig.database) {
    throw new Error(
      "STORAGE_BACKEND=mysql 时必须配置 MYSQL_HOST / MYSQL_USER / MYSQL_DATABASE。",
    );
  }

  if (!mysqlModulePromise) {
    mysqlModulePromise = import("mysql2/promise");
  }

  let mysqlModule;
  try {
    mysqlModule = await mysqlModulePromise;
  } catch (error) {
    throw new Error(`缺少 mysql2 依赖，请先执行 npm i mysql2。原始错误：${error.message}`);
  }

  mysqlPool = mysqlModule.createPool({
    host: mysqlConfig.host,
    port: mysqlConfig.port,
    user: mysqlConfig.user,
    password: mysqlConfig.password,
    database: mysqlConfig.database,
    waitForConnections: true,
    connectionLimit: mysqlConfig.connectionLimit,
    namedPlaceholders: true,
    charset: mysqlConfig.charset,
  });

  return mysqlPool;
}

async function ensureMySqlSchema() {
  const pool = await ensureMysqlPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_bindings (
      owner_user_id VARCHAR(128) PRIMARY KEY,
      wecom_user_id VARCHAR(128) NOT NULL DEFAULT '',
      pat TEXT NOT NULL,
      domain VARCHAR(255) NOT NULL,
      yunxiao_user_id VARCHAR(64) NOT NULL,
      department_id VARCHAR(128) NOT NULL DEFAULT '',
      department_name VARCHAR(128) NOT NULL DEFAULT '',
      display_name VARCHAR(128) NOT NULL DEFAULT '',
      resolved_organization_id VARCHAR(64) NOT NULL DEFAULT '',
      updated_at DATETIME NOT NULL
    )
  `);
  await ensureMySqlColumn("user_bindings", "wecom_user_id", "VARCHAR(128) NOT NULL DEFAULT ''");
  await ensureMySqlColumn("user_bindings", "department_id", "VARCHAR(128) NOT NULL DEFAULT ''");
  await ensureMySqlColumn("user_bindings", "department_name", "VARCHAR(128) NOT NULL DEFAULT ''");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS task_templates (
      id VARCHAR(128) PRIMARY KEY,
      owner_user_id VARCHAR(128) NOT NULL,
      name VARCHAR(128) NOT NULL,
      task_title VARCHAR(255) NOT NULL DEFAULT '',
      space_id VARCHAR(64) NOT NULL DEFAULT '',
      space_name VARCHAR(128) NOT NULL DEFAULT '',
      sprint_id VARCHAR(64) NOT NULL DEFAULT '',
      sprint_name VARCHAR(128) NOT NULL DEFAULT '',
      requirement_id VARCHAR(64) NOT NULL DEFAULT '',
      requirement_label VARCHAR(255) NOT NULL DEFAULT '',
      department_ids TEXT NOT NULL,
      group_ids TEXT NOT NULL,
      member_user_ids TEXT NOT NULL,
      include_leader TINYINT(1) NOT NULL DEFAULT 0,
      description TEXT,
      is_system TINYINT(1) NOT NULL DEFAULT 0,
      updated_at DATETIME NOT NULL,
      INDEX idx_task_templates_owner_user_id (owner_user_id)
    )
  `);
  await ensureMySqlColumn("task_templates", "task_title", "VARCHAR(255) NOT NULL DEFAULT ''");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS worklog_templates (
      id VARCHAR(128) PRIMARY KEY,
      owner_user_id VARCHAR(128) NOT NULL,
      name VARCHAR(128) NOT NULL,
      total_hours DECIMAL(6,2) NOT NULL,
      note VARCHAR(255) NOT NULL DEFAULT '',
      reminder_enabled TINYINT(1) NOT NULL DEFAULT 0,
      reminder_time VARCHAR(5) NOT NULL DEFAULT '17:00',
      reminder_rule VARCHAR(16) NOT NULL DEFAULT 'workdays',
      description_template TEXT,
      is_system TINYINT(1) NOT NULL DEFAULT 0,
      updated_at DATETIME NOT NULL,
      INDEX idx_worklog_templates_owner_user_id (owner_user_id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS worklog_selected_templates (
      owner_user_id VARCHAR(128) PRIMARY KEY,
      template_id VARCHAR(128) NOT NULL,
      updated_at DATETIME NOT NULL,
      INDEX idx_worklog_selected_template_id (template_id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS worklog_reminder_state (
      template_id VARCHAR(128) PRIMARY KEY,
      last_sent_date VARCHAR(10) NOT NULL
    )
  `);
}

async function ensureMySqlColumn(tableName, columnName, definition) {
  const pool = await ensureMysqlPool();
  const [rows] = await pool.query(`SHOW COLUMNS FROM \`${tableName}\` LIKE ?`, [columnName]);
  if (rows.length > 0) {
    return;
  }

  await pool.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}`);
}

function parseJsonArrayText(value) {
  try {
    const parsed = JSON.parse(String(value || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeDateForSql(value) {
  const date = value ? new Date(value) : null;
  if (date && !Number.isNaN(date.getTime())) {
    return date;
  }
  return new Date();
}

async function loadStateFromMySql() {
  const pool = await ensureMysqlPool();

  const [taskRows] = await pool.query(`
    SELECT
      id,
      owner_user_id,
      name,
      task_title,
      space_id,
      space_name,
      sprint_id,
      sprint_name,
      requirement_id,
      requirement_label,
      department_ids,
      group_ids,
      member_user_ids,
      include_leader,
      description,
      is_system
    FROM task_templates
  `);
  taskTemplates = taskRows.map((row) =>
    applyTaskTemplateDefaults({
      id: String(row.id || "").trim(),
      ownerUserId: normalizeOwnerUserId(row.owner_user_id || ""),
      name: String(row.name || "").trim(),
      title: String(row.task_title || "").trim(),
      spaceId: String(row.space_id || "").trim(),
      spaceName: String(row.space_name || "").trim(),
      sprintId: String(row.sprint_id || "").trim(),
      sprintName: String(row.sprint_name || "").trim(),
      requirementId: String(row.requirement_id || "").trim(),
      requirementLabel: String(row.requirement_label || "").trim(),
      departmentIds: uniqueStrings(parseJsonArrayText(row.department_ids)),
      groupIds: uniqueStrings(parseJsonArrayText(row.group_ids)),
      memberUserIds: uniqueStrings(parseJsonArrayText(row.member_user_ids)),
      includeLeader: Boolean(row.include_leader),
      description: String(row.description || "").trim(),
      isSystem: Boolean(row.is_system),
    }),
  );

  const [worklogRows] = await pool.query(`
    SELECT
      id,
      owner_user_id,
      name,
      total_hours,
      note,
      reminder_enabled,
      reminder_time,
      reminder_rule,
      description_template,
      is_system
    FROM worklog_templates
  `);
  worklogTemplates = worklogRows.map((row) =>
    applyWorklogTemplateDefaults({
      id: String(row.id || "").trim(),
      ownerUserId: normalizeOwnerUserId(row.owner_user_id || ""),
      name: String(row.name || "").trim(),
      totalHours: roundToTwo(Number(row.total_hours || 0) || BOT_DEFAULT_TOTAL_HOURS),
      note: String(row.note || "").trim(),
      reminderEnabled: Boolean(row.reminder_enabled),
      reminderTime: String(row.reminder_time || DEFAULT_REMINDER_TIME).trim(),
      reminderRule: normalizeReminderRule(row.reminder_rule),
      descriptionTemplate: String(row.description_template || "").trim(),
      isSystem: Boolean(row.is_system),
    }),
  );

  const [selectedRows] = await pool.query(`
    SELECT owner_user_id, template_id
    FROM worklog_selected_templates
  `);
  selectedWorklogTemplateIds = normalizeSelectedWorklogTemplateIds(
    Object.fromEntries(
      selectedRows.map((row) => [
        normalizeOwnerUserId(row.owner_user_id || ""),
        String(row.template_id || "").trim(),
      ]),
    ),
    "",
  );
  selectedWorklogTemplateId =
    selectedWorklogTemplateIds[defaultTemplateOwnerUserId] || worklogTemplates[0]?.id || "";

  const [reminderRows] = await pool.query(`
    SELECT template_id, last_sent_date
    FROM worklog_reminder_state
  `);
  worklogReminderState = {
    lastSentDates: Object.fromEntries(
      reminderRows.map((row) => [
        String(row.template_id || "").trim(),
        String(row.last_sent_date || "").trim(),
      ]),
    ),
  };

  const [bindingRows] = await pool.query(`
    SELECT
      owner_user_id,
      wecom_user_id,
      pat,
      domain,
      yunxiao_user_id,
      department_id,
      department_name,
      display_name,
      resolved_organization_id,
      updated_at
    FROM user_bindings
  `);
  userBindings = normalizeUserBindings(
    bindingRows.map((row) => ({
      ownerUserId: String(row.owner_user_id || "").trim(),
      wecomUserId: String(row.wecom_user_id || "").trim(),
      pat: String(row.pat || "").trim(),
      domain: String(row.domain || "").trim(),
      yunxiaoUserId: String(row.yunxiao_user_id || "").trim(),
      departmentId: String(row.department_id || "").trim(),
      departmentName: String(row.department_name || "").trim(),
      displayName: String(row.display_name || "").trim(),
      resolvedOrganizationId: String(row.resolved_organization_id || "").trim(),
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : "",
    })),
  );
  userBindingConfig = {
    items: userBindings,
  };
  worklogTemplateConfig = {
    selectedTemplateId: selectedWorklogTemplateId,
    selectedTemplateIds: selectedWorklogTemplateIds,
    items: worklogTemplates,
  };
}

async function replaceTaskTemplatesInMySql() {
  const pool = await ensureMysqlPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query("DELETE FROM task_templates");
    for (const template of taskTemplates) {
      await connection.query(
        `
          INSERT INTO task_templates (
            id,
            owner_user_id,
            name,
            task_title,
            space_id,
            space_name,
            sprint_id,
            sprint_name,
            requirement_id,
            requirement_label,
            department_ids,
            group_ids,
            member_user_ids,
            include_leader,
            description,
            is_system,
            updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
        `,
        [
          template.id,
          normalizeOwnerUserId(template.ownerUserId),
          template.name || "",
          template.title || "",
          template.spaceId || "",
          template.spaceName || "",
          template.sprintId || "",
          template.sprintName || "",
          template.requirementId || "",
          template.requirementLabel || "",
          JSON.stringify(uniqueStrings(template.departmentIds || [])),
          JSON.stringify(uniqueStrings(template.groupIds || [])),
          JSON.stringify(uniqueStrings(template.memberUserIds || [])),
          template.includeLeader ? 1 : 0,
          template.description || "",
          template.isSystem ? 1 : 0,
        ],
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function replaceWorklogTemplatesInMySql() {
  const pool = await ensureMysqlPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query("DELETE FROM worklog_templates");
    for (const template of worklogTemplates) {
      await connection.query(
        `
          INSERT INTO worklog_templates (
            id,
            owner_user_id,
            name,
            total_hours,
            note,
            reminder_enabled,
            reminder_time,
            reminder_rule,
            description_template,
            is_system,
            updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
        `,
        [
          template.id,
          normalizeOwnerUserId(template.ownerUserId),
          template.name || "",
          roundToTwo(Number(template.totalHours || BOT_DEFAULT_TOTAL_HOURS)),
          template.note || "",
          template.reminderEnabled ? 1 : 0,
          template.reminderTime || DEFAULT_REMINDER_TIME,
          normalizeReminderRule(template.reminderRule),
          template.descriptionTemplate || "",
          template.isSystem ? 1 : 0,
        ],
      );
    }

    await connection.query("DELETE FROM worklog_selected_templates");
    for (const [ownerUserId, templateId] of Object.entries(selectedWorklogTemplateIds || {})) {
      const normalizedOwnerUserId = normalizeOwnerUserId(ownerUserId);
      const normalizedTemplateId = String(templateId || "").trim();
      if (!normalizedOwnerUserId || !normalizedTemplateId) {
        continue;
      }
      await connection.query(
        `
          INSERT INTO worklog_selected_templates (owner_user_id, template_id, updated_at)
          VALUES (?, ?, NOW())
        `,
        [normalizedOwnerUserId, normalizedTemplateId],
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function replaceWorklogReminderStateInMySql() {
  const pool = await ensureMysqlPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query("DELETE FROM worklog_reminder_state");
    for (const [templateId, lastSentDate] of Object.entries(worklogReminderState?.lastSentDates || {})) {
      const normalizedTemplateId = String(templateId || "").trim();
      const normalizedLastSentDate = String(lastSentDate || "").trim();
      if (!normalizedTemplateId || !normalizedLastSentDate) {
        continue;
      }
      await connection.query(
        `
          INSERT INTO worklog_reminder_state (template_id, last_sent_date)
          VALUES (?, ?)
        `,
        [normalizedTemplateId, normalizedLastSentDate],
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function replaceUserBindingsInMySql() {
  const pool = await ensureMysqlPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query("DELETE FROM user_bindings");
    for (const binding of userBindings) {
      await connection.query(
        `
          INSERT INTO user_bindings (
            owner_user_id,
            wecom_user_id,
            pat,
            domain,
            yunxiao_user_id,
            department_id,
            department_name,
            display_name,
            resolved_organization_id,
            updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          normalizeOwnerUserId(binding.ownerUserId),
          normalizeWecomUserId(binding.wecomUserId || ""),
          binding.pat || "",
          binding.domain || envConfig.domain || "",
          binding.yunxiaoUserId || "",
          binding.departmentId || "",
          binding.departmentName || "",
          binding.displayName || "",
          binding.resolvedOrganizationId || "",
          normalizeDateForSql(binding.updatedAt),
        ],
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function stripBom(text) {
  return typeof text === "string" ? text.replace(/^\uFEFF/, "") : text;
}

function loadProjectConfig(filePath, envConfigValue) {
  const raw = loadJsonConfig(filePath, { items: [] });
  if (Array.isArray(raw.items) && raw.items.length > 0) {
    return raw.items;
  }

  if (envConfigValue?.defaults?.spaceId) {
    return [
      {
        id: envConfigValue.defaults.spaceId,
        name: "数据中心共享",
        description: "默认项目（本地回退配置）",
        status: "",
      },
    ];
  }

  return [];
}

function stripRawTask(item) {
  const { raw, ...rest } = item;
  return rest;
}

function findCustomFieldDisplayValue(item, fieldIds, fieldNames) {
  const fields = item.customFieldValues || [];
  const matched = fields.find((field) => {
    return fieldIds.includes(field.fieldId) || fieldNames.includes(field.fieldName);
  });

  return matched?.values?.[0]?.displayValue || "";
}

function formatPlannedDateValue(dateText, isEnd = false) {
  const suffix = isEnd ? "23:59:59" : "00:00:00";
  return `${dateText} ${suffix}`;
}

function pickArray(source, keys) {
  if (Array.isArray(source)) {
    return source;
  }

  for (const key of keys) {
    if (Array.isArray(source?.[key])) {
      return source[key];
    }
    const nestedValue = source?.[key];
    if (nestedValue && typeof nestedValue === "object") {
      for (const nestedKey of keys) {
        if (Array.isArray(nestedValue?.[nestedKey])) {
          return nestedValue[nestedKey];
        }
      }
    }
  }

  if (Array.isArray(source?.result?.items)) {
    return source.result.items;
  }

  return [];
}

function buildYunxiaoWorkitemUrl(domain, projectId, workitemId) {
  if (!domain || !projectId || !workitemId) {
    return "";
  }

  const normalizedDomain = String(domain).replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return `https://${normalizedDomain}/projex/project/${projectId}/task/${workitemId}`;
}

function buildYunxiaoProjectUrl(domain, projectId) {
  if (!domain || !projectId) {
    return "";
  }

  const normalizedDomain = String(domain).replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return `https://${normalizedDomain}/projex/project/${projectId}/task`;
}

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, x-yunxiao-token, x-yunxiao-domain, x-owner-user-id",
  );
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(`${JSON.stringify(payload, null, 2)}\n`);
}

async function sendFile(res, filePath, contentType) {
  try {
    const content = await fs.readFile(filePath);
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    });
    res.end(content);
  } catch (error) {
    if (error.code === "ENOENT") {
      return sendJson(res, 404, {
        ok: false,
        error: `Static file not found: ${path.basename(filePath)}`,
      });
    }

    return sendJson(res, 500, {
      ok: false,
      error: error.message,
    });
  }
}

function getStaticContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") {
    return "image/png";
  }
  if (ext === ".jpg" || ext === ".jpeg") {
    return "image/jpeg";
  }
  if (ext === ".webp") {
    return "image/webp";
  }
  if (ext === ".svg") {
    return "image/svg+xml; charset=utf-8";
  }
  return "application/octet-stream";
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) {
    return {};
  }

  return JSON.parse(text);
}

