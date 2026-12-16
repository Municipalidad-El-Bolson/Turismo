const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const source = fs.readFileSync(require.resolve('../app/page.tsx'), 'utf8');
const selected = source.slice(source.indexOf('function EntryEditDialog('), source.indexOf('function TourismPanel('));
const code = ts.transpileModule(selected + 'exports.EntryObservation=EntryObservation; exports.EntryEditDialog=EntryEditDialog;', { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
const context = { exports: {}, React, ...React, occupancySegmentLabels: { general: 'General' } };
vm.runInNewContext(code, context);
test('observations render escaped and empty notes stay hidden', () => {
  const render = notes => renderToStaticMarkup(React.createElement(context.exports.EntryObservation, { notes }));
  assert.equal(render('  '), '');
  assert.match(render('Primera línea\n<script>'), /Primera línea\n&lt;script&gt;/);
  assert.match(render('Texto'), /entry-observation/);
  assert.equal((source.match(/<EntryObservation notes={entry.notes}/g) || []).length, 2);
});
test('compact editor contains original values and save/cancel controls', () => {
  const html = renderToStaticMarkup(React.createElement(context.exports.EntryEditDialog, { entry: { week_start: '2026-12-11', occupied_places: 7, occupied_units: 3, notes: 'Nota original' }, onSave: async () => true, onClose() {} }));
  for (const text of ['<dialog', 'entry-edit-title', 'value="7"', 'value="3"', 'Nota original', 'Cancelar', 'Guardar cambios']) assert.ok(html.includes(text), text);
});

test('bar labels always render count and percentage together', () => {
  const chartSource = source.slice(source.indexOf('function BarChart('), source.indexOf('function buildPieGradient('));
  const chartCode = ts.transpileModule(chartSource + 'exports.BarChart=BarChart;', { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS } }).outputText;
  const scope = { exports: {}, React, ...React, chartColors: ['blue'], DownloadChartButton: () => null };
  vm.runInNewContext(chartCode, scope);
  for (const count of [178, 0]) {
    const html = renderToStaticMarkup(React.createElement(scope.exports.BarChart, {
      title: 'Respuestas', subtitle: 'Cantidad y porcentaje',
      rows: [{ accommodation_type: 'CAT/DAT', response_count: count }],
      value: row => row.response_count,
      valueLabel: (value, row) => `${row.response_count} (${value ? '47.21' : '0.00'}%)`,
    }));
    assert.ok(html.includes(`<strong>${count} (${count ? '47.21' : '0.00'}%)</strong>`));
  }
});

test('provider identifiers remain explicit in lists and profiles', () => {
  for (const text of ['ID: {props.establishment.id} · HC:', 'ID: {props.selectedProfile.id} · HC:', 'ID: {item.id}<br />HC:', 'ID: {item.id} · HC:', 'ID: {item.establishment_id} · HC:']) assert.ok(source.includes(text), text);
  assert.ok(source.includes(['item.id,', '        item.habilitation_number,'].join(String.fromCharCode(10))));
});
