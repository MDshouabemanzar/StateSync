import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStageColumnStats,
  createNewTaskItem,
  formatTaskDateTime,
  getAdjacentWorkflowStage,
  isValidTaskImageDataUrl,
  updateTaskItem,
} from './taskHelpers.ts';

test('createNewTaskItem stores summary, safe raster image, and automatic timestamp', () => {
  const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const task = createNewTaskItem({
    nextId: 7,
    title: '  Design login wireframe  ',
    summary: '  Responsive email/password screen with inline validation  ',
    imageDataUrl: samplePng,
    imageName: 'login-wireframe.png',
    stage: 'design',
    priority: 'high',
    assignee: 'Alex',
    now: '2026-12-05T16:45:00.000Z',
  });

  assert.equal(task.id, 7);
  assert.equal(task.title, 'Design login wireframe');
  assert.equal(task.summary, 'Responsive email/password screen with inline validation');
  assert.equal(task.imageDataUrl, samplePng);
  assert.equal(task.imageName, 'login-wireframe.png');
  assert.equal(task.stage, 'design');
  assert.equal(task.createdAt, '2026-12-05T16:45:00.000Z');

  // Auto-populates current date/time when now is omitted
  const autoTimed = createNewTaskItem({
    nextId: 8,
    title: 'Build API route',
    stage: 'development',
    priority: 'medium',
    assignee: 'Alex',
  });
  assert.ok(autoTimed.createdAt);
  assert.equal(Number.isNaN(Date.parse(autoTimed.createdAt!)), false);
});

test('updateTaskItem updates title, summary, image replacement/removal, stage, and updatedAt', () => {
  const pngA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const pngB = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
  const initial = createNewTaskItem({
    nextId: 3,
    title: 'Initial draft',
    summary: 'Original notes',
    imageDataUrl: pngA,
    imageName: 'v1.png',
    stage: 'planning',
    priority: 'low',
    assignee: 'Alex',
    now: '2026-12-05T10:00:00.000Z',
  });

  const edited = updateTaskItem(initial, {
    title: '  Refined spec  ',
    summary: '  Updated summary text  ',
    imageDataUrl: pngB,
    imageName: 'v2.jpg',
    stage: 'design',
    priority: 'high',
    now: '2026-12-05T11:30:00.000Z',
  });

  assert.equal(edited.title, 'Refined spec');
  assert.equal(edited.summary, 'Updated summary text');
  assert.equal(edited.imageDataUrl, pngB);
  assert.equal(edited.imageName, 'v2.jpg');
  assert.equal(edited.stage, 'design');
  assert.equal(edited.priority, 'high');
  assert.equal(edited.createdAt, '2026-12-05T10:00:00.000Z');
  assert.equal(edited.updatedAt, '2026-12-05T11:30:00.000Z');

  // Removing image and clearing summary
  const cleared = updateTaskItem(edited, {
    summary: '   ',
    removeImage: true,
    now: '2026-12-05T12:00:00.000Z',
  });
  assert.equal(cleared.summary, undefined);
  assert.equal(cleared.imageDataUrl, undefined);
  assert.equal(cleared.imageName, undefined);
  assert.equal(cleared.title, 'Refined spec');
});

test('getAdjacentWorkflowStage and computeStageColumnStats compute stage transitions and progress', () => {
  assert.equal(getAdjacentWorkflowStage('planning', 'prev'), null);
  assert.equal(getAdjacentWorkflowStage('planning', 'next'), 'design');
  assert.equal(getAdjacentWorkflowStage('review', 'prev'), 'development');
  assert.equal(getAdjacentWorkflowStage('release', 'next'), null);

  const tasks = [
    { ...createNewTaskItem({ nextId: 1, title: 'A', stage: 'planning', priority: 'high', assignee: 'Alex' }), completed: true },
    { ...createNewTaskItem({ nextId: 2, title: 'B', stage: 'planning', priority: 'medium', assignee: 'Alex' }), completed: true },
    { ...createNewTaskItem({ nextId: 3, title: 'C', stage: 'design', priority: 'low', assignee: 'Alex' }), completed: false },
  ];

  const planStats = computeStageColumnStats(tasks, 'planning');
  assert.equal(planStats.total, 2);
  assert.equal(planStats.completed, 2);
  assert.equal(planStats.progressLabel, 'All done (2/2)');

  const designStats = computeStageColumnStats(tasks, 'design');
  assert.equal(designStats.total, 1);
  assert.equal(designStats.completed, 0);
  assert.equal(designStats.progressLabel, '0/1 done');

  const releaseStats = computeStageColumnStats(tasks, 'release');
  assert.equal(releaseStats.progressLabel, '0 tasks');
});

test('isValidTaskImageDataUrl rejects SVG, non-image URLs, and oversized payloads', () => {
  assert.equal(isValidTaskImageDataUrl('data:image/png;base64,AAAA'), true);
  assert.equal(isValidTaskImageDataUrl('data:image/jpeg;base64,/9j/4AAQ'), true);
  assert.equal(isValidTaskImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isValidTaskImageDataUrl('javascript:alert(1)'), false);
  assert.equal(isValidTaskImageDataUrl('data:image/png;base64,' + 'A'.repeat(270_000)), false);
});

test('formatTaskDateTime formats valid timestamps and guards invalid input', () => {
  assert.equal(formatTaskDateTime(undefined), 'No timestamp');
  assert.equal(formatTaskDateTime('not-a-date'), 'No timestamp');
  const formatted = formatTaskDateTime('2026-12-05T16:45:00.000Z');
  assert.match(formatted, /2026/);
  assert.match(formatted, /Dec/);
});
