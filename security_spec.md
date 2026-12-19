# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **UserProfile (`/users/{userId}`)**:
   - Only the authenticated, email-verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`) may `get`, `create`, or `update` their own profile.
   - `list` and `delete` on `/users` are strictly denied to prevent PII enumeration.
   - `uid` is immutable and must always equal `request.auth.uid`.
   - `createdAt` is set to `request.time` on create and remains immutable on update; `updatedAt` must equal `request.time`.
2. **Bookmark (`/users/{userId}/bookmarks/{bookmarkId}`)**:
   - Parent `/users/{userId}` document must exist on `create` (Master Gate relational check).
   - `userId` field must strictly match `request.auth.uid` and `userId` path parameter.
   - `source` must belong to the strict allowlist of supported integrations.
   - `list` queries require `isOwner(userId) && resource.data.userId == request.auth.uid`.
3. **IntegrationLog (`/users/{userId}/logs/{logId}`)**:
   - Append-only per verified owner (`create`, `get`, `list` only; `update` denied to preserve audit integrity).
   - Parent `/users/{userId}` document must exist on `create`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/users/user_1`.
2. Unverified email (`email_verified: false`) writing `/users/user_1`.
3. Cross-user profile read (`/users/user_2` read by `user_1`).
4. Blanket list query on `/users`.
5. Shadow field injection on `/users/user_1` (`{ ..., isAdmin: true }`).
6. Oversized string DoW payload on `/users/user_1` (`displayName` > 120 chars).
7. Spoofed `createdAt` timestamp on `/users/user_1` (client timestamp != `request.time`).
8. Mutating immutable `uid` or `createdAt` during `/users/user_1` update.
9. Invalid document ID path poisoning on `/users/user_1/bookmarks/bad$id!`.
10. Orphaned bookmark create when `/users/user_1` does not exist.
11. Cross-user `userId` spoofing on `/users/user_1/bookmarks/b1` (`userId: "user_2"`).
12. Unauthorized update attempt on append-only `/users/user_1/logs/l1`.
