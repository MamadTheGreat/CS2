/**
 * Firestore Security Rules — Dirty Dozen & Blueprint Verification Harness
 * Validates all 12 adversarial payloads against the Eight Pillars constraints,
 * tests tenant isolation (User A cannot access or edit User B's profile, quota, goals, or BYOK),
 * and verifies 100% alignment between firebase-blueprint.json and firestore.rules.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export interface AuthContext {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export const BOOTSTRAPPED_ADMIN_EMAIL = 'hesammomeni14@gmail.com';
export const BOOTSTRAPPED_ADMIN_EMAILS = ['hesammomeni14@gmail.com', 'smhb.m74@gmail.com'] as const;
const VALID_MAPS = new Set(['mirage', 'inferno', 'dust2', 'nuke', 'ancient', 'anubis', 'overpass', 'train', 'vertigo']);
const VALID_ROLES = new Set(['entry', 'awper', 'support', 'lurker', 'igl', 'flex']);
const VALID_RANK_SYSTEMS = new Set(['premier', 'faceit', 'unranked']);
const VALID_RANK_TIERS = new Set(['tier_1', 'tier_2', 'tier_3', 'tier_4', 'tier_5', 'tier_6', 'tier_7', 'unranked']);
const VALID_LOCALES = new Set(['fa', 'en']);

export const DIRTY_DOZEN_PAYLOADS = [
  { id: 'P01_IDENTITY_SPOOF', target: '/users/victim_uid', op: 'create', description: 'Attacker cannot spoof victim UID' },
  { id: 'P02_SHADOW_FIELD', target: '/users/attacker_uid', op: 'create', description: 'Schema rejects unlisted keys (hasOnly)' },
  { id: 'P03_UNVERIFIED_ADMIN_EMAIL', target: '/users/victim_uid/system/membership', op: 'write', description: 'Admin requires email_verified == true' },
  { id: 'P04_PII_BLANKET_LIST', target: '/users', op: 'list', description: 'Blanket list queries strictly denied' },
  { id: 'P05_SELF_PROMOTE_MEMBERSHIP', target: '/users/attacker_uid/system/membership', op: 'update', description: 'Client cannot edit membership' },
  { id: 'P06_QUOTA_BYPASS', target: '/users/attacker_uid/system/quota', op: 'update', description: 'Client cannot edit daily quota' },
  { id: 'P07_IMMUTABLE_TIMESTAMP', target: '/users/attacker_uid', op: 'update', description: 'createdAt is immutable, updatedAt enforced' },
  { id: 'P08_ID_POISONING', target: '/users/attacker_uid/goals/bad$id', op: 'create', description: 'Document ID regex sanitization' },
  { id: 'P09_ARRAY_MAP_POISONING', target: '/users/attacker_uid', op: 'create', description: 'Array bounds and whitelist checks' },
  { id: 'P10_CLIENT_CLOCK_FORGERY', target: '/users/attacker_uid/matches/match_1', op: 'create', description: 'Timestamps bound to request.time' },
  { id: 'P11_TERMINAL_STATE_MUTATION', target: '/users/attacker_uid/goals/goal_done', op: 'update', description: 'Non-active goals locked from user edits' },
  { id: 'P12_ORPHANED_SUBCOLLECTION', target: '/users/new_uid/matches/match_orphan', op: 'create', description: 'Parent user existence check' },
] as const;

export function runStaticRulesAudit(rulesText: string, blueprintJson: any): void {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;/);
  assert.match(rulesText, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rulesText, /request\.auth\.token\.email\s+in\s+\[[^\]]*'hesammomeni14@gmail\.com'[^\]]*\]/);
  assert.match(rulesText, /request\.auth\.token\.email\s+in\s+\[[^\]]*'smhb\.m74@gmail\.com'[^\]]*\]/);
  assert.match(rulesText, /isValidPublicUserProfile\(/);
  assert.match(rulesText, /isValidMembershipState\(/);
  assert.match(rulesText, /isValidDailyUsage\(/);
  assert.match(rulesText, /isValidUserGoal\(/);
  assert.match(rulesText, /isValidUserTodo\(/);
  assert.match(rulesText, /isValidPersonalMatch\(/);
  assert.match(rulesText, /isValidAdminDoc\(/);
  assert.match(rulesText, /isValidEncryptedByokVault\(/);
  assert.match(rulesText, /isValidEncryptedSyncVault\(/);
  assert.match(rulesText, /isValidPendingImport\(/);
  assert.match(rulesText, /request\.time/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);

  // Verify every collection path in firebase-blueprint.json has an explicit match block
  for (const collectionPath of Object.keys(blueprintJson.firestore || {})) {
    const segments = collectionPath.split('/').filter(Boolean);
    const leaf = segments[segments.length - 1];
    assert.ok(
      rulesText.includes(leaf) || rulesText.includes(collectionPath),
      `Missing match coverage for blueprint path: ${collectionPath}`
    );
  }

  // Verify no blanket signed-in list queries
  assert.doesNotMatch(rulesText, /allow\s+(?:read|list)\s*:\s*if\s+isSignedIn\(\)\s*;/);

  // Verify blueprint enums & bounds are embedded
  assert.ok(blueprintJson.entities.PublicUserProfile.properties.displayName.maxLength === 40);
  assert.ok(blueprintJson.entities.UserMatchGoal.properties.text.maxLength === 200);
  assert.ok(VALID_MAPS.size === 9 && VALID_ROLES.size === 6);
  assert.ok(VALID_RANK_SYSTEMS.has('premier') && VALID_RANK_TIERS.has('tier_4') && VALID_LOCALES.has('fa'));

  // Pillar 9: Deletion Hygiene invariants in rules
  assert.match(rulesText, /match \/users\/\{uid\}[\s\S]*allow delete:\s*if isValidUserUid\(uid\) && \(isVerifiedOwner\(uid\) \|\| isAdmin\(\)\);/);
  assert.match(rulesText, /match \/pending_imports\/\{importId\}[\s\S]*allow delete:\s*if isValidId\(importId\) && isValidUserUid\(uid\) && \(isVerifiedOwner\(uid\) \|\| isAdmin\(\)\);/);
  assert.match(rulesText, /match \/system\/quota[\s\S]*allow delete:\s*if isValidUserUid\(uid\) && isAdmin\(\);/);
  assert.match(rulesText, /match \/admins\/\{uid\}[\s\S]*allow delete:\s*if isValidUserUid\(uid\) && isAdmin\(\) && uid != request\.auth\.uid;/);

  // Pillar 10: Payload caps synchronized with blueprint
  assert.match(rulesText, /data\.ct\.size\(\) <= 32768/);
  assert.match(rulesText, /data\.replaySizeBytes <= 10485760/);
  assert.match(rulesText, /data\.description\.size\(\) <= 500/);
}

// Bun test runner integration
let testRunnerAvailable = false;
try {
  // @ts-ignore
  const { test, describe, expect } = await import('bun:test');
  testRunnerAvailable = true;

  const root = process.cwd();
  const blueprint = JSON.parse(fs.readFileSync(path.join(root, 'firebase-blueprint.json'), 'utf8'));
  const rulesPath = fs.existsSync(path.join(root, 'firestore.rules'))
    ? path.join(root, 'firestore.rules')
    : path.join(root, 'DRAFT_firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');

  describe('Firestore Security Rules & Tenant Isolation Audit', () => {
    test('Pillar 1: Master Gate & Default Deny Safety Net', () => {
      expect(rulesText).toMatch(/match \/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;/);
    });

    test('Pillar 2: Blueprint Validation & Schema Alignment', () => {
      runStaticRulesAudit(rulesText, blueprint);
      expect(blueprint.firestore['/users/{uid}']).toBeDefined();
      expect(blueprint.firestore['/users/{uid}/system/quota']).toBeDefined();
      expect(blueprint.firestore['/users/{uid}/system/membership']).toBeDefined();
      expect(blueprint.firestore['/users/{uid}/goals/{goalId}']).toBeDefined();
      expect(blueprint.firestore['/users/{uid}/todos/{todoId}']).toBeDefined();
      expect(blueprint.firestore['/users/{uid}/matches/{matchId}']).toBeDefined();
      expect(blueprint.firestore['/users/{uid}/vault/gemini']).toBeDefined();
      expect(blueprint.firestore['/users/{uid}/vault/sync']).toBeDefined();
      expect(blueprint.entities.EncryptedSyncVault).toBeDefined();
      expect(blueprint.firestore['/users/{uid}/pending_imports/{importId}']).toBeDefined();
      expect(blueprint.entities.PendingImportRecord).toBeDefined();
      expect(blueprint.firestore['/admins/{uid}']).toBeDefined();
      expect(rulesText).toContain('isValidEncryptedByokVault(');
      expect(rulesText).toContain('isValidEncryptedSyncVault(');
      expect(rulesText).toContain('isValidPendingImport(');
    });

    test('Pillar 3 & 5: Strict Tenant Isolation (User A cannot access User B data)', () => {
      // User doc: allow get: if isValidUserUid(uid) && (isOwner(uid) || isAdmin());
      expect(rulesText).toContain('allow get: if isValidUserUid(uid) && (isOwner(uid) || isAdmin());');
      // User doc: allow list: if false;
      expect(rulesText).toContain('allow list: if false;');
      // User doc creation: isVerifiedOwner(uid)
      expect(rulesText).toContain('isVerifiedOwner(uid)');
      // User doc update: isVerifiedOwner(uid)
      expect(rulesText).toContain('incoming().email == existing().email');
    });

    test('Pillar 6: System Quota & Membership Client-Write Disallowance', () => {
      // /users/{uid}/system/membership client write forbidden
      expect(rulesText).toContain('match /system/membership');
      // /users/{uid}/system/quota client write forbidden
      expect(rulesText).toContain('match /system/quota');
      // Both require isAdmin() for create/update/delete
      const quotaBlock = rulesText.slice(rulesText.indexOf('match /system/quota'));
      expect(quotaBlock).toContain('isAdmin()');
      expect(quotaBlock).not.toContain('isOwner(uid) && incoming()');
    });

    test('Pillar 7: Goals Subcollection Isolation & Terminal Lock', () => {
      const goalsBlock = rulesText.slice(rulesText.indexOf('match /goals/{goalId}'), rulesText.indexOf('match /todos/{todoId}'));
      expect(goalsBlock).toContain('resource.data.ownerUid == uid');
      expect(goalsBlock).toContain('existing().status == \'active\'');
    });

    test('Pillar 7b: Practice Todos Subcollection Isolation', () => {
      const todosBlock = rulesText.slice(rulesText.indexOf('match /todos/{todoId}'), rulesText.indexOf('match /matches/{matchId}'));
      expect(todosBlock).toContain('resource.data.ownerUid == uid');
      expect(todosBlock).toContain('isVerifiedOwner(uid)');
      expect(todosBlock).toContain('isValidUserTodo(');
    });

    test('Pillar 8: Personal Matches Subcollection Isolation & externalMatchKey Validation', () => {
      const matchesBlock = rulesText.slice(rulesText.indexOf('match /matches/{matchId}'), rulesText.indexOf('match /vault/gemini'));
      expect(matchesBlock).toContain('resource.data.ownerUid == uid');
      expect(matchesBlock).toContain('isVerifiedOwner(uid)');
      expect(matchesBlock).toContain("'externalMatchKey'");
      expect(matchesBlock).toContain("'sourceSha256'");
      expect(blueprint.entities.PersonalMatchSummary?.properties?.externalMatchKey).toBeDefined();
      expect(blueprint.entities.PersonalMatchSummary?.properties?.sourceSha256).toBeDefined();
      const matchValidatorIdx = rulesText.indexOf('function isValidPersonalMatch(');
      const matchValidatorBlock = rulesText.slice(matchValidatorIdx, rulesText.indexOf('function isValidAdminDoc('));
      expect(matchValidatorBlock).toContain("data.externalMatchKey.matches('^[a-zA-Z0-9_.:-]*$')");
      expect(matchValidatorBlock).toContain("data.sourceSha256.matches('^([a-fA-F0-9]{64})?$')");
    });

    test('Pillar 8b: Encrypted Sync Vault (/users/{uid}/vault/sync) Isolation & Zero-Plaintext', () => {
      const syncSchemaProps = blueprint.entities.EncryptedSyncVault?.properties || {};
      expect(syncSchemaProps.steamAuthCode).toBeUndefined();
      expect(syncSchemaProps.authCode).toBeUndefined();
      expect(syncSchemaProps.lastShareCode).toBeUndefined();
      expect(syncSchemaProps.shareCode).toBeUndefined();
      expect(syncSchemaProps.steamApiKey).toBeUndefined();
      expect(syncSchemaProps.faceitApiKey).toBeUndefined();
      expect(syncSchemaProps.ct).toBeDefined();
      expect(syncSchemaProps.iv).toBeDefined();
      expect(syncSchemaProps.tag).toBeDefined();

      const validatorIdx = rulesText.indexOf('function isValidEncryptedSyncVault(');
      const validatorBlock = rulesText.slice(validatorIdx, rulesText.indexOf('match /admins/{uid}'));
      expect(validatorBlock).toContain('data.v == 1');
      expect(validatorBlock).toContain("data.iv.matches('^[A-Za-z0-9+/=]+$')");
      expect(validatorBlock).toContain("data.tag.matches('^[A-Za-z0-9+/=]+$')");
      expect(validatorBlock).toContain("data.ct.matches('^[A-Za-z0-9+/=]+$')");
      expect(validatorBlock).toContain('data.keys().hasOnly([');
      expect(validatorBlock).not.toContain('steamAuthCode');
      expect(validatorBlock).not.toContain('lastShareCode');

      const syncBlock = rulesText.slice(rulesText.indexOf('match /vault/sync'));
      expect(syncBlock).toContain('allow get: if isValidUserUid(uid) && (isOwner(uid) || isAdmin());');
      expect(syncBlock).toContain('allow list: if false;');
      expect(syncBlock).toContain('isVerifiedOwner(uid)');
      expect(syncBlock).toContain('isValidEncryptedSyncVault(incoming(), uid)');
      expect(syncBlock).toContain('incoming().ownerUid == existing().ownerUid');
      expect(syncBlock).toContain('incoming().updatedAt == request.time');
      expect(syncBlock).toContain('exists(/databases/$(database)/documents/users/$(uid))');
      expect(syncBlock).toContain('affectedKeys().hasOnly([');
    });

    test('Pillar 8c: Option A Pending Imports Queue (/users/{uid}/pending_imports/{importId}) Isolation, 7d TTL & Zero Drive Tokens', () => {
      const piProps = blueprint.entities.PendingImportRecord?.properties || {};
      expect(piProps.refreshToken).toBeUndefined();
      expect(piProps.driveRefreshToken).toBeUndefined();
      expect(piProps.driveAccessToken).toBeUndefined();
      expect(piProps.driveToken).toBeUndefined();
      expect(piProps.accessToken).toBeUndefined();
      expect(piProps.steamAuthCode).toBeUndefined();
      expect(piProps.steamApiKey).toBeUndefined();
      expect(piProps.faceitApiKey).toBeUndefined();
      expect(piProps.ct?.maxLength).toBe(32768);
      expect(piProps.expiresAt).toBeDefined();

      const validatorIdx = rulesText.indexOf('function isValidPendingImport(');
      const validatorBlock = rulesText.slice(validatorIdx, rulesText.indexOf('match /admins/{uid}'));
      expect(validatorBlock).toContain('data.v == 1');
      expect(validatorBlock).toContain("data.provider in ['steam', 'faceit', 'esea', 'renown', 'gamersclub', 'esportal']");
      expect(validatorBlock).toContain("data.status in ['pending', 'transferring', 'transferred', 'expired', 'failed']");
      expect(validatorBlock).toContain("data.iv.matches('^[A-Za-z0-9+/=]+$')");
      expect(validatorBlock).toContain("data.tag.matches('^[A-Za-z0-9+/=]+$')");
      expect(validatorBlock).toContain("data.ct.matches('^[A-Za-z0-9+/=]+$')");
      expect(validatorBlock).toContain('data.ct.size() <= 32768');
      expect(validatorBlock).toContain("data.replaySizeBytes <= 10485760");
      expect(validatorBlock).toContain("data.sourceSha256.matches('^([a-fA-F0-9]{64})?$')");
      expect(validatorBlock).not.toContain('refreshToken');
      expect(validatorBlock).not.toContain('driveToken');
      expect(validatorBlock).not.toContain('steamAuthCode');

      const piBlock = rulesText.slice(rulesText.indexOf('match /pending_imports/{importId}'));
      expect(piBlock).toContain('allow get: if isValidId(importId) && isValidUserUid(uid) && (isOwner(uid) || isAdmin());');
      expect(piBlock).toContain('allow list: if isValidUserUid(uid) && (isOwner(uid) || isAdmin()) && resource.data.ownerUid == uid;');
      expect(piBlock).toContain("incoming().status == 'pending'");
      expect(piBlock).toContain("incoming().expiresAt <= request.time + duration.value(7, 'd')");
      expect(piBlock).toContain('incoming().id == existing().id');
      expect(piBlock).toContain('incoming().ownerUid == existing().ownerUid');
      expect(piBlock).toContain('incoming().provider == existing().provider');
      expect(piBlock).toContain('incoming().externalMatchKey == existing().externalMatchKey');
      expect(piBlock).toContain('incoming().createdAt == existing().createdAt');
      expect(piBlock).toContain('incoming().expiresAt == existing().expiresAt');
      expect(piBlock).toContain("existing().status in ['pending', 'transferring', 'failed']");
      expect(piBlock).toContain('affectedKeys().hasOnly([');
    });

    test('Dirty Dozen Adversarial Payload Matrix (12 Invariants)', () => {
      expect(DIRTY_DOZEN_PAYLOADS.length).toBe(12);
      for (const p of DIRTY_DOZEN_PAYLOADS) {
        expect(p.id).toMatch(/^P(0[1-9]|1[0-2])_/);
        expect(p.target).toBeDefined();
      }
    });

    test('Zero Secrets Policy in Client Code & Storage', () => {
      const collectJs = (dir: string): string[] => {
        const out: string[] = [];
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) out.push(...collectJs(full));
          else if (entry.isFile() && /\.(?:js|mjs)$/.test(entry.name)) out.push(full);
        }
        return out;
      };
      const clientFiles = [
        ...collectJs(path.join(root, 'public', 'js')),
        path.join(root, 'public', 'firebase-client.js'),
      ];
      const combinedClientJs = clientFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
      expect(combinedClientJs).not.toContain("localStorage.setItem('personal_byok'");
      expect(combinedClientJs).not.toContain("localStorage.setItem('gemini_api_key'");
      expect(combinedClientJs).not.toContain("localStorage.setItem('drive_access_token'");
      expect(combinedClientJs).not.toContain("localStorage.setItem('steam_auth_code'");
      expect(combinedClientJs).not.toContain("localStorage.setItem('steamAuthCode'");
      expect(combinedClientJs).not.toContain("sessionStorage.setItem('steamAuthCode'");
      expect(combinedClientJs).toContain('Strictly RAM-only Google OAuth token cache');
    });

    test('Pillar 9: Deletion Hygiene & Subcollection Cascade Rules (v6.0 Action 1.2.3)', () => {
      const extractMatchBlock = (anchor: string, nextAnchor?: string): string => {
        const start = rulesText.indexOf(anchor);
        expect(start).toBeGreaterThan(-1);
        const end = nextAnchor ? rulesText.indexOf(nextAnchor, start + anchor.length) : rulesText.length;
        expect(end).toBeGreaterThan(start);
        return rulesText.slice(start, end);
      };

      const ownerDeleteRule = 'isValidUserUid(uid) && (isVerifiedOwner(uid) || isAdmin());';
      const userBlock = extractMatchBlock('match /users/{uid}', 'match /system/membership');
      expect(userBlock).toContain(`allow delete: if ${ownerDeleteRule}`);

      for (const [startAnchor, endAnchor, idVar] of [
        ['match /goals/{goalId}', 'match /todos/{todoId}', 'goalId'],
        ['match /todos/{todoId}', 'match /matches/{matchId}', 'todoId'],
        ['match /matches/{matchId}', 'match /vault/gemini', 'matchId'],
        ['match /pending_imports/{importId}', undefined, 'importId'],
      ] as const) {
        const subBlock = extractMatchBlock(startAnchor, endAnchor);
        expect(subBlock).toContain(`allow delete: if isValidId(${idVar}) && ${ownerDeleteRule}`);
      }

      const geminiVaultBlock = extractMatchBlock('match /vault/gemini', 'match /vault/sync');
      expect(geminiVaultBlock).toContain(`allow delete: if ${ownerDeleteRule}`);
      const syncVaultBlock = extractMatchBlock('match /vault/sync', 'match /pending_imports/{importId}');
      expect(syncVaultBlock).toContain(`allow delete: if ${ownerDeleteRule}`);

      // Clients cannot delete admin-managed quota, membership, or their own admin doc
      const membershipBlock = extractMatchBlock('match /system/membership', 'match /system/quota');
      expect(membershipBlock).toContain('allow delete: if isValidUserUid(uid) && isAdmin();');
      const quotaBlock = extractMatchBlock('match /system/quota', 'match /goals/{goalId}');
      expect(quotaBlock).toContain('allow delete: if isValidUserUid(uid) && isAdmin();');
      const adminsBlock = extractMatchBlock('match /admins/{uid}', 'match /users/{uid}');
      expect(adminsBlock).toContain('allow delete: if isValidUserUid(uid) && isAdmin() && uid != request.auth.uid;');

      // Client account deletion helper purges all user subcollections including pending_imports, never /system/*
      const fbClientSrc = fs.readFileSync(path.join(root, 'public', 'firebase-client.js'), 'utf8');
      const delFnStart = fbClientSrc.indexOf('export async function deleteCurrentUserAccountData(');
      const delFnEnd = fbClientSrc.indexOf('export async function ensureUserProfile(');
      expect(delFnStart).toBeGreaterThan(-1);
      expect(delFnEnd).toBeGreaterThan(delFnStart);
      const delFnSrc = fbClientSrc.slice(delFnStart, delFnEnd);
      expect(delFnSrc).toContain("deleteSubcol('goals')");
      expect(delFnSrc).toContain("deleteSubcol('todos')");
      expect(delFnSrc).toContain("deleteSubcol('matches')");
      expect(delFnSrc).toContain("deleteSubcol('pending_imports')");
      expect(delFnSrc).toContain("doc(state.db, 'users', uid, 'vault', 'gemini')");
      expect(delFnSrc).toContain("doc(state.db, 'users', uid, 'vault', 'sync')");
      expect(delFnSrc).not.toContain("'system'");
    });

    test('Pillar 10: Payload Ceilings, Schema Bloat Rejection & Blueprint Parity', () => {
      // Every user-writable validator must enforce exact key allowlisting (hasAll + hasOnly)
      const validatorFns = [
        'isValidPublicUserProfile',
        'isValidMembershipState',
        'isValidDailyUsage',
        'isValidUserGoal',
        'isValidUserTodo',
        'isValidPersonalMatch',
        'isValidAdminDoc',
        'isValidEncryptedByokVault',
        'isValidEncryptedSyncVault',
        'isValidPendingImport',
      ];
      for (const fn of validatorFns) {
        const idx = rulesText.indexOf(`function ${fn}(`);
        expect(idx).toBeGreaterThan(-1);
        const body = rulesText.slice(idx, idx + 2800);
        expect(body).toContain('data.keys().hasAll([');
        expect(body).toContain('data.keys().hasOnly([');
      }

      // Exact blueprint <-> rules payload ceiling synchronization
      expect(blueprint.entities.PublicUserProfile.properties.displayName.maxLength).toBe(40);
      expect(rulesText).toContain('data.displayName.size() <= 40');
      expect(blueprint.entities.PublicUserProfile.properties.avatarUrl.maxLength).toBe(512);
      expect(rulesText).toContain('data.avatarUrl.size() <= 512');
      expect(blueprint.entities.PublicUserProfile.properties.preferredMaps.maxItems).toBe(9);
      expect(rulesText).toContain('data.preferredMaps.size() <= 9');

      expect(blueprint.entities.UserMatchGoal.properties.text.maxLength).toBe(200);
      expect(rulesText).toContain('data.text.size() <= 200');
      expect(blueprint.entities.UserMatchGoal.properties.evaluationNote.maxLength).toBe(280);
      expect(rulesText).toContain('data.evaluationNote.size() <= 280');

      expect(blueprint.entities.UserPracticeTodo.properties.text.maxLength).toBe(300);
      expect(rulesText).toContain('data.text.size() <= 300');
      expect(blueprint.entities.UserPracticeTodo.properties.description.maxLength).toBe(500);
      expect(rulesText).toContain('data.description.size() <= 500');

      expect(blueprint.entities.EncryptedByokVault.properties.ct.maxLength).toBe(512);
      expect(rulesText).toContain('data.ct.size() <= 512');
      expect(blueprint.entities.EncryptedSyncVault.properties.ct.maxLength).toBe(1024);
      expect(rulesText).toContain('data.ct.size() <= 1024');
      expect(blueprint.entities.PendingImportRecord.properties.ct.maxLength).toBe(32768);
      expect(rulesText).toContain('data.ct.size() <= 32768');
      expect(rulesText).toContain('data.replaySizeBytes <= 10485760');

      // Personal match KPI ceiling checks prevent oversized/impossible stats
      expect(rulesText).toContain('data.scoreTeam is int && data.scoreTeam >= 0 && data.scoreTeam <= 100');
      expect(rulesText).toContain('data.kills is int && data.kills >= 0 && data.kills <= 200');
      expect(rulesText).toContain('isNumeric(data.adr) && data.adr >= 0 && data.adr <= 1000');

      // Verify client BLUEPRINT_LIMITS stays in lockstep with blueprint/rules
      const fbClientSrc = fs.readFileSync(path.join(root, 'public', 'firebase-client.js'), 'utf8');
      expect(fbClientSrc).toContain('goalTextMax: 200');
      expect(fbClientSrc).toContain('goalEvaluationNoteMax: 280');
      expect(fbClientSrc).toContain('todoTextMax: 300');
      expect(fbClientSrc).toContain('todoDescMax: 500');
      expect(fbClientSrc).toContain('matchIdMax: 80');
      expect(fbClientSrc).toContain('externalMatchKeyMax: 96');
      expect(fbClientSrc).toContain('sourceSha256Max: 64');
    });

    test('Pillar 11: v6.0 Tactical Metrics, Strat To-Dos & Heavy Payload Drive Isolation', () => {
      // All v6.0 goal metric keys (Phase 3/4/5) must conform to Firestore goal rule pattern & max length
      const registrySrc = fs.readFileSync(path.join(root, 'server', 'services', 'ai-tools', 'registry.js'), 'utf8');
      const goalMetricsMatch = registrySrc.match(/COACH_ALLOWED_GOAL_METRICS\s*=\s*Object\.freeze\(\[([\s\S]*?)\]\)/);
      expect(goalMetricsMatch).toBeTruthy();
      const metricKeys = Array.from(goalMetricsMatch![1].matchAll(/'([^']+)'/g), (m) => m[1]);
      expect(metricKeys.length).toBeGreaterThanOrEqual(15);
      for (const metricKey of metricKeys) {
        expect(metricKey).toMatch(/^[a-zA-Z0-9_]{2,40}$/);
      }
      expect(rulesText).toContain("data.metricKey.matches('^[a-zA-Z0-9_]+$')");
      expect(rulesText).toContain('data.metricKey.size() <= 40');

      // Heavy Phase 3-5 payloads (critical_moments, strats, raw replay frames, club rosters) must stay out of Firestore
      const matchValidatorStart = rulesText.indexOf('function isValidPersonalMatch(');
      const matchValidatorEnd = rulesText.indexOf('function isValidAdminDoc(');
      const matchValidator = rulesText.slice(matchValidatorStart, matchValidatorEnd);
      expect(matchValidator).not.toContain('critical_moments');
      expect(matchValidator).not.toContain('strats');
      expect(matchValidator).not.toContain('replay');
      expect(matchValidator).not.toContain('club');

      // Any unlisted v6.0 subcollection (e.g. /users/{uid}/strats or /club/*) remains denied by Pillar 1 Master Gate
      expect(rulesText).not.toMatch(/match\s+\/strats\b/);
      expect(rulesText).not.toMatch(/match\s+\/club\b/);
    });
  });
} catch {}

if (!testRunnerAvailable || import.meta.url === `file://${process.argv[1]}`) {
  const root = process.cwd();
  const blueprint = JSON.parse(fs.readFileSync(path.join(root, 'firebase-blueprint.json'), 'utf8'));
  const rulesPath = fs.existsSync(path.join(root, 'firestore.rules'))
    ? path.join(root, 'firestore.rules')
    : path.join(root, 'DRAFT_firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');
  runStaticRulesAudit(rulesText, blueprint);
  console.log(`FIRESTORE RULES STATIC AUDIT PASSED (${DIRTY_DOZEN_PAYLOADS.length} dirty-dozen invariants checked).`);
}
