import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartLocale, chartLook } from '../app/lib/look.js';
import { readFileSync } from 'node:fs';

const theme = { up: '#089981', down: '#f23645', bg: '#131722' };

test('no settings follows the theme', () => {
  assert.deepEqual(chartLook(undefined, theme), {
    up: '#089981', down: '#f23645', bg: '#131722',
    vertGrid: true, horzGrid: true, borders: false, wicks: true, priceLine: true, countdown: true,
  });
});

test('custom colours, grid and toggles apply', () => {
  const l = chartLook({ up: '#2962ff', down: '#ff9800', bg: '#000000', grid: 'horz', borders: true, wicks: false, priceLine: false }, theme);
  assert.equal(l.up, '#2962ff');
  assert.equal(l.down, '#ff9800');
  assert.equal(l.bg, '#000000');
  assert.equal(l.vertGrid, false);
  assert.equal(l.horzGrid, true);
  assert.equal(l.borders, true);
  assert.equal(l.wicks, false);
  assert.equal(l.priceLine, false);
  assert.equal(chartLook({ countdown: false }, theme).countdown, false);
});

test('bad values fall back instead of breaking the chart', () => {
  const l = chartLook({ up: 'red;', bg: 'javascript:', grid: 'diagonal' }, theme);
  assert.equal(l.up, '#089981');
  assert.equal(l.bg, '#131722');
  assert.equal(l.vertGrid && l.horzGrid, true);
  assert.equal(chartLook({ grid: 'none' }, theme).vertGrid, false);
});

test("every chart gets a language it can use, also on a computer that says C", () => {
  assert.equal(chartLocale("en-IN"), "en-IN");
  for (const odd of ["C", "", undefined, "en_US.UTF-8"]) assert.equal(chartLocale(odd), "en-US");
  for (const f of ["chart", "panels", "research"]) {
    const src = readFileSync(new URL(`../app/js/${f}.js`, import.meta.url), "utf8");
    assert.equal(src.split("LW.createChart(").length, src.split("locale: chartLocale(").length, `${f}.js draws a chart without a checked language`);
  }
});

test("TradingView is credited under About, as the chart engine's licence asks (its NOTICE file)", () => {
  const start = readFileSync(new URL("../app/bridge/start.js", import.meta.url), "utf8"), about = start.slice(start.indexOf("const about ="));
  assert.match(start, /const CREDIT = .*TradingView Lightweight Charts™, © 2025 TradingView, Inc\. <a [^>]*href="https:\/\/www\.tradingview\.com\/"/);
  assert.match(about.slice(0, about.indexOf(".onclick")), /\$\{CREDIT\}/);
});
