(() => {
  "use strict";
  const cfg = window.OPBed || {};
  if (!cfg.ajaxUrl || !cfg.nonce) return;

  function formatBytes(n) {
    if (n < 1024) return n + "B";
    if (n < 1048576) return (n / 1024).toFixed(1) + "KB";
    return (n / 1048576).toFixed(2) + "MB";
  }

  function getPostContext() {
    let postId = Number(cfg.postId) || 0;
    let postType = String(cfg.postType || "post");
    let postTitle = String(cfg.postTitle || "");
    let category = String(cfg.categoryName || "");
    const taxName = String(cfg.taxonomy || "");
    const taxRest = String(cfg.taxonomyRest || (taxName === "category" ? "categories" : taxName));
    try {
      const ed = window.wp?.data?.select?.("core/editor");
      if (ed) {
        postId = Number(ed.getCurrentPostId?.()) || postId;
        const pt = ed.getCurrentPostType?.();
        if (typeof pt === "string" && pt.trim()) postType = pt.trim();
        const t = ed.getEditedPostAttribute?.("title");
        if (typeof t === "string" && t.trim()) postTitle = t.trim();
        if (taxRest) {
          const termIds = ed.getEditedPostAttribute?.(taxRest);
          if (Array.isArray(termIds) && termIds.length) {
            const firstId = termIds[0];
            const fromCfg = cfg.categories?.[firstId];
            if (fromCfg) {
              category = String(fromCfg);
            } else if (taxName) {
              const term = window.wp?.data?.select?.("core")?.getEntityRecord?.("taxonomy", taxName, firstId);
              if (term?.name) category = String(term.name);
            }
          }
        }
      }
    } catch {
    }
    const titleEl = document.getElementById("title");
    if (titleEl && titleEl.value.trim()) postTitle = titleEl.value.trim();
    const idEl = document.getElementById("post_ID");
    if (idEl && Number(idEl.value)) postId = Number(idEl.value);
    const ptEl = document.getElementById("post_type");
    if (ptEl && ptEl.value.trim()) postType = ptEl.value.trim();
    const checklistSel = taxName ? `#${taxName}checklist input[type=checkbox]:checked` : "#categorychecklist input[type=checkbox]:checked";
    const checkedCat = document.querySelector(checklistSel);
    if (checkedCat) {
      const lbl = checkedCat.closest("label")?.textContent?.trim();
      if (lbl) category = lbl;
    }
    return { postId, postType, postTitle, category };
  }

  function updateDestBanner() {
    const banner = backdrop?.querySelector("#opb-dest-banner");
    if (!banner) return;
    const ctx = getPostContext();
    const base = String(cfg.basePath || "/blog-images").replace(/\/+$/, "");
    const typeDir = String(cfg.typeDir || ctx.postType || "posts").replace(/^\/+|\/+$/g, "");
    const uploadBase = cfg.splitPostType && cfg.pathRule !== "custom" ? `${base}/${typeDir}/` : `${base}/`;
    const catChip = ctx.category ? `<span>分类：<code>${escapeHtml(ctx.category)}</code></span>` : "";
    banner.innerHTML =
      `<span>上传目录：<code>${escapeHtml(uploadBase)}</code></span>` +
      `<span>类型：<code>${escapeHtml(ctx.postType)}</code></span>` +
      catChip;
  }

  let backdrop, queueBox, statusEl, galleryBox, pathDisplay, gallerySelBar;
  let activeTab = "upload";
  let queue = [];
  let galleryItems = [];
  let gallerySelected = new Map();
  let gallerySearch = "";
  let onInsertCallback = null;
  let insertAsGallery = false;
  let uploading = false;

  const state = {
    compress: !!cfg.compressEnabled,
    watermark: !!(cfg.watermark && cfg.watermark.enabled),
    format: cfg.outputFormat || "webp",
    quality: Number(cfg.quality) || 82,
    maxWidth: Number(cfg.maxWidth) || 1920,
    browsePath: cfg.basePath || "/blog-images"
  };

  function setStatus(msg, kind = "") {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.className = "opb-status" + (kind ? " is-" + kind : "");
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  async function copyToClipboard(text, btn = null) {
    if (!text) return;
    if (window.OPBToast) {
      await window.OPBToast.copy(text, "已复制直链", btn);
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
  }

  function clearQueue() {
    queue.forEach((it) => { if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl); });
    queue = [];
    renderQueue();
  }

  function defaultInsert(items, asGallery = false) {
    if (!items.length) return;
    if (window.wp?.data?.dispatch?.("core/block-editor") && window.wp?.blocks?.createBlock) {
      const dispatch = window.wp.data.dispatch("core/block-editor");
      const imgBlocks = items.map((it) => window.wp.blocks.createBlock("core/image", { url: it.url, alt: it.alt || "" }));
      if (asGallery && items.length > 0) {
        const galleryBlock = window.wp.blocks.createBlock("core/gallery", { linkTo: "none" }, imgBlocks);
        dispatch.insertBlocks(galleryBlock);
      } else {
        dispatch.insertBlocks(imgBlocks);
      }
      return;
    }
    const html = items.map((it) => `<img src="${escapeHtml(it.url)}" alt="${escapeHtml(it.alt || "")}"${cfg.lazyLoad ? ' loading="lazy"' : ""}>`).join("\n");
    if (typeof window.send_to_editor === "function") {
      window.send_to_editor(html);
    } else {
      const ta = document.getElementById("content");
      if (ta) {
        const start = ta.selectionStart || 0;
        ta.value = ta.value.slice(0, start) + html + ta.value.slice(ta.selectionEnd || start);
      }
    }
  }

  function buildModal() {
    if (backdrop) return;
    backdrop = document.createElement("div");
    backdrop.className = "opb-modal-backdrop";
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <div class="opb-modal" role="dialog" aria-modal="true" aria-label="OpenList Photo Bed">
        <div class="opb-modal-head">
          <strong>OpenList Photo Bed</strong>
          <div class="opb-tabs">
            <button type="button" class="opb-tab is-active" data-opb-tab="upload">上传图片</button>
            <button type="button" class="opb-tab" data-opb-tab="browse">已传图库</button>
          </div>
          <button type="button" class="opb-close" aria-label="关闭">×</button>
        </div>
        <div class="opb-modal-body">
          <div data-opb-pane="upload">
            <div class="opb-dest-banner" id="opb-dest-banner"></div>
            <div class="opb-controls">
              <div class="opb-ctrl-toggles">
                <label class="opb-ctrl-check"><input type="checkbox" id="opb-m-compress"><span>本地压缩</span></label>
                <label class="opb-ctrl-check"><input type="checkbox" id="opb-m-watermark"><span>自动水印</span></label>
              </div>
              <div class="opb-ctrl-fields">
                <label class="opb-ctrl-item opb-ctrl-item--fmt">
                  <span>格式</span>
                  <select id="opb-m-format">
                    <option value="webp">WebP</option>
                    <option value="avif">AVIF</option>
                    <option value="jpeg">JPEG</option>
                    <option value="png">PNG</option>
                    <option value="original">原格式</option>
                  </select>
                </label>
                <label class="opb-ctrl-item opb-ctrl-item--maxw">
                  <span>最大宽度</span>
                  <span class="opb-ctrl-numwrap"><input type="number" id="opb-m-maxw" min="0" max="8192"><em>px</em></span>
                </label>
                <label class="opb-ctrl-item opb-ctrl-item--quality">
                  <span>质量</span>
                  <input type="range" id="opb-m-quality" min="10" max="100" step="1">
                  <strong id="opb-m-qval"></strong>
                </label>
              </div>
            </div>
            <label class="opb-dropzone" id="opb-dropzone">
              <input type="file" id="opb-file-input" accept="image/*" multiple>
              <strong>点击选择图片，或拖拽文件至此处（支持Ctrl+V粘贴）</strong>
              <span>单文件上限${cfg.maxSizeMb || 10}MB · 自动转换为纯英文路径</span>
            </label>
            <div class="opb-queue" id="opb-queue"></div>
          </div>
          <div data-opb-pane="browse" hidden>
            <div class="opb-browser-bar">
              <button type="button" class="opb-btn" id="opb-dir-up">返回上级</button>
              <input type="text" id="opb-dir-path" value="${escapeHtml(state.browsePath)}" readonly>
              <input type="search" id="opb-dir-search" class="opb-dir-search" placeholder="筛选文件名…">
              <button type="button" class="opb-btn" id="opb-dir-mkdir">+ 新建</button>
              <button type="button" class="opb-btn opb-btn--primary" id="opb-dir-go">刷新</button>
              ${cfg.galleryUrl ? `<a class="opb-btn" href="${escapeHtml(cfg.galleryUrl)}" target="_blank">文件管理</a>` : ""}
            </div>
            <div class="opb-fm-batch" id="opb-modal-selbar" hidden>
              <span id="opb-modal-selcount">已选0张</span>
              <div class="opb-fm-batch-acts">
                <button type="button" class="opb-btn opb-btn--primary" id="opb-modal-ins-sel">批量插入</button>
                <button type="button" class="opb-btn" id="opb-modal-ins-gal">插入为图集</button>
                <button type="button" class="opb-btn" id="opb-modal-clr-sel">清空选择</button>
              </div>
            </div>
            <div class="opb-gallery" id="opb-gallery"></div>
          </div>
        </div>
        <div class="opb-modal-foot">
          <span class="opb-status" id="opb-status">${cfg.configured ? "就绪" : "尚未完成初始化，请先前往设置页面配置"}</span>
          <div class="opb-foot-actions">
            ${cfg.configured ? "" : `<a class="opb-btn" href="${escapeHtml(cfg.settingsUrl || "#")}" target="_blank">打开设置</a>`}
            <button type="button" class="opb-btn" id="opb-clear-btn">清空队列</button>
            <button type="button" class="opb-btn opb-btn--primary" id="opb-upload-all">上传并插入</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    queueBox = backdrop.querySelector("#opb-queue");
    statusEl = backdrop.querySelector("#opb-status");
    galleryBox = backdrop.querySelector("#opb-gallery");
    pathDisplay = backdrop.querySelector("#opb-dir-path");
    gallerySelBar = backdrop.querySelector("#opb-modal-selbar");

    const cCompress = backdrop.querySelector("#opb-m-compress");
    const cWatermark = backdrop.querySelector("#opb-m-watermark");
    const cFormat = backdrop.querySelector("#opb-m-format");
    const cQuality = backdrop.querySelector("#opb-m-quality");
    const cQval = backdrop.querySelector("#opb-m-qval");
    const cMaxW = backdrop.querySelector("#opb-m-maxw");

    cCompress.checked = state.compress;
    cWatermark.checked = state.watermark;
    cFormat.value = state.format;
    cQuality.value = String(state.quality);
    cQval.textContent = state.quality + "%";
    cMaxW.value = String(state.maxWidth);

    const repreview = () => {
      state.compress = cCompress.checked;
      state.watermark = cWatermark.checked;
      state.format = cFormat.value;
      state.quality = Number(cQuality.value) || 82;
      cQval.textContent = state.quality + "%";
      state.maxWidth = Number(cMaxW.value) || 0;
      queue.forEach((item) => {
        if (item.status === "pending") prepareItem(item);
      });
    };
    [cCompress, cWatermark, cFormat, cQuality, cMaxW].forEach((el) => el.addEventListener("change", repreview));
    cQuality.addEventListener("input", () => { cQval.textContent = cQuality.value + "%"; });

    backdrop.querySelector(".opb-close").addEventListener("click", closeModal);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (!backdrop.hidden && e.key === "Escape") closeModal();
    });

    backdrop.querySelectorAll("[data-opb-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.opbTab));
    });

    const dz = backdrop.querySelector("#opb-dropzone");
    const fileInput = backdrop.querySelector("#opb-file-input");
    fileInput.addEventListener("change", () => {
      addFiles([...fileInput.files]);
      fileInput.value = "";
    });
    dz.addEventListener("dragover", (e) => {
      e.preventDefault();
      dz.classList.add("is-drag");
    });
    dz.addEventListener("dragleave", () => dz.classList.remove("is-drag"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("is-drag");
      if (e.dataTransfer?.files?.length) addFiles([...e.dataTransfer.files]);
    });

    document.addEventListener("paste", (e) => {
      if (backdrop.hidden || activeTab !== "upload") return;
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
      if (files.length) {
        e.preventDefault();
        addFiles(files);
      }
    });

    backdrop.querySelector("#opb-clear-btn").addEventListener("click", () => {
      clearQueue();
      setStatus("已清空");
    });

    backdrop.querySelector("#opb-upload-all").addEventListener("click", uploadAllAndInsert);
    backdrop.querySelector("#opb-dir-go").addEventListener("click", () => loadGallery(state.browsePath, true));
    backdrop.querySelector("#opb-dir-search").addEventListener("input", (e) => {
      gallerySearch = e.target.value || "";
      renderGalleryTiles();
    });
    backdrop.querySelector("#opb-dir-mkdir").addEventListener("click", async () => {
      const name = window.prompt("输入新建文件夹名称（中文将自动转为拼音）：", "");
      if (!name || !name.trim()) return;
      try {
        const fd = new URLSearchParams({ action: "opb_gallery_mkdir", nonce: cfg.nonce, parent: state.browsePath, name: name.trim() });
        const r = await fetch(cfg.ajaxUrl, { method: "POST", credentials: "same-origin", body: fd });
        const j = await r.json();
        if (!r.ok || !j.success) throw new Error(j.data?.message || "创建失败");
        setStatus(`已创建目录：${j.data.name}`, "ok");
        loadGallery(state.browsePath, true);
      } catch (err) {
        setStatus(err.message || "创建失败", "err");
      }
    });
    backdrop.querySelector("#opb-modal-ins-sel").addEventListener("click", () => {
      const items = Array.from(gallerySelected.values());
      if (items.length) insertAndClose(items, false);
    });
    backdrop.querySelector("#opb-modal-ins-gal").addEventListener("click", () => {
      const items = Array.from(gallerySelected.values());
      if (items.length) insertAndClose(items, true);
    });
    backdrop.querySelector("#opb-modal-clr-sel").addEventListener("click", () => {
      gallerySelected.clear();
      renderGalleryTiles();
    });
    backdrop.querySelector("#opb-dir-up").addEventListener("click", () => {
      const base = (cfg.basePath || "/").replace(/\/+$/, "") || "/";
      const cur = (state.browsePath || base).replace(/\/+$/, "");
      if (cur === base || cur.length <= base.length) return;
      const parent = cur.slice(0, cur.lastIndexOf("/")) || base;
      loadGallery(parent.startsWith(base) ? parent : base);
    });
  }

  function switchTab(tab) {
    activeTab = tab;
    backdrop.querySelectorAll("[data-opb-tab]").forEach((b) => b.classList.toggle("is-active", b.dataset.opbTab === tab));
    backdrop.querySelectorAll("[data-opb-pane]").forEach((p) => { p.hidden = p.dataset.opbPane !== tab; });
    backdrop.querySelector("#opb-upload-all").hidden = tab !== "upload";
    backdrop.querySelector("#opb-clear-btn").hidden = tab !== "upload";
    if (tab === "browse") loadGallery(state.browsePath);
  }

  async function prepareItem(item) {
    item.preparing = true;
    renderQueue();
    try {
      const wmCfg = cfg.watermark ? { ...cfg.watermark, enabled: state.watermark } : null;
      const meta = { siteName: cfg.siteName || "", authorName: cfg.authorName || "" };
      const res = window.OPBWatermark
        ? await window.OPBWatermark.processImage(item.file, {
            compress: state.compress,
            format: state.format,
            quality: state.quality,
            maxWidth: state.maxWidth,
            preserveGifSvg: cfg.preserveGifSvg !== false
          }, wmCfg, meta)
        : { blob: item.file, name: item.file.name, compressed: false, watermarked: false };
      item.blob = res.blob;
      item.outName = res.name;
      item.outSize = res.blob.size;
      item.compressed = res.compressed;
      item.watermarked = !!res.watermarked;
    } catch {
      item.blob = item.file;
      item.outName = item.file.name;
      item.outSize = item.file.size;
      item.compressed = false;
      item.watermarked = false;
    } finally {
      item.preparing = false;
      renderQueue();
    }
  }

  function addFiles(files) {
    let skipped = 0;
    let added = 0;
    for (const file of files) {
      if (!file.type.startsWith("image/")) { skipped++; continue; }
      added++;
      const item = {
        id: Math.random().toString(36).slice(2, 10),
        file,
        blob: file,
        outName: file.name,
        outSize: file.size,
        alt: file.name.replace(/\.[^.]+$/, ""),
        thumbUrl: URL.createObjectURL(file),
        status: "pending",
        error: "",
        uploaded: null,
        preparing: false
      };
      queue.push(item);
      prepareItem(item);
    }
    if (skipped) setStatus(`已忽略${skipped}个非图片文件`, "err");
    else if (added) setStatus(`已添加${added}张图片`);
    renderQueue();
  }

  function renderQueue() {
    if (!queueBox) return;
    queueBox.innerHTML = "";
    const maxBytes = Math.round((Number(cfg.maxSizeMb) || 10) * 1048576);
    for (const item of queue) {
      const row = document.createElement("div");
      row.className = "opb-item";
      const ratio = item.file.size > 0 ? Math.round((1 - item.outSize / item.file.size) * 100) : 0;
      const tooBig = item.outSize > maxBytes;
      const saveTag = item.preparing
        ? "<span>压缩中…</span>"
        : item.compressed && ratio > 0
          ? `<span class="opb-save-pill">${formatBytes(item.file.size)} → ${formatBytes(item.outSize)} (-${ratio}%)</span>`
          : `<span>${formatBytes(item.outSize)}</span>`;
      const stateTag = item.status === "uploading"
        ? "<span>上传中…</span>"
        : item.status === "done"
          ? `<span class="opb-save-pill">已上传</span>`
          : item.status === "error"
            ? `<span style="color:#dc2626">${escapeHtml(item.error)}</span>`
            : tooBig
              ? `<span style="color:#dc2626">超出${cfg.maxSizeMb}MB限制</span>`
              : "";

      row.innerHTML = `
        <img src="${item.thumbUrl}" alt="">
        <div class="opb-item-meta">
          <div class="opb-item-name">${escapeHtml(item.outName)}</div>
          <div class="opb-item-info">${saveTag}${stateTag}</div>
          <input class="opb-item-alt" type="text" placeholder="替代文本（Alt，可选）" value="${escapeHtml(item.alt)}">
        </div>
        <div class="opb-item-actions"></div>
      `;
      row.querySelector(".opb-item-alt").addEventListener("input", (e) => { item.alt = e.target.value; });
      const acts = row.querySelector(".opb-item-actions");
      if (item.status === "done" && item.uploaded) {
        const ins = document.createElement("button");
        ins.type = "button";
        ins.className = "opb-btn opb-btn--primary";
        ins.textContent = "插入";
        ins.addEventListener("click", () => { insertAndClose([item.uploaded]); });
        const cp = document.createElement("button");
        cp.type = "button";
        cp.className = "opb-btn";
        cp.textContent = "复制直链";
        cp.addEventListener("click", () => {
          copyToClipboard(item.uploaded.url, cp);
          setStatus("直链已复制：" + item.uploaded.url, "ok");
        });
        acts.append(ins, cp);
      } else {
        if (window.OPBImageEditor && item.file) {
          const edBtn = document.createElement("button");
          edBtn.type = "button";
          edBtn.className = "opb-btn";
          edBtn.textContent = "编辑";
          edBtn.disabled = uploading;
          edBtn.addEventListener("click", async () => {
            const edited = await window.OPBImageEditor.open({
              src: item.blob || item.file,
              name: item.outName || item.file.name,
              mode: "local",
              defaultFormat: state.format === "original" ? "webp" : state.format,
              defaultQuality: state.quality
            });
            if (!edited) return;
            if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
            item.blob = edited.blob;
            item.file = new File([edited.blob], edited.name, { type: edited.blob.type || "image/webp" });
            item.outName = edited.name;
            item.outSize = edited.blob.size;
            item.compressed = true;
            item.thumbUrl = URL.createObjectURL(edited.blob);
            renderQueue();
            setStatus(`已应用编辑：${edited.name} (${edited.width}×${edited.height})`, "ok");
          });
          acts.append(edBtn);
        }
        const del = document.createElement("button");
        del.type = "button";
        del.className = "opb-btn opb-btn--danger";
        del.textContent = "移除";
        del.disabled = uploading;
        del.addEventListener("click", () => {
          URL.revokeObjectURL(item.thumbUrl);
          queue = queue.filter((q) => q.id !== item.id);
          renderQueue();
        });
        acts.append(del);
      }
      queueBox.appendChild(row);
    }
  }

  async function uploadSingle(item) {
    if (item.preparing) await prepareItem(item);
    const maxMb = Number(cfg.maxSizeMb) || 10;
    const maxBytes = Math.round(maxMb * 1048576);
    if (item.outSize > maxBytes) {
      item.status = "error";
      item.error = `文件（${formatBytes(item.outSize)}）超出${maxMb}MB上限，可调低压缩质量，或前往「OpenList图床 → 图床设置」调大单文件上限`;
      renderQueue();
      window.OPBToast?.show("文件超过大小上限", "err", item.error);
      return null;
    }
    item.status = "uploading";
    item.error = "";
    renderQueue();
    const ctx = getPostContext();
    const fd = new FormData();
    fd.append("action", "opb_upload");
    fd.append("nonce", cfg.nonce);
    fd.append("post_id", String(ctx.postId));
    fd.append("post_type", ctx.postType);
    fd.append("post_title", ctx.postTitle);
    fd.append("category", ctx.category);
    fd.append("alt", item.alt);
    fd.append("file", item.blob, item.outName);
    try {
      const res = await fetch(cfg.ajaxUrl, { method: "POST", credentials: "same-origin", body: fd });
      let data = null;
      try {
        data = await res.json();
      } catch {
        throw new Error(res.status === 413 ? "文件超过服务器上传限制（HTTP 413），请开启压缩或调大服务器限制" : `服务器返回异常（HTTP ${res.status}）`);
      }
      if (!res.ok || !data.success) throw new Error(data.data?.message || "上传失败");
      item.status = "done";
      item.uploaded = data.data;
      renderQueue();
      return data.data;
    } catch (err) {
      item.status = "error";
      item.error = err.message || "上传失败";
      renderQueue();
      window.OPBToast?.show("上传失败", "err", item.error);
      return null;
    }
  }

  async function uploadAllAndInsert() {
    if (uploading) return;
    if (!queue.length) {
      setStatus("请先选择图片", "err");
      return;
    }
    const btn = backdrop.querySelector("#opb-upload-all");
    uploading = true;
    btn.disabled = true;
    setStatus("正在上传至OpenList…");
    const inserted = [];
    for (const item of queue) {
      if (item.status === "done" && item.uploaded) {
        inserted.push(item.uploaded);
        continue;
      }
      const res = await uploadSingle(item);
      if (res) inserted.push(res);
    }
    uploading = false;
    btn.disabled = false;
    if (inserted.length) {
      setStatus(`已上传并插入${inserted.length}张图片`, "ok");
      insertAndClose(inserted);
    } else {
      setStatus("上传失败，请查看错误提示", "err");
    }
  }

  function syncGallerySelBar() {
    if (!gallerySelBar) return;
    const n = gallerySelected.size;
    gallerySelBar.hidden = n === 0;
    const cnt = backdrop?.querySelector("#opb-modal-selcount");
    if (cnt) cnt.textContent = `已选${n}张`;
    const galBtn = backdrop?.querySelector("#opb-modal-ins-gal");
    if (galBtn) galBtn.hidden = !!onInsertCallback || !window.wp?.blocks?.createBlock;
  }

  function renderGalleryTiles() {
    if (!galleryBox) return;
    syncGallerySelBar();
    const q = gallerySearch.trim().toLowerCase();
    const items = galleryItems.filter((it) => !q || it.name.toLowerCase().includes(q));
    galleryBox.innerHTML = "";
    if (!items.length) {
      galleryBox.innerHTML = `<div style="grid-column:1/-1;padding:24px;text-align:center;color:#64748b">${q ? "未匹配到符合条件的文件" : "当前目录为空"}</div>`;
      return;
    }
    for (const it of items) {
      const tile = document.createElement("div");
      const sel = !it.is_dir && gallerySelected.has(it.path);
      tile.className = "opb-tile" + (sel ? " is-selected" : "");
      if (it.is_dir) {
        tile.innerHTML = `<div class="opb-tile-thumb"><span class="opb-tile-dir">📁</span></div><div class="opb-tile-body"><div class="opb-tile-name" title="${escapeHtml(it.name)}">${escapeHtml(it.name)}</div><div class="opb-tile-acts"><button type="button" class="opb-btn">打开</button></div></div>`;
        const openDir = () => loadGallery(it.path, false);
        tile.querySelector(".opb-tile-thumb").addEventListener("click", openDir);
        tile.querySelector("button").addEventListener("click", openDir);
      } else {
        const previewSrc = it.thumb || it.url;
        const editBtn = window.OPBImageEditor ? `<button type="button" class="opb-btn" data-a="ed">编辑</button>` : "";
        const delBtn = cfg.canDelete ? `<button type="button" class="opb-btn opb-btn--danger" data-a="del">删除</button>` : "";
        tile.innerHTML = `<label class="opb-tile-chkwrap"><input type="checkbox" class="opb-tile-chk" ${sel ? "checked" : ""}></label><div class="opb-tile-thumb"><img src="${escapeHtml(previewSrc)}" alt="" loading="lazy"></div><div class="opb-tile-body"><div class="opb-tile-name" title="${escapeHtml(it.name)}">${escapeHtml(it.name)}</div><div class="opb-tile-acts"><button type="button" class="opb-btn opb-btn--primary" data-a="ins">插入</button>${editBtn}<button type="button" class="opb-btn" data-a="cp">链接</button>${delBtn}</div></div>`;
        const payload = { url: it.url, alt: it.name.replace(/\.[^.]+$/, ""), path: it.path };
        const doInsert = () => insertAndClose([payload], insertAsGallery);
        tile.querySelector(".opb-tile-chk").addEventListener("change", (e) => {
          if (e.target.checked) gallerySelected.set(it.path, payload);
          else gallerySelected.delete(it.path);
          tile.classList.toggle("is-selected", e.target.checked);
          syncGallerySelBar();
        });
        tile.querySelector(".opb-tile-thumb").addEventListener("click", doInsert);
        tile.querySelector('[data-a="ins"]').addEventListener("click", doInsert);
        tile.querySelector('[data-a="cp"]').addEventListener("click", (e) => {
          copyToClipboard(it.url, e.currentTarget);
          setStatus("已复制直链：" + it.url, "ok");
        });
        tile.querySelector('[data-a="ed"]')?.addEventListener("click", async () => {
          const readQ = new URLSearchParams({ action: "opb_read_image", nonce: cfg.nonce, path: it.path });
          const edited = await window.OPBImageEditor.open({
            src: `${cfg.ajaxUrl}?${readQ.toString()}`,
            name: it.name,
            mode: "remote",
            canOverwrite: !!cfg.canDelete,
            defaultFormat: cfg.outputFormat || "webp",
            defaultQuality: cfg.quality || 82
          });
          if (!edited) return;
          setStatus("正在保存编辑后的图片…");
          const fd = new FormData();
          fd.append("action", "opb_upload");
          fd.append("nonce", cfg.nonce);
          fd.append("file", edited.blob, edited.name);
          fd.append("target_dir", state.browsePath);
          if (edited.overwrite) fd.append("overwrite_name", it.name);
          const r = await fetch(cfg.ajaxUrl, { method: "POST", credentials: "same-origin", body: fd });
          const j = await r.json();
          if (r.ok && j.success) {
            setStatus(`已保存：${j.data.filename}`, "ok");
            loadGallery(state.browsePath, true);
          } else {
            setStatus(j.data?.message || "保存失败", "err");
          }
        });
        tile.querySelector('[data-a="del"]')?.addEventListener("click", async () => {
          if (!window.confirm(`确认删除文件${it.name}？此操作不可撤销。`)) return;
          const df = new URLSearchParams({ action: "opb_delete", nonce: cfg.nonce, dir: state.browsePath, name: it.name });
          const r = await fetch(cfg.ajaxUrl, { method: "POST", credentials: "same-origin", body: df });
          const j = await r.json();
          if (r.ok && j.success) {
            gallerySelected.delete(it.path);
            galleryItems = galleryItems.filter((x) => x.path !== it.path);
            renderGalleryTiles();
            setStatus(`已删除${it.name}`, "ok");
          } else {
            setStatus(j.data?.message || "删除失败", "err");
          }
        });
      }
      galleryBox.appendChild(tile);
    }
  }

  async function loadGallery(path, refresh = false) {
    state.browsePath = path || cfg.basePath || "/blog-images";
    if (pathDisplay) pathDisplay.value = state.browsePath;
    galleryBox.innerHTML = `<div style="grid-column:1/-1;padding:24px;text-align:center;color:#64748b">正在加载目录…</div>`;
    try {
      const fd = new URLSearchParams({ action: "opb_list", nonce: cfg.nonce, path: state.browsePath, refresh: refresh ? "1" : "0" });
      const res = await fetch(cfg.ajaxUrl, { method: "POST", credentials: "same-origin", body: fd });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.data?.message || "加载目录失败");
      state.browsePath = data.data.path || state.browsePath;
      if (pathDisplay) pathDisplay.value = state.browsePath;
      galleryItems = data.data.items || [];
      setStatus(`${state.browsePath}（共${galleryItems.length}项）`);
      renderGalleryTiles();
    } catch (err) {
      galleryBox.innerHTML = `<div style="grid-column:1/-1;padding:24px;text-align:center;color:#dc2626">${escapeHtml(err.message || "加载目录失败")}</div>`;
      setStatus(err.message || "加载目录失败", "err");
    }
  }

  function insertAndClose(items, asGallery = false) {
    if (typeof onInsertCallback === "function") onInsertCallback(items);
    else defaultInsert(items, asGallery || insertAsGallery);
    closeModal();
  }

  function openModal(insertFn = null, opts = {}) {
    buildModal();
    onInsertCallback = insertFn;
    insertAsGallery = !!opts.asGallery;
    gallerySelected.clear();
    backdrop.hidden = false;
    updateDestBanner();
    switchTab(opts.tab === "browse" ? "browse" : "upload");
  }

  function closeModal() {
    if (backdrop) backdrop.hidden = true;
    onInsertCallback = null;
    insertAsGallery = false;
  }

  window.OpenListPhotoBed = {
    open: openModal,
    processImage: (file, opts, wmCfg, meta) =>
      window.OPBWatermark
        ? window.OPBWatermark.processImage(file, opts, wmCfg, meta)
        : Promise.resolve({ blob: file, name: file.name, compressed: false, watermarked: false })
  };

  document.addEventListener("click", (e) => {
    const trigger = e.target.closest(".opb-open-trigger");
    if (!trigger) return;
    e.preventDefault();
    openModal(null);
  });

  if (window.wp?.hooks?.addFilter && window.wp?.element && window.wp?.blockEditor && window.wp?.components && window.wp?.compose) {
    const { addFilter } = window.wp.hooks;
    const { createElement: h, Fragment } = window.wp.element;
    const { BlockControls, InspectorControls } = window.wp.blockEditor;
    const { ToolbarGroup, ToolbarButton, PanelBody, Button } = window.wp.components;
    const { createHigherOrderComponent } = window.wp.compose;

    const IMAGE_BLOCKS = new Set(["core/image", "core/gallery", "core/cover", "core/media-text"]);

    const withOpenListButton = createHigherOrderComponent((BlockEdit) => {
      return (props) => {
        if (!IMAGE_BLOCKS.has(props.name)) {
          return h(BlockEdit, props);
        }
        const isGallery = props.name === "core/gallery";
        const handleOpen = (tab = "upload") => {
          openModal((items) => {
            if (!items.length) return;
            const first = items[0];
            if (props.name === "core/image") {
              props.setAttributes({ url: first.url, alt: first.alt || props.attributes.alt || "", id: undefined });
              if (items.length > 1 && window.wp?.data?.dispatch?.("core/block-editor") && window.wp?.blocks?.createBlock) {
                const extra = items.slice(1).map((it) => window.wp.blocks.createBlock("core/image", { url: it.url, alt: it.alt || "" }));
                window.wp.data.dispatch("core/block-editor").insertBlocks(extra);
              }
            } else if (isGallery && window.wp?.data?.dispatch?.("core/block-editor") && window.wp?.blocks?.createBlock) {
              const inner = items.map((it) => window.wp.blocks.createBlock("core/image", { url: it.url, alt: it.alt || "" }));
              window.wp.data.dispatch("core/block-editor").insertBlocks(inner, undefined, props.clientId);
            } else if (props.name === "core/cover") {
              props.setAttributes({ url: first.url, alt: first.alt || props.attributes.alt || "", backgroundType: "image", id: undefined });
            } else if (props.name === "core/media-text") {
              props.setAttributes({ mediaUrl: first.url, mediaType: "image", mediaAlt: first.alt || props.attributes.mediaAlt || "", mediaId: undefined });
            }
          }, { tab, asGallery: isGallery });
        };

        return h(
          Fragment,
          null,
          h(
            BlockControls,
            { group: "other" },
            h(
              ToolbarGroup,
              null,
              h(ToolbarButton, {
                icon: "cloud-upload",
                label: isGallery ? "从OpenList批量添加画廊图片" : "上传图片到OpenList",
                onClick: () => handleOpen("upload")
              }, "OpenList")
            )
          ),
          InspectorControls && PanelBody && Button
            ? h(
                InspectorControls,
                null,
                h(
                  PanelBody,
                  { title: "OpenList图床", initialOpen: true },
                  h("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } },
                    h(Button, { variant: "primary", onClick: () => handleOpen("upload") }, isGallery ? "上传并添加到画廊" : "上传图片到OpenList"),
                    h(Button, { variant: "secondary", onClick: () => handleOpen("browse") }, "从OpenList图库选择")
                  )
                )
              )
            : null,
          h(BlockEdit, props)
        );
      };
    }, "withOpenListButton");

    addFilter("editor.BlockEdit", "openlist-photo-bed/image-upload-button", withOpenListButton);

    const PanelComp = window.wp?.editor?.PluginDocumentSettingPanel || window.wp?.editPost?.PluginDocumentSettingPanel;
    if (window.wp?.plugins?.registerPlugin && PanelComp && Button) {
      window.wp.plugins.registerPlugin("openlist-photo-bed-sidebar", {
        render: () => h(
          PanelComp,
          { name: "openlist-photo-bed-panel", title: "OpenList图床" },
          h("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } },
            h(Button, { variant: "primary", onClick: () => openModal(null, { asGallery: false }) }, "上传 / 插入图片"),
            h(Button, { variant: "secondary", onClick: () => openModal(null, { asGallery: true }) }, "批量上传 / 插入画廊"),
            h(Button, { variant: "tertiary", onClick: () => openModal(null, { tab: "browse", asGallery: false }) }, "从已传图库选择")
          )
        )
      });
    }
  }
})();
