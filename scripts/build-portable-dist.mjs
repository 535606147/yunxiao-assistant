import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const outputRootDir = path.join(projectRoot, "dist", "yunxiao-assistant-portable");
const runtimeNodeDir = path.join(outputRootDir, "runtime", "node");
const resourcesDir = path.join(outputRootDir, "resources");
const resourcesConfigDir = path.join(resourcesDir, "config");
const resourcesPublicDir = path.join(resourcesDir, "public");
const dataDir = path.join(outputRootDir, "data");
const runtimeDataDir = path.join(dataDir, "runtime");
const srcDir = path.join(outputRootDir, "src");
const nodeModulesDir = path.join(outputRootDir, "node_modules");
const nodeExeSourcePath = process.execPath;
const nodeExeTargetPath = path.join(runtimeNodeDir, "node.exe");

// 分发包不复制本机组织、项目或成员配置；首次运行后由用户自行初始化。
const readonlyConfigFiles = [];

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
  "wecom-aibot-chats.json": {
    items: [],
  },
};

await resetDirectoryContents(outputRootDir);
await fs.mkdir(runtimeNodeDir, { recursive: true });
await fs.mkdir(resourcesConfigDir, { recursive: true });
await fs.mkdir(resourcesPublicDir, { recursive: true });
await fs.mkdir(runtimeDataDir, { recursive: true });
await fs.mkdir(srcDir, { recursive: true });
await fs.mkdir(nodeModulesDir, { recursive: true });

await copyFile(nodeExeSourcePath, nodeExeTargetPath);
await copyDirectory(path.join(projectRoot, "src"), srcDir);
await copyDirectory(path.join(projectRoot, "node_modules"), nodeModulesDir);
await copyDirectory(path.join(projectRoot, "public"), resourcesPublicDir);
await prunePortablePublicAssets();
await copyReadonlyConfigs();
await writeWritableSeedConfigs();
await copyOptionalFile(path.join(projectRoot, "package.json"), path.join(outputRootDir, "package.json"));
await copyOptionalFile(path.join(projectRoot, "package-lock.json"), path.join(outputRootDir, "package-lock.json"));
await copyOptionalFile(path.join(projectRoot, ".env.example"), path.join(outputRootDir, ".env.example"));
await copyOptionalFile(
  path.join(projectRoot, ".env.local.example"),
  path.join(outputRootDir, ".env.local.example"),
);
await fs.writeFile(path.join(outputRootDir, "start.bat"), buildStartBat(), "utf8");
await fs.writeFile(path.join(outputRootDir, "start-debug.bat"), buildStartDebugBat(), "utf8");
await fs.writeFile(path.join(outputRootDir, "stop.bat"), buildStopBat(), "utf8");
await fs.writeFile(path.join(outputRootDir, "start-hidden.vbs"), `\ufeff${buildStartHiddenVbs()}`, "utf16le");
await fs.writeFile(path.join(outputRootDir, "云效助手.vbs"), `\ufeff${buildStartHiddenVbs()}`, "utf16le");
await fs.writeFile(path.join(outputRootDir, "start-tray.vbs"), `\ufeff${buildStartTrayVbs()}`, "utf16le");
await fs.writeFile(path.join(outputRootDir, "tray.ps1"), `\ufeff${buildTrayPs1()}`, "utf8");
await fs.writeFile(path.join(resourcesDir, "app-icon.ico"), buildAppIconIco());
await fs.writeFile(path.join(outputRootDir, "install-startup.bat"), buildInstallStartupBat(), "utf8");
await fs.writeFile(path.join(outputRootDir, "uninstall-startup.bat"), buildUninstallStartupBat(), "utf8");
await fs.writeFile(path.join(outputRootDir, "创建快捷方式.bat"), buildCreateShortcutBat(), "utf8");
await fs.writeFile(path.join(outputRootDir, "collect-debug.bat"), buildCollectDebugBat(), "utf8");
await fs.writeFile(path.join(outputRootDir, "collect-debug.ps1"), `\ufeff${buildCollectDebugPs1()}`, "utf8");
await fs.writeFile(path.join(outputRootDir, "README.txt"), buildReadme(), "utf8");

console.log(`[INFO] portable bundle created at ${outputRootDir}`);

async function resetDirectoryContents(targetDir) {
  await fs.mkdir(targetDir, { recursive: true });
  const entries = await fs.readdir(targetDir, { withFileTypes: true });
  for (const entry of entries) {
    await fs.rm(path.join(targetDir, entry.name), { recursive: true, force: true });
  }
}

async function copyReadonlyConfigs() {
  for (const filename of readonlyConfigFiles) {
    await copyOptionalFile(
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

async function prunePortablePublicAssets() {
  const assetsDir = path.join(resourcesPublicDir, "assets");
  const keepFiles = new Set(["app-icon.svg"]);
  const keepDirs = new Set(["tutorial-clean"]);

  try {
    const entries = await fs.readdir(assetsDir, { withFileTypes: true });
    for (const entry of entries) {
      const entryPath = path.join(assetsDir, entry.name);
      if (entry.isDirectory()) {
        if (!keepDirs.has(entry.name)) {
          await fs.rm(entryPath, { recursive: true, force: true });
        }
        continue;
      }

      if (!keepFiles.has(entry.name)) {
        await fs.rm(entryPath, { force: true });
      }
    }
  } catch (error) {
    if (error?.code !== "ENOENT") {
      throw error;
    }
  }
}

async function copyFile(sourcePath, targetPath) {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.copyFile(sourcePath, targetPath);
}

async function copyOptionalFile(sourcePath, targetPath) {
  try {
    await copyFile(sourcePath, targetPath);
  } catch (error) {
    if (error?.code !== "ENOENT") {
      throw error;
    }
  }
}

function buildStartBatLegacy() {
  return [
    "@echo off",
    "setlocal EnableExtensions EnableDelayedExpansion",
    "cd /d %~dp0",
    "set APP_ROOT=%~dp0",
    "set NODE_EXE=%APP_ROOT%runtime\\node\\node.exe",
    "set APP_RESOURCE_DIR=%APP_ROOT%resources",
    "set APP_DATA_DIR=%APP_ROOT%data",
    "set APP_PID_FILE=%APP_ROOT%data\\runtime\\server.pid",
    "set LOG_FILE=%APP_ROOT%data\\runtime\\service.log",
    "set PORT=3000",
    "if not exist \"!NODE_EXE!\" (",
    "  echo [ERROR] 未找到便携 Node 运行时：%NODE_EXE%",
    "  exit /b 1",
    ")",
    "if not exist \"%APP_DATA_DIR%\\runtime\" mkdir \"%APP_DATA_DIR%\\runtime\"",
    "if exist \"%APP_PID_FILE%\" (",
    "  set /p EXISTING_PID=<\"%APP_PID_FILE%\"",
    "  if not \"%EXISTING_PID%\"==\"\" (",
    "    tasklist /FI \"PID eq %EXISTING_PID%\" | findstr /R /C:\" %EXISTING_PID% \" >nul",
    "    if not errorlevel 1 (",
    "      echo [INFO] 云效助手已经在运行，正在打开页面...",
    "      start \"\" http://127.0.0.1:%PORT%/",
    "      exit /b 0",
    "    )",
    "  )",
    ")",
    "echo [INFO] 正在启动云效助手...",
    "\"%NODE_EXE%\" \"%APP_ROOT%src\\server.mjs\" >> \"%LOG_FILE%\" 2>&1",
    "exit /b %errorlevel%",
    "",
  ].join("\r\n");
}

function buildStartDebugBatLegacy() {
  return [
    "@echo off",
    "setlocal EnableExtensions",
    "cd /d %~dp0",
    "echo [INFO] Starting Yunxiao Assistant in debug mode...",
    "call \"%~dp0start.bat\"",
    "echo.",
    "echo [INFO] Process exited with code %errorlevel%.",
    "echo [INFO] If the page did not open, copy the messages above and send them to Codex.",
    "pause",
    "",
  ].join("\r\n");
}

function buildStopBatLegacy() {
  return [
    "@echo off",
    "setlocal EnableExtensions EnableDelayedExpansion",
    "cd /d %~dp0",
    "set APP_ROOT=%~dp0",
    "set APP_PID_FILE=%APP_ROOT%data\\runtime\\server.pid",
    "set NODE_EXE=%APP_ROOT%runtime\\node\\node.exe",
    "if not exist \"!APP_PID_FILE!\" (",
    "  echo [INFO] 没有找到运行中的云效助手 PID 文件。",
    "  exit /b 0",
    ")",
    "set /p TARGET_PID=<\"!APP_PID_FILE!\"",
    "if \"!TARGET_PID!\"==\"\" (",
    "  echo [WARN] PID 文件为空，已跳过停止。",
    "  del /f /q \"!APP_PID_FILE!\" >nul 2>nul",
    "  exit /b 0",
    ")",
    "powershell -NoProfile -Command \"$p = Get-Process -Id %TARGET_PID% -ErrorAction SilentlyContinue; if(-not $p){ exit 2 }; if($p.Path -ne '%NODE_EXE%'){ exit 3 }; Stop-Process -Id %TARGET_PID% -Force; exit 0\"",
    "if errorlevel 3 (",
    "  echo [WARN] PID=%TARGET_PID% 已被其他进程占用，已跳过停止。",
    "  del /f /q \"%APP_PID_FILE%\" >nul 2>nul",
    "  exit /b 1",
    ")",
    "if errorlevel 2 (",
    "  echo [INFO] 运行进程已不存在，已清理 PID 文件。",
    "  del /f /q \"%APP_PID_FILE%\" >nul 2>nul",
    "  exit /b 0",
    ")",
    "if errorlevel 1 (",
    "  echo [WARN] 停止失败，请手动检查 PID=%TARGET_PID%。",
    "  exit /b 1",
    ")",
    "del /f /q \"%APP_PID_FILE%\" >nul 2>nul",
    "echo [INFO] 已停止云效助手。",
    "",
  ].join("\r\n");
}

function buildStartHiddenVbsLegacy() {
  return [
    'Set shell = CreateObject("WScript.Shell")',
    'appRoot = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)',
    'shell.Run "%ComSpec% /d /s /c " & Chr(34) & appRoot & "\\start.bat" & Chr(34), 0, False',
    "WScript.Sleep 1200",
    'shell.Run "http://127.0.0.1:3000/", 1, False',
    "",
  ].join("\r\n");
}

function buildReadme() {
  return [
      "云效助手便携分发目录",
      "",
      "双击方式：",
      "1. 日常使用优先双击 云效助手.vbs",
      "   首次启动会在当前目录生成带图标的 云效助手.lnk；以后可以优先双击这个快捷方式",
      "   如果看不到中文入口，也可以双击 start-hidden.vbs，效果相同",
      "2. 如果想看启动日志，可以双击 start.bat",
      "3. 如需停止服务，双击 stop.bat",
      "4. 如果 云效助手.lnk 快捷方式不见了，双击 创建快捷方式.bat",
      "5. 如需登录 Windows 后自动启动，双击 install-startup.bat",
      "6. 如需取消开机启动，双击 uninstall-startup.bat",
      "7. 云效助手.vbs / start-hidden.vbs 会同时显示托盘图标；双击托盘图标可打开本地页面，右键可查看状态或停止服务",
      "8. 隐藏启动不会自动弹出网页；需要配置时再从托盘或浏览器打开 http://127.0.0.1:3000/",
    "",
    "目录说明：",
    "- runtime/node/node.exe: 便携 Node 运行时",
    "- src/: 本地服务源码",
    "- node_modules/: 运行依赖",
    "- resources/: 页面与默认配置",
    "- data/: 用户绑定、模板、日志、运行产物",
    "- tray.ps1 / start-tray.vbs: Windows 托盘图标入口",
    "- resources/app-icon.ico: 启动快捷方式、托盘图标和软件入口图标",
    "",
    "默认行为：",
    "- 服务只监听 127.0.0.1:3000",
    "- 云效助手.vbs / start-hidden.vbs 只在后台启动服务，不自动打开浏览器",
    "- start.bat 仍会在前台显示日志并打开本地页面，方便调试",
    "- 用户数据只保存在当前目录下的 data/ 中",
    "",
    "可选环境变量：",
    "- APP_RESOURCE_DIR: 自定义资源目录",
    "- APP_DATA_DIR: 自定义数据目录",
    "- AUTO_OPEN_BROWSER=false: 启动后不自动打开页面",
    "",
  ].join("\n");
}

function buildStartBat() {
  return [
    "@echo off",
    "setlocal EnableExtensions EnableDelayedExpansion",
    "pushd \"%~dp0\"",
    "set \"APP_ROOT=%CD%\"",
    "set \"NODE_EXE=%APP_ROOT%\\runtime\\node\\node.exe\"",
    "set \"APP_RESOURCE_DIR=%APP_ROOT%\\resources\"",
    "set \"APP_DATA_DIR=%APP_ROOT%\\data\"",
    "set \"APP_PID_FILE=%APP_ROOT%\\data\\runtime\\server.pid\"",
    "set \"LOG_FILE=%APP_ROOT%\\data\\runtime\\service.log\"",
    "set \"POWERSHELL_EXE=%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\"",
    "set LOG_MAX_BYTES=2097152",
    "set LOG_MAX_FILES=3",
    "set LOG_RETENTION_DAYS=7",
    "set PORT=3000",
    "if not exist \"!NODE_EXE!\" (",
    "  echo [ERROR] Portable Node runtime was not found:",
    "  echo         !NODE_EXE!",
    "  echo [HINT] Please extract the whole yunxiao-assistant-portable folder before starting.",
    "  exit /b 1",
    ")",
    "if not exist \"!APP_DATA_DIR!\\runtime\" mkdir \"!APP_DATA_DIR!\\runtime\"",
    "\"!POWERSHELL_EXE!\" -NoProfile -ExecutionPolicy Bypass -Command \"$log='!LOG_FILE!'; $max=[int64]!LOG_MAX_BYTES!; $keep=[int]!LOG_MAX_FILES!; $days=[int]!LOG_RETENTION_DAYS!; $dir=Split-Path -Parent $log; if(!(Test-Path -LiteralPath $dir)){ New-Item -ItemType Directory -Path $dir -Force | Out-Null }; Get-ChildItem -LiteralPath $dir -Filter 'service.log*' -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$days) } | Remove-Item -Force -ErrorAction SilentlyContinue; if((Test-Path -LiteralPath $log) -and ((Get-Item -LiteralPath $log).Length -ge $max)){ $oldest = '{0}.{1}' -f $log,$keep; if(Test-Path -LiteralPath $oldest){ Remove-Item -LiteralPath $oldest -Force -ErrorAction SilentlyContinue }; for($i=$keep-1; $i -ge 1; $i--){ $src='{0}.{1}' -f $log,$i; $dst='{0}.{1}' -f $log,($i+1); if(Test-Path -LiteralPath $src){ Move-Item -LiteralPath $src -Destination $dst -Force } }; Move-Item -LiteralPath $log -Destination ('{0}.1' -f $log) -Force }\" >nul 2>nul",
    "if exist \"!APP_PID_FILE!\" (",
    "  set /p EXISTING_PID=<\"!APP_PID_FILE!\"",
    "  if not \"!EXISTING_PID!\"==\"\" (",
    "    \"!POWERSHELL_EXE!\" -NoProfile -ExecutionPolicy Bypass -Command \"$p=Get-Process -Id !EXISTING_PID! -ErrorAction SilentlyContinue; if(-not $p){ exit 2 }; $expected=[System.IO.Path]::GetFullPath($env:NODE_EXE); $actual=''; try { $actual=[System.IO.Path]::GetFullPath($p.Path) } catch {}; if($actual -ne $expected){ exit 3 }; exit 0\" >nul 2>nul",
    "    set \"PID_STATUS=!ERRORLEVEL!\"",
    "    if \"!PID_STATUS!\"==\"0\" (",
    "      echo [INFO] Yunxiao Assistant is already running. Opening local page...",
    "      if /I not \"!AUTO_OPEN_BROWSER!\"==\"false\" start \"\" http://127.0.0.1:!PORT!/",
    "      exit /b 0",
    "    )",
    "    echo [INFO] Removing stale PID file: !EXISTING_PID!",
    "    del /f /q \"!APP_PID_FILE!\" >nul 2>nul",
    "  ) else (",
    "    del /f /q \"!APP_PID_FILE!\" >nul 2>nul",
    "  )",
    ")",
    "echo [INFO] Starting Yunxiao Assistant from:",
    "echo        !APP_ROOT!",
    "\"!NODE_EXE!\" \"!APP_ROOT!\\src\\server.mjs\" >> \"!LOG_FILE!\" 2>&1",
    "exit /b %errorlevel%",
    "",
  ].join("\r\n");
}

function buildStartDebugBat() {
  return [
    "@echo off",
    "setlocal EnableExtensions",
    "pushd \"%~dp0\"",
    "echo [INFO] Starting Yunxiao Assistant in debug mode...",
    "call \"%~dp0start.bat\"",
    "echo.",
    "echo [INFO] Process exited with code %errorlevel%.",
    "echo [INFO] If the page did not open, copy the messages above and send them to Codex.",
    "pause",
    "",
  ].join("\r\n");
}

function buildStopBat() {
  return [
    "@echo off",
    "setlocal EnableExtensions EnableDelayedExpansion",
    "pushd \"%~dp0\"",
    "set \"APP_ROOT=%CD%\"",
    "set \"APP_PID_FILE=%APP_ROOT%\\data\\runtime\\server.pid\"",
    "set \"TRAY_PID_FILE=%APP_ROOT%\\data\\runtime\\tray.pid\"",
    "set \"NODE_EXE=%APP_ROOT%\\runtime\\node\\node.exe\"",
    "set \"POWERSHELL_EXE=%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\"",
    "if exist \"!TRAY_PID_FILE!\" (",
    "  \"!POWERSHELL_EXE!\" -NoProfile -ExecutionPolicy Bypass -Command \"$pidText=Get-Content -LiteralPath '!TRAY_PID_FILE!' -Raw -ErrorAction SilentlyContinue; $target=0; [void][int]::TryParse(($pidText -as [string]).Trim(), [ref]$target); if($target -gt 0){ $proc=Get-CimInstance Win32_Process -Filter ('ProcessId=' + $target) -ErrorAction SilentlyContinue; if($proc -and $proc.CommandLine -like '*tray.ps1*'){ Stop-Process -Id $target -Force -ErrorAction SilentlyContinue } }; Remove-Item -LiteralPath '!TRAY_PID_FILE!' -Force -ErrorAction SilentlyContinue\" >nul 2>nul",
    ")",
    "if not exist \"!APP_PID_FILE!\" (",
    "  echo [INFO] No running Yunxiao Assistant PID file was found.",
    "  exit /b 0",
    ")",
    "set /p TARGET_PID=<\"!APP_PID_FILE!\"",
    "if \"!TARGET_PID!\"==\"\" (",
    "  echo [WARN] PID file is empty. Removing it.",
    "  del /f /q \"!APP_PID_FILE!\" >nul 2>nul",
    "  exit /b 0",
    ")",
    "\"!POWERSHELL_EXE!\" -NoProfile -Command \"$p = Get-Process -Id !TARGET_PID! -ErrorAction SilentlyContinue; if(-not $p){ exit 2 }; if($p.Path -ne '!NODE_EXE!'){ exit 3 }; Stop-Process -Id !TARGET_PID! -Force; exit 0\"",
    "if errorlevel 3 (",
    "  echo [WARN] PID=!TARGET_PID! belongs to another process. Skipped.",
    "  del /f /q \"!APP_PID_FILE!\" >nul 2>nul",
    "  exit /b 1",
    ")",
    "if errorlevel 2 (",
    "  echo [INFO] Process is not running. Removed stale PID file.",
    "  del /f /q \"!APP_PID_FILE!\" >nul 2>nul",
    "  exit /b 0",
    ")",
    "if errorlevel 1 (",
    "  echo [WARN] Stop failed. Please check PID=!TARGET_PID!.",
    "  exit /b 1",
    ")",
    "del /f /q \"!APP_PID_FILE!\" >nul 2>nul",
    "echo [INFO] Yunxiao Assistant stopped.",
    "",
  ].join("\r\n");
}

function buildInstallStartupBat() {
  return [
    "@echo off",
    "setlocal EnableExtensions EnableDelayedExpansion",
    "pushd \"%~dp0\"",
    "set \"APP_ROOT=%CD%\"",
    "set \"START_HIDDEN=%APP_ROOT%\\start-hidden.vbs\"",
    "set \"STARTUP_DIR=%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\"",
    "set \"STARTUP_FILE=%STARTUP_DIR%\\Yunxiao Assistant.vbs\"",
    "if not exist \"!START_HIDDEN!\" (",
    "  echo [ERROR] start-hidden.vbs was not found in:",
    "  echo         !APP_ROOT!",
    "  echo [HINT] Please run this script from the extracted assistant folder.",
    "  exit /b 1",
    ")",
    "if not exist \"!STARTUP_DIR!\" mkdir \"!STARTUP_DIR!\"",
    ">\"!STARTUP_FILE!\" echo Set shell = CreateObject(\"WScript.Shell\")",
    ">>\"!STARTUP_FILE!\" echo target = \"!START_HIDDEN:\\=\\\\!\"",
    ">>\"!STARTUP_FILE!\" echo shell.Run Chr(34) ^& target ^& Chr(34), 0, False",
    "echo [INFO] Installed startup launcher:",
    "echo        !STARTUP_FILE!",
    "echo [INFO] It points to:",
    "echo        !START_HIDDEN!",
    "echo [INFO] Yunxiao Assistant will start after this Windows user logs in.",
    "pause",
    "",
  ].join("\r\n");
}

function buildUninstallStartupBat() {
  return [
    "@echo off",
    "setlocal EnableExtensions EnableDelayedExpansion",
    "set \"STARTUP_FILE=%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\Yunxiao Assistant.vbs\"",
    "if exist \"!STARTUP_FILE!\" (",
    "  del /f /q \"!STARTUP_FILE!\" >nul 2>nul",
    "  echo [INFO] Removed startup launcher:",
    "  echo        !STARTUP_FILE!",
    ") else (",
    "  echo [INFO] Startup launcher was not found. Nothing to remove.",
    ")",
    "pause",
    "",
  ].join("\r\n");
}

function buildCreateShortcutBat() {
  return [
    "@echo off",
    "setlocal EnableExtensions EnableDelayedExpansion",
    "pushd \"%~dp0\"",
    "set \"APP_ROOT=%CD%\"",
    "set \"LAUNCHER=%APP_ROOT%\\云效助手.vbs\"",
    "if not exist \"!LAUNCHER!\" set \"LAUNCHER=%APP_ROOT%\\start-hidden.vbs\"",
    "set \"SHORTCUT=%APP_ROOT%\\云效助手.lnk\"",
    "set \"ICON=%APP_ROOT%\\resources\\app-icon.ico\"",
    "powershell -NoProfile -ExecutionPolicy Bypass -Command \"$shell=New-Object -ComObject WScript.Shell; $shortcut=$shell.CreateShortcut($env:SHORTCUT); $shortcut.TargetPath=$env:LAUNCHER; $shortcut.WorkingDirectory=$env:APP_ROOT; if(Test-Path -LiteralPath $env:ICON){ $shortcut.IconLocation=$env:ICON }; $shortcut.Description='Yunxiao Assistant'; $shortcut.Save()\"",
    "if errorlevel 1 (",
    "  echo [ERROR] 创建快捷方式失败。",
    "  pause",
    "  exit /b 1",
    ")",
    "echo [INFO] 已创建：%SHORTCUT%",
    "echo [INFO] 以后可以双击 云效助手.lnk 启动。",
    "pause",
    "",
  ].join("\r\n");
}

function buildStartHiddenVbs() {
  return [
    'Set shell = CreateObject("WScript.Shell")',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    "appRoot = fso.GetParentFolderName(WScript.ScriptFullName)",
    'cmdExe = shell.ExpandEnvironmentStrings("%ComSpec%")',
    'If cmdExe = "%ComSpec%" Or cmdExe = "" Then cmdExe = shell.ExpandEnvironmentStrings("%SystemRoot%") & "\\System32\\cmd.exe"',
    'iconPath = appRoot & "\\resources\\app-icon.ico"',
    'shortcutPath = appRoot & "\\云效助手.lnk"',
    'friendlyLauncher = appRoot & "\\云效助手.vbs"',
    'If Not fso.FileExists(friendlyLauncher) Then friendlyLauncher = appRoot & "\\start-hidden.vbs"',
    "If fso.FileExists(iconPath) Then",
    "  On Error Resume Next",
    "  Set shortcut = shell.CreateShortcut(shortcutPath)",
    "  shortcut.TargetPath = friendlyLauncher",
    "  shortcut.WorkingDirectory = appRoot",
    "  shortcut.IconLocation = iconPath",
    '  shortcut.Description = "Yunxiao Assistant"',
    "  shortcut.Save",
    "  On Error GoTo 0",
    "End If",
    'shell.Environment("PROCESS")("AUTO_OPEN_BROWSER") = "false"',
    'shell.Run Chr(34) & cmdExe & Chr(34) & " /d /s /c " & Chr(34) & Chr(34) & appRoot & "\\start.bat" & Chr(34) & Chr(34), 0, False',
    'trayLauncher = appRoot & "\\start-tray.vbs"',
    "If fso.FileExists(trayLauncher) Then",
    '  shell.Run Chr(34) & trayLauncher & Chr(34), 0, False',
    "End If",
    "",
  ].join("\r\n");
}

function buildStartTrayVbs() {
  return [
    'Set shell = CreateObject("WScript.Shell")',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    "appRoot = fso.GetParentFolderName(WScript.ScriptFullName)",
    'psExe = shell.ExpandEnvironmentStrings("%SystemRoot%") & "\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"',
    'trayScript = appRoot & "\\tray.ps1"',
    "If fso.FileExists(trayScript) Then",
    '  shell.Run Chr(34) & psExe & Chr(34) & " -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File " & Chr(34) & trayScript & Chr(34), 0, False',
    "End If",
    "",
  ].join("\r\n");
}

function buildAppIconIco() {
  const size = 32;
  const iconDirSize = 6;
  const dirEntrySize = 16;
  const bitmapInfoHeaderSize = 40;
  const xorSize = size * size * 4;
  const andMaskRowBytes = Math.ceil(size / 32) * 4;
  const andMaskSize = andMaskRowBytes * size;
  const imageSize = bitmapInfoHeaderSize + xorSize + andMaskSize;
  const imageOffset = iconDirSize + dirEntrySize;
  const buffer = Buffer.alloc(imageOffset + imageSize);

  let offset = 0;
  buffer.writeUInt16LE(0, offset); offset += 2;
  buffer.writeUInt16LE(1, offset); offset += 2;
  buffer.writeUInt16LE(1, offset); offset += 2;
  buffer.writeUInt8(size, offset); offset += 1;
  buffer.writeUInt8(size, offset); offset += 1;
  buffer.writeUInt8(0, offset); offset += 1;
  buffer.writeUInt8(0, offset); offset += 1;
  buffer.writeUInt16LE(1, offset); offset += 2;
  buffer.writeUInt16LE(32, offset); offset += 2;
  buffer.writeUInt32LE(imageSize, offset); offset += 4;
  buffer.writeUInt32LE(imageOffset, offset); offset += 4;

  offset = imageOffset;
  buffer.writeUInt32LE(bitmapInfoHeaderSize, offset); offset += 4;
  buffer.writeInt32LE(size, offset); offset += 4;
  buffer.writeInt32LE(size * 2, offset); offset += 4;
  buffer.writeUInt16LE(1, offset); offset += 2;
  buffer.writeUInt16LE(32, offset); offset += 2;
  buffer.writeUInt32LE(0, offset); offset += 4;
  buffer.writeUInt32LE(xorSize, offset); offset += 4;
  buffer.writeInt32LE(0, offset); offset += 4;
  buffer.writeInt32LE(0, offset); offset += 4;
  buffer.writeUInt32LE(0, offset); offset += 4;
  buffer.writeUInt32LE(0, offset); offset += 4;

  const pixelOffset = imageOffset + bitmapInfoHeaderSize;
  const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
  const distanceToSegment = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) {
      return Math.hypot(px - ax, py - ay);
    }
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / lengthSquared);
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const circleAlpha = clamp(15.2 - Math.hypot(px - 16, py - 16));
      let red = 34;
      let green = 104;
      let blue = 76;
      let alpha = Math.round(circleAlpha * 255);

      const shineAlpha = clamp(5.2 - Math.hypot(px - 12, py - 10)) * 0.85;
      if (shineAlpha > 0 && alpha > 0) {
        red = Math.round(red * (1 - shineAlpha) + 76 * shineAlpha);
        green = Math.round(green * (1 - shineAlpha) + 186 * shineAlpha);
        blue = Math.round(blue * (1 - shineAlpha) + 136 * shineAlpha);
      }

      const checkDistance = Math.min(
        distanceToSegment(px, py, 9, 17, 14, 22),
        distanceToSegment(px, py, 14, 22, 24, 11),
      );
      const checkAlpha = clamp(2.3 - checkDistance);
      if (checkAlpha > 0) {
        red = Math.round(red * (1 - checkAlpha) + 255 * checkAlpha);
        green = Math.round(green * (1 - checkAlpha) + 255 * checkAlpha);
        blue = Math.round(blue * (1 - checkAlpha) + 255 * checkAlpha);
        alpha = Math.max(alpha, Math.round(checkAlpha * 255));
      }

      const dibY = size - 1 - y;
      const pixelIndex = pixelOffset + ((dibY * size + x) * 4);
      buffer.writeUInt8(blue, pixelIndex);
      buffer.writeUInt8(green, pixelIndex + 1);
      buffer.writeUInt8(red, pixelIndex + 2);
      buffer.writeUInt8(alpha, pixelIndex + 3);
    }
  }

  return buffer;
}

function buildTrayPs1() {
  return String.raw`$ErrorActionPreference = "SilentlyContinue"

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$runtimeDir = Join-Path $root "data\runtime"
if (!(Test-Path -LiteralPath $runtimeDir)) {
  New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
}

$hashBytes = [System.Security.Cryptography.MD5]::Create().ComputeHash([System.Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant()))
$rootHash = -join ($hashBytes | ForEach-Object { $_.ToString("x2") })
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\YunxiaoAssistantTray-$rootHash", [ref]$createdNew)
if (-not $createdNew) {
  return
}

$pidFile = Join-Path $runtimeDir "tray.pid"
Set-Content -LiteralPath $pidFile -Value $PID -Encoding ASCII
$script:iconFile = Join-Path $root "resources\app-icon.ico"

function New-YunxiaoTrayIcon {
  if (Test-Path -LiteralPath $script:iconFile) {
    try {
      return New-Object System.Drawing.Icon -ArgumentList $script:iconFile
    } catch {
    }
  }

  $bitmap = New-Object System.Drawing.Bitmap 32, 32
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(34, 104, 76))
  $shine = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(76, 186, 136))
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), 3
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round

  $graphics.Clear([System.Drawing.Color]::Transparent)
  $graphics.FillEllipse($bg, 2, 2, 28, 28)
  $graphics.FillEllipse($shine, 8, 6, 9, 9)
  $graphics.DrawLine($pen, 9, 17, 14, 22)
  $graphics.DrawLine($pen, 14, 22, 24, 11)

  $handle = $bitmap.GetHicon()
  return [System.Drawing.Icon]::FromHandle($handle)
}

function Show-TrayMessage([string]$title, [string]$message, [System.Windows.Forms.ToolTipIcon]$icon) {
  $script:notifyIcon.BalloonTipTitle = $title
  $script:notifyIcon.BalloonTipText = $message
  $script:notifyIcon.BalloonTipIcon = $icon
  $script:notifyIcon.ShowBalloonTip(2500)
}

function Open-LocalPage {
  Start-Process "http://127.0.0.1:3000/"
}

function Test-LocalService {
  try {
    $response = Invoke-WebRequest "http://127.0.0.1:3000/health" -UseBasicParsing -TimeoutSec 3
    if ($response.StatusCode -eq 200) {
      Show-TrayMessage "云效助手" "本地服务正在运行。" ([System.Windows.Forms.ToolTipIcon]::Info)
      return
    }
  } catch {
  }

  Show-TrayMessage "云效助手" "暂时没有连上本地服务，可以重新双击 start-hidden.vbs。" ([System.Windows.Forms.ToolTipIcon]::Warning)
}

function Stop-ServiceAndTray {
  $stopBat = Join-Path $root "stop.bat"
  if (Test-Path -LiteralPath $stopBat) {
    $cmdExe = Join-Path $env:SystemRoot "System32\cmd.exe"
    Start-Process -FilePath $cmdExe -ArgumentList "/d /s /c ""$stopBat""" -WindowStyle Hidden
  }
  $script:notifyIcon.Visible = $false
  $script:appContext.ExitThread()
}

$script:appContext = New-Object System.Windows.Forms.ApplicationContext
$script:notifyIcon = New-Object System.Windows.Forms.NotifyIcon
$script:notifyIcon.Icon = New-YunxiaoTrayIcon
$script:notifyIcon.Text = "云效助手 - 本地服务"
$script:notifyIcon.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$openItem = New-Object System.Windows.Forms.ToolStripMenuItem("打开本地页面")
$openItem.add_Click({ Open-LocalPage })
[void]$menu.Items.Add($openItem)

$statusItem = New-Object System.Windows.Forms.ToolStripMenuItem("查看服务状态")
$statusItem.add_Click({ Test-LocalService })
[void]$menu.Items.Add($statusItem)

[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))

$stopItem = New-Object System.Windows.Forms.ToolStripMenuItem("停止服务并退出")
$stopItem.add_Click({ Stop-ServiceAndTray })
[void]$menu.Items.Add($stopItem)

$exitItem = New-Object System.Windows.Forms.ToolStripMenuItem("仅退出托盘图标")
$exitItem.add_Click({
  $script:notifyIcon.Visible = $false
  $script:appContext.ExitThread()
})
[void]$menu.Items.Add($exitItem)

$script:notifyIcon.ContextMenuStrip = $menu
$script:notifyIcon.add_MouseDoubleClick({
  if ($_.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    Open-LocalPage
  }
})

Show-TrayMessage "云效助手" "已在后台运行。双击托盘图标可打开本地页面。" ([System.Windows.Forms.ToolTipIcon]::Info)

try {
  [System.Windows.Forms.Application]::Run($script:appContext)
} finally {
  $script:notifyIcon.Visible = $false
  $script:notifyIcon.Dispose()
  Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
  if ($mutex) {
    try { $mutex.ReleaseMutex() } catch {}
    $mutex.Dispose()
  }
}
`;
}

function buildCollectDebugBat() {
  return [
    "@echo off",
    "setlocal",
    "pushd \"%~dp0\"",
    "set \"POWERSHELL_EXE=%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\"",
    "\"%POWERSHELL_EXE%\" -NoProfile -ExecutionPolicy Bypass -File \"%~dp0collect-debug.ps1\"",
    "pause",
    "",
  ].join("\r\n");
}

function buildCollectDebugPs1() {
  return String.raw`$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$out = Join-Path $root "debug-report-$stamp.txt"

function Add-Line([string]$text = "") {
  Add-Content -LiteralPath $out -Encoding UTF8 -Value $text
}

function Add-Section([string]$title) {
  Add-Line ""
  Add-Line "===== $title ====="
}

function Test-Text([string]$value) {
  return -not [string]::IsNullOrWhiteSpace($value)
}

function ConvertTo-SafeJson($value) {
  try {
    return ($value | ConvertTo-Json -Depth 10)
  } catch {
    return "json_error=$($_.Exception.Message)"
  }
}

function Redact-LogLine([string]$line) {
  $text = [string]$line
  $text = $text -replace "response_code=[^\s]+", "response_code=<redacted>"
  $text = $text -replace "([?&]access_token=)[^&\s]+", '$1<redacted>'
  $text = $text -replace '("secret"\s*:\s*")[^"]+', '$1<redacted>'
  $text = $text -replace '("pat"\s*:\s*")[^"]+', '$1<redacted>'
  return $text
}

if (Test-Path $out) {
  Remove-Item -LiteralPath $out -Force
}

Add-Section "Basic"
Add-Line "time=$(Get-Date -Format o)"
Add-Line "computer=$env:COMPUTERNAME"
Add-Line "user=$env:USERNAME"
Add-Line "root=$root"

Add-Section "Files"
$requiredFiles = @(
  "start.bat",
  "start-hidden.vbs",
  "云效助手.vbs",
  "start-tray.vbs",
  "tray.ps1",
  "resources\app-icon.ico",
  "start-debug.bat",
  "stop.bat",
  "install-startup.bat",
  "uninstall-startup.bat",
  "runtime\node\node.exe",
  "src\server.mjs",
  "resources\public\index.html",
  "resources\public\assets\app-icon.svg"
)
foreach ($relative in $requiredFiles) {
  $path = Join-Path $root $relative
  Add-Line "$relative exists=$(Test-Path $path)"
}

Add-Section "Startup"
$startupFile = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Startup\Yunxiao Assistant.vbs"
$startupTarget = Join-Path $root "start-hidden.vbs"
Add-Line "startup_file=$startupFile"
Add-Line "startup_file_exists=$(Test-Path $startupFile)"
Add-Line "current_target=$startupTarget"
Add-Line "current_target_exists=$(Test-Path $startupTarget)"
if (Test-Path $startupFile) {
  try {
    $bytes = [System.IO.File]::ReadAllBytes($startupFile)
    $text = if ($bytes.Length -ge 2 -and $bytes[0] -eq 255 -and $bytes[1] -eq 254) {
      [System.Text.Encoding]::Unicode.GetString($bytes, 2, $bytes.Length - 2)
    } else {
      [System.Text.Encoding]::UTF8.GetString($bytes)
    }
    $match = [regex]::Match($text, 'target\s*=\s*"([^"]+)"', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
    $existingTarget = if ($match.Success) { $match.Groups[1].Value -replace '\\\\','\' } else { "" }
    Add-Line "existing_target=$existingTarget"
    if ($existingTarget) {
      Add-Line "points_to_current=$(([System.IO.Path]::GetFullPath($existingTarget)).ToLowerInvariant() -eq ([System.IO.Path]::GetFullPath($startupTarget)).ToLowerInvariant())"
    }
  } catch {
    Add-Line "startup_parse_error=$($_.Exception.Message)"
  }
}

Add-Section "Port 3000"
$netstat = Join-Path $env:SystemRoot "System32\netstat.exe"
$findstr = Join-Path $env:SystemRoot "System32\findstr.exe"
if ((Test-Path $netstat) -and (Test-Path $findstr)) {
  try {
    $portLines = & $netstat -ano | & $findstr ":3000"
    if ($portLines) {
      $portLines | ForEach-Object { Add-Line $_ }
    } else {
      Add-Line "no listener on :3000"
    }
  } catch {
    Add-Line "netstat_error=$($_.Exception.Message)"
  }
} else {
  Add-Line "netstat_or_findstr_missing"
}

Add-Section "Health"
try {
  $health = Invoke-WebRequest "http://127.0.0.1:3000/health" -UseBasicParsing -TimeoutSec 5
  Add-Line "status=$($health.StatusCode)"
  Add-Line "content=$($health.Content)"
} catch {
  Add-Line "health_error=$($_.Exception.Message)"
}

Add-Section "Page Assets"
$pageChecks = @(
  @{ name = "home"; url = "http://127.0.0.1:3000/" },
  @{ name = "app.js"; url = "http://127.0.0.1:3000/app.js" },
  @{ name = "styles.css"; url = "http://127.0.0.1:3000/styles.css" },
  @{ name = "favicon"; url = "http://127.0.0.1:3000/assets/app-icon.svg" }
)
foreach ($check in $pageChecks) {
  try {
    $response = Invoke-WebRequest $check.url -UseBasicParsing -TimeoutSec 5
    $contentType = [string]$response.Headers["Content-Type"]
    $length = if ($response.Content) { ([string]$response.Content).Length } else { 0 }
    Add-Line "$($check.name) status=$($response.StatusCode) contentType=$contentType length=$length"
  } catch {
    Add-Line "$($check.name)_error=$($_.Exception.Message)"
  }
}

Add-Section "PID"
$pidFile = Join-Path $root "data\runtime\server.pid"
if (Test-Path $pidFile) {
  $rawPid = (Get-Content $pidFile -Raw).Trim()
  Add-Line "pid=$rawPid"
  if ($rawPid -match "^\d+$") {
    $proc = Get-Process -Id ([int]$rawPid) -ErrorAction SilentlyContinue
    if ($proc) {
      Add-Line "process=$($proc.ProcessName)"
      Add-Line "path=$($proc.Path)"
    } else {
      Add-Line "process_missing_for_pid"
    }
  }
} else {
  Add-Line "server.pid missing"
}

Add-Section "User Bindings Safe Summary"
$bindingFile = Join-Path $root "data\config\user-bindings.json"
if (Test-Path $bindingFile) {
  try {
    $bindings = Get-Content $bindingFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $items = @($bindings.items)
    Add-Line "binding_count=$($items.Count)"
    $items | ForEach-Object {
      $safe = [PSCustomObject]@{
        ownerUserId = $_.ownerUserId
        hasPat = Test-Text $_.pat
        hasWecomUserId = Test-Text $_.wecomUserId
        wecomUserIdSuffix = if (Test-Text $_.wecomUserId) { ([string]$_.wecomUserId).Substring([Math]::Max(0, ([string]$_.wecomUserId).Length - 6)) } else { "" }
        hasYunxiaoUserId = Test-Text $_.yunxiaoUserId
        displayName = $_.displayName
        updatedAt = $_.updatedAt
      }
      Add-Line (ConvertTo-SafeJson $safe)
    }
  } catch {
    Add-Line "binding_parse_error=$($_.Exception.Message)"
  }
} else {
  Add-Line "user-bindings.json missing"
}

Add-Section "WeCom Bot Safe Summary"
$botFile = Join-Path $root "data\config\wecom-aibot.json"
if (Test-Path $botFile) {
  try {
    $bot = Get-Content $botFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $safeBot = [PSCustomObject]@{
      enabled = $bot.enabled
      hasBotId = Test-Text $bot.botId
      hasSecret = Test-Text $bot.secret
    }
    Add-Line (ConvertTo-SafeJson $safeBot)
  } catch {
    Add-Line "bot_parse_error=$($_.Exception.Message)"
  }
} else {
  Add-Line "wecom-aibot.json missing"
}

Add-Section "WeCom AI Bot Chat Safe Summary"
$chatFile = Join-Path $root "data\config\wecom-aibot-chats.json"
if (Test-Path $chatFile) {
  try {
    $chats = Get-Content $chatFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $chatItems = @($chats.items)
    Add-Line "chat_count=$($chatItems.Count)"
    $chatItems | ForEach-Object {
      $safeChat = [PSCustomObject]@{
        hasChatId = Test-Text $_.chatId
        chatSource = $_.source
        wecomUserIdSuffix = if (Test-Text $_.wecomUserId) { ([string]$_.wecomUserId).Substring([Math]::Max(0, ([string]$_.wecomUserId).Length - 6)) } else { "" }
        updatedAt = $_.updatedAt
      }
      Add-Line (ConvertTo-SafeJson $safeChat)
    }
  } catch {
    Add-Line "wecom-aibot-chats_parse_error=$($_.Exception.Message)"
  }
} else {
  Add-Line "wecom-aibot-chats.json missing"
}

Add-Section "Participant Safe Summary"
$participantFile = Join-Path $root "data\config\participant-groups.202604.resolved.json"
if (-not (Test-Path $participantFile)) {
  $participantFile = Join-Path $root "resources\config\participant-groups.202604.resolved.json"
}
if (Test-Path $participantFile) {
  try {
    $participants = Get-Content $participantFile -Raw -Encoding UTF8 | ConvertFrom-Json
    Add-Line "departments_count=$(@($participants.departments).Count)"
    Add-Line "groups_count=$(@($participants.groups).Count)"
    Add-Line "participant_sync=$(ConvertTo-SafeJson $participants.participantSync)"
  } catch {
    Add-Line "participant_parse_error=$($_.Exception.Message)"
  }
} else {
  Add-Line "participant config missing"
}

Add-Section "Recent Service Log"
$logFile = Join-Path $root "data\runtime\service.log"
if (Test-Path $logFile) {
  Get-Content $logFile -Encoding UTF8 -Tail 120 | ForEach-Object {
    Add-Line (Redact-LogLine $_)
  }
} else {
  Add-Line "service.log missing"
}

Write-Host ""
Write-Host "[INFO] Debug report created:"
Write-Host $out
Write-Host ""
Write-Host "Send this file to Codex. It does not print PAT or Bot Secret."
`;
}
