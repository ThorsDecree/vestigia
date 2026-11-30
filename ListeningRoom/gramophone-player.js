"use strict";
const $ = id => document.getElementById(id);
const track = JSON.parse($("trackData").textContent);
const player = $("player");
const plots = [$("wave"), $("spectrum")];
const maxTime = Math.floor(track.duration * 100) / 100;
let selection = track.passage;
let view = [0, track.duration];
let stopAt = null;
let loop = false;
let drag = null;
const noteKey = "gramophone.notes." + track.sha256;
let notes = [];
try {
  const saved = JSON.parse(localStorage.getItem(noteKey));
  if (Array.isArray(saved)) notes = saved;
} catch {}

const timecode = seconds => {
  const cents = Math.round(seconds * 100);
  return Math.floor(cents / 6000) + ":" + (cents % 6000 / 100).toFixed(2).padStart(5, "0");
};
const measurement = (value, unit) => value == null ? "Unavailable" : value.toFixed(1) + " " + unit;
$("format").textContent = [
  timecode(track.duration), track.codec.toUpperCase(),
  (track.rate / 1000) + " kHz", track.channels === 2 ? "Stereo" : "Mono",
  track.bitrate ? Math.round(track.bitrate / 1000) + " kbps" : null
].filter(Boolean).join(" · ");
for (const [label, value] of [
  ["Integrated loudness", measurement(track.measured.lufs, "LUFS")],
  ["True peak", measurement(track.measured.truePeak, "dBTP")],
  ["Loudness range", measurement(track.measured.lra, "LU")],
  ["Strongest pulse", track.tempo.length ? track.tempo[0].bpm + " BPM" : "Undetermined"]
]) {
  const group = document.createElement("div");
  const term = document.createElement("dt");
  const definition = document.createElement("dd");
  term.textContent = label;
  definition.textContent = value;
  group.append(term, definition);
  $("metrics").append(group);
}
$("pulse").textContent = track.tempo.length
  ? "Pulse candidates · " + track.tempo.map(row => row.bpm + " BPM (" + row.strength + ")").join(" · ")
  : "The onset envelope did not yield a clear repeating pulse.";
$("provenance").textContent = track.filename + " · SHA-256 " + track.sha256;

const colors = [
  [0,[13,8,21]], [.22,[46,17,64]], [.44,[113,28,89]],
  [.64,[201,57,109]], [.83,[246,132,117]], [1,[255,232,158]]
];
const palette = Array.from({length:256}, (_,value) => {
  const index = colors.findIndex(stop => stop[0] >= value / 255);
  if (!index) return colors[0][1];
  const [left, start] = colors[index-1];
  const [right, end] = colors[index];
  const weight = (value / 255 - left) / (right - left);
  return start.map((part, channel) => Math.round(part + weight * (end[channel] - part)));
});
const spectral = document.createElement("canvas");
spectral.width = track.rms.length;
spectral.height = track.bands;
const pixels = spectral.getContext("2d");
const frame = pixels.createImageData(spectral.width, spectral.height);
const bytes = atob(track.spectrum);
for (let x = 0; x < spectral.width; x++) {
  for (let band = 0; band < spectral.height; band++) {
    const index = ((spectral.height - band - 1) * spectral.width + x) * 4;
    frame.data.set(palette[bytes.charCodeAt(x * spectral.height + band)], index);
    frame.data[index + 3] = 255;
  }
}
pixels.putImageData(frame, 0, 0);

const leftMargin = 45;
const rightMargin = 17;
function draw(canvas) {
  const {width, height} = canvas.getBoundingClientRect();
  const density = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * density);
  const pixelHeight = Math.round(height * density);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(density, 0, 0, density, 0, 0);
  ctx.fillStyle = "#120b16";
  ctx.fillRect(0, 0, width, height);
  const plotWidth = width - leftMargin - rightMargin;
  const plotHeight = height - 23;
  if (plotWidth <= 0) return;
  const span = view[1] - view[0];
  const xFor = time => leftMargin + (time - view[0]) / span * plotWidth;
  ctx.save();
  ctx.beginPath();
  ctx.rect(leftMargin, 0, plotWidth, plotHeight);
  ctx.clip();
  if (canvas.id === "spectrum") {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(spectral, view[0] / track.step, 0, span / track.step, track.bands,
      leftMargin, 0, plotWidth, plotHeight);
  } else {
    const peak = Math.max(1, ...track.upper, -Math.min(...track.low));
    const middle = plotHeight / 2;
    ctx.strokeStyle = "#ed82a3";
    ctx.beginPath();
    for (let pixel = 0; pixel < plotWidth; pixel++) {
      const i = Math.floor((view[0] + pixel / plotWidth * span) / track.step);
      const j = Math.min(track.low.length, Math.ceil((view[0] + (pixel+1) / plotWidth * span) / track.step));
      const min = Math.min(...track.low.slice(i, j));
      const max = Math.max(...track.upper.slice(i, j));
      ctx.moveTo(leftMargin + pixel, middle - max / peak * (middle - 3));
      ctx.lineTo(leftMargin + pixel, middle - min / peak * (middle - 3));
    }
    ctx.stroke();
  }

  ctx.fillStyle = "#ffd4842b";
  const highlight = drag ? [Math.min(drag.start, drag.end), Math.max(drag.start, drag.end)] : selection;
  ctx.fillRect(xFor(highlight[0]), 0, xFor(highlight[1]) - xFor(highlight[0]), plotHeight);
  ctx.strokeStyle = "#ffe1ac";
  ctx.beginPath();
  ctx.moveTo(xFor(player.currentTime), 0);
  ctx.lineTo(xFor(player.currentTime), plotHeight);
  ctx.stroke();
  ctx.restore();

  ctx.font = "11px system-ui";
  ctx.fillStyle = "#d3abbc";
  const target = span / (width < 560 ? 3 : 6);
  const step = [0.1,0.25,0.5,1,2,5,10,15,30,60,120,300].find(tick => tick >= target) || 600;
  for (let time = Math.ceil(view[0] / step) * step; time <= view[1]; time += step) {
    ctx.textAlign = "center";
    ctx.fillText(timecode(time).replace(/\.00$/, ""), Math.min(xFor(time), width - 19), height - 6);
  }
  if (canvas.id === "spectrum") {
    ctx.textAlign = "right";
    for (const [frequency,label] of [[50,"50 Hz"],[200,"200 Hz"],[1000,"1 kHz"],[4000,"4 kHz"],[12000,"12 kHz"]]) {
      if (frequency >= track.maxHz) continue;
      const y = plotHeight * (1 - Math.log(frequency / track.minHz) / Math.log(track.maxHz / track.minHz));
      ctx.fillText(label, leftMargin - 4, Math.max(11, y + 4));
    }
  }
}
function redraw() { plots.forEach(draw); }
function setSelection(start, end) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > maxTime || end <= start) {
    $("passage").textContent = "Choose an increasing range within the track.";
    return false;
  }
  selection = [start, end];
  $("start").value = start.toFixed(2);
  $("end").value = end.toFixed(2);
  const values = track.rms.slice(Math.floor(start / track.step), Math.ceil(end / track.step));
  const rms = Math.sqrt(values.reduce((sum, value) => sum + value ** 2, 0) / values.length);
  $("passage").textContent = timecode(start) + " to " + timecode(end) + " · " +
    (end-start).toFixed(2) + " s · " + (rms > 0 ? (20*Math.log10(rms)).toFixed(1) + " dBFS RMS" : "silent at display resolution");
  redraw();
  return true;
}
function readSelection() {
  return setSelection(parseFloat($("start").value), parseFloat($("end").value));
}
function pointerTime(event, canvas) {
  const bounds = canvas.getBoundingClientRect();
  const fraction = (event.clientX - bounds.left - leftMargin) / (bounds.width - leftMargin - rightMargin);
  return Math.max(view[0], Math.min(view[1], view[0] + fraction * (view[1]-view[0])));
}
for (const canvas of plots) {
  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || drag) return;
    const start = pointerTime(event, canvas);
    drag = {start, end:start};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (!drag) return;
    drag.end = pointerTime(event, canvas);
    redraw();
  });
  canvas.addEventListener("pointerup", event => {
    if (!drag) return;
    const [start,end] = [drag.start, pointerTime(event,canvas)].sort((a,b)=>a-b);
    drag = null;
    if (end-start < 0.08) {
      stopAt = null;
      player.currentTime = start;
      redraw();
    } else {
      setSelection(Number(start.toFixed(2)), Math.min(maxTime, Number(end.toFixed(2))));
    }
  });
  canvas.addEventListener("pointercancel", () => { drag = null; redraw(); });
}
$("start").max = $("end").max = maxTime;
$("start").addEventListener("change", readSelection);
$("end").addEventListener("change", readSelection);
$("play").addEventListener("click", async () => {
  if (!readSelection()) return;
  stopAt = [...selection];
  player.currentTime = stopAt[0];
  try { await player.play(); } catch { $("passage").textContent = "The browser could not load or play the audio."; }
});
$("loop").addEventListener("click", () => {
  loop = !loop;
  $("loop").setAttribute("aria-pressed", String(loop));
});
$("zoom").addEventListener("click", () => {
  if (readSelection()) { view = [...selection]; redraw(); }
});
$("whole").addEventListener("click", () => { view = [0,track.duration]; redraw(); });
player.addEventListener("timeupdate", redraw);
function checkPlayback() {
  if (player.paused) return;
  if (stopAt && player.currentTime >= stopAt[1]) {
    if (loop) player.currentTime = stopAt[0];
    else { player.pause(); stopAt = null; }
  }
  requestAnimationFrame(checkPlayback);
}
player.addEventListener("play", () => requestAnimationFrame(checkPlayback));
player.addEventListener("ended", () => {
  if (stopAt && loop) {
    player.currentTime = stopAt[0];
    player.play().catch(() => {});
  }
});

function renderNotes() {
  const list = $("notesList");
  list.replaceChildren();
  for (const item of notes) {
    const row = document.createElement("li");
    const load = document.createElement("button");
    const message = document.createElement("p");
    load.type = "button";
    load.textContent = item.author + " · " + timecode(item.start) + "–" + timecode(item.end);
    load.addEventListener("click", () => {
      if (!setSelection(item.start, item.end)) return;
      view = [...selection];
      stopAt = null;
      player.currentTime = item.start;
      redraw();
    });
    message.textContent = item.text;
    row.append(load,message);
    list.append(row);
  }
}
$("noteForm").addEventListener("submit", event => {
  event.preventDefault();
  if (!readSelection()) return;
  const author = $("author").value.trim();
  const note = $("note").value.trim();
  if (!author || !note) return;
  notes.push({author, text:note, start:selection[0], end:selection[1], created:new Date().toISOString()});
  try {
    localStorage.setItem(noteKey, JSON.stringify(notes));
    $("noteStatus").textContent = "Saved in this browser. Export a copy to keep or share.";
  } catch {
    $("noteStatus").textContent = "Browser storage is unavailable. Export notes before closing.";
  }
  $("note").value = "";
  renderNotes();
});
$("export").addEventListener("click", () => {
  const data = JSON.stringify({track:track.title, sha256:track.sha256, notes}, null, 2);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], {type:"application/json"}));
  link.download = "gramophone-notes.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
new ResizeObserver(redraw).observe($("wave"));
setSelection(...selection);
renderNotes();
