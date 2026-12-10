(() => {
  "use strict";
  const root = document.getElementById("opb-fm-root");
  const cfg = window.OPBed || {};
  if (!root || !cfg.ajaxUrl || !cfg.nonce) return;

  const baseDir = cleanPath(cfg.basePath || "/blog-images");
  const siteMeta = { siteName: cfg.siteName || "我的博客", authorName: cfg.authorName || "" };
  const dirCache = new Map();
  const CACHE_TTL = 30000;
  const state = {
    path: baseDir,
    history: [],
    items: [],
    selected: new Set(),
    activeItem: null,
    view: localStorage.getItem("opb_fm_view") || "grid",
    search: "",
    sort: "name",
    busy: false
  };

  function cleanPath(p) {
    const segs = String(p || "").replace(/\\/g, "/").split("/").filter((s) => s && s !== "." && s !== "..");
    return "/" + segs.join("/");
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  function formatBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + "B";
    if (n < 1048576) return (n / 1024).toFixed(1) + "KB";
    return (n / 1048576).toFixed(2) + "MB";
  }

  function formatDate(s) {
    if (!s) return "-";
    const d = new Date(s);
    if (isNaN(d.getTime())) return String(s).slice(0, 16);
    const pad = (v) => String(v).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function notify(msg, kind = "ok", detail = "") {
    if (window.OPBToast) window.OPBToast.show(msg, kind, detail);
    if (statusEl) statusEl.textContent = msg;
  }

  const defaultCopyFmt = ["url", "markdown", "html"].includes(cfg.copyFormat) ? cfg.copyFormat : "url";
  const quickCopyLabel = defaultCopyFmt === "markdown" ? "复制MD" : (defaultCopyFmt === "html" ? "复制HTML" : "复制直链");
  function pickQuickCopy(fmts) {
    if (defaultCopyFmt === "markdown") return { text: fmts.md, label: "已复制Markdown代码" };
    if (defaultCopyFmt === "html") return { text: fmts.html, label: "已复制HTML代码" };
    return { text: fmts.url, label: "已复制直链" };
  }

  async function copyText(text, label = "已复制直链", btn = null) {
    if (!text) return;
    if (window.OPBToast) {
      await window.OPBToast.copy(text, label, btn);
      return;
    }
    try { await navigator.clipboard.writeText(text); } catch {}
    notify(label, "ok");
  }

  async function apiPost(action, fields = {}) {
    const fd = new URLSearchParams({ action, nonce: cfg.nonce });
    Object.entries(fields).forEach(([k, v]) => {
      if (v !== undefined && v !== null) fd.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    });
    const res = await fetch(cfg.ajaxUrl, { method: "POST", credentials: "same-origin", body: fd });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.data?.message || "操作失败");
    return data.data;
  }

  function readImageUrl(remotePath) {
    const q = new URLSearchParams({ action: "opb_read_image", nonce: cfg.nonce, path: remotePath });
    return `${cfg.ajaxUrl}?${q.toString()}`;
  }

  function buildFormats(item) {
    const alt = String(item.name || "image").replace(/\.[^.]+$/, "");
    return {
      url: item.url,
      md: `![${alt}](${item.url})`,
      html: `<img src="${item.url}" alt="${alt}">`,
      ubb: `[img]${item.url}[/img]`
    };
  }

  root.innerHTML = `
    <div class="opb-fm-bar">
      <div class="opb-fm-nav">
        <button type="button" class="opb-exp-iconbtn" id="opb-fm-back" title="后退" disabled>←</button>
        <button type="button" class="opb-exp-iconbtn" id="opb-fm-up" title="上级目录" disabled>↑</button>
        <button type="button" class="opb-exp-iconbtn" id="opb-fm-refresh" title="刷新">↻</button>
        <div class="opb-exp-addr" id="opb-fm-crumbs"></div>
      </div>
      <div class="opb-fm-tools">
        <input type="search" id="opb-fm-search" class="opb-fm-search" placeholder="搜索文件名">
        <select id="opb-fm-sort" class="opb-fm-sort" aria-label="排序">
          <option value="name">按名称</option>
          <option value="time">按时间</option>
          <option value="size">按大小</option>
        </select>
        <div class="opb-seg-group" title="切换视图">
          <button type="button" class="opb-seg-btn" data-fmview="grid">网格</button>
          <button type="button" class="opb-seg-btn" data-fmview="list">列表</button>
        </div>
        <button type="button" class="opb-btn" id="opb-fm-mkdir">新建目录</button>
        <label class="opb-btn opb-btn--primary opb-fm-upbtn">
          上传图片<input type="file" id="opb-fm-file" accept="image/*" multiple hidden>
        </label>
      </div>
    </div>
    <div class="opb-exp-mkdir-bar" id="opb-fm-mkdir-bar" hidden>
      <span>目录名：</span>
      <input type="text" id="opb-fm-mkdir-in" placeholder="中文自动转拼音">
      <button type="button" class="opb-btn opb-btn--primary" id="opb-fm-mkdir-ok">创建</button>
      <button type="button" class="opb-btn" id="opb-fm-mkdir-cancel">取消</button>
    </div>
    <div class="opb-fm-batch" id="opb-fm-batch" hidden>
      <label class="opb-fm-selall"><input type="checkbox" id="opb-fm-selall"> 全选</label>
      <span id="opb-fm-selcount">已选0项</span>
      <div class="opb-fm-batch-acts">
        <button type="button" class="opb-btn opb-btn--primary" id="opb-fm-burl">复制直链</button>
        <button type="button" class="opb-btn" id="opb-fm-bmd">复制Markdown</button>
        ${cfg.canDelete ? `<button type="button" class="opb-btn" id="opb-fm-bmove">移动</button>` : ""}
        <button type="button" class="opb-btn" id="opb-fm-bcopy">复制</button>
        ${cfg.canDelete ? `<button type="button" class="opb-btn opb-btn--danger" id="opb-fm-bdel">删除</button>` : ""}
        <button type="button" class="opb-btn" id="opb-fm-bclear">取消</button>
      </div>
    </div>
    <div class="opb-fm-workspace" id="opb-fm-workspace">
      <aside class="opb-fm-side">
        <div class="opb-exp-side-title">目录</div>
        <div class="opb-fm-tree" id="opb-fm-tree"></div>
        <div class="opb-fm-stats" id="opb-fm-stats"></div>
      </aside>
      <div class="opb-fm-content" id="opb-fm-content">
        <div class="opb-fm-drop-banner" id="opb-fm-drop-banner" hidden>松开即可上传到当前目录</div>
        <div class="opb-fm-stage" id="opb-fm-stage"></div>
      </div>
      <aside class="opb-fm-inspector" id="opb-fm-inspector" hidden></aside>
    </div>
    <div class="opb-fm-foot">
      <span id="opb-fm-status">加载中…</span>
      <span class="opb-fm-hint">直链偏好：${cfg.includeSign ? "保留?sign=签名" : "不带签名"} · 拖入图片或按Ctrl+V直接上传</span>
    </div>
  `;

  const $ = (id) => document.getElementById(id);
  const crumbsEl = $("opb-fm-crumbs");
  const stageEl = $("opb-fm-stage");
  const treeEl = $("opb-fm-tree");
  const statsEl = $("opb-fm-stats");
  const batchEl = $("opb-fm-batch");
  const selAllEl = $("opb-fm-selall");
  const selCountEl = $("opb-fm-selcount");
  const statusEl = $("opb-fm-status");
  const inspEl = $("opb-fm-inspector");
  const wsEl = $("opb-fm-workspace");

  window.addEventListener("opb:watermark-updated", (e) => {
    if (e.detail) cfg.watermark = e.detail;
  });

  function renderCrumbs() {
    const rel = state.path === baseDir ? "" : state.path.slice(baseDir.length).replace(/^\/+/, "");
    const segs = rel ? rel.split("/").filter(Boolean) : [];
    const parts = [{ label: "图床根目录", path: baseDir }];
    let acc = baseDir;
    for (const s of segs) {
      acc += "/" + s;
      parts.push({ label: s, path: acc });
    }
    crumbsEl.innerHTML = parts
      .map((p, i) => `<button type="button" class="opb-crumb" data-cpath="${escapeHtml(p.path)}">${escapeHtml(p.label)}</button>${i < parts.length - 1 ? '<span class="opb-crumb-sep">›</span>' : ""}`)
      .join("");
    crumbsEl.querySelectorAll(".opb-crumb").forEach((b) => {
      b.addEventListener("click", () => navigate(b.dataset.cpath));
    });
    $("opb-fm-up").disabled = state.path === baseDir;
    $("opb-fm-back").disabled = state.history.length === 0;
  }

  function renderTree(rootDirs) {
    treeEl.innerHTML = "";
    const list = [{ name: "图床根目录", path: baseDir, icon: "🏠" }].concat(
      rootDirs.map((d) => ({ name: d.name, path: d.path, icon: "📁" }))
    );
    for (const d of list) {
      const btn = document.createElement("button");
      btn.type = "button";
      const active = d.path === baseDir ? state.path === baseDir : (state.path === d.path || state.path.startsWith(d.path + "/"));
      btn.className = "opb-drive-item" + (active ? " is-active" : "");
      btn.dataset.tpath = d.path;
      btn.innerHTML = `<span class="opb-drive-ico">${d.icon}</span><span>${escapeHtml(d.name)}</span>`;
      btn.addEventListener("click", () => navigate(d.path));
      if (cfg.canDelete) {
        btn.addEventListener("dragover", (e) => {
          if (e.dataTransfer?.types?.includes("text/x-opb-names")) {
            e.preventDefault();
            btn.classList.add("is-drop-target");
          }
        });
        btn.addEventListener("dragleave", () => btn.classList.remove("is-drop-target"));
        btn.addEventListener("drop", async (e) => {
          btn.classList.remove("is-drop-target");
          const raw = e.dataTransfer?.getData("text/x-opb-names");
          if (!raw) return;
          e.preventDefault();
          await runMoveOrCopy("move", JSON.parse(raw), d.path);
        });
      }
      treeEl.appendChild(btn);
    }
  }

  function highlightTree() {
    treeEl.querySelectorAll(".opb-drive-item").forEach((btn) => {
      const tp = btn.dataset.tpath;
      const active = tp === baseDir ? state.path === baseDir : (state.path === tp || state.path.startsWith(tp + "/"));
      btn.classList.toggle("is-active", active);
    });
  }

  function filteredItems() {
    const q = state.search.trim().toLowerCase();
    const arr = state.items.filter((it) => !q || it.name.toLowerCase().includes(q));
    arr.sort((a, b) => {
      if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;
      if (state.sort === "size") return (b.size || 0) - (a.size || 0);
      if (state.sort === "time") return String(b.modified || "").localeCompare(String(a.modified || ""));
      return a.name.localeCompare(b.name);
    });
    return arr;
  }

  function syncBatchBar() {
    const count = state.selected.size;
    batchEl.hidden = count === 0;
    selCountEl.textContent = `已选${count}项`;
    const visible = filteredItems();
    selAllEl.checked = visible.length > 0 && visible.every((it) => state.selected.has(it.name));
  }

  function renderInspector(item) {
    state.activeItem = item || null;
    if (!item || item.is_dir) {
      inspEl.hidden = true;
      wsEl.classList.remove("has-inspector");
      inspEl.innerHTML = "";
      return;
    }
    const fmts = buildFormats(item);
    inspEl.hidden = false;
    wsEl.classList.add("has-inspector");
    inspEl.innerHTML = `
      <div class="opb-insp-head">
        <strong>图片详情</strong>
        <button type="button" class="opb-insp-close" id="opb-insp-close" aria-label="关闭详情">×</button>
      </div>
      <div class="opb-insp-preview" id="opb-insp-imgbox" title="点击查看大图">
        <img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.name)}">
      </div>
      <div class="opb-insp-meta">
        <div class="opb-insp-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
        <div class="opb-insp-kv">
          <span>大小：${formatBytes(item.size)}</span>
          <span id="opb-insp-dim">尺寸：读取中…</span>
          <span>修改：${escapeHtml(formatDate(item.modified))}</span>
        </div>
      </div>
      <div class="opb-insp-links">
        <div class="opb-insp-linkrow">
          <div class="opb-insp-linkhead"><span>图片直链</span><button type="button" class="opb-btn opb-btn--primary" data-icp="url">复制直链</button></div>
          <input type="text" readonly value="${escapeHtml(fmts.url)}">
        </div>
        <div class="opb-insp-linkrow">
          <div class="opb-insp-linkhead"><span>Markdown</span><button type="button" class="opb-btn" data-icp="md">复制</button></div>
          <input type="text" readonly value="${escapeHtml(fmts.md)}">
        </div>
        <div class="opb-insp-linkrow">
          <div class="opb-insp-linkhead"><span>HTML</span><button type="button" class="opb-btn" data-icp="html">复制</button></div>
          <input type="text" readonly value="${escapeHtml(fmts.html)}">
        </div>
      </div>
      <div class="opb-insp-acts">
        <button type="button" class="opb-btn opb-btn--primary" id="opb-insp-zoom">查看大图</button>
        <button type="button" class="opb-btn" id="opb-insp-edit">在线编辑</button>
        ${cfg.canDelete ? `<button type="button" class="opb-btn" id="opb-insp-rename">重命名</button>` : ""}
        ${cfg.canDelete ? `<button type="button" class="opb-btn" id="opb-insp-move">移动到…</button>` : ""}
        <a class="opb-btn" href="${escapeHtml(item.url)}" target="_blank" rel="noopener">新窗口打开</a>
        ${cfg.canDelete ? `<button type="button" class="opb-btn opb-btn--danger" id="opb-insp-del">删除图片</button>` : ""}
      </div>
    `;
    const previewImg = inspEl.querySelector(".opb-insp-preview img");
    const updateDim = () => {
      const dimEl = inspEl.querySelector("#opb-insp-dim");
      if (dimEl && previewImg.naturalWidth) dimEl.textContent = `尺寸：${previewImg.naturalWidth} × ${previewImg.naturalHeight}`;
    };
    if (previewImg.complete) updateDim();
    else previewImg.addEventListener("load", updateDim, { once: true });

    inspEl.querySelector("#opb-insp-close").addEventListener("click", () => {
      renderInspector(null);
      stageEl.querySelectorAll(".is-active-card").forEach((el) => el.classList.remove("is-active-card"));
    });
    inspEl.querySelector("#opb-insp-imgbox").addEventListener("click", () => openLightbox(item));
    inspEl.querySelector("#opb-insp-zoom").addEventListener("click", () => openLightbox(item));
    inspEl.querySelector("#opb-insp-edit").addEventListener("click", () => openRemoteEditor(item));
    inspEl.querySelector("#opb-insp-rename")?.addEventListener("click", () => runRename(item));
    inspEl.querySelector("#opb-insp-move")?.addEventListener("click", async () => {
      const dst = await openDirPicker(`移动「${item.name}」到…`, state.path);
      if (dst) await runMoveOrCopy("move", [item.name], dst);
    });
    inspEl.querySelector("#opb-insp-del")?.addEventListener("click", () => runDelete([item.name]));
    inspEl.querySelectorAll("[data-icp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.icp;
        const labels = { url: "已复制直链", md: "已复制Markdown代码", html: "已复制HTML代码", ubb: "已复制BBCode代码" };
        copyText(fmts[k], labels[k] || "已复制", btn);
      });
    });
    inspEl.querySelectorAll(".opb-insp-linkrow input").forEach((inp) => {
      inp.addEventListener("click", () => inp.select());
    });
  }

  function openLightbox(item) {
    const imgs = filteredItems().filter((it) => !it.is_dir);
    let idx = Math.max(0, imgs.findIndex((it) => it.path === item.path));
    const modal = document.createElement("div");
    modal.className = "opb-modal-backdrop";
    document.body.appendChild(modal);

    const draw = () => {
      const cur = imgs[idx] || item;
      const fmts = buildFormats(cur);
      modal.innerHTML = `
        <div class="opb-modal opb-lb-modal" role="dialog" aria-modal="true" aria-label="图片预览">
          <div class="opb-modal-head">
            <strong>${escapeHtml(cur.name)}</strong>
            <span class="opb-ie-dim">${idx + 1}/${imgs.length} · ${formatBytes(cur.size)} · ${escapeHtml(formatDate(cur.modified))}</span>
            <button type="button" class="opb-close" aria-label="关闭">×</button>
          </div>
          <div class="opb-lb-body">
            <div class="opb-lb-imgwrap">
              ${imgs.length > 1 ? `<button type="button" class="opb-lb-nav opb-lb-prev" aria-label="上一张">‹</button>` : ""}
              <img src="${escapeHtml(cur.url)}" alt="${escapeHtml(cur.name)}">
              ${imgs.length > 1 ? `<button type="button" class="opb-lb-nav opb-lb-next" aria-label="下一张">›</button>` : ""}
            </div>
            <div class="opb-lb-meta">
              <div class="opb-lb-urlrow"><span>图片直链</span><code>${escapeHtml(fmts.url)}</code><button type="button" class="opb-btn opb-btn--primary" data-cp="url">复制直链</button></div>
              <div class="opb-lb-urlrow"><span>Markdown</span><code>${escapeHtml(fmts.md)}</code><button type="button" class="opb-btn" data-cp="md">复制</button></div>
              <div class="opb-lb-urlrow"><span>HTML</span><code>${escapeHtml(fmts.html)}</code><button type="button" class="opb-btn" data-cp="html">复制</button></div>
            </div>
          </div>
          <div class="opb-modal-foot">
            <a class="opb-btn" href="${escapeHtml(cur.url)}" target="_blank" rel="noopener">新窗口打开</a>
            <div class="opb-foot-actions">
              <button type="button" class="opb-btn opb-btn--primary" id="opb-lb-edit">编辑图片</button>
              <button type="button" class="opb-btn" id="opb-lb-close">关闭</button>
            </div>
          </div>
        </div>
      `;
      modal.querySelector(".opb-close").addEventListener("click", close);
      modal.querySelector("#opb-lb-close").addEventListener("click", close);
      modal.querySelector(".opb-lb-prev")?.addEventListener("click", () => { idx = (idx - 1 + imgs.length) % imgs.length; draw(); });
      modal.querySelector(".opb-lb-next")?.addEventListener("click", () => { idx = (idx + 1) % imgs.length; draw(); });
      modal.querySelectorAll("[data-cp]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const k = btn.dataset.cp;
          const labels = { url: "已复制直链", md: "已复制Markdown代码", html: "已复制HTML代码" };
          copyText(fmts[k], labels[k] || "已复制", btn);
        });
      });
      modal.querySelector("#opb-lb-edit").addEventListener("click", () => { close(); openRemoteEditor(cur); });
    };

    const onKey = (e) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft" && imgs.length > 1) { idx = (idx - 1 + imgs.length) % imgs.length; draw(); }
      else if (e.key === "ArrowRight" && imgs.length > 1) { idx = (idx + 1) % imgs.length; draw(); }
    };
    const close = () => { document.removeEventListener("keydown", onKey); modal.remove(); };
    modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
    document.addEventListener("keydown", onKey);
    draw();
  }

  function openDirPicker(title, initialPath) {
    return new Promise((resolve) => {
      let cur = cleanPath(initialPath || baseDir);
      let chosen = cur;
      const modal = document.createElement("div");
      modal.className = "opb-modal-backdrop";
      modal.innerHTML = `
        <div class="opb-modal opb-modal--explorer" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
          <div class="opb-modal-head">
            <strong>${escapeHtml(title)}</strong>
            <button type="button" class="opb-close" aria-label="关闭">×</button>
          </div>
          <div class="opb-modal-body">
            <div class="opb-exp-toolbar" style="border:1px solid #cbd5e1;border-radius:8px 8px 0 0">
              <button type="button" class="opb-exp-iconbtn" data-mp-up title="返回上级">↑</button>
              <div class="opb-exp-addr" data-mp-path></div>
            </div>
            <div class="opb-mp-list" data-mp-list></div>
          </div>
          <div class="opb-modal-foot">
            <span class="opb-status" data-mp-chosen>目标目录：${escapeHtml(chosen)}</span>
            <div class="opb-foot-actions">
              <button type="button" class="opb-btn" data-mp-cancel>取消</button>
              <button type="button" class="opb-btn opb-btn--primary" data-mp-ok>确认</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      const listEl = modal.querySelector("[data-mp-list]");
      const pathEl = modal.querySelector("[data-mp-path]");
      const chosenEl = modal.querySelector("[data-mp-chosen]");
      const upBtn = modal.querySelector("[data-mp-up]");

      const finish = (v) => { modal.remove(); resolve(v); };
      modal.querySelector(".opb-close").addEventListener("click", () => finish(null));
      modal.querySelector("[data-mp-cancel]").addEventListener("click", () => finish(null));
      modal.addEventListener("click", (e) => { if (e.target === modal) finish(null); });
      modal.querySelector("[data-mp-ok]").addEventListener("click", () => finish(chosen));

      async function loadDirs(p) {
        cur = cleanPath(p);
        chosen = cur;
        pathEl.textContent = cur;
        chosenEl.textContent = `目标目录：${chosen}`;
        upBtn.disabled = cur === baseDir;
        listEl.innerHTML = '<div class="opb-dir-empty">正在读取目录…</div>';
        try {
          const data = await apiPost("opb_list", { path: cur, dirs_only: 1, refresh: 1 });
          const dirs = (data.items || []).filter((it) => it.is_dir);
          if (!dirs.length) {
            listEl.innerHTML = '<div class="opb-dir-empty">此目录下无子文件夹，可直接点击“确认”使用当前目录。</div>';
            return;
          }
          listEl.innerHTML = "";
          for (const d of dirs) {
            const row = document.createElement("div");
            row.className = "opb-mp-row";
            row.innerHTML = `<span>📁 ${escapeHtml(d.name)}</span><div class="opb-exp-acts"><button type="button" class="opb-btn" data-a="open">进入</button><button type="button" class="opb-btn opb-btn--primary" data-a="pick">选中</button></div>`;
            row.addEventListener("dblclick", () => loadDirs(d.path));
            row.querySelector('[data-a="open"]').addEventListener("click", () => loadDirs(d.path));
            row.querySelector('[data-a="pick"]').addEventListener("click", () => {
              listEl.querySelectorAll(".opb-mp-row").forEach((r) => r.classList.remove("is-selected"));
              row.classList.add("is-selected");
              chosen = d.path;
              chosenEl.textContent = `目标目录：${chosen}`;
            });
            listEl.appendChild(row);
          }
        } catch (err) {
          listEl.innerHTML = `<div class="opb-dir-empty is-err">${escapeHtml(err.message)}</div>`;
        }
      }
      upBtn.addEventListener("click", () => {
        if (cur === baseDir) return;
        const parent = cur.slice(0, cur.lastIndexOf("/")) || baseDir;
        loadDirs(parent.startsWith(baseDir) ? parent : baseDir);
      });
      loadDirs(cur);
    });
  }

  async function openRemoteEditor(item) {
    if (!window.OPBImageEditor) {
      notify("图片编辑器模块未加载", "err");
      return;
    }
    const edited = await window.OPBImageEditor.open({
      src: readImageUrl(item.path),
      name: item.name,
      mode: "remote",
      canOverwrite: !!cfg.canDelete,
      defaultFormat: cfg.outputFormat || "webp",
      defaultQuality: cfg.quality || 82
    });
    if (!edited) return;
    try {
      notify("正在上传编辑后的图片…", "info");
      const fd = new FormData();
      fd.append("action", "opb_upload");
      fd.append("nonce", cfg.nonce);
      fd.append("file", edited.blob, edited.name);
      fd.append("target_dir", state.path);
      if (edited.overwrite) fd.append("overwrite_name", item.name);
      const res = await fetch(cfg.ajaxUrl, { method: "POST", credentials: "same-origin", body: fd });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.data?.message || "保存失败");
      notify(edited.overwrite ? `已覆盖保存：${data.data.filename}` : `已另存为：${data.data.filename}`, "ok", data.data.url || "");
      await load(state.path, true);
    } catch (err) {
      notify(err.message || "保存失败", "err");
    }
  }

  async function runMoveOrCopy(op, names, dstDir) {
    if (!names.length || !dstDir) return;
    try {
      notify(op === "move" ? "正在移动文件…" : "正在复制文件…", "info");
      await apiPost(op === "move" ? "opb_move" : "opb_copy", { src_dir: state.path, dst_dir: dstDir, names });
      dirCache.delete(dstDir);
      state.selected.clear();
      renderInspector(null);
      notify(`${op === "move" ? "已移动" : "已复制"}${names.length}项到${dstDir}`, "ok");
      await load(state.path, true);
    } catch (err) {
      notify(err.message || "操作失败", "err");
    }
  }

  async function runRename(item) {
    const next = window.prompt(`重命名「${item.name}」（中文将自动转为拼音）：`, item.name.replace(/\.[^.]+$/, ""));
    if (!next || !next.trim()) return;
    try {
      const res = await apiPost("opb_rename", { path: item.path, is_dir: item.is_dir ? 1 : 0, new_name: next.trim() });
      notify(`已重命名为：${res.name}`, "ok");
      renderInspector(null);
      await load(state.path, true);
    } catch (err) {
      notify(err.message || "重命名失败", "err");
    }
  }

  async function runDelete(names) {
    if (!names.length) return;
    if (!window.confirm(`确认删除选中的${names.length}个项目？此操作不可撤销。`)) return;
    try {
      await apiPost("opb_batch_delete", { dir: state.path, names });
      names.forEach((n) => state.selected.delete(n));
      if (state.activeItem && names.includes(state.activeItem.name)) renderInspector(null);
      notify(`已删除${names.length}项`, "ok");
      await load(state.path, true);
    } catch (err) {
      notify(err.message || "删除失败", "err");
    }
  }

  async function uploadFiles(files) {
    const all = Array.from(files || []);
    const imgs = all.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) {
      if (all.length) notify("仅支持上传图片文件", "err");
      return;
    }
    if (imgs.length < all.length) {
      notify(`已跳过${all.length - imgs.length}个非图片文件`, "info");
    }
    notify(`正在处理并上传${imgs.length}张图片…`, "info");
    let ok = 0;
    let lastUrl = "";
    let savedBytes = 0;
    const failMsgs = [];
    const maxMb = Math.max(0.5, Number(cfg.maxSizeMb) || 10);
    const maxBytes = Math.round(maxMb * 1048576);
    const wmCfg = cfg.watermark && cfg.watermark.enabled ? cfg.watermark : null;
    for (let i = 0; i < imgs.length; i++) {
      const file = imgs[i];
      let outBlob = file;
      let outName = file.name;
      if (window.OPBWatermark) {
        try {
          const proc = await window.OPBWatermark.processImage(file, {
            compress: cfg.compressEnabled !== false,
            format: cfg.outputFormat || "webp",
            quality: cfg.quality || 82,
            maxWidth: cfg.maxWidth || 1920,
            preserveGifSvg: cfg.preserveGifSvg !== false
          }, wmCfg, siteMeta);
          outBlob = proc.blob;
          outName = proc.name;
          if (file.size > outBlob.size) savedBytes += file.size - outBlob.size;
        } catch {
          outBlob = file;
          outName = file.name;
        }
      }
      if (outBlob.size > maxBytes) {
        failMsgs.push(`${file.name}（${formatBytes(outBlob.size)}）超过${maxMb}MB上限，请前往「图床设置」调大单文件上限`);
        continue;
      }
      const fd = new FormData();
      fd.append("action", "opb_upload");
      fd.append("nonce", cfg.nonce);
      fd.append("file", outBlob, outName);
      fd.append("target_dir", state.path);
      try {
        const res = await fetch(cfg.ajaxUrl, { method: "POST", credentials: "same-origin", body: fd });
        let data = null;
        try {
          data = await res.json();
        } catch {
          throw new Error(res.status === 413 ? `文件体积超过服务器限制（HTTP 413），请开启压缩或调大服务器上传限制` : `服务器返回异常（HTTP ${res.status}）`);
        }
        if (res.ok && data && data.success) {
          ok++;
          lastUrl = data.data.url || "";
        } else {
          failMsgs.push(`${file.name}：${data?.data?.message || "上传失败"}`);
        }
      } catch (err) {
        failMsgs.push(`${file.name}：${err.message || "网络异常，上传失败"}`);
      }
      statusEl.textContent = `正在上传 (${i + 1}/${imgs.length})…`;
    }
    const saveNote = savedBytes > 2048 ? ` · 节省${formatBytes(savedBytes)}` : "";
    if (ok === 1 && !failMsgs.length && lastUrl) {
      await copyText(lastUrl, `上传完成，已复制链接${saveNote}`);
    } else if (ok > 0 && !failMsgs.length) {
      notify(`已上传${ok}张图片${saveNote}`, "ok");
    } else if (ok > 0 && failMsgs.length) {
      notify(`成功${ok}张，失败${failMsgs.length}张`, "err", failMsgs[0]);
    } else {
      notify("上传失败", "err", failMsgs[0] || "请检查OpenList连接状态与文件大小限制");
    }
    if (ok > 0) await load(state.path, true);
  }

  function renderStage() {
    const items = filteredItems();
    root.querySelectorAll("[data-fmview]").forEach((b) => b.classList.toggle("is-active", b.dataset.fmview === state.view));
    syncBatchBar();

    const dirCount = items.filter((i) => i.is_dir).length;
    const imgItems = items.filter((i) => !i.is_dir);
    const totalSize = imgItems.reduce((s, it) => s + (Number(it.size) || 0), 0);
    statusEl.textContent = `${state.path} · ${dirCount}个目录 · ${imgItems.length}张图片 · ${formatBytes(totalSize)}`;
    if (statsEl) {
      statsEl.innerHTML = `<div><strong>${imgItems.length}</strong><span>图片</span></div><div><strong>${formatBytes(totalSize)}</strong><span>总大小</span></div>`;
    }

    stageEl.className = `opb-fm-stage is-${state.view} is-den-md`;
    stageEl.innerHTML = "";
    if (!items.length) {
      stageEl.innerHTML = `
        <div class="opb-fm-empty">
          <div class="opb-fm-empty-ico">📂</div>
          <strong>${state.search ? "没有找到匹配文件" : "目录为空"}</strong>
          <p>${state.search ? "换个关键词试试" : "拖入图片、按 Ctrl+V 粘贴，或点右上角上传"}</p>
        </div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    for (const item of items) {
      const checked = state.selected.has(item.name);
      const isActive = state.activeItem && state.activeItem.path === item.path;
      const el = document.createElement("div");
      if (state.view === "grid") {
        el.className = "opb-fm-card" + (checked ? " is-selected" : "") + (isActive ? " is-active-card" : "") + (item.is_dir ? " is-dir" : "");
      } else {
        el.className = "opb-fm-row" + (checked ? " is-selected" : "") + (isActive ? " is-active-card" : "");
      }
      el.draggable = !!cfg.canDelete;

      const fmts = item.is_dir ? null : buildFormats(item);
      const thumbHtml = item.is_dir
        ? '<span class="opb-tile-dir">📁</span>'
        : `<img src="${escapeHtml(item.thumb || item.url)}" alt="${escapeHtml(item.name)}" loading="lazy" decoding="async">`;

      if (state.view === "grid") {
        el.innerHTML = `
          <label class="opb-fm-chkwrap" title="多选"><input type="checkbox" class="opb-fm-chk" ${checked ? "checked" : ""}></label>
          <div class="opb-fm-thumb">
            ${thumbHtml}
            ${item.is_dir ? "" : `
              <div class="opb-card-overlay">
                <button type="button" class="opb-ov-btn is-pri" data-a="quick">${quickCopyLabel}</button>
                <button type="button" class="opb-ov-btn" data-a="edit">编辑</button>
              </div>`}
          </div>
          <div class="opb-fm-body">
            <div class="opb-tile-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
            <div class="opb-fm-sub">${item.is_dir ? "文件夹" : formatBytes(item.size)}</div>
            ${item.is_dir ? `
              <div class="opb-fm-acts">
                <button type="button" class="opb-btn opb-btn--primary" data-a="open">打开</button>
                ${cfg.canDelete ? `<button type="button" class="opb-btn" data-a="rename">重命名</button>` : ""}
                ${cfg.canDelete ? `<button type="button" class="opb-btn opb-btn--danger" data-a="del">删</button>` : ""}
              </div>` : ""}
          </div>
        `;
      } else {
        el.innerHTML = `
          <input type="checkbox" class="opb-fm-chk" ${checked ? "checked" : ""}>
          <div class="opb-fm-rthumb">${thumbHtml}</div>
          <div class="opb-fm-rname" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
          <div class="opb-fm-rmeta">${item.is_dir ? "文件夹" : formatBytes(item.size)}</div>
          <div class="opb-fm-rmeta">${escapeHtml(formatDate(item.modified))}</div>
          <div class="opb-fm-racts">
            ${item.is_dir
              ? `<button type="button" class="opb-btn opb-btn--primary" data-a="open">打开</button>`
              : `<button type="button" class="opb-btn opb-btn--primary" data-a="url">复制直链</button>
                 <button type="button" class="opb-btn" data-a="md">MD</button>
                 <button type="button" class="opb-btn" data-a="edit">编辑</button>`}
            ${cfg.canDelete ? `<button type="button" class="opb-btn" data-a="rename">重命名</button>` : ""}
            ${cfg.canDelete ? `<button type="button" class="opb-btn" data-a="move">移动</button>` : ""}
            ${cfg.canDelete ? `<button type="button" class="opb-btn opb-btn--danger" data-a="del">删除</button>` : ""}
          </div>
        `;
      }

      el.querySelector(".opb-fm-chk").addEventListener("change", (e) => {
        e.stopPropagation();
        if (e.target.checked) state.selected.add(item.name);
        else state.selected.delete(item.name);
        el.classList.toggle("is-selected", e.target.checked);
        syncBatchBar();
      });

      const onActivate = (openFull) => {
        if (item.is_dir) {
          navigate(item.path);
          return;
        }
        if (openFull || window.innerWidth < 1120) {
          openLightbox(item);
        } else {
          stageEl.querySelectorAll(".is-active-card").forEach((c) => c.classList.remove("is-active-card"));
          el.classList.add("is-active-card");
          renderInspector(item);
        }
      };

      const thumbEl = el.querySelector(".opb-fm-thumb, .opb-fm-rthumb");
      thumbEl?.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        onActivate(false);
      });
      thumbEl?.addEventListener("dblclick", (e) => {
        if (e.target.closest("button")) return;
        onActivate(true);
      });
      el.querySelector(".opb-fm-rname, .opb-tile-name")?.addEventListener("click", () => onActivate(false));

      el.querySelectorAll("[data-a]").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
          e.stopPropagation();
          const a = btn.dataset.a;
          if (a === "open") navigate(item.path);
          else if (a === "quick") { const picked = pickQuickCopy(fmts); copyText(picked.text, picked.label, btn); }
          else if (a === "url") copyText(fmts.url, "已复制直链", btn);
          else if (a === "md") copyText(fmts.md, "已复制Markdown代码", btn);
          else if (a === "edit") openRemoteEditor(item);
          else if (a === "rename") runRename(item);
          else if (a === "move") {
            const dst = await openDirPicker(`移动「${item.name}」到…`, state.path);
            if (dst) await runMoveOrCopy("move", [item.name], dst);
          } else if (a === "del") runDelete([item.name]);
        });
      });

      if (cfg.canDelete) {
        el.addEventListener("dragstart", (e) => {
          const names = state.selected.has(item.name) ? Array.from(state.selected) : [item.name];
          e.dataTransfer.setData("text/x-opb-names", JSON.stringify(names));
          e.dataTransfer.effectAllowed = "move";
        });
        if (item.is_dir) {
          el.addEventListener("dragover", (e) => {
            if (e.dataTransfer?.types?.includes("text/x-opb-names")) {
              e.preventDefault();
              el.classList.add("is-drop-target");
            }
          });
          el.addEventListener("dragleave", () => el.classList.remove("is-drop-target"));
          el.addEventListener("drop", async (e) => {
            el.classList.remove("is-drop-target");
            const raw = e.dataTransfer?.getData("text/x-opb-names");
            if (!raw) return;
            e.preventDefault();
            const names = JSON.parse(raw).filter((n) => n !== item.name);
            if (names.length) await runMoveOrCopy("move", names, item.path);
          });
        }
      }

      frag.appendChild(el);
    }
    stageEl.appendChild(frag);
  }

  async function load(dir, forceRefresh = false) {
    state.path = cleanPath(dir || baseDir);
    if (!state.path.startsWith(baseDir)) state.path = baseDir;
    state.selected.clear();
    renderInspector(null);
    renderCrumbs();
    highlightTree();
    if (forceRefresh) dirCache.delete(state.path);
    const hit = !forceRefresh && dirCache.get(state.path);
    if (hit && Date.now() - hit.at < CACHE_TTL) {
      state.items = hit.items;
      if (state.path === baseDir) renderTree(state.items.filter((i) => i.is_dir));
      renderStage();
      return;
    }
    stageEl.className = "opb-fm-stage";
    stageEl.innerHTML = '<div class="opb-dir-empty">加载中…</div>';
    try {
      const data = await apiPost("opb_list", { path: state.path, page: 1, refresh: forceRefresh ? 1 : 0 });
      state.items = data.items || [];
      dirCache.set(state.path, { items: state.items, at: Date.now() });
      if (state.path === baseDir) renderTree(state.items.filter((i) => i.is_dir));
      renderStage();
    } catch (err) {
      stageEl.innerHTML = `<div class="opb-dir-empty is-err">${escapeHtml(err.message)}</div>`;
      notify(err.message || "加载目录失败", "err");
    }
  }

  function navigate(target) {
    const next = cleanPath(target);
    if (next === state.path) return;
    state.history.push(state.path);
    load(next);
  }

  $("opb-fm-back").addEventListener("click", () => {
    if (!state.history.length) return;
    load(state.history.pop());
  });
  $("opb-fm-up").addEventListener("click", () => {
    if (state.path === baseDir) return;
    const parent = state.path.slice(0, state.path.lastIndexOf("/")) || baseDir;
    navigate(parent.startsWith(baseDir) ? parent : baseDir);
  });
  $("opb-fm-refresh").addEventListener("click", () => load(state.path, true));
  let searchTimer = 0;
  $("opb-fm-search").addEventListener("input", (e) => {
    state.search = e.target.value || "";
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(renderStage, 120);
  });
  $("opb-fm-sort").addEventListener("change", (e) => {
    state.sort = e.target.value || "name";
    renderStage();
  });
  root.querySelectorAll("[data-fmview]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.view = btn.dataset.fmview;
      localStorage.setItem("opb_fm_view", state.view);
      renderStage();
    });
  });

  const mkBar = $("opb-fm-mkdir-bar");
  const mkIn = $("opb-fm-mkdir-in");
  $("opb-fm-mkdir").addEventListener("click", () => {
    mkBar.hidden = !mkBar.hidden;
    if (!mkBar.hidden) { mkIn.value = ""; mkIn.focus(); }
  });
  $("opb-fm-mkdir-cancel").addEventListener("click", () => { mkBar.hidden = true; });
  $("opb-fm-mkdir-ok").addEventListener("click", async () => {
    const name = mkIn.value.trim();
    if (!name) return;
    try {
      const res = await apiPost("opb_gallery_mkdir", { parent: state.path, name });
      mkBar.hidden = true;
      notify(`已创建目录：${res.name}`, "ok");
      await load(state.path, true);
    } catch (err) {
      notify(err.message || "创建目录失败", "err");
    }
  });
  mkIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("opb-fm-mkdir-ok").click(); } });

  $("opb-fm-file").addEventListener("change", (e) => {
    if (e.target.files?.length) uploadFiles(e.target.files);
    e.target.value = "";
  });

  const contentBox = $("opb-fm-content");
  const dropBanner = $("opb-fm-drop-banner");
  contentBox.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types?.includes("Files")) {
      e.preventDefault();
      contentBox.classList.add("is-drag");
      if (dropBanner) dropBanner.hidden = false;
    }
  });
  contentBox.addEventListener("dragleave", (e) => {
    if (!contentBox.contains(e.relatedTarget)) {
      contentBox.classList.remove("is-drag");
      if (dropBanner) dropBanner.hidden = true;
    }
  });
  contentBox.addEventListener("drop", (e) => {
    contentBox.classList.remove("is-drag");
    if (dropBanner) dropBanner.hidden = true;
    if (e.dataTransfer?.files?.length) {
      e.preventDefault();
      uploadFiles(e.dataTransfer.files);
    }
  });

  // Global Ctrl+V paste upload when gallery tab is visible
  document.addEventListener("paste", (e) => {
    const pane = root.closest("[data-app-pane]");
    if (pane && pane.hidden) return;
    if (document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
    const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith("image/"));
    if (files.length) {
      e.preventDefault();
      uploadFiles(files);
    }
  });

  selAllEl.addEventListener("change", () => {
    const visible = filteredItems();
    if (selAllEl.checked) visible.forEach((it) => state.selected.add(it.name));
    else state.selected.clear();
    renderStage();
  });
  $("opb-fm-bclear").addEventListener("click", () => { state.selected.clear(); renderStage(); });
  $("opb-fm-burl").addEventListener("click", (e) => {
    const urls = state.items.filter((it) => !it.is_dir && state.selected.has(it.name)).map((it) => it.url);
    if (!urls.length) { notify("所选项目中没有图片", "info"); return; }
    copyText(urls.join("\n"), `已复制${urls.length}条直链`, e.currentTarget);
  });
  $("opb-fm-bmd").addEventListener("click", (e) => {
    const mds = state.items.filter((it) => !it.is_dir && state.selected.has(it.name)).map((it) => buildFormats(it).md);
    if (!mds.length) { notify("所选项目中没有图片", "info"); return; }
    copyText(mds.join("\n"), `已复制${mds.length}条Markdown代码`, e.currentTarget);
  });
  $("opb-fm-bdel")?.addEventListener("click", () => runDelete(Array.from(state.selected)));
  $("opb-fm-bmove")?.addEventListener("click", async () => {
    const names = Array.from(state.selected);
    const dst = await openDirPicker(`移动已选${names.length}项到…`, state.path);
    if (dst) await runMoveOrCopy("move", names, dst);
  });
  $("opb-fm-bcopy").addEventListener("click", async () => {
    const names = Array.from(state.selected);
    const dst = await openDirPicker(`复制已选${names.length}项到…`, state.path);
    if (dst) await runMoveOrCopy("copy", names, dst);
  });

  load(baseDir);
})();
