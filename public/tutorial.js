const TUTORIALS = {
  pat: {
    title: "个人访问令牌教程",
    subtitle: "在云效个人设置里新建访问令牌，并复制到本地助手。",
    images: [
      {
        src: "/assets/tutorial-clean/pat-step-1-profile.svg",
        alt: "打开云效个人设置",
        caption: "打开云效工作台，点击右上角头像进入个人设置。",
      },
      {
        src: "/assets/tutorial-clean/pat-step-2-new-token.svg",
        alt: "进入个人访问令牌并新建令牌",
        caption: "在个人设置里选择“个人访问令牌”，再点击右上角“新建令牌”。",
      },
      {
        src: "/assets/tutorial-clean/pat-step-3-permissions.svg",
        alt: "设置令牌名称、过期时间和权限",
        caption: "令牌名称可填写“云效助手”，按需设置过期时间；将“组织管理”“项目协作”“效能洞察”三项权限设为“读写”，然后新建。",
      },
      {
        src: "/assets/tutorial-clean/pat-step-4-copy.svg",
        alt: "复制访问令牌",
        caption: "访问令牌只显示一次。创建后立即复制，回到云效助手粘贴并登录；不要把令牌发给其他人。",
      },
    ],
  },
  bot: {
    title: "企业微信机器人教程",
    subtitle: "创建企业微信智能机器人，复制 Bot ID 和 Secret。",
    images: [
      {
        src: "/assets/tutorial-clean/wecom-bot-step-1-workbench-clean.png",
        alt: "进入企业微信工作台",
        caption: "打开企业微信工作台，找到“智能机器人”。",
      },
      {
        src: "/assets/tutorial-clean/wecom-bot-step-2-create-clean.png",
        alt: "打开智能机器人创建入口",
        caption: "进入智能机器人页面后，点击“创建机器人”。",
      },
      {
        src: "/assets/tutorial-clean/wecom-bot-step-3-manual-create-clean.png",
        alt: "选择手动创建机器人",
        caption: "选择手动创建，机器人名称建议填写“云效助手”。",
      },
      {
        src: "/assets/tutorial-clean/wecom-bot-step-4-api-mode-clean.png",
        alt: "切换 API 模式创建",
        caption: "向下滑到更多设置，切换到 API 模式创建。",
      },
      {
        src: "/assets/tutorial-clean/wecom-bot-step-5-copy-secret-clean.png",
        alt: "复制 Bot ID 和 Secret",
        caption: "保存后复制 Bot ID 和 Secret，回到本地助手填写。",
      },
    ],
  },
};

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

const params = new URLSearchParams(window.location.search);
const guide = params.get("guide") || "pat";
const tutorial = TUTORIALS[guide] || TUTORIALS.pat;

document.title = `${tutorial.title} - 云效助手`;
document.getElementById("tutorialTitle").textContent = tutorial.title;
document.getElementById("tutorialSubtitle").textContent = tutorial.subtitle;
document.getElementById("tutorialSteps").innerHTML = tutorial.images
  .map((image, index) => `
    <article class="tutorial-card">
      <div class="tutorial-step-label">步骤 ${index + 1}</div>
      <p class="tutorial-caption">${escapeHtml(image.caption || image.alt)}</p>
      <img class="tutorial-image" src="${escapeHtml(image.src)}" alt="${escapeHtml(image.alt)}" loading="lazy" />
    </article>
  `)
  .join("");

document.getElementById("closeTutorialBtn")?.addEventListener("click", () => {
  window.close();
  window.setTimeout(() => {
    if (window.history.length > 1) {
      window.history.back();
      return;
    }
    window.location.href = "/";
  }, 120);
});
