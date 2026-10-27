import assert from 'node:assert/strict';
import {
  parseDurationMinutes,
  computeEndTime,
  formatActivityTimeSlot,
  isActivityCompleted,
} from '../lib/beijing-time.ts';

assert.equal(parseDurationMinutes('2小时'), 120);
assert.equal(parseDurationMinutes('2.5小时'), 150);
assert.equal(parseDurationMinutes('半天 (3小时)'), 180);
assert.equal(parseDurationMinutes('全天 (6小时)'), 360);
assert.equal(parseDurationMinutes('90分钟'), 90);

assert.equal(computeEndTime('09:00', '2小时'), '11:00');
assert.equal(computeEndTime('09:00', '2.5小时'), '11:30');
assert.equal(computeEndTime('13:30', '半天 (3小时)'), '16:30');
assert.equal(computeEndTime('09:00', '全天 (6小时)'), '15:00');

assert.equal(formatActivityTimeSlot('09:00', '2小时'), '09:00 - 11:00（2小时）');
assert.equal(formatActivityTimeSlot('09:00', '2小时', true), '09:00 · 2小时');

assert.equal(isActivityCompleted('2020-01-01', '11:00', 'confirmed'), true);
assert.equal(isActivityCompleted('2099-01-01', '11:00', 'completed'), true);
assert.equal(isActivityCompleted('2099-01-01', '11:00', 'confirmed'), false);

console.log('Passed: calendar start time, duration calculation, time slot formatting, and completion checks.');
