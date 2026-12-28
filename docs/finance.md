# Finance

Render the named `FinanceScreen` export from `src/finance/index.tsx` with the normal `ScreenProps` and app language provider. The shell supplies scrolling, Back, the selected child, storage, sign-in and save feedback. The screens use English or Arabic and Cairo calendar dates.

These are internal records. No action charges a card, transfers money, chooses a provider, calculates an official fee, changes a lesson, renews a subscription or sends a message.

## Routes

| Route | Access | Work |
| --- | --- | --- |
| `payments` | Linked parent | Choose a child, review status and history, and submit receipts for review. |
| `payments` | Coordinator, manager | Search by student name or code, review the oldest pending items first, approve or reject, and filter history by month or decision. |
| `payroll` | Teacher, coordinator | Read personal salary records. Confirm details or leave a comment once per record. |
| `payroll` | Manager | Record an agreed salary for an active teacher or coordinator, see staff responses, then approve or void pending records. |
| `finance` | Manager | Record expenses and other income, manage monthly budgets and payment methods, and copy or print monthly totals. |

The parent route accepts `sub: 'new'` for receipt entry. For a schedule change, select the linked child in the shell first and pass `{name:'payments', sub:'change', id:ticket.id}`. The ID must refer to that guardian's change for the selected child with an explicit type of `permanent`, `duration` or `extra`. A priced booking must still be pending, carry a valid price and currency, and have booking kind `hold` or `paid`. Submission and approval recheck the price, eligible dates and availability. A pending or approved legacy request with no booking object can still be linked. Temporary and untyped changes cannot be linked. The route also accepts a standalone change cost with no ID. A receipt never decides the underlying request. Manager shortcuts include `{name:'payroll', sub:'new'}` and `{name:'finance', sub:'methods'}`.

## Receipt review

1. Choose the payment month, EGP or USD and a purpose. Enter the amount for that purpose. Enter any **additional** sponsorship separately in the same currency. A sponsorship-only receipt uses the main amount once.
2. Select a published method if relevant. Optional identifiers are the payer's name and the last four digits of the wallet. Redact confidential details before selecting a file. The main and sponsorship proofs each accept JPEG, PNG or PDF up to 1.5 MiB decoded. A separate sponsorship proof requires an additional amount. The picker may reduce large images.
3. Review the total and save explicitly. Only the submitting guardian and authorized office staff can see the receipt, proofs, payment identifiers and response. Files are loaded for viewing or export only by user action. Treat all files as untrusted. There is no public URL or malware scan.
4. Office checks the evidence and decides once. A rejection needs an explanation. The original amounts, month, proof, payment method label and student stay fixed. A rejected submission remains visible and a correction uses a new receipt.

Other linked guardians receive a read-only `sharedTuition` total for the child’s priced month, grouped by currency and approval state. This contains only the approved or pending tuition principal. The statement combines those totals with the account’s own receipts before allocating earlier halves, pending amounts and frozen settlements. A pending amount reduces the suggested payment, while the balance and access hold change only after approval. A trial, support amount, change fee or rejection never enters these totals. The total has no receipt IDs, payer, proof, account, notes or timestamps. It is not a collection and cannot be saved. Connected responses also omit notices that point to someone else’s private request. The demo stores fictional school data on the device and is unsuitable for real receipts.

When opening a review or loading fresh records, the office sees a warning if another pending or approved receipt for the same student has the same primary amount, currency, purpose and month. An exact file match takes priority. The warning identifies which of the current receipt's files also appears as a main or sponsorship proof, even if the split, month, currency or purpose differs. Missing files and rejected records never trigger a file warning. Verify that the payment is a separate installment before approving. The warning allows legitimate installments. Edited or recompressed files with different bytes may go undetected.

The [monthly office check](branch-billing.md) computes priced balances in each currency from the same terms and receipts as the subscription screen. Approved principal reduces the balance, including partial payments. Pending proof is displayed separately and does not settle debt or release access. The current month keeps older outstanding amounts separate. Today's payment hold considers all outstanding terms. Unpriced terms cannot establish a debt amount. Sponsorship and schedule changes do not pay tuition.

## Financial rules

Amounts use positive decimal strings of 1–18 digits in **minor units** without a leading zero. EGP and USD both have two decimal places. Entry accepts Western, Arabic and Persian digits, with a dot or Arabic decimal separator. It rejects grouping marks, exponents, signs and excess precision. For example, `١٢٫٣٠` becomes `"1230"`. Totals use integer arithmetic with `BigInt`. The ledger keeps monthly totals separate by currency. The owner report can additionally show EGP equivalents for USD items with a manually recorded quote. Those figures are informational and never post a conversion or change an original amount.

| Entry kind | Rules |
| --- | --- |
| `receipt` | A parent creates `pending` with `studentId`. Office alone can decide `approved` or `rejected`. A missing, cancelled, rejected or otherwise ineligible linked request blocks approval. Rejection with an explanation stays available. |
| `salary` | Manager creates `pending` with `staffId`. One non-voided record per staff member, month and currency. The manager can approve or set `cancelled` with a reason. Cancellation permits replacement. Approved amounts are final. |
| `expense` | Manager records `direction` as `expense` or `income` for a dated manual entry. This uses the existing ledger kind for both directions. A posted entry can only become `void` with a reason. Enter a replacement separately. |
| `budget` | One manager-maintained spending limit per month and currency. Editing updates the amount and note on the existing record. |
| `paymentMethod` | Manager maintains a name, plain instructions and active flag. Signed-in users can read method metadata. Only active names are offered for new submissions. A change to the selected name or instructions requires reselection or clearing the selection. Existing receipts retain their original label. |

Staff can add only their own `ack` of `confirmed` or `question` and a comment for a question. This is a single response on a pending or approved record. Confirmation concerns the details and does not certify payment. If staff have already raised a question, the manager must respond when deciding. Any later comment appears on the record without reopening approval.

Approved receipts contribute subscriptions, change costs and sponsorship according to the **payment month** entered. Other income comes from posted manual income only. Spending includes posted manual expenses and approved salaries for their recorded month. Entering the same receipt or salary again as a manual entry would count it twice. Net equals income less spending. Budget remaining equals the stated budget less spending. Missing budgets appear as unset.

Copy and print use the same text and totals, excluding names, free text, wallet digits and attachments. Web opens the print dialog for the summary alone. On native devices the share sheet offers a UTF-8 text file for a compatible print or document app. Use the copy action if printing is unavailable. Clipboard and exported files leave the app's access controls.

## Storage and checks

The local demo uses the shell's device storage. Use synthetic samples only. Local role filtering supports demonstrations on a shared dataset and is not a security boundary. A connected school uses the authenticated snapshot and atomic save API documented in [server.md](server.md). Connected saves require a connection.

If a save conflicts, load the current records using the shell's conflict prompt. The app does not replay the old decision. Replacing the snapshot clears pending confirmations and previews while retaining inputs on forms that remain open. Check any new duplicate warning and review again. If a budget or salary for the same period and currency was saved elsewhere, the form shows the winning value and offers to discard the draft and view that record. A temporary network failure keeps the current draft. Expired access clears private records and requires sign-in. Navigating away can discard an unsaved draft.

The client checks the proposed full record before calling `save`. The API independently checks its authenticated actor, revision, complete batch, references, timestamps and file bytes. The synchronous adapter in `server/finance.ts` applies the shared finance rules in `src/finance/policy.ts` for snapshots and writes. The adapter never trusts a role or approval supplied in the fields. A missing adapter fails closed on the server.

Run these checks from Windows Command Prompt using the project's installed Node 26 tools. The connected test uses synthetic accounts and a temporary loopback API with in-memory SQLite. UI tests use React Native Web server rendering and mounted React screens with in-memory controls. The refresh tests exercise the real session hook with simulated storage, network conflicts and authentication expiry. No test opens a device picker or printer.

```bat
cd /d "C:\path\to\awtad-academy"
node --import tsx --test --test-concurrency=1 src/finance/*.test.ts server/finance.test.ts
cd /d "C:\path\to\awtad-academy"
node node_modules/typescript/bin/tsc --noEmit
cd /d "C:\path\to\awtad-academy"
node node_modules/typescript/bin/tsc -p server/tsconfig.json
```

## Restricted receipts

A branch coordinator cannot approve a receipt when a match for the same student would be hidden by [branch restrictions](branches.md). The whole transaction is declined with a manager-review notice. No private proof or linked change from another branch is shown. A manager can review both records and decide whether the payments are separate. Receipt records do not trigger a transfer.
