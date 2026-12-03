import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const currentFile = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(currentFile), "..");

if (path.resolve(process.argv[1] || "") === currentFile) {
  try {
    await startLocalAssistant();
  } catch (error) {
    console.error(`[ERROR] ${error?.message || error}`);
    process.exitCode = 1;
  }
}

async function startLocalAssistant() {
  process.env.APP_DATA_DIR ||= path.join(projectRoot, "runtime", "private");
  process.env.APP_PID_FILE ||= path.join(process.env.APP_DATA_DIR, "server.pid");
  process.env.APP_WINDOW_MODE ||= "1";

  const port = Number(process.env.PORT || 3000);
  const localUrl = `http://127.0.0.1:${port}`;
  const existingService = await probeExistingAssistant(localUrl);

  if (existingService === "assistant") {
    const shouldOpen = shouldAutoOpenWindow();
    if (shouldOpen) {
      openAssistantWindow(`${localUrl}/`);
    }
    console.log(shouldOpen ? `云效助手已在运行，已打开软件窗口：${localUrl}` : "云效助手已在运行。");
    return;
  }

  if (existingService === "occupied") {
    throw new Error(`端口 ${port} 已被其他程序占用，请关闭占用程序或在 .env.local 中修改 PORT。`);
  }

  await import("../src/server.mjs");
}

export async function probeExistingAssistant(localUrl) {
  let response;
  try {
    response = await fetch(`${localUrl}/health`, {
      signal: AbortSignal.timeout(1200),
    });
  } catch (error) {
    return error?.name === "TimeoutError" || error?.name === "AbortError" ? "occupied" : "available";
  }

  if (!response.ok) {
    return "occupied";
  }

  try {
    const data = await response.json();
    return data?.service === "yunxiao-assistant-poc" ? "assistant" : "occupied";
  } catch {
    return "occupied";
  }
}

function shouldAutoOpenWindow() {
  return !["0", "false", "no", "off"].includes(
    String(process.env.AUTO_OPEN_BROWSER || "true").trim().toLowerCase(),
  );
}

function openAssistantWindow(url) {
  let child;
  if (process.platform === "win32") {
    const edgePath = findMicrosoftEdgeExecutable();
    if (edgePath && process.env.APP_WINDOW_MODE !== "0") {
      child = spawn(edgePath, [`--app=${url}`], { detached: true, stdio: "ignore" });
    } else {
      const cmdPath = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "cmd.exe");
      child = spawn(cmdPath, ["/c", "start", "", url], { detached: true, stdio: "ignore" });
    }
  } else {
    const command = process.platform === "darwin" ? "open" : "xdg-open";
    child = spawn(command, [url], { detached: true, stdio: "ignore" });
  }
  child.unref();
}

function findMicrosoftEdgeExecutable() {
  return [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA]
    .filter(Boolean)
    .map((root) => path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"))
    .find((candidate) => fs.existsSync(candidate)) || "";
}
