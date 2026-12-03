import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const packageJsonPath = path.join(projectRoot, "package.json");
const outputRootDir = path.join(projectRoot, "dist", "yunxiao-assistant-win-x64");
const resourcesDir = path.join(outputRootDir, "resources");
const resourcesConfigDir = path.join(resourcesDir, "config");
const resourcesPublicDir = path.join(resourcesDir, "public");
const dataDir = path.join(outputRootDir, "data");
const exeOutputPath = path.join(outputRootDir, "云效助手.exe");
const prepareOnly = process.argv.includes("--prepare-only");
const pkgTarget = String(process.env.PKG_TARGET || "node20-win-x64").trim() || "node20-win-x64";

const readonlyConfigFiles = [
  "environment-rules.json",
  "organization-departments.json",
  "participant-groups.202604.json",
  "participant-groups.202604.resolved.json",
  "projects.json",
];

const writableSeedConfigs = {
  "task-templates.json": {
    items: [],
  },
  "worklog-templates.json": {
    selectedTemplateId: "default-worklog-hours",
    selectedTemplateIds: {},
    items: [
      {
        id: "default-worklog-hours",
        name: "8 小时",
        ownerUserId: "",
        isSystem: true,
        totalHours: 8,
        reminderEnabled: false,
        reminderTime: "17:00",
        reminderRule: "workdays",
        descriptionTemplate: "",
        note: "",
      },
    ],
  },
  "worklog-reminder-state.json": {
    lastSentDates: {},
  },
  "worklog-daily-hours.json": {
    items: {},
  },
  "user-bindings.json": {
    items: [],
  },
  "wecom-aibot.json": {
    enabled: false,
    botId: "",
    secret: "",
  },
};

await prepareBundle();

if (prepareOnly) {
  console.log(`[INFO] exe bundle prepared at ${outputRootDir}`);
  process.exit(0);
}

const pkgRunner = resolvePkgRunner(projectRoot);
if (!pkgRunner) {
  console.error(
    "[ERROR] 未找到 pkg 打包器。请先执行 `npm i -D @yao-pkg/pkg`，或者确保 PATH 中有 `pkg` 命令后再重试。",
  );
  process.exit(1);
}

await runCommand(pkgRunner.command, [
  ...pkgRunner.args,
  packageJsonPath,
  "--targets",
  pkgTarget,
  "--output",
  exeOutputPath,
], {
  cwd: projectRoot,
});

console.log(`[INFO] exe created at ${exeOutputPath}`);

async function prepareBundle() {
  await fs.rm(outputRootDir, { recursive: true, force: true });
  await fs.mkdir(resourcesConfigDir, { recursive: true });
  await fs.mkdir(resourcesPublicDir, { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });

  await copyDirectory(path.join(projectRoot, "public"), resourcesPublicDir);
  await copyReadonlyConfigs();
  await writeWritableSeedConfigs();
  await copyIfExists(path.join(projectRoot, ".env.example"), path.join(outputRootDir, ".env.example"));
  await copyIfExists(
    path.join(projectRoot, ".env.local.example"),
    path.join(outputRootDir, ".env.local.example"),
  );
  await fs.writeFile(path.join(outputRootDir, "README.txt"), buildReadme(), "utf8");
}

async function copyReadonlyConfigs() {
  for (const filename of readonlyConfigFiles) {
    await copyIfExists(
      path.join(projectRoot, "config", filename),
      path.join(resourcesConfigDir, filename),
    );
  }
}

async function writeWritableSeedConfigs() {
  for (const [filename, payload] of Object.entries(writableSeedConfigs)) {
    await fs.writeFile(
      path.join(resourcesConfigDir, filename),
      `${JSON.stringify(payload, null, 2)}\n`,
      "utf8",
    );
  }
}

function resolvePkgRunner(rootDir) {
  const localPkgPath = path.join(
    rootDir,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "pkg.cmd" : "pkg",
  );
  if (fsSync.existsSync(localPkgPath)) {
    return { command: localPkgPath, args: [] };
  }

  const npxCommand = process.platform === "win32" ? "npx.cmd" : "npx";
  return { command: npxCommand, args: ["-y", "@yao-pkg/pkg"] };
}

async function runCommand(command, args, options = {}) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd || projectRoot,
      stdio: "inherit",
      shell: process.platform === "win32" && /\.cmd$/i.test(command),
    });

    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`command exited with code ${code}`));
    });
  });
}

async function copyDirectory(sourceDir, targetDir) {
  await fs.mkdir(targetDir, { recursive: true });
  const entries = await fs.readdir(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    const sourcePath = path.join(sourceDir, entry.name);
    const targetPath = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      await copyDirectory(sourcePath, targetPath);
      continue;
    }
    await fs.copyFile(sourcePath, targetPath);
  }
}

async function copyIfExists(sourcePath, targetPath) {
  try {
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.copyFile(sourcePath, targetPath);
  } catch (error) {
    if (error?.code !== "ENOENT") {
      throw error;
    }
  }
}

function buildReadme() {
  return [
    "云效助手 exe 分发目录",
    "",
    "目录说明：",
    "- resources/: 程序只读资源，包含页面和默认配置",
    "- data/: 程序首次运行后会在这里生成可写配置和运行产物",
    "- 云效助手.exe: 打包后的可执行文件",
    "",
    "使用方式：",
    "1. 双击 `云效助手.exe`",
    "2. 程序会在本机启动服务并自动打开浏览器",
    "3. 用户绑定、模板和日志都会保存在同目录下的 data/ 里",
    "",
    "可选环境变量：",
    "- APP_RESOURCE_DIR: 自定义资源目录",
    "- APP_DATA_DIR: 自定义数据目录",
    "- AUTO_OPEN_BROWSER=false: 禁止启动后自动打开页面",
    "- PKG_TARGET=node20-win-x64: 构建时覆盖默认目标",
    "",
  ].join("\n");
}
