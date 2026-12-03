import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const configDir = path.resolve(rootDir, "config");

const taskTemplateConfigPath = path.resolve(configDir, "task-templates.json");
const worklogTemplateConfigPath = path.resolve(configDir, "worklog-templates.json");
const worklogReminderStatePath = path.resolve(configDir, "worklog-reminder-state.json");
const userBindingConfigPath = path.resolve(configDir, "user-bindings.json");

const defaultTemplateOwnerUserId = normalizeOwnerUserId(
  process.env.DEFAULT_TEMPLATE_OWNER_USER_ID || process.env.WECOM_DEFAULT_TO_USER || "",
);

const mysqlConfig = {
  host: String(process.env.MYSQL_HOST || "").trim(),
  port: Number(process.env.MYSQL_PORT || 3306),
  user: String(process.env.MYSQL_USER || "").trim(),
  password: String(process.env.MYSQL_PASSWORD || "").trim(),
  database: String(process.env.MYSQL_DATABASE || "").trim(),
  charset: String(process.env.MYSQL_CHARSET || "utf8mb4").trim(),
  connectionLimit: Number(process.env.MYSQL_CONNECTION_LIMIT || 10),
};

main().catch((error) => {
  console.error(`[ERROR] migrate failed: ${error?.stack || error?.message || error}`);
  process.exit(1);
});

async function main() {
  validateMysqlConfig();
  const mysql = await import("mysql2/promise");
  const pool = mysql.createPool({
    host: mysqlConfig.host,
    port: mysqlConfig.port,
    user: mysqlConfig.user,
    password: mysqlConfig.password,
    database: mysqlConfig.database,
    waitForConnections: true,
    connectionLimit: mysqlConfig.connectionLimit,
    charset: mysqlConfig.charset,
  });

  try {
    await ensureSchema(pool);
    const payload = loadPayloadFromJson();
    await writePayloadToMySql(pool, payload);
    console.log("[INFO] migrate completed");
    console.log(
      `[INFO] taskTemplates=${payload.taskTemplates.length} worklogTemplates=${payload.worklogTemplates.length} selectedTemplateIds=${Object.keys(payload.selectedTemplateIds).length} reminderState=${Object.keys(payload.worklogReminderState.lastSentDates || {}).length} userBindings=${payload.userBindings.length}`,
    );
  } finally {
    await pool.end();
  }
}

function validateMysqlConfig() {
  const missing = [];
  for (const key of ["host", "user", "database"]) {
    if (!mysqlConfig[key]) {
      missing.push(`MYSQL_${key.toUpperCase()}`);
    }
  }
  if (missing.length > 0) {
    throw new Error(`缺少 MySQL 配置：${missing.join(", ")}`);
  }
}

function loadPayloadFromJson() {
  const taskTemplates = (loadJsonConfig(taskTemplateConfigPath, { items: [] }).items || []).map(
    (item) => ({
      id: String(item?.id || "").trim(),
      ownerUserId: normalizeOwnerUserId(item?.ownerUserId || defaultTemplateOwnerUserId),
      name: String(item?.name || "").trim(),
      title: String(item?.title || "").trim(),
      spaceId: String(item?.spaceId || "").trim(),
      spaceName: String(item?.spaceName || "").trim(),
      sprintId: String(item?.sprintId || "").trim(),
      sprintName: String(item?.sprintName || "").trim(),
      requirementId: String(item?.requirementId || "").trim(),
      requirementLabel: String(item?.requirementLabel || "").trim(),
      departmentIds: uniqueStrings(Array.isArray(item?.departmentIds) ? item.departmentIds : []),
      groupIds: uniqueStrings(Array.isArray(item?.groupIds) ? item.groupIds : []),
      memberUserIds: uniqueStrings(Array.isArray(item?.memberUserIds) ? item.memberUserIds : []),
      includeLeader: Boolean(item?.includeLeader),
      description: String(item?.description || "").trim(),
      isSystem: item?.isSystem === true,
    }),
  );

  const worklogConfig = loadJsonConfig(worklogTemplateConfigPath, {
    selectedTemplateId: "",
    selectedTemplateIds: {},
    items: [],
  });
  const worklogTemplates = (worklogConfig.items || []).map((item) => ({
    id: String(item?.id || "").trim(),
    ownerUserId: normalizeOwnerUserId(item?.ownerUserId || defaultTemplateOwnerUserId),
    name: String(item?.name || "").trim(),
    totalHours: Number(item?.totalHours || 0) > 0 ? Number(item.totalHours) : 8,
    note: String(item?.note || "").trim(),
    reminderEnabled: Boolean(item?.reminderEnabled),
    reminderTime: String(item?.reminderTime || "17:00").trim(),
    reminderRule: String(item?.reminderRule || "workdays").trim().toLowerCase() === "everyday"
      ? "everyday"
      : "workdays",
    descriptionTemplate: String(item?.descriptionTemplate || "").trim(),
    isSystem: item?.isSystem === true,
  }));

  const selectedTemplateIds = normalizeSelectedTemplateIds(
    worklogConfig.selectedTemplateIds,
    worklogConfig.selectedTemplateId,
  );
  const worklogReminderState = loadJsonConfig(worklogReminderStatePath, { lastSentDates: {} });
  const userBindings = normalizeUserBindings(loadJsonConfig(userBindingConfigPath, { items: [] }).items);

  return {
    taskTemplates: taskTemplates.filter((item) => item.id),
    worklogTemplates: worklogTemplates.filter((item) => item.id),
    selectedTemplateIds,
    worklogReminderState,
    userBindings,
  };
}

async function ensureSchema(pool) {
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
  await ensureColumn(pool, "user_bindings", "wecom_user_id", "VARCHAR(128) NOT NULL DEFAULT ''");
  await ensureColumn(pool, "user_bindings", "department_id", "VARCHAR(128) NOT NULL DEFAULT ''");
  await ensureColumn(pool, "user_bindings", "department_name", "VARCHAR(128) NOT NULL DEFAULT ''");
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
  await ensureColumn(pool, "task_templates", "task_title", "VARCHAR(255) NOT NULL DEFAULT ''");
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

async function writePayloadToMySql(pool, payload) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    await connection.query("DELETE FROM task_templates");
    for (const template of payload.taskTemplates) {
      await connection.query(
        `
          INSERT INTO task_templates (
            id, owner_user_id, name, task_title, space_id, space_name, sprint_id, sprint_name,
            requirement_id, requirement_label, department_ids, group_ids, member_user_ids,
            include_leader, description, is_system, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
        `,
        [
          template.id,
          template.ownerUserId,
          template.name,
          template.title,
          template.spaceId,
          template.spaceName,
          template.sprintId,
          template.sprintName,
          template.requirementId,
          template.requirementLabel,
          JSON.stringify(template.departmentIds),
          JSON.stringify(template.groupIds),
          JSON.stringify(template.memberUserIds),
          template.includeLeader ? 1 : 0,
          template.description,
          template.isSystem ? 1 : 0,
        ],
      );
    }

    await connection.query("DELETE FROM worklog_templates");
    for (const template of payload.worklogTemplates) {
      await connection.query(
        `
          INSERT INTO worklog_templates (
            id, owner_user_id, name, total_hours, note, reminder_enabled,
            reminder_time, reminder_rule, description_template, is_system, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
        `,
        [
          template.id,
          template.ownerUserId,
          template.name,
          template.totalHours,
          template.note,
          template.reminderEnabled ? 1 : 0,
          template.reminderTime,
          template.reminderRule,
          template.descriptionTemplate,
          template.isSystem ? 1 : 0,
        ],
      );
    }

    await connection.query("DELETE FROM worklog_selected_templates");
    for (const [ownerUserId, templateId] of Object.entries(payload.selectedTemplateIds || {})) {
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

    await connection.query("DELETE FROM worklog_reminder_state");
    for (const [templateId, lastSentDate] of Object.entries(payload.worklogReminderState?.lastSentDates || {})) {
      const normalizedTemplateId = String(templateId || "").trim();
      const normalizedLastSentDate = String(lastSentDate || "").trim();
      if (!normalizedTemplateId || !normalizedLastSentDate) {
        continue;
      }
      await connection.query(
        `INSERT INTO worklog_reminder_state (template_id, last_sent_date) VALUES (?, ?)`,
        [normalizedTemplateId, normalizedLastSentDate],
      );
    }

    await connection.query("DELETE FROM user_bindings");
    for (const binding of payload.userBindings) {
      await connection.query(
        `
          INSERT INTO user_bindings (
            owner_user_id, wecom_user_id, pat, domain, yunxiao_user_id, department_id,
            department_name, display_name, resolved_organization_id, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          binding.ownerUserId,
          normalizeWecomUserId(binding.wecomUserId),
          binding.pat,
          binding.domain,
          binding.yunxiaoUserId,
          binding.departmentId,
          binding.departmentName,
          binding.displayName,
          binding.resolvedOrganizationId,
          binding.updatedAt ? new Date(binding.updatedAt) : new Date(),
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

function normalizeOwnerUserId(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeWecomUserId(value) {
  return String(value || "").trim();
}

async function ensureColumn(pool, tableName, columnName, definition) {
  const [rows] = await pool.query(`SHOW COLUMNS FROM \`${tableName}\` LIKE ?`, [columnName]);
  if (rows.length > 0) {
    return;
  }

  await pool.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}`);
}

function normalizeSelectedTemplateIds(selectedTemplateIds, legacySelectedTemplateId) {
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
    normalized[defaultTemplateOwnerUserId] = String(legacySelectedTemplateId || "").trim();
  }

  return normalized;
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
        wecomUserId: normalizeWecomUserId(item?.wecomUserId || ""),
        pat,
        domain: String(item?.domain || process.env.YUNXIAO_DOMAIN || "").trim(),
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

function uniqueStrings(values) {
  return Array.from(
    new Set(
      (Array.isArray(values) ? values : [])
        .map((item) => String(item || "").trim())
        .filter(Boolean),
    ),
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

function stripBom(text) {
  return typeof text === "string" ? text.replace(/^\uFEFF/, "") : text;
}

async function saveJsonConfig(filePath, payloadObject) {
  const payload = `${JSON.stringify(payloadObject, null, 2)}\n`;
  await fs.writeFile(filePath, payload, "utf8");
}
