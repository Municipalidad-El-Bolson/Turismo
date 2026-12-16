const assert = require("node:assert/strict");
const {test} = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const {renderToStaticMarkup} = require("react-dom/server");
const source = fs.readFileSync(require.resolve("../app/meetings.tsx"), "utf8");
const code = ts.transpileModule(source, {compilerOptions:{jsx:ts.JsxEmit.React, module:ts.ModuleKind.CommonJS}}).outputText;
const scope = {exports:{}, React, require: name => name === "react" ? React : {api:{}}};
vm.runInNewContext(code, scope);
test("meeting attendance uses all registered meetings without double counting", () => {
  const calculate = scope.exports.meetingAttendance;
  assert.equal(calculate([], "a").percent, 0);
  const meetings = [{attendee_ids:["a","a"]}, {attendee_ids:[]}, {attendee_ids:["a"]}];
  const result = calculate(meetings, "a");
  assert.equal(result.count, 2); assert.equal(result.total,3); assert.equal(result.percent, 2/3*100);
  assert.equal(calculate(meetings,"absent").count,0);
});
test("history exposes dates, attendees and explicit percentage base", () => {
  const html=renderToStaticMarkup(React.createElement(scope.exports.MeetingEditor,{meetings:[{id:"m",title:"Encuentro",date:"2026-01-02",attendee_ids:["a"],revision:1}], establishments:[{id:"a",establishment_name:"Alojamiento prueba"}],onSaved(){}}));
  for(const text of ["02/01/2026", "Encuentro", "Alojamiento prueba", "asistencias ÷ reuniones × 100", "Editar asistentes", "1 alojamientos asistentes"]) assert.ok(html.includes(text),text);
});
