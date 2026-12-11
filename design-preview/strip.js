(() => {
  "use strict";

  const width = 960;
  const gutter = 32;
  const paper = "#fffef8";
  const ink = "#172322";
  const artCache = new Map();
  const dialogueFont = '"Malgun Gothic", "Hiragino Kaku Gothic ProN", "Microsoft JhengHei", Arial, sans-serif';
  const scenes = {
    opening: "불 켜진 편의점에 다가가는 직원",
    phone: "울리고 있는 빨간 전화기",
    answer: "수화기를 들어 전화를 받는 직원"
  };

  function loadArt(path) {
    if (!artCache.has(path)) {
      const image = new Image();
      const loaded = new Promise((resolve, reject) => {
        image.onload = () => resolve(image);
        image.onerror = () => {
          artCache.delete(path);
          reject(new Error("컷 이미지를 열 수 없습니다. 페이지를 새로고침해 주세요."));
        };
      });
      artCache.set(path, loaded);
      image.src = path;
    }
    return artCache.get(path);
  }

  function textBox(panel, height, vertical) {
    if (panel.type === "sfx") return { x: 28, y: height * 0.33, w: 440, h: height * 0.32 };
    const w = vertical ? 203 : 426;
    return {
      x: panel.id === "opening" ? 40 : width - w - 38,
      y: height * 0.055,
      w,
      h: vertical ? height * 0.41 : height * 0.257
    };
  }

  function balloon(ctx, box, rightTail) {
    ctx.save();
    ctx.translate(box.x, box.y);
    ctx.scale(box.w, box.h);
    if (rightTail) {
      ctx.translate(1, 0);
      ctx.scale(-1, 1);
    }
    const outline = new Path2D();
    outline.moveTo(0.49, 0.018);
    outline.bezierCurveTo(0.79, -0.003, 0.98, 0.12, 0.985, 0.44);
    outline.bezierCurveTo(1.005, 0.75, 0.87, 0.925, 0.63, 0.96);
    outline.quadraticCurveTo(0.548, 0.978, 0.446, 0.965);
    outline.quadraticCurveTo(0.375, 1.084, 0.291, 1.148);
    outline.quadraticCurveTo(0.331, 1.015, 0.323, 0.943);
    outline.bezierCurveTo(0.104, 0.9, 0.01, 0.74, 0.012, 0.49);
    outline.bezierCurveTo(0.008, 0.195, 0.142, 0.032, 0.49, 0.018);
    outline.closePath();
    ctx.fillStyle = paper;
    ctx.fill(outline);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.013;
    ctx.stroke(outline);
    ctx.restore();
  }

  function wrappedLines(ctx, value, maxWidth) {
    const lines = [];
    for (const paragraph of value.split("\n")) {
      let line = "";
      const words = paragraph.match(/\s+|[가-힣A-Za-z0-9’'-]+[.,!?]?|.[。、！？]?/gu) || [];
      for (const word of words) {
        const pieces = ctx.measureText(word).width > maxWidth ? Array.from(word) : [word];
        for (const piece of pieces) {
          if (line.trim() && ctx.measureText(line + piece).width > maxWidth) {
            lines.push(line.trim());
            line = piece.trimStart();
          } else {
            line += piece;
          }
        }
      }
      lines.push(line.trim());
    }
    return lines;
  }

  function horizontalText(ctx, text, box, effect) {
    const textWidth = box.w * (effect ? 0.98 : 0.75);
    const textHeight = box.h * (effect ? 0.93 : 0.70);
    const family = effect ? 'Impact, "Arial Black", ' + dialogueFont : dialogueFont;
    let size = effect ? 82 : 42;
    let lines;
    for (; size >= 10; size -= 1) {
      ctx.font = (effect ? "italic 900 " : "700 ") + size + "px " + family;
      lines = wrappedLines(ctx, text, textWidth);
      if (lines.length * size * 1.2 <= textHeight &&
          lines.every(line => ctx.measureText(line).width <= textWidth)) break;
    }
    ctx.translate(box.x + box.w / 2, box.y + box.h * 0.49);
    if (effect) ctx.rotate(-0.12);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    lines.forEach((line, index) => {
      const y = (index - (lines.length - 1) / 2) * size * 1.2;
      if (effect) {
        ctx.lineJoin = "round";
        ctx.strokeStyle = ink;
        ctx.lineWidth = size * 0.18;
        ctx.strokeText(line, 0, y + 3, textWidth);
      }
      ctx.fillStyle = effect ? "#fff8db" : ink;
      ctx.fillText(line, 0, y, textWidth);
    });
  }

  const verticalGlyphs = { "「": "﹁", "」": "﹂", "（": "︵", "）": "︶", "ー": "丨", "…": "︙" };

  function verticalText(ctx, text, box) {
    const columns = [];
    let size = 40;
    for (; size >= 10; size -= 1) {
      columns.length = 0;
      const capacity = Math.max(1, Math.floor(box.h * 0.78 / size));
      for (const paragraph of text.split("\n")) {
        const chars = Array.from(paragraph);
        if (!chars.length) columns.push([]);
        for (let start = 0; start < chars.length; start += capacity) {
          columns.push(chars.slice(start, start + capacity));
        }
      }
      if (columns.length * size * 1.16 <= box.w * 0.78) break;
    }
    ctx.font = "700 " + size + "px " + dialogueFont;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = ink;
    const top = box.y + (box.h - Math.max(...columns.map(col => col.length)) * size) / 2;
    columns.forEach((column, index) => {
      const x = box.x + box.w / 2 + ((columns.length - 1) / 2 - index) * size * 1.16;
      column.forEach((char, row) => {
        const punctuation = char === "。" || char === "、";
        ctx.fillText(verticalGlyphs[char] || char, x + (punctuation ? size * 0.3 : 0),
          top + (row + (punctuation ? 0.20 : 0.5)) * size);
      });
    });
  }

  async function paintPanel(canvas, panel, side) {
    const art = await loadArt(panel.art);
    const height = Math.round(width * art.naturalHeight / art.naturalWidth);
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(art, 0, 0, width, height);
    const vertical = side === "target" && panel.vertical && panel.type !== "sfx";
    const box = textBox(panel, height, vertical);
    const text = side === "source" ? panel.srcText : panel.targetText;
    ctx.save();
    if (panel.type !== "sfx") balloon(ctx, box, panel.id === "opening");
    if (vertical) verticalText(ctx, text, box);
    else horizontalText(ctx, text, box, panel.type === "sfx");
    ctx.restore();
    return box;
  }

  function mount(host, { panels, selectedId, onSelect, mobileSide = "target" }) {
    host.replaceChildren();
    host.classList.add("strip-scroll");
    host.dataset.mobileSide = mobileSide;
    const content = document.createElement("div");
    content.className = "strip-rows";
    panels.forEach((panel, index) => {
      const row = document.createElement("div");
      row.className = "strip-pair";
      row.dataset.panel = panel.id;
      for (const side of ["source", "target"]) {
        const frame = document.createElement("div");
        frame.className = "strip-frame";
        frame.dataset.side = side;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = 640;
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", scenes[panel.id] || "웹툰 컷");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "strip-region";
        button.dataset.region = panel.id;
        button.setAttribute("aria-pressed", String(selectedId === panel.id));
        const sideName = side === "source" ? "원본" : "번역본";
        const text = side === "source" ? panel.srcText : panel.targetText;
        button.setAttribute("aria-label", (index + 1) + "컷 " + sideName + " · " + text);
        button.title = text;
        button.hidden = true;
        button.addEventListener("click", () => onSelect(panel.id));
        frame.append(canvas, button);
        row.append(frame);
        paintPanel(canvas, panel, side).then(box => {
          button.style.left = (box.x / width * 100) + "%";
          button.style.top = (box.y / canvas.height * 100) + "%";
          button.style.width = (box.w / width * 100) + "%";
          button.style.height = (box.h / canvas.height * 100) + "%";
          button.hidden = false;
        }).catch(error => {
          const message = document.createElement("p");
          message.className = "strip-error";
          message.textContent = error.message;
          frame.replaceChildren(message);
        });
      }
      content.append(row);
    });
    host.append(content);
  }

  function highlight(host, id) {
    for (const button of host.querySelectorAll("[data-region]")) {
      button.setAttribute("aria-pressed", String(button.dataset.region === id));
    }
  }

  async function exportPNG(panels) {
    if (!panels.length) throw new Error("저장할 컷이 없습니다.");
    const tiles = await Promise.all(panels.map(async panel => {
      const tile = document.createElement("canvas");
      await paintPanel(tile, panel, "target");
      return tile;
    }));
    const output = document.createElement("canvas");
    output.width = width;
    output.height = tiles.reduce((sum, tile) => sum + tile.height, gutter * (tiles.length - 1));
    const ctx = output.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, output.height);
    let y = 0;
    for (const tile of tiles) {
      ctx.drawImage(tile, 0, y);
      y += tile.height + gutter;
    }
    const blob = await new Promise((resolve, reject) => {
      output.toBlob(file => file ? resolve(file) : reject(new Error("PNG를 만들 수 없습니다.")), "image/png");
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "야간 근무 - 1화 마지막 호출.png";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.Strip = { mount, highlight, exportPNG };
})();
