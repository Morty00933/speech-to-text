const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const studio = path.resolve(__dirname, "../services/nginx/frontend/studio");
const read = file => fs.readFileSync(path.join(studio,file),"utf8");
const { clock, readTranscript, subtitles } = vm.runInNewContext(read("analysis.js") +
  ";({clock,readTranscript,subtitles})");

test("Worker distinguishes a failed CDN load from a failed transcription",async()=>{
  const source = read("whisper-worker.js").replace(/await import\(.+?\)/,"await runtime()");
  const messages = [];
  const self = {postMessage: m=>messages.push(m)};
  const fail = async()=>{ throw Error("offline") };
  for (const [runtime, message] of [
    [fail,/загрузить Whisper/],
    [async()=>({pipeline:async()=>fail,env:{backends:{onnx:{wasm:{}}}}}),/распознать речь/]
  ]) {
    vm.runInNewContext(source,{self,runtime});
    await self.onmessage({data:{samples:new Float32Array(10),language:"ru"}});
    assert.match(messages.at(-1).error,message);
  }
});

test("Whisper output is compatible with JSON, subtitles and missing end times",()=>{
  const convert = vm.runInNewContext(read("analysis.js")+";fromWhisper");
  const data = convert({text:" Слышно хорошо",chunks:[
    {text:"Слышно",timestamp:[0,null]}, {text:" хорошо",timestamp:[1.2,null]}
  ]},3.5,"ru");
  assert.equal(readTranscript(data).language,"ru");
  assert.equal(data.segments[0].end,1.2);
  assert.equal(data.segments[1].end,3.5);
  assert.match(subtitles(data.segments),/00:00:03,500/);
  assert.equal(convert({text:"hello",chunks:[{text:"hello",timestamp:[null,6]}]},3,"").segments.length,0);
  assert.throws(()=>convert({text:" "},3,"en"));
});

test("Demo timestamps cover the supplied WAV", () => {
  const data = readTranscript(JSON.parse(read("example.json")));
  const wav = fs.readFileSync(path.join(studio,"meeting.wav"));
  assert.equal(wav.toString("ascii",0,4),"RIFF");
  const seconds = wav.readUInt32LE(wav.indexOf("data")+4) / wav.readUInt32LE(28);
  assert.ok(Math.abs(data.segments.at(-1).end - seconds) < .001);
  assert.equal(data.segments.length,5);
  assert.equal(new Map(data.topics).get("batches"),3);
  assert.equal(data.words,data.text.split(" ").length);
});
test("Chronological export, SRT carry, speakers and Russian text", () => {
  const data = readTranscript({segments:[
    {start:59.9998,end:61,text:"План на завтра",speaker:"A"},
    {start:0,end:3,text:"Согласовать план",speaker:"B"}
  ]});
  assert.equal(data.words,5);
  assert.equal(data.speed,5);
  assert.equal(data.speakers.get("B"),3);
  assert.equal(data.topics[0][0],"план");
  assert.match(subtitles(data.segments),/^1\n00:00:00,000 --> 00:00:03,000\nB: Согласовать план\n\n2\n00:01:00,000/);
  assert.equal(clock(3600.055,true),"01:00:00,055");
});
test("Reject malformed imports and retain text without timestamps", () => {
  for (const data of [{},null,{segments:[null]},{segments:[{start:-1,end:1,text:"text"}]},
      {segments:[{start:2,end:1,text:"text"}]}, {segments:[{start:0,end:NaN,text:"text"}]}]) {
    assert.throws(() => readTranscript(data));
  }
  assert.equal(readTranscript({text:"Пример"}).speed,null);
});
