(() => {
  "use strict";
  const root = document.querySelector(".opb-admin");
  if (!root || !window.OPBAdmin) return;

  const $ = (id) => document.getElementById(id);
  const noticeBox = $("opb-test-result");
  const wizardEl = $("opb-wizard");
  const form = $("opb-settings-form");
  const optionKey = root.dataset.opbKey || "opb_options";

  let initialTypes = [];
  try {
    initialTypes = JSON.parse(root.dataset.opbTypes || "[]");
  } catch {
    initialTypes = [];
  }
  if (!Array.isArray(initialTypes) || !initialTypes.length) {
    initialTypes = [
      { slug: "post", label: "文章", dir: "posts", has_taxonomy: true },
      { slug: "dtg_note", label: "说说", dir: "notes", has_taxonomy: false },
      { slug: "page", label: "页面", dir: "pages", has_taxonomy: false }
    ];
  }

  function showNotice(msg, kind = "") {
    if (noticeBox) {
      noticeBox.hidden = !msg;
      noticeBox.className = "opb-notice" + (kind ? " is-" + kind : "");
      noticeBox.textContent = msg;
    }
    if (msg && (kind === "ok" || kind === "err") && window.OPBToast) {
      window.OPBToast.show(msg, kind);
    }
  }

  // Unified App Tab Navigation + Sidebar Submenu Sync
  function switchAppTab(tab) {
    if (!tab) return;
    root.dataset.opbTab = tab;
    root.querySelectorAll("[data-app-tab]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.appTab === tab);
    });
    root.querySelectorAll("[data-app-pane]").forEach((p) => {
      p.hidden = p.dataset.appPane !== tab;
    });
    const slugMap = {
      gallery: "openlist-photo-bed",
      watermark: "openlist-photo-bed-watermark",
      settings: "openlist-photo-bed-settings"
    };
    const nextSlug = slugMap[tab] || "openlist-photo-bed";
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("page", nextSlug);
      u.searchParams.delete("tab");
      window.history.replaceState(null, "", u.toString());
    } catch {
    }
    const subItems = document.querySelectorAll("#toplevel_page_openlist-photo-bed .wp-submenu li");
    subItems.forEach((li) => {
      const a = li.querySelector("a");
      if (!a) return;
      const match = (a.getAttribute("href") || "").endsWith("page=" + nextSlug);
      li.classList.toggle("current", match);
      a.classList.toggle("current", match);
    });
    if (tab === "watermark") {
      window.dispatchEvent(new Event("opb:watermark-tab-shown"));
    }
  }
  root.querySelectorAll("[data-app-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchAppTab(btn.dataset.appTab));
  });
  root.querySelectorAll("[data-jump-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchAppTab(btn.dataset.jumpTab));
  });

  function cleanPath(p) {
    const segs = String(p || "").replace(/\\/g, "/").split("/").filter((s) => s && s !== "." && s !== "..");
    return "/" + segs.join("/");
  }

  function cleanSeg(s, fallback) {
    const c = String(s || "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
    return c || fallback;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  async function copyText(text, btn) {
    if (!text) return;
    if (window.OPBToast) {
      await window.OPBToast.copy(text, "已复制完整链接", btn);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    if (btn) {
      const old = btn.textContent;
      btn.textContent = "已复制";
      btn.classList.add("is-copied");
      setTimeout(() => {
        btn.textContent = old;
        btn.classList.remove("is-copied");
      }, 1200);
    }
  }

  async function apiPost(action, fields) {
    const body = new URLSearchParams({ action, nonce: window.OPBAdmin.nonce, ...fields });
    const res = await fetch(window.OPBAdmin.ajaxUrl, { method: "POST", credentials: "same-origin", body });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.data?.message || "请求失败");
    return data.data;
  }

  // Read live content-type directory list from Settings DOM (or initial discovered list)
  function getActiveTypes() {
    const listEl = $("opb-type-dirs-list");
    if (!listEl) return initialTypes;
    const rows = Array.from(listEl.querySelectorAll(".opb-cpt-item"));
    if (!rows.length) return initialTypes;
    return rows.map((row) => {
      const slug = row.dataset.cptSlug || "post";
      const label = row.dataset.cptLabel || slug;
      const input = row.querySelector(".opb-cpt-input");
      const fallback = input?.placeholder || slug;
      return {
        slug,
        label,
        dir: cleanSeg(input?.value || fallback, fallback),
        has_taxonomy: row.dataset.cptHastax === "1"
      };
    });
  }

  // Render the redesigned 2-zone Preview Card:
  // Top: 存储模式 (formula) + 完整链接 (base URL only, no example!)
  // Bottom: 文件将被上传到 / 以下文件将被上传到 (clean dir paths only!) + 链接示例 (concrete full URLs)
  function renderPreviewCard(prefix, opts) {
    const fmtEl = $(`${prefix}-pv-format`);
    const fullEl = $(`${prefix}-pv-full`);
    const upLabelEl = $(`${prefix}-pv-upload-label`);
    const upEl = $(`${prefix}-pv-upload`);
    const exEl = $(`${prefix}-pv-examples`);
    if (!fmtEl || !fullEl || !upLabelEl || !upEl || !exEl) return;

    const base = cleanPath(opts.basePath || "/blog-images");
    const baseSlash = base === "/" ? "/" : base + "/";
    const split = !!opts.splitType;
    const types = Array.isArray(opts.types) && opts.types.length ? opts.types : getActiveTypes();
    const rule = opts.pathRule || "post_category";
    const fmt = opts.format || "webp";
    const ext = fmt === "original" ? "jpg" : fmt === "jpeg" ? "jpg" : fmt;
    const extLabel = fmt === "original" ? "原文件格式" : ext;
    const nRule = opts.nameRule || "timestamp_rand";
    const uMode = opts.urlMode || "direct";

    const now = new Date();
    const y = String(now.getFullYear());
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");

    const nameMap = {
      timestamp_rand: { label: "时间戳+随机字符", sample: `${y}${m}${d}-145520-a8f3` },
      pinyin_short:   { label: "原文件名拼音+短码", sample: "feng-jing-a8f3" },
      md5_short:      { label: "内容MD5前12位", sample: "7c9e2b41a0d6" },
      uuid:           { label: "12位随机ID", sample: "k7m2p9x4q1n8" }
    };
    const nameInfo = nameMap[nRule] || nameMap.timestamp_rand;
    const fname = `示例图片.${ext}`;

    const ruleLabelMap = {
      post_category: "内容分类拼音",
      category_post: "分类/标题拼音",
      post_slug:     "标题拼音",
      post_id:       "内容ID",
      date_ym:       "年/月",
      date_ymd:      "年/月/日",
      flat:          "",
      custom:        opts.customTpl || "{type}/{category}/{post_pinyin}"
    };

    const api = (opts.apiUrl || "https://pan.example.com").replace(/\/+$/, "");
    const cdn = (opts.cdnDomain || "https://img.example.com").replace(/\/+$/, "");
    const strip = opts.stripPrefix ? cleanPath(opts.stripPrefix) : "";

    const toUrl = (p) => {
      const normalized = p.startsWith("/") ? p : "/" + p;
      if (uMode === "cdn") {
        let rel = normalized;
        if (strip && strip !== "/") {
          if (normalized === strip || normalized === strip + "/") rel = "/";
          else if (normalized.startsWith(strip + "/")) rel = normalized.slice(strip.length);
        }
        return `${cdn}${rel}`;
      }
      if (uMode === "raw_url") {
        return `https://storage-origin.example.com${normalized}`;
      }
      return `${api}/d${normalized}`;
    };

    // 1. Top row: 存储模式 (formula)
    const domainPart = uMode === "cdn" ? cdn : (uMode === "raw_url" ? "https://源站直链" : api);
    const modeToken = uMode === "cdn" ? "自定义CDN" : (uMode === "raw_url" ? "源站raw_url" : "OpenList直链 /d");
    const baseToken = uMode === "cdn" && strip && strip !== "/" ? `存储目录(移除${strip})` : `存储目录(${base})`;

    const tokens = [
      { cls: "t-mode", text: modeToken },
      { cls: "t-base", text: baseToken }
    ];
    if (split && rule !== "custom") {
      tokens.push({ cls: "t-type", text: "内容类型目录" });
    }
    const rLabel = ruleLabelMap[rule];
    if (rLabel) {
      tokens.push({ cls: "t-sub", text: rLabel });
    }
    fmtEl.innerHTML =
      `<span class="opb-tok t-host">${escapeHtml(domainPart)}</span>` +
      tokens.map((t) => `<span class="opb-tok-sep">/</span><span class="opb-tok ${t.cls}">(${escapeHtml(t.text)})</span>`).join("") +
      `<span class="opb-tok-sep">/</span><span class="opb-tok t-name">(${escapeHtml(nameInfo.label)})</span>` +
      `<span class="opb-tok-sep">.</span><span class="opb-tok t-ext">(${escapeHtml(extLabel)})</span>`;

    // 2. Top row: 完整链接 (clean base URL ONLY — no example subfolder/filename!)
    const baseFullUrl = toUrl(baseSlash);
    fullEl.textContent = baseFullUrl;

    // 3. Bottom row: 图片将上传到 / 图片上传路由 (clean directory paths ONLY!)
    if (!split) {
      upLabelEl.textContent = "图片将上传到：";
      upEl.innerHTML = `<div class="opb-up-line"><code class="opb-pv-val">${escapeHtml(baseSlash)}</code></div>`;
    } else {
      upLabelEl.textContent = "图片上传路由：";
      upEl.innerHTML = types.map((t) => {
        const dirPath = cleanPath(`${base}/${t.dir}`) + "/";
        return `<div class="opb-up-line"><span class="opb-up-name">${escapeHtml(t.label)}目录的图片将上传到：</span><code class="opb-pv-val">${escapeHtml(dirPath)}</code></div>`;
      }).join("");
    }

    // 4. Bottom row: 图片将会这样子分类上传
    const resolveExampleSub = (t) => {
      const sampleCat = "示例分类";
      const sampleSlug = t.slug === "post" ? "示例文章名称" : (t.slug === "page" ? "示例页面名称" : `示例${t.label || "内容"}名称`);
      const sampleId = t.slug === "post" ? "42" : (t.slug === "page" ? "9" : "88");
      if (rule === "post_category") return t.has_taxonomy ? sampleCat : (split ? "" : t.dir);
      if (rule === "category_post") return t.has_taxonomy ? `${sampleCat}/${sampleSlug}` : (split ? sampleSlug : `${t.dir}/${sampleSlug}`);
      if (rule === "post_slug") return sampleSlug;
      if (rule === "post_id") return `post-${sampleId}`;
      if (rule === "date_ym") return `${y}/${m}`;
      if (rule === "date_ymd") return `${y}/${m}/${d}`;
      if (rule === "flat") return "";
      if (rule === "custom") {
        return (opts.customTpl || "{type}/{category}/{post_pinyin}")
          .replace(/\{type\}/g, t.dir)
          .replace(/\{category\}/g, t.has_taxonomy ? sampleCat : t.dir)
          .replace(/\{year\}/g, y)
          .replace(/\{month\}/g, m)
          .replace(/\{day\}/g, d)
          .replace(/\{post_id\}/g, sampleId)
          .replace(/\{post_slug\}|\{post_pinyin\}/g, sampleSlug)
          .replace(/\{user\}/g, "admin");
      }
      return t.has_taxonomy ? sampleCat : "";
    };

    const exSuffix = opts.includeSign && uMode !== "raw_url" ? "?sign=示例签名" : "";
    const sampleTypes = split ? types.slice(0, 4) : types.slice(0, 2);
    exEl.innerHTML = sampleTypes.map((t, idx) => {
      const prefixSeg = split && rule !== "custom" ? t.dir : "";
      const fullPath = cleanPath([base, prefixSeg, resolveExampleSub(t), fname].filter(Boolean).join("/"));
      const exUrl = toUrl(fullPath) + exSuffix;
      const tagCls = idx === 0 ? "" : (idx === 1 ? " is-note" : " is-page");
      return `<div class="opb-ex-line"><span class="opb-ex-tag${tagCls}">${escapeHtml(t.label)}</span><code>${escapeHtml(exUrl)}</code></div>`;
    }).join("");
  }

  // Delegate copy clicks on real base URL in preview cards
  root.addEventListener("click", (e) => {
    const btn = e.target.closest(".opb-pv-copy");
    if (!btn || !btn.dataset.copyTarget) return;
    const target = $(btn.dataset.copyTarget);
    if (target) copyText(target.textContent.trim(), btn);
  });

  // Quick Presets (Wizard Step 3 & Settings)
  const PRESETS = {
    blog: { split: true,  rule: "post_category", name: "timestamp_rand", fmt: "webp" },
    post: { split: true,  rule: "category_post", name: "timestamp_rand", fmt: "webp" },
    date: { split: true,  rule: "date_ym",       name: "timestamp_rand", fmt: "webp" },
    flat: { split: false, rule: "flat",          name: "timestamp_rand", fmt: "webp" }
  };

  root.querySelectorAll(".opb-presets").forEach((bar) => {
    const target = bar.dataset.presetTarget;
    bar.addEventListener("click", (e) => {
      const chip = e.target.closest(".opb-preset-chip");
      if (!chip) return;
      const p = PRESETS[chip.dataset.preset];
      if (!p) return;
      bar.querySelectorAll(".opb-preset-chip").forEach((c) => c.classList.toggle("is-active", c === chip));
      if (target === "wiz") {
        if ($("opb-wiz-split")) $("opb-wiz-split").checked = p.split;
        if ($("opb-wiz-rule")) $("opb-wiz-rule").value = p.rule;
        if ($("opb-wiz-namerule")) $("opb-wiz-namerule").value = p.name;
        if ($("opb-wiz-fmt")) $("opb-wiz-fmt").value = p.fmt;
        $("opb-wiz-rule")?.dispatchEvent(new Event("change"));
      } else if (target === "cfg") {
        if ($("opb-split-type")) $("opb-split-type").checked = p.split;
        if ($("opb-path-rule")) $("opb-path-rule").value = p.rule;
        if ($("opb-name-rule")) $("opb-name-rule").value = p.name;
        if ($("opb-output-format")) $("opb-output-format").value = p.fmt;
        form?.dispatchEvent(new Event("change"));
      }
    });
  });

  // Windows Explorer-style OpenList Directory Picker
  function createExplorer(container, getCreds, onChange) {
    const state = { path: "/", chosen: "", history: [] };
    const crumbsEl = container.querySelector("[data-dp-crumbs]");
    const listEl = container.querySelector("[data-dp-list]");
    const drivesEl = container.querySelector("[data-dp-drives]");
    const chosenEl = container.querySelector("[data-dp-chosen]");
    const backBtn = container.querySelector("[data-dp-back]");
    const upBtn = container.querySelector("[data-dp-up]");
    const refreshBtn = container.querySelector("[data-dp-refresh]");
    const mkdirToggle = container.querySelector("[data-dp-mkdir-toggle]");
    const mkdirBar = container.querySelector("[data-dp-mkdir-bar]");
    const mkdirInput = container.querySelector("[data-dp-mkdir-input]");
    const mkdirOk = container.querySelector("[data-dp-mkdir-ok]");
    const mkdirCancel = container.querySelector("[data-dp-mkdir-cancel]");

    function renderCrumbs() {
      const segs = state.path.split("/").filter(Boolean);
      const parts = [{ label: "此OpenList", path: "/" }];
      let acc = "";
      for (const s of segs) {
        acc += "/" + s;
        parts.push({ label: s, path: acc });
      }
      crumbsEl.innerHTML = parts
        .map((p, i) => `<button type="button" class="opb-crumb" data-cpath="${escapeHtml(p.path)}">${escapeHtml(p.label)}</button>${i < parts.length - 1 ? '<span class="opb-crumb-sep">›</span>' : ""}`)
        .join("");
      crumbsEl.querySelectorAll(".opb-crumb").forEach((btn) => {
        btn.addEventListener("click", () => navigate(btn.dataset.cpath));
      });
      upBtn.disabled = state.path === "/";
      backBtn.disabled = state.history.length === 0;
    }

    function renderDrives(dirs) {
      if (!drivesEl) return;
      drivesEl.innerHTML = "";
      const rootBtn = document.createElement("button");
      rootBtn.type = "button";
      rootBtn.className = "opb-drive-item" + (state.path === "/" ? " is-active" : "");
      rootBtn.dataset.drivePath = "/";
      rootBtn.innerHTML = `<span class="opb-drive-ico">💻</span><span>全部挂载</span>`;
      rootBtn.addEventListener("click", () => navigate("/"));
      drivesEl.appendChild(rootBtn);

      for (const d of dirs) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "opb-drive-item" + (state.path === d.path || state.path.startsWith(d.path + "/") ? " is-active" : "");
        btn.dataset.drivePath = d.path;
        btn.innerHTML = `<span class="opb-drive-ico">💾</span><span>${escapeHtml(d.name)}</span>`;
        btn.addEventListener("click", () => navigate(d.path));
        drivesEl.appendChild(btn);
      }
    }

    function highlightDrives() {
      if (!drivesEl) return;
      drivesEl.querySelectorAll(".opb-drive-item").forEach((btn) => {
        const dp = btn.dataset.drivePath;
        const active = dp === "/" ? state.path === "/" : (state.path === dp || state.path.startsWith(dp + "/"));
        btn.classList.toggle("is-active", active);
      });
    }

    function setChosen(path) {
      state.chosen = path;
      chosenEl.textContent = path && path !== "/" ? path : "未选择";
      if (onChange) onChange(state.chosen);
    }

    function navigate(nextPath) {
      const target = cleanPath(nextPath);
      if (target !== state.path) {
        state.history.push(state.path);
      }
      return load(target);
    }

    async function load(path = "/") {
      state.path = cleanPath(path);
      if (mkdirBar) mkdirBar.hidden = true;
      renderCrumbs();
      highlightDrives();
      if (state.path !== "/") setChosen(state.path);
      listEl.innerHTML = '<div class="opb-dir-empty">正在加载目录列表…</div>';
      try {
        const data = await apiPost("opb_browse_dirs", { ...getCreds(), path: state.path });
        state.path = cleanPath(data.path || state.path);
        renderCrumbs();
        const dirs = (data.items || []).filter((it) => it.is_dir);
        if (state.path === "/") {
          renderDrives(dirs);
        } else {
          highlightDrives();
        }
        if (!dirs.length) {
          listEl.innerHTML = '<div class="opb-dir-empty">此文件夹为空。可以直接使用当前目录，或点击右上角“+ 新建文件夹”。</div>';
          return;
        }
        listEl.innerHTML = "";
        for (const d of dirs) {
          const row = document.createElement("div");
          row.className = "opb-exp-row" + (state.chosen === d.path ? " is-selected" : "");
          row.tabIndex = 0;
          const isDrive = state.path === "/";
          const ico = isDrive ? "💾" : "📁";
          const note = !d.is_ascii
            ? '<span class="opb-dir-tag">含非英文字符</span>'
            : (isDrive ? '<span class="opb-dir-meta">挂载存储</span>' : '<span class="opb-dir-meta">文件夹</span>');
          row.innerHTML =
            `<div class="opb-exp-name"><span class="opb-dir-ico">${ico}</span><span>${escapeHtml(d.name)}</span></div>` +
            `<div class="opb-exp-note">${note}</div>` +
            `<div class="opb-exp-acts"><button type="button" class="button button-small" data-act="open">打开</button><button type="button" class="button button-small button-primary" data-act="pick">选中</button></div>`;

          const selectThis = () => {
            listEl.querySelectorAll(".opb-exp-row").forEach((r) => r.classList.remove("is-selected"));
            row.classList.add("is-selected");
            setChosen(d.path);
          };
          row.addEventListener("click", (e) => {
            if (e.target.closest("button")) return;
            selectThis();
          });
          row.addEventListener("dblclick", () => navigate(d.path));
          row.addEventListener("keydown", (e) => {
            if (e.key === "Enter") navigate(d.path);
          });
          row.querySelector('[data-act="open"]').addEventListener("click", () => navigate(d.path));
          row.querySelector('[data-act="pick"]').addEventListener("click", selectThis);
          listEl.appendChild(row);
        }
      } catch (err) {
        listEl.innerHTML = `<div class="opb-dir-empty is-err">${escapeHtml(err.message || "目录加载失败")}</div>`;
        throw err;
      }
    }

    backBtn?.addEventListener("click", () => {
      if (!state.history.length) return;
      load(state.history.pop());
    });
    upBtn?.addEventListener("click", () => {
      if (state.path === "/") return;
      navigate(state.path.replace(/\/[^/]+$/, "") || "/");
    });
    refreshBtn?.addEventListener("click", () => load(state.path));

    mkdirToggle?.addEventListener("click", () => {
      if (state.path === "/") {
        showNotice("请先双击进入一个挂载盘（如/r2或/local），再在其中新建文件夹。", "err");
        return;
      }
      mkdirBar.hidden = !mkdirBar.hidden;
      if (!mkdirBar.hidden) {
        mkdirInput.value = "blog-images";
        mkdirInput.focus();
        mkdirInput.select();
      }
    });
    mkdirCancel?.addEventListener("click", () => { mkdirBar.hidden = true; });
    const doMkdir = async () => {
      const name = mkdirInput.value.trim();
      if (!name) return;
      mkdirOk.disabled = true;
      try {
        const res = await apiPost("opb_mkdir", { ...getCreds(), parent: state.path, name });
        mkdirBar.hidden = true;
        await navigate(res.path);
        setChosen(res.path);
      } catch (err) {
        showNotice(err.message || "创建文件夹失败", "err");
      } finally {
        mkdirOk.disabled = false;
      }
    };
    mkdirOk?.addEventListener("click", doMkdir);
    mkdirInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); doMkdir(); }
      if (e.key === "Escape") mkdirBar.hidden = true;
    });

    return { load, navigate, getChosen: () => state.chosen, setChosen };
  }

  // ==================== 1. 引导式初始化向导 ====================
  if (wizardEl) {
    const wizAuth = $("opb-wiz-auth");
    const syncWizAuth = () => {
      const m = wizAuth?.value || "token";
      wizardEl.querySelectorAll("[data-wiz-auth]").forEach((el) => {
        el.hidden = el.dataset.wizAuth !== m;
      });
    };
    wizAuth?.addEventListener("change", syncWizAuth);
    syncWizAuth();

    const getWizCreds = () => ({
      api_url: $("opb-wiz-url")?.value.trim() || "",
      auth_mode: wizAuth?.value || "token",
      api_token: $("opb-wiz-token")?.value.trim() || "",
      username: $("opb-wiz-user")?.value.trim() || "",
      password: $("opb-wiz-pass")?.value || ""
    });

    const goStep = (n) => {
      wizardEl.querySelectorAll("[data-wiz-pane]").forEach((p) => {
        p.hidden = Number(p.dataset.wizPane) !== n;
      });
      wizardEl.querySelectorAll("[data-wiz-ind]").forEach((s) => {
        const idx = Number(s.dataset.wizInd);
        s.classList.toggle("is-active", idx === n);
        s.classList.toggle("is-done", idx < n);
      });
    };

    const wizPicker = createExplorer($("opb-wiz-picker"), getWizCreds, () => updateWizPreview());

    const updateWizPreview = () => {
      renderPreviewCard("opb-wiz", {
        apiUrl: $("opb-wiz-url")?.value.trim() || "https://pan.example.com",
        basePath: wizPicker.getChosen() || "/blog-images",
        splitType: !!$("opb-wiz-split")?.checked,
        types: getActiveTypes(),
        pathRule: $("opb-wiz-rule")?.value || "post_category",
        nameRule: $("opb-wiz-namerule")?.value || "timestamp_rand",
        format: $("opb-wiz-fmt")?.value || "webp",
        urlMode: $("opb-wiz-urlmode")?.value || "direct",
        includeSign: $("opb-wiz-sign")?.value === "1"
      });
    };

    ["opb-wiz-split", "opb-wiz-rule", "opb-wiz-namerule", "opb-wiz-fmt", "opb-wiz-urlmode", "opb-wiz-sign"].forEach((id) => {
      $(id)?.addEventListener("change", updateWizPreview);
      $(id)?.addEventListener("input", updateWizPreview);
    });

    $("opb-wiz-quality")?.addEventListener("input", (e) => {
      const qv = $("opb-wiz-qval");
      if (qv) qv.textContent = `${e.target.value}%`;
    });

    const syncWizWm = () => {
      const box = $("opb-wiz-wm-opts");
      if (box) box.hidden = !$("opb-wiz-wm-enabled")?.checked;
    };
    $("opb-wiz-wm-enabled")?.addEventListener("change", syncWizWm);
    syncWizWm();
    $("opb-wiz-wm-op")?.addEventListener("input", (e) => {
      const el = $("opb-wiz-wm-opval");
      if (el) el.textContent = `${e.target.value}%`;
    });

    wizardEl.querySelectorAll("[data-wiz-go]").forEach((btn) => {
      btn.addEventListener("click", () => goStep(Number(btn.dataset.wizGo)));
    });

    const connectWiz = async () => {
      const btn = $("opb-wiz-connect");
      const creds = getWizCreds();
      if (!creds.api_url) {
        showNotice("请输入OpenList服务地址。", "err");
        $("opb-wiz-url")?.focus();
        return;
      }
      btn.disabled = true;
      showNotice("正在连接OpenList并读取挂载存储…");
      try {
        await wizPicker.load("/");
        showNotice("连接成功，请在下方资源管理器中选择存储目录。", "ok");
        goStep(2);
      } catch (err) {
        showNotice(err.message || "连接OpenList失败，请检查服务地址和凭据。", "err");
      } finally {
        btn.disabled = false;
      }
    };
    $("opb-wiz-connect")?.addEventListener("click", connectWiz);
    ["opb-wiz-url", "opb-wiz-token", "opb-wiz-pass"].forEach((id) => {
      $(id)?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); connectWiz(); }
      });
    });

    $("opb-wiz-use-dir")?.addEventListener("click", () => {
      const chosen = wizPicker.getChosen();
      if (!chosen || chosen === "/") {
        showNotice("请先单击或双击进入一个挂载目录，不能直接选择根目录。", "err");
        return;
      }
      updateWizPreview();
      showNotice(`已选定目录：${chosen}`, "ok");
      goStep(3);
    });

    $("opb-wiz-finish")?.addEventListener("click", async () => {
      const btn = $("opb-wiz-finish");
      const chosen = wizPicker.getChosen();
      if (!chosen || chosen === "/") {
        showNotice("请先选择存储目录。", "err");
        goStep(2);
        return;
      }
      btn.disabled = true;
      showNotice("正在保存配置…");
      try {
        const splitVal = $("opb-wiz-split")?.checked ? "1" : "0";
        const compVal = $("opb-wiz-compress")?.checked ? "1" : "0";
        const signVal = $("opb-wiz-sign")?.value || "0";
        const qVal = $("opb-wiz-quality")?.value || "82";
        const maxWVal = $("opb-wiz-maxw")?.value || "1920";
        const maxSizeVal = $("opb-wiz-maxsize")?.value || "10";
        const wmEnabled = $("opb-wiz-wm-enabled")?.checked ? "1" : "0";
        const wmType = $("opb-wiz-wm-type")?.value || "text";
        const wmPos = $("opb-wiz-wm-pos")?.value || "br";
        const wmText = $("opb-wiz-wm-text")?.value || "© {site}";
        const wmOp = $("opb-wiz-wm-op")?.value || "55";
        const res = await apiPost("opb_init_save", {
          ...getWizCreds(),
          base_path: chosen,
          split_post_type: splitVal,
          compress_enabled: compVal,
          path_rule: $("opb-wiz-rule")?.value || "post_category",
          name_rule: $("opb-wiz-namerule")?.value || "timestamp_rand",
          output_format: $("opb-wiz-fmt")?.value || "webp",
          url_mode: $("opb-wiz-urlmode")?.value || "direct",
          include_sign: signVal,
          quality: qVal,
          max_width: maxWVal,
          max_size_mb: maxSizeVal,
          wm_enabled: wmEnabled,
          wm_type: wmType,
          wm_position: wmPos,
          wm_text: wmText,
          wm_opacity: wmOp
        });
        showNotice(res.message, "ok");
        if (form) {
          $("opb-initialized").value = "1";
          $("opb-api-url").value = getWizCreds().api_url;
          $("opb-auth-mode").value = getWizCreds().auth_mode;
          $("opb-username").value = getWizCreds().username;
          $("opb-base-path").value = res.base_path;
          $("opb-split-type").checked = splitVal === "1";
          $("opb-path-rule").value = $("opb-wiz-rule")?.value || "post_category";
          $("opb-name-rule").value = $("opb-wiz-namerule")?.value || "timestamp_rand";
          $("opb-output-format").value = $("opb-wiz-fmt")?.value || "webp";
          $("opb-url-mode").value = $("opb-wiz-urlmode")?.value || "direct";
          if ($("opb-include-sign")) $("opb-include-sign").value = signVal;
          const compBox = form.querySelector('input[type="checkbox"][name$="[compress_enabled]"]');
          if (compBox) compBox.checked = compVal === "1";
          const qRange = $("opb-quality-range");
          if (qRange) qRange.value = qVal;
          const qBadge = $("opb-quality-badge");
          if (qBadge) qBadge.textContent = qVal + "%";
          const mwIn = form.querySelector('input[name$="[max_width]"]');
          if (mwIn) mwIn.value = maxWVal;
          const msIn = form.querySelector('input[name$="[max_size_mb]"]');
          if (msIn) msIn.value = maxSizeVal;
          if ($("opb-wm-enabled")) $("opb-wm-enabled").checked = wmEnabled === "1";
          if ($("opb-wm-type")) $("opb-wm-type").value = wmType;
          if ($("opb-wm-position")) $("opb-wm-position").value = wmPos;
          if ($("opb-wm-text")) $("opb-wm-text").value = wmText;
          if ($("opb-wm-opacity")) $("opb-wm-opacity").value = wmOp;
          const barUrl = $("opb-bar-url");
          if (barUrl) barUrl.textContent = getWizCreds().api_url;
          const barPath = $("opb-bar-path");
          if (barPath) barPath.textContent = res.base_path;
          wizardEl.hidden = true;
          form.hidden = false;
          syncVisibility();
          markDirty(false);
        }
      } catch (err) {
        showNotice(err.message || "保存失败", "err");
      } finally {
        btn.disabled = false;
      }
    });

    $("opb-wiz-cancel")?.addEventListener("click", () => {
      wizardEl.hidden = true;
      if (form) form.hidden = false;
    });

    $("opb-rerun-wizard")?.addEventListener("click", () => {
      switchAppTab("settings");
      goStep(1);
      wizardEl.hidden = false;
      if (form) form.hidden = true;
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // ==================== 2. 高级设置面板 ====================
  if (!form) return;
  const authMode = $("opb-auth-mode");
  const pathRule = $("opb-path-rule");
  const urlMode = $("opb-url-mode");
  const splitBox = $("opb-split-type");
  const dirtyHint = $("opb-dirty-hint");
  const stickyBar = $("opb-sticky-bar");

  function markDirty(dirty) {
    if (!dirtyHint || !stickyBar) return;
    stickyBar.classList.toggle("is-dirty", !!dirty);
    dirtyHint.textContent = dirty ? "检测到未保存的更改" : "所有更改已保存";
  }

  function syncVisibility() {
    const auth = authMode?.value || "token";
    form.querySelectorAll("[data-opb-auth]").forEach((el) => {
      el.hidden = el.dataset.opbAuth !== auth;
    });
    const rule = pathRule?.value || "post_category";
    form.querySelectorAll("[data-opb-rule]").forEach((el) => {
      el.hidden = el.dataset.opbRule !== rule;
    });
    const mode = urlMode?.value || "direct";
    form.querySelectorAll("[data-opb-url]").forEach((el) => {
      el.hidden = el.dataset.opbUrl !== mode;
    });
    form.querySelectorAll("[data-opb-split]").forEach((el) => {
      el.hidden = !splitBox?.checked;
    });
    updatePreview();
  }

  function updatePreview() {
    renderPreviewCard("opb-cfg", {
      apiUrl: $("opb-api-url")?.value || "https://pan.example.com",
      basePath: $("opb-base-path")?.value || "/blog-images",
      splitType: !!splitBox?.checked,
      types: getActiveTypes(),
      pathRule: pathRule?.value || "post_category",
      customTpl: $("opb-custom-tpl")?.value || "",
      format: $("opb-output-format")?.value || "webp",
      nameRule: $("opb-name-rule")?.value || "timestamp_rand",
      urlMode: urlMode?.value || "direct",
      cdnDomain: $("opb-cdn-domain")?.value || "",
      stripPrefix: $("opb-strip-prefix")?.value || "",
      includeSign: $("opb-include-sign")?.value === "1"
    });
  }

  // Quality range slider live label
  const qRange = $("opb-quality-range");
  const qBadge = $("opb-quality-badge");
  const syncQuality = () => {
    if (!qRange || !qBadge) return;
    const v = Number(qRange.value) || 82;
    const hint = v >= 90 ? "高画质" : (v >= 75 ? "推荐平衡" : "高压缩");
    qBadge.textContent = `${v}% · ${hint}`;
  };
  qRange?.addEventListener("input", syncQuality);
  syncQuality();

  // Dynamic Custom Post Type (CPT) mapping add/remove
  const cptList = $("opb-type-dirs-list");
  const cptAddBar = $("opb-cpt-addbar");
  const cptSlugIn = $("opb-new-cpt-slug");
  const cptDirIn = $("opb-new-cpt-dir");

  $("opb-add-cpt-btn")?.addEventListener("click", () => {
    if (!cptAddBar) return;
    cptAddBar.hidden = !cptAddBar.hidden;
    if (!cptAddBar.hidden) cptSlugIn?.focus();
  });
  $("opb-new-cpt-cancel")?.addEventListener("click", () => {
    if (cptAddBar) cptAddBar.hidden = true;
  });
  const addCptRow = () => {
    if (!cptList || !cptSlugIn) return;
    const slug = cleanSeg(cptSlugIn.value.trim(), "").replace(/-/g, "_");
    if (!slug) {
      showNotice("请输入有效的自定义文章类型标识（仅支持英文字母、数字和下划线）。", "err");
      return;
    }
    if (cptList.querySelector(`[data-cpt-slug="${CSS.escape(slug)}"]`)) {
      showNotice(`类型 ${slug} 已存在，请直接编辑对应目录名。`, "err");
      return;
    }
    const dir = cleanSeg(cptDirIn?.value.trim() || slug, slug);
    const card = document.createElement("div");
    card.className = "opb-cpt-item";
    card.dataset.cptSlug = slug;
    card.dataset.cptLabel = slug;
    card.dataset.cptHastax = "0";
    card.innerHTML =
      `<div class="opb-cpt-title"><strong>${escapeHtml(slug)}目录名</strong><code>${escapeHtml(slug)}</code><button type="button" class="opb-cpt-del" title="移除此映射">×</button></div>` +
      `<input type="text" class="opb-cpt-input" name="${escapeHtml(optionKey)}[type_dirs][${escapeHtml(slug)}]" value="${escapeHtml(dir)}" placeholder="${escapeHtml(slug)}">`;
    cptList.appendChild(card);
    cptSlugIn.value = "";
    if (cptDirIn) cptDirIn.value = "";
    if (cptAddBar) cptAddBar.hidden = true;
    markDirty(true);
    updatePreview();
  };
  $("opb-new-cpt-ok")?.addEventListener("click", addCptRow);
  cptDirIn?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); addCptRow(); }
  });
  cptList?.addEventListener("click", (e) => {
    const del = e.target.closest(".opb-cpt-del");
    if (!del) return;
    del.closest(".opb-cpt-item")?.remove();
    markDirty(true);
    updatePreview();
  });

  form.addEventListener("input", () => {
    markDirty(true);
    updatePreview();
  });
  form.addEventListener("change", () => {
    markDirty(true);
    syncVisibility();
  });
  syncVisibility();
  markDirty(false);

  $("opb-auto-strip")?.addEventListener("click", () => {
    const first = cleanPath($("opb-base-path")?.value || "").split("/").filter(Boolean)[0];
    if ($("opb-strip-prefix")) {
      $("opb-strip-prefix").value = first ? "/" + first : "";
      markDirty(true);
      updatePreview();
    }
  });
  $("opb-clear-strip")?.addEventListener("click", () => {
    if ($("opb-strip-prefix")) {
      $("opb-strip-prefix").value = "";
      markDirty(true);
      updatePreview();
    }
  });

  const dirModal = $("opb-dir-modal");
  const dirModalStatus = $("opb-dir-modal-status");
  if (dirModal) {
    const getFormCreds = () => ({
      api_url: $("opb-api-url")?.value.trim() || "",
      auth_mode: authMode?.value || "token",
      api_token: $("opb-api-token")?.value.trim() || "",
      username: $("opb-username")?.value.trim() || "",
      password: $("opb-password")?.value || ""
    });
    const modalPicker = createExplorer($("opb-modal-picker"), getFormCreds, (chosen) => {
      if (dirModalStatus) {
        dirModalStatus.textContent = chosen && chosen !== "/" ? `已选目录：${chosen}` : "请选择一个挂载目录";
      }
    });
    const openDirModal = async () => {
      dirModal.hidden = false;
      const current = cleanPath($("opb-base-path")?.value || "/");
      modalPicker.setChosen(current === "/" ? "" : current);
      try {
        await modalPicker.load("/");
      } catch (err) {
        if (dirModalStatus) dirModalStatus.textContent = err.message || "连接失败";
      }
    };
    const closeDirModal = () => { dirModal.hidden = true; };
    $("opb-pick-dir-btn")?.addEventListener("click", openDirModal);
    $("opb-open-dir-modal")?.addEventListener("click", openDirModal);
    $("opb-dir-modal-close")?.addEventListener("click", closeDirModal);
    $("opb-dir-modal-cancel")?.addEventListener("click", closeDirModal);
    dirModal.addEventListener("click", (e) => { if (e.target === dirModal) closeDirModal(); });
    $("opb-dir-modal-confirm")?.addEventListener("click", () => {
      const chosen = modalPicker.getChosen();
      if (!chosen || chosen === "/") {
        if (dirModalStatus) dirModalStatus.textContent = "请选择具体的挂载目录";
        return;
      }
      $("opb-base-path").value = chosen;
      const barPath = $("opb-bar-path");
      if (barPath) barPath.textContent = chosen;
      markDirty(true);
      updatePreview();
      closeDirModal();
      showNotice(`存储目录已更新为${chosen}，请点击底部“保存设置”生效。`, "ok");
    });
  }

  const runConnTest = async (btn) => {
    if (btn) btn.disabled = true;
    showNotice("正在测试连接…");
    try {
      const res = await apiPost("opb_test", {
        api_url: $("opb-api-url")?.value || "",
        auth_mode: authMode?.value || "token",
        api_token: $("opb-api-token")?.value || "",
        username: $("opb-username")?.value || "",
        password: $("opb-password")?.value || "",
        base_path: $("opb-base-path")?.value || ""
      });
      showNotice(res.message, "ok");
    } catch (err) {
      showNotice(err.message || "连接测试失败", "err");
    } finally {
      if (btn) btn.disabled = false;
    }
  };
  $("opb-test-btn")?.addEventListener("click", () => runConnTest($("opb-test-btn")));
  $("opb-sticky-test")?.addEventListener("click", () => runConnTest($("opb-sticky-test")));

  // ==================== 3. 自动水印可视化工作台 ====================
  const wmStudio = $("opb-wm-studio");
  const wmCanvas = $("opb-wm-preview");
  if (wmStudio && wmCanvas && window.OPBWatermark) {
    let wmBgMode = "scenic";
    let wmCustomImg = null;
    let wmRenderSeq = 0;
    const siteMeta = {
      siteName: window.OPBAdmin.siteName || "我的博客",
      authorName: window.OPBAdmin.authorName || ""
    };

    const readWmConfig = () => {
      const type = $("opb-wm-type")?.value || "text";
      return {
        enabled: !!$("opb-wm-enabled")?.checked,
        type,
        text: $("opb-wm-text")?.value || "",
        subtext: $("opb-wm-subtext")?.value || "",
        imageUrl: $("opb-wm-image")?.value.trim() || "",
        position: $("opb-wm-position")?.value || "br",
        opacity: Number($("opb-wm-opacity")?.value) || 55,
        scale: Number($("opb-wm-scale")?.value) || 18,
        fontSize: Number($("opb-wm-fontsize")?.value) || 28,
        color: $("opb-wm-color")?.value || "#ffffff",
        strokeColor: $("opb-wm-stroke")?.value || "#0f172a",
        shadow: !!$("opb-wm-shadow")?.checked,
        bgPill: !!$("opb-wm-pill")?.checked,
        frameTheme: $("opb-wm-frame-theme")?.value || "light",
        angle: type === "tile_text" ? (Number($("opb-wm-angle")?.value) || -28) : 0,
        tileGap: Number($("opb-wm-gap")?.value) || 180,
        margin: Number($("opb-wm-margin")?.value) || 3,
        minWidth: Math.max(0, Number($("opb-wm-minw")?.value) || 0)
      };
    };

    const syncWmVisibility = () => {
      const cfg = readWmConfig();
      wmStudio.querySelectorAll("[data-wm-show]").forEach((el) => {
        const list = (el.dataset.wmShow || "").split(",").map((s) => s.trim());
        el.hidden = !list.includes(cfg.type);
      });
      wmStudio.querySelectorAll("[data-wm-type]").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.wmType === cfg.type);
      });
      wmStudio.querySelectorAll("[data-wm-pos]").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.wmPos === cfg.position);
      });
      if ($("opb-wm-margin-val")) $("opb-wm-margin-val").textContent = cfg.margin + "%";
      if ($("opb-wm-fs-val")) $("opb-wm-fs-val").textContent = String(cfg.fontSize);
      if ($("opb-wm-scale-val")) $("opb-wm-scale-val").textContent = cfg.scale + "%";
      if ($("opb-wm-op-val")) $("opb-wm-op-val").textContent = cfg.opacity + "%";
      if ($("opb-wm-angle-val")) $("opb-wm-angle-val").textContent = ($("opb-wm-angle")?.value || "-28") + "°";
      if ($("opb-wm-gap-val")) $("opb-wm-gap-val").textContent = cfg.tileGap + "px";
      const badge = $("opb-wm-status-badge");
      if (badge) {
        badge.textContent = cfg.enabled ? "已开启" : "未开启";
        badge.classList.toggle("is-on", cfg.enabled);
      }
    };

    let wmRaf = 0;
    const scheduleWmPreview = () => {
      cancelAnimationFrame(wmRaf);
      wmRaf = requestAnimationFrame(paintWmPreview);
    };

    const paintWmPreview = async () => {
      const seq = ++wmRenderSeq;
      syncWmVisibility();
      const cfg = readWmConfig();
      const dim = await window.OPBWatermark.renderPreview(wmCanvas, wmBgMode, wmCustomImg, cfg, siteMeta);
      if (seq === wmRenderSeq && dim && $("opb-wm-preview-info")) {
        $("opb-wm-preview-info").textContent = `${dim.width} × ${dim.height} px`;
      }
    };

    wmStudio.querySelectorAll("[data-wm-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextType = btn.dataset.wmType;
        if ($("opb-wm-type")) $("opb-wm-type").value = nextType;
        if (nextType === "tile_text" && Number($("opb-wm-angle")?.value) === 0) {
          if ($("opb-wm-angle")) $("opb-wm-angle").value = "-28";
        }
        scheduleWmPreview();
      });
    });

    wmStudio.querySelectorAll("[data-wm-pos]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if ($("opb-wm-position")) $("opb-wm-position").value = btn.dataset.wmPos;
        paintWmPreview();
      });
    });

    wmStudio.querySelectorAll("[data-wm-bg]").forEach((btn) => {
      btn.addEventListener("click", () => {
        wmCustomImg = null;
        wmBgMode = btn.dataset.wmBg || "scenic";
        wmStudio.querySelectorAll("[data-wm-bg]").forEach((b) => b.classList.toggle("is-active", b === btn));
        paintWmPreview();
      });
    });

    $("opb-wm-test-file")?.addEventListener("change", (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const u = URL.createObjectURL(f);
      const im = new Image();
      im.onload = () => {
        wmCustomImg = im;
        wmStudio.querySelectorAll("[data-wm-bg]").forEach((b) => b.classList.remove("is-active"));
        paintWmPreview();
        URL.revokeObjectURL(u);
      };
      im.src = u;
      e.target.value = "";
    });

    $("opb-wm-pick-img")?.addEventListener("click", () => {
      if (!window.wp?.media) {
        window.OPBToast?.show("媒体库未就绪，可直接粘贴Logo图片直链", "info");
        return;
      }
      const frame = window.wp.media({
        title: "选择水印图片 / Logo（推荐透明PNG或SVG）",
        button: { text: "使用此图片" },
        library: { type: "image" },
        multiple: false
      });
      frame.on("select", () => {
        const att = frame.state().get("selection").first()?.toJSON();
        if (att?.url && $("opb-wm-image")) {
          $("opb-wm-image").value = att.url;
          paintWmPreview();
          window.OPBToast?.show("已选择水印图片", "ok", att.filename || att.url);
        }
      });
      frame.open();
    });

    $("opb-wm-clear-img")?.addEventListener("click", () => {
      if ($("opb-wm-image")) {
        $("opb-wm-image").value = "";
        paintWmPreview();
      }
    });

    wmStudio.addEventListener("input", scheduleWmPreview);
    wmStudio.addEventListener("change", scheduleWmPreview);
    window.addEventListener("opb:watermark-tab-shown", scheduleWmPreview);

    $("opb-wm-save")?.addEventListener("click", async () => {
      const btn = $("opb-wm-save");
      const cfg = readWmConfig();
      btn.disabled = true;
      btn.textContent = "保存中…";
      try {
        const res = await apiPost("opb_save_watermark", {
          wm_enabled: cfg.enabled ? "1" : "0",
          wm_type: cfg.type,
          wm_text: cfg.text,
          wm_subtext: cfg.subtext,
          wm_image_url: cfg.imageUrl,
          wm_position: cfg.position,
          wm_opacity: String(cfg.opacity),
          wm_scale: String(cfg.scale),
          wm_font_size: String(cfg.fontSize),
          wm_color: cfg.color,
          wm_stroke_color: cfg.strokeColor,
          wm_shadow: cfg.shadow ? "1" : "0",
          wm_bg_pill: cfg.bgPill ? "1" : "0",
          wm_frame_theme: cfg.frameTheme,
          wm_angle: String(cfg.angle),
          wm_tile_gap: String(cfg.tileGap),
          wm_margin: String(cfg.margin),
          wm_min_width: String(cfg.minWidth)
        });
        if (window.OPBed && res.watermark) {
          window.OPBed.watermark = res.watermark;
          window.dispatchEvent(new CustomEvent("opb:watermark-updated", { detail: res.watermark }));
        }
        const wmTab = root.querySelector('[data-app-tab="watermark"]');
        if (wmTab) {
          let dot = wmTab.querySelector(".opb-nav-dot");
          if (cfg.enabled && !dot) {
            dot = document.createElement("em");
            dot.className = "opb-nav-dot";
            dot.title = "已开启";
            wmTab.appendChild(dot);
          } else if (!cfg.enabled && dot) {
            dot.remove();
          }
        }
        window.OPBToast?.show("水印设置已保存", "ok", cfg.enabled ? "新上传图片将自动应用水印" : "当前已关闭自动水印");
      } catch (err) {
        window.OPBToast?.show(err.message || "保存失败", "err");
      } finally {
        btn.disabled = false;
        btn.textContent = "保存水印设置";
      }
    });

    paintWmPreview();
  }
})();
