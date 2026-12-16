# SuhoDae Security Rules Specification (Phase 0)

## 1. Data Invariants
1. **Owner-Only PII Isolation**: `users/{userId}` contains `email`; only `request.auth.uid == userId` may read or write it.
2. **Verified Identity**: All mutations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Immutable Point Ledger**: `point_transactions/{transactionId}` is append-only (`update` and `delete` are forbidden). Every earn/spend/revoke uses an idempotency document ID (`{userId}_{category}_{relatedId}`) and strictly caps per-category amounts (`welcome <= 1000`, `report <= 50`, `cleaning <= 100`, `review <= 10`).
4. **Atomic Balance Integrity**: `point_balances/{userId}` cannot go negative (`balance >= 0`), must equal `totalEarned - totalSpent - totalRevoked`, and updates must match the exact delta of a concurrently created `point_transactions` entry (`existsAfter` / `getAfter` or valid atomic delta).
5. **Author Ownership on CRUD**: Users may only update or delete their own `drain_reports`, `reviews`, `incorrect_reports`, `cleanup_events` (non-participant fields), `cleanup_certifications`, `community_posts` (non-reaction fields), and `comments`.
6. **Parent Reference Integrity**: Creating a `comments/{commentId}` document requires `exists(/databases/$(database)/documents/community_posts/$(incoming().postId))`.
7. **Gifticon Terminal Lock**: `purchased_gifticons/{gifticonId}` only allows updating `isUsed` from `false` to `true` and setting `usedAt`, never altering `price`, `barcode`, `pin`, or `userId`.

## 2. Dirty Dozen Attack Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Write**: Creating `drain_reports` without `request.auth`.
2. **Unverified Email Write**: Creating `community_posts` with `email_verified: false`.
3. **Cross-User PII Read**: Reading `/users/otherUserUid` as `attackerUid`.
4. **Point Inflation Forgery**: Creating `point_transactions` with `category: 'report'` and `amount: 50000`.
5. **Ledger Tampering**: Updating or deleting an existing `point_transactions/{id}` document.
6. **Negative Balance Spend**: Updating `point_balances/{uid}` so `balance < 0`.
7. **Shadow Field Injection**: Creating `drain_reports` with an undeclared ghost field `isAdminApproved: true`.
8. **ID Poisoning**: Creating a document with a 200-character or slash-containing document ID.
9. **Spoofed Author UID**: Creating a `community_posts` document with `userId: "victimUid"`.
10. **Unauthorized Post Deletion**: Deleting another user's `community_posts` or `drain_reports` document.
11. **Orphan Comment Injection**: Creating a `comments` document pointing to a non-existent `postId`.
12. **Gifticon Price/Coupon Tampering**: Updating `purchased_gifticons/{id}` to reset `isUsed: false` or change `price`.
