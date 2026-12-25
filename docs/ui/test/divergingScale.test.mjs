/*
Copyright 2024 Adobe. All rights reserved.
This file is licensed to you under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License. You may obtain a copy
of the License at http://www.apache.org/licenses/LICENSE-2.0
Unless required by applicable law or agreed to in writing, software distributed under
the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
OF ANY KIND, either express or implied. See the License for the specific language
governing permissions and limitations under the License.
*/

import test from 'ava';
import {dirname, resolve} from 'path';
import {fileURLToPath} from 'url';
import {createServer} from 'vite';
import chroma from 'chroma-js';

const uiDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

let server;
let divergingMod;

test.before(async () => {
  globalThis.window = globalThis;
  server = await createServer({
    configFile: resolve(uiDir, 'vite.config.js'),
    root: resolve(uiDir, 'src'),
    server: {middlewareMode: true, hmr: false},
    appType: 'custom',
    logLevel: 'error',
    optimizeDeps: {noDiscovery: true}
  });
  divergingMod = await server.ssrLoadModule('/js/initialDivergingScale.js');
});

test.after.always(async () => {
  await server?.close();
});

test.serial('diverging palette with a darker middle color produces a smooth lightness V-curve without kinks', (t) => {
  const {_divergingScale} = divergingMod;
  _divergingScale.startKeys = ['#5BBDDA'];
  _divergingScale.endKeys = ['#E47DFB'];
  _divergingScale.middleKey = '#2C2EDC';
  _divergingScale.swatches = 12;

  const colors = _divergingScale.colors;
  const middleIdx = colors.findIndex((c) => chroma(c).hex().toLowerCase() === '#2c2edc');
  t.true(middleIdx > 0 && middleIdx < colors.length - 1, `expected middle color near center, got index ${middleIdx} in ${JSON.stringify(colors)}`);

  // Start half must decrease monotonically in lightness toward the dark middle color
  const startLums = colors.slice(0, middleIdx + 1).map((c) => chroma(c).lab()[0]);
  for (let i = 1; i < startLums.length; i++) {
    t.true(startLums[i] <= startLums[i - 1] + 0.5, `expected decreasing lightness in start half at ${i}: ${JSON.stringify(startLums)}`);
  }

  // End half must increase monotonically in lightness away from the dark middle color
  const endLums = colors.slice(middleIdx).map((c) => chroma(c).lab()[0]);
  for (let i = 1; i < endLums.length; i++) {
    t.true(endLums[i] >= endLums[i - 1] - 0.5, `expected increasing lightness in end half at ${i}: ${JSON.stringify(endLums)}`);
  }

  // No sudden Delta-E kink across the midpoint
  const maxAdjacentDeltaE = Math.max(...colors.slice(1).map((c, i) => chroma.deltaE(colors[i], c)));
  t.true(maxAdjacentDeltaE < 22, `expected smooth adjacent transitions, got max DeltaE=${maxAdjacentDeltaE.toFixed(1)}`);

  // Outer ends should match start and end keys, not the dark middle color
  t.true(chroma.deltaE(colors[0], '#5BBDDA') < 5, `expected start color near #5BBDDA, got ${colors[0]}`);
  t.true(chroma.deltaE(colors[colors.length - 1], '#E47DFB') < 5, `expected end color near #E47DFB, got ${colors[colors.length - 1]}`);
});

test.serial('diverging palette with a darker middle color orders multi-key inputs and domains correctly', (t) => {
  const {DivergingScale} = divergingMod;
  t.truthy(DivergingScale, 'expected DivergingScale class to be exported');

  const scale = new DivergingScale({
    swatches: 12,
    startKeys: ['#5BBDDA', '#C8F1FA'],
    endKeys: ['#E47DFB', '#F7D2FF'],
    middleKey: '#2C2EDC',
    colorSpace: 'CAM02',
    distributeLightness: 'polynomial',
    smooth: false,
    output: 'RGB'
  });

  // Start keys ordered lightest -> darkest leading into dark middle; end keys darkest -> lightest
  t.deepEqual(scale.colorKeys, ['#C8F1FA', '#5BBDDA', '#2C2EDC', '#E47DFB', '#F7D2FF']);
  // Domains strictly non-decreasing from 0 to 1 with 0.5 at midpoint
  const domains = scale.domains;
  t.is(domains[0], 0);
  t.true(domains.includes(0.5), `expected 0.5 midpoint domain in ${JSON.stringify(domains)}`);
  t.is(domains[domains.length - 1], 1);
  for (let i = 1; i < domains.length; i++) {
    t.true(domains[i] >= domains[i - 1], `expected sorted domains, got ${JSON.stringify(domains)}`);
  }

  // Interpolation chart halves match expected reversed plotting order
  const [startChart, endChart] = scale.interpolationChartColors;
  t.true(chroma(startChart[0]).lab()[0] < chroma(startChart[startChart.length - 1]).lab()[0]);
  t.true(chroma(endChart[0]).lab()[0] > chroma(endChart[endChart.length - 1]).lab()[0]);
});

test.serial('diverging palette with a lighter middle color preserves existing dark-light-dark behavior', (t) => {
  const {DivergingScale} = divergingMod;
  t.truthy(DivergingScale, 'expected DivergingScale class to be exported');

  const scale = new DivergingScale({
    swatches: 12,
    startKeys: ['#580000', '#DD8629'],
    endKeys: ['#3EA8A6', '#003233'],
    middleKey: '#FFFFE0',
    colorSpace: 'CAM02',
    distributeLightness: 'polynomial',
    smooth: false,
    output: 'RGB'
  });

  const colors = scale.colors;
  const middleIdx = colors.findIndex((c) => chroma(c).hex().toLowerCase() === '#ffffe0');
  t.true(middleIdx > 0 && middleIdx < colors.length - 1);
  // Start goes dark -> light; end goes light -> dark
  t.true(chroma(colors[0]).lab()[0] < chroma(colors[middleIdx]).lab()[0]);
  t.true(chroma(colors[middleIdx]).lab()[0] > chroma(colors[colors.length - 1]).lab()[0]);
  t.deepEqual(scale.colorKeys, ['#580000', '#DD8629', '#FFFFE0', '#3EA8A6', '#003233']);
});
