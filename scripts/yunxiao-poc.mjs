#!/usr/bin/env node

import process from "node:process";

import {
  createYunxiaoClient,
  loadConfigFromEnv,
  resolveWorklogTimeRange,
  writeArtifact,
} from "../src/yunxiao-client.mjs";

const command = process.argv[2] ?? "help";
const config = loadConfigFromEnv(process.env);
const client = createYunxiaoClient(config);

const commands = {
  help: showHelp,
  "validate-token": validateToken,
  "search-members": searchMembers,
  "search-workitems": searchWorkitems,
  "list-worktime-types": listWorktimeTypes,
  "create-workitem": createWorkitem,
  "create-workitem-record": createWorkitemRecord,
  "create-effort-record": createEffortRecord,
};

try {
  const runner = commands[command];
  if (!runner) {
    throw new Error(`Unknown command: ${command}`);
  }

  await runner();
} catch (error) {
  console.error(`[ERROR] ${error.message}`);
  process.exitCode = 1;
}

function showHelp() {
  console.log(`Yunxiao PoC CLI

Usage:
  node --env-file=.env.local scripts/yunxiao-poc.mjs <command>

Commands:
  help
  validate-token
  search-members
  search-workitems
  list-worktime-types
  create-workitem
  create-workitem-record
  create-effort-record
`);
}

async function validateToken() {
  const user = await client.validateToken();

  printSection("Token Valid");
  console.log(`name: ${user.name || ""}`);
  console.log(`username: ${user.username || ""}`);
  console.log(`userId: ${user.id || ""}`);
  console.log(`lastOrganization: ${user.lastOrganization || ""}`);

  logArtifact("validate-token", user);
}

async function searchMembers() {
  const currentUser = await client.validateToken();
  const query =
    process.env.YUNXIAO_MEMBER_QUERY || currentUser.username || currentUser.name;

  const members = await client.searchMembers({
    page: 1,
    perPage: 20,
    query,
    statuses: ["ENABLED"],
  });

  printSection(`Members (${members.length})`);
  members.forEach((member, index) => {
    console.log(
      `${index + 1}. ${member.name} | memberId=${member.id} | userId=${member.userId} | orgId=${member.organizationId}`,
    );
  });

  logArtifact("search-members", members);
}

async function searchWorkitems() {
  const page = Number(process.env.YUNXIAO_PAGE || 1);
  const perPage = Number(process.env.YUNXIAO_PER_PAGE || 20);
  const spaceType = process.env.YUNXIAO_SPACE_TYPE || "Project";
  const workitems = await client.searchWorkitems({
    organizationId: getEnv("YUNXIAO_ORGANIZATION_ID", { required: true }),
    category: getEnv("YUNXIAO_CATEGORY", { required: true }),
    spaceId: getEnv("YUNXIAO_SPACE_ID", { required: true }),
    spaceType,
    page,
    perPage,
    conditionsJson: process.env.YUNXIAO_CONDITIONS_JSON,
    onlyAssignedToMe: process.env.YUNXIAO_ONLY_ASSIGNED_TO_ME !== "0",
  });

  printSection(`Workitems (${workitems.length})`);
  workitems.forEach((item, index) => {
    const assignee = item.assignedTo?.name || "-";
    const status = item.status?.name || "-";
    const project = item.space?.name || "-";
    console.log(
      `${index + 1}. ${item.subject} | id=${item.id} | serial=${item.serialNumber || "-"} | status=${status} | assignee=${assignee} | project=${project}`,
    );
  });

  logArtifact("search-workitems", workitems);
}

async function listWorktimeTypes() {
  const result = await client.listWorktimeTypes({
    organizationId: getEnv("YUNXIAO_ORGANIZATION_ID", { required: true }),
  });

  const timeTypes = result.timeType || [];

  printSection(`Work Time Types (${timeTypes.length})`);
  timeTypes.forEach((item, index) => {
    console.log(
      `${index + 1}. ${item.displayName || item.name || "-"} | identifier=${item.identifier} | description=${item.description || "-"}`,
    );
  });

  logArtifact("list-worktime-types", result);
}

async function createWorkitem() {
  const organizationId = getEnv("YUNXIAO_ORGANIZATION_ID", { required: true });
  const title = getEnv("YUNXIAO_WORKITEM_TITLE", { required: true });
  const assignedTo = getEnv("YUNXIAO_WORKITEM_ASSIGNED_TO", { required: true });
  const workitemType = getEnv("YUNXIAO_WORKITEM_TYPE", { required: true });
  const category = getEnv("YUNXIAO_CATEGORY", { required: true });
  const spaceId = getEnv("YUNXIAO_SPACE_ID", { required: true });

  const payload = {
    subject: title,
    description: process.env.YUNXIAO_WORKITEM_DESCRIPTION || "",
    descriptionFormat:
      process.env.YUNXIAO_WORKITEM_DESCRIPTION_FORMAT || "MARKDOWN",
    assignedTo,
    space: spaceId,
    spaceIdentifier: spaceId,
    spaceType: process.env.YUNXIAO_SPACE_TYPE || "Project",
    category,
    workitemType,
  };

  const response = await client.createWorkitem({ organizationId, payload });

  printSection("Workitem Created");
  console.log(`id: ${response.workitem?.identifier || ""}`);
  console.log(`serial: ${response.workitem?.serialNumber || ""}`);
  console.log(`title: ${response.workitem?.subject || ""}`);

  logArtifact("create-workitem", response);
}

async function createWorkitemRecord() {
  const organizationId = getEnv("YUNXIAO_ORGANIZATION_ID", { required: true });
  const workitemIdentifier = getEnv("YUNXIAO_WORKITEM_ID", { required: true });
  const actualTime = getEnv("YUNXIAO_ACTUAL_TIME", { required: true });
  const type = getEnv("YUNXIAO_TIME_TYPE_ID", { required: true });
  const recordUserIdentifier = getEnv("YUNXIAO_RECORD_USER_IDENTIFIER", {
    required: true,
  });
  const { gmtStart, gmtEnd } = resolveWorklogTimeRange({
    actualTime,
    worklogDate: process.env.YUNXIAO_WORKLOG_DATE,
    explicitStart: process.env.YUNXIAO_GMT_START,
    explicitEnd: process.env.YUNXIAO_GMT_END,
  });

  const payload = {
    workitemIdentifier,
    actualTime,
    type,
    description: process.env.YUNXIAO_WORKLOG_DESCRIPTION || "",
    recordUserIdentifier,
    gmtStart: String(gmtStart),
    gmtEnd: String(gmtEnd),
  };

  const response = await client.createWorkitemRecord({ organizationId, payload });

  printSection("Effort Record Created");
  console.log(`workitem: ${response.WorkitemTime?.workitemIdentifier || ""}`);
  console.log(`actualTime: ${response.WorkitemTime?.actualTime || ""}`);
  console.log(`type: ${response.WorkitemTime?.type || ""}`);
  console.log(`recordUser: ${response.WorkitemTime?.recordUser?.account || ""}`);

  logArtifact("create-workitem-record", response);
}

async function createEffortRecord() {
  const workitemId = getEnv("YUNXIAO_WORKITEM_ID", { required: true });
  const actualTime = Number(getEnv("YUNXIAO_ACTUAL_TIME", { required: true }));
  const response = await client.createEffortRecord({
    organizationId: getEnv("YUNXIAO_ORGANIZATION_ID", { required: true }),
    workitemId,
    actualTime,
    worklogDate: getEnv("YUNXIAO_WORKLOG_DATE", { required: true }),
    description: process.env.YUNXIAO_WORKLOG_DESCRIPTION || "",
    workType: process.env.YUNXIAO_WORK_TYPE || "",
    gmtStart: process.env.YUNXIAO_GMT_START,
    gmtEnd: process.env.YUNXIAO_GMT_END,
  });
  const { gmtStart, gmtEnd } = resolveWorklogTimeRange({
    actualTime,
    worklogDate: process.env.YUNXIAO_WORKLOG_DATE,
    explicitStart: process.env.YUNXIAO_GMT_START,
    explicitEnd: process.env.YUNXIAO_GMT_END,
  });

  printSection("Effort Record Created");
  console.log(`id: ${response.id || ""}`);
  console.log(`workitem: ${workitemId}`);
  console.log(`actualTime: ${actualTime}`);
  console.log(`gmtStart: ${payload.gmtStart}`);
  console.log(`gmtEnd: ${payload.gmtEnd}`);
  console.log(`workType: ${process.env.YUNXIAO_WORK_TYPE || "-"}`);

  logArtifact("create-effort-record", response);
}

function getEnv(name, options = {}) {
  const value = process.env[name] ?? options.defaultValue;
  if (options.required && (!value || !String(value).trim())) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function printSection(title) {
  console.log(`\n=== ${title} ===`);
}

function logArtifact(name, data) {
  const target = writeArtifact(config.outputDir, name, data);
  console.log(`artifact: ${target}`);
}
