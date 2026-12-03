export function loadWecomConfigFromEnv(env = process.env) {
  const webhookFromKey = env.WECOM_ROBOT_KEY
    ? `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=${env.WECOM_ROBOT_KEY}`
    : "";

  return {
    robotWebhook: env.WECOM_ROBOT_WEBHOOK || webhookFromKey,
    corpId: env.WECOM_CORP_ID || "",
    agentId: env.WECOM_AGENT_ID || "",
    secret: env.WECOM_SECRET || "",
    defaultToUser: env.WECOM_DEFAULT_TO_USER || "",
  };
}

export function createWecomClient(config) {
  return {
    async sendRobotText({ content, mentionedList, mentionedMobileList }) {
      ensureValue(config.robotWebhook, "robotWebhook");

      return requestJson({
        url: config.robotWebhook,
        method: "POST",
        body: {
          msgtype: "text",
          text: {
            content,
            mentioned_list: mentionedList || [],
            mentioned_mobile_list: mentionedMobileList || [],
          },
        },
      });
    },

    async sendRobotMarkdown({ content }) {
      ensureValue(config.robotWebhook, "robotWebhook");

      return requestJson({
        url: config.robotWebhook,
        method: "POST",
        body: {
          msgtype: "markdown",
          markdown: {
            content,
          },
        },
      });
    },

    async getAccessToken() {
      ensureValue(config.corpId, "corpId");
      ensureValue(config.secret, "secret");

      const url = new URL("https://qyapi.weixin.qq.com/cgi-bin/gettoken");
      url.searchParams.set("corpid", config.corpId);
      url.searchParams.set("corpsecret", config.secret);

      const response = await requestJson({
        url: url.toString(),
        method: "GET",
      });

      if (!response.access_token) {
        throw new Error(`企业微信获取 access_token 失败：${JSON.stringify(response)}`);
      }

      return response.access_token;
    },

    async sendAppTextMessage({ toUser, content }) {
      ensureValue(config.agentId, "agentId");
      ensureValue(toUser, "toUser");

      const accessToken = await this.getAccessToken();
      const url = new URL("https://qyapi.weixin.qq.com/cgi-bin/message/send");
      url.searchParams.set("access_token", accessToken);

      return requestJson({
        url: url.toString(),
        method: "POST",
        body: {
          touser: toUser,
          msgtype: "text",
          agentid: Number(config.agentId),
          text: {
            content,
          },
          safe: 0,
        },
      });
    },
  };
}

async function requestJson({ url, method, body }) {
  const response = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  const data = tryParseJson(text);

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}\n${formatError(data, text)}`);
  }

  if (data && typeof data === "object" && "errcode" in data && data.errcode !== 0) {
    throw new Error(`企业微信接口返回失败：${formatError(data, text)}`);
  }

  return data;
}

function ensureValue(value, name) {
  if (!value || !String(value).trim()) {
    throw new Error(`Missing required value: ${name}`);
  }
}

function tryParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function formatError(data, fallbackText) {
  if (typeof data === "string") {
    return data;
  }

  if (!data || typeof data !== "object") {
    return fallbackText;
  }

  return JSON.stringify(data, null, 2);
}
