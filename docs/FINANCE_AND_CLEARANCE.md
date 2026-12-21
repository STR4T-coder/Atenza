# Atenza Finance and Clearance — implementation blueprint

**Status:** Policy decisions Q1–Q70 accepted. Technical design proposed for final review. The revised Q3 and Q18 and subsequent clarifications take precedence.

## What a student owes (Q1–Q16, Q57–Q60)

DIGITS records cash and externally completed GCash payments. One Finance module covers membership, event contributions and sanctions. Expense management and payment processing are outside this release. Financial standing never changes attendance or appears on the attendance scanner.

| Category | Who owes it | When it becomes payable |
|---|---|---|
| Membership | Every officially enrolled student, including officers, irregular students and late enrollees, unless exempt | Show ₱50 as upcoming; finance opens collection once during end-of-semester clearance for each regular semester. No automatic summer fee. |
| Event contribution | Organizer chooses no contribution, voluntary or required; specify all targeted students or participants only | Finance approves amount, audience and collection dates before charging. Voluntary amounts never create debt. |
| Sanction | Eligible students with verified missed or incomplete attendance | Existing authorized managers generate ₱50 once per applicable event after attendance review. |

An absent student can owe both a required all-student contribution and a sanction. A participants-only contribution does not apply to an absent nonparticipant. Administrators set academic years, semesters and actual dates in Philippine time. Use enrollment dates, not account creation dates. Exclude pre-enrollment events, graduates and administrative accounts without enrollment. Withdrawal stops new assessments; preserve prior charges and allow exemptions. A section change updates collector access without moving or recreating debt. Previous collectors keep their own historical records only.

### Worked clearance example

A student owes ₱50 from last semester, ₱50 membership and ₱100 for IT Week. A representative records ₱50 for membership. A finance officer then collects the unreserved ₱150 directly.

| Stage | Required balance | Pending within balance | Still available to pay | Eligible for paper |
|---|---:|---:|---:|---|
| Clearance opens | ₱200 | ₱0 | ₱200 | No |
| Representative records cash | ₱200 | ₱50 | ₱150 | No |
| Officer confirms direct payment | ₱50 | ₱50 | ₱0 | No |
| Officer verifies remittance | ₱0 | ₱0 | ₱0 | Yes, absent other holds |

Calculate required balance from assessments after approved adjustments less net confirmed allocations. Reserve pending amounts and disputed amounts against individual obligations without double counting overlapping claims. Show the student what is pending and what is safe to pay. Never ask for a second payment on reserved amounts. Old balances stay in their original semester and block clearance until resolved.

## Authority (Q17–Q18, Q23, Q26, Q30, Q33, Q35, Q67–Q68)

Check current organization, active appointment, assigned population and campaign on the server for every action. A role alone never grants access across organizations.

| Actor | Authority |
|---|---|
| Treasurer, Deputy Treasurer, Auditor, Deputy Auditor | Any one may confirm another student's payment after verification. Collect directly, approve campaigns, authorize representatives, verify remittances and GCash, manage consolidated payments and view financial reports. |
| Class / Year Representative | Explicit campaign grant for assigned section / year only. Record membership and event cash, submit batches, track own collections. No confirmation, sanctions or consolidated clearance collections. |
| Administrator | Manage semesters and view reports. President and Vice President also have report access. Administrative access alone never confirms money. |
| Event administrator / sanction manager | Propose contributions / generate eligible sanctions respectively. Attendance administrators review appeals. |
| Designated clearance officer | Verify eligibility and paper status, record release. No itemized balances or payment controls without separate financial authority. |
| Student | Own statement, submissions, acknowledgments, appeals, disputes, exemptions, clearance status and published summaries. Other officers have no additional financial rights by default. |

Prevent self-processing, self-verification and adjustments benefiting either approver. Require two distinct finance officers for exemptions, reversals and refunds. Treasurer and Auditor jointly close a semester.

## Collection lifecycle (Q19–Q25, Q27–Q35, Q41, Q63–Q65)

1. **Identify:** Dedicated collection mode accepts an existing QR or ID lookup. Fetch the authoritative student record and confirm identity. Scanning alone writes nothing. Support reviewed section batches with an individual reference for each student.
2. **Allocate:** Accept installments or a consolidated payment. Honor selected obligations; otherwise allocate oldest payable debt first, excluding reserved amounts. Preview the split. Record cash tendered and change separately. Never create an automatic credit balance.
3. **Representative cash:** Recorded → submitted in batch → verified per item. Immediately send pending proof with collector, purpose, reference, time and amount. Remit within 24 hours, or same day during clearance. Flag overdue batches and alert finance. Compare counted cash with declared totals. Record actual custody, responsible officers, discrepancy and explanation. Confirm only reconciled lines; investigate the rest without assigning an arbitrary student the shortage.
4. **Direct cash:** A finance officer may confirm immediately upon receipt. **GCash:** Show the organization's designated account and QR. Collect reference, amount, date/time, screenshot and allocation. Verify against receiving account history; reject duplicate references. Record actual excess separately for reconciliation and refund. A screenshot is never sufficient.
5. **Confirm:** Only after server success, issue a unique printable/downloadable itemized acknowledgment showing student, method, officer, time, amount and remaining balance. Rejection requires a reason and next steps; resolve any cash dispute before requesting repayment.
6. **Transfer:** Track custody independently from student balances. Receiving officer acknowledges each transfer. Never count remittance, officer turnover or movement between holders as another collection.

## Exceptions and closing (Q36–Q45, Q54, Q64, Q66, Q69)

- Accept full/partial exemption requests with reasons. Exemptions reduce assessments, never increase receipts. Attendance appeals include evidence; an attendance administrator reviews facts and finance applies approved adjustments. Hold affected clearance during review. Reconcile unsynced attendance and disputes before finalizing sanctions; use an officer reconciliation check because disconnected devices cannot report their queues live.
- Missing-payment claims capture collector, date, amount, purpose and optional evidence. Notify finance, document investigation and outcome, and protect disputed amounts from recollection.
- Lock campaign prices once collection starts. Document and approve any adjustment and notify affected students. Never edit or delete posted transactions. Link reversals to originals and corrections to reversals. Recalculate eligibility immediately; preserve prior paper release and flag post-release changes for administrative review and notification.
- Cancel event charges and related sanctions on cancellation. Resolve pending money, identify confirmed allocations for refund or student-consented transfer, and retain the full history. For refunds, record two officers' approval, actual return and student acknowledgment separately.
- Active → Clearance season → Reconciliation → Financially closed → Archived. Reconcile actual cash by holder and GCash history against receipts, refunds and transfers. Explain shortages and excesses. Lock closed records; post late payments and approved corrections as new entries linked to the original obligations.
- At turnover, outgoing officers account for funds, unremitted batches, unresolved discrepancies, refunds, disputes and balances. Incoming officers acknowledge the handover. Expire old access while preserving attribution. Archive linked students and events; protect history from account, membership, role and bulk deletion paths.

## Screens, reporting and privacy (Q6, Q14, Q28, Q42–Q43, Q46–Q56)

- **My Payments:** Show upcoming, outstanding, pending and payable amounts separately, history, statements, acknowledgments, submission and appeal actions, eligibility and paper status. Offer QR display. Support identity-verified ID lookup and printed acknowledgments for unactivated profiles; secure linking reveals the same history.
- **My Collections:** Show unsubmitted, submitted, overdue, disputed and confirmed amounts, campaign roster, batch review and history. **Finance:** Campaigns, verification queues, transactions, adjustments, transfers, reconciliation, reports and turnover.
- **Clearance desk:** Parallel cash, GCash, dispute and release stations with role-specific controls. Recheck live eligibility when releasing paper: semester assessments finalized for that student, no outstanding required balance across semesters and no unresolved clearance hold. Track eligibility separately from physical release. Allow one original release per student per semester; log authorized reissues separately. Never rely on screenshots. Show progress by section/year, separating verification cases from unpaid cases and released from awaiting release.
- **Notifications:** New charge and purpose, appeal options, deadlines three days and one day ahead, collection proof, confirmation/rejection, opening balance, clearance, reversals and refunds. Suppress reminders for pending amounts. No public debtor lists. Publish only reviewed aggregate collections, clearly distinguished from available funds.
- **Reports:** Collection summary, membership, event contributions, sanctions, individual statements, clearance masterlist, representative remittances, officer transfers, GCash, exemptions/refunds, audit trail and semester totals. Offer permission-filtered PDF/Excel exports with semester, year, section, event and date filters where relevant.
- **Evidence:** Private files accessible only to submitter and assigned reviewers. Log access, prohibit public links and apply an organization-approved retention period independently of the financial ledger. Set the period before enabling uploads.

## Proposed technical design

Use the existing Astro/React app, Supabase Auth, Postgres and private Storage. Keep privileged account operations in the Hono Worker. Use organization-scoped, authorized database operations for posting. Exclude finance responses and evidence from offline caching and replay. Keep the attendance queue independent.

| Proposed records | Core constraints |
|---|---|
| Periods, enrollment intervals, campaign grants | Stable student profile, dated eligibility and scope; one membership assessment per student/regular semester |
| Campaigns, obligations, adjustments | One charge per student/campaign or sanction per student/event; preserve source, amount and period |
| Collection claims, batch lines, GCash submissions | Per-obligation reservations, unique provider reference per receiving account, attributable collector and verifier |
| Payments, allocations, reversals, refunds | Integer centavos, one payment to many obligations, immutable references, balanced allocations and explicit unapplied excess |
| Custody movements, reconciliations, handovers | Sender, receiver, acknowledgment, counted amount and variance; independent from revenue |
| Cases, approvals, evidence, audit events | Distinct authorized actors, timestamps, reasons and linked prior records |
| Clearance holds, releases, reissues, import rows | Live eligibility; unique original release and stable import source keys |

Include organization identity in keys and relationships. Apply row-level security and least-privilege grants; prevent direct client edits and retire legacy paid/unpaid shortcuts at cutover. For each financial command use a unique retry key, lock affected records in consistent order, recheck permissions, reservations, balances and holds, then commit all related changes and notification records together. A retry after a lost response returns the original result. Serialize release and balance changes for the same student. Require connectivity for all financial writes and release checks.

## Migration and release (Q61–Q62, Q70)

Map existing sanctions to original events and periods. Preserve paid entries as historical settlements without new cash receipts; retain unpaid obligations. Keep unknown details explicitly unknown. Review uncertain matches before they affect eligibility. Import Excel/CSV via templates, student matching, preview, duplicate checks, row errors and finance approval. Reconcile per-student and period totals before and after, including a repeat import. Keep a recoverable snapshot and disable new posting if cutover totals diverge.

| Phase | Deliverable and acceptance test |
|---|---|
| 1 | Periods, enrollment and financial foundations. Test organization isolation, revoked access, self-processing and exact centavo arithmetic. |
| 2 | Membership and campaigns. Reopening clearance never duplicates fees; test summer, withdrawal, transfers and voluntary contributions. |
| 3 | Sanctions. Test offline recovery, appeals, legacy totals and denial of unauthorized payment toggles. |
| 4 | QR cash and remittances. Test partial shortages, simultaneous collectors, lost responses and no attendance side effects. |
| 5 | GCash and acknowledgments. Test duplicate references, restricted evidence, excess funds and retry-safe receipts. |
| 6 | Student dashboard and notifications. Reproduce the worked example and verify unactivated profile linking. |
| 7 | Clearance desk. Race two releases, block offline release and flag reversal after release. |
| 8 | Exceptions. Test two-person rules, cancellation, disputed cash, refunds and consented transfers. |
| 9 | Reporting, reconciliation and turnover. Verify custody transfers never inflate collections and former officers lose access. |
| 10 | Historical imports and production readiness. Rehearse cutover, repeat imports, deletion protection, recovery and end-to-end clearance. |

For each phase: local checks → automated CI → isolated staging with synthetic students → manual verification → explicit release approval. Keep incomplete workflows disabled in production. Verify database migrations separately from Worker and Pages deployment. Enable live collections only after the integrated rehearsal passes.
