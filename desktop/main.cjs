const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  nativeImage,
  screen,
  shell,
} = require("electron");

const startInBackground = process.argv.includes("--background");
const smokeTest = process.argv.includes("--smoke-test");
let baseUrl = "";
let mainWindow = null;
const auxiliaryWindows = new Set();
let tray = null;
let serverModule = null;
let isQuitting = false;
let appIcon = null;
const APP_ICON_DATA_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAKdSURBVFhH1Vc9aBRBFE5pmdJu3U1ll04rtbHJzHGihVqIh8XtJGCiiHKiYMA0pjCFyBWKxEIFLSIIaiNyVQpFG0ULf4orgiJKQDy1Wflmf9z5Zv9u7yz84Ctu5+373rz35s3txMT/Ckc1dk75Yk+abDNWOHMzW722VK6Sjzwlg1z6Yt1TsuP4zW3soxAcheak64tFT8mBJVZCV4kuAmeflYG0ekp8Y8dDcuApcYh9l8LzG606u84jssgauYjELSej0p2VK6xlIUz7+HZusS0VaybQnT56zS0evnw2/XvgzM1Ms7YGUsQvj8Jd544F/S+fAuDn71/BjjNH9HNXiTXWjnY/vtRPnzwYvNvoa/EYy2urybqVBQwPdjIKe6+eG+JAuhSYEWYA4QSzHNXhrd5D1g4ePOuZdr7cSMQx7dhJXV68e421gxcf3gbbj++3bJMy4GLhxTpsXbnA2roJ0Q9sGzKakFOzcp+9GBJ1y4qeKZfmg80f3w1x/N67qCzbvxQnwvq3peJFiMZdDEfYHdvExPGKj1saRe+AyXhGKnjR7y4ZznCOsxwiUNSYcf72Vcs2g52wBOH4NRaxK4imkRUEuptx48l9Fsqm32iFTRgOIcvg9M0V9m0E0X18j5f1+Wc/eUTzRwdRD6KPbFAUBHbJeN1/X9DxFgfO0d1bkgCK7oGsIBifN7/q2c/v5tG6DzAU2CjNoiCQkQOXTlnvFBFH3wgAQFRsmGZeEPPXly3bEr5kbY2yLIAcRPqGq8rM3ceocivGQVgXTAVat2AWXF/e4ReZOIpVRrRBX6wbnZ8HGFUJYihCfKE5yVqFiD5IbGdDUn+gVNl5FqIx/ZSdVqN4U9hwwwCOorKU/m/U34/xnP8XiLLSQYnSxPNhU/0H3hUjQv4hop4AAAAASUVORK5CYII=";

app.setName("云效助手");
app.setAppUserModelId("com.yunxiao.assistant");

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showMainWindowSafely);
  app.on("activate", showMainWindowSafely);
  app.on("window-all-closed", () => {});
  app.on("before-quit", () => {
    isQuitting = true;
  });

  app.whenReady().then(startDesktop).catch((error) => {
    console.error(`[FATAL] desktop startup failed: ${error?.stack || error}`);
    app.exit(1);
  });
}

async function startDesktop() {
  const port = Number(process.env.PORT) || await getFreePort();
  baseUrl = `http://127.0.0.1:${port}`;
  process.env.PORT = String(port);
  process.env.SERVICE_BASE_URL = baseUrl;
  process.env.AUTO_OPEN_BROWSER = "0";
  process.env.APP_WINDOW_MODE = "0";
  process.env.APP_RESOURCE_DIR = app.getAppPath();
  process.env.APP_DATA_DIR ||= app.getPath("userData");
  process.env.YUNXIAO_DOMAIN ||= "test-cn-shenzhen.devops.aliyuncs.com";
  process.env.YUNXIAO_ORGANIZATION_ID ||= "region";
  process.env.APP_STARTUP_TARGET = process.execPath;
  process.env.APP_STARTUP_ARGS = "--background";

  globalThis.__yunxiaoOpenDesktopWindow = (...args) => {
    void openDesktopWindow(...args).catch((error) => {
      console.error(`[ERROR] desktop window failed: ${error.message}`);
    });
  };
  const serverPath = path.join(app.getAppPath(), "src", "server.mjs");
  serverModule = await import(pathToFileURL(serverPath).href);
  await waitForHealth();

  appIcon = nativeImage.createFromDataURL(APP_ICON_DATA_URL);
  if (appIcon.isEmpty()) {
    appIcon = await app.getFileIcon(process.execPath, { size: "normal" });
  }

  mainWindow = createWindow({ show: !startInBackground && !smokeTest });
  await mainWindow.loadURL(baseUrl);
  createTray();

  if (smokeTest) {
    await verifyWindowLifecycle();
    await serverModule.shutdownServer();
    app.exit(0);
    return;
  }
}

function createWindow({ reminderPopup = false, show = true } = {}) {
  const bounds = reminderPopup ? getReminderBounds() : { width: 1440, height: 960 };
  const window = new BrowserWindow({
    ...bounds,
    show: false,
    title: reminderPopup ? "今日工时提醒 - 云效助手" : "云效助手",
    icon: getAppIcon(),
    autoHideMenuBar: true,
    backgroundColor: "#f5f2e8",
    minWidth: reminderPopup ? 400 : 960,
    minHeight: reminderPopup ? 440 : 680,
    alwaysOnTop: reminderPopup,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.setMenuBarVisibility(false);
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isAssistantUrl(url)) {
      void openAuxiliaryWindow(url).catch((error) => {
        console.error(`[ERROR] auxiliary window failed: ${error.message}`);
      });
    } else {
      openExternalUrl(url);
    }
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (!isAssistantUrl(url)) {
      event.preventDefault();
      openExternalUrl(url);
    }
  });
  window.once("ready-to-show", () => {
    if (show) window.show();
  });
  window.on("close", (event) => {
    if (window === mainWindow && !isQuitting && !smokeTest) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on("closed", () => {
    auxiliaryWindows.delete(window);
    if (window === mainWindow) mainWindow = null;
  });
  return window;
}

async function openDesktopWindow(url, { reminderPopup = false } = {}) {
  if (reminderPopup) {
    await openAuxiliaryWindow(url, { reminderPopup: true });
    return;
  }

  const window = await ensureMainWindow();
  await window.loadURL(url);
  await showMainWindow();
}

async function showMainWindow({ show = true } = {}) {
  const window = await ensureMainWindow();
  if (!show) return window;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  return window;
}

async function ensureMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;
  mainWindow = createWindow({ show: false });
  await mainWindow.loadURL(baseUrl);
  return mainWindow;
}

async function openAuxiliaryWindow(url, { reminderPopup = false, show = true } = {}) {
  const window = createWindow({ reminderPopup, show });
  auxiliaryWindows.add(window);
  try {
    await window.loadURL(url);
    return window;
  } catch (error) {
    window.destroy();
    throw error;
  }
}

function showMainWindowSafely() {
  void showMainWindow().catch((error) => {
    console.error(`[ERROR] main window failed: ${error.message}`);
  });
}

function createTray() {
  tray = new Tray(getAppIcon().resize({ width: 16, height: 16 }));
  tray.setToolTip("云效助手正在后台运行");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "打开云效助手", click: showMainWindowSafely },
    { type: "separator" },
    { label: "退出", click: () => void quitApplication() },
  ]));
  tray.on("double-click", showMainWindowSafely);
}

async function verifyWindowLifecycle() {
  mainWindow.destroy();
  const recreatedWindow = await showMainWindow({ show: false });
  if (!recreatedWindow || recreatedWindow.isDestroyed()) {
    throw new Error("主窗口关闭后无法重新创建。");
  }

  const tutorialWindow = await openAuxiliaryWindow(`${baseUrl}/tutorial.html?guide=pat`, { show: false });
  tutorialWindow.close();
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error("关闭教程错误地关闭了主窗口。");
  }
}

async function quitApplication() {
  if (isQuitting) return;
  isQuitting = true;
  try {
    await serverModule?.shutdownServer?.();
  } finally {
    app.quit();
  }
}

function getAppIcon() {
  if (!appIcon || appIcon.isEmpty()) throw new Error("桌面图标加载失败。");
  return appIcon;
}

function getReminderBounds() {
  const workArea = screen.getPrimaryDisplay().workArea;
  const width = Math.max(400, Math.min(560, Math.round(workArea.width * 0.26)));
  const height = Math.max(440, Math.min(720, Math.round(workArea.height * 0.4)));
  return {
    width,
    height,
    x: workArea.x + workArea.width - width - 16,
    y: workArea.y + workArea.height - height - 16,
  };
}

function isAssistantUrl(url) {
  try {
    return new URL(url).origin === baseUrl;
  } catch {
    return false;
  }
}

function openExternalUrl(url) {
  if (/^https?:\/\//i.test(String(url || ""))) {
    shell.openExternal(url);
  }
}

async function getFreePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

async function waitForHealth() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (await healthCheck()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("本地服务启动超时。");
}

function healthCheck() {
  return new Promise((resolve) => {
    const request = http.get(`${baseUrl}/health`, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.setTimeout(500, () => request.destroy());
    request.on("error", () => resolve(false));
  });
}
