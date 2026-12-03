import crypto from "node:crypto";
import WebSocket from "ws";

const DEFAULT_WS_URL = "wss://openws.work.weixin.qq.com";
const BOT_ENTRY_HINT = "我收到了你的消息。你登录成功，你可以先发送：工时、新建任务。";
const DEFAULT_SEND_ACK_TIMEOUT_MS = 12000;

export function loadWecomAibotConfigFromEnv(env = process.env) {
  const hasExplicitEnabled = Object.prototype.hasOwnProperty.call(env, "WECOM_AIBOT_ENABLED");
  const enabled = hasExplicitEnabled
    ? String(env.WECOM_AIBOT_ENABLED).trim() === "1"
    : Boolean(env.WECOM_AIBOT_BOT_ID && env.WECOM_AIBOT_SECRET);

  return {
    enabled,
    botId: env.WECOM_AIBOT_BOT_ID || "",
    secret: env.WECOM_AIBOT_SECRET || "",
    wsUrl: env.WECOM_AIBOT_WS_URL || env.WECOM_AIBOT_YS_URL || DEFAULT_WS_URL,
    heartbeatIntervalMs: Number(env.WECOM_AIBOT_HEARTBEAT_MS || 30000),
    reconnectDelayMs: Number(env.WECOM_AIBOT_RECONNECT_DELAY_MS || 5000),
    maxReconnectAttempts: Number(env.WECOM_AIBOT_MAX_RECONNECT_ATTEMPTS || 3),
    sendAckTimeoutMs: Number(env.WECOM_AIBOT_SEND_ACK_TIMEOUT_MS || DEFAULT_SEND_ACK_TIMEOUT_MS),
    allowFrom: splitCsv(env.WECOM_AIBOT_ALLOW_FROM || ""),
    welcomeMessage:
      env.WECOM_AIBOT_WELCOME_MESSAGE ||
      "你好，我是云效助手。\n可发送：工时、新建任务。",
  };
}

export function createWecomAibotClient(config, handlers = {}) {
  return new WecomAibotClient(config, handlers);
}

class WecomAibotClient {
  constructor(config, handlers) {
    this.config = config;
    this.handlers = handlers;
    this.socket = null;
    this.heartbeatTimer = null;
    this.reconnectTimer = null;
    this.isStopping = false;
    this.isAuthenticated = false;
    this.reconnectAttempts = 0;
    this.pendingRequests = new Map();
  }

  start() {
    if (!this.config.enabled) {
      return;
    }

    ensureValue(this.config.botId, "WECOM_AIBOT_BOT_ID");
    ensureValue(this.config.secret, "WECOM_AIBOT_SECRET");
    this.connect();
  }

  stop() {
    this.isStopping = true;
    this.clearTimers();
    this.rejectAllPendingRequests("WeCom AI Bot client stopped.");
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // Ignore close failures.
      }
    }
  }

  connect() {
    this.clearReconnectTimer();
    this.isAuthenticated = false;

    console.log(`[INFO] WeCom AI Bot connecting to ${this.config.wsUrl}`);
    const socket = new WebSocket(this.config.wsUrl, {
      handshakeTimeout: 15000,
      perMessageDeflate: false,
    });
    this.socket = socket;

    socket.on("open", () => {
      console.log("[INFO] WeCom AI Bot socket opened");
      this.sendSubscribe();
      this.startHeartbeat();
    });

    socket.on("message", async (data) => {
      try {
        await this.handleSocketMessage(data);
      } catch (error) {
        console.error(`[ERROR] WeCom AI Bot message handling failed: ${error.message}`);
      }
    });

    socket.on("close", (code, reasonBuffer) => {
      const reason = Buffer.isBuffer(reasonBuffer)
        ? reasonBuffer.toString("utf8")
        : String(reasonBuffer || "");
      console.warn(`[WARN] WeCom AI Bot socket closed: code=${code} reason=${reason}`);
      this.isAuthenticated = false;
      this.clearHeartbeatTimer();
      this.rejectAllPendingRequests(`WeCom AI Bot socket closed: code=${code}`);
      if (!this.isStopping) {
        this.scheduleReconnect();
      }
    });

    socket.on("error", (error) => {
      console.error(`[ERROR] WeCom AI Bot socket error: ${error?.message || error}`);
    });
  }

  async handleSocketMessage(raw) {
    const text = typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8");
    const frame = safeParseJson(text);

    if (!frame || typeof frame !== "object") {
      console.warn(`[WARN] WeCom AI Bot received non-JSON frame: ${text}`);
      return;
    }

    const pendingReqId = extractFrameReqId(frame);
    if (pendingReqId && this.pendingRequests.has(pendingReqId)) {
      this.finishPendingRequest(pendingReqId, frame);
      return;
    }

    if ("errcode" in frame && frame.errcode === 0 && !frame.cmd) {
      const pendingSend = this.findPendingRequestByCmd("aibot_send_msg");
      if (pendingSend) {
        this.finishPendingRequest(pendingSend.reqId, frame);
        return;
      }
      const wasAuthenticated = this.isAuthenticated;
      this.isAuthenticated = true;
      this.reconnectAttempts = 0;
      if (!wasAuthenticated) {
        console.log("[INFO] WeCom AI Bot authenticated");
      }
      return;
    }

    if (frame.cmd === "pong") {
      return;
    }

    if (frame.cmd === "aibot_msg_callback") {
      console.log(`[INFO] WeCom AI Bot received message callback: ${safeJson(frame.body)}`);
      await this.handleIncomingMessage(frame);
      return;
    }

    if (frame.cmd === "aibot_event_callback") {
      console.log(`[INFO] WeCom AI Bot received event callback: ${safeJson(frame.body)}`);
      await this.handleIncomingEvent(frame);
      return;
    }

    if ("errcode" in frame && frame.errcode !== 0) {
      const pendingSend = this.findPendingRequestByCmd("aibot_send_msg");
      if (pendingSend) {
        this.finishPendingRequest(pendingSend.reqId, frame);
        return;
      }
      console.warn(
        `[WARN] WeCom AI Bot returned errcode=${frame.errcode} errmsg=${frame.errmsg || ""}`,
      );
      return;
    }

    console.log(`[INFO] WeCom AI Bot received frame: ${safeJson(frame)}`);
  }

  async handleIncomingEvent(frame) {
    const eventType =
      frame?.body?.event?.type ||
      frame?.body?.event?.event_type ||
      frame?.body?.event?.eventtype ||
      "";
    console.log(`[INFO] WeCom AI Bot event type: ${eventType || "unknown"}`);

    if (typeof this.handlers.onEvent === "function") {
      await this.handlers.onEvent(frame, this.createHelperApi());
    }

    if (eventType === "enter_chat") {
      await this.replyWelcome(frame, this.config.welcomeMessage);
    }
  }

  async handleIncomingMessage(frame) {
    const body = frame?.body || {};
    const text = String(body?.text?.content || "").trim();
    const fromUserId = String(
      body?.from?.userid ||
        body?.from?.user_id ||
        body?.from_userid ||
        body?.sender?.userid ||
        body?.sender?.user_id ||
        "",
    ).trim();

    console.log(
      `[INFO] WeCom AI Bot incoming text="${text}" fromUserId="${fromUserId}" bodyKeys=${Object.keys(body).join(",")}`,
    );

    if (!this.isAllowedUser(fromUserId)) {
      await this.replyText(frame, "当前机器人仅开放给指定成员测试。");
      return;
    }

    if (!text) {
      await this.replyText(frame, BOT_ENTRY_HINT);
      return;
    }

    if (typeof this.handlers.onTextMessage === "function") {
      const handled = await this.handlers.onTextMessage(frame, this.createHelperApi());
      if (handled) {
        return;
      }
    }

    await this.handleBuiltinCommand(frame, text);
  }

  async handleBuiltinCommand(frame, text) {
    const normalized = normalizeCommand(text);

    if (matchesCommand(normalized, ["帮助", "help", "菜单", "开始", "首页", "功能", "1"])) {
      await this.replyText(frame, BOT_ENTRY_HINT);
      return;
    }

    if (matchesCommand(normalized, ["新建任务", "建任务", "创建任务", "新任务"])) {
      await this.replyText(
        frame,
        [
          "新建任务入口：",
          "请打开页面填写项目、迭代、需求、参与者、标题和计划时间。",
        ].join("\n"),
      );
      return;
    }

    if (matchesCommand(normalized, ["参与者", "成员", "加参与者", "选人"])) {
      await this.replyText(frame, "参与者已放到新建任务页面里处理。请发送：新建任务。");
      return;
    }

    if (matchesCommand(normalized, ["工时", "填工时", "报工", "记工时"])) {
      await this.replyText(
        frame,
        [
          "工时入口：",
          "- 现在发“工时”会显示当前工时模板和今日任务",
          "- 你回复任务编号，例如：1,3,4",
          "- 机器人按当前模板总工时自动分配",
          "- 你确认后再提交",
        ].join("\n"),
      );
      return;
    }

    if (matchesCommand(normalized, ["快捷", "快捷方式", "快速开始"])) {
      await this.replyText(frame, BOT_ENTRY_HINT);
      return;
    }

    if (matchesCommand(normalized, ["状态", "能力", "功能状态"])) {
      await this.replyText(
        frame,
        [
          "当前已打通：",
          "- 单聊机器人收发消息",
          "- 工时选择、预览和确认",
          "- 新建任务页面入口",
        ].join("\n"),
      );
      return;
    }

    await this.replyText(frame, BOT_ENTRY_HINT);
  }

  async replyText(frame, content) {
    return this.respondToFrame(frame, {
      msgtype: "markdown",
      markdown: {
        content,
      },
    });
  }

  async replyWelcome(frame, content) {
    return this.respondToFrame(frame, {
      msgtype: "text",
      text: {
        content,
      },
    });
  }

  async sendText(chatId, content) {
    ensureValue(chatId, "chatId");
    return this.sendFrameAndWait({
      cmd: "aibot_send_msg",
      headers: {
        req_id: generateReqId("send"),
      },
      body: {
        chatid: chatId,
        msgtype: "text",
        text: {
          content,
        },
      },
    });
  }

  async sendMarkdown(chatId, content) {
    ensureValue(chatId, "chatId");
    return this.sendFrameAndWait({
      cmd: "aibot_send_msg",
      headers: {
        req_id: generateReqId("send"),
      },
      body: {
        chatid: chatId,
        msgtype: "markdown",
        markdown: {
          content,
        },
      },
    });
  }

  sendSubscribe() {
    this.sendFrame({
      cmd: "aibot_subscribe",
      headers: {
        req_id: generateReqId("subscribe"),
      },
      body: {
        bot_id: this.config.botId,
        secret: this.config.secret,
      },
    });
  }

  sendPing() {
    this.sendFrame({
      cmd: "ping",
      headers: {
        req_id: generateReqId("ping"),
      },
    });
  }

  sendFrame(frame) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error("WeCom AI Bot socket is not open.");
    }

    if (frame.cmd !== "ping") {
      console.log(`[INFO] WeCom AI Bot sending frame: ${frame.cmd}`);
    }
    this.socket.send(JSON.stringify(frame));
  }

  sendFrameAndWait(frame, timeoutMs = this.config.sendAckTimeoutMs || DEFAULT_SEND_ACK_TIMEOUT_MS) {
    const reqId = extractFrameReqId(frame) || generateReqId("send");
    frame.headers = {
      ...(frame.headers || {}),
      req_id: reqId,
    };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(reqId);
        reject(new Error(`WeCom AI Bot command ${frame.cmd} ack timeout after ${timeoutMs}ms.`));
      }, timeoutMs);

      this.pendingRequests.set(reqId, {
        reqId,
        cmd: frame.cmd,
        createdAt: Date.now(),
        resolve,
        reject,
        timer,
      });

      try {
        this.sendFrame(frame);
      } catch (error) {
        clearTimeout(timer);
        this.pendingRequests.delete(reqId);
        reject(error);
      }
    });
  }

  finishPendingRequest(reqId, frame) {
    const pending = this.pendingRequests.get(reqId);
    if (!pending) {
      return;
    }

    clearTimeout(pending.timer);
    this.pendingRequests.delete(reqId);

    if ("errcode" in frame && frame.errcode !== 0) {
      pending.reject(new Error(formatWecomAibotFrameError(frame, pending.cmd)));
      return;
    }

    pending.resolve(frame);
  }

  findPendingRequestByCmd(cmd) {
    for (const pending of this.pendingRequests.values()) {
      if (pending.cmd === cmd) {
        return pending;
      }
    }
    return null;
  }

  rejectAllPendingRequests(message) {
    for (const [reqId, pending] of this.pendingRequests.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
      this.pendingRequests.delete(reqId);
    }
  }

  async respondToFrame(frame, payload) {
    const responseUrl = String(frame?.body?.response_url || "").trim();
    if (responseUrl) {
      const responsePayload = {
        ...(frame?.body?.msgid ? { msgid: frame.body.msgid } : {}),
        ...(frame?.body?.chatid ? { chatid: frame.body.chatid } : {}),
        ...payload,
      };
      console.log("[INFO] WeCom AI Bot replying via response_url");
      console.log(`[INFO] WeCom AI Bot response_url payload: ${safeJson(responsePayload)}`);
      return postJson(responseUrl, responsePayload);
    }

    const cmd =
      frame?.cmd === "aibot_event_callback" ? "aibot_respond_welcome_msg" : "aibot_respond_msg";
    return this.sendFrame({
      cmd,
      headers: {
        req_id: frame?.headers?.req_id || generateReqId("reply"),
      },
      body: payload,
    });
  }

  startHeartbeat() {
    this.clearHeartbeatTimer();
    this.heartbeatTimer = setInterval(() => {
      try {
        this.sendPing();
      } catch (error) {
        console.warn(`[WARN] WeCom AI Bot ping failed: ${error.message}`);
      }
    }, this.config.heartbeatIntervalMs);
  }

  scheduleReconnect() {
    this.clearReconnectTimer();
    this.reconnectAttempts += 1;

    if (this.reconnectAttempts > this.config.maxReconnectAttempts) {
      console.error(
        `[ERROR] WeCom AI Bot stopped reconnecting after ${this.config.maxReconnectAttempts} failed attempts.`,
      );
      return;
    }

    this.reconnectTimer = setTimeout(() => {
      if (!this.isStopping) {
        this.connect();
      }
    }, this.config.reconnectDelayMs);
  }

  clearTimers() {
    this.clearHeartbeatTimer();
    this.clearReconnectTimer();
  }

  clearHeartbeatTimer() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  isAllowedUser(userId) {
    if (!Array.isArray(this.config.allowFrom) || this.config.allowFrom.length === 0) {
      return true;
    }

    if (!userId) {
      return false;
    }

    return this.config.allowFrom.includes("*") || this.config.allowFrom.includes(userId);
  }

  createHelperApi() {
    return {
      replyText: (frame, content) => this.replyText(frame, content),
      replyWelcome: (frame, content) => this.replyWelcome(frame, content),
      sendText: (chatId, content) => this.sendText(chatId, content),
      sendMarkdown: (chatId, content) => this.sendMarkdown(chatId, content),
    };
  }
}

function ensureValue(value, name) {
  if (!value || !String(value).trim()) {
    throw new Error(`Missing required value: ${name}`);
  }
}

function splitCsv(value) {
  return String(value || "")
    .split(/[,\n|]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeCommand(text) {
  return String(text || "").trim().replace(/\s+/g, "").toLowerCase();
}

function matchesCommand(normalized, keywords) {
  return keywords.some((keyword) => normalizeCommand(keyword) === normalized);
}

function generateReqId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function extractFrameReqId(frame) {
  return String(
    frame?.headers?.req_id ||
      frame?.headers?.request_id ||
      frame?.header?.req_id ||
      frame?.req_id ||
      frame?.request_id ||
      "",
  ).trim();
}

function formatWecomAibotFrameError(frame, cmd = "command") {
  const reqId = extractFrameReqId(frame);
  return [
    `WeCom AI Bot ${cmd} failed`,
    `errcode=${frame?.errcode}`,
    `errmsg=${frame?.errmsg || ""}`,
    reqId ? `req_id=${reqId}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function safeParseJson(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function safeJson(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return "[unserializable]";
  }
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(body),
  });

  const text = await response.text();
  const data = safeParseJson(text);

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}: ${text}`);
  }

  if (data && typeof data === "object" && "errcode" in data && data.errcode !== 0) {
    throw new Error(`WeCom response_url failed: ${safeJson(data)}`);
  }

  console.log(`[INFO] WeCom AI Bot response_url success: ${text || "[empty]"}`);
  return data;
}
