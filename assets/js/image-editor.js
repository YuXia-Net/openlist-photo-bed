(() => {
  "use strict";

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  let avifOk = null;
  function checkAvif() {
    if (avifOk !== null) return Promise.resolve(avifOk);
    return new Promise((res) => {
      try {
        const c = document.createElement("canvas");
        c.width = 2; c.height = 2;
        c.toBlob((b) => { avifOk = !!b && b.type === "image/avif"; res(avifOk); }, "image/avif", 0.6);
      } catch {
        avifOk = false; res(false);
      }
    });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const isBlob = src instanceof Blob;
      const url = isBlob ? URL.createObjectURL(src) : String(src);
      const img = new Image();
      if (!isBlob && /^https?:\/\//i.test(url)) img.crossOrigin = "anonymous";
      img.onload = () => resolve({ img, revoke: isBlob ? () => URL.revokeObjectURL(url) : () => {} });
      img.onerror = () => {
        if (isBlob) URL.revokeObjectURL(url);
        reject(new Error("图片加载失败，请检查文件是否损坏或网络是否正常。"));
      };
      img.src = url;
    });
  }

  function open(opts = {}) {
    return new Promise((resolve) => {
      const mode = opts.mode === "remote" ? "remote" : "local";
      const origName = String(opts.name || "image.webp");
      const canOverwrite = !!opts.canOverwrite;
      const defaultFmt = ["webp", "jpeg", "png", "avif"].includes(opts.defaultFormat) ? opts.defaultFormat : "webp";
      const defaultQuality = Math.max(10, Math.min(100, Number(opts.defaultQuality) || 85));

      const state = {
        img: null,
        revoke: () => {},
        rotate: 0,
        flipH: false,
        flipV: false,
        brightness: 100,
        contrast: 100,
        saturate: 100,
        cropEnabled: false,
        aspect: 0,
        crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
        outW: 0,
        outH: 0,
        lockRatio: true,
        wmText: "",
        wmPos: "br",
        wmOpacity: 45,
        format: defaultFmt,
        quality: defaultQuality,
        saveMode: "new"
      };

      const backdrop = document.createElement("div");
      backdrop.className = "opb-modal-backdrop opb-ie-backdrop";
      backdrop.innerHTML = `
        <div class="opb-modal opb-ie-modal" role="dialog" aria-modal="true" aria-label="图片编辑">
          <div class="opb-modal-head">
            <strong>图片编辑</strong>
            <span class="opb-ie-dim" id="opb-ie-dim">加载中…</span>
            <button type="button" class="opb-close" id="opb-ie-close" aria-label="关闭">×</button>
          </div>
          <div class="opb-ie-body">
            <div class="opb-ie-stage" id="opb-ie-stage">
              <div class="opb-ie-canvas-wrap" id="opb-ie-wrap">
                <canvas id="opb-ie-canvas"></canvas>
                <div class="opb-ie-crop" id="opb-ie-crop" hidden>
                  <span class="opb-ie-grid"></span>
                  <span class="opb-ie-handle" data-h="nw"></span>
                  <span class="opb-ie-handle" data-h="ne"></span>
                  <span class="opb-ie-handle" data-h="sw"></span>
                  <span class="opb-ie-handle" data-h="se"></span>
                </div>
              </div>
              <div class="opb-ie-loading" id="opb-ie-loading">正在加载图片…</div>
            </div>
            <aside class="opb-ie-panel">
              <div class="opb-ie-tabs" role="tablist">
                <button type="button" class="opb-ie-tab is-active" data-ietab="crop">裁剪与旋转</button>
                <button type="button" class="opb-ie-tab" data-ietab="adjust">色彩调节</button>
                <button type="button" class="opb-ie-tab" data-ietab="size">尺寸与水印</button>
              </div>
              <div class="opb-ie-pane" data-iepane="crop">
                <div class="opb-ie-sec">
                  <span class="opb-ie-label">裁剪比例</span>
                  <div class="opb-ie-chips" id="opb-ie-ratios">
                    <button type="button" class="opb-ie-chip is-active" data-ratio="off">不裁剪</button>
                    <button type="button" class="opb-ie-chip" data-ratio="free">自由</button>
                    <button type="button" class="opb-ie-chip" data-ratio="1">1:1</button>
                    <button type="button" class="opb-ie-chip" data-ratio="1.7778">16:9</button>
                    <button type="button" class="opb-ie-chip" data-ratio="1.3333">4:3</button>
                    <button type="button" class="opb-ie-chip" data-ratio="1.5">3:2</button>
                  </div>
                </div>
                <div class="opb-ie-sec">
                  <span class="opb-ie-label">旋转与翻转</span>
                  <div class="opb-ie-btnrow">
                    <button type="button" class="opb-btn" data-ieact="rotL">↺ 左转90°</button>
                    <button type="button" class="opb-btn" data-ieact="rotR">↻ 右转90°</button>
                    <button type="button" class="opb-btn" data-ieact="flipH">⇄ 水平翻转</button>
                    <button type="button" class="opb-btn" data-ieact="flipV">⇅ 垂直翻转</button>
                  </div>
                </div>
              </div>
              <div class="opb-ie-pane" data-iepane="adjust" hidden>
                <div class="opb-ie-sec">
                  <label class="opb-ie-slider"><span>亮度 <b id="opb-ie-vb">100%</b></span><input type="range" id="opb-ie-b" min="50" max="150" value="100"></label>
                  <label class="opb-ie-slider"><span>对比度 <b id="opb-ie-vc">100%</b></span><input type="range" id="opb-ie-c" min="50" max="150" value="100"></label>
                  <label class="opb-ie-slider"><span>饱和度 <b id="opb-ie-vs">100%</b></span><input type="range" id="opb-ie-s" min="0" max="200" value="100"></label>
                </div>
              </div>
              <div class="opb-ie-pane" data-iepane="size" hidden>
                <div class="opb-ie-sec">
                  <span class="opb-ie-label">输出尺寸（像素）</span>
                  <div class="opb-ie-dims">
                    <input type="number" id="opb-ie-w" min="16" max="8192" placeholder="宽">
                    <span>×</span>
                    <input type="number" id="opb-ie-h" min="16" max="8192" placeholder="高">
                  </div>
                  <label class="opb-ie-check"><input type="checkbox" id="opb-ie-lock" checked> 锁定宽高比</label>
                </div>
                <div class="opb-ie-sec">
                  <span class="opb-ie-label">文字水印（可选）</span>
                  <input type="text" id="opb-ie-wm" placeholder="输入水印文字，留空则不添加">
                  <div class="opb-ie-wm-row">
                    <select id="opb-ie-wmpos">
                      <option value="br">右下角</option>
                      <option value="bl">左下角</option>
                      <option value="tr">右上角</option>
                      <option value="tl">左上角</option>
                      <option value="cc">居中</option>
                    </select>
                    <label>透明度 <input type="range" id="opb-ie-wmop" min="10" max="100" value="45"></label>
                  </div>
                </div>
              </div>
              <div class="opb-ie-export">
                <div class="opb-ie-exp-row">
                  <label>格式
                    <select id="opb-ie-fmt">
                      <option value="webp">WebP</option>
                      <option value="jpeg">JPEG</option>
                      <option value="png">PNG</option>
                      <option value="avif">AVIF</option>
                    </select>
                  </label>
                  <label>质量 <input type="range" id="opb-ie-q" min="10" max="100" value="${defaultQuality}"><b id="opb-ie-vq">${defaultQuality}%</b></label>
                </div>
                ${mode === "remote" ? `
                <div class="opb-ie-save-mode">
                  <label><input type="radio" name="opb_ie_sm" value="new" checked> 另存为新文件</label>
                  ${canOverwrite ? `<label><input type="radio" name="opb_ie_sm" value="overwrite"> 覆盖原文件</label>` : ""}
                </div>` : ""}
              </div>
            </aside>
          </div>
          <div class="opb-modal-foot">
            <button type="button" class="opb-btn" id="opb-ie-reset">重置全部</button>
            <div class="opb-foot-actions">
              <button type="button" class="opb-btn" id="opb-ie-cancel">取消</button>
              <button type="button" class="opb-btn opb-btn--primary" id="opb-ie-apply">${mode === "remote" ? "保存并上传" : "应用编辑"}</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(backdrop);

      const $ = (sel) => backdrop.querySelector(sel);
      const canvas = $("#opb-ie-canvas");
      const wrap = $("#opb-ie-wrap");
      const cropEl = $("#opb-ie-crop");
      const loadingEl = $("#opb-ie-loading");
      const dimEl = $("#opb-ie-dim");
      const wIn = $("#opb-ie-w");
      const hIn = $("#opb-ie-h");
      const lockIn = $("#opb-ie-lock");
      const fmtSel = $("#opb-ie-fmt");
      const qIn = $("#opb-ie-q");
      const qVal = $("#opb-ie-vq");
      fmtSel.value = state.format;

      let closed = false;
      function finish(val) {
        if (closed) return;
        closed = true;
        document.removeEventListener("keydown", onKey);
        state.revoke();
        backdrop.remove();
        resolve(val);
      }
      function onKey(e) {
        if (e.key === "Escape") finish(null);
      }
      document.addEventListener("keydown", onKey);

      function transformedSize() {
        if (!state.img) return { w: 0, h: 0 };
        const odd = Math.abs(state.rotate) % 180 === 90;
        return {
          w: odd ? state.img.naturalHeight : state.img.naturalWidth,
          h: odd ? state.img.naturalWidth : state.img.naturalHeight
        };
      }

      function croppedNaturalSize() {
        const ts = transformedSize();
        if (!state.cropEnabled) return ts;
        return {
          w: Math.max(1, Math.round(ts.w * state.crop.w)),
          h: Math.max(1, Math.round(ts.h * state.crop.h))
        };
      }

      function syncDimInputs(force) {
        const cs = croppedNaturalSize();
        if (!cs.w || !cs.h) return;
        if (force || !state.outW || !state.outH) {
          state.outW = cs.w;
          state.outH = cs.h;
        }
        wIn.value = String(state.outW);
        hIn.value = String(state.outH);
        dimEl.textContent = `${escapeHtml(origName)} · ${state.outW} × ${state.outH} px`;
      }

      function drawTransformedTo(targetCanvas, w, h, cropRect, includeWatermark) {
        targetCanvas.width = w;
        targetCanvas.height = h;
        const ctx = targetCanvas.getContext("2d");
        ctx.clearRect(0, 0, w, h);
        if (state.format === "jpeg") {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
        }
        const ts = transformedSize();
        const tmp = document.createElement("canvas");
        tmp.width = ts.w;
        tmp.height = ts.h;
        const tctx = tmp.getContext("2d");
        tctx.filter = `brightness(${state.brightness}%) contrast(${state.contrast}%) saturate(${state.saturate}%)`;
        tctx.translate(ts.w / 2, ts.h / 2);
        tctx.rotate((state.rotate * Math.PI) / 180);
        tctx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);
        tctx.drawImage(state.img, -state.img.naturalWidth / 2, -state.img.naturalHeight / 2);

        const sx = cropRect ? Math.round(ts.w * cropRect.x) : 0;
        const sy = cropRect ? Math.round(ts.h * cropRect.y) : 0;
        const sw = cropRect ? Math.max(1, Math.round(ts.w * cropRect.w)) : ts.w;
        const sh = cropRect ? Math.max(1, Math.round(ts.h * cropRect.h)) : ts.h;
        ctx.drawImage(tmp, sx, sy, sw, sh, 0, 0, w, h);

        if (includeWatermark && state.wmText.trim()) {
          const text = state.wmText.trim();
          const fontSize = Math.max(14, Math.round(Math.min(w, h) * 0.045));
          const pad = Math.max(12, Math.round(fontSize * 0.8));
          ctx.save();
          ctx.globalAlpha = Math.max(0.1, Math.min(1, state.wmOpacity / 100));
          ctx.font = `600 ${fontSize}px -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif`;
          ctx.fillStyle = "#ffffff";
          ctx.shadowColor = "rgba(0,0,0,0.65)";
          ctx.shadowBlur = Math.max(3, Math.round(fontSize * 0.16));
          ctx.shadowOffsetY = 1;
          let x = w - pad;
          let y = h - pad;
          ctx.textAlign = "right";
          ctx.textBaseline = "bottom";
          if (state.wmPos === "bl") { x = pad; y = h - pad; ctx.textAlign = "left"; }
          else if (state.wmPos === "tr") { x = w - pad; y = pad; ctx.textBaseline = "top"; }
          else if (state.wmPos === "tl") { x = pad; y = pad; ctx.textAlign = "left"; ctx.textBaseline = "top"; }
          else if (state.wmPos === "cc") { x = w / 2; y = h / 2; ctx.textAlign = "center"; ctx.textBaseline = "middle"; }
          ctx.fillText(text, x, y);
          ctx.restore();
        }
      }

      function updateCropOverlay() {
        cropEl.hidden = !state.cropEnabled;
        if (!state.cropEnabled) return;
        cropEl.style.left = `${state.crop.x * 100}%`;
        cropEl.style.top = `${state.crop.y * 100}%`;
        cropEl.style.width = `${state.crop.w * 100}%`;
        cropEl.style.height = `${state.crop.h * 100}%`;
      }

      function renderPreview() {
        if (!state.img) return;
        const ts = transformedSize();
        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(ts.w, ts.h));
        const pw = Math.max(1, Math.round(ts.w * scale));
        const ph = Math.max(1, Math.round(ts.h * scale));
        drawTransformedTo(canvas, pw, ph, null, true);
        updateCropOverlay();
        dimEl.textContent = `${escapeHtml(origName)} · ${state.outW} × ${state.outH} px`;
      }

      function applyAspectRatio(ratio) {
        const ts = transformedSize();
        if (!ts.w || !ts.h) return;
        if (!ratio) {
          state.aspect = 0;
          return;
        }
        state.aspect = ratio;
        const imgAspect = ts.w / ts.h;
        let cw = 0.8;
        let ch = (cw * imgAspect) / ratio;
        if (ch > 0.85) {
          ch = 0.85;
          cw = (ch * ratio) / imgAspect;
        }
        state.crop = { x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch };
        syncDimInputs(true);
        updateCropOverlay();
      }

      // Pointer drag/resize for Crop Box (works for both desktop mouse and mobile touch)
      let drag = null;
      cropEl.addEventListener("pointerdown", (e) => {
        if (!state.cropEnabled) return;
        e.preventDefault();
        const rect = wrap.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const handle = e.target.dataset?.h || "move";
        drag = { handle, sx: e.clientX, sy: e.clientY, rect, start: { ...state.crop } };
        cropEl.setPointerCapture(e.pointerId);
      });
      cropEl.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const dx = (e.clientX - drag.sx) / drag.rect.width;
        const dy = (e.clientY - drag.sy) / drag.rect.height;
        const s = drag.start;
        const min = 0.08;
        let { x, y, w, h } = s;
        if (drag.handle === "move") {
          x = Math.max(0, Math.min(1 - w, s.x + dx));
          y = Math.max(0, Math.min(1 - h, s.y + dy));
        } else {
          if (drag.handle.includes("e")) w = Math.max(min, Math.min(1 - s.x, s.w + dx));
          if (drag.handle.includes("s")) h = Math.max(min, Math.min(1 - s.y, s.h + dy));
          if (drag.handle.includes("w")) {
            const nx = Math.max(0, Math.min(s.x + s.w - min, s.x + dx));
            w = s.w + (s.x - nx);
            x = nx;
          }
          if (drag.handle.includes("n")) {
            const ny = Math.max(0, Math.min(s.y + s.h - min, s.y + dy));
            h = s.h + (s.y - ny);
            y = ny;
          }
          if (state.aspect > 0) {
            const ts = transformedSize();
            const imgAspect = ts.w / ts.h;
            h = (w * imgAspect) / state.aspect;
            if (y + h > 1) {
              h = 1 - y;
              w = (h * state.aspect) / imgAspect;
            }
          }
        }
        state.crop = { x, y, w, h };
        syncDimInputs(true);
        updateCropOverlay();
      });
      cropEl.addEventListener("pointerup", () => { drag = null; });
      cropEl.addEventListener("pointercancel", () => { drag = null; });

      // Tabs
      backdrop.querySelectorAll("[data-ietab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const t = btn.dataset.ietab;
          backdrop.querySelectorAll("[data-ietab]").forEach((b) => b.classList.toggle("is-active", b === btn));
          backdrop.querySelectorAll("[data-iepane]").forEach((p) => { p.hidden = p.dataset.iepane !== t; });
        });
      });

      // Crop ratio chips
      $("#opb-ie-ratios").addEventListener("click", (e) => {
        const chip = e.target.closest("[data-ratio]");
        if (!chip) return;
        backdrop.querySelectorAll("#opb-ie-ratios [data-ratio]").forEach((c) => c.classList.toggle("is-active", c === chip));
        const r = chip.dataset.ratio;
        if (r === "off") {
          state.cropEnabled = false;
          state.aspect = 0;
          syncDimInputs(true);
          updateCropOverlay();
        } else if (r === "free") {
          state.cropEnabled = true;
          state.aspect = 0;
          syncDimInputs(true);
          updateCropOverlay();
        } else {
          state.cropEnabled = true;
          applyAspectRatio(parseFloat(r));
        }
      });

      // Rotate / Flip
      backdrop.querySelectorAll("[data-ieact]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const a = btn.dataset.ieact;
          if (a === "rotL") state.rotate = (state.rotate + 270) % 360;
          else if (a === "rotR") state.rotate = (state.rotate + 90) % 360;
          else if (a === "flipH") state.flipH = !state.flipH;
          else if (a === "flipV") state.flipV = !state.flipV;
          if (state.cropEnabled && state.aspect > 0) applyAspectRatio(state.aspect);
          else syncDimInputs(true);
          renderPreview();
        });
      });

      // Sliders
      const bindSlider = (id, vid, prop) => {
        const el = $(id);
        const vel = $(vid);
        el.addEventListener("input", () => {
          state[prop] = Number(el.value);
          vel.textContent = `${state[prop]}%`;
          renderPreview();
        });
      };
      bindSlider("#opb-ie-b", "#opb-ie-vb", "brightness");
      bindSlider("#opb-ie-c", "#opb-ie-vc", "contrast");
      bindSlider("#opb-ie-s", "#opb-ie-vs", "saturate");

      // Resize inputs
      wIn.addEventListener("input", () => {
        const v = Math.max(16, Math.min(8192, Number(wIn.value) || 0));
        state.outW = v;
        if (lockIn.checked) {
          const cs = croppedNaturalSize();
          if (cs.w && cs.h) {
            state.outH = Math.max(16, Math.round((v * cs.h) / cs.w));
            hIn.value = String(state.outH);
          }
        }
        dimEl.textContent = `${escapeHtml(origName)} · ${state.outW} × ${state.outH} px`;
      });
      hIn.addEventListener("input", () => {
        const v = Math.max(16, Math.min(8192, Number(hIn.value) || 0));
        state.outH = v;
        if (lockIn.checked) {
          const cs = croppedNaturalSize();
          if (cs.w && cs.h) {
            state.outW = Math.max(16, Math.round((v * cs.w) / cs.h));
            wIn.value = String(state.outW);
          }
        }
        dimEl.textContent = `${escapeHtml(origName)} · ${state.outW} × ${state.outH} px`;
      });

      // Watermark
      $("#opb-ie-wm").addEventListener("input", (e) => { state.wmText = e.target.value; renderPreview(); });
      $("#opb-ie-wmpos").addEventListener("change", (e) => { state.wmPos = e.target.value; renderPreview(); });
      $("#opb-ie-wmop").addEventListener("input", (e) => { state.wmOpacity = Number(e.target.value); renderPreview(); });

      // Export options
      fmtSel.addEventListener("change", () => { state.format = fmtSel.value; renderPreview(); });
      qIn.addEventListener("input", () => { state.quality = Number(qIn.value); qVal.textContent = `${state.quality}%`; });
      backdrop.querySelectorAll('input[name="opb_ie_sm"]').forEach((r) => {
        r.addEventListener("change", () => { if (r.checked) state.saveMode = r.value; });
      });

      // Reset
      $("#opb-ie-reset").addEventListener("click", () => {
        state.rotate = 0; state.flipH = false; state.flipV = false;
        state.brightness = 100; state.contrast = 100; state.saturate = 100;
        state.cropEnabled = false; state.aspect = 0;
        state.crop = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
        state.wmText = ""; state.wmPos = "br"; state.wmOpacity = 45;
        $("#opb-ie-b").value = "100"; $("#opb-ie-vb").textContent = "100%";
        $("#opb-ie-c").value = "100"; $("#opb-ie-vc").textContent = "100%";
        $("#opb-ie-s").value = "100"; $("#opb-ie-vs").textContent = "100%";
        $("#opb-ie-wm").value = ""; $("#opb-ie-wmpos").value = "br"; $("#opb-ie-wmop").value = "45";
        backdrop.querySelectorAll("#opb-ie-ratios [data-ratio]").forEach((c) => c.classList.toggle("is-active", c.dataset.ratio === "off"));
        syncDimInputs(true);
        renderPreview();
      });

      $("#opb-ie-close").addEventListener("click", () => finish(null));
      $("#opb-ie-cancel").addEventListener("click", () => finish(null));
      backdrop.addEventListener("click", (e) => { if (e.target === backdrop) finish(null); });

      // Apply & Export
      $("#opb-ie-apply").addEventListener("click", async () => {
        if (!state.img) return;
        const applyBtn = $("#opb-ie-apply");
        applyBtn.disabled = true;
        applyBtn.textContent = "正在生成…";
        try {
          let fmt = state.format;
          if (fmt === "avif" && !(await checkAvif())) fmt = "webp";
          const mimeMap = { webp: "image/webp", jpeg: "image/jpeg", png: "image/png", avif: "image/avif" };
          const extMap = { webp: "webp", jpeg: "jpg", png: "png", avif: "avif" };
          const outCanvas = document.createElement("canvas");
          const w = Math.max(16, Math.min(8192, state.outW || croppedNaturalSize().w));
          const h = Math.max(16, Math.min(8192, state.outH || croppedNaturalSize().h));
          drawTransformedTo(outCanvas, w, h, state.cropEnabled ? state.crop : null, true);
          const blob = await new Promise((res) => outCanvas.toBlob(res, mimeMap[fmt] || "image/webp", state.quality / 100));
          if (!blob) throw new Error("导出图片失败。");
          const stem = origName.replace(/\.[^.]+$/, "") || "edited";
          const outName = `${stem}.${extMap[fmt] || "webp"}`;
          finish({
            blob,
            name: outName,
            width: w,
            height: h,
            overwrite: mode === "remote" && canOverwrite && state.saveMode === "overwrite"
          });
        } catch (err) {
          applyBtn.disabled = false;
          applyBtn.textContent = mode === "remote" ? "保存并上传" : "应用编辑";
          window.alert(err.message || "保存失败");
        }
      });

      // Load source image
      loadImage(opts.src)
        .then(({ img, revoke }) => {
          state.img = img;
          state.revoke = revoke;
          loadingEl.hidden = true;
          syncDimInputs(true);
          renderPreview();
        })
        .catch((err) => {
          loadingEl.textContent = err.message || "图片加载失败";
          loadingEl.classList.add("is-err");
          $("#opb-ie-apply").disabled = true;
        });
    });
  }

  window.OPBImageEditor = { open };
})();
