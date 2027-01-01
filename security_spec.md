# DomainGuard Firestore Security Specification

## 1. Data Invariants
1. **Strict Owner Isolation**: Every user profile (`/users/{userId}`) and every subcollection document (`/users/{userId}/domains/{domainId}`, `/users/{userId}/notifications/{notificationId}`, `/users/{userId}/settings/{settingId}`) is readable, queryable, writable, and deletable **only** when `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.uid == userId`.
2. **Master Gate Parent Existence**: Subcollection document writes (`create`, `update`) and single-doc reads/deletes require the parent `/users/{userId}` document to exist via `exists(/databases/$(database)/documents/users/$(userId))`.
3. **Immutable Ownership & Timestamps**: `id`, `userId`, and `createdAt` can never change after creation; `createdAt` and `updatedAt` must equal `request.time` on creation, and `updatedAt` must equal `request.time` on updates.
4. **No Privilege Escalation or Shadow Fields**: Exact allowlisted keys (`hasAll` + `hasOnly` on create; `affectedKeys().hasOnly(...)` on update) reject unapproved keys and forbid self-assigning `role: "admin"`.
5. **Strict Format & Size Bounds**: Document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), domains match RFC hostname regex (`3..253` chars), ISO dates match `^\d{4}-\d{2}-\d{2}$` (`10` chars), plans are restricted to `[1, 2, 3, 5]`, and notes are capped at `500` chars.
6. **Terminal State Locking**: Cancelled domain records (`existing().status == 'cancelled'`) reject detail edits unless explicitly reactivated via the `status` toggle branch.

## 2. The "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: Reading `/users/userA/domains/dom1` with `auth == null`.
2. **Unverified email spoof**: Writing `/users/userA` with `auth.uid == "userA"` and `email_verified == false`.
3. **Cross-tenant read/list**: User `userB` querying `list` on `/users/userA/domains` or `get` on `/users/userA`.
4. **Identity spoofing on create**: User `userA` creating `/users/userA/domains/dom1` with `userId: "userB"`.
5. **Self-assigned admin privilege escalation**: User `userA` creating `/users/userA` with `role: "admin"`.
6. **Shadow / ghost field injection**: Creating a domain with an extra key `isAdminApproved: true`.
7. **ID poisoning (oversized or invalid chars)**: Creating `/users/userA/domains/bad$id` or a 300-character ID.
8. **Client-forged timestamp**: Creating a domain with `createdAt: Timestamp(2020-01-01)` instead of `serverTimestamp()`.
9. **Immutable field tampering on update**: Updating a domain's `userId` or `createdAt` or `id`.
10. **Invalid planYears / type poisoning**: Creating a domain with `planYears: 10` or `amountPaid: "free"` or a 2,000-char `notes` field.
11. **Orphaned subcollection write**: Creating `/users/userA/domains/dom1` when parent `/users/userA` does not exist.
12. **Terminal state bypass**: Editing `domainName` or `amountPaid` on a domain whose `existing().status == 'cancelled'`.
