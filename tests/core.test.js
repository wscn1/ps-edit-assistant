"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const c = require("../plugin/core.js");
const valid = { model: "ep-example", prompt: "测试", family: "5.5", size: "2K", watermark: true };
test("model IDs copied with invisible formatting are cleaned without accepting malformed IDs", () => {
  const id = "doubao-seedream-5-5-261028";
  for (const value of [id + "\u200b  ", "\ufeff\t" + id + "\r\n", "\u2066" + id + "\u2069", "\u00a0ep-example\u00a0"]) {
    assert.equal(c.buildRequest({...valid, model:value}).model, value.includes("ep-example") ? "ep-example" : id);
  }
  for (const value of ["ep example", '"ep-example"', "\u200b", "模型", "ep–example"]) assert.throws(() => c.buildRequest({...valid,model:value}));
});
test("Base64 roundtrip preserves binary across chunk boundaries", () => {
  for (const size of [1, 2, 3, 4, 12287, 12288, 12289, 50000]) {
    const bytes = crypto.randomBytes(size);
    assert.equal(c.encode(bytes), bytes.toString("base64"));
    assert.deepEqual(Buffer.from(c.decode(c.encode(bytes))), bytes);
  }
  for (const invalid of ["", "aaa", "%%%%", "A==="]) assert.throws(() => c.decode(invalid));
});
test("5.5 request excludes unsupported sequential and stream fields", () => {
  const body = c.buildRequest({ ...valid, transparent: true });
  assert.equal(body.background, "transparent");
  assert.equal(body.output_format, "png");
  assert.equal(body.response_format, "b64_json");
  assert.equal(body.sequential_image_generation, undefined);
  assert.equal(body.stream, undefined);
  assert.equal(body.apiKey, undefined);
});
test("4.0 omits 5.x-only fields and disables sequential generation", () => {
  const body = c.buildRequest({ ...valid, family: "4.0", size: "4K" });
  assert.equal(body.output_format, undefined);
  assert.equal(body.background, undefined);
  assert.equal(body.sequential_image_generation, "disabled");
});
test("invalid capabilities, empty inputs and excess references fail before network", () => {
  for (const patch of [{prompt: " "}, {model: ""}, {family:"5.5",size:"4K"}, {family:"4.0",size:"1.5K"}, {family:"5.0",transparent:true}, {images:Array(11).fill("a")}]) {
    assert.throws(() => c.buildRequest({...valid, ...patch}));
  }
  assert.equal(c.buildRequest({...valid,images:["data:a"]}).image, "data:a");
  assert.deepEqual(c.buildRequest({...valid,images:["a","b"]}).image, ["a","b"]);
});
function mock(event, status, payload, inspect) {
  return () => ({
    headers: {}, open(method,url) { this.method=method; this.url=url; },
    setRequestHeader(k,v) { this.headers[k]=v; },
    send(body) { if(inspect) inspect(this,body); this.status=status; this.responseText=payload; this[event](); }
  });
}
test("generation sends credentials only as Authorization to fixed endpoint", async () => {
  const png = Buffer.from([137,80,78,71,13,10,26,10]);
  const response = await c.generate("test-key", c.buildRequest(valid), null, mock("onload",200,JSON.stringify({data:[{b64_json:png.toString("base64"),size:"2K"}]}),(xhr,body) => {
    assert.equal(xhr.url,c.ENDPOINT);
    assert.equal(xhr.headers.Authorization,"Bearer test-key");
    assert.equal(xhr.timeout,300000);
    assert.equal(body.includes("test-key"),false);
  }));
  assert.equal(response.type,"png");
  assert.deepEqual(Buffer.from(response.bytes),png);
});
test("errors never echo arbitrary server messages or retry automatically", async () => {
  for (const status of [400,401,403,429,500]) {
    await assert.rejects(c.generate("key",{},null,mock("onload",status,JSON.stringify({error:{code:"Denied",message:"secret-key"}}))), err => !err.message.includes("secret-key") && err.message.includes(String(status)));
  }
  await assert.rejects(c.generate("key",{},null,mock("onload",200,"<html>")),/JSON/);
  await assert.rejects(c.generate("key",{},null,mock("onload",200,"null")),/结构/);
  await assert.rejects(c.generate("key",{},null,mock("onload",200,'{"data":[]}')),/未收到/);
  await assert.rejects(c.generate("key",{},null,mock("ontimeout")),/不会自动重试/);
  await assert.rejects(c.generate("key",{},null,mock("onerror")),/网络/);
  await assert.rejects(c.generate("",{},null,() => {throw new Error("must not call");}),/API Key/);
});
