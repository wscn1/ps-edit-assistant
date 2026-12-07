"use strict";
const core = require("./core.js");
const REQ = "jimeng_i2i_seed3_tilesr_cvtob";
function body(image, resolution, scale) {
  if (!["4k", "8k"].includes(resolution) || !Number.isInteger(scale) || scale < 0 || scale > 100) throw new Error("超清尺寸或细节参数无效。");
  if (!image || image.length * 3 / 4 > 4700000) throw new Error("超清输入须小于 4.7MB。");
  return { req_key: REQ, binary_data_base64: [image], resolution, scale };
}
function post(path, key, payload, factory, signal) {
  if (!key || /[^\x21-\x7e]/.test(key)) return Promise.reject(new Error("请在账号设置填写智能超清 API Key。"));
  return new Promise((resolve,reject) => {
    const xhr = factory ? factory() : new XMLHttpRequest();
    const abort = () => xhr.abort();
    if (signal && signal.aborted) { reject(new Error("查询已暂停。")); return; }
    if (signal) signal.addEventListener("abort",abort,{once:true});
    const finish = (fn,value) => { if (signal) signal.removeEventListener("abort",abort); fn(value); };
    xhr.open("POST", "https://openapi.cv.volces.com/api/common/v3/" + path);
    xhr.timeout = 120000;
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.setRequestHeader("Authorization", "Bearer " + key);
    xhr.onload = () => {
      try {
        const r = JSON.parse(xhr.responseText);
        if (xhr.status < 200 || xhr.status >= 300 || !r || r.code !== 10000) {
          const code = r && Number.isInteger(r.code) ? r.code : "未知";
          throw new Error("智能超清请求失败，HTTP " + xhr.status + " / " + code + "。请检查服务开通、密钥和额度。");
        }
        if (!r.data) throw new Error("智能超清返回数据为空。");
        finish(resolve,r.data);
      } catch(e) { finish(reject,e instanceof SyntaxError ? new Error("智能超清响应格式无效。") : e); }
    };
    xhr.onerror = xhr.ontimeout = () => finish(reject,new Error("超清连接中断或超时；不会自动重新提交。已取得任务 ID 时可继续查询，否则请先检查控制台计费记录。"));
    xhr.onabort = () => finish(reject,new Error("查询已暂停。"));
    xhr.send(JSON.stringify(payload));
  });
}
async function submit(key, payload, factory) {
  const data = await post("submit_task_v2",key,payload,factory);
  if (typeof data.task_id !== "string" || !data.task_id) throw new Error("未取得超清任务 ID，请检查控制台后再提交。");
  return data.task_id;
}
async function query(key,id,factory,signal) {
  const data = await post("get_result_v2",key,{req_key:REQ,task_id:id,req_json:JSON.stringify({return_url:false})},factory,signal);
  if (["in_queue","generating"].includes(data.status)) return null;
  if (["not_found","expired"].includes(data.status)) {
    const error = new Error("超清任务不存在或已过期，请重新发起。"); error.terminal = true; throw error;
  }
  if (data.status !== "done") throw new Error("未知超清任务状态，请稍后继续查询。");
  const b64 = data.binary_data_base64 && data.binary_data_base64[0];
  if (!b64) throw new Error("任务已结束，但未返回 Base64 图片。请检查控制台；不会重新提交。");
  const bytes = core.decode(b64);
  return { bytes, type:core.imageType(bytes) };
}
module.exports = { body, post, submit, query };
