// Loaded by ps-run.js before every Photoshop script, so a script can call genFill() directly.
// genFill(prompt): Photoshop's Generative Fill on the current selection. "" removes what is there; words add that thing.
// The result is a new layer. It needs the internet and an Adobe sign-in; on an error use Content-Aware Fill.
// The descriptor comes from job 20261223115058-yieq (2026-12-23), where it worked with an empty prompt.
function genFill(prompt) {
  var s = stringIDToTypeID, c = charIDToTypeID, text = prompt || "";
  var d = new ActionDescriptor(), r = new ActionReference(), list = new ActionDescriptor(), o = new ActionDescriptor();
  r.putEnumerated(c("Dcmn"), c("Ordn"), c("Trgt"));
  d.putReference(c("null"), r);
  d.putString(s("prompt"), text);
  d.putString(s("serviceID"), "clio");
  o.putString(s("gi_PROMPT"), text);
  o.putString(s("gi_MODE"), "tinp");
  o.putInteger(s("gi_SEED"), -1);
  o.putInteger(s("gi_NUM_STEPS"), -1);
  o.putInteger(s("gi_GUIDANCE"), 6);
  o.putInteger(s("gi_SIMILARITY"), 0);
  o.putBoolean(s("gi_CROP"), false);
  o.putBoolean(s("gi_DILATE"), false);
  o.putInteger(s("gi_CONTENT_PRESERVE"), 0);
  o.putBoolean(s("gi_ENABLE_PROMPT_FILTER"), true);
  list.putObject(s("clio"), s("clio"), o);
  d.putObject(s("serviceOptionsList"), s("target"), list);
  executeAction(s("syntheticFill"), d, DialogModes.NO);
}
