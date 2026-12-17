(() => {
  const $ = id => document.getElementById(id);
  const local = document.documentElement.dataset.local === "yes";
  const audio = $("audio"), form = $("upload"), options = form.elements;
  const supported = window.isSecureContext && window.Worker && window.OfflineAudioContext && window.WebAssembly;
  let worker, deadline;
  let source, result, raw, timer, job, busy = false, demo = true, epoch = 0;
  let current = null, playhead, rows = [], bars = [];

  function node(tag,text) {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  }
  function error(message = "") {
    $("error").textContent = message;
    $("error").hidden = !message;
  }
  function lock(value) {
    busy = value;
    for (const field of [$("sample"),$("file"),$("json"),options.model_size,options.language,options.diarization]) field.disabled = value;
    $("submit").disabled = value || !!job || !$("file").files.length;
    $("cancel").hidden = !value || !job;
    $("retry").hidden = value || !job;
    $("lang").disabled = value || !supported;
    $("recognize").disabled = value || !supported || !$("file").files.length;
    $("stop").hidden = !value || local;
  }
  function clearResult() {
    result = raw = null;
    rows = [];
    bars = [];
    current = playhead = null;
    $("query").value = "";
    $("rail").replaceChildren();
    $("rail").hidden = true;
    $("segments").replaceChildren(node("p","Нет расшифровки."));
    for (const id of ["duration","words","speed","language"]) $(id).textContent = "—";
    for (const id of ["speakers","topics"]) $(id).replaceChildren();
    for (const id of ["txt","srt","save","query"]) $(id).disabled = true;
  }
  function changeAudio(url,title) {
    audio.pause();
    if (source) URL.revokeObjectURL(source);
    source = url.startsWith("blob:") ? url : null;
    audio.src = url;
    audio.hidden = false;
    $("name").textContent = title;
    $("time").textContent = "00:00";
  }
  function displayRows() {
    const q = $("query").value.trim().toLowerCase();
    const parent = $("segments");
    parent.replaceChildren();
    if (!result.segments.length) {
      parent.append(node("p",result.text.toLowerCase().includes(q) ? result.text : "Совпадений нет."));
      return;
    }
    rows = [];
    result.segments.forEach((s,i) => {
      if (!s.text.toLowerCase().includes(q)) return;
      const btn = node("button","");
      btn.append(node("small",clock(s.start)));
      const text = node("span","");
      if (s.speaker) text.append(node("b",s.speaker));
      text.append(s.text);
      btn.append(text);
      btn.onclick = () => seek(s.start);
      parent.append(btn);
      rows[i] = btn;
    });
    if (!parent.childElementCount) parent.append(node("p","Совпадений нет."));
    current = null;
    sync();
  }
  function seek(t) {
    if (audio.hidden || !Number.isFinite(audio.duration) || t >= audio.duration) {
      error("Проверь, что выбрана соответствующая аудиозапись и браузер поддерживает её формат.");
      return;
    }
    error();
    audio.currentTime = t;
    audio.play().catch(() => error("Не удалось начать воспроизведение."));
  }
  function sync() {
    const t = audio.currentTime;
    $("time").textContent = clock(t);
    if (!result?.segments.length) return;
    if (playhead) playhead.style.left = Math.min(t/result.duration*100,100) + "%";
    const next = result.segments.findIndex(s => s.start <= t && t < s.end);
    if (current === next) return;
    for (const elements of [rows,bars]) {
      elements[current]?.classList.remove("current");
      elements[next]?.classList.add("current");
    }
    current = next;
  }
  function present(data) {
    const parsed = readTranscript(data);
    clearResult();
    result = parsed;
    raw = data;
    $("duration").textContent = result.duration ? clock(result.duration) : "—";
    $("words").textContent = result.words;
    $("speed").textContent = result.speed ?? "—";
    $("language").textContent = String(result.language).toUpperCase();
    if (result.speakers.size) {
      $("speakers").append(node("h3","Время речи"));
      for (const [speaker,duration] of result.speakers) {
        const row = node("div","");
        row.className = "row";
        row.append(node("span",speaker),node("small",clock(duration)));
        $("speakers").append(row);
      }
    }
    for (const [word,count] of result.topics) {
      const btn = node("button",word + " · " + count);
      btn.onclick = () => { $("query").value = word; displayRows(); };
      $("topics").append(btn);
    }
    if (result.duration && result.segments.length && !audio.hidden) {
      $("rail").hidden = false;
      result.segments.forEach((s,i) => {
        const bar = node("button","");
        bar.title = clock(s.start) + " – " + clock(s.end);
        bar.setAttribute("aria-label",bar.title);
        bar.style.left = (s.start/result.duration*100) + "%";
        bar.style.width = ((s.end-s.start)/result.duration*100) + "%";
        bar.onclick = () => seek(s.start);
        $("rail").append(bar);
        bars[i] = bar;
      });
      playhead = node("i","");
      $("rail").append(playhead);
    }
    displayRows();
    for (const id of ["txt","save","query"]) $(id).disabled = false;
    $("srt").disabled = !result.segments.length;
  }

  async function example() {
    const version = ++epoch;
    clearTimeout(timer);
    job = null;
    demo = true;
    error();
    clearResult();
    form.reset();
    lock(false);
    changeAudio("meeting.wav","Перенос ремонта");
    $("status").textContent = "Загрузка примера…";
    try {
      const response = await fetch("example.json");
      if (!response.ok) throw new Error("Не удалось загрузить пример.");
      const data = await response.json();
      if (version !== epoch) return;
      present(data);
      $("status").textContent = "Синтетический голос · готовая разметка по исходному тексту · английский язык";
    } catch (e) {
      if (version === epoch) { error(e.message); $("status").textContent = "Пример недоступен."; }
    }
  }

  $("file").onchange = () => {
    const file = $("file").files[0];
    if (!file) { lock(false); return; }
    if (!file.size || file.size >= 500*1024*1024 || !/\.(wav|mp3|ogg|flac|m4a|webm|opus)$/i.test(file.name)) {
      $("file").value = "";
      lock(false);
      error("Нужен непустой аудиофайл до 500 МБ в формате WAV, MP3, OGG, FLAC, M4A, WebM или Opus.");
      return;
    }
    ++epoch;
    job = null;
    error();
    clearResult();
    $("json").value = "";
    demo = false;
    changeAudio(URL.createObjectURL(file),file.name);
    lock(false);
    $("status").textContent = local ? "Запись готова к отправке на локальный сервер." :
      "Запись готова. Запусти распознавание или импортируй готовый JSON.";
  };
  $("json").onchange = async () => {
    const file = $("json").files[0];
    if (!file) return;
    const version = ++epoch;
    error();
    try {
      if (file.size > 10*1024*1024) throw new Error("JSON должен быть не больше 10 МБ.");
      const data = JSON.parse(await file.text());
      if (version !== epoch) return;
      readTranscript(data);
      if (demo) {
        audio.hidden = true;
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        $("name").textContent = file.name;
        $("time").textContent = "";
      }
      present(data);
      $("status").textContent = "Импортировано из " + file.name + ". Сегменты и показатели взяты из файла.";
    } catch (e) {
      if (version === epoch) error(e instanceof SyntaxError ? "Не удалось прочитать JSON." : e.message);
    } finally { if (version === epoch) $("json").value = ""; }
  };
  $("sample").onclick = example;
  $("query").oninput = displayRows;
  audio.ontimeupdate = sync;
  audio.onerror = () => { if (!audio.hidden) error("Запись недоступна для воспроизведения в браузере."); };

  function download(ext,type,text) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text],{type}));
    link.download = "transcript." + ext;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),1000);
  }
  $("txt").onclick = () => download("txt","text/plain",result.text);
  $("srt").onclick = () => download("srt","application/x-subrip",subtitles(result.segments));
  $("save").onclick = () => download("json","application/json",JSON.stringify(raw,null,2));

  async function api(path,method = "GET",body) {
    if (!local || !window.CONFIG?.apiKey) throw new Error("Проверь API_KEY в настройках локального сервера.");
    const response = await fetch("/api/" + path,{method,body,headers:{"X-API-Key":window.CONFIG.apiKey},
      signal:AbortSignal.timeout(body ? 300000 : 15000)});
    if (!response.ok) throw new Error("Ошибка API · HTTP " + response.status);
    return response.json();
  }
  async function poll() {
    const version = ++epoch;
    error();
    lock(true);
    try {
      const path = "jobs/" + encodeURIComponent(job);
      const state = await api(path);
      if (version !== epoch) return;
      if (state.status === "completed") {
        const data = await api(path + "/result");
        if (version !== epoch) return;
        present(data);
        $("status").textContent = "Готово · " + job;
      } else if (["queued","processing"].includes(state.status)) {
        $("status").textContent = (state.status === "queued" ? "В очереди" : "Распознавание · " + state.progress + "%") + " · " + job;
        timer = setTimeout(poll,2500);
        return;
      } else if (["failed","cancelled"].includes(state.status)) {
        $("status").textContent = (state.status === "cancelled" ? "Отменено" : "Ошибка обработки. Проверь историю заданий") + " · " + job;
      } else throw new Error("Неизвестный статус задания.");
      job = null;
    } catch (e) {
      if (version !== epoch) return;
      error(e.message);
      $("status").textContent = "Статус не подтверждён · " + job;
    }
    lock(false);
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || job || !local || !$("file").files[0]) return;
    error();
    clearResult();
    lock(true);
    $("status").textContent = "Отправка записи…";
    const fd = new FormData();
    fd.append("file",$("file").files[0]);
    fd.append("model_size",options.model_size.value);
    fd.append("enable_diarization",String(options.diarization.checked));
    fd.append("enable_timestamps","true");
    fd.append("output_format","json");
    if (options.language.value) fd.append("language",options.language.value);
    try {
      const response = await api("transcribe/file","POST",fd);
      if (!response.job_id) throw new Error("API не вернул номер задания.");
      job = response.job_id;
      poll();
    } catch (e) {
      error(e.message);
      $("status").textContent = "Проверь историю заданий перед повторной отправкой.";
      lock(false);
    }
  };
  $("retry").onclick = poll;
  $("cancel").onclick = async () => {
    ++epoch;
    clearTimeout(timer);
    $("cancel").disabled = true;
    try {
      await api("jobs/" + encodeURIComponent(job),"DELETE");
      $("status").textContent = "Задание отменено · " + job;
      job = null;
    } catch (e) { error(e.message); $("status").textContent = "Отмена не подтверждена · " + job; }
    $("cancel").disabled = false;
    lock(false);
  };
  function finish(message, problem = "") {
    ++epoch;
    worker?.terminate();
    worker = undefined;
    clearTimeout(deadline);
    lock(false);
    $("status").textContent = message;
    error(problem);
  }
  $("stop").onclick = () => finish("Обработка остановлена.");
  $("recognize").onclick = async () => {
    const file = $("file").files[0];
    if (busy || local || !supported || !file) return;
    if (file.size > 32*1024*1024 || !Number.isFinite(audio.duration) || audio.duration > 300 || audio.duration <= 0) {
      error("Нужна запись до 32 МБ и 5 минут с известной длительностью. Дождись загрузки аудио или выбери WAV.");
      return;
    }
    const version = ++epoch;
    const language = $("lang").value;
    lock(true);
    error();
    $("status").textContent = "Подготовка аудио…";
    deadline = setTimeout(()=>finish("Время ожидания истекло.", "Попробуй короткую запись."),600000);
    try {
      const buffer = await new OfflineAudioContext(1,1,16000).decodeAudioData(await file.arrayBuffer());
      if (version !== epoch) return;
      if (buffer.duration>300 || buffer.sampleRate!==16000) throw Error();
      const samples = new Float32Array(buffer.length);
      for (let k=0;k<buffer.numberOfChannels;k++) {
        const channel=buffer.getChannelData(k);
        for(let i=0;i<samples.length;i++) samples[i]+=channel[i]/buffer.numberOfChannels;
      }
      $("status").textContent = "Загружаю Whisper tiny…";
      worker = new Worker("whisper-worker.js", {type:"module"});
      worker.onerror = () => {
        if (version===epoch) finish("Обработка прервана.", "Браузер не смог запустить фоновое распознавание. Можно импортировать JSON.");
      };
      worker.onmessage = ({data}) => {
        if (version!==epoch) return;
        if (data.status) { $("status").textContent = data.status; return; }
        if (data.error) { finish("Ошибка распознавания.",data.error); return; }
        try {
          present(fromWhisper(data.result,buffer.duration,language));
          finish("Whisper tiny · результат получен в браузере" + (result.segments.length ? "." : " · без временной разметки."));
        } catch(e) { finish("Распознавание не дало результата.", e.message); }
      };
      worker.postMessage({samples,language},[samples.buffer]);
    } catch {
      if (version===epoch) finish("Обработка не началась.", "Проверь формат аудио и поддержку фоновой обработки. Можно импортировать JSON.");
    }
  };
  $("offline").hidden = local;
  if (!supported) $("requirements").textContent = "Нужны HTTPS, WebAssembly, Web Audio и Web Workers. Доступен импорт JSON.";
  $("options").hidden = $("history").hidden = !local;
  $("importer").hidden = local;
  $("mode").textContent = local ? "Распознавание на локальном сервере через Faster Whisper. Для разделения голосов нужна настроенная диаризация." :
    "Открой свой файл и распознай речь на устройстве или добавь готовый JSON. Аудио остаётся в браузере.";
  example();
})();
