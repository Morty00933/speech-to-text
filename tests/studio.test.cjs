const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const studio = path.resolve(__dirname, "../services/nginx/frontend/studio");
const read = file => fs.readFileSync(path.join(studio,file),"utf8");
const { clock, readTranscript, subtitles } = vm.runInNewContext(read("analysis.js") +
  ";({clock,readTranscript,subtitles})");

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
