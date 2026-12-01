"use strict";
const MODEL = "doubao-seedream-5-5-261028";
const SIZE = "2K";
function fixedInput(input) {
  return { ...input, model: MODEL, family: "5.5", size: SIZE };
}
module.exports = { MODEL, SIZE, fixedInput };
