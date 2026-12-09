# Spec: voting conditions

Status: draft 2, 2026-12-09. Revised after an adversarial review; section 10 lists what changed.
Nothing here is built.

A poll owner can limit who may vote by gender and age group. Anyone who can reach the poll can
still read it. Most of the work is in `vomatt-api`; this app adds the creator controls, the
ballot messages and a label.

## 1. Two settings, not one

| Setting | Question | Values |
|---|---|---|
| Audience (exists) | Who can find and open the poll? | `PUBLIC`, `UNLISTED`, `INVITE_ONLY` |
| Eligibility (new) | Of those people, who may cast a Ballot? | conditions on the voter's profile; none means everyone |

Eligibility is not a fourth Audience. A women-only poll on the public feed and a women-only poll
behind a link are both valid, so the two settings vary independently.

Conditions are **self-declared**. They read what a member put in their profile, and nobody checks
it. The product says so wherever it shows a condition.

## 2. Rules

1. **Invite-only polls have no conditions.** The invitee list is the eligibility. The API rejects
   a request that sends both. Reasons:
   - An Invite-only poll ends early once every Invitee holds a Ballot. That can never happen if
     some Invitees are not eligible.
   - An email invitee may have no account, so there is nothing to check at invite time.
   - Letting an invitation override a condition would make the label untrue.
2. **AND across kinds, OR within a kind.** `genders: [FEMALE, OTHER]` with `ageBands: [18-29]`
   means (female or other) and 18 to 29.
3. **Fixed once Open**, like Audience. The owner can edit conditions while the poll is a draft or
   Scheduled.
4. **Consent first.** A member's gender and birthday decide eligibility only after that member
   turns on "Use my profile to check voting conditions". It is off by default and can be turned
   off again. See section 6.
5. **Unset, undisclosed and no consent are different.**
   - Field never set, or consent off: the member can fix it in the ballot flow.
   - `UNDISCLOSED`: the member chose not to say. They are not eligible, and the app does not push
     them to change it.
6. **Who voted is hidden.** Voter Visibility is forced to `NOBODY`.
7. **Small turnout is hidden.** While a poll with conditions has fewer than `N` Ballots, nobody
   sees the count, the owner included. If it Ends below `N`, the result is never shown. `N` is
   `eligibility_min_turnout`, default 10, set by an admin. Section 6 explains why.
8. **Checked on the first cast.** A member who holds a Ballot can change their choice or its
   `anonymous` flag without a new check. Retracting is always allowed. Casting again after a
   Retraction is a first cast and is checked.
9. **Age is fixed for the life of the poll.** The check uses the member's age on the day the poll
   opened (`startTime`, Asia/Taipei). A birthday during the poll changes nothing.
10. **The label is permanent.** The card, the poll page, the result and the share image all show
    the conditions, so a restricted result is never read as everyone's view.
11. **Reading is unchanged.** Ineligible people can open the poll, comment, bookmark it and see
    the result when it is shown.

## 3. Conditions

Stage 1 ships two. Both use data the API already holds.

| Kind | Field | Values |
|---|---|---|
| Gender | `genders` | one or two of `MALE`, `FEMALE`, `OTHER` |
| Age group | `ageBands` | non-empty subset of `18-29`, `30-39`, `40-49`, `50-59`, `60+` |

- All three genders together is rejected. It would only force members to disclose.
- All five age bands together is allowed. It means "adults with a birthday set".
- Age uses the report's bands, not a free range. A range like "24 to 25" would reveal a voter's
  age almost exactly.
- There is no under-18 band. Sign-up is 13+, and a poll that only minors can enter would help an
  adult find them. A member under 18 is not eligible for any poll with an age condition.

Stage 2, each one more key in `eligibility`:

| Kind | Note |
|---|---|
| Followers of the owner | A soft gate: anyone can follow, vote and unfollow. Say so in the creator |
| Minimum account age | Uses `joinedAt` |

Stage 3 is region; see section 8.

Not planned:

- **Verified phone.** A Pro poll already requires it (`vote.ballot.phone_verification_required`).
- **Community members.** A community account's members are its 3 to 5 staff, not an audience.
- **Voted in an earlier poll.** It would let an owner test whether one person took part in a
  poll whose voters are hidden.
- **Occupation, income, education, religion, political leaning.** Sensitive and uncheckable.

## 4. API changes (vomatt-api)

### Create and edit

`CreateVoteRequest` gets one nullable object, one key per kind.

```json
"eligibility": { "genders": ["FEMALE"], "ageBands": ["18-29", "30-39"] }
```

- `null` or omitted: no conditions on create, keep the current value on edit.
- `{}`: clear the conditions. Always accepted, also with `INVITE_ONLY`.
- With conditions set, `voterVisibility` is stored as `NOBODY`. A null value becomes `NOBODY`.
  The deprecated `anonymous: false` is ignored.
- Clearing conditions on a Scheduled poll leaves `voterVisibility` at `NOBODY` unless the same
  request sets another value.
- A community account (`X-Act-As`) can create a poll with conditions.

| Error | When |
|---|---|
| 400 `vote.eligibility.invite_only` | conditions on an `INVITE_ONLY` poll, including an edit that changes Audience to `INVITE_ONLY` and leaves `eligibility` null |
| 400 `vote.eligibility.invalid` | an empty array, an unknown value, `UNDISCLOSED`, or all three genders |
| 400 `vote.eligibility.voters_visible` | conditions with `voterVisibility` `OWNER` or `SIGNED_IN` |
| 400 `vote.not_editable` (exists) | conditions changed after the poll opened |

### Poll response

`VoteResponse` gets three fields, on single reads and on every list item.

| Field | Meaning |
|---|---|
| `eligibility` | the same object; null when the poll has no conditions |
| `myEligibility` | per caller, like `myOptionId`. See the table below |
| `myEligibilityMissing` | what the caller can fix when `PROFILE_INCOMPLETE`: any of `consent`, `gender`, `birthday`; otherwise empty |

| `myEligibility` | When |
|---|---|
| null | signed out, no conditions, or the request acts as a community account |
| `ELIGIBLE` | consent on and the profile matches, or the caller already holds a Ballot |
| `PROFILE_INCOMPLETE` | consent off, or a field the poll asks for was never set |
| `NOT_ELIGIBLE` | consent on and the profile does not match, including `UNDISCLOSED` and under 18 |

The owner gets the same values as anyone else and cannot vote in their own poll without a match.

For a poll with conditions and fewer than `N` Ballots:

- `participantCount` is null for every caller.
- After the poll Ends, results return 403 `vote.results.too_few` and stay that way.
- No notification tells the owner about a single Ballot.

### Cast a Ballot

`POST /api/votes/{voteId}/vote`, first cast only (rule 8). Checks run in this order.

| Error | When |
|---|---|
| 403 `vote.ballot.phone_verification_required` (exists) | Pro poll, no verified phone |
| 403 `vote.ballot.profile_incomplete` | `myEligibility` would be `PROFILE_INCOMPLETE` |
| 403 `vote.ballot.not_eligible` | `myEligibility` would be `NOT_ELIGIBLE` |

### Lists and notifications

- The Feed (`GET /api/votes`) already puts Pro polls the caller cannot vote in into its second
  tier. `NOT_ELIGIBLE` polls go there too. They are not dropped.
- Following, closing soon, Explore, Search and profiles do not change.
- The closing-soon notification is not sent to a `NOT_ELIGIBLE` member.

### Profile

- `MyProfileResponse` and `UpdateProfileRequest` get `eligibilityConsent` (boolean, false until
  set). Turning it off does not remove Ballots already cast.
- A Ballot in a poll with conditions does not count in the public `totalVotes` on
  `GET /api/users/{username}`. Otherwise that counter ticks at the moment a member votes.
- No limit on changing gender or birthday. See section 9.

### Report

The Pro result report computes age at the poll's end time, and eligibility uses the start time.
A few voters in an `18-29` poll can therefore appear as `30-39` in its report. The report says so
in one line; the two dates stay as they are.

## 5. Web changes (this repo)

| Where | Change |
|---|---|
| `src/features/polls/schema.ts` | `EligibilitySchema`, `ViewerEligibility`; fields on the poll and on `PollInput`; `participantCount` nullable |
| `src/features/polls/components/PollCreator/formSchema.ts`, `index.tsx` | a "Who can vote" group under Audience |
| `src/features/polls/drafts.ts` | drafts live in the browser; default `eligibility` to none for older drafts |
| `src/features/polls/components/PollMeta.tsx` | a conditions mark beside the post time (`AudienceMark` renders nothing for Public) |
| `src/features/polls/components/Ballot.tsx`, `hooks/useBallot.ts` | the viewer states below, and both new 403s |
| `src/app/(frontend)/poll/[id]/opengraph-image.tsx`, `src/features/polls/sharePreview.ts` | the label on the share image and in its description |
| `src/app/(frontend)/settings/` | the consent switch |
| `src/locales/{en,zh}.json` | all strings; five new error codes (three on create, two on cast) plus `vote.results.too_few` |

### Creator

- "Who can vote" is closed by default and reads "Everyone". Opening it shows gender and age-group
  checkboxes.
- With Invite-only selected, the group is disabled and reads "Only the people you invite can
  vote." Switching to Invite-only clears any conditions, says so, and sends `eligibility: {}`.
- With a condition set, Voter Visibility locks to "Nobody" with one sentence.
- A summary before posting states the cost: "Women aged 18–29 can vote, based on what they put in
  their profile. The count and the result appear once 10 people have voted."

### Ballot

| `myEligibility` | What the voter sees |
|---|---|
| null or `ELIGIBLE` | the ballot as today, with the label above it and one line: "Voting shows you're in this group." |
| `PROFILE_INCOMPLETE` | options stay selectable. On submit, the sheet below |
| `NOT_ELIGIBLE` | options shown but not selectable, with one sentence: "This poll is for women aged 18–29. You can still bookmark it and see the result." |
| `NOT_ELIGIBLE` with gender `UNDISCLOSED` | the same, with: "You chose not to share your gender." No prompt to change it |

**The sheet.** It shows the condition first, then what it will use: "This poll is for women aged
18–29. To check, we use the gender and birthday in your profile." It asks only for what
`myEligibilityMissing` lists. Cancel saves nothing. Confirm saves, then casts. If the member turns
out not to match, the ballot switches to the `NOT_ELIGIBLE` sentence.

**Guests.** `Ballot.tsx` casts right after sign-in without reloading the poll, so a guest's first
cast can come back 403. On `profile_incomplete` or `not_eligible`, refetch the poll and show the
matching row above. The held pick (`heldVote.ts`) is kept for the sheet's confirm.

**Turnout.** When `participantCount` is null, show "Fewer than 10 votes". After the poll Ends
below the threshold, show "Not enough people voted to show a result."

## 6. Privacy

**The leak this design must close.** Gender and birthday are hidden on profiles. A poll with
conditions turns "did this person vote?" into "does this person match?". An owner could post an
Unlisted "Women · 30–39" poll, send the link to one person and watch the count go from 0 to 1.

| Signal | Closed by |
|---|---|
| Voter list | rule 6 |
| Turnout going from 0 to 1 | rule 7, and no per-Ballot notification |
| The member's public `totalVotes` ticking | not counted for these polls |
| A result from a tiny group | rule 7 |
| Exact age | bands only |

**What is left.** An owner with `N - 1` accounts of their own can still fill a poll and test one
person. Raising `N` makes that dearer; it never makes it impossible. This is why the ballot says
"Voting shows you're in this group" before the vote, and why consent is per member.

**Consent.** The app tells members that gender appears only in anonymous report totals
(`genderReportNote`). `monetization.md` section 3 says a promise like that cannot be changed by
editing the Privacy Policy. So:

- Eligibility reads a member's profile only after they turn the consent on.
- The Privacy Policy on the about site and the profile help text are updated as well.
- **Launch gate:** a legal check of the consent wording under PDPA Art. 20.

**Moderation.** A poll that excludes a group can be used to demean it. Reports use the existing
`HATE` and `OTHER` reasons. No new reason in stage 1.

## 7. Stages

| Stage | Scope | Done when |
|---|---|---|
| 1 | Gender and age group on Public and Unlisted polls; consent; turnout threshold; label; ballot states | see below |
| 2 | Followers, account age | each is one more key and one more creator row |
| 3 | Region | section 8 is done |

Stage 1 is done when all of these hold against a local `vomatt-api`:

1. A member who does not match gets 403 `vote.ballot.not_eligible` and the sentence.
2. A new member with nothing set can consent, fill in the fields and vote in one flow.
3. A guest who picks an option, signs in and is not eligible sees the sentence, not a failed cast.
4. A poll with conditions and 9 Ballots returns a null `participantCount` to its owner.
5. A request with conditions and `INVITE_ONLY` is rejected.

## 8. Region (stage 3) needs groundwork first

`location` is free text in `MyProfileResponse`, and `UpdateProfileRequest` has no location field,
so members cannot set it. Before a region condition:

1. A region list in the lookups (`/api/lookups/{lookupType}/children` supports parent and child).
2. A `region` profile field set from that list, hidden by default.
3. Declared residence, not IP. IP is wrong for travellers and easy to fake.

`monetization.md` section 3 needs the same field for reports by city or county.

## 9. Open decisions

Each has a default the spec already uses.

| Decision | Default | Alternative and its cost |
|---|---|---|
| Turnout threshold `N` | 10 | Higher is safer but more small polls never show a result. `monetization.md` uses 30 for sold statistics |
| Limit on changing gender or birthday | None; conditions are self-declared and labelled so | A 30-day limit. It blocks typo fixes and still lets one change into any poll |
| Free or Pro? | Free | Pro. Note that matching "men only" and "women only" polls give a free gender breakdown, which the Pro report sells. Pro work is deferred |
| Forced `NOBODY` | Yes | Allow `OWNER`. Teams lose nothing, but the owner sees a list of members who match |
| Can ineligible people comment? | Yes | Only eligible voters comment |
| Can an owner who does not match vote? | No | Owner always may, which makes the label slightly untrue |

## 10. Changes from draft 1

| Draft 1 | Now | Why |
|---|---|---|
| Turnout always shown; `minCellSize` assumed to cover small groups | Count and result hidden below `N`; `totalVotes` excluded | `participantCount` is always visible and `minCellSize` only covers the Pro report |
| Privacy Policy edit | Per-member consent, plus a legal check | The app promised a narrower use |
| `UNDER_18` allowed | No under-18 band | Minors could be singled out |
| Guest flow reloads the poll | Handle the 403 from the cast | `Ballot.tsx` casts without reloading |
| 30-day profile change limit | No limit, self-declared label | The limit hurt honest members and did not stop gaming |
| `UNDISCLOSED` treated as missing | Not eligible, no prompt | It is a choice |
| Checked on every cast, age on the Ballot day | First cast only, age on the opening day | A birthday mid-poll locked voters out of changing their vote |
| For you drops ineligible polls | Second tier | The Feed already does this for Pro polls |
| Community members, earlier-poll voters in later stages | Removed | Wrong concept; a probe route |
