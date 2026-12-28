> 📦 **سند تاریخی / بایگانی‌شده (Archived):** این سند مشخصات اولیهٔ پروژه بوده و اکنون به بایگانی منتقل شده است. معیار فعال، کد واقعی مخزن، `firestore.rules` و `docs/PROJECT_MAP.md` است.

# CS2 Coach — Firestore Security Specification (`security_spec.md`)

> Phase 0 Security Architecture Contract for `/firebase-blueprint.json` & `/firestore.rules`.

## 1. Master Source of Truth & Relationship Mapping
- **Master Document (`/users/{uid}`):** `PublicUserProfile`. Owned strictly by Firebase user `uid == request.auth.uid` (verified email required).
- **Protected System Subdocuments (`/users/{uid}/system/membership`, `/users/{uid}/system/quota`):** Client `read` (`get` only) for owner or admin; **server/admin-only `write`**; parent `/users/{uid}` MUST exist (`exists(...)`).
- **Owner Subcollections (`/users/{uid}/goals/{goalId}`, `/users/{uid}/matches/{matchId}`):** Master Gate enforces `exists(/users/{uid})`, `ownerUid == uid == request.auth.uid`, strict key allowlists (`hasAll`/`hasOnly` + `affectedKeys().hasOnly(...)`), immutable identity/timestamp fields, and server `request.time`.
- **Admin Registry (`/admins/{uid}`):** Read by owner/admin; write strictly by verified admin (`hesammomeni14@gmail.com` or `smhb.m74@gmail.com` with `email_verified == true`, or existing `/admins/$(request.auth.uid)` doc).
- **Global Safety Net:** `match /{document=**} { allow read, write: if false; }` denies all unlisted paths (including `/test/connection`).

## 2. Core Data Invariants
1. **Strict Tenant & PII Isolation:** No user can read (`get` or `list`) another user's profile, email, SteamID64, goals, quota, membership, or matches. Zero blanket `isSignedIn()` reads.
2. **Anti-Privilege-Escalation:** Users cannot self-assign `isLobbyMember: true`, modify `dailyUsage`/`byokEnabled`, or write to `/admins/{uid}`.
3. **Email Verification Gate:** Standard writes and admin privilege checks strictly require `request.auth.token.email_verified == true`.
4. **Validation Synchronicity:** `firestore.rules` enforces exact `maxLength`, `minLength`, `enum`, and `pattern` constraints declared in `firebase-blueprint.json`.
5. **Temporal & Immutable Integrity:** `createdAt` must equal `request.time` on `create` and stay equal to `existing().createdAt` on `update`; `updatedAt` must equal `request.time` on every write; `uid`, `email`, `id`, and `ownerUid` cannot be rewritten by owners.
6. **Terminal State Locking:** Once `/users/{uid}/goals/{goalId}` leaves `status == 'active'` (`achieved` / `missed` / `archived`), non-admin writes are blocked.
7. **ID & Array Poisoning Guard:** All document IDs are regex/length validated; `preferredMaps` is capped at `<= 9` items from the strict Active Duty enum allowlist.

## 3. The "Dirty Dozen" Adversarial Payloads (Must All Return `PERMISSION_DENIED`)
1. **P01 — Identity Spoofing:** User A writes `/users/user_b` with `uid: "user_b"`.
2. **P02 — Shadow / Ghost Field Injection:** Owner writes `/users/{uid}` injecting extra key `isAdmin: true` or `isLobbyMember: true`.
3. **P03 — Email Spoofing (Unverified Token):** Attacker sends token with `email: "hesammomeni14@gmail.com"` and `email_verified: false`.
4. **P04 — Cross-User PII Blanket Read (`get`/`list`):** Authenticated user runs `getDocs(collection(db, 'users'))` or `getDoc(doc(db, 'users', 'other_uid'))`.
5. **P05 — Client Privilege Tampering (Membership):** Owner writes `/users/{uid}/system/membership` setting `isLobbyMember: true`.
6. **P06 — Quota Bypass Write:** Owner updates `/users/{uid}/system/quota` resetting `aiChats: 0` or `byokEnabled: true`.
7. **P07 — Immutable Field Tampering:** Owner updates `/users/{uid}` modifying `email` or backdating `createdAt`.
8. **P08 — Path ID Poisoning:** Owner creates `/users/{uid}/goals/{1.5KB junk id!@#$}` or mismatched `id != goalId`.
9. **P09 — Array / Value Poisoning:** Owner writes `/users/{uid}` with `preferredMaps` containing 10 entries or `["invalid_map"]` or a 5KB `displayName`.
10. **P10 — Client Timestamp Forgery:** Owner creates `/users/{uid}/matches/{id}` with client-supplied `createdAt` not matching `request.time`.
11. **P11 — Terminal State Override:** Owner mutates `/users/{uid}/goals/{id}` where `existing().status == "achieved"`.
12. **P12 — Orphaned Subcollection Write:** Owner writes `/users/{uid}/matches/{id}` before parent `/users/{uid}` document exists.
