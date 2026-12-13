# Atenza at LNU: university-wide pilot proposal

**Status: Deferred. Current priority: DIGITS.** Revisit this proposal when a second organization is ready to pilot Atenza. The features below are proposed requirements, not a record of what is live.

## What the pilot must prove

One student can attend events in two organizations using one account. Each organization controls its own roster, officers, attendance and sanctions. A student can see both sets of obligations without giving either organization access to the other's records.

**Example:** A student is Treasurer in DIGITS and an ordinary member of a college organization. They can reconcile DIGITS payments but see only their own college obligations. Missing one required event in each organization might result in ₱50 owed to DIGITS and two ballpens owed to the college. Settling one leaves the other untouched.

## DIGITS baseline to preserve

- Keep event-specific QR codes for the initial pilot. Officers select the event and session; the system rejects mismatched or duplicate scans.
- Preserve the original Philippine capture time and capturing officer during offline replay. Late uploads requiring review must be approved by a different authorized administrator.
- Keep the DIGITS policy of **₱50 per missed or incomplete required event**, including time-in without time-out. Do not apply this policy automatically to other organizations.

## Minimum pilot scope

### 1. One verified identity, multiple memberships

- Import an authorized enrollment roster. Treat the unique seven-digit student ID as text to preserve leading zeros. Preview conflicts before import; importing the same roster twice must not duplicate accounts or memberships.
- Verify account ownership before linking a student to a roster entry. Knowing a student ID alone is insufficient.
- Assign university, college and program memberships from verified enrollment for the term. Interest-based groups use invitations or approved applications. Preserve past records when students transfer or leave.
- Scope roles to an organization. A parent organization does not automatically inherit access to its children's records. Enforce permissions in the database and API as well as the interface.

### 2. Membership-based attendance and sanctions

**First engineering task:** correct the eligibility query in [sanction generation](../frontend/supabase/migrations/019_sanctions.sql). It currently uses `users.org_id`, which [switching organizations](../frontend/supabase/migrations/015_memberships.sql) changes. A student's last selected workspace must never decide whether they owe a sanction.

Use the event owner's roster and required attendees as of the event date. Record exemptions and reconcile outstanding offline scans before issuing sanctions. Switching workspaces, changing roles or replaying a scan must not create a second obligation. Keep each offline queue tied to its original organization and officer.

### 3. Organization-defined sanctions

Each organization decides whether to impose sanctions, which events and violations count, what is owed, and who can approve or settle an obligation. Start with **officer-reviewed proposals** and a manual option for unusual policies.

| Policy | Example | What the organization tracks |
| --- | --- | --- |
| Monetary | DIGITS: ₱50 for one missed or incomplete event | Pesos assessed, collected and outstanding |
| In-kind | Two ballpens after two absences | Quantity required, delivered and remaining per item |
| Manual or none | Officer specifies a requirement, or attendance only | Requirement and completion status, if applicable |

For accumulated absences, define the counting period and whether a higher tier replaces or adds to earlier requirements. Store the policy version and reason with each obligation. Policy changes apply prospectively. Record who approved, settled, adjusted or reversed each entry and when. Keep money and supplies in separate reports.

### 4. Student and officer views

- **Student:** One dashboard for upcoming events, attendance and personal obligations, grouped by organization. Show the reason, policy and settlement status for each obligation.
- **Officer:** Clearly identify the active organization and event before scanning, editing or exporting. Check permissions again when switching organizations.
- **Treasurer and Auditor:** Show collections and outstanding obligations in their organization's chosen units. Define recording, review and reversal permissions separately before the pilot.

## Decisions to settle before expansion

- Who supplies the enrollment roster, verifies identities and handles corrections each term?
- Can LNU provide approved ID photos? If a reusable university QR is introduced later, pair it with an officer identity check. A rotating code alone cannot prevent live sharing. Provide a physical-ID fallback and define how offline verification works.
- How should an approved late scan correct an obligation that has already been settled?

## Pilot and rollout checks

1. Use an isolated database with synthetic students. Test DIGITS and one partner organization with overlapping memberships and different sanction policies.
2. Switch the example student between organizations. Verify that event eligibility stays the same, permissions change correctly, and direct API requests cannot expose another organization's records.
3. Replay duplicate and late scans from two devices. Verify one attendance record per valid session, correct attribution and no duplicate sanctions. Test a roster re-import and a policy change against historical records.
4. Measure login, QR access, officer scanning and offline replay separately. The planning estimate is **8,000–9,000 students** and at least **16,000–18,000 memberships** at two per student. These are not concurrent-user counts. Measure peak arrivals during a DIGITS event to set the load-test target.
5. Pilot with the partner organization before widening access. Compare both organizations' attendance and settlement reports against their own records. Expand only after discrepancies are resolved.
