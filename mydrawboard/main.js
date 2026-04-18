const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d", { willReadFrequently: false });

const toolPenBtn = document.getElementById("toolPen");
const toolEraserBtn = document.getElementById("toolEraser");
const colorInput = document.getElementById("color");
const sizeInput = document.getElementById("size");
const sizeValue = document.getElementById("sizeValue");
const undoBtn = document.getElementById("undo");
const redoBtn = document.getElementById("redo");
const clearBtn = document.getElementById("clear");
const exportBtn = document.getElementById("export");
const hint = document.getElementById("hint");

/**
 * 简单但稳定的“快照式”撤销/重做：
 * - 每次“落笔”结束（pointerup）保存一次快照
 * - 对于电子黑板类产品，操作粒度符合直觉，且实现更健壮
 */
const history = {
  states: [],
  index: -1,
  max: 60,
};

let tool = "pen"; // 'pen' | 'eraser'
let drawing = false;
let last = { x: 0, y: 0 };
let pointerId = null;

function setCanvasDefaults() {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.imageSmoothingEnabled = true;
}

function fillWhiteBackground() {
  ctx.save();
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

function resizeCanvasToDisplaySize() {
  const ratio = Math.max(1, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const nextW = Math.round(rect.width * ratio);
  const nextH = Math.round(rect.height * ratio);
  if (nextW === canvas.width && nextH === canvas.height) return;

  // 将当前内容临时保存，避免 resize 清空
  const tmp = document.createElement("canvas");
  tmp.width = canvas.width;
  tmp.height = canvas.height;
  tmp.getContext("2d").drawImage(canvas, 0, 0);

  canvas.width = nextW;
  canvas.height = nextH;
  setCanvasDefaults();
  ctx.drawImage(tmp, 0, 0, tmp.width, tmp.height, 0, 0, canvas.width, canvas.height);
}

function cssToCanvasPoint(e) {
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) * (canvas.width / rect.width);
  const y = (e.clientY - rect.top) * (canvas.height / rect.height);
  return { x, y };
}

function applyToolStyle() {
  const size = Number(sizeInput.value);
  sizeValue.textContent = String(size);

  ctx.lineWidth = size;

  if (tool === "pen") {
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = colorInput.value;
  } else {
    // 橡皮擦：直接擦除像素
    ctx.globalCompositeOperation = "destination-out";
    ctx.strokeStyle = "rgba(0,0,0,1)";
  }
}

function setTool(nextTool) {
  tool = nextTool;
  toolPenBtn.classList.toggle("isActive", tool === "pen");
  toolEraserBtn.classList.toggle("isActive", tool === "eraser");
  colorInput.disabled = tool !== "pen";
  applyToolStyle();
}

function snapshot() {
  // 丢弃 redo 分支
  if (history.index < history.states.length - 1) {
    history.states = history.states.slice(0, history.index + 1);
  }

  try {
    const data = canvas.toDataURL("image/png");
    history.states.push(data);
    if (history.states.length > history.max) {
      history.states.shift();
    } else {
      history.index++;
    }
    // 如果发生了 shift，需要保持 index 指向末尾
    history.index = history.states.length - 1;
  } catch {
    // 某些极端情况下 toDataURL 可能失败（内存压力等）
  }

  updateHistoryButtons();
}

function restoreFromDataURL(dataUrl) {
  const img = new Image();
  img.onload = () => {
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  };
  img.src = dataUrl;
}

function updateHistoryButtons() {
  undoBtn.disabled = history.index <= 0;
  redoBtn.disabled = history.index >= history.states.length - 1;
}

function undo() {
  if (history.index <= 0) return;
  history.index -= 1;
  restoreFromDataURL(history.states[history.index]);
  updateHistoryButtons();
}

function redo() {
  if (history.index >= history.states.length - 1) return;
  history.index += 1;
  restoreFromDataURL(history.states[history.index]);
  updateHistoryButtons();
}

function clearBoard() {
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
  snapshot();
}

function beginStroke(e) {
  // 只追踪主按键（鼠标左键）；触控笔/触摸没有 buttons 概念，允许继续
  if (e.pointerType === "mouse" && e.button !== 0) return;

  resizeCanvasToDisplaySize();
  applyToolStyle();

  drawing = true;
  pointerId = e.pointerId;
  canvas.setPointerCapture(pointerId);

  last = cssToCanvasPoint(e);
  ctx.beginPath();
  ctx.moveTo(last.x, last.y);

  // 首次操作后淡出提示
  if (hint) hint.style.display = "none";
}

function moveStroke(e) {
  if (!drawing || e.pointerId !== pointerId) return;
  const p = cssToCanvasPoint(e);

  // 对笔压做一个温和的映射（支持的设备会更像“仿真”）
  const base = Number(sizeInput.value);
  const pressure = typeof e.pressure === "number" && e.pressure > 0 ? e.pressure : 0.5;
  const width = tool === "pen" ? base * (0.6 + pressure * 0.9) : base;
  ctx.lineWidth = Math.max(1, width);

  ctx.lineTo(p.x, p.y);
  ctx.stroke();
  last = p;
}

function endStroke(e) {
  if (!drawing || e.pointerId !== pointerId) return;
  drawing = false;
  pointerId = null;
  try {
    canvas.releasePointerCapture(e.pointerId);
  } catch {}

  ctx.closePath();
  snapshot();
}

function exportPNG() {
  // 导出时确保底色为白色，避免透明背景在某些查看器里变黑
  const out = document.createElement("canvas");
  out.width = canvas.width;
  out.height = canvas.height;
  const octx = out.getContext("2d");
  octx.fillStyle = "#ffffff";
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(canvas, 0, 0);

  const url = out.toDataURL("image/png");
  const a = document.createElement("a");
  const ts = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const name =
    "drawboard_" +
    ts.getFullYear() +
    pad(ts.getMonth() + 1) +
    pad(ts.getDate()) +
    "_" +
    pad(ts.getHours()) +
    pad(ts.getMinutes()) +
    pad(ts.getSeconds()) +
    ".png";
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// UI 事件
toolPenBtn.addEventListener("click", () => setTool("pen"));
toolEraserBtn.addEventListener("click", () => setTool("eraser"));
colorInput.addEventListener("input", applyToolStyle);
sizeInput.addEventListener("input", applyToolStyle);
undoBtn.addEventListener("click", undo);
redoBtn.addEventListener("click", redo);
clearBtn.addEventListener("click", clearBoard);
exportBtn.addEventListener("click", exportPNG);

// 键盘快捷键
window.addEventListener("keydown", (e) => {
  const isMac = navigator.platform.toLowerCase().includes("mac");
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (!mod) return;

  if (e.key.toLowerCase() === "z" && !e.shiftKey) {
    e.preventDefault();
    undo();
  } else if (e.key.toLowerCase() === "z" && e.shiftKey) {
    e.preventDefault();
    redo();
  } else if (e.key.toLowerCase() === "y") {
    e.preventDefault();
    redo();
  }
});

// 画布输入（Pointer Events：同时覆盖鼠标/触控/触控笔）
canvas.addEventListener("pointerdown", beginStroke);
canvas.addEventListener("pointermove", moveStroke);
canvas.addEventListener("pointerup", endStroke);
canvas.addEventListener("pointercancel", endStroke);
canvas.addEventListener("pointerout", (e) => {
  // 鼠标离开时，如果用户还按着拖动，仍继续；如果没按着，结束
  if (e.pointerType === "mouse" && (e.buttons & 1) === 0) endStroke(e);
});

// 初始化
setCanvasDefaults();
resizeCanvasToDisplaySize();
fillWhiteBackground();
snapshot();
setTool("pen");
applyToolStyle();
updateHistoryButtons();

window.addEventListener("resize", () => {
  // resize 会触发像素尺寸变化；尽可能保留绘制内容
  resizeCanvasToDisplaySize();
});

