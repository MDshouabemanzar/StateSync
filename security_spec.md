# StateSync Web Firestore Security Specification

## 1. Data Invariants
1. **Strict Ownership & PII Isolation**: A `/users/{userId}` document can only be fetched or created/updated by `request.auth.uid == userId` with a verified email (`request.auth.token.email_verified == true`), and `list` on `/users` is globally denied.
2. **Parent Master Gate**: Every subcollection record (`tasks`, `snapshots`, `conflicts`) under `/users/{userId}/workspaces/{workspaceId}` cannot exist or be modified unless the parent workspace document exists (or is created in the same atomic batch via `existsAfter` / `getAfter`) and has `ownerId == request.auth.uid`.
3. **Immutability & Temporal Integrity**: `ownerId`, `workspaceId`, and `createdAt` cannot change after creation, and server timestamps (`request.time`) are required on `createdAt` / `updatedAt`.
4. **Immutable Audit & Snapshot Records**: `WorkspaceSnapshot` and `SyncLog` documents are write-once (`update` and `delete` denied) to preserve audit integrity.
5. **Terminal Conflict Locking**: Once a `WorkspaceConflict` transitions to `status == 'RESOLVED'`, subsequent updates are blocked.
6. **Path ID & Payload Bounds**: Every document ID path parameter passes `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128`), every string enforces `.size()` limits synced with `firebase-blueprint.json`, and every array enforces bounded `.size()` and element type checks.

## 2. "Dirty Dozen" Adversarial Test Payloads (Expected: `PERMISSION_DENIED`)
1. **Cross-User Workspace Read**: User B (`uid: "user-b"`) reads `/users/user-a/workspaces/1`.
2. **User Directory Enumeration (PII Leak)**: Signed-in user runs `list` on `/users`.
3. **Shadow Field Injection on Workspace Create**: User A writes `/users/user-a/workspaces/1` with extra `"isAdmin": true` ghost field.
4. **Identity Spoofing on Create**: User A creates `/users/user-a/workspaces/1` with `ownerId: "user-b"`.
5. **Unverified Email Bypass**: User A with `email_verified: false` attempts write to `/users/user-a/workspaces/1`.
6. **Oversized Path ID Poisoning**: User A writes `/users/user-a/workspaces/${'a'.repeat(200)}`.
7. **Forged Client Timestamp**: User A creates task with `createdAt: new Date('2020-01-01')` instead of `serverTimestamp()`.
8. **Update-Gap Mutating `ownerId` / `createdAt`**: User A updates `/users/user-a/workspaces/1` changing `ownerId` or `createdAt`.
9. **Array Type Poisoning**: User A updates `selectedTasks: ["bad-string"]` instead of integers.
10. **Orphaned Subcollection Write**: User A creates `/users/user-a/workspaces/9999/tasks/1` when workspace `9999` does not exist.
11. **Mutating Immutable Snapshot / Audit Log**: User A attempts `update` or `delete` on `/users/user-a/workspaces/1/snapshots/1` or `/users/user-a/syncLogs/100`.
12. **Terminal State Bypass on Resolved Conflict**: User A attempts to re-open or update a `WorkspaceConflict` already in `status == 'RESOLVED'`.
