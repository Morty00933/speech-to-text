// This module is loaded only after the user starts recognition.
self.onmessage = async ({data:{samples,language}}) => {
  let ready = false;
  try {
    const {pipeline, env} = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js");
    env.allowLocalModels = false;
    env.backends.onnx.wasm.numThreads = 1;
    const model = await pipeline("automatic-speech-recognition","onnx-community/whisper-tiny",{
      device:"wasm", dtype:"q8", revision:"ff4177021cc41f7db950912b73ea4fdf7d01d8e7",
      progress_callback(e) {
        if (e.status === "progress" && e.file.endsWith(".onnx") && Number.isFinite(e.progress)) {
          self.postMessage({status:"Загрузка весов · " + e.file.split("/").pop() + " · " + Math.floor(e.progress) + "%"});
        }
      }
    });
    ready = true;
    self.postMessage({status:"Распознавание на устройстве. Для длинных записей понадобится несколько минут…"});
    const result = await model(samples,{
      language, task:"transcribe", return_timestamps:true,
      chunk_length_s:30, stride_length_s:5
    });
    self.postMessage({result});
  } catch {
    self.postMessage({error:ready ? "Не удалось распознать речь. Попробуй более короткую запись." :
      "Не удалось загрузить Whisper. Проверь интернет, доступ к Hugging Face и поддержку WebAssembly."});
  }
};
