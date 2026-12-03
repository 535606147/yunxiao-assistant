#!/usr/bin/env node

import process from "node:process";

import {
  createYunxiaoClient,
  loadConfigFromEnv,
  writeArtifact,
} from "../src/yunxiao-client.mjs";

const command = process.argv[2] || "help";
const config = loadConfigFromEnv(process.env);
const client = createYunxiaoClient(config);

const commands = {
  help: showHelp,
  "list-participant-field": listParticipantField,
  "try-add-participant": tryAddParticipant,
  "try-add-participant-openapi": tryAddParticipantOpenapi,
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
  console.log(`Participant PoC CLI

Usage:
  node --env-file=.env.local scripts/poc-participants.mjs <command>

Commands:
  help
  list-participant-field
  try-add-participant
  try-add-participant-openapi
`);
}

async function listParticipantField() {
  const fields = await fetchFields();
  const candidates = extractParticipantFieldCandidates(fields);

  console.log(`=== Participant Fields (${candidates.length}) ===`);
  for (const field of candidates) {
    console.log(
      `- name=${field.name || "-"} | identifier=${field.identifier || "-"} | type=${field.type || field.fieldType || "-"} | format=${field.format || field.fieldFormat || "-"}`,
    );
  }

  const artifact = writeArtifact(config.outputDir, "participant-fields", {
    candidates,
    raw: fields,
  });
  console.log(`artifact: ${artifact}`);
}

async function tryAddParticipantOpenapi() {
  const workitemId = requiredEnv("YUNXIAO_WORKITEM_ID");
  const projectId = requiredEnv("YUNXIAO_SPACE_ID");
  const workitemTypeId = requiredEnv("YUNXIAO_WORKITEM_TYPE_IDENTIFIER");
  const participantMemberId = requiredEnv("YUNXIAO_TEST_PARTICIPANT_MEMBER_ID");
  const participantUserId = requiredEnv("YUNXIAO_TEST_PARTICIPANT_USER_ID");

  const fieldConfig = await client.getWorkitemTypeFieldConfig({
    organizationId: config.organizationId,
    projectId,
    workitemTypeId,
  });
  const participantFields = extractParticipantFieldCandidates(fieldConfig);

  if (participantFields.length === 0) {
    const artifact = writeArtifact(config.outputDir, "participant-field-config", fieldConfig);
    console.log(`artifact: ${artifact}`);
    throw new Error("No participant field found in workitem type field config.");
  }

  const field = participantFields[0];
  const attempts = [
    { mode: "memberId", value: participantMemberId },
    { mode: "userId", value: participantUserId },
  ];
  const results = [];

  for (const attempt of attempts) {
    try {
      console.log(
        `[INFO] trying openapi field=${field.id || field.identifier || field.fieldId || "-"} with ${attempt.mode}=${attempt.value}`,
      );
      const response = await client.updateWorkitemOpenapi({
        organizationId: config.organizationId,
        workitemId,
        body: {
          [field.id || field.fieldId || field.identifier]: [attempt.value],
        },
      });
      results.push({
        mode: attempt.mode,
        ok: true,
        response,
      });
      const artifact = writeArtifact(config.outputDir, "try-add-participant-openapi", {
        field,
        results,
      });
      console.log(`SUCCESS with ${attempt.mode}`);
      console.log(`artifact: ${artifact}`);
      return;
    } catch (error) {
      results.push({
        mode: attempt.mode,
        ok: false,
        error: error.message,
      });
      console.log(`FAILED with ${attempt.mode}`);
      console.log(error.message);
    }
  }

  const artifact = writeArtifact(config.outputDir, "try-add-participant-openapi", {
    field,
    results,
  });
  console.log(`artifact: ${artifact}`);
  throw new Error("OpenAPI participant update attempts all failed.");
}

async function tryAddParticipant() {
  const workitemIdentifier = requiredEnv("YUNXIAO_WORKITEM_ID");
  const participantMemberId = requiredEnv("YUNXIAO_TEST_PARTICIPANT_MEMBER_ID");
  const participantUserId = requiredEnv("YUNXIAO_TEST_PARTICIPANT_USER_ID");
  const fields = await safeFetchFields();
  const discoveredCandidates = extractParticipantFieldCandidates(fields);
  const fieldIdentifiers =
    discoveredCandidates.length > 0
      ? discoveredCandidates.map((field) => field.identifier)
      : ["participant", "participants"];
  const attempts = [
    ...fieldIdentifiers.map((fieldIdentifier) => ({
      fieldIdentifier,
      mode: "memberId",
      value: participantMemberId,
      strategy: "updateWorkitemField",
    })),
    ...fieldIdentifiers.map((fieldIdentifier) => ({
      fieldIdentifier,
      mode: "userId",
      value: participantUserId,
      strategy: "updateWorkitemField",
    })),
    {
      fieldIdentifier: "ak.issue.member",
      mode: "memberId",
      value: participantMemberId,
      strategy: "updateWorkitem",
    },
    {
      fieldIdentifier: "ak.issue.member",
      mode: "userId",
      value: participantUserId,
      strategy: "updateWorkitem",
    },
  ];

  const results = [];

  for (const attempt of attempts) {
    try {
      console.log(
        `[INFO] trying strategy=${attempt.strategy} field=${attempt.fieldIdentifier} with ${attempt.mode}=${attempt.value}`,
      );
      const response =
        attempt.strategy === "updateWorkitem"
          ? await client.updateWorkitem({
              organizationId: config.organizationId,
              identifier: workitemIdentifier,
              propertyKey: attempt.fieldIdentifier,
              propertyValue: attempt.value,
              fieldType: "user",
            })
          : await client.updateWorkitemField({
              organizationId: config.organizationId,
              workitemIdentifier,
              fields: [
                {
                  fieldIdentifier: attempt.fieldIdentifier,
                  fieldValue: attempt.value,
                },
              ],
            });

      results.push({
        mode: attempt.mode,
        ok: true,
        response,
      });

      console.log(`SUCCESS with ${attempt.mode}`);
      const artifact = writeArtifact(config.outputDir, "try-add-participant", {
        discoveredCandidates,
        results,
      });
      console.log(`artifact: ${artifact}`);
      return;
    } catch (error) {
      results.push({
        mode: attempt.mode,
        ok: false,
        error: error.message,
      });
      console.log(`FAILED with ${attempt.mode}`);
      console.log(error.message);
    }
  }

  const artifact = writeArtifact(config.outputDir, "try-add-participant", {
    discoveredCandidates,
    results,
  });
  console.log(`artifact: ${artifact}`);
  throw new Error("Participant update attempts all failed.");
}

async function fetchFields() {
  const spaceIdentifier = requiredEnv("YUNXIAO_SPACE_ID");
  const spaceType = process.env.YUNXIAO_SPACE_TYPE || "Project";
  const workitemTypeIdentifier = requiredEnv("YUNXIAO_WORKITEM_TYPE_IDENTIFIER");

  return client.listWorkitemFields({
    organizationId: config.organizationId,
    spaceType,
    spaceIdentifier,
    workitemTypeIdentifier,
  });
}

async function safeFetchFields() {
  try {
    return await fetchFields();
  } catch (error) {
    console.log(`[WARN] list-participant-field skipped: ${error.message}`);
    return [];
  }
}

function extractParticipantFieldCandidates(fieldsResponse) {
  const fields = Array.isArray(fieldsResponse)
    ? fieldsResponse
    : fieldsResponse?.fields || fieldsResponse?.fieldList || fieldsResponse?.result || [];

  return fields.filter((field) => {
    const name = `${field.name || field.fieldName || field.label || ""}`;
    const identifier = `${field.identifier || field.fieldIdentifier || field.fieldId || ""}`;
    return (
      name.includes("参与者") ||
      identifier.toLowerCase().includes("participant") ||
      identifier.toLowerCase().includes("partaker")
    );
  });
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value || !String(value).trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}
