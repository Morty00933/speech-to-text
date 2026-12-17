function clock(seconds, milliseconds = false) {
  const ms = Math.round(seconds * 1000);
  const two = n => String(n).padStart(2,"0");
  const head = ms >= 3600000 || milliseconds ? two(Math.floor(ms / 3600000)) + ":" : "";
  return head + two(Math.floor(ms/60000) % 60) + ":" + two(Math.floor(ms/1000) % 60) +
    (milliseconds ? "," + String(ms % 1000).padStart(3,"0") : "");
}

function readTranscript(data) {
  const segments = data?.segments ?? [];
  if (!Array.isArray(segments) || segments.length > 20000 ||
      segments.some(s => !s || !Number.isFinite(s.start) || !Number.isFinite(s.end) ||
        s.start < 0 || s.end < s.start || s.end > 604800 || typeof s.text !== "string" ||
        (s.speaker != null && typeof s.speaker !== "string"))) {
    throw new Error("Проверь интервалы и текст сегментов в JSON.");
  }
  const sorted = segments.slice().sort((a,b) => a.start-b.start);
  const text = typeof data?.text === "string" && data.text.trim() ? data.text : sorted.map(s => s.text).join(" ");
  if (!text.trim()) throw new Error("Расшифровка не содержит текста.");
  const length = data?.metadata?.duration;
  const duration = sorted.reduce((t,s) => Math.max(t,s.end),Number.isFinite(length) && length > 0 ? length : 0);
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu) || [];
  const exclude = new Set("the and are was has for with from can will our you how one this that при как или что это его она без для все был под над уже есть так ещё только".split(" "));
  const counts = new Map(), speakers = new Map();
  for (const word of words) {
    if (word.length >= 3 && !exclude.has(word) && /\p{L}/u.test(word)) counts.set(word,(counts.get(word) ?? 0)+1);
  }
  for (const s of sorted) if (s.speaker) speakers.set(s.speaker,(speakers.get(s.speaker) ?? 0)+s.end-s.start);
  const topics = [...counts].sort((a,b) => b[1]-a[1]).slice(0,8);
  return {segments: sorted, duration, text, topics, speakers, words:words.length,
    language: data?.metadata?.language || "—", speed:duration ? Math.round(words.length * 60 / duration) : null};
}

function fromWhisper(input, duration, language) {
  if (!input?.text?.trim()) throw Error("Речь не обнаружена. Проверь файл и язык.");
  const chunks = input.chunks || [];
  const segments = chunks.map((c,i) => {
    const [start,end] = c.timestamp ?? [];
    return {start, end: end ?? chunks[i+1]?.timestamp?.[0] ?? duration, text:c.text.trim()};
  });
  if (segments.some(s=>!Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 ||
      s.start >= s.end || s.start >= duration)) {
    segments.length = 0;
  }
  for (const s of segments) s.end = Math.min(duration,s.end);
  return {text: input.text.trim(), segments, metadata:{duration,language:language || "авто",model:"whisper-tiny"}};
}

function subtitles(segments) {
  return segments.map((s,i) => (i+1) + "\n" + clock(s.start,true) + " --> " + clock(s.end,true) + "\n" +
    (s.speaker ? s.speaker + ": " : "") + s.text.trim().replace(/\s+/g," ")).join("\n\n") + "\n";
}
