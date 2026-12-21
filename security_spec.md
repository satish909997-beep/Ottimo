# Security Specification — Ottimo Disegni LLP Portal

## 1. Data Invariants
1. Only authenticated users with a verified Google email (`request.auth.token.email_verified == true`) can read or write any data.
2. Super Admin (`satish909997@gmail.com`, verified) has unrestricted administrative access across all collections.
3. Non-admin users MUST have an active (`disabled == false`) document in `/portalUsers/{emailKey}` where `emailKey` equals `request.auth.token.email.lower().replace('[^a-z0-9]', '_')`.
4. Disabled users immediately lose access to every read and write operation across all collections.
5. `inquiries.contactNumber` must be exactly 10 digits (`^[0-9]{10}$`). `pocNumber`, if non-empty, must be exactly 10 digits.
6. `inquiries.createdByUid` and `createdAt` are immutable after creation; `updatedAt` must match `request.time`.
7. `designItems` cannot be updated by unauthorized roles; `sentToProduction` transitions require `drawingStatus == 'Completed'`, `holdStatus != 'On Hold'`, `designerCheck == true`, and non-empty `checkedBy` (unless Super Admin overrides).
8. `feedbackLogs` are append-only immutable audit logs; clients cannot update or delete them.
9. `portalUsers` RBAC fields (`sales`, `designer`, `drafting`, `fullAccess`, `draftAdmin`, `canDeleteInquiries`, `disabled`) can ONLY be created, updated, or deleted by Super Admin.
10. All arrays (`leadSources`, `attachmentHistory`, `itemImages`) are strictly bounded in size to prevent resource exhaustion attacks.
11. All document IDs match `^[a-zA-Z0-9_\-]+$` with maximum length 128 characters.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read on `/inquiries`**: No auth token -> DENIED.
2. **Unverified email spoofing admin**: `email: 'satish909997@gmail.com'`, `email_verified: false` -> DENIED.
3. **Self-promotion in `/portalUsers`**: Regular user tries `update({ fullAccess: true, draftAdmin: true })` -> DENIED.
4. **Shadow field injection on `/inquiries`**: Create inquiry with extra ghost field `isVerified: true` -> DENIED.
5. **Invalid phone number on `/inquiries`**: Create inquiry with `contactNumber: '12345'` -> DENIED.
6. **Impersonated `createdByUid` on `/inquiries`**: Set `createdByUid: 'other-uid'` -> DENIED.
7. **Forged timestamp on `/inquiries`**: Set `createdAt: '2020-01-01'` instead of `request.time` -> DENIED.
8. **Disabled user listing `/designItems`**: User with `disabled: true` calls `getDocs` -> DENIED.
9. **Unauthorized inquiry delete**: Sales user with `canDeleteInquiries: false` calls `deleteDoc` on `/inquiries/{id}` -> DENIED.
10. **Non-admin modifying `/settings/control`**: Regular user updates `leadSources` -> DENIED.
11. **Tampering with `/feedbackLogs`**: Regular user tries to update or delete an audit log entry -> DENIED.
12. **Unbounded array / ID poisoning**: Create `/designItems/{1500-char-id}` or `itemImages` array with > 5 items -> DENIED.
