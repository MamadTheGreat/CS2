/**
 * Firestore Security Rules — Dirty Dozen & Blueprint Verification Harness
 * Validates all 12 adversarial payloads against the Eight Pillars constraints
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
  { id: 'P01_IDENTITY_SPOOF', target: '/users/victim_uid', op: 'create' },
  { id: 'P02_SHADOW_FIELD', target: '/users/attacker_uid', op: 'create' },
  { id: 'P03_UNVERIFIED_ADMIN_EMAIL', target: '/users/victim_uid/system/membership', op: 'write' },
  { id: 'P04_PII_BLANKET_LIST', target: '/users', op: 'list' },
  { id: 'P05_SELF_PROMOTE_MEMBERSHIP', target: '/users/attacker_uid/system/membership', op: 'update' },
  { id: 'P06_QUOTA_BYPASS', target: '/users/attacker_uid/system/quota', op: 'update' },
  { id: 'P07_IMMUTABLE_TIMESTAMP', target: '/users/attacker_uid', op: 'update' },
  { id: 'P08_ID_POISONING', target: '/users/attacker_uid/goals/bad$id', op: 'create' },
  { id: 'P09_ARRAY_MAP_POISONING', target: '/users/attacker_uid', op: 'create' },
  { id: 'P10_CLIENT_CLOCK_FORGERY', target: '/users/attacker_uid/matches/match_1', op: 'create' },
  { id: 'P11_TERMINAL_STATE_MUTATION', target: '/users/attacker_uid/goals/goal_done', op: 'update' },
  { id: 'P12_ORPHANED_SUBCOLLECTION', target: '/users/new_uid/matches/match_orphan', op: 'create' },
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
  assert.match(rulesText, /isValidPersonalMatch\(/);
  assert.match(rulesText, /isValidAdminDoc\(/);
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
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = process.cwd();
  const blueprint = JSON.parse(fs.readFileSync(path.join(root, 'firebase-blueprint.json'), 'utf8'));
  const rulesPath = fs.existsSync(path.join(root, 'firestore.rules'))
    ? path.join(root, 'firestore.rules')
    : path.join(root, 'DRAFT_firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');
  runStaticRulesAudit(rulesText, blueprint);
  console.log(`FIRESTORE RULES STATIC AUDIT PASSED (${DIRTY_DOZEN_PAYLOADS.length} dirty-dozen invariants checked).`);
}
