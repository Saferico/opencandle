import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript, SCRIPT_EXAMPLES } from '../public/scripts.js';

const candles = Array.from({ length: 40 }, (_, i) => ({
  t: i * 60000,
  o: 100 + i,
  h: 102 + i,
  l: 99 + i,
  c: 101 + i,
  v: 10 + i,
}));

test('a script that returns an array becomes one overlay line', () => {
  const result = runScript('function calc(data) { return data.close.map((c) => c * 2); }', candles);
  assert.equal(result.ok, true);
  assert.equal(result.pane, false);
  assert.equal(result.lines.length, 1);
  assert.equal(result.lines[0].values[0], 202);
  assert.equal(result.lines[0].values.length, candles.length);
});

test('a script can return a pane with several lines', () => {
  const source = `function calc(data) {
    return { pane: true, lines: [
      { values: data.close.map((c) => c - data.open[0]), color: '#fff' },
      { values: data.close.map(() => 0) },
    ] };
  }`;
  const result = runScript(source, candles);
  assert.equal(result.ok, true);
  assert.equal(result.pane, true);
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines[0].color, '#fff');
});

test('bad scripts fail with a readable message instead of throwing', () => {
  assert.equal(runScript('const x = 1;', candles).ok, false);
  assert.match(runScript('const x = 1;', candles).error, /must define function calc/);
  assert.match(runScript('function calc() { throw new Error("boom"); }', candles).error, /calc threw: boom/);
  assert.match(runScript('function calc(data) { return [1, 2, 3]; }', candles).error, /exactly 40 numbers/);
  assert.match(runScript('function calc(data) { return 42; }', candles).error, /nothing usable/);
  assert.match(runScript('function calc( {', candles).error, /did not load/);
});

test('NaN and Infinity become gaps instead of breaking the chart', () => {
  const result = runScript('function calc(data) { return data.close.map((c, i) => (i % 2 ? NaN : c)); }', candles);
  assert.equal(result.ok, true);
  assert.equal(result.lines[0].values[0], 101);
  assert.equal(result.lines[0].values[1], null);
});

test('the three shipped examples all run', () => {
  for (const example of SCRIPT_EXAMPLES) {
    const result = runScript(example.source, candles);
    assert.equal(result.ok, true, `${example.name}: ${result.error}`);
    assert.ok(result.lines[0].values.some((v) => v != null), example.name);
    assert.equal(result.pane, example.pane, example.name);
  }
});

test('a script gets the helpers it needs', () => {
  const result = runScript('function calc(data, { sma }) { return sma(data.close, 5); }', candles);
  assert.equal(result.ok, true);
  assert.equal(result.lines[0].values[3], null);
  assert.equal(result.lines[0].values[4], 103);
});
