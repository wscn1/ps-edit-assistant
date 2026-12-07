"use strict";
function create(kind) { return {kind,cancelled:false,wake:null,controller:new AbortController()}; }
function pause(control,kind) {
  if (!control || control.kind !== kind || control.cancelled) return false;
  control.cancelled = true;
  control.controller.abort();
  if (control.wake) control.wake();
  return true;
}
async function delay(control,ms) {
  await new Promise(resolve => {
    const timer = setTimeout(resolve,ms);
    control.wake = () => { clearTimeout(timer); resolve(); };
  });
  control.wake = null;
}
module.exports = {create,pause,delay};
