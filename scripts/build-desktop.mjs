import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputRoot = path.resolve(
  process.env.YUNXIAO_DESKTOP_OUTPUT_DIR || path.join(projectRoot, "dist", "yunxiao-assistant-desktop"),
);
const electronDist = path.join(projectRoot, "node_modules", "electron", "dist");
const appDir = path.join(outputRoot, "resources", "app");

if (!fsSync.existsSync(path.join(electronDist, "electron.exe"))) {
  throw new Error("未找到 Electron，请先执行 npm ci。");
}

await fs.rm(outputRoot, { recursive: true, force: true });
await fs.cp(electronDist, outputRoot, { recursive: true });
await fs.rm(path.join(outputRoot, "resources", "default_app.asar"), { force: true });
await fs.rename(path.join(outputRoot, "electron.exe"), path.join(outputRoot, "云效助手.exe"));

await fs.mkdir(appDir, { recursive: true });
await fs.cp(path.join(projectRoot, "desktop"), path.join(appDir, "desktop"), { recursive: true });
await fs.cp(path.join(projectRoot, "public"), path.join(appDir, "public"), { recursive: true });
await fs.cp(path.join(projectRoot, "src"), path.join(appDir, "src"), { recursive: true });
await copyProductionDependencies();

const packageJson = JSON.parse(await fs.readFile(path.join(projectRoot, "package.json"), "utf8"));
await fs.writeFile(path.join(appDir, "package.json"), `${JSON.stringify({
  name: "yunxiao-assistant-desktop",
  productName: "云效助手",
  version: packageJson.version,
  private: true,
  type: "module",
  main: "desktop/main.cjs",
}, null, 2)}\n`, "utf8");
await fs.writeFile(path.join(outputRoot, "README.txt"), [
  "云效助手 Windows 桌面版",
  "",
  "双击 云效助手.exe 启动。",
  "关闭主窗口后程序继续在系统托盘运行；请从托盘菜单选择“退出”才能完全关闭。",
  "个人访问令牌、机器人配置和运行数据保存在当前 Windows 用户的 AppData 目录，不在本分发包中。",
  "",
].join("\r\n"), "utf8");

console.log(`[INFO] desktop bundle created at ${outputRoot}`);

async function copyProductionDependencies() {
  const lock = JSON.parse(await fs.readFile(path.join(projectRoot, "package-lock.json"), "utf8"));
  const packagePaths = Object.entries(lock.packages || {})
    .filter(([packagePath, metadata]) => packagePath.startsWith("node_modules/") && metadata.dev !== true)
    .map(([packagePath]) => packagePath);

  for (const packagePath of packagePaths) {
    const source = path.join(projectRoot, packagePath);
    if (fsSync.existsSync(source)) {
      await fs.mkdir(path.dirname(path.join(appDir, packagePath)), { recursive: true });
      await fs.cp(source, path.join(appDir, packagePath), { recursive: true });
    }
  }
}
