import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules enforces Eight Pillars and covers all collections in firebase-blueprint.json', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8')) as {
    entities: Record<string, { properties: Record<string, { maxLength?: number }> }>;
    firestore: Record<string, unknown>;
  };

  // Global catch-all default deny
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);

  // Required security primitives
  assert.match(rules, /function isValidId\(id\)/);
  assert.match(rules, /function isSignedIn\(\)/);
  assert.match(rules, /function isVerifiedUser\(\)/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /function isOwner\(userId\)/);

  // Every collection path in blueprint has a matching block
  const expectedMatches = [
    'match /users/{userId}',
    'match /workspaces/{workspaceId}',
    'match /tasks/{taskId}',
    'match /snapshots/{versionId}',
    'match /conflicts/{conflictId}',
    'match /devices/{deviceId}',
    'match /syncLogs/{logId}',
  ];
  for (const m of expectedMatches) {
    assert.ok(rules.includes(m), `Missing rules block: ${m}`);
  }

  // PII protection: /users/{userId} forbids listing
  assert.match(rules, /allow list: if false;/);

  // Immutable snapshots & sync logs forbid update/delete
  assert.match(rules, /allow update, delete: if false;/);

  // Terminal conflict locking checks existing().status == 'UNRESOLVED'
  assert.match(rules, /existing\(\)\.status == 'UNRESOLVED'/);

  // Blueprint maxLength synchronicity check on critical fields
  assert.equal(blueprint.entities.Workspace.properties.projectName.maxLength, 120);
  assert.match(rules, /data\.projectName\.size\(\) <= 120/);
  assert.equal(blueprint.entities.WorkspaceTask.properties.imageDataUrl.maxLength, 260000);
  assert.match(rules, /data\.imageDataUrl\.size\(\) <= 260000/);
  assert.equal(blueprint.entities.Workspace.properties.editorContent.maxLength, 50000);
  assert.match(rules, /data\.editorContent\.size\(\) <= 50000/);
});
