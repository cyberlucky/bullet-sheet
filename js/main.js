const isMobile = /Android|iPhone|iPad|iPod|Opera Mini|IEMobile|Mobile/i
  .test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && innerWidth < 900);

if (isMobile) {
  document.getElementById("mobile-block").style.display = "block";
  document.body.style.overflow = "hidden"; // остальное не скроллится
}

const MONTHS = ["Январь","Февраль","Март","Апрель","Май","Июнь",
                "Июль","Август","Сентябрь","Октябрь","Ноябрь","Декабрь"];
const DOW   = ["вс","пн","вт","ср","чт","пт","сб"];
const KEY   = "bullet-sheet";
/* ── Шкала настроений: от лучшего к худшему ── */
const MOOD_GREAT = "\u{1F604}"; // 5 — отличный день
const MOOD_GOOD  = "\u{1F642}"; // 4 — хороший день
const MOOD_OK    = "\u{1F610}"; // 3 — обычный день
const MOOD_MEH   = "\u{1F643}"; // 2 — так себе
const MOOD_BAD   = "\u{1F614}"; // 1 — плохой день
const MOODS = [MOOD_GREAT, MOOD_GOOD, MOOD_OK, MOOD_MEH, MOOD_BAD];
/* Баллы настроений — для расчёта среднего за месяц */
const MOOD_SCORES = {
  [MOOD_GREAT]: 5, [MOOD_GOOD]: 4, [MOOD_OK]: 3, [MOOD_MEH]: 2, [MOOD_BAD]: 1
};
const MOOD_ID = "__mood";

const PCT_ICONS = { fill: "", sum: "Σ = ", avg: "Ø = " };

function monthKey(d) { return d.getFullYear() + "-" + (d.getMonth() + 1); }
function uid() { return Math.random().toString(36).slice(2, 9); }
function escHtml(v) {
  return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;")
                  .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function defaultState() {
  const now = new Date();
  const mk = monthKey(now);
  const labels = ["Зарядка", "Чтение", "Сон до 23:00"]
    .map(t => ({ id: uid(), text: t }));
  return {
    current: mk,
    sheets: { [mk]: { labels, cells: {} } }
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return defaultState();
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }

let state = load();
let editingId = null;
let dragId = null;     // id строки, которую перетаскивают
let dragRow = null;    // DOM-элемент перетаскиваемой строки
let sortMode = "none";  // "none" | "desc" | "asc" — порядок строк на экране (сам список не трогаем)

/* ── авто-переход на текущий месяц при загрузке ── */
const todayMk = monthKey(new Date());
if (state.current !== todayMk) {
  state.current = todayMk;
  save();
}

function sheet(mk, src) {
  if (!state.sheets[mk]) {
    const from = state.sheets[src];
    const labels = (from ? from.labels : [])
      .map(l => ({ id: uid(), text: l.text, mode: l.mode || "fill" }));
    state.sheets[mk] = { labels, cells: {}, mood: {}, notes: {} };
  }
  if (!state.sheets[mk].mood) state.sheets[mk].mood = {};
  if (!state.sheets[mk].notes) state.sheets[mk].notes = {};
  return state.sheets[mk];
}

function prevMonthKey(mk) {
  let [y, m] = mk.split("-").map(Number);
  m--;
  if (m < 1) { m = 12; y--; }
  return y + "-" + m;
}

function pctOf(s, id, n) {
  const filled = Object.keys(s.cells[id] || {}).length;
  return n ? Math.round(filled / n * 100) : 0;
}
/* числа из комментариев строки: ячейки, где есть число */
function numComments(s, id) {
  const cells = s.cells[id] || {};
  const nums = [];
  for (const d in cells) {
    const v = cells[d];
    if (v === 1 || v === undefined) continue;
    const x = parseFloat(String(v).replace(",", "."));
    if (!isNaN(x) && isFinite(x)) nums.push(x);
  }
  return nums;
}

/* 12500 -> "12500", 3.14159 -> "3,1" */
function formatNum(v) {
  return String(Math.round(v * 10) / 10).replace(".", ",");
}

/* ── режимы показателя строки: заполняемость / сумма / среднее ── */
const PCT_MODES = ["fill", "sum", "avg"];
const PCT_TITLES = {
  fill: "Заполняемость за месяц · клик — сменить режим",
  sum:  "Сумма чисел из комментариев · клик — сменить режим",
  avg:  "Среднее чисел из комментариев · клик — сменить режим"
};

function rowStat(s, id, n, mode) {
  if (mode === "sum" || mode === "avg") {
    const nums = numComments(s, id);
    if (!nums.length) return { text: "...", raw: -Infinity };
    const sum = nums.reduce((a, b) => a + b, 0);
    return mode === "sum"
      ? { text: formatNum(sum), raw: sum }
      : { text: formatNum(sum / nums.length), raw: sum / nums.length };
  }
  const filled = Object.keys(s.cells[id] || {}).length;
  const p = n ? Math.round(filled / n * 100) : 0;
  return { text: p + "%", raw: p };
}

/* содержимое ячейки: точка / точка с белой меткой-комментарием / пусто */
function dotHtml(v) {
  if (v === undefined) return '<span class="dot"></span>';
  if (v === 1) return '<span class="dot"></span>';
  return '<span class="dot" title="' + escHtml(v) + '"><span class="mark"></span></span>';
}

/* кружок настроения: пустой или со смайликом */
function moodDotHtml(v) {
  if (!v) return '<span class="dot"></span>';
  return '<span class="mood-emoji">' + v + '</span>';
}

/* среднее настроение за месяц: смайлик шкалы + точное значение в подсказке */
function avgMoodHtml(s, n) {
  const score = MOOD_SCORES;
  let sum = 0, cnt = 0;
  for (let d = 1; d <= n; d++) {
    const mv = s.mood[d];
    if (mv && score[mv]) { sum += score[mv]; cnt++; }
  }
  if (!cnt) return '<div class="pct"></div>';
  const avg = sum / cnt;
  const level = Math.min(5, Math.max(1, Math.round(avg))); // округлённый уровень 1..5
  const emoji = MOODS[5 - level];
  return '<div class="pct avg" title="Среднее настроение за месяц: ' +
         avg.toFixed(1) + '">' + emoji + '</div>';
}

function paintCell(cell, s, id, day) {
  const v = (s.cells[id] || {})[day];
  cell.classList.toggle("on", v !== undefined);
  cell.classList.toggle("has-comment", v !== undefined && v !== 1);
  cell.innerHTML = dotHtml(v);
}

function render() {
  const mk = state.current;
  const [y, m] = mk.split("-").map(Number);
  const s = sheet(mk, prevMonthKey(mk));
  const n = new Date(y, m, 0).getDate();
  const now = new Date();
  const isCurMonth = (y === now.getFullYear() && m - 1 === now.getMonth());
  const today = isCurMonth ? now.getDate() : 0;   // 0 = текущего месяца в сетке нет


  document.getElementById("monthName").textContent = MONTHS[m - 1] + " " + y;

  const grid = document.getElementById("sheet");
  grid.style.gridTemplateColumns =
    "minmax(210px,300px) repeat(" + n + ", minmax(0,1fr))";

  let html = '<div class="corner"></div>';
  for (let d = 1; d <= n; d++) {
    const w = new Date(y, m - 1, d).getDay();
    const wk = (w === 0 || w === 6) ? " weekend" : "";
    const th = (d === today) ? " today" : "";
    html += '<div class="dayhead' + wk + th + '">' + d +
            '<br><span style="font-size:10px">' + DOW[w] + '</span></div>';

  }

  /* ── аналитика: сортировка по показателю в текущем режиме строки ── */
  const rows = s.labels.map(l => ({ l, raw: rowStat(s, l.id, n, l.mode || "fill").raw }));
  if (sortMode === "desc") rows.sort((a, b) => b.raw - a.raw);
  if (sortMode === "asc")  rows.sort((a, b) => a.raw - b.raw);
  rows.forEach(({ l }) => {
    const mode = l.mode || "fill";
    const st = rowStat(s, l.id, n, mode);
    const editing = l.id === editingId;
    const rowCls = "row" + (editing ? " editing" : "");
    const esc = escHtml(l.text);
    const textHtml = esc ? esc : '<span class="empty">добавить название…</span>';

    const pctCls = "pct pct-click" + (mode === "fill" && st.raw === 100 ? " full" : "");
    html += '<div class="' + rowCls + '" data-id="' + l.id + '">' +
            '<div class="' + pctCls + '" title="' + PCT_TITLES[mode] + '">' +
            PCT_ICONS[mode] + ' ' + st.text + '</div>' +
            '<div class="handles">' +
            '<button class="grip" draggable="true" title="потянуть — изменить порядок">&#x2807;</button>' +
            '</div>' +
            '<div class="rowlabel' + (editing ? " editing" : "") +
            '" data-id="' + l.id + '">';

    if (editing) {
      html += '<input value="' + esc + '" data-id="' + l.id + '">' +
              '<button class="ok" data-id="' + l.id + '" title="готово">✓</button>';
    } else {
      html += '<span class="text' + (esc ? "" : " empty") +
              '" data-id="' + l.id + '">' + textHtml + '</span>' +
              '<button class="del" data-id="' + l.id + '" title="удалить">✕</button>';
    }

    html += '</div></div>';

    for (let d = 1; d <= n; d++) {
      const w = new Date(y, m - 1, d).getDay();
      const wk = (w === 0 || w === 6) ? " weekend" : "";
      const tc = (d === today) ? " today-col" : "";
      const v = s.cells[l.id] ? s.cells[l.id][d] : undefined;
      const hc = (v !== undefined && v !== 1) ? " has-comment" : "";
      const onCls = v !== undefined ? " on" : "";
      html += '<div class="cell' + onCls + wk + tc + hc + '" data-id="' + l.id +
              '" data-day="' + d + '">' + dotHtml(v) + '</div>';

    }
  });

  /* ── строка настроения дня ── */
  html += '<div class="row" data-id="' + MOOD_ID + '">' +
          avgMoodHtml(s, n) +
          '<div class="handles"></div>' +
          '<div class="rowlabel"><span class="mood-label">Настроение дня</span></div>' +
          '</div>';
  for (let d = 1; d <= n; d++) {
    const w = new Date(y, m - 1, d).getDay();
    const wk = (w === 0 || w === 6) ? " weekend" : "";
    const tc = (d === today) ? " today-col" : "";
    const mv = s.mood[d];
    const mc = mv ? " has-mood" : "";
    const tip = s.notes[d] ? ' title="' + escHtml(s.notes[d]) + '"' : "";
    html += '<div class="cell' + mc + wk + tc + '" data-id="' + MOOD_ID +
            '" data-day="' + d + '"' + tip + '>' + moodDotHtml(mv) + '</div>';
  }

  html += '<div class="addrow"><button class="addbtn">+ Добавить</button></div>';

  grid.innerHTML = html;

  const inp = grid.querySelector(".rowlabel.editing input");
  if (inp) { inp.focus(); inp.select(); }
}

function commit() {
  const inp = document.querySelector(".rowlabel.editing input");
  if (inp) {
    const s = sheet(state.current, prevMonthKey(state.current));
    const l = s.labels.find(x => x.id === inp.dataset.id);
    if (l) l.text = inp.value.trim();
    save();
  }
  editingId = null;
  render();
}

function cancel() {
  editingId = null;
  render();
}

function updatePct(id) {
  const s = sheet(state.current, prevMonthKey(state.current));
  const [yy, mm] = state.current.split("-").map(Number);
  const n = new Date(yy, mm, 0).getDate();
  const l = s.labels.find(x => x.id === id);
  const mode = (l && l.mode) || "fill";
  const st = rowStat(s, id, n, mode);
  const pctEl = grid.querySelector('.row[data-id="' + id + '"] .pct');
  if (pctEl) {
    pctEl.textContent = st.text;
    pctEl.title = PCT_TITLES[mode];
    pctEl.classList.toggle("full", mode === "fill" && st.raw === 100);
  }
}

const grid = document.getElementById("sheet");

grid.addEventListener("click", e => {
  const pctEl = e.target.closest(".pct");
  if (pctEl) {
    const row = pctEl.closest(".row");
    const s = sheet(state.current, prevMonthKey(state.current));
    const l = row && s.labels.find(x => x.id === row.dataset.id);
    if (l) {
      l.mode = PCT_MODES[(PCT_MODES.indexOf(l.mode || "fill") + 1) % PCT_MODES.length];
      save();
      render();
    }
    return;
  }

  const del = e.target.closest(".del");
  if (del) {
    const s = sheet(state.current, prevMonthKey(state.current));
    s.labels = s.labels.filter(l => l.id !== del.dataset.id);
    delete s.cells[del.dataset.id];
    save();
    render();
    return;
  }

  const addBtn = e.target.closest(".addbtn");
  if (addBtn) {
    const s = sheet(state.current, prevMonthKey(state.current));
    const l = { id: uid(), text: "" };
    s.labels.push(l);
    save();
    editingId = l.id;
    render();
    return;
  }

  const ok = e.target.closest(".ok");
  if (ok) { commit(); return; }

  const txt = e.target.closest(".text");
  if (txt) {
    if (!txt.dataset.id) return;
    if (editingId && editingId !== txt.dataset.id) { editingId = null; }
    editingId = txt.dataset.id;
    render();
    return;
  }

    const cell = e.target.closest(".cell");
  if (!cell) return;
  const s = sheet(state.current, prevMonthKey(state.current));
  const id = cell.dataset.id, day = cell.dataset.day;
  if (id === MOOD_ID) { openMoodModal(Number(day)); return; }
  s.cells[id] = s.cells[id] || {};
  const cur = s.cells[id][day];

  if (cur === 1) {
    // обычная точка — снимаем кликом, как раньше
    delete s.cells[id][day];
    save();
    paintCell(cell, s, id, day);
    updatePct(id);
    return;
  }
  // пустая ячейка ИЛИ ячейка с комментарием — открываем модалку
  openCommentModal(id, day);
});


/* правый клик по ячейке — добавить/изменить комментарий */
grid.addEventListener("contextmenu", e => {
  const cell = e.target.closest(".cell");
  if (!cell) return;
  e.preventDefault();
  if (cell.dataset.id === MOOD_ID) { openMoodModal(Number(cell.dataset.day)); return; }
  openCommentModal(cell.dataset.id, cell.dataset.day);
});

grid.addEventListener("keydown", e => {
  if (e.target.tagName !== "INPUT") return;
  if (e.key === "Enter") { e.preventDefault(); commit(); }
  if (e.key === "Escape") { e.preventDefault(); cancel(); }
});

/* ── модалка комментария ── */
const overlay = document.getElementById("comment-overlay");
const modalInput = document.getElementById("comment-input");
let modalCtx = null; // {id, day}

function openCommentModal(id, day) {
  modalCtx = { id, day };
  const s = sheet(state.current, prevMonthKey(state.current));
  const v = s.cells[id] ? s.cells[id][day] : undefined;
  modalInput.value = (v !== undefined && v !== 1) ? v : "";
  overlay.style.display = "flex";
  modalInput.focus();
  modalInput.select();
}

function closeModal() {
  overlay.style.display = "none";
  modalCtx = null;
}

function saveComment() {
  if (!modalCtx) return;
  const { id, day } = modalCtx;
  const raw = modalInput.value.trim();
  const s = sheet(state.current, prevMonthKey(state.current));
  s.cells[id] = s.cells[id] || {};
  // пустой ввод = оставить обычную точку без комментария
  s.cells[id][day] = raw === "" ? 1 : raw;
  save();
  closeModal();
  render();
}

function removeMark() {
  if (!modalCtx) return;
  const { id, day } = modalCtx;
  const s = sheet(state.current, prevMonthKey(state.current));
  if (s.cells[id]) delete s.cells[id][day];
  save();
  closeModal();
  render();
}

document.getElementById("comment-save").addEventListener("click", saveComment);
document.getElementById("comment-remove").addEventListener("click", removeMark);
document.getElementById("comment-cancel").addEventListener("click", closeModal);
overlay.addEventListener("click", e => {
  if (e.target === overlay) closeModal(); // клик по фону — отмена
});
modalInput.addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); saveComment(); }
  if (e.key === "Escape") { e.preventDefault(); closeModal(); }
});

/* ── модалка настроения дня ── */
const moodOverlay = document.getElementById("mood-overlay");
const moodNote = document.getElementById("mood-note");
const moodPicker = document.getElementById("mood-picker");
let moodCtx = null;     // день, для которого открыта модалка
let selectedMood = null;

MOODS.forEach(m => {
  const b = document.createElement("button");
  b.textContent = m;
  b.dataset.mood = m;
  b.addEventListener("click", () => {
    selectedMood = (selectedMood === m) ? null : m; // повторный клик — снять выбор
    paintMoodPicker();
  });
  moodPicker.appendChild(b);
});

function paintMoodPicker() {
  moodPicker.querySelectorAll("button").forEach(b =>
    b.classList.toggle("selected", b.dataset.mood === selectedMood));
}

function openMoodModal(day) {
  moodCtx = day;
  const s = sheet(state.current, prevMonthKey(state.current));
  selectedMood = s.mood[day] || null;
  moodNote.value = s.notes[day] || "";
  paintMoodPicker();
  moodOverlay.style.display = "flex";
  moodNote.focus();
}

function closeMoodModal() {
  moodOverlay.style.display = "none";
  moodCtx = null;
}

function saveMood() {
  if (moodCtx === null) return;
  const day = moodCtx;
  const s = sheet(state.current, prevMonthKey(state.current));
  if (selectedMood) s.mood[day] = selectedMood; else delete s.mood[day];
  const note = moodNote.value.trim();
  if (note) s.notes[day] = note; else delete s.notes[day];
  save();
  closeMoodModal();
  render();
}

function clearMood() {
  if (moodCtx === null) return;
  const day = moodCtx;
  const s = sheet(state.current, prevMonthKey(state.current));
  delete s.mood[day];
  delete s.notes[day];
  save();
  closeMoodModal();
  render();
}

document.getElementById("mood-save").addEventListener("click", saveMood);
document.getElementById("mood-remove").addEventListener("click", clearMood);
document.getElementById("mood-cancel").addEventListener("click", closeMoodModal);
moodOverlay.addEventListener("click", e => {
  if (e.target === moodOverlay) closeMoodModal();
});
moodNote.addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); saveMood(); }
  if (e.key === "Escape") { e.preventDefault(); closeMoodModal(); }
});

/* ── drag and drop строк ── */
function rowFromTarget(t) {
  if (!(t instanceof Element)) return null;
  const r = t.closest(".row");
  if (r) return r;
  const c = t.closest(".cell");
  if (c) return grid.querySelector('.row[data-id="' + c.dataset.id + '"]');
  return null;
}

function clearDropHints() {
  grid.querySelectorAll(".row").forEach(r =>
    r.classList.remove("drop-before", "drop-after", "dragging"));
}

grid.addEventListener("dragstart", e => {
  if (!(e.target instanceof Element)) return;
  const grip = e.target.closest(".grip");
  if (!grip) { e.preventDefault(); return; }
  const row = grip.closest(".row");
  if (!row) { e.preventDefault(); return; }
  dragRow = row;
  dragId = row.dataset.id;
  row.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  try { e.dataTransfer.setData("text/plain", dragId); } catch (_) {}
});

grid.addEventListener("dragover", e => {
  e.preventDefault();
  if (!dragId || !dragRow || !(e.target instanceof Element)) return;
  const row = rowFromTarget(e.target);
  if (!row || row.dataset.id === dragId) return;
  e.dataTransfer.dropEffect = "move";
  const r = row.getBoundingClientRect();
  const before = e.clientY < r.top + r.height / 2;
  row.classList.toggle("drop-before", before);
  row.classList.toggle("drop-after", !before);
});

grid.addEventListener("dragleave", e => {
  if (!(e.target instanceof Element)) return;
  const row = e.target.closest(".row");
  if (row) row.classList.remove("drop-before", "drop-after");
});

grid.addEventListener("drop", e => {
  if (!dragId) return;
  if (!(e.target instanceof Element)) return;
  e.preventDefault();
  const row = rowFromTarget(e.target);
  if (row && row.dataset.id !== dragId) {
    const s = sheet(state.current, prevMonthKey(state.current));
    const from = s.labels.findIndex(l => l.id === dragId);
    if (from !== -1) {
      const moved = s.labels.splice(from, 1)[0];
      let to = s.labels.findIndex(l => l.id === row.dataset.id);
      if (to === -1) {
        s.labels.splice(from, 0, moved);
      } else {
        const r = row.getBoundingClientRect();
        const before = e.clientY < r.top + r.height / 2;
        if (!before) to += 1;
        s.labels.splice(to, 0, moved);
      }
      save();
      render();
    }
  }
  dragId = null;
  dragRow = null;
  clearDropHints();
});

grid.addEventListener("dragend", () => {
  dragId = null;
  dragRow = null;
  clearDropHints();
});

// клик мимо строки закрывает редактирование названия
document.addEventListener("click", e => {
  if (!editingId) return;
  if (overlay.style.display === "flex" || moodOverlay.style.display === "flex") return;
  if (!(e.target instanceof Element)) return;
  if (e.target.closest(".rowlabel") || e.target.closest(".handles")) return;
  commit();
});

document.getElementById("prev").addEventListener("click", () => shiftMonth(-1));
document.getElementById("next").addEventListener("click", () => shiftMonth(1));
function shiftMonth(dir) {
  closeModal();
  closeMoodModal();
  if (editingId) { editingId = null; }
  const [y, m] = state.current.split("-").map(Number);
  let ny = y, nm = m + dir;
  if (nm > 12) { nm = 1; ny++; }
  if (nm < 1)  { nm = 12; ny--; }
  state.current = ny + "-" + nm;
  save();
  render();
}

/* ── Экспорт / Импорт ── */
const IO_KEY = "bullet-sheet";

function doExport() {
  const data = localStorage.getItem(IO_KEY);
  if (!data) { alert("Данных пока нет — нечего экспортировать"); return; }
  const d = new Date();
  const pad = (x) => String(x).padStart(2, "0");
  const fname = "bullet-sheet-" + d.getFullYear() + "-" +
    pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + ".json";
  const blob = new Blob([data], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fname;
  a.click();
  URL.revokeObjectURL(a.href);
}

function doImport() {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = ".json,application/json";
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    f.text().then(t => {
      let parsed;
      try { parsed = JSON.parse(t); }
      catch (e) { alert("Файл повреждён или это не JSON:\n" + e.message); return; }
      // проверка структуры: ожидаем объект с sheets
      if (!parsed || typeof parsed !== "object" ||
          typeof parsed.sheets !== "object" || !parsed.current) {
        alert("Это не файл трекера: внутри нет полей sheets/current.\nИмпорт отменён, данные не тронуты.");
        return;
      }
      const d = new Date();
      const cur = parsed.current || (d.getFullYear() + "-" + (d.getMonth() + 1));
      const labels = (parsed.sheets[cur] && parsed.sheets[cur].labels || []).length;
      const ok = confirm(
        "Заменить все текущие записи данными из файла?\n\n" +
        "В файле: месяц " + cur + ", привычек в нём: " + labels + ".\n" +
        "Текущие данные на этой странице будут перезаписаны."
      );
      if (!ok) return;
      localStorage.setItem(IO_KEY, JSON.stringify(parsed));
      location.reload();
    }).catch(e => alert("Не удалось прочитать файл: " + e.message));
  };
  inp.click();
}

document.getElementById("exportBtn").addEventListener("click", doExport);
document.getElementById("importBtn").addEventListener("click", doImport);
/* ── Печать ── */
document.getElementById("printBtn").addEventListener("click", () => window.print());

/* ── Аналитика: сортировка привычек по проценту выполнения ──
   один клик — по убыванию, ещё один — по возрастанию, ещё один — обычный порядок */
const analyticsBtn = document.getElementById("analyticsBtn");

function paintAnalyticsBtn() {
  if (sortMode === "desc") analyticsBtn.textContent = "Аналитика ↓";
  else if (sortMode === "asc") analyticsBtn.textContent = "Аналитика ↑";
  else analyticsBtn.textContent = "Аналитика";
  analyticsBtn.classList.toggle("active", sortMode !== "none");
}

analyticsBtn.addEventListener("click", () => {
  sortMode = sortMode === "none" ? "desc" : sortMode === "desc" ? "asc" : "none";
  paintAnalyticsBtn();
  render();
});
paintAnalyticsBtn();

render();