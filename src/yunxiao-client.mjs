import fs from "node:fs";
import path from "node:path";

const DEFAULT_YUNXIAO_DOMAIN = "openapi-rdc.aliyuncs.com";
const PLACEHOLDER_YUNXIAO_DOMAINS = new Set([
  "your-domain.devops.aliyuncs.com",
]);

export function loadConfigFromEnv(env = process.env) {
  const readEnv = createEnvReader(env);
  return {
    domain: readEnv("YUNXIAO_DOMAIN") || DEFAULT_YUNXIAO_DOMAIN,
    pat: readEnv("YUNXIAO_PAT"),
    organizationId: readEnv("YUNXIAO_ORGANIZATION_ID"),
    outputDir: readEnv("YUNXIAO_OUTPUT_DIR") || "artifacts",
    defaults: {
      spaceId: readEnv("YUNXIAO_SPACE_ID"),
      spaceType: readEnv("YUNXIAO_SPACE_TYPE") || "Project",
      category: readEnv("YUNXIAO_CATEGORY") || "Task",
      page: Number(readEnv("YUNXIAO_PAGE") || 1),
      perPage: Number(readEnv("YUNXIAO_PER_PAGE") || 20),
      onlyAssignedToMe: readEnv("YUNXIAO_ONLY_ASSIGNED_TO_ME") !== "0",
      conditionsJson: readEnv("YUNXIAO_CONDITIONS_JSON") || "",
      workitemTypeIdentifier:
        readEnv("YUNXIAO_WORKITEM_TYPE_IDENTIFIER") || readEnv("YUNXIAO_WORKITEM_TYPE") || "",
      workitemId: readEnv("YUNXIAO_WORKITEM_ID"),
      actualTime: readEnv("YUNXIAO_ACTUAL_TIME"),
      worklogDate: readEnv("YUNXIAO_WORKLOG_DATE"),
      gmtStart: readEnv("YUNXIAO_GMT_START"),
      gmtEnd: readEnv("YUNXIAO_GMT_END"),
      worklogDescription: readEnv("YUNXIAO_WORKLOG_DESCRIPTION") || "",
      workType: readEnv("YUNXIAO_WORK_TYPE") || "",
      plannedStartFieldId: readEnv("YUNXIAO_PLANNED_START_FIELD_ID") || "79",
      plannedEndFieldId: readEnv("YUNXIAO_PLANNED_END_FIELD_ID") || "80",
      workbenchTasksPath: readEnv("YUNXIAO_WORKBENCH_TASKS_PATH") || "",
      workbenchTasksMethod: readEnv("YUNXIAO_WORKBENCH_TASKS_METHOD") || "POST",
      workbenchTasksQueryJson: readEnv("YUNXIAO_WORKBENCH_TASKS_QUERY_JSON") || "",
      workbenchTasksBodyJson: readEnv("YUNXIAO_WORKBENCH_TASKS_BODY_JSON") || "",
    },
  };
}

function createEnvReader(env) {
  return function readEnv(name) {
    if (name in env) {
      return env[name];
    }

    const bomName = `\uFEFF${name}`;
    if (bomName in env) {
      return env[bomName];
    }

    return undefined;
  };
}

export function createYunxiaoClient(config) {
  return {
    validateToken() {
      return request({
        config,
        method: "GET",
        pathname: "/oapi/v1/platform/user",
      });
    },

    searchMembers({ query, page = 1, perPage = 20, statuses = ["ENABLED"] }) {
      return request({
        config,
        method: "POST",
        pathname: "/oapi/v1/platform/members:search",
        body: { page, perPage, query, statuses },
      });
    },

    listProjects({ organizationId = config.organizationId, maxResults = 100, page = 1 }) {
      requireValue(organizationId, "organizationId");
      const perPage = Math.min(Math.max(Number(maxResults) || 100, 1), 200);
      const searchBody = {
        conditions: JSON.stringify({
          conditionGroups: [
            [
              {
                className: "string",
                fieldIdentifier: "logicalStatus",
                format: "list",
                operator: "CONTAINS",
                toValue: null,
                value: ["NORMAL"],
              },
            ],
          ],
        }),
        extraConditions: "",
        orderBy: "name",
        page,
        perPage,
        sort: "asc",
      };

      return requestWithFallback({
        config,
        label: "list-projects",
        attempts: [
          {
            method: "POST",
            pathname: `/oapi/v1/projex/organizations/${organizationId}/projects:search`,
            body: searchBody,
          },
          {
            method: "POST",
            pathname: "/oapi/v1/projex/projects:search",
            body: searchBody,
          },
          {
            method: "POST",
            pathname: `/oapi/v1/projex/${organizationId}/projects:search`,
            body: searchBody,
          },
          {
            method: "GET",
            pathname: `/organization/${organizationId}/listProjects`,
            query: {
              category: "Project",
              maxResults: perPage,
            },
          },
        ],
      });
    },

    listSprints({
      organizationId = config.organizationId,
      spaceIdentifier,
      spaceType = "Project",
      maxResults = 100,
    }) {
      requireValue(organizationId, "organizationId");
      requireValue(spaceIdentifier, "spaceIdentifier");

      return requestWithFallback({
        config,
        label: "list-sprints",
        attempts: [
          {
            method: "GET",
            pathname: `/oapi/v1/projex/organizations/${organizationId}/projects/${spaceIdentifier}/sprints`,
          },
          {
            method: "GET",
            pathname: `/oapi/v1/projex/projects/${spaceIdentifier}/sprints`,
          },
          {
            method: "GET",
            pathname: `/organization/${organizationId}/sprints/list`,
            query: {
              spaceIdentifier,
              spaceType,
              maxResults,
            },
          },
        ],
      });
    },

    listProjectWorkitemTypes({
      organizationId = config.organizationId,
      projectId,
      category,
    }) {
      requireValue(organizationId, "organizationId");
      requireValue(projectId, "projectId");
      requireValue(category, "category");

      return requestWithFallback({
        config,
        label: "list-project-workitem-types",
        attempts: [
          {
            method: "GET",
            pathname: `/oapi/v1/projex/organizations/${organizationId}/projects/${projectId}/workitemTypes`,
            query: { category },
          },
          {
            method: "GET",
            pathname: `/oapi/v1/projex/projects/${projectId}/workitemTypes`,
            query: { category },
          },
          {
            method: "GET",
            pathname: `/organization/${organizationId}/projects/${projectId}/getWorkitemType`,
            query: { category },
          },
        ],
      });
    },

    async searchWorkitems({
      organizationId = config.organizationId,
      category,
      spaceId,
      spaceType = "Project",
      page = 1,
      perPage = 20,
      conditionsJson,
      conditions,
      onlyAssignedToMe = true,
      assigneeHint = "",
      includeParticipant = false,
    }) {
      requireValue(organizationId, "organizationId");
      requireValue(category, "category");
      requireValue(spaceId, "spaceId");

      let resolvedConditions;
      if (conditions !== undefined && conditions !== null && conditions !== "") {
        resolvedConditions = typeof conditions === "string" ? normalizeConditionsJson(conditions) : JSON.stringify(conditions);
      } else if (conditionsJson) {
        resolvedConditions = normalizeConditionsJson(conditionsJson);
      } else if (onlyAssignedToMe) {
        let assigneeUserId = "";
        try {
          const currentUser = await this.validateToken();
          assigneeUserId = currentUser?.id || "";
        } catch (error) {
          if (isPermissionDeniedError(error)) {
            assigneeUserId = await resolveAssigneeUserIdByHint(this, assigneeHint);
          } else {
            throw error;
          }
        }

        if (!assigneeUserId) {
          console.warn(
            `[WARN] search-workitems assigned-to-me fallback skipped: cannot resolve user id from hint="${assigneeHint}"`,
          );
        }
        resolvedConditions = assigneeUserId ? buildOwnedWorkitemConditions(assigneeUserId, includeParticipant) : undefined;
      }

      const body = {
        category,
        conditions: resolvedConditions,
        orderBy: "gmtModified",
        page,
        perPage,
        sort: "desc",
        spaceId,
        spaceType,
      };

      const response = await requestWithFallback({
        config,
        label: "search-workitems",
        attempts: [
          {
            method: "POST",
            pathname: `/oapi/v1/projex/${organizationId}/workitems:search`,
            body,
          },
          {
            method: "POST",
            pathname: "/oapi/v1/projex/workitems:search",
            body,
          },
        ],
      });
      return extractArrayFromApiResponse(response);
    },

    async searchWorkbenchWorkitems({
      organizationId = config.organizationId,
      category = config.defaults.category || "Task",
      page = 1,
      perPage = 100,
      userId = "",
    } = {}) {
      const configuredPath = String(config.defaults.workbenchTasksPath || "").trim();
      if (!configuredPath) {
        return [];
      }

      const replacements = {
        organizationId,
        category,
        page,
        perPage,
        userId,
      };
      const method = String(config.defaults.workbenchTasksMethod || "POST").trim().toUpperCase();
      const pathname = applyTemplate(normalizeConfiguredPath(configuredPath), replacements);
      const query = parseTemplateJson(config.defaults.workbenchTasksQueryJson, replacements);
      const body = method === "GET"
        ? undefined
        : parseTemplateJson(
          config.defaults.workbenchTasksBodyJson ||
            JSON.stringify({
              category: "{category}",
              page: "{page}",
              perPage: "{perPage}",
            }),
          replacements,
        );

      const response = await request({
        config,
        method,
        pathname,
        query,
        body,
      });
      return extractArrayFromApiResponse(response);
    },

    createWorkitemLegacyV1({ organizationId = config.organizationId, payload }) {
      requireValue(organizationId, "organizationId");
      return request({
        config,
        method: "POST",
        pathname: `/organization/${organizationId}/workitems/create`,
        body: payload,
      });
    },

    createWorkitemOpenapi({ organizationId = config.organizationId, body }) {
      requireValue(organizationId, "organizationId");
      if (!body || typeof body !== "object") {
        throw new Error("body must be an object.");
      }

      const legacyBody = mapCreateBodyToLegacyV2(body);

      return requestWithFallback({
        config,
        label: "create-workitem",
        attempts: [
          {
            method: "POST",
            pathname: `/oapi/v1/projex/organizations/${organizationId}/workitems`,
            body,
          },
          {
            method: "POST",
            pathname: "/oapi/v1/projex/workitems",
            body,
          },
          {
            method: "POST",
            pathname: `/organization/${organizationId}/workitem`,
            body: legacyBody,
          },
        ],
      });
    },

    createWorkitemRecord({ organizationId = config.organizationId, payload }) {
      requireValue(organizationId, "organizationId");
      return request({
        config,
        method: "POST",
        pathname: `/organization/${organizationId}/workitems/record`,
        body: payload,
      });
    },

    createEffortRecord({
      organizationId = config.organizationId,
      workitemId,
      actualTime,
      worklogDate,
      description = "",
      workType = "",
      gmtStart,
      gmtEnd,
    }) {
      requireValue(organizationId, "organizationId");
      requireValue(workitemId, "workitemId");
      requireValue(actualTime, "actualTime");

      const timeRange = resolveWorklogTimeRange({
        actualTime,
        worklogDate,
        explicitStart: gmtStart,
        explicitEnd: gmtEnd,
      });

      const payload = {
        actualTime: Number(actualTime),
        description,
        gmtStart: new Date(timeRange.gmtStart).toISOString(),
        gmtEnd: new Date(timeRange.gmtEnd).toISOString(),
      };

      if (workType) {
        payload.workType = workType;
      }

      return requestWithFallback({
        config,
        label: "create-effort-record",
        attempts: [
          {
            method: "POST",
            pathname: `/oapi/v1/projex/organizations/${organizationId}/workitems/${workitemId}/effortRecords`,
            body: payload,
          },
          {
            method: "POST",
            pathname: `/oapi/v1/projex/workitems/${workitemId}/effortRecords`,
            body: payload,
          },
        ],
      });
    },

    async listEffortRecords({
      organizationId = config.organizationId,
      workitemId,
    }) {
      requireValue(organizationId, "organizationId");
      requireValue(workitemId, "workitemId");

      const response = await requestWithFallback({
        config,
        label: "list-effort-records",
        attempts: [
          {
            method: "GET",
            pathname: `/oapi/v1/projex/organizations/${organizationId}/workitems/${workitemId}/effortRecords`,
          },
          {
            method: "GET",
            pathname: `/oapi/v1/projex/workitems/${workitemId}/effortRecords`,
          },
        ],
      });
      return extractArrayFromApiResponse(response);
    },

    listWorktimeTypes({ organizationId = config.organizationId }) {
      requireValue(organizationId, "organizationId");
      return request({
        config,
        method: "GET",
        pathname: `/organization/${organizationId}/workitems/type/list`,
      });
    },

    listWorkitemFields({
      organizationId = config.organizationId,
      spaceType,
      spaceIdentifier,
      workitemTypeIdentifier,
    }) {
      requireValue(organizationId, "organizationId");
      requireValue(spaceType, "spaceType");
      requireValue(spaceIdentifier, "spaceIdentifier");
      requireValue(workitemTypeIdentifier, "workitemTypeIdentifier");

      return request({
        config,
        method: "GET",
        pathname: `/organization/${organizationId}/workitems/fields/listAll`,
        query: {
          spaceType,
          spaceIdentifier,
          workitemTypeIdentifier,
        },
      });
    },

    getWorkitemTypeFieldConfig({
      organizationId = config.organizationId,
      projectId,
      workitemTypeId,
    }) {
      requireValue(projectId, "projectId");
      requireValue(workitemTypeId, "workitemTypeId");

      return requestWithFallback({
        config,
        label: "get-workitem-type-field-config",
        attempts: [
          {
            method: "GET",
            pathname: `/oapi/v1/projex/organizations/${organizationId}/projects/${projectId}/workitemTypes/${workitemTypeId}/fields`,
          },
          {
            method: "GET",
            pathname: `/oapi/v1/projex/projects/${projectId}/workitemTypes/${workitemTypeId}/fields`,
          },
        ],
      });
    },

    updateWorkitemField({
      organizationId = config.organizationId,
      workitemIdentifier,
      fields,
    }) {
      requireValue(organizationId, "organizationId");
      requireValue(workitemIdentifier, "workitemIdentifier");
      if (!Array.isArray(fields) || fields.length === 0) {
        throw new Error("fields must be a non-empty array.");
      }

      const body = {};
      for (const field of fields) {
        const fieldIdentifier = String(field?.fieldIdentifier || "").trim();
        if (!fieldIdentifier) {
          throw new Error("fieldIdentifier must be provided.");
        }
        body[fieldIdentifier] = field.fieldValue;
      }

      return requestWithFallback({
        config,
        label: "update-workitem-field",
        attempts: [
          {
            method: "PUT",
            pathname: `/oapi/v1/projex/organizations/${organizationId}/workitems/${workitemIdentifier}`,
            body,
          },
          {
            method: "PUT",
            pathname: `/oapi/v1/projex/workitems/${workitemIdentifier}`,
            body,
          },
        ],
      });
    },

    updateWorkitemOpenapi({
      organizationId = config.organizationId,
      workitemId,
      body,
    }) {
      requireValue(workitemId, "workitemId");
      if (!body || typeof body !== "object") {
        throw new Error("body must be an object.");
      }

      return requestWithFallback({
        config,
        label: "update-workitem-openapi",
        attempts: [
          {
            method: "PUT",
            pathname: `/oapi/v1/projex/organizations/${organizationId}/workitems/${workitemId}`,
            body,
          },
          {
            method: "PUT",
            pathname: `/oapi/v1/projex/workitems/${workitemId}`,
            body,
          },
        ],
      });
    },

    getWorkitemOpenapi({
      organizationId = config.organizationId,
      workitemId,
    }) {
      requireValue(organizationId, "organizationId");
      requireValue(workitemId, "workitemId");

      return requestWithFallback({
        config,
        label: "get-workitem-openapi",
        attempts: [
          {
            method: "GET",
            pathname: `/oapi/v1/projex/organizations/${organizationId}/workitems/${workitemId}`,
          },
          {
            method: "GET",
            pathname: `/oapi/v1/projex/workitems/${workitemId}`,
          },
        ],
      });
    },

    updateWorkitem({
      organizationId = config.organizationId,
      identifier,
      propertyKey,
      propertyValue,
      fieldType,
    }) {
      requireValue(organizationId, "organizationId");
      requireValue(identifier, "identifier");
      requireValue(propertyKey, "propertyKey");
      requireValue(propertyValue, "propertyValue");
      requireValue(fieldType, "fieldType");

      return request({
        config,
        method: "POST",
        pathname: `/organization/${organizationId}/workitems/update`,
        body: {
          identifier,
          propertyKey,
          propertyValue,
          fieldType,
        },
      });
    },
  };
}

function isPermissionDeniedError(error) {
  const message = String(error?.message || "");
  return message.includes("403 Forbidden") || message.includes("errorCode\": \"Forbidden\"");
}

async function resolveAssigneeUserIdByHint(client, assigneeHint) {
  const normalizedHint = String(assigneeHint || "").trim().toLowerCase();
  if (!normalizedHint) {
    return "";
  }

  try {
    const members = await client.searchMembers({
      query: normalizedHint,
      page: 1,
      perPage: 20,
    });
    const candidates = extractArrayFromApiResponse(members);
    const matched = candidates.find((item) => {
      const values = [
        item?.id,
        item?.userId,
        item?.memberId,
        item?.email,
        item?.loginName,
        item?.username,
        item?.name,
        item?.nickName,
        item?.displayName,
      ]
        .map((value) => String(value || "").trim().toLowerCase())
        .filter(Boolean);
      return values.some((value) => value === normalizedHint);
    });

    const fallback = candidates[0];
    return String(
      matched?.id ||
      matched?.userId ||
      matched?.memberId ||
      fallback?.id ||
      fallback?.userId ||
      fallback?.memberId ||
      "",
    ).trim();
  } catch {
    return "";
  }
}

function extractArrayFromApiResponse(response) {
  if (Array.isArray(response)) {
    return response;
  }

  const candidates = [
    response?.items,
    response?.members,
    response?.data,
    response?.result,
    response?.result?.items,
    response?.result?.members,
    response?.result?.data,
    response?.result?.list,
    response?.result?.records,
    response?.result?.values,
    response?.result?.content,
    response?.result?.workitems,
    response?.data?.items,
    response?.data?.list,
    response?.data?.records,
    response?.data?.values,
    response?.data?.content,
    response?.records,
    response?.list,
    response?.values,
  ];

  return candidates.find((value) => Array.isArray(value)) || [];
}

function applyTemplate(value, replacements) {
  return String(value || "").replace(/\{(\w+)\}/g, (_, key) => {
    const replacement = replacements[key];
    return replacement === undefined || replacement === null ? "" : String(replacement);
  });
}

function normalizeConfiguredPath(value) {
  const content = String(value || "").trim();
  if (!/^https?:\/\//i.test(content)) {
    return content;
  }

  const url = new URL(content);
  return `${url.pathname}${url.search}`;
}

function parseTemplateJson(value, replacements) {
  const content = String(value || "").trim();
  if (!content) {
    return undefined;
  }

  return JSON.parse(applyTemplate(content, replacements));
}

export function buildAssignedToMeConditions(userId) {
  return buildOwnedWorkitemConditions(userId, false);
}

export function buildOwnedWorkitemConditions(userId, includeParticipant = false) {
  requireValue(userId, "userId");

  const ownerCondition = {
    fieldIdentifier: "assignedTo",
    operator: "CONTAINS",
    value: [userId],
    toValue: null,
    className: "user",
    format: "list",
  };
  const participantCondition = {
    fieldIdentifier: "participants",
    operator: "CONTAINS",
    value: [userId],
    toValue: null,
    className: "user",
    format: "list",
  };

  const conditionGroups = [[ownerCondition]];
  if (includeParticipant) {
    conditionGroups.push([participantCondition]);
  }

  return JSON.stringify({
    conditionGroups,
  });
}

export function normalizeConditionsJson(value) {
  if (!value) {
    return undefined;
  }

  if (typeof value === "string") {
    JSON.parse(value);
    return value;
  }

  return JSON.stringify(value);
}

export function resolveWorklogTimeRange({
  actualTime,
  worklogDate,
  explicitStart,
  explicitEnd,
}) {
  if (explicitStart && explicitEnd) {
    return {
      gmtStart: Number(explicitStart),
      gmtEnd: Number(explicitEnd),
    };
  }

  requireValue(worklogDate, "worklogDate");
  const hours = Number(actualTime);
  if (!Number.isFinite(hours) || hours <= 0) {
    throw new Error("actualTime must be a positive number.");
  }

  const start = new Date(`${worklogDate}T09:00:00`);
  if (Number.isNaN(start.getTime())) {
    throw new Error("worklogDate must use YYYY-MM-DD format.");
  }

  return {
    gmtStart: start.getTime(),
    gmtEnd: start.getTime() + hours * 60 * 60 * 1000,
  };
}

export function writeArtifact(outputDir, name, data) {
  fs.mkdirSync(outputDir, { recursive: true });
  const target = path.join(outputDir, `${timestamp()}_${name}.json`);
  fs.writeFileSync(target, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  return target;
}

export async function requestWithFallback({ config, label, attempts }) {
  let lastError;
  const orderedAttempts = orderApiAttemptsForDomain(config?.domain, attempts);

  for (const attempt of orderedAttempts) {
    try {
      if (orderedAttempts.length > 1) {
        console.log(`[INFO] ${label}: trying ${attempt.pathname}`);
      }

      return await request({
        config,
        method: attempt.method,
        pathname: attempt.pathname,
        body: attempt.body,
        query: attempt.query,
      });
    } catch (error) {
      lastError = error;
      if (extractStatusCode(error) !== 404) {
        throw error;
      }
    }
  }

  throw lastError;
}

export async function request({ config, method, pathname, body, query }) {
  requireValue(config?.domain, "domain");
  requireValue(config?.pat, "pat");

  const url = new URL(`https://${normalizeDomain(config.domain)}${pathname}`);
  if (query && typeof query === "object") {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") {
        continue;
      }

      url.searchParams.set(key, String(value));
    }
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        "x-yunxiao-token": config.pat,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (!(error instanceof TypeError) && !error?.cause) {
      throw error;
    }
    const code = String(error?.cause?.code || "").trim();
    const reason = code === "ENOTFOUND"
      ? "服务地址无法解析"
      : code === "ECONNREFUSED"
        ? "服务拒绝连接"
        : code === "ETIMEDOUT"
          ? "连接超时"
          : "网络连接失败";
    throw new Error(`无法连接云效服务：${reason}${code ? `（${code}）` : ""}`);
  }

  const text = await response.text();
  const data = tryParseJson(text);

  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status} ${response.statusText} for ${pathname}\n${formatError(data, text)}`,
    );
  }

  if (
    data &&
    typeof data === "object" &&
    "success" in data &&
    data.success === false
  ) {
    throw new Error(
      `Legacy API returned failure for ${pathname}: ${data.errorCode || ""} ${data.errorMsg || data.errorMessage || ""}`.trim(),
    );
  }

  return data;
}

export function requireValue(value, name) {
  if (!value || !String(value).trim()) {
    throw new Error(`Missing required value: ${name}`);
  }
}

export function normalizeDomain(domain) {
  const normalized = String(domain || "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return PLACEHOLDER_YUNXIAO_DOMAINS.has(normalized.toLowerCase())
    ? DEFAULT_YUNXIAO_DOMAIN
    : normalized;
}

export function isRegionDomain(domain) {
  return normalizeDomain(domain).toLowerCase().endsWith(".devops.aliyuncs.com");
}

export function orderApiAttemptsForDomain(domain, attempts = []) {
  if (!isRegionDomain(domain)) {
    return attempts;
  }

  const regionAttempts = attempts.filter(({ pathname = "" }) =>
    pathname.startsWith("/oapi/v1/projex/projects") || pathname.startsWith("/oapi/v1/projex/workitems"),
  );
  return regionAttempts.length > 0 ? regionAttempts : attempts;
}

export function resolveYunxiaoDomain({ explicitDomain = "", environmentDomain = "", bindingDomain = "" }) {
  if (String(explicitDomain).trim()) {
    return explicitDomain;
  }
  return isRegionDomain(environmentDomain) ? environmentDomain : bindingDomain || environmentDomain;
}

export function tryParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function formatError(data, fallbackText) {
  if (typeof data === "string") {
    return data;
  }

  if (!data || typeof data !== "object") {
    return fallbackText;
  }

  return JSON.stringify(data, null, 2);
}

export function extractStatusCode(error) {
  const match = String(error.message || "").match(/^HTTP\s+(\d{3})\s+/);
  return match ? Number(match[1]) : undefined;
}

function mapCreateBodyToLegacyV2(body) {
  return {
    assignedTo: body.assignedTo,
    category: "Task",
    description: body.description || "",
    documentFormat: body.descriptionFormat || "MARKDOWN",
    parentIdentifier: body.parentId || undefined,
    spaceIdentifier: body.spaceId,
    sprintIdentifier: body.sprint || undefined,
    subject: body.subject,
    workitemTypeIdentifier: body.workitemTypeId,
  };
}

function timestamp() {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mi = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  return `${yyyy}${mm}${dd}_${hh}${mi}${ss}`;
}
