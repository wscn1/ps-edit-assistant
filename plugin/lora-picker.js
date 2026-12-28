"use strict";
const lora = require("./lora.js");

// Keep the same click targets through expansion, selection and workflow changes.
function mount({document, prefs, apps, ui, status}) {
  const $ = id => document.getElementById(id);
  const select = $("loraSelect"), list = $("inpaintLoraList"), field = $("inpaintLoraName");
  const defaults = new Set([lora.DEFAULT, ...Object.values(apps).map(a => a.defaultLora).filter(Boolean)]);
  const choices = new Map(), selections = new Map();
  const key = id => "lora-selected-" + id;
  let custom = lora.load(prefs).filter(name => !defaults.has(name));
  let app, selected = lora.DEFAULT, busy = false, expanded = false, adding = false, pending;
  const enabled = () => app && app.loraNode && (app.id !== "inpaint" || $("inpaintUseLora").checked);
  const available = () => !busy && enabled();
  const add = ui.iconButton("plus", "添加 LoRA 文件名", () => {
    if (!available()) return;
    if (!adding) field.value = "";
    show(adding ? "" : "add");
    if (adding && field.focus) field.focus();
  });
  $("loraHead").appendChild(add);
  select.appendChild(ui.icon("chevron-down",16));

  function show(view) {
    if (pending) {
      pending.row.removeChild(pending.box);
      pending = null;
    }
    expanded = view === "list";
    adding = view === "add";
    list.style.display = expanded ? "block" : "none";
    $("loraAdd").style.display = adding ? "block" : "none";
    select.style.display = adding ? "none" : "flex";
    select.setAttribute("aria-expanded",String(expanded));
    add.setAttribute("aria-expanded",String(adding));
  }
  // A docked panel can end immediately below the selector. After UXP lays
  // out the rows, scroll only the hidden part into view, without moving focus.
  function reveal() {
    if (!expanded || !list.getBoundingClientRect) return;
    const panel = $("scrollArea"), bounds = list.getBoundingClientRect();
    const row = (pending || choices.get(selected)).row.getBoundingClientRect();
    if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
    else if (row.top < bounds.top) list.scrollTop -= bounds.top - row.top;
    const viewport = panel.getBoundingClientRect();
    const bottom = Math.min(bounds.bottom + 4, select.getBoundingClientRect().top + viewport.height);
    if (bottom > viewport.bottom) panel.scrollTop += bottom - viewport.bottom;
  }
  function sync() {
    const disabled = !available();
    ui.disable(select,disabled);
    ui.disable(add,disabled);
    $("inpaintUseLora").disabled = busy;
    field.disabled = $("inpaintSaveLora").disabled = $("loraCancel").disabled = disabled;
    for (const item of choices.values()) {
      ui.disable(item.pick,disabled);
      if (item.remove) ui.disable(item.remove,disabled);
    }
  }
  function display(name) {
    selected = name;
    $("loraCaption").textContent = name.replace(/\.safetensors$/i,"");
    select.setAttribute("title",name);
    select.setAttribute("aria-label","选择 LoRA，当前为 " + name);
    for (const [value,item] of choices) {
      item.pick.setAttribute("aria-pressed",String(value === name));
      item.check.style.opacity = value === name ? "1" : "0";
    }
  }
  function choose(name) {
    if (!available() || !choices.has(name)) return;
    selections.set(app.id,name);
    try { prefs.setItem(key(app.id),name); } catch (_) {}
    display(name);
    show("");
  }
  function save(names) {
    try {
      lora.save(prefs,names);
      custom = names;
      return true;
    } catch (_) {
      status("无法保存本机 LoRA 列表，请检查存储。",true);
      return false;
    }
  }
  function removeName(name) {
    if (!available() || !pending || pending.name !== name || defaults.has(name)) return;
    if (!save(custom.filter(value => value !== name))) return;
    for (const id of Object.keys(apps)) {
      if (selections.get(id) === name) selections.delete(id);
      try { if (prefs.getItem(key(id)) === name) prefs.removeItem(key(id)); } catch (_) {}
    }
    show("list");
    list.removeChild(choices.get(name).row);
    choices.delete(name);
    if (selected === name) display(app.defaultLora || lora.DEFAULT);
    status("已移除本机 LoRA 名称。");
  }
  function confirmRemove(name) {
    if (!available() || !expanded || defaults.has(name)) return;
    const cancel = pending && pending.name === name;
    show("list");
    if (cancel) return;
    const row = choices.get(name).row, box = document.createElement("div");
    box.className = "loraConfirm";
    for (const label of ["确认移除","取消"]) {
      const button = document.createElement("button");
      button.className = "small";
      button.textContent = label;
      button.addEventListener("click",() => label === "确认移除" ? removeName(name) : show("list"));
      box.appendChild(button);
    }
    row.appendChild(box);
    pending = {name,row,box};
    setTimeout(reveal,0);
  }
  function appendChoice(name) {
    const row = ui.element("div","loraItem"), line = ui.element("div","loraLine");
    const pick = ui.element("div","loraPick"), check = ui.icon("check",16);
    ui.describe(pick,name);
    pick.appendChild(check);
    pick.appendChild(ui.element("span","loraName",name));
    ui.activate(pick,() => { if (expanded) choose(name); });
    line.appendChild(pick);
    const item = {row,pick,check};
    if (!defaults.has(name)) {
      item.remove = ui.iconButton("trash","移除本机名称 " + name,() => confirmRemove(name));
      line.appendChild(item.remove);
    }
    row.appendChild(line);
    list.appendChild(row);
    choices.set(name,item);
  }
  function saveName() {
    if (!adding || !available()) return;
    let name;
    try { name = lora.name(field.value); }
    catch (err) { status(err.message,true); return; }
    if (!choices.has(name)) {
      if (custom.length >= 30) return status("最多保存 30 个自定义模型，请先移除不再使用的名称。",true);
      if (!save([...custom,name])) return;
      appendChoice(name);
    }
    choose(name);
    status("LoRA 名称已保存。");
  }
  function workflow(next) {
    app = next;
    show("");
    $("loraOptions").style.display = app.loraNode ? "block" : "none";
    $("loraToggle").style.display = app.id === "inpaint" ? "flex" : "none";
    $("loraTitle").style.display = app.id === "inpaint" ? "none" : "block";
    let saved = selections.get(app.id);
    if (!saved) { try { saved = prefs.getItem(key(app.id)); } catch (_) {} }
    display(choices.has(saved) ? saved : app.defaultLora || lora.DEFAULT);
    sync();
  }
  function onToggle() {
    if (!enabled()) show("");
    sync();
  }
  $("inpaintUseLora").addEventListener("change",onToggle);
  $("loraToggleLabel").addEventListener("click",() => {
    if (busy || !app || app.id !== "inpaint") return;
    $("inpaintUseLora").checked = !$("inpaintUseLora").checked;
    onToggle();
  });
  $("inpaintSaveLora").addEventListener("click",saveName);
  $("loraCancel").addEventListener("click",() => { if (!busy) show(""); });
  $("loraOptions").addEventListener("keydown",event => {
    if (!busy && event.key === "Escape" && (expanded || adding)) {
      event.preventDefault();
      show("");
    }
  });
  ui.activate(select,() => {
    if (!available()) return;
    show(expanded ? "" : "list");
    if (expanded) setTimeout(reveal,0);
  });
  for (const name of [...defaults,...custom]) appendChoice(name);
  return {
    workflow,
    get selected() { return selected; },
    setBusy(value) {
      busy = value;
      if (busy && expanded) show("");
      sync();
    }
  };
}
module.exports = {mount};
