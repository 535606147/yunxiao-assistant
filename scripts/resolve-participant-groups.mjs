#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import {
  createYunxiaoClient,
  loadConfigFromEnv,
  writeArtifact,
} from "../src/yunxiao-client.mjs";

const inputPath =
  process.argv[2] || "config/participant-groups.202604.json";

const config = loadConfigFromEnv(process.env);
const client = createYunxiaoClient(config);

try {
  const result = await resolveGroupMembers(inputPath);
  const outputPath = writeResolvedConfig(inputPath, result);
  const artifactPath = writeArtifact(config.outputDir, "resolve-participant-groups", result);

  printSummary(result, outputPath, artifactPath);
} catch (error) {
  console.error(`[ERROR] ${error.message}`);
  process.exitCode = 1;
}

async function resolveGroupMembers(filePath) {
  const absolutePath = path.resolve(filePath);
  const source = JSON.parse(fs.readFileSync(absolutePath, "utf8"));
  const resolvedDepartments = [];
  const resolvedGroups = [];

  for (const department of source.departments || []) {
    const resolvedDepartment = {
      ...department,
    };

    if (department.leader?.name) {
      resolvedDepartment.leader = {
        ...department.leader,
        resolution: await resolveMemberByName(department.leader.name),
      };
    }

    resolvedDepartments.push(resolvedDepartment);
  }

  for (const group of source.groups || []) {
    const resolvedMembers = [];

    for (const member of group.members || []) {
      const resolution = await resolveMemberByName(member.name);
      resolvedMembers.push({
        ...member,
        resolution,
      });
    }

    resolvedGroups.push({
      ...group,
      members: resolvedMembers,
    });
  }

  return {
    month: source.month,
    generatedAt: new Date().toISOString(),
    sourceFile: absolutePath,
    departments: resolvedDepartments,
    groups: resolvedGroups,
  };
}

async function resolveMemberByName(name) {
  const results = await client.searchMembers({
    query: name,
    page: 1,
    perPage: 20,
    statuses: ["ENABLED"],
  });

  const exact = (results || []).filter((item) => item.name === name);
  const candidates = (exact.length > 0 ? exact : results || []).map((item) => ({
    name: item.name,
    memberId: item.id || "",
    userId: item.userId || "",
    organizationId: item.organizationId || "",
  }));

  if (candidates.length === 0) {
    return {
      status: "not_found",
      matchedCount: 0,
      candidates: [],
    };
  }

  if (candidates.length === 1) {
    return {
      status: "matched",
      matchedCount: 1,
      ...candidates[0],
      candidates,
    };
  }

  return {
    status: "ambiguous",
    matchedCount: candidates.length,
    candidates,
  };
}

function writeResolvedConfig(inputPath, result) {
  const absoluteInput = path.resolve(inputPath);
  const dirname = path.dirname(absoluteInput);
  const extname = path.extname(absoluteInput);
  const basename = path.basename(absoluteInput, extname);
  const outputPath = path.join(dirname, `${basename}.resolved${extname}`);

  fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  return outputPath;
}

function printSummary(result, outputPath, artifactPath) {
  let matched = 0;
  let ambiguous = 0;
  let notFound = 0;

  for (const department of result.departments || []) {
    const status = department.leader?.resolution?.status;
    if (status === "matched") {
      matched += 1;
    } else if (status === "ambiguous") {
      ambiguous += 1;
    } else if (status) {
      notFound += 1;
    }
  }

  for (const group of result.groups || []) {
    for (const member of group.members || []) {
      if (member.resolution?.status === "matched") {
        matched += 1;
      } else if (member.resolution?.status === "ambiguous") {
        ambiguous += 1;
      } else {
        notFound += 1;
      }
    }
  }

  console.log("=== Participant Group Resolve Summary ===");
  console.log(`month: ${result.month}`);
  console.log(`matched: ${matched}`);
  console.log(`ambiguous: ${ambiguous}`);
  console.log(`notFound: ${notFound}`);
  console.log(`resolvedConfig: ${outputPath}`);
  console.log(`artifact: ${artifactPath}`);

  for (const department of result.departments || []) {
    if (!department.leader) {
      continue;
    }

    const status = department.leader.resolution?.status || "unknown";
    const suffix =
      status === "matched"
        ? `memberId=${department.leader.resolution.memberId} userId=${department.leader.resolution.userId}`
        : status === "ambiguous"
          ? `candidates=${department.leader.resolution.matchedCount}`
          : "no match";
    console.log(`\n[${department.name}]`);
    console.log(`- 领导 ${department.leader.name}: ${status} | ${suffix}`);
    console.log(`- 下辖分组: ${(department.groupIds || []).join(", ")}`);
    console.log(`- 选择模式: ${department.selectionMode || "-"}`);
  }

  for (const group of result.groups || []) {
    console.log(`\n[${group.name}]`);
    for (const member of group.members || []) {
      const status = member.resolution?.status || "unknown";
      const suffix =
        status === "matched"
          ? `memberId=${member.resolution.memberId} userId=${member.resolution.userId}`
          : status === "ambiguous"
            ? `candidates=${member.resolution.matchedCount}`
            : "no match";
      console.log(`- ${member.name}: ${status} | ${suffix}`);
    }
  }
}
