import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CAR_CLASSES } from '../src/car-classes.js';
import { CARS } from '../src/roster.js';
import { CIRCUITS, createTrackCore } from '../src/sim/track-core.js';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const table = (header) => readme.split(`${header}\n`)[1].split('\n\n')[0].split('\n').slice(1)
  .map((row) => row.split('|').slice(1, -1).map((cell) => cell.trim()));

describe('README tables', () => {
  it('lists every car under its class (SIM-7)', () => {
    const listed = new Map(table('| Class | Speed | Accel | Turning | Boost | Luck | Cars |')
      .map((cells) => [cells[0], cells.at(-1).split(', ').sort()]));
    for (const [id, { name }] of Object.entries(CAR_CLASSES)) {
      assert.deepEqual(listed.get(name), CARS.filter((car) => car.class === id).map((car) => car.name).sort(), name);
    }
  });

  it('lists every main Sky Lane with its length (SIM-7)', () => {
    const lanes = table('| Circuit | Main lane | Sky Gate (from lap 2) |');
    assert.deepEqual(lanes.map(([name]) => name), CIRCUITS.map((course) => course.name));
    for (const [i, course] of CIRCUITS.entries()) {
      const main = createTrackCore(course).sky.lanes.find((lane) => lane.kind === 'main');
      const km = Number(lanes[i][1].match(/about ([\d.]+) km/)[1]);
      assert.ok(Math.abs(km - (main.end - main.start) / 1000) < 0.06, `${course.name}: ${km} km`);
    }
  });
});
