(() => {
  "use strict";

  // 1. Global Floating Toast & Copy Feedback Helper
  let toastStack = null;
  function ensureToastStack() {
    if (toastStack && toastStack.isConnected) return toastStack;
    toastStack = document.createElement("div");
    toastStack.className = "opb-toast-stack";
    toastStack.setAttribute("role", "status");
    toastStack.setAttribute("aria-live", "polite");
    document.body.appendChild(toastStack);
    return toastStack;
  }

  function showToast(message, kind = "ok", detail = "") {
    if (!message) return;
    const stack = ensureToastStack();
    const el = document.createElement("div");
    el.className = "opb-toast is-" + kind;
    const icon = kind === "err" ? "✕" : kind === "info" ? "ℹ" : "✓";
    const icoSpan = document.createElement("span");
    icoSpan.className = "opb-toast-ico";
    icoSpan.textContent = icon;
    const body = document.createElement("div");
    body.className = "opb-toast-body";
    const title = document.createElement("strong");
    title.textContent = message;
    body.appendChild(title);
    if (detail) {
      const sub = document.createElement("small");
      sub.textContent = detail;
      body.appendChild(sub);
    }
    el.append(icoSpan, body);
    stack.appendChild(el);
    requestAnimationFrame(() => el.classList.add("is-in"));
    const duration = kind === "err" ? 4200 : 2800;
    window.setTimeout(() => {
      el.classList.remove("is-in");
      window.setTimeout(() => el.remove(), 220);
    }, duration);
  }

  function fallbackExecCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "-9999px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  async function copyWithToast(text, label = "已复制链接", btn = null) {
    if (!text) {
      showToast("没有可复制的内容", "err");
      return false;
    }
    let copied = false;
    if (navigator.clipboard && window.isSecureContext && document.hasFocus()) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        copied = fallbackExecCopy(text);
      }
    } else {
      copied = fallbackExecCopy(text);
    }
    if (!copied) {
      showToast("自动复制受限，已为您选中链接请按Ctrl+C", "info", text);
      return false;
    }
    if (btn) {
      const prev = btn.dataset.opbOrigText || btn.textContent;
      btn.dataset.opbOrigText = prev;
      btn.textContent = "✓ 已复制";
      btn.classList.add("is-copied");
      clearTimeout(Number(btn.dataset.opbCopyTimer || 0));
      btn.dataset.opbCopyTimer = String(window.setTimeout(() => {
        if (btn.isConnected) {
          btn.textContent = prev;
          btn.classList.remove("is-copied");
        }
      }, 1500));
    }
    const shortDetail = text.length > 90 ? text.slice(0, 87) + "…" : text;
    showToast(label, "ok", shortDetail);
    return true;
  }

  window.OPBToast = { show: showToast, copy: copyWithToast };

  // 2. Rich Client-Side Watermark + Compression Engine
  let avifSupported = null;
  function supportsAvif() {
    if (avifSupported !== null) return Promise.resolve(avifSupported);
    return new Promise((resolve) => {
      try {
        const c = document.createElement("canvas");
        c.width = 2;
        c.height = 2;
        c.toBlob((blob) => {
          avifSupported = !!blob && blob.type === "image/avif";
          resolve(avifSupported);
        }, "image/avif", 0.6);
      } catch {
        avifSupported = false;
        resolve(false);
      }
    });
  }

  const logoCache = new Map();
  function loadLogoImage(url) {
    const clean = String(url || "").trim();
    if (!clean) return Promise.resolve(null);
    if (logoCache.has(clean)) return logoCache.get(clean);
    const p = new Promise((resolve) => {
      const img = new Image();
      if (/^https?:\/\//i.test(clean)) img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = clean;
    });
    logoCache.set(clean, p);
    return p;
  }

  function expandVars(tpl, meta = {}) {
    const now = new Date();
    const pad = (v) => String(v).padStart(2, "0");
    const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    return String(tpl || "")
      .replace(/\{site\}/gi, String(meta.siteName || "My Blog"))
      .replace(/\{author\}/gi, String(meta.authorName || ""))
      .replace(/\{year\}/gi, String(now.getFullYear()))
      .replace(/\{date\}/gi, dateStr)
      .trim();
  }

  function anchorCoords(pos, cw, ch, bw, bh, padX, padY) {
    const v = (pos || "br")[0];
    const h = (pos || "br")[1];
    let x = cw - bw - padX;
    let y = ch - bh - padY;
    if (h === "l") x = padX;
    else if (h === "c") x = (cw - bw) / 2;
    if (v === "t") y = padY;
    else if (v === "m") y = (ch - bh) / 2;
    return { x, y };
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function drawStyledText(ctx, text, x, y, wm, fontPx) {
    ctx.font = `600 ${fontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    if (wm.shadow) {
      ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
      ctx.shadowBlur = Math.max(3, fontPx * 0.2);
      ctx.shadowOffsetX = Math.max(1, fontPx * 0.04);
      ctx.shadowOffsetY = Math.max(1, fontPx * 0.06);
    } else {
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
    }
    if (wm.strokeColor && wm.strokeColor !== wm.color) {
      ctx.lineWidth = Math.max(1.5, fontPx * 0.09);
      ctx.lineJoin = "round";
      ctx.strokeStyle = wm.strokeColor;
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = wm.color || "#ffffff";
    ctx.fillText(text, x, y);
  }

  async function applyToCanvas(srcCanvas, wmCfg, meta = {}) {
    if (!wmCfg || !wmCfg.enabled) return srcCanvas;
    const cw = srcCanvas.width;
    const ch = srcCanvas.height;
    const minW = Math.max(0, Number(wmCfg.minWidth) || 0);
    if (minW > 0 && cw < minW) return srcCanvas;

    const type = wmCfg.type || "text";
    const opacity = Math.max(0.05, Math.min(1, (Number(wmCfg.opacity) || 55) / 100));
    const marginPct = Math.max(1, Math.min(15, Number(wmCfg.margin) || 3)) / 100;
    const padX = Math.round(cw * marginPct);
    const padY = Math.round(ch * marginPct);
    const scaleBase = Math.max(0.5, cw / 1000);
    const fontPx = Math.max(12, Math.round((Number(wmCfg.fontSize) || 28) * scaleBase));
    const text = expandVars(wmCfg.text || "© {site}", meta);
    const subtext = expandVars(wmCfg.subtext || "{date}", meta);
    const needLogo = ["image", "combo", "tile_image", "frame"].includes(type);
    const logo = needLogo ? await loadLogoImage(wmCfg.imageUrl) : null;

    // Type 6: Polaroid / Photography Bottom Frame Bar
    if (type === "frame") {
      const barH = Math.max(44, Math.round(Math.max(fontPx * 2.1, ch * 0.085)));
      const out = document.createElement("canvas");
      out.width = cw;
      out.height = ch + barH;
      const ctx = out.getContext("2d");
      ctx.drawImage(srcCanvas, 0, 0);
      const isDark = wmCfg.frameTheme === "dark";
      ctx.fillStyle = isDark ? "#0f172a" : "#ffffff";
      ctx.fillRect(0, ch, cw, barH);
      ctx.fillStyle = isDark ? "rgba(148,163,184,0.22)" : "rgba(15,23,42,0.1)";
      ctx.fillRect(0, ch, cw, 1);

      const midY = ch + barH / 2;
      let leftX = Math.max(18, Math.round(cw * 0.03));
      if (logo && logo.naturalWidth > 0) {
        const lh = Math.round(barH * 0.56);
        const lw = Math.round(lh * (logo.naturalWidth / logo.naturalHeight));
        ctx.drawImage(logo, leftX, midY - lh / 2, lw, lh);
        leftX += lw + Math.round(barH * 0.22);
      }
      const fSize = Math.max(13, Math.round(barH * 0.34));
      ctx.font = `700 ${fSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillStyle = isDark ? "#f8fafc" : "#0f172a";
      if (text) ctx.fillText(text, leftX, midY);

      if (subtext) {
        const sf = Math.max(11, Math.round(barH * 0.26));
        ctx.font = `500 ${sf}px Consolas, "Segoe UI", sans-serif`;
        ctx.textAlign = "right";
        ctx.fillStyle = isDark ? "#94a3b8" : "#64748b";
        ctx.fillText(subtext, cw - Math.max(18, Math.round(cw * 0.03)), midY);
      }
      return out;
    }

    const ctx = srcCanvas.getContext("2d");
    ctx.save();
    ctx.globalAlpha = opacity;

    // Type 4 & 5: Full-screen Tiled Watermark (only tile_text rotates; tile_image stays flat)
    if (type === "tile_text" || type === "tile_image") {
      const gap = Math.max(70, Math.round((Number(wmCfg.tileGap) || 180) * scaleBase));
      if (type === "tile_image" && logo && logo.naturalWidth > 0) {
        const lw = Math.max(24, Math.round(cw * (Math.max(5, Math.min(60, Number(wmCfg.scale) || 18)) / 100) * 0.65));
        const lh = Math.max(16, Math.round(lw * (logo.naturalHeight / logo.naturalWidth)));
        const stepX = lw + gap;
        const stepY = lh + gap;
        for (let y = Math.round(gap * 0.25); y < ch + stepY; y += stepY) {
          const offset = (Math.abs(Math.round(y / stepY)) % 2) * (stepX / 2);
          for (let x = -stepX; x < cw + stepX; x += stepX) {
            ctx.drawImage(logo, x + offset, y, lw, lh);
          }
        }
      } else {
        const rad = ((Number(wmCfg.angle) || -28) * Math.PI) / 180;
        const diag = Math.ceil(Math.hypot(cw, ch));
        ctx.translate(cw / 2, ch / 2);
        ctx.rotate(rad);
        const label = text || "© " + (meta.siteName || "Blog");
        ctx.font = `600 ${fontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
        const tw = Math.max(40, ctx.measureText(label).width);
        const stepX = tw + gap;
        const stepY = fontPx * 2 + gap * 0.72;
        for (let y = -diag; y <= diag; y += stepY) {
          const offset = (Math.abs(Math.round(y / stepY)) % 2) * (stepX / 2);
          for (let x = -diag - stepX; x <= diag; x += stepX) {
            drawStyledText(ctx, label, x + offset, y, wmCfg, fontPx);
          }
        }
      }
      ctx.restore();
      return srcCanvas;
    }

    // Type 1, 2, 3: Single Positioned Watermark (always flat, no rotation)
    if (type === "image") {
      if (logo && logo.naturalWidth > 0) {
        const lw = Math.max(28, Math.round(cw * (Math.max(5, Math.min(60, Number(wmCfg.scale) || 18)) / 100)));
        const lh = Math.max(16, Math.round(lw * (logo.naturalHeight / logo.naturalWidth)));
        const { x, y } = anchorCoords(wmCfg.position, cw, ch, lw, lh, padX, padY);
        ctx.drawImage(logo, x, y, lw, lh);
      }
      ctx.restore();
      return srcCanvas;
    }

    if (type === "combo") {
      const label = text || "© " + (meta.siteName || "Blog");
      ctx.font = `600 ${fontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
      const tw = ctx.measureText(label).width;
      let lw = 0;
      let lh = 0;
      const gap = Math.round(fontPx * 0.35);
      if (logo && logo.naturalWidth > 0) {
        lh = Math.max(20, Math.round(fontPx * 1.35));
        lw = Math.round(lh * (logo.naturalWidth / logo.naturalHeight));
        const maxLogoW = Math.round(cw * (Math.max(5, Math.min(60, Number(wmCfg.scale) || 18)) / 100));
        if (lw > maxLogoW) {
          lh = Math.max(16, Math.round(lh * (maxLogoW / lw)));
          lw = maxLogoW;
        }
      }
      const pillPadX = wmCfg.bgPill ? Math.round(fontPx * 0.55) : 0;
      const pillPadY = wmCfg.bgPill ? Math.round(fontPx * 0.32) : 0;
      const innerW = (lw ? lw + gap : 0) + tw;
      const innerH = Math.max(lh, Math.round(fontPx * 1.25));
      const bw = innerW + pillPadX * 2;
      const bh = innerH + pillPadY * 2;
      const { x, y } = anchorCoords(wmCfg.position, cw, ch, bw, bh, padX, padY);
      if (wmCfg.bgPill) {
        ctx.fillStyle = "rgba(15, 23, 42, 0.55)";
        roundRectPath(ctx, x, y, bw, bh, bh / 2);
        ctx.fill();
      }
      let curX = x + pillPadX;
      const midY = y + bh / 2;
      if (logo && lw > 0) {
        ctx.drawImage(logo, curX, midY - lh / 2, lw, lh);
        curX += lw + gap;
      }
      drawStyledText(ctx, label, curX, midY, wmCfg, fontPx);
      ctx.restore();
      return srcCanvas;
    }

    // Default: Text watermark (flat)
    if (text) {
      ctx.font = `600 ${fontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
      const tw = ctx.measureText(text).width;
      const pillPadX = wmCfg.bgPill ? Math.round(fontPx * 0.55) : 0;
      const pillPadY = wmCfg.bgPill ? Math.round(fontPx * 0.3) : 0;
      const bw = tw + pillPadX * 2;
      const bh = Math.round(fontPx * 1.25) + pillPadY * 2;
      const { x, y } = anchorCoords(wmCfg.position, cw, ch, bw, bh, padX, padY);
      if (wmCfg.bgPill) {
        ctx.fillStyle = "rgba(15, 23, 42, 0.55)";
        roundRectPath(ctx, x, y, bw, bh, bh / 2);
        ctx.fill();
      }
      drawStyledText(ctx, text, x + pillPadX, y + bh / 2, wmCfg, fontPx);
    }
    ctx.restore();
    return srcCanvas;
  }

  async function processImage(file, compressOpts = {}, wmCfg = null, meta = {}) {
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const isGifOrSvg = ext === "gif" || ext === "svg" || file.type === "image/gif" || file.type === "image/svg+xml";
    const wantCompress = !!compressOpts.compress;
    const wantWm = !!(wmCfg && wmCfg.enabled);

    if (isGifOrSvg && (compressOpts.preserveGifSvg !== false || !wantCompress)) {
      return { blob: file, name: file.name, compressed: false, watermarked: false };
    }
    if (!wantCompress && !wantWm) {
      return { blob: file, name: file.name, compressed: false, watermarked: false };
    }

    let targetFmt = wantCompress ? (compressOpts.format || "webp") : "original";
    if (targetFmt === "avif" && !(await supportsAvif())) {
      targetFmt = "webp";
    }
    const mimeMap = { webp: "image/webp", avif: "image/avif", jpeg: "image/jpeg", png: "image/png" };
    const extMap = { webp: "webp", avif: "avif", jpeg: "jpg", png: "png" };
    const outMime = targetFmt === "original" ? (file.type || "image/webp") : (mimeMap[targetFmt] || "image/webp");
    const outExt = targetFmt === "original" ? (ext || "webp") : (extMap[targetFmt] || "webp");

    const imgUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("图片解码失败"));
        el.src = imgUrl;
      });
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      const maxW = wantCompress ? Math.max(0, Number(compressOpts.maxWidth) || 0) : 0;
      if (maxW > 0 && w > maxW) {
        h = Math.max(1, Math.round((h * maxW) / w));
        w = maxW;
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (outMime === "image/jpeg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
      }
      ctx.drawImage(img, 0, 0, w, h);

      let finalCanvas = canvas;
      let watermarked = false;
      if (wantWm) {
        const minW = Math.max(0, Number(wmCfg.minWidth) || 0);
        if (minW === 0 || w >= minW) {
          finalCanvas = await applyToCanvas(canvas, wmCfg, meta);
          watermarked = true;
        }
      }

      const quality = Math.max(0.1, Math.min(1, (Number(compressOpts.quality) || 82) / 100));
      const blob = await new Promise((resolve) => finalCanvas.toBlob(resolve, outMime, wantCompress ? quality : 0.92));
      if (!blob) return { blob: file, name: file.name, compressed: false, watermarked: false };
      if (!watermarked && targetFmt === "original" && blob.size >= file.size && w === (img.naturalWidth || img.width)) {
        return { blob: file, name: file.name, compressed: false, watermarked: false, width: w, height: h };
      }
      const stem = file.name.replace(/\.[^.]+$/, "") || "image";
      return {
        blob,
        name: `${stem}.${outExt}`,
        compressed: wantCompress,
        watermarked,
        width: finalCanvas.width,
        height: finalCanvas.height
      };
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  }

  function drawSampleScene(canvas, bgMode, customImg) {
    const w = 960;
    const h = 600;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    if (customImg && customImg.naturalWidth > 0) {
      const ratio = Math.min(w / customImg.naturalWidth, h / customImg.naturalHeight);
      const dw = Math.max(200, Math.round(customImg.naturalWidth * ratio));
      const dh = Math.max(150, Math.round(customImg.naturalHeight * ratio));
      canvas.width = dw;
      canvas.height = dh;
      ctx.drawImage(customImg, 0, 0, dw, dh);
      return;
    }

    if (bgMode === "dark") {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, "#090e1a");
      g.addColorStop(0.55, "#172554");
      g.addColorStop(1, "#0f172a");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 65; i++) {
        ctx.fillStyle = `rgba(255,255,255,${0.25 + ((i * 37) % 70) / 100})`;
        ctx.beginPath();
        ctx.arc((i * 173) % w, (i * 97) % (h * 0.7), 1 + (i % 2), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(0, h * 0.72, w, h * 0.28);
      return;
    }

    if (bgMode === "light") {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, "#f8fafc");
      g.addColorStop(0.5, "#e0f2fe");
      g.addColorStop(1, "#fef3c7");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "rgba(148,163,184,0.16)";
      ctx.beginPath();
      ctx.arc(w * 0.76, h * 0.34, 150, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(56,189,248,0.14)";
      ctx.beginPath();
      ctx.arc(w * 0.24, h * 0.68, 190, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    // Default scenic landscape
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.66);
    sky.addColorStop(0, "#1d4ed8");
    sky.addColorStop(0.55, "#38bdf8");
    sky.addColorStop(1, "#fde68a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h * 0.66);
    ctx.fillStyle = "rgba(255,251,235,0.9)";
    ctx.beginPath();
    ctx.arc(w * 0.72, h * 0.3, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.moveTo(0, h * 0.66);
    ctx.lineTo(w * 0.22, h * 0.34);
    ctx.lineTo(w * 0.48, h * 0.66);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.moveTo(w * 0.32, h * 0.66);
    ctx.lineTo(w * 0.6, h * 0.28);
    ctx.lineTo(w * 0.92, h * 0.66);
    ctx.closePath();
    ctx.fill();
    const water = ctx.createLinearGradient(0, h * 0.66, 0, h);
    water.addColorStop(0, "#0f172a");
    water.addColorStop(1, "#1e3a5f");
    ctx.fillStyle = water;
    ctx.fillRect(0, h * 0.66, w, h * 0.34);
  }

  async function renderPreview(targetCanvas, bgMode, customImg, wmCfg, meta = {}) {
    if (!targetCanvas) return;
    const base = document.createElement("canvas");
    drawSampleScene(base, bgMode, customImg);
    const out = await applyToCanvas(base, { ...wmCfg, enabled: true, minWidth: 0 }, meta);
    targetCanvas.width = out.width;
    targetCanvas.height = out.height;
    const ctx = targetCanvas.getContext("2d");
    ctx.clearRect(0, 0, out.width, out.height);
    ctx.drawImage(out, 0, 0);
    return { width: out.width, height: out.height };
  }

  window.OPBWatermark = {
    expandVars,
    applyToCanvas,
    processImage,
    renderPreview,
    supportsAvif
  };
})();
